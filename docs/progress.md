# Progress checklist

## Phase 1 — accounts, profiles, dashboard (done)

- [x] Monorepo: web, worker, shared package, docs
- [x] Branding: name, dark-first theme, accent colour, logo, type scale
- [x] Landing page: hero, introduction, features, repository preview, review
      workflow, planning, security, call to action, footer
- [x] Responsive shell: sidebar, top bar, mobile menu, breadcrumbs on pages,
      command palette (`Ctrl/⌘ + K`), theme toggle
- [x] Registration, sign in, sign out with hashed passwords and hashed session tokens
- [x] Forgot password and reset password, with all sessions revoked on reset
- [x] Profile page with bio, links, repositories, organizations, activity grid
- [x] Profile and preference settings
- [x] Dashboard with real counts, recent repositories, activity, quick actions
- [x] Migration 0001 (identity, access, repositories, audit, rate limits)
- [x] Development seed script
- [x] Rate limiting, audit log, CSRF origin check, security headers
- [x] Loading skeletons, empty states, error states, toasts
- [x] README, architecture, infrastructure and progress docs

## Phase 2 — repositories and GitHub (done)

- [x] Migration 0002: branches, commits, `repository_files`,
      `github_integrations`, `webhook_events`
- [x] Create a repository with an optional README and a real initial commit
- [x] Rename, change visibility, archive and delete a repository
- [x] Repository list and repository home page
- [x] Code browser: directory listing, breadcrumbs, branch switch, file view
      with line numbers, README rendering
- [x] Commit history per branch with additions, deletions and file counts
- [x] GitHub OAuth start and callback with state validation, and encrypted
      token storage (AES-GCM)
- [x] Import a GitHub repository by `owner/name` or from the connected account
- [x] Sync metadata, branches and recent commits from the GitHub REST API
- [x] GitHub webhook receiver with HMAC-SHA256 signature verification
- [x] Integrations page for the GitHub connection
- [x] Dashboard quick actions, sidebar and profile links wired to repositories

Verified locally: migration 0002 applied (`11 commands`), `tsc --noEmit` passes
for both apps, a native repository was created and browsed, and
`octocat/Hello-World` was imported from the real GitHub API with 3 branches and
3 commits. A signed webhook updated the branch head; an unsigned one returned
401.

Not verified: the GitHub OAuth callback, because this environment has no OAuth
app credentials. The code is complete but the flow needs `GITHUB_CLIENT_ID`,
`GITHUB_CLIENT_SECRET` and a registered callback URL before it can run.

## Phase 3 — issues, pull requests, review (done)

- [x] Migration 0003: labels, milestones, issues, issue labels and assignees,
      issue comments, pull requests, reviews, review comments, notifications
- [x] Issues: create, edit, close and reopen, filters, search, cursor pagination
- [x] Labels and milestones per repository, with starter labels on every
      repository and counts per label and milestone
- [x] Assignees from the repository owner and members, with a real notification
- [x] Issue comments with Markdown, author edit/delete, maintainer delete
- [x] Pull requests between two recorded branches, drafts, base and head checks
- [x] Reviewers: request, approve, request changes (needs a comment), comment
- [x] Diffs: GitHub compare API for imported repositories, stored file
      comparison for native repositories
- [x] File-level review threads with an optional path and line
- [x] Merge checks on the server and a merge that is real: GitHub merge API for
      imported repositories, file copy plus a merge commit for native ones
- [x] Cross-repository issue and pull request lists
- [x] Notification inbox with unread count, mark one and mark all
- [x] Dashboard assigned issues, open pull requests and real counts
- [x] Repository tabs, sidebar links, command palette and landing page updated

Verified locally: migration 0003 applied (`30 commands`), `tsc --noEmit` passes
for both apps. An issue was created with a label, a milestone and an assignee,
commented on and closed; the assignee received a notification. A native pull
request listed added and modified files, was approved and merged, and the base
branch received the merge commit and the new file. A pull request on
`octocat/Hello-World` read its diff from the real GitHub compare API.

## Phase 4 — organizations, teams, roles, boards (done)

- [x] Migration 0004: teams, team_members, projects, project_columns,
      project_cards
- [x] Organizations: list, create, detail with members, teams and repositories
- [x] Roles: owner, administrator, maintainer, developer, viewer, with the last
      owner protected
- [x] Add and remove members by username, and change a role
- [x] Teams inside an organization, with members
- [x] Organization members inherit access to the organization's repositories
- [x] Create a repository inside an organization (owner or administrator only)
- [x] Project boards per repository: default To do / In progress / Done columns,
      extra columns, issue cards, note cards and card moves
- [x] Notifications for organization and team membership
- [x] Organizations page, organization page, Projects tab and board page

