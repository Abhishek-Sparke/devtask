import { Hono } from "hono";
import type {
  IssueSummary,
  NotificationItem,
  NotificationPageData,
  PullRequestReview,
  PullRequestSummary,
  RepositoryRef,
} from "@devtrack/shared";
import { HttpError, decodeCursor, encodeCursor, ok, parseQuery } from "../lib/http";
import { requireUser } from "../lib/security";
import { notificationsQuerySchema, paginationSchema } from "@devtrack/shared";
import {
  assigneesForIssues,
  labelsForIssues,
  toUserRef,
  type IssueRow,
  type PullRequestRow,
} from "../lib/collaboration";
import { reviewsForPullRequests } from "../lib/collaboration";
import type { AppEnv } from "../types";

/** Cross-repository lists and the notification inbox. */
export const workRoutes = new Hono<AppEnv>();

const ACCESS = `(r.owner_user_id = ? OR r.id IN (SELECT repository_id FROM repository_members WHERE user_id = ?)
  OR r.owner_organization_id IN (SELECT organization_id FROM organization_members WHERE user_id = ?))`;

interface RepoColumns {
  owner_username: string;
  repo_name: string;
}

function repositoryRef(row: RepoColumns): RepositoryRef {
  return { ownerUsername: row.owner_username, name: row.repo_name };
}

/* ------------------------------ issues ----------------------------- */

workRoutes.get("/issues", async (c) => {
  const user = requireUser(c);
  const query = parseQuery(c, paginationSchema);
  const params = new URL(c.req.url).searchParams;
  const state = params.get("state") ?? "open";
  const scope = params.get("scope") ?? "assigned";
  if (!["open", "closed", "all"].includes(state)) {
    throw new HttpError(422, "validation_failed", "The state filter is not valid.");
  }
  if (!["assigned", "created", "all"].includes(scope)) {
    throw new HttpError(422, "validation_failed", "The scope filter is not valid.");
  }
  const limit = Math.min(query.limit ?? 20, 50);
  const decoded = decodeCursor(query.cursor);

  const where = [ACCESS];
  const args: Array<string | number> = [user.id, user.id, user.id];
  if (state !== "all") {
    where.push("i.state = ?");
    args.push(state);
  }
  if (scope === "assigned") {
    where.push("EXISTS (SELECT 1 FROM issue_assignees ia WHERE ia.issue_id = i.id AND ia.user_id = ?)");
    args.push(user.id);
  } else if (scope === "created") {
    where.push("i.author_user_id = ?");
    args.push(user.id);
  }
  if (decoded) {
    const [updatedAt, id] = decoded;
    where.push("(i.updated_at < ? OR (i.updated_at = ? AND i.id < ?))");
    args.push(updatedAt, updatedAt, id);
  }

  const rows = await c.env.DB.prepare(
    `SELECT i.id, i.number, i.title, i.body, i.state, i.milestone_id,
            m.title AS milestone_title, i.created_at, i.updated_at,
            (SELECT count(*) FROM issue_comments ic WHERE ic.issue_id = i.id) AS comment_count,
            iu.id AS user_id, iu.username AS user_username, iu.name AS user_name,
            iu.avatar_url AS user_avatar_url,
            r.name AS repo_name, COALESCE(ou.username, oo.slug) AS owner_username
       FROM issues i
       JOIN repositories r ON r.id = i.repository_id
       LEFT JOIN users ou ON ou.id = r.owner_user_id
       LEFT JOIN organizations oo ON oo.id = r.owner_organization_id
       LEFT JOIN users iu ON iu.id = i.author_user_id
       LEFT JOIN milestones m ON m.id = i.milestone_id
      WHERE ${where.join(" AND ")}
      ORDER BY i.updated_at DESC, i.id DESC LIMIT ?`
  )
    .bind(...args, limit + 1)
    .all<IssueRow & RepoColumns>();

  const hasMore = rows.results.length > limit;
  const page = hasMore ? rows.results.slice(0, limit) : rows.results;
  const ids = page.map((row) => row.id);
  const labels = await labelsForIssuesGlobal(c.env.DB, ids);
  const assignees = await assigneesForIssues(c.env.DB, ids);
  const last = page[page.length - 1];

  const issues: IssueSummary[] = page.map((row) => ({
    id: row.id,
    number: row.number,
    title: row.title,
    state: row.state,
    author: toUserRef(row),
    labels: labels.get(row.id) ?? [],
    assignees: assignees.get(row.id) ?? [],
    milestone: row.milestone_id
      ? { id: row.milestone_id, title: row.milestone_title ?? "Milestone" }
      : null,
    commentCount: row.comment_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    repository: repositoryRef(row),
  }));

  return ok<{ issues: IssueSummary[]; nextCursor: string | null }>(c, {
    issues,
    nextCursor: hasMore && last ? encodeCursor(last.updated_at, last.id) : null,
  });
});

