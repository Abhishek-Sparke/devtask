import { randomId } from "./crypto";
import type { Context } from "hono";
import type { AppEnv } from "../types";
import type { PublicUser, SessionUser } from "@devtrack/shared";

export async function logAudit(
  c: Context<AppEnv>,
  action: string,
  options: {
    actorUserId?: string | null;
    targetType?: string;
    targetId?: string;
    metadata?: Record<string, unknown>;
  } = {}
): Promise<void> {
  await c.env.DB.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, metadata, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      randomId("audit"),
      options.actorUserId ?? null,
      action,
      options.targetType ?? null,
      options.targetId ?? null,
      options.metadata ? JSON.stringify(options.metadata) : null,
      (c.req.header("cf-connecting-ip") ?? "").slice(0, 60)
    )
    .run();
}

export function toPublicUser(row: {
  id: string;
  username: string;
  name: string;
  bio: string | null;
  location: string | null;
  website: string | null;
  company: string | null;
  avatar_url: string | null;
  created_at: string;
}): PublicUser {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    bio: row.bio,
    location: row.location,
    website: row.website,
    company: row.company,
    avatarUrl: row.avatar_url,
    createdAt: row.created_at,
  };
}

export function toSessionUser(row: {
  id: string;
  email: string;
  username: string;
  name: string;
  bio: string | null;
  location: string | null;
  website: string | null;
  company: string | null;
  avatar_url: string | null;
  email_verified: number;
  created_at: string;
  theme: string | null;
  email_notifications: number | null;
  notification_digest: string | null;
}): SessionUser {
  const theme = row.theme === "light" || row.theme === "system" ? row.theme : "dark";
  const digest =
    row.notification_digest === "off" || row.notification_digest === "weekly"
      ? row.notification_digest
      : "daily";

  return {
    ...toPublicUser(row),
    email: row.email,
    emailVerified: row.email_verified === 1,
    preferences: {
      theme,
      emailNotifications: row.email_notifications !== 0,
      notificationDigest: digest,
    },
  };
}
