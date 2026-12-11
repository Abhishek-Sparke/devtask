# DevTrack

A developer collaboration platform: repositories, code review, issue tracking and
project planning in one workspace. Independent product, original interface.

**Status: Phase 5.** Accounts, authentication, profiles, the dashboard, repository
management, the code browser, commit history, GitHub import, GitHub webhooks,
issues, labels, milestones, pull requests, reviews, branch diffs, notifications,
organizations, roles, teams, project boards, cross-workspace search and repository
insights work against a real database and the real GitHub API. Analytics are
computed from the rows DevTrack stores; no hosted analytics service is used.

## What works today

* Landing page with product, workflow and security sections.
* Email and password registration, sign in, sign out.
* Forgot password and reset password (token flow, no email delivery yet).
* Profile page (`/u/:username`), profile settings, theme and notification choices.
* Dashboard with real counts, recent repositories, account activity and quick
  actions.
* Repositories: create with a README and initial commit, rename, change
  visibility, archive, delete.
* Repository home: branch switch, directory listing, breadcrumbs, README
  rendering, latest commits, about and branch panels.
* Code browser: file view with line numbers, binary detection, 200 KB cap,
  GitHub link for large files.
* Commit history per branch with additions, deletions and file counts, and
  cursor pagination.
* GitHub: OAuth connect (encrypted token), disconnect, import by `owner/name` or
  from the connected account, metadata/branch/commit sync.
* Issues: open, edit, close and reopen, with labels, milestones, assignees,
  comments and filters (state, label, milestone, assignee, search).
* Labels and milestones per repository, with starter labels on every new
  repository and issue counts per label and milestone.
* Pull requests between two recorded branches, with a real diff, draft state,
  requested reviewers, approvals, change requests, general comments and
  file-level review threads.
* Merge checks: open state, non-draft, an available diff, no change requests and
  at least one approval when reviewers were asked.
* Merge: GitHub-backed repositories are merged through the GitHub API with the
  repository owner's token; native repositories copy the head branch files onto
  the base branch and record a commit.
* Cross-repository issue and pull request lists, and a notification inbox with
  read state for assignments, review requests, reviews, merges, organization
  membership and team membership.
* Organizations with an owner, administrator, maintainer, developer and viewer
  role, member management and shared repositories.
* Teams inside an organization, with their own members.
* Project boards per repository: default To do / In progress / Done columns,
  extra columns, cards linked to issues or short notes, drag-and-drop card moves
  and a column menu as the keyboard and touch fallback.
* Search (`/search`) across repositories, issues, pull requests, people and
  organizations. Results follow repository access, so a private repository the
  viewer cannot read never appears.
* Repository Insights tab: open and closed counts, a 12-week activity chart of
  issues, pull requests and commits, label use and contributors.
* Organization settings for the name and description, and team rename, on the
  organization page.
* GitHub webhook receiver with HMAC-SHA256 signature verification.
* Dark theme by default, light theme available, command palette (`Ctrl/⌘ + K`),
  loading skeletons, empty states, error states and toasts.

## What does not work yet

* Email verification and email delivery: no email provider is configured. Accounts
  are stored as unverified, and the reset link is printed to the API log in
  development.
* GitHub OAuth is implemented but **not exercised**, because this environment has
  no OAuth app credentials. Public repository import works without it.
* File editing, upload and native Git push. The code browser is read-only and the
  only native content is the initial README.
* Email notifications. Notification rows are stored and shown in the app, but no
  email is sent, because no provider is configured.
* Merge conflicts. A GitHub merge conflict returns 409; a native merge copies
  the head file state over the base and keeps base-only files.
* No deployment was performed. See `docs/infrastructure.md` for the plan and the
  verified free-tier limits.

## Stack

Next.js 15 (App Router) · TypeScript · Tailwind CSS · shadcn-style components on
Radix UI · Lucide icons · React Hook Form · Zod · Hono on Cloudflare Workers ·
Cloudflare D1 (SQL) · Cloudflare KV (cache and OAuth state) · npm workspaces.

## Project layout

```
apps/web/           Next.js frontend
apps/worker/        Worker API, D1 migrations (migrations/), dev seeds (seeds/)
packages/shared/    Zod schemas and shared API types
docs/               architecture.md, infrastructure.md, progress.md
```

## Run locally

Requirements: Node.js 20 or later. No Cloudflare account is needed for local work;
Wrangler runs D1 and the Worker on this machine.

```bash
npm install

# Terminal 1: apply migrations, then run the API on port 8787
npm run db:migrate:local
npm run dev:api

# Terminal 2: run the web app on port 3000
npm run dev:web
```

