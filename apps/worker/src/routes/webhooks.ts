import { Hono } from "hono";
import { HttpError, ok } from "../lib/http";
import { randomHex, safeEqual } from "../lib/crypto";
import type { AppEnv } from "../types";

export const webhookRoutes = new Hono<AppEnv>();

const MAX_PAYLOAD_BYTES = 200_000;

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
}

interface PushPayload {
  ref?: string;
  after?: string;
  repository?: {
    full_name?: string;
    default_branch?: string;
    updated_at?: string;
  };
}

/**
 * GitHub webhook receiver. The signature is checked with GITHUB_WEBHOOK_SECRET
 * before the body is stored, so an unsigned caller cannot write events.
 */
webhookRoutes.post("/github", async (c) => {
  const secret = c.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) {
    throw new HttpError(
      503,
      "webhook_not_configured",
      "Webhooks are not configured. Set GITHUB_WEBHOOK_SECRET."
    );
  }

  const body = await c.req.text();
  if (body.length > MAX_PAYLOAD_BYTES) {
    throw new HttpError(413, "payload_too_large", "The webhook payload is too large.");
  }

  const signature = c.req.header("x-hub-signature-256") ?? "";
  const expected = `sha256=${await hmacSha256(secret, body)}`;
  if (!signature || !safeEqual(signature.toLowerCase(), expected.toLowerCase())) {
    throw new HttpError(401, "invalid_signature", "The webhook signature is not valid.");
  }

  const event = c.req.header("x-github-event") ?? "unknown";
  const deliveryId = c.req.header("x-github-delivery") ?? null;

  let payload: PushPayload = {};
  try {
    payload = JSON.parse(body) as PushPayload;
  } catch {
    throw new HttpError(400, "invalid_json", "The webhook payload must be valid JSON.");
  }

  const fullName = payload.repository?.full_name ?? null;
  const repository = fullName
    ? await c.env.DB.prepare(
        "SELECT id, default_branch FROM repositories WHERE lower(github_full_name) = lower(?) LIMIT 1"
      )
        .bind(fullName)
        .first<{ id: string; default_branch: string }>()
    : null;

  let status: "processed" | "ignored" = "ignored";

  if (repository && event === "push") {
    const branch = (payload.ref ?? "").replace(/^refs\/heads\//, "");
    const sha = payload.after;

    if (branch && sha) {
      await c.env.DB.prepare(
        `INSERT INTO branches (id, repository_id, name, is_default, head_sha)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (repository_id, name) DO UPDATE SET
           head_sha = excluded.head_sha,
           updated_at = datetime('now')`
      )
        .bind(
          `brn_${randomHex(12)}`,
          repository.id,
          branch,
          branch === repository.default_branch ? 1 : 0,
          sha
        )
        .run();
    }

    await c.env.DB.prepare("UPDATE repositories SET updated_at = datetime('now') WHERE id = ?")
      .bind(repository.id)
      .run();
    status = "processed";
  }

  await c.env.DB.prepare(
    `INSERT INTO webhook_events (id, delivery_id, event, action, repository_id, status, payload, processed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      `whk_${randomHex(12)}`,
      deliveryId,
      event,
      payload.ref ?? null,
      repository?.id ?? null,
      status,
      body,
      new Date().toISOString()
    )
    .run();

  return ok(c, { status }, 202);
});
