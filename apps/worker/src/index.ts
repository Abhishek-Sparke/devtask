import { Hono } from "hono";
import { cors } from "hono/cors";
import { HttpError, errorBody } from "./lib/http";
import { loadSession } from "./lib/session";
import { requestId } from "./lib/security";
import { authRoutes } from "./routes/auth";
import { userRoutes } from "./routes/users";
import { repositoryRoutes } from "./routes/repositories";
import { dashboardRoutes } from "./routes/dashboard";
import { githubRoutes } from "./routes/github";
import { webhookRoutes } from "./routes/webhooks";
import { issueRoutes } from "./routes/issues";
import { pullRoutes } from "./routes/pulls";
import { workRoutes } from "./routes/work";
import { organizationRoutes } from "./routes/organizations";
import { projectRoutes } from "./routes/projects";
import { searchRoutes } from "./routes/search";
import { insightRoutes } from "./routes/insights";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  c.set("user", null);
  c.set("sessionId", null);
  c.set("requestId", requestId());
  await next();
  c.header("X-Request-Id", c.get("requestId"));
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Frame-Options", "DENY");
});

app.use(
  "/api/*",
  cors({
    origin: (origin, c) => (origin === c.env.APP_URL ? origin : null),
    credentials: true,
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type"],
  })
);

// Load the session for every request. Auth routes then call requireUser when needed.
app.use("/api/*", async (c, next) => {
  const publicPaths = [
    "/api/auth/register",
    "/api/auth/login",
    "/api/auth/logout",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/github/oauth/callback",
    "/api/webhooks/github",
    "/api/health",
  ];
  const path = new URL(c.req.url).pathname;
  if (!publicPaths.includes(path)) {
    const user = await loadSession(c);
    c.set("user", user);
  } else {
    // Logout needs the session so the audit log names the right user.
    if (path === "/api/auth/logout") {
      c.set("user", await loadSession(c));
    }
  }
  await next();
});

// Basic CSRF guard: a state-changing browser request must come from the app origin.
app.use("/api/*", async (c, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method) || c.req.path.startsWith("/api/webhooks/")) {
    await next();
    return;
  }
  const origin = c.req.header("origin");
  if (origin) {
    const allowed = new Set<string>([new URL(c.env.APP_URL).origin]);

    // A browser cannot fake Origin or X-Forwarded-* headers, so the request's
    // own host is a safe second allowance behind a trusted proxy (preview host,
    // Worker route on the same hostname). Any other origin is rejected.
    const host = c.req.header("x-forwarded-host") ?? c.req.header("host");
    const proto = c.req.header("x-forwarded-proto") ?? new URL(c.env.APP_URL).protocol.slice(0, -1);
    if (host) allowed.add(`${proto}://${host}`);

    if (!allowed.has(origin)) {
      throw new HttpError(403, "invalid_origin", "This origin is not allowed.");
    }
  }
  await next();
});

app.get("/api/health", (c) =>
  c.json({ data: { status: "ok", service: "devtrack-api", time: new Date().toISOString() } })
);

app.route("/api/auth", authRoutes);
app.route("/api/users", userRoutes);
app.route("/api/repositories", repositoryRoutes);
app.route("/api/repositories", issueRoutes);
app.route("/api/repositories", pullRoutes);
app.route("/api/repositories", projectRoutes);
app.route("/api/repositories", insightRoutes);
app.route("/api/search", searchRoutes);
app.route("/api/organizations", organizationRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/github", githubRoutes);
app.route("/api/webhooks", webhookRoutes);
app.route("/api", workRoutes);

app.notFound((c) => c.json(errorBody("not_found", "This route does not exist."), 404));

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json(errorBody(err.code, err.message, err.fields), err.status as 400);
  }
  console.error(`[devtrack] ${c.get("requestId")}:`, err);
  return c.json(errorBody("internal_error", "Something went wrong. Try again."), 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: { DB: D1Database }, ctx: ExecutionContext) {
    ctx.waitUntil(
      env.DB.prepare("DELETE FROM rate_limits WHERE expires_at < ?")
        .bind(new Date().toISOString())
        .run()
        .then(() =>
          env.DB.prepare("DELETE FROM user_sessions WHERE expires_at < ?")
            .bind(new Date().toISOString())
            .run()
        )
        .then(() =>
          env.DB.prepare("DELETE FROM webhook_events WHERE received_at < datetime('now', '-30 days')").run()
        )
        .then(() =>
          env.DB.prepare(
            "DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < datetime('now', '-90 days')"
          ).run()
        )
    );
  },
};