Or run both together with `npm run dev`. The web app proxies `/api/*` to
`http://127.0.0.1:8787`, so cookies stay first-party. Open http://localhost:3000.

Optional development seed data (two demo users, one organization, one repository):

```bash
npm run db:seed:dev
```

The script prints the demo credentials. Seed data is for local development only
and never runs against a deployed database.

### Checks

```bash
npm run typecheck    # web and worker
npm run build        # Next.js production build
```

## Environment variables

Worker (`apps/worker/wrangler.jsonc` → `vars`, or `wrangler secret put`):

| Name | Purpose | Default |
| --- | --- | --- |
| `APP_URL` | Public web origin. Used for cookies, CORS, CSRF, reset links and the GitHub callback. It must equal the origin the browser uses, otherwise state-changing requests are rejected with `403 invalid_origin` | `http://localhost:3000` |
| `ENVIRONMENT` | `development` enables the reset link in the API response | `development` |
| `PASSWORD_ITERATIONS` | Optional PBKDF2 cost | `100000` |
| `GITHUB_CLIENT_ID` | GitHub OAuth app client id. Without it, GitHub connect returns 503 | unset |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth app secret (Worker secret) | unset |
| `GITHUB_TOKEN` | Optional server token for public or private imports without OAuth | unset |
| `GITHUB_WEBHOOK_SECRET` | HMAC secret for `/api/webhooks/github` | unset |
| `TOKEN_ENCRYPTION_KEY` | 32 random bytes, base64, for AES-GCM sealing of stored GitHub tokens | unset |

Generate the token key with `openssl rand -base64 32`. For the OAuth app, set the
callback URL to `<APP_URL>/api/github/oauth/callback`.

Web (`apps/web`):

| Name | Purpose | Default |
| --- | --- | --- |
| `API_PROXY_TARGET` | Where `/api/*` is rewritten | `http://127.0.0.1:8787` |

Secrets are never committed. Add them with `wrangler secret put NAME` when a
deployment needs them.

## API

