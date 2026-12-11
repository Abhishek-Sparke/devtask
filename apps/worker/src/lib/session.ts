import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import { randomHex, sha256Hex } from "./crypto";
import type { AppEnv, SessionUserRow } from "../types";

export const SESSION_COOKIE = "devtrack_session";
const SESSION_DAYS = 30;

function cookieSecure(appUrl: string): boolean {
  return appUrl.startsWith("https://");
}

export async function createSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const token = randomHex(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await c.env.DB.prepare(
    `INSERT INTO user_sessions (id, user_id, token_hash, user_agent, ip_address, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(
      `sess_${randomHex(10)}`,
      userId,
      tokenHash,
      (c.req.header("user-agent") ?? "").slice(0, 300),
      (c.req.header("cf-connecting-ip") ?? "").slice(0, 60),
      expiresAt.toISOString()
    )
    .run();

  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(c.env.APP_URL),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function loadSession(c: Context<AppEnv>): Promise<SessionUserRow | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.username, u.name, u.bio, u.location, u.website, u.company,
            u.avatar_url, u.email_verified, u.created_at,
            p.theme, p.email_notifications, p.notification_digest,
            s.id AS session_id, s.expires_at
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_preferences p ON p.user_id = u.id
      WHERE s.token_hash = ? AND s.expires_at > ?
      LIMIT 1`
  )
    .bind(tokenHash, new Date().toISOString())
    .first<SessionUserRow & { session_id: string; expires_at: string }>();

  if (!row) return null;

  c.set("sessionId", row.session_id);

  // Keep "last used" fresh, but write at most once per hour to save D1 writes.
  await c.env.DB.prepare(
    `UPDATE user_sessions SET last_used_at = datetime('now')
      WHERE id = ? AND last_used_at < datetime('now', '-1 hour')`
  )
    .bind(row.session_id)
    .run();

  const { session_id: _sessionId, expires_at: _expiresAt, ...user } = row;
  return user;
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(tokenHash).run();
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

export async function deleteAllSessions(db: D1Database, userId: string): Promise<void> {
  await db.prepare("DELETE FROM user_sessions WHERE user_id = ?").bind(userId).run();
}
