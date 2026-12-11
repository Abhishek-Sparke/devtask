# Architecture

## Shape

```
Browser
  │  same origin (cookies are first-party)
  ▼
Next.js app (apps/web)  ── /api/* rewrite ──▶  Worker API (apps/worker)
                                                   │
                                                   ├─ D1 (SQL, migrations, seeds)
                                                   ├─ KV (GitHub response cache, OAuth state)
                                                   └─ GitHub REST API (import, sync, file content)
```

The browser never calls the Worker on a second origin. `/api/*` is rewritten by
Next.js to the Worker, so cookies keep `SameSite=Lax` and CSRF checks are simple.
In production the same path can be served by a Worker route on the same hostname.

## Monorepo

```
apps/web            Next.js 15 App Router, Tailwind, Radix primitives
apps/worker         Hono API on Cloudflare Workers, D1 migrations, dev seeds
packages/shared     Zod schemas and API types used by both apps
docs                Architecture, infrastructure, progress
```

`@devtrack/shared` is the single source of validation. Forms use the same schema
as the API, so a rule never exists in two places.

## Backend layers

| File | Responsibility |
| --- | --- |
| `src/index.ts` | Middleware order: security headers → CORS → session load → CSRF origin check → routes |
| `src/lib/http.ts` | JSON envelope, `HttpError`, Zod body and query parsing, cursor helpers |
| `src/lib/crypto.ts` | PBKDF2-SHA256 hashing, token generation, AES-GCM token sealing, constant-time compare |
| `src/lib/session.ts` | Session create, load, destroy; cookie flags |
| `src/lib/security.ts` | D1-backed fixed-window rate limits, `requireUser` |
| `src/lib/audit.ts` | Audit log writes and row-to-API mappers |
| `src/lib/repository.ts` | Repository lookup, role resolution, native file tree, initial commit |
| `src/lib/github.ts` | GitHub REST client, token lookup, KV cache, base64 decode |
| `src/lib/sync.ts` | Copies branches and recent commits from GitHub into D1 |
| `src/lib/collaboration.ts` | Issue, label, milestone and pull request queries, diff sources, merge checks, notifications |
| `src/routes/search.ts` | One query across repositories, issues, pull requests, users and organizations, with the same access rules as the list pages |
| `src/routes/insights.ts` | Repository analytics computed with SQL aggregates over stored rows (no analytics service) |
| `src/routes/*` | One router per resource (`issues`, `pulls`, `work` for cross-repository lists and notifications) |

Every response is `{ "data": ... }` or `{ "error": { "code", "message", "fields?" } }`.

## Data model

**Migration 0001:** users, user_sessions, password_reset_tokens, user_preferences,
organizations, organization_members, repositories, repository_members,
audit_logs, rate_limits.

**Migration 0002:** branches, commits, repository_files, github_integrations,
webhook_events.

**Migration 0003:** labels, milestones, issues, issue_labels, issue_assignees,
issue_comments, pull_requests, pull_request_reviews, pull_request_comments,
notifications. Existing repositories receive the four starter labels.

**Migration 0004:** teams, team_members, projects, project_columns,
project_cards.

Design points:

* UUID-like text ids with a readable prefix (`usr_`, `sess_`, `audit_`).
* Passwords are never stored in plaintext. Only `pbkdf2_sha256$iterations$salt$hash`.
* Session and reset tokens are stored as SHA-256 hashes. The raw token exists only
  in the cookie or the reset link.
* `repositories` has a check constraint that exactly one owner (user or
  organization) is set, plus partial unique indexes for `owner + slug`.
* Enum-like columns use `CHECK` constraints so bad roles cannot be written.
* Timestamps are ISO strings in UTC (`datetime('now')`), with `created_at` and
  `updated_at` where the entity changes.
* Foreign keys use `ON DELETE CASCADE` for owned rows and `RESTRICT` where a
  delete would orphan history.
* A repository is either `native` (content in `repository_files`) or `github`
  (`github_repo_id`, `github_full_name`). GitHub content is **not** copied into
  D1; only branch heads and commit metadata are, which keeps the database small.
* GitHub tokens are sealed with AES-GCM under `TOKEN_ENCRYPTION_KEY`. The
  ciphertext and its IV are stored; the key is a Worker secret.

Issues and pull requests have a per-repository `number` with a unique index on
`(repository_id, number)`. Diff data is never copied into D1: it is read from the
GitHub compare API or computed from the stored files of both native branches.

A board belongs to one repository. Its columns keep an explicit `position`, and
a card belongs to one column and points at an issue or holds a note, never both.
Teams belong to one organization and group members; they do not grant repository
access by themselves, because organization membership already does.

Phase 5 adds no migration. Search uses `LIKE` over stored text columns, and
insights are counted on read from `issues`, `pull_requests`, `commits`,
`issue_labels` and `labels`. Shipped migrations are never edited.

## Authentication

* Sign up, sign in, sign out, forgot password, reset password.
* 30-day sessions, `HttpOnly`, `SameSite=Lax`, `Secure` when `APP_URL` is https.
* Password reset invalidates every session for that user.
* Login does the same amount of hashing work for unknown emails to avoid a timing
  signal.
