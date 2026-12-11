import { Hono } from "hono";
import type { GithubIntegrationStatus, GithubRepository } from "@devtrack/shared";
import { HttpError, ok } from "../lib/http";
import { enforceRateLimit, requireUser } from "../lib/security";
import { logAudit } from "../lib/audit";
import { randomHex, randomId, sealSecret } from "../lib/crypto";
import {
  githubOAuthConfigured,
  githubTokenKeyConfigured,
  listGithubRepos,
  tokenForUser,
} from "../lib/github";
import type { AppEnv } from "../types";

export const githubRoutes = new Hono<AppEnv>();

const OAUTH_SCOPE = "read:user repo";

function integrationRow(db: D1Database, userId: string) {
  return db
    .prepare(
      `SELECT github_login, scopes, connected_at, last_synced_at, access_token
         FROM github_integrations WHERE user_id = ?`
    )
    .bind(userId)
    .first<{
      github_login: string;
      scopes: string | null;
      connected_at: string;
      last_synced_at: string | null;
      access_token: string;
    }>();
}

githubRoutes.get("/status", async (c) => {
  const user = requireUser(c);
  const row = await integrationRow(c.env.DB, user.id);
  const status: GithubIntegrationStatus = {
    configured: githubOAuthConfigured(c.env) && githubTokenKeyConfigured(c.env),
    connected: Boolean(row),
    login: row?.github_login ?? null,
    scopes: row?.scopes ?? null,
    connectedAt: row?.connected_at ?? null,
    lastSyncedAt: row?.last_synced_at ?? null,
  };
  return ok<GithubIntegrationStatus>(c, status);
});

/** Returns the GitHub authorize URL. The browser navigates to it. */
githubRoutes.get("/oauth/start", async (c) => {
  const user = requireUser(c);
  if (!githubOAuthConfigured(c.env)) {
    throw new HttpError(
      503,
      "github_not_configured",
      "GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET."
    );
  }
  if (!githubTokenKeyConfigured(c.env)) {
    throw new HttpError(
      503,
      "encryption_not_configured",
      "Token storage is not configured. Set TOKEN_ENCRYPTION_KEY to 32 random bytes, base64 encoded."
    );
  }

  await enforceRateLimit(c, { name: "github-oauth-start", limit: 20, windowSeconds: 60 * 60 });

  const state = randomHex(24);
  await c.env.CACHE.put(`oauth:${state}`, user.id, { expirationTtl: 600 });

  const redirectUri = `${new URL(c.env.APP_URL).origin}/api/github/oauth/callback`;
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", c.env.GITHUB_CLIENT_ID!);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", OAUTH_SCOPE);
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "false");

  return ok(c, { url: url.toString() });
});

/**
 * GitHub redirects the browser here. The state value in KV ties the callback to
 * the user who started the flow. No session cookie is required for that reason.
 */