/** Labels for a cross-repository issue page, without a repository filter. */
async function labelsForIssuesGlobal(
  db: D1Database,
  issueIds: string[]
): Promise<Map<string, IssueSummary["labels"]>> {
  const map = new Map<string, IssueSummary["labels"]>();
  if (issueIds.length === 0) return map;
  const placeholders = issueIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT il.issue_id, l.id, l.name, l.color, l.description, 0 AS issue_count
         FROM issue_labels il JOIN labels l ON l.id = il.label_id
        WHERE il.issue_id IN (${placeholders}) ORDER BY l.name ASC`
    )
    .bind(...issueIds)
    .all<{
      issue_id: string;
      id: string;
      name: string;
      color: string;
      description: string | null;
      issue_count: number;
    }>();

  for (const row of rows.results) {
    const list = map.get(row.issue_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      color: row.color,
      description: row.description,
      issueCount: 0,
    });
    map.set(row.issue_id, list);
  }
  return map;
}

/* --------------------------- pull requests ------------------------- */

workRoutes.get("/pull-requests", async (c) => {
  const user = requireUser(c);
  const query = parseQuery(c, paginationSchema);
  const params = new URL(c.req.url).searchParams;
  const state = params.get("state") ?? "open";
  const scope = params.get("scope") ?? "all";
  if (!["open", "closed", "merged", "all"].includes(state)) {
    throw new HttpError(422, "validation_failed", "The state filter is not valid.");
  }
  if (!["all", "created", "review"].includes(scope)) {
    throw new HttpError(422, "validation_failed", "The scope filter is not valid.");
  }
  const limit = Math.min(query.limit ?? 20, 50);
  const decoded = decodeCursor(query.cursor);

  const where = [ACCESS];
  const args: Array<string | number> = [user.id, user.id, user.id];
  if (state !== "all") {
    where.push("p.state = ?");
    args.push(state);
  }
  if (scope === "created") {
    where.push("p.author_user_id = ?");
    args.push(user.id);
  } else if (scope === "review") {
    where.push(
      `EXISTS (SELECT 1 FROM pull_request_reviews prr
                WHERE prr.pull_request_id = p.id AND prr.reviewer_user_id = ?)`
    );
    args.push(user.id);
  }
  if (decoded) {
    const [updatedAt, id] = decoded;
    where.push("(p.updated_at < ? OR (p.updated_at = ? AND p.id < ?))");
    args.push(updatedAt, updatedAt, id);
  }

  const rows = await c.env.DB.prepare(
    `SELECT p.id, p.number, p.title, p.body, p.state, p.is_draft, p.base_branch, p.head_branch,
            p.merged_at, p.closed_at, p.merge_commit_sha, p.created_at, p.updated_at,
            (SELECT count(*) FROM pull_request_comments pc WHERE pc.pull_request_id = p.id) AS comment_count,
            pu.id AS user_id, pu.username AS user_username, pu.name AS user_name,
            pu.avatar_url AS user_avatar_url,
            r.name AS repo_name, COALESCE(ou.username, oo.slug) AS owner_username
       FROM pull_requests p
       JOIN repositories r ON r.id = p.repository_id
       LEFT JOIN users ou ON ou.id = r.owner_user_id
       LEFT JOIN organizations oo ON oo.id = r.owner_organization_id
       LEFT JOIN users pu ON pu.id = p.author_user_id
      WHERE ${where.join(" AND ")}
      ORDER BY p.updated_at DESC, p.id DESC LIMIT ?`
  )
    .bind(...args, limit + 1)
    .all<PullRequestRow & RepoColumns>();

  const hasMore = rows.results.length > limit;
  const page = hasMore ? rows.results.slice(0, limit) : rows.results;
  const reviews = await reviewsForPullRequests(
    c.env.DB,
    page.map((row) => row.id)
  );
  const last = page[page.length - 1];

  const pullRequests: PullRequestSummary[] = page.map((row) => ({
    id: row.id,
    number: row.number,
    title: row.title,
    state: row.state,
    isDraft: row.is_draft === 1,
    author: toUserRef(row),
    baseBranch: row.base_branch,
    headBranch: row.head_branch,
    reviewers: (reviews.get(row.id) ?? []) as PullRequestReview[],
    commentCount: row.comment_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    repository: repositoryRef(row),
  }));

  return ok<{ pullRequests: PullRequestSummary[]; nextCursor: string | null }>(c, {
    pullRequests,
    nextCursor: hasMore && last ? encodeCursor(last.updated_at, last.id) : null,
  });
});

/* --------------------------- notifications ------------------------- */

workRoutes.get("/notifications", async (c) => {
  const user = requireUser(c);
  const query = parseQuery(c, notificationsQuerySchema);
  const limit = Math.min(query.limit ?? 20, 50);
  const decoded = decodeCursor(query.cursor);

  const where = ["n.user_id = ?"];
  const args: Array<string | number> = [user.id];
  if (decoded) {
    const [createdAt, id] = decoded;
    where.push("(n.created_at < ? OR (n.created_at = ? AND n.id < ?))");
    args.push(createdAt, createdAt, id);
  }

  const rows = await c.env.DB.prepare(
    `SELECT n.id, n.type, n.title, n.url, n.read_at, n.created_at,
            r.name AS repo_name,
            COALESCE(ou.username, oo.slug) AS owner_username,
            au.username AS actor_username
       FROM notifications n
       LEFT JOIN repositories r ON r.id = n.repository_id
       LEFT JOIN users ou ON ou.id = r.owner_user_id
       LEFT JOIN organizations oo ON oo.id = r.owner_organization_id
       LEFT JOIN users au ON au.id = n.actor_user_id
      WHERE ${where.join(" AND ")}
      ORDER BY n.created_at DESC, n.id DESC LIMIT ?`
  )
    .bind(...args, limit + 1)
    .all<{
      id: string;
      type: string;
      title: string;
      url: string;
      read_at: string | null;
      created_at: string;
      repo_name: string | null;
      owner_username: string | null;
      actor_username: string | null;
    }>();

  const hasMore = rows.results.length > limit;
  const page = hasMore ? rows.results.slice(0, limit) : rows.results;
  const last = page[page.length - 1];
  const unread = await c.env.DB.prepare(
    "SELECT count(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL"
  )
    .bind(user.id)
    .first<{ total: number }>();

  const notifications: NotificationItem[] = page.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    url: row.url,
    readAt: row.read_at,
    createdAt: row.created_at,
    repository:
      row.repo_name && row.owner_username
        ? { ownerUsername: row.owner_username, name: row.repo_name }
        : null,
    actorUsername: row.actor_username,
  }));

  const data: NotificationPageData = {
    notifications,
    unreadCount: unread?.total ?? 0,
    nextCursor: hasMore && last ? encodeCursor(last.created_at, last.id) : null,
  };
  return ok<NotificationPageData>(c, data);
});

workRoutes.patch("/notifications/:id", async (c) => {
  const user = requireUser(c);
  const result = await c.env.DB.prepare(
    "UPDATE notifications SET read_at = datetime('now') WHERE id = ? AND user_id = ? AND read_at IS NULL"
  )
    .bind(c.req.param("id"), user.id)
    .run();
  if (!result.meta.changes) {
    const exists = await c.env.DB.prepare(
      "SELECT 1 AS ok FROM notifications WHERE id = ? AND user_id = ?"
    )
      .bind(c.req.param("id"), user.id)
      .first();
    if (!exists) throw new HttpError(404, "not_found", "This notification does not exist.");
  }
  return ok(c, { success: true });
});

workRoutes.post("/notifications/read-all", async (c) => {
  const user = requireUser(c);
  const result = await c.env.DB.prepare(
    "UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL"
  )
    .bind(user.id)
    .run();
  return ok(c, { updated: result.meta.changes ?? 0 });
});