| Method | Route | Notes |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Rate limited, sets a session cookie |
| `POST` | `/api/auth/login` | Rate limited per IP and per account |
| `POST` | `/api/auth/logout` | Clears the session |
| `POST` | `/api/auth/forgot-password` | Always returns the same answer |
| `POST` | `/api/auth/reset-password` | Invalidates other sessions |
| `GET` | `/api/users/me` | Session user with preferences |
| `PATCH` | `/api/users/me` | Profile fields, validated with Zod |
| `PATCH` | `/api/users/me/preferences` | Theme and notification choices |
| `GET` | `/api/users/:username` | Public profile, visible repositories only |
| `GET` | `/api/dashboard` | Counts, recent repositories, activity |
| `GET` | `/api/repositories` | Cursor pagination, 20 per page by default |
| `POST` | `/api/repositories` | Create with optional README and initial commit |
| `POST` | `/api/repositories/import` | Import a GitHub repository |
| `GET` | `/api/repositories/:owner/:name` | Repository detail and viewer role |
| `PATCH` | `/api/repositories/:owner/:name` | Rename, visibility, archive |
| `DELETE` | `/api/repositories/:owner/:name` | Owner only |
| `POST` | `/api/repositories/:owner/:name/sync` | Re-copy branches and commits |
| `GET` | `/api/repositories/:owner/:name/branches` | Branch list with head SHA |
| `GET` | `/api/repositories/:owner/:name/commits` | `?branch=`, `?cursor=`, `?limit=` |
| `GET` | `/api/repositories/:owner/:name/tree` | `?ref=`, `?path=` |
| `GET` | `/api/repositories/:owner/:name/blob` | `?path=`, `?ref=` |
| `GET` | `/api/repositories/:owner/:name/readme` | `?ref=` |
| `GET` | `/api/repositories/:owner/:name/insights` | Totals, 12 week buckets, label use, contributors |
| `GET` | `/api/repositories/:owner/:name/issues` | `?state=`, `?label=`, `?milestone=`, `?assignee=`, `?q=` |
| `POST` | `/api/repositories/:owner/:name/issues` | Title, body, labels, milestone, assignees |
| `GET` | `/api/repositories/:owner/:name/issues/:number` | Issue with comments |
| `PATCH` | `/api/repositories/:owner/:name/issues/:number` | Edit, close or reopen |
| `POST` | `/api/repositories/:owner/:name/issues/:number/comments` | Add a comment |
| `PATCH` `DELETE` | `/api/repositories/:owner/:name/issues/:number/comments/:id` | Author or maintainer |
| `GET` `POST` | `/api/repositories/:owner/:name/labels` | List or create a label |
| `PATCH` `DELETE` | `/api/repositories/:owner/:name/labels/:id` | Edit or delete a label |
| `GET` `POST` | `/api/repositories/:owner/:name/milestones` | List or create a milestone |
| `PATCH` `DELETE` | `/api/repositories/:owner/:name/milestones/:id` | Edit, close or delete |
| `GET` | `/api/repositories/:owner/:name/members` | Assignable members |
| `GET` `POST` | `/api/repositories/:owner/:name/pulls` | List with `?state=`, or create |
| `GET` `PATCH` | `/api/repositories/:owner/:name/pulls/:number` | Detail with diff, or edit and close |
| `POST` | `/api/repositories/:owner/:name/pulls/:number/reviewers` | Request a review |
| `POST` | `/api/repositories/:owner/:name/pulls/:number/reviews` | Approve, request changes or comment |
| `POST` | `/api/repositories/:owner/:name/pulls/:number/comments` | General or file-level comment |
| `POST` | `/api/repositories/:owner/:name/pulls/:number/merge` | Runs the merge checks, then merges |
| `GET` | `/api/issues` | Cross-repository list, `?scope=assigned\|created\|all` |
| `GET` | `/api/pull-requests` | Cross-repository list, `?scope=all\|created\|review` |
| `GET` `POST` | `/api/organizations` | My organizations, or create one |
| `GET` `PATCH` | `/api/organizations/:slug` | Detail with members, teams and repositories; update |
| `POST` | `/api/organizations/:slug/members` | Add a member by username and role |
| `PATCH` `DELETE` | `/api/organizations/:slug/members/:userId` | Change a role or remove a member |
| `POST` | `/api/organizations/:slug/teams` | Create a team |
| `PATCH` `DELETE` | `/api/organizations/:slug/teams/:teamId` | Rename or delete a team |
| `POST` | `/api/organizations/:slug/teams/:teamId/members` | Add an organization member to a team |
| `DELETE` | `/api/organizations/:slug/teams/:teamId/members/:userId` | Remove a team member |
| `GET` `POST` | `/api/repositories/:owner/:name/projects` | List or create a board |
| `DELETE` | `/api/repositories/:owner/:name/projects/:projectId` | Delete a board |
| `POST` | `/api/repositories/:owner/:name/projects/:projectId/columns` | Add a column |
| `DELETE` | `/api/repositories/:owner/:name/projects/:projectId/columns/:columnId` | Delete a column |
| `POST` | `/api/repositories/:owner/:name/projects/:projectId/cards` | Add an issue card or a note card |
| `PATCH` `DELETE` | `/api/repositories/:owner/:name/projects/:projectId/cards/:cardId` | Move or delete a card |
| `GET` | `/api/search` | `?q=` (2–100 characters), `?type=all\|repositories\|issues\|pull-requests\|users\|organizations` |
| `GET` | `/api/notifications` | Inbox with unread count |
| `PATCH` | `/api/notifications/:id` | Mark one as read |
| `POST` | `/api/notifications/read-all` | Mark every notification as read |
| `GET` | `/api/github/status` | Configured and connected state |
| `GET` | `/api/github/oauth/start` | Returns the GitHub authorize URL |
| `GET` | `/api/github/oauth/callback` | GitHub redirect target, validates state |
| `DELETE` | `/api/github/integration` | Disconnect, keeps imported repositories |
| `GET` | `/api/github/repositories` | Importable repositories for the account |
| `POST` | `/api/webhooks/github` | HMAC-verified GitHub delivery receiver |
| `GET` | `/api/health` | Liveness |

Responses use `{ "data": ... }` or `{ "error": { "code", "message", "fields?" } }`.

## Verified in this build

These checks were run locally against the real Worker, D1 database and GitHub API:

* Migrations 0001 and 0002 applied cleanly (`25` and `11` commands).
* `tsc --noEmit` passes for both apps.
* Register, session, profile, dashboard, login, logout, validation and duplicate
  responses return the expected status and body.
* Created a native repository with a README: branches, tree, blob, README and
  commit list all returned the stored content.
* Renamed and archived the repository: the old name returns 404, the new name and
  its files still work. Deleted it: 404 afterwards.
* A private repository returns 404 to a request without a session.
* Imported `octocat/Hello-World` from the real GitHub API: 3 branches and 3
  commits with diff statistics, tree, README and file content all served.
* Sync again reported `0` new commits; a signed push webhook returned 202 and
  updated the branch head; an unsigned webhook returned 401.
* GitHub status reports `configured: false` without OAuth credentials, and the
  integrations page states which variables are missing.
* Created an issue with a label, a milestone and an assignee; the assignee
  received a real notification row. Added a comment, closed the issue and found
  it again with the `closed`, `assignee` and `label` filters.
