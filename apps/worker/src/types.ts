export interface Bindings {
  DB: D1Database;
  CACHE: KVNamespace;
  APP_URL: string;
  ENVIRONMENT: string;
  /** Optional PBKDF2 cost. Defaults to 100000 in code. */
  PASSWORD_ITERATIONS?: string;
  /** GitHub OAuth app. Without these, GitHub connect returns 503. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** Optional server-side GitHub token for public imports without OAuth. */
  GITHUB_TOKEN?: string;
  /** HMAC secret for GitHub webhook deliveries. */
  GITHUB_WEBHOOK_SECRET?: string;
  /** Base64 32-byte AES-GCM key for stored GitHub tokens. */
  TOKEN_ENCRYPTION_KEY?: string;
}

export interface SessionUserRow {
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
}

export type Variables = {
  user: SessionUserRow | null;
  sessionId: string | null;
  requestId: string;
};

export type AppEnv = { Bindings: Bindings; Variables: Variables };
