import { Hono } from "hono";
import {
  updatePreferencesSchema,
  updateProfileSchema,
  type ProfileData,
  type SessionUser,
} from "@devtrack/shared";
import { HttpError, ok, parseBody } from "../lib/http";
import { enforceRateLimit, requireUser } from "../lib/security";
import { logAudit, toPublicUser, toSessionUser } from "../lib/audit";
import type { AppEnv, SessionUserRow } from "../types";

export const userRoutes = new Hono<AppEnv>();

const USER_SELECT = `SELECT u.id, u.email, u.username, u.name, u.bio, u.location, u.website, u.company,
       u.avatar_url, u.email_verified, u.created_at,
       p.theme, p.email_notifications, p.notification_digest
  FROM users u LEFT JOIN user_preferences p ON p.user_id = u.id`;

userRoutes.get("/me", async (c) => {
  requireUser(c);
  const row = await c.env.DB.prepare(`${USER_SELECT} WHERE u.id = ?`)
    .bind(c.get("user")!.id)
    .first<SessionUserRow>();
  return ok<{ user: SessionUser }>(c, { user: toSessionUser(row!) });
});

userRoutes.patch("/me", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "profile-update", limit: 30, windowSeconds: 60 * 5 });
  const input = await parseBody(c, updateProfileSchema);

  const fields: string[] = [];
  const values: Array<string | null> = [];
  const map: Record<string, string | null | undefined> = {
    name: input.name,
    bio: input.bio,
    location: input.location,
    website: input.website,
    company: input.company,
    avatar_url: input.avatarUrl,
  };

  for (const [column, value] of Object.entries(map)) {
    if (value !== undefined) {
      fields.push(`${column} = ?`);
      values.push(value === "" ? null : value);
    }
  }

  if (fields.length === 0) {
    throw new HttpError(422, "validation_failed", "Send at least one field to update.");
  }

  await c.env.DB.prepare(
    `UPDATE users SET ${fields.join(", ")}, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(...values, user.id)
    .run();

  await logAudit(c, "user.profile_updated", {
    actorUserId: user.id,
    targetType: "user",
    targetId: user.id,
    metadata: { fields: Object.keys(input) },
  });

  const row = await c.env.DB.prepare(`${USER_SELECT} WHERE u.id = ?`)
    .bind(user.id)
    .first<SessionUserRow>();
  return ok<{ user: SessionUser }>(c, { user: toSessionUser(row!) });
});

userRoutes.patch("/me/preferences", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, updatePreferencesSchema);
  const current = await c.env.DB.prepare(
    "SELECT theme, email_notifications, notification_digest FROM user_preferences WHERE user_id = ?"
  )
    .bind(user.id)
    .first<{ theme: string; email_notifications: number; notification_digest: string }>();

  await c.env.DB.prepare(
    `INSERT INTO user_preferences (user_id, theme, email_notifications, notification_digest)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       theme = excluded.theme,
       email_notifications = excluded.email_notifications,
       notification_digest = excluded.notification_digest,
       updated_at = datetime('now')`
  )
    .bind(
      user.id,
      input.theme ?? current?.theme ?? "dark",
      (input.emailNotifications ?? current?.email_notifications === 1) ? 1 : 0,
      input.notificationDigest ?? current?.notification_digest ?? "daily"
    )
    .run();

  const row = await c.env.DB.prepare(`${USER_SELECT} WHERE u.id = ?`)
    .bind(user.id)
    .first<SessionUserRow>();
  return ok<{ user: SessionUser }>(c, { user: toSessionUser(row!) });
});

userRoutes.get("/:username", async (c) => {
  const username = c.req.param("username");
  const viewer = c.get("user");

  const row = await c.env.DB.prepare(
    `SELECT id, username, name, bio, location, website, company, avatar_url, created_at
       FROM users WHERE lower(username) = lower(?) LIMIT 1`
  )
    .bind(username)
    .first<Parameters<typeof toPublicUser>[0]>();

  if (!row) {
    throw new HttpError(404, "not_found", "This user does not exist.");
  }

  const isSelf = viewer?.id === row.id;

  const repositories = await c.env.DB.prepare(
    `SELECT r.id, r.name, r.description, r.visibility, r.default_branch, r.updated_at, r.source,
            u.username AS owner_username
       FROM repositories r
       JOIN users u ON u.id = r.owner_user_id
      WHERE r.owner_user_id = ? AND r.is_archived = 0
        AND (r.visibility = 'public' OR ? = 1)
      ORDER BY r.updated_at DESC LIMIT 12`
  )
    .bind(row.id, isSelf ? 1 : 0)
    .all<{
      id: string;
      name: string;
      description: string | null;
      visibility: "public" | "private";
      default_branch: string;
      updated_at: string;
      source: "native" | "github";
      owner_username: string;
    }>();

  const organizations = await c.env.DB.prepare(
    `SELECT o.id, o.name, o.slug, m.role
       FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = ? ORDER BY o.name LIMIT 20`
  )
    .bind(row.id)
    .all<{ id: string; name: string; slug: string; role: string }>();

  const activity = await c.env.DB.prepare(
    `SELECT substr(created_at, 1, 10) AS date, count(*) AS count
       FROM audit_logs
      WHERE actor_user_id = ? AND created_at >= datetime('now', '-84 days')
      GROUP BY date ORDER BY date`
  )
    .bind(row.id)
    .all<{ date: string; count: number }>();

  const payload: ProfileData = {
    user: toPublicUser(row),
    repositories: repositories.results.map((repo) => ({
      id: repo.id,
      name: repo.name,
      description: repo.description,
      visibility: repo.visibility,
      defaultBranch: repo.default_branch,
      updatedAt: repo.updated_at,
      ownerUsername: repo.owner_username,
      source: repo.source,
    })),
    organizations: organizations.results,
    contributions: activity.results,
    isSelf,
  };

  return ok<ProfileData>(c, payload);
});
