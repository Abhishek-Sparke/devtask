import { Hono } from "hono";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  RESERVED_USERNAMES,
  type SessionUser,
} from "@devtrack/shared";
import { HttpError, ok, parseBody } from "../lib/http";
import {
  burnPasswordTime,
  configuredIterations,
  hashPassword,
  randomHex,
  randomId,
  sha256Hex,
  verifyPassword,
} from "../lib/crypto";
import { enforceRateLimit } from "../lib/security";
import { createSession, deleteAllSessions, destroySession } from "../lib/session";
import { logAudit, toSessionUser } from "../lib/audit";
import type { AppEnv, SessionUserRow } from "../types";

export const authRoutes = new Hono<AppEnv>();

const USER_SELECT = `SELECT u.id, u.email, u.username, u.name, u.bio, u.location, u.website, u.company,
       u.avatar_url, u.email_verified, u.created_at,
       p.theme, p.email_notifications, p.notification_digest
  FROM users u LEFT JOIN user_preferences p ON p.user_id = u.id`;

authRoutes.post("/register", async (c) => {
  await enforceRateLimit(c, { name: "register", limit: 10, windowSeconds: 60 * 60 });
  const input = await parseBody(c, registerSchema);

  if (RESERVED_USERNAMES.includes(input.username.toLowerCase())) {
    throw new HttpError(422, "validation_failed", "Some fields are not valid.", {
      username: "This username is reserved.",
    });
  }

  const existing = await c.env.DB.prepare(
    "SELECT email, username FROM users WHERE email = ? OR lower(username) = lower(?)"
  )
    .bind(input.email, input.username)
    .first<{ email: string; username: string }>();

  if (existing) {
    const field = existing.email === input.email ? "email" : "username";
    throw new HttpError(409, "already_exists", "An account with these details already exists.", {
      [field]: field === "email" ? "This email is already registered." : "This username is taken.",
    });
  }

  const userId = randomId("usr");
  const passwordHash = await hashPassword(input.password, configuredIterations(c.env.PASSWORD_ITERATIONS));

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO users (id, email, username, name, password_hash) VALUES (?, ?, ?, ?, ?)`
    ).bind(userId, input.email, input.username, input.name, passwordHash),
    c.env.DB.prepare(
      `INSERT INTO user_preferences (user_id, theme) VALUES (?, 'dark')`
    ).bind(userId),
  ]);

  await logAudit(c, "user.registered", { actorUserId: userId, targetType: "user", targetId: userId });
  await createSession(c, userId);

  const row = await c.env.DB.prepare(`${USER_SELECT} WHERE u.id = ?`).bind(userId).first<SessionUserRow>();
  return ok<{ user: SessionUser }>(c, { user: toSessionUser(row!) }, 201);
});

authRoutes.post("/login", async (c) => {
  await enforceRateLimit(c, { name: "login-ip", limit: 30, windowSeconds: 60 * 10 });
  const input = await parseBody(c, loginSchema);
  await enforceRateLimit(c, {
    name: "login-account",
    limit: 10,
    windowSeconds: 60 * 10,
    subject: input.email,
  });

  const row = await c.env.DB.prepare(
    `SELECT u.id, u.password_hash, u.email, u.username, u.name, u.bio, u.location, u.website,
            u.company, u.avatar_url, u.email_verified, u.created_at,
            p.theme, p.email_notifications, p.notification_digest
       FROM users u LEFT JOIN user_preferences p ON p.user_id = u.id
      WHERE u.email = ?`
  )
    .bind(input.email)
    .first<SessionUserRow & { password_hash: string }>();

  if (!row) {
    await burnPasswordTime(input.password, configuredIterations(c.env.PASSWORD_ITERATIONS));
    throw new HttpError(401, "invalid_credentials", "Email or password is not correct.");
  }

  const valid = await verifyPassword(input.password, row.password_hash);
  if (!valid) {
    throw new HttpError(401, "invalid_credentials", "Email or password is not correct.");
  }

  await createSession(c, row.id);
  await logAudit(c, "user.logged_in", { actorUserId: row.id, targetType: "user", targetId: row.id });

  const { password_hash: _hash, ...user } = row;
  return ok<{ user: SessionUser }>(c, { user: toSessionUser(user) });
});

authRoutes.post("/logout", async (c) => {
  const user = c.get("user");
  await destroySession(c);
  if (user) {
    await logAudit(c, "user.logged_out", { actorUserId: user.id, targetType: "user", targetId: user.id });
  }
  return ok(c, { success: true });
});

authRoutes.post("/forgot-password", async (c) => {
  await enforceRateLimit(c, { name: "forgot-password", limit: 5, windowSeconds: 60 * 15 });
  const input = await parseBody(c, forgotPasswordSchema);

  const user = await c.env.DB.prepare("SELECT id, username FROM users WHERE email = ?")
    .bind(input.email)
    .first<{ id: string; username: string }>();

  // Always answer the same way so the endpoint does not reveal registered emails.
  const response: { success: true; resetToken?: string } = { success: true };

  if (user) {
    const token = randomHex(32);
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?)`
    )
      .bind(
        randomId("prt"),
        user.id,
        tokenHash,
        new Date(Date.now() + 60 * 60 * 1000).toISOString()
      )
      .run();

    await logAudit(c, "user.password_reset_requested", {
      actorUserId: user.id,
      targetType: "user",
      targetId: user.id,
    });

    // No email provider is configured yet. In development the link is printed
    // to the worker log and returned, so the flow is testable end to end.
    const link = `${c.env.APP_URL}/reset-password?token=${token}`;
    if (c.env.ENVIRONMENT === "development") {
      console.log(`[devtrack] password reset link for ${input.email}: ${link}`);
      response.resetToken = token;
    }
  }

  return ok(c, response);
});

authRoutes.post("/reset-password", async (c) => {
  await enforceRateLimit(c, { name: "reset-password", limit: 10, windowSeconds: 60 * 15 });
  const input = await parseBody(c, resetPasswordSchema);
  const tokenHash = await sha256Hex(input.token);

  const record = await c.env.DB.prepare(
    `SELECT id, user_id FROM password_reset_tokens
      WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
      LIMIT 1`
  )
    .bind(tokenHash, new Date().toISOString())
    .first<{ id: string; user_id: string }>();

  if (!record) {
    throw new HttpError(400, "invalid_token", "This reset link is not valid or has expired.");
  }

  const passwordHash = await hashPassword(input.password, configuredIterations(c.env.PASSWORD_ITERATIONS));
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").bind(
      passwordHash,
      record.user_id
    ),
    c.env.DB.prepare("UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?").bind(
      record.id
    ),
  ]);

  await deleteAllSessions(c.env.DB, record.user_id);
  await logAudit(c, "user.password_reset", {
    actorUserId: record.user_id,
    targetType: "user",
    targetId: record.user_id,
  });

  return ok(c, { success: true });
});
