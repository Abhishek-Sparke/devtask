import type { Bindings } from "../types";
import { randomId } from "./crypto";
import {
  fetchGithubBranches,
  fetchGithubCommitDetail,
  fetchGithubCommits,
  fetchGithubRepo,
  tokenForUser,
} from "./github";
import type { RepositoryRow } from "./repository";

export interface SyncResult {
  branches: number;
  commits: number;
  defaultBranch: string;
}

/**
 * Copies repository metadata, branch heads and recent commit history from
 * GitHub into D1. File content is not copied: the code browser reads it from
 * GitHub on demand, so D1 stays inside the free row and size limits.
 */
export async function syncRepository(
  env: Bindings,
  repo: RepositoryRow,
  options: { maxCommits?: number; fetchStats?: boolean } = {}
): Promise<SyncResult> {
  if (!repo.github_full_name) {
    throw new Error("Repository is not linked to GitHub");
  }

  const token = await tokenForUser(env, repo.owner_user_id);
  const fullName = repo.github_full_name;
  const meta = await fetchGithubRepo(fullName, token);
  const defaultBranch = meta.default_branch || repo.default_branch || "main";

  const branches = await fetchGithubBranches(fullName, token).catch(() => []);
  const statements: D1PreparedStatement[] = [];

  for (const branch of branches) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO branches (id, repository_id, name, is_default, head_sha)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (repository_id, name) DO UPDATE SET
           is_default = excluded.is_default,
           head_sha = excluded.head_sha,
           updated_at = datetime('now')`
      ).bind(
        randomId("brn"),
        repo.id,
        branch.name,
        branch.name === defaultBranch ? 1 : 0,
        branch.commit.sha
      )
    );
  }

  if (branches.length === 0) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO branches (id, repository_id, name, is_default, head_sha)
         VALUES (?, ?, ?, 1, NULL)
         ON CONFLICT (repository_id, name) DO UPDATE SET is_default = 1, updated_at = datetime('now')`
      ).bind(randomId("brn"), repo.id, defaultBranch)
    );
  }

  // D1 rows use "YYYY-MM-DD HH:MM:SS" UTC. Keep that shape so list sorting and
  // cursors behave the same for native and imported repositories.
  const updatedAt = new Date(meta.updated_at).toISOString().replace("T", " ").slice(0, 19);

  statements.push(
    env.DB.prepare(
      `UPDATE repositories SET default_branch = ?, description = COALESCE(description, ?),
         updated_at = ? WHERE id = ?`
    ).bind(defaultBranch, meta.description, updatedAt, repo.id)
  );

  const commits = await fetchGithubCommits(fullName, defaultBranch, token, options.maxCommits ?? 15);

  const existing = await env.DB.prepare(
    `SELECT sha FROM commits WHERE repository_id = ? AND sha IN (${commits.map(() => "?").join(",") || "''"})`
  )
    .bind(repo.id, ...commits.map((commit) => commit.sha))
    .all<{ sha: string }>();
  const known = new Set(existing.results.map((row) => row.sha));

  const fresh = commits.filter((commit) => !known.has(commit.sha));
  const withStats = new Set<string>();

  if (options.fetchStats !== false) {
    await Promise.all(
      fresh.slice(0, 10).map(async (commit) => {
        try {
          const detail = await fetchGithubCommitDetail(fullName, commit.sha, token);
          commit.stats = detail.stats
            ? {
                additions: detail.stats.additions,
                deletions: detail.stats.deletions,
                total: detail.stats.total,
              }
            : undefined;
          commit.files = detail.files ?? [];
          withStats.add(commit.sha);
        } catch {
          // Commit details are optional; history still shows without them.
        }
      })
    );
  }

  for (const commit of commits) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO commits (id, repository_id, sha, branch_name, message, author_name,
            author_email, author_login, committed_at, additions, deletions, files_changed, html_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (repository_id, sha) DO UPDATE SET
           message = excluded.message,
           additions = CASE WHEN excluded.additions > 0 OR ? THEN excluded.additions ELSE commits.additions END,
           deletions = CASE WHEN excluded.deletions > 0 OR ? THEN excluded.deletions ELSE commits.deletions END,
           files_changed = CASE WHEN excluded.files_changed > 0 OR ? THEN excluded.files_changed ELSE commits.files_changed END`
      ).bind(
        randomId("cmt"),
        repo.id,
        commit.sha,
        defaultBranch,
        commit.commit.message,
        commit.commit.author?.name ?? "Unknown",
        commit.commit.author?.email ?? null,
        commit.author?.login ?? null,
        commit.commit.author?.date ?? new Date().toISOString(),
        commit.stats?.additions ?? 0,
        commit.stats?.deletions ?? 0,
        withStats.has(commit.sha) ? (commit.files?.length ?? 0) : 0,
        commit.html_url,
        withStats.has(commit.sha) ? 1 : 0,
        withStats.has(commit.sha) ? 1 : 0,
        withStats.has(commit.sha) ? 1 : 0
      )
    );
  }

  if (statements.length > 0) {
    await env.DB.batch(statements);
  }

  await env.DB.prepare(
    "UPDATE github_integrations SET last_synced_at = ? WHERE user_id = ?"
  )
    .bind(new Date().toISOString(), repo.owner_user_id)
    .run();

  return { branches: branches.length, commits: fresh.length, defaultBranch };
}