githubRoutes.get("/oauth/callback", async (c) => {
  const appUrl = new URL(c.env.APP_URL).origin;
  const code = c.req.query("code");
  const state = c.req.query("state");
  const failure = (reason: string) =>
    c.redirect(`${appUrl}/settings/integrations?github=error&reason=${encodeURIComponent(reason)}`, 302);

  if (!code || !state) return failure("missing_code");
  if (!githubOAuthConfigured(c.env) || !c.env.TOKEN_ENCRYPTION_KEY) {
    return failure("not_configured");
  }

  const userId = await c.env.CACHE.get(`oauth:${state}`);
  if (!userId) return failure("expired_state");
  await c.env.CACHE.delete(`oauth:${state}`);

  let tokenResponse: {
    access_token?: string;
    scope?: string;
    token_type?: string;
    error?: string;
  };

  try {
    const response = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "devtrack",
      },
      body: JSON.stringify({
        client_id: c.env.GITHUB_CLIENT_ID,
        client_secret: c.env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: `${appUrl}/api/github/oauth/callback`,
      }),
    });
    tokenResponse = (await response.json()) as typeof tokenResponse;
  } catch {
    return failure("github_unreachable");
  }

  if (!tokenResponse.access_token) {
    return failure(tokenResponse.error ?? "token_exchange_failed");
  }

  let githubUser: { id: number; login: string };
  try {
    const response = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${tokenResponse.access_token}`,
        "User-Agent": "devtrack",
      },
    });
    if (!response.ok) return failure("profile_fetch_failed");
    githubUser = (await response.json()) as typeof githubUser;
  } catch {
    return failure("github_unreachable");
  }

  const sealed = await sealSecret(tokenResponse.access_token, c.env.TOKEN_ENCRYPTION_KEY);

  await c.env.DB.prepare(
    `INSERT INTO github_integrations
       (id, user_id, github_user_id, github_login, access_token, scopes, token_type, connected_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       github_user_id = excluded.github_user_id,
       github_login = excluded.github_login,
       access_token = excluded.access_token,
       scopes = excluded.scopes,
       token_type = excluded.token_type,
       connected_at = excluded.connected_at,
       last_synced_at = NULL`
  )
    .bind(
      randomId("ghint"),
      userId,
      String(githubUser.id),
      githubUser.login,
      sealed,
      tokenResponse.scope ?? null,
      tokenResponse.token_type ?? "bearer",
      new Date().toISOString()
    )
    .run();

  await logAudit(c, "github.connected", {
    actorUserId: userId,
    targetType: "user",
    targetId: userId,
    metadata: { login: githubUser.login },
  });

  return c.redirect(`${appUrl}/settings/integrations?github=connected`, 302);
});

githubRoutes.delete("/integration", async (c) => {
  const user = requireUser(c);
  const row = await integrationRow(c.env.DB, user.id);
  if (!row) {
    return ok(c, { success: true });
  }
  await c.env.DB.prepare("DELETE FROM github_integrations WHERE user_id = ?").bind(user.id).run();
  await logAudit(c, "github.disconnected", {
    actorUserId: user.id,
    targetType: "user",
    targetId: user.id,
    metadata: { login: row.github_login },
  });
  return ok(c, { success: true });
});

/** Repositories the user can import, with a flag for the ones already imported. */
githubRoutes.get("/repositories", async (c) => {
  const user = requireUser(c);
  const token = await tokenForUser(c.env, user.id);
  if (!token) {
    throw new HttpError(
      400,
      "github_not_connected",
      "Connect GitHub to list your repositories, or import a public repository by its owner and name."
    );
  }

  await enforceRateLimit(c, { name: "github-list-repos", limit: 30, windowSeconds: 60 * 60 });

  const [repos, imported] = await Promise.all([
    listGithubRepos(token),
    c.env.DB.prepare(
      "SELECT id, github_full_name FROM repositories WHERE owner_user_id = ? AND github_full_name IS NOT NULL"
    )
      .bind(user.id)
      .all<{ id: string; github_full_name: string }>(),
  ]);

  const importedByFullName = new Map(
    imported.results.map((row) => [row.github_full_name.toLowerCase(), row.id])
  );

  const repositories: GithubRepository[] = repos.slice(0, 100).map((repo) => ({
    githubId: String(repo.id),
    fullName: repo.full_name,
    name: repo.name,
    description: repo.description,
    isPrivate: repo.private,
    defaultBranch: repo.default_branch,
    language: repo.language,
    stars: repo.stargazers_count,
    updatedAt: repo.updated_at,
    importedId: importedByFullName.get(repo.full_name.toLowerCase()) ?? null,
  }));

  const status: GithubIntegrationStatus = {
    configured: githubOAuthConfigured(c.env) && githubTokenKeyConfigured(c.env),
    connected: Boolean(await integrationRow(c.env.DB, user.id)),
    login: null,
    scopes: null,
    connectedAt: null,
    lastSyncedAt: null,
  };

  return ok(c, { repositories, configured: status.configured });
});
