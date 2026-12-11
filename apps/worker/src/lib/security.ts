import type { Context } from "hono";
import { HttpError } from "./http";
import type { AppEnv, SessionUserRow } from "../types";

export function clientIp(c: Context<AppEnv>): string {
  return c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "unknown";
}

interface RateLimitOptions {
  name: string;
  limit: number;
  windowSeconds: number;
  /** Adds a subject to the bucket key, for example the submitted email. */
  subject?: string;
}

/**
 * Fixed-window rate limit stored in D1 so that it works on every instance
 * without extra services. The table is swept by the scheduled handler.
 */
export async function enforceRateLimit(
  c: Context<AppEnv>,
  { name, limit, windowSeconds, subject }: RateLimitOptions
): Promise<void> {
  const bucket = `${name}:${subject ?? clientIp(c)}`.slice(0, 200);
  const db = c.env.DB;
  const now = new Date();

  await db
    .prepare(
      `INSERT INTO rate_limits (bucket, count, window_start, expires_at)
       VALUES (?, 1, ?, ?)
       ON CONFLICT (bucket) DO UPDATE SET
         count = CASE WHEN rate_limits.expires_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
         window_start = CASE WHEN rate_limits.expires_at <= ? THEN ? ELSE rate_limits.window_start END,
         expires_at = CASE WHEN rate_limits.expires_at <= ? THEN ? ELSE rate_limits.expires_at END`
    )
    .bind(
      bucket,
      now.toISOString(),
      new Date(now.getTime() + windowSeconds * 1000).toISOString(),
      now.toISOString(),
      now.toISOString(),
      now.toISOString(),
      now.toISOString(),
      new Date(now.getTime() + windowSeconds * 1000).toISOString()
    )
    .run();

  const row = await db
    .prepare("SELECT count FROM rate_limits WHERE bucket = ?")
    .bind(bucket)
    .first<{ count: number }>();

  if (row && row.count > limit) {
    throw new HttpError(429, "rate_limited", "Too many requests. Wait a moment and try again.");
  }
}

export function requireUser(c: Context<AppEnv>): SessionUserRow {
  const user = c.get("user");
  if (!user) {
    throw new HttpError(401, "unauthenticated", "Sign in to continue.");
  }
  return user;
}

export function requestId(): string {
  return crypto.randomUUID();
}