* Opened a pull request between two native branches: the diff listed the added
  and modified files. Requested a review, the reviewer approved, and the merge
  succeeded: the base branch received a merge commit and the new file.
* Opened a pull request on the imported GitHub repository between `test` and
  `master`: the diff came from the real GitHub compare API with a patch, and the
  request was closed again without a merge.
* Cross-repository issue and pull request lists, the dashboard counts and the
  notification read state returned the expected rows. Mark all read set the
  unread count to zero.
* In the browser: the repository issues list, issue detail, pull request detail
  with the GitHub patch, and the notifications page render real data with no
  console errors at 1280 px. The issue detail page was also checked at 390 px.
* Migration 0004 applied (`12 commands`). Created the organization
  `phase-four-labs`, added `reviewer1` as maintainer, created the `Platform`
  team and added that user to it. Both actions produced real notification rows.
* Created the private organization repository `phase-four-labs/board-lab`. A
  non-owner member could read its boards, which proves inherited organization
  access.
* Created the `Roadmap` board with three columns. Added an issue card and a note
  card, then moved the issue card from To do to In progress; the stored board
  showed both cards in the right columns.
* In the browser: the organizations list, the organization page, and the board
  at `/repositories/phase-four-labs/board-lab/projects` rendered the real data
  with no console errors. The organization page and the board were also checked
  at 390 px.

* Migration 0005 does not exist: Phase 5 adds no table, because search and
  insights read the existing rows.
* `GET /api/search?q=board` returned the private `phase-four-labs/board-lab`
  repository, its issue and the organization for a member. The same query for a
  signed-in non-member returned no repository and no issue, and the insights of
  that private repository returned 404.
* `GET /api/repositories/phase-four-labs/board-lab/insights` returned the real
  totals (1 open issue, 1 commit, 1 contributor), 12 week buckets and label rows.
* The organization update and team rename endpoints returned `success: true`.
* In the browser, `/search?q=board` showed the repository, organization and issue
  hits, the Insights tab drew the 12 week chart and contributors, the command
  palette opened `/search?q=board` on Enter, and a board card moved from In
  progress to Done by drag and drop. No console errors at 1280 px; the search and
  insights pages also fit 390 px.

Not verified: any Cloudflare deployment, GitHub OAuth (needs app credentials),
email delivery, a GitHub merge (it would change a repository on GitHub), drag and
drop on a touch device, and the mobile layout on a real device.

## Security notes

* PBKDF2-SHA256, 100 000 iterations, unique 16-byte salt per password.
* Session tokens and reset tokens are stored as SHA-256 hashes, never raw.
* GitHub tokens are sealed with AES-GCM under `TOKEN_ENCRYPTION_KEY`; a database
  dump alone does not reveal them.
* GitHub webhook deliveries are rejected unless the HMAC-SHA256 signature matches
  `GITHUB_WEBHOOK_SECRET`.
* Only `HttpOnly` cookies are used for sessions; no token is placed in JavaScript
  readable storage.
* Every protected route checks the session on the server. A private repository is
  resolved by owner or membership in SQL and returns 404 to everyone else.
* State-changing requests from a browser must come from `APP_URL` or from the
  request's own host (`Origin` must match `X-Forwarded-Host`/`Host`), and cookies are
  `SameSite=Lax`. Browsers cannot fake these headers.
* Fixed-window rate limits live in D1, so they work across Worker instances.
  Creating repositories, importing, syncing and listing GitHub repositories are
  limited per user.
* README Markdown is rendered to React elements, never through
  `dangerouslySetInnerHTML`, and links are limited to http(s) or root-relative URLs.
* Organization and team membership is checked in SQL on every request. Only an
owner or administrator can add or remove members, and an organization keeps at
least one owner.
* Notification rows are read only by their owner; marking one read checks the
  user id. Only the pull request author or a maintainer can edit it, and a single
  review per reviewer is kept per pull request.
* A pull request cannot be approved by its author, and a change request needs a
  comment. Merge checks run on the server before every merge.
* Audit log for account, repository, GitHub, issue, label and pull request
events.
* Security headers from both the Worker and Next.js.

## Contributors

* **Abhishek** ([@Abhishek-Sparke](https://github.com/Abhishek-Sparke)) —
  product, design and code.

Do you want your name here? Send a pull request that adds one line to this list.

## Documentation

* [`docs/architecture.md`](docs/architecture.md) — system shape, modules, data
  model, access rules, GitHub flow.
* [`docs/infrastructure.md`](docs/infrastructure.md) — verified free tiers, limits,
  deployment plan and the CPU-time risk for password hashing.
* [`docs/progress.md`](docs/progress.md) — phase checklist and open decisions.