* Rate limits: register 10/hour per IP, login 30/10 min per IP and 10/10 min per
  account, reset 5/15 min.
* CSRF: for writes, `Origin` must equal `APP_URL` or the request's own host. A browser
  cannot fake `Origin`, `Host` or `X-Forwarded-Host`, so a cross-site post is refused.
  `APP_URL` must match the public origin, otherwise writes fail with
  `403 invalid_origin`.

## Repositories and access

`resolveRepository` finds a repository by `owner/name` and returns the viewer's
role: owner, membership role, `viewer` for a public repository, or `404` (not
403) for a private repository the viewer cannot see. Listing never exposes a
repository the user cannot access.

| Action | Who |
| --- | --- |
| Read files, commits, branches | owner, member, any signed-in user for public repositories |
| Sync from GitHub, rename, visibility, archive | owner, administrator, maintainer |
| Delete | owner only |

Repositories use a slug for URLs and keep the display name separate. `owner/name`
lookups are case-insensitive, and a duplicate name for the same owner returns 409.

## Issues and pull requests

Reading issues, pull requests and their comments follows the repository access
rule: owner, member, or any signed-in user for a public repository. Writing needs
`canWrite` (everyone except a `viewer`). Editing or closing an issue belongs to
its author and to maintainers; editing a pull request belongs to its author and
to maintainers. Maintenance roles manage labels and milestones.

A pull request always compares two branches that exist in `branches`. Some rules:

* The author cannot approve their own pull request; a change request needs a
  comment; one review row exists per reviewer.
* Merge checks require an open, non-draft pull request, an available diff, no
  change requests, and at least one approval when reviewers were requested.
* GitHub-backed repositories merge with `POST /repos/:full/merges`, using the
  repository owner's sealed token. Native repositories copy the head branch file
  rows onto the base branch and insert a merge commit.
* File-level review comments must point at a path that exists in the computed
  diff.

## Organizations, teams and boards

Organizations are readable by any signed-in user. Members see the member list,
teams and every organization repository. Outsiders see only public repositories,
and no member list. Only an owner or administrator can add members, change roles,
remove members, create teams or create organization repositories. An
organization always keeps at least one owner.

A repository owned by an organization inherits access from the organization
role: an organization `owner` gets `owner`, an `administrator` gets
`administrator`, and so on. A direct `repository_members` row still takes
precedence for that repository.

Boards and cards follow the same repository access rule. Reading needs access to
the repository; writing needs `canWrite` (everyone except a `viewer`). Cards move
with `PATCH`, which appends the card to the end of the target column. The board
page uses the HTML drag-and-drop API and calls the same `PATCH` route; the column
menu stays for keyboard and touch input. Cards are not reordered inside one
column, only moved between columns.

## Search and insights

`GET /api/search` needs a session. It runs one query per result kind and limits
each to 10 rows. Repositories, issues and pull requests use the same access
predicate as the list pages, so a private repository the viewer cannot read is
absent. People and organizations are public to signed-in users. The query text is
escaped for `LIKE`, so `%` and `_` match themselves. A fixed-window rate limit of
120 searches per minute per user protects the database.

Insights need access to the repository. Counts come from grouped SQL queries;
the 12-week chart buckets rows by UTC week starting on Monday. The series only
contains the last 84 days. A contributor is a DevTrack user with commits, issues
or pull requests in the repository, so commits imported from GitHub without a
linked account are counted in the commit total but not in the contributor list.
There is no cached analytics table.

Notifications are rows owned by one user. They are written for an assignment, a
review request, a review, an issue comment and a merge, and never for the actor's
own action. The scheduled handler deletes read notifications older than 90 days.

## GitHub integration

1. `GET /api/github/oauth/start` creates a random `state`, stores it in KV for
   10 minutes with the user id, and returns the GitHub authorize URL.
2. GitHub redirects to `/api/github/oauth/callback`. The callback reads the user
   id from KV, exchanges the code for a token, fetches `/user`, seals the token
   and upserts it into `github_integrations`. It then redirects to the browser to
   `/settings/integrations`.
3. Import reads repository metadata, branches and the latest commits. Commit
   detail (additions, deletions, file count) is fetched for the newest 10 commits
   only, to stay inside the GitHub rate limit. Re-imports skip known SHAs.
4. Browsing a directory or file calls the GitHub contents API on demand, with a
   60-second KV cache. A large or binary file is reported as binary, not shown.
5. `POST /api/webhooks/github` verifies `X-Hub-Signature-256` with
   HMAC-SHA256 over the raw body, stores the delivery in `webhook_events`, and
   updates the branch head on `push`.

Without an OAuth connection, public repositories can still be imported and
browsed with an optional `GITHUB_TOKEN`. GitHub allows 60 unauthenticated
requests per hour per IP, 5 000 with a token.

## What is not implemented

Native Git hosting, file editing and upload. Cards cannot be reordered inside a
column. Email is not sent for notifications; rows are stored and shown in the app
only. Search matches substrings, with no ranking or full-text index yet.