Verified locally: migration 0004 applied (`12 commands`), `tsc --noEmit` passes
for both apps and `next build` lists `/organizations`, `/organizations/[slug]`
and `/repositories/[owner]/[name]/projects`. The API created an organization,
added a member, created a team and added a team member; both memberships wrote
notification rows. A private organization repository was readable by a
non-owner member. A board with three columns received an issue card and a note
card, and a card moved to another column. In the browser, the organization pages
and the board rendered real data with no console errors at 1280 px and 390 px.

Not verified: moving cards by drag and drop (not built), and organization
notifications by email (no provider).

## Phase 5 — search, insights, board drag-and-drop (done)

- [x] Search page and API across repositories, issues, pull requests, people and
      organizations, filtered by what the viewer can read
- [x] Command palette sends a typed query to the search page
- [x] Repository Insights tab: totals, a 12-week activity chart, label use and
      contributors, all computed from stored rows
- [x] Board cards move by drag and drop inside a board, with the column menu kept
      as a fallback for touch and keyboard use
- [x] Organization settings form for name and description
- [x] Team rename form on the organization page
- [x] Search link in the sidebar

Verified locally: `tsc --noEmit` passes for both apps. `next build` lists
`/search` and `/repositories/[owner]/[name]/insights`. The API returned search
hits for a repository, an issue, a pull request, a user and an organization, and
no private repository that the viewer cannot read. The insights endpoint returned
correct totals, 12 week buckets, label counts and contributors for the Phase 4
board repository. In the browser, the search page and the insights page rendered
real data at 1280 px and 390 px, and a board card moved from In progress to Done
by drag and drop at 1280 px.

Not verified: touch drag and drop on a real mobile device (mobile browsers need a
long press, so the column menu remains the supported path there).

## Phases 6–7

- Phase 6: security audit, automated tests, deployment, final documentation.
- Phase 7: research native Git hosting (smart HTTP, SSH) — needs persistent
  storage, which ordinary Workers cannot provide.

## Recommended next steps

These are recommendations, not promises. None of them are built yet.

1. **Measure password hashing on the free plan first.** Deploy a throwaway
   Worker, call the login route, and read the CPU time in the logs. Then set
   `PASSWORD_ITERATIONS` to the highest value that stays under 10 ms, or move
   the login route to a free runtime with a bigger CPU budget.
2. **Add a small automated test suite before the Phase 6 audit.** Vitest for the
   shared Zod schemas and for the access rule on private repositories, plus one
   Playwright smoke run of register, create a repository, open an issue. That
   turns the manual checks in this file into a repeatable gate.
3. **Deploy the web app with `@opennextjs/cloudflare`.** It keeps one Worker
   runtime for both the site and the API proxy, and it is the adapter Cloudflare
   documents for Next.js 15. Do one preview deploy before touching production.
4. **Plan for search growth.** `LIKE` over stored text is correct and cheap at
   the current size. When a table passes roughly 100 000 rows, add a D1 FTS5
   virtual table behind the same `/api/search` shape, so no UI change is needed.
5. **Keep the audit log readable.** It already records account, repository,
   GitHub, issue, label and pull request events. Add an owner-only page that
   filters it, because the rows exist but nobody can read them in the app yet.
6. **Add a `LICENSE`.** The repository has no licence file, so the default is
   all rights reserved, which blocks reuse.

## Open decisions

1. **Password hashing cost vs. the Workers Free 10 ms CPU limit.** PBKDF2 at
   100 000 iterations does not fit. Options: raise the limit with a paid plan
   (breaks the ₹0 rule), lower `PASSWORD_ITERATIONS` with a documented weaker
   cost, or run the API on a free runtime with a bigger CPU budget. This needs a
   decision before any public deployment.
2. **Email delivery.** Free transactional email needs a verified domain (for
   example Brevo or Resend on a domain you own). Until then, verification and
   reset email stay off and the reset link is written to the log in development.
3. **R2.** The free tier normally asks for a payment method. R2 is not used yet,
   and it is not needed until avatars or attachments are uploaded.
4. **Next.js hosting on Cloudflare.** Pages needs an adapter. Choose
   `@opennextjs/cloudflare` (Workers with static assets) or `next-on-pages` at
   deploy time. Not tested here: no Cloudflare account.
5. **Native Git hosting.** Cloudflare Workers cannot run Git smart HTTP or SSH.
   Phase 7 needs persistent storage and a different host; the code browser reads
   native files from D1, so a later Git service can replace that source without
   changing the UI.
6. **Native merge semantics.** A native merge copies the head branch file state
   onto the base branch and records a commit; base-only files are kept. There is
   no three-way merge, because DevTrack has no Git object storage. Imported
   GitHub repositories use a real server-side GitHub merge, which needs a token
   with push access.
7. **Review policy.** A merge needs an available diff and no change requests,
   and at least one approval when reviewers were requested. This is a product
   choice; branch protection rules are not part of Phase 3.
8. **GitHub App vs. OAuth app.** The current flow is an OAuth app with the
   `read:user repo` scope. A GitHub App with fine-grained permissions is the
   better long-term choice, because a leaked token has less reach. This can
   change without touching the database schema.
