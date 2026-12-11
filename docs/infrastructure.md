# Infrastructure and free-tier check

Checked on 11 December 2026 against the official Cloudflare documentation.

## Chosen services

| Layer | Service | Free allowance (documented) |
| --- | --- | --- |
| Frontend | Cloudflare Pages | 500 builds per month, 1 concurrent build, 20 000 files per site, 25 MiB per asset |
| API | Cloudflare Workers | 100 000 requests per day, **10 ms CPU time per request**, 128 MB memory |
| Database | Cloudflare D1 | 5 M rows read per day, 100 000 rows written per day, 5 GB total storage, 10 databases per account |
| Cache and config | Workers KV | 100 000 reads per day, 1 000 writes per day, 1 GB storage |
| File storage | R2 | 10 GB-month storage, 1 M class A operations per month, 10 M class B per month, no egress fee |
| Source control | GitHub | Free plan, unlimited public and private repositories for personal accounts |
| GitHub API | GitHub REST | 60 requests/hour unauthenticated per IP, 5 000/hour per user token |
| CI | GitHub Actions | 2 000 minutes per month for private repositories, free for public repositories |

Sources: `developers.cloudflare.com/workers/platform/pricing`,
`/workers/platform/limits`, `/d1/platform/pricing`, `/kv/platform/pricing`,
`/pages/platform/limits`, `/r2/pricing`,
`docs.github.com/rest/using-the-rest-api/rate-limits-for-the-rest-api`.

## Account requirements

* Cloudflare: sign up with an email address. The Workers Free plan starts without
  a payment method. R2 needs a payment method on file for the free tier in most
  accounts, so **R2 is optional** and is not used yet. Nothing in the current
  build depends on R2.
* GitHub: free account, no card. An OAuth app is free to create.
* No paid service, no paid API and no credit card are required for the parts that
  this build uses (Pages, Workers, D1, KV, GitHub REST).

## Limits that shape the design

1. **10 ms CPU per request on Workers Free.** This is the tightest limit.
   Password hashing with PBKDF2-SHA256 is deliberately expensive. At 100 000
   iterations it needs roughly 50–150 ms of CPU, so *registration, login and
   password reset will hit the CPU limit on the Workers Free plan*.
   Mitigations, in order of preference:
   * Set `PASSWORD_ITERATIONS` to the highest value that stays inside the budget
     and document the weaker cost. Values below 10 000 are rejected by the code.
   * Run the API on a runtime with a larger CPU budget. Workers Paid costs
     $5/month, which breaks the ₹0 rule, so it is not the default choice.
   The iteration count is stored inside each hash, so a change only affects new
   passwords. Existing hashes keep working.
2. **100 000 requests per day.** Session checks are one D1 read. Webhooks replace
   polling, so the request count stays low for a small team.
3. **100 000 rows written per day on D1.** Sessions update `last_used_at` at most
   once per hour per session. An import writes one row per branch and per commit:
   about 20 rows for a small repository, because only the newest 15 commits and
   their statistics are copied. Sync skips known SHAs, so a repeat sync writes
   only branch heads.
4. **5 M rows read per day.** List endpoints use cursor pagination and small page
   sizes (20 by default, 100 maximum). File content is never stored for imported
   repositories, so a large repository cannot fill D1.
5. **KV is cache and short-lived state.** 1 000 writes per day: GitHub responses
   are cached for 60 seconds and OAuth state for 10 minutes, so this budget is
   only reached by heavy browsing. KV never holds source-of-truth data.
6. **GitHub rate limits.** Browsing an imported repository costs one GitHub
   request per directory or file, cached for a minute. Without a connection, the
   60/hour unauthenticated limit is shared by all users behind the Worker IP, so a
   connection or `GITHUB_TOKEN` is strongly recommended. Import fetches metadata,
   branches, one commit list and up to 10 commit details.
7. **Pages builds.** 500 builds per month means no build on every commit to every
   branch. Use production builds on the main branch only.

## Deployment plan

1. Create the D1 database (`wrangler d1 create devtrack-db`), copy its id into
   `apps/worker/wrangler.jsonc`, run `wrangler d1 migrations apply devtrack-db --remote`.
2. Create a KV namespace for `CACHE` and copy its id into the same file.
3. Set `APP_URL` to the public web origin, and add these secrets with
   `wrangler secret put` (never in the repository):
   * `TOKEN_ENCRYPTION_KEY` — `openssl rand -base64 32`
   * `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`
   * `GITHUB_WEBHOOK_SECRET`
   * optional `GITHUB_TOKEN`
4. Create the GitHub OAuth app with callback URL
   `<APP_URL>/api/github/oauth/callback` and scope `read:user repo`. Add a webhook
   for push events with the same `GITHUB_WEBHOOK_SECRET` and the URL
   `<APP_URL>/api/webhooks/github`.
5. Deploy the API with `wrangler deploy`.
6. Deploy the web app to Pages. Next.js on Cloudflare needs an adapter
   (`@opennextjs/cloudflare`, or the older `@cloudflare/next-on-pages`). This is a
   deploy-time step and was **not** performed or tested here because there is no
   Cloudflare account or API token in this environment.
7. Keep the same origin for the web app and `/api` (a Worker route or a rewrite)
   so session cookies stay first-party.

## What was not verified

* No Cloudflare account exists in this environment, so no resource was created and
  no deployment was tested.
* The GitHub OAuth app flow was not run end to end: no client credentials and no
  public callback URL exist here.
* Free-tier numbers change. Re-check the linked pages before a deploy.
* R2 is not provisioned and not used. Its limits above come from documentation.
