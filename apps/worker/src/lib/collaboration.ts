import type { Context } from "hono";
import type {
  DiffData,
  DiffFile,
  IssueComment,
  IssueDetail,
  IssueSummary,
  LabelSummary,
  MergeCheck,
  MilestoneSummary,
  PullRequestComment,
  PullRequestDetail,
  PullRequestReview,
  PullRequestSummary,
  RepositoryMember,
  ReviewState,
  UserRef,
} from "@devtrack/shared";
import { HttpError } from "./http";
import { randomId } from "./crypto";
import type { AppEnv } from "../types";
import type { RepositoryRow } from "./repository";
import { fetchGithubCompare, tokenForUser } from "./github";

/* ------------------------------ users ------------------------------ */

export interface UserJoinRow {
  user_id: string | null;
  user_username: string | null;
  user_name: string | null;
  user_avatar_url: string | null;
}

export const USER_JOIN_COLUMNS = `u.id AS user_id, u.username AS user_username,
       u.name AS user_name, u.avatar_url AS user_avatar_url`;

export function toUserRef(row: UserJoinRow): UserRef | null {
  if (!row.user_id || !row.user_username) return null;
  return {
    id: row.user_id,
    username: row.user_username,
    name: row.user_name ?? row.user_username,
    avatarUrl: row.user_avatar_url,
  };
}

/* ------------------------------ labels ----------------------------- */

export interface LabelRow {
  id: string;
  name: string;
  color: string;
  description: string | null;
  issue_count: number;
}

export function toLabel(row: LabelRow): LabelSummary {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    description: row.description,
    issueCount: row.issue_count ?? 0,
  };
}

const DEFAULT_LABELS = [
  { name: "bug", color: "ef4444", description: "Something is not working." },
  { name: "enhancement", color: "8b5cf6", description: "A new feature or improvement." },
  { name: "documentation", color: "0ea5e9", description: "Docs and examples." },
  { name: "good first issue", color: "22c55e", description: "A small task for a new contributor." },
];

/** New repositories get the same starter labels that migration 0003 gives old ones. */
export async function createDefaultLabels(db: D1Database, repositoryId: string): Promise<void> {
  await db.batch(
    DEFAULT_LABELS.map((label) =>
      db
        .prepare(
          "INSERT OR IGNORE INTO labels (id, repository_id, name, color, description) VALUES (?, ?, ?, ?, ?)"
        )
        .bind(randomId("lbl"), repositoryId, label.name, label.color, label.description)
    )
  );
}

export async function listLabels(db: D1Database, repositoryId: string): Promise<LabelSummary[]> {
  const rows = await db
    .prepare(
      `SELECT l.id, l.name, l.color, l.description,
              (SELECT count(*) FROM issue_labels il WHERE il.label_id = l.id) AS issue_count
         FROM labels l WHERE l.repository_id = ? ORDER BY l.name ASC`
    )
    .bind(repositoryId)
    .all<LabelRow>();
  return rows.results.map(toLabel);
}

/* --------------------------- milestones ---------------------------- */

export interface MilestoneRow {
  id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  state: "open" | "closed";
  open_issues: number;
  closed_issues: number;
}

export function toMilestone(row: MilestoneRow): MilestoneSummary {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    dueDate: row.due_date,
    state: row.state,
    openIssues: row.open_issues ?? 0,
    closedIssues: row.closed_issues ?? 0,
  };
}

export const MILESTONE_SELECT = `SELECT m.id, m.title, m.description, m.due_date, m.state,
       (SELECT count(*) FROM issues i WHERE i.milestone_id = m.id AND i.state = 'open') AS open_issues,
       (SELECT count(*) FROM issues i WHERE i.milestone_id = m.id AND i.state = 'closed') AS closed_issues
  FROM milestones m`;

export async function listMilestones(
  db: D1Database,
  repositoryId: string
): Promise<MilestoneSummary[]> {
  const rows = await db
    .prepare(`${MILESTONE_SELECT} WHERE m.repository_id = ? ORDER BY m.state ASC, m.due_date IS NULL, m.due_date ASC`)
    .bind(repositoryId)
    .all<MilestoneRow>();
  return rows.results.map(toMilestone);
}

/* ----------------------------- members ----------------------------- */

/** Owner plus the rows in repository_members, deduplicated, with their role. */
export async function listRepositoryMembers(
  db: D1Database,
  repository: RepositoryRow
): Promise<RepositoryMember[]> {
  const rows: RepositoryMember[] = [];

  if (repository.owner_user_id) {
    const owner = await db
      .prepare("SELECT id, username, name, avatar_url FROM users WHERE id = ?")
      .bind(repository.owner_user_id)
      .first<{ id: string; username: string; name: string; avatar_url: string | null }>();
    if (owner) {
      rows.push({
        id: owner.id,
        username: owner.username,
        name: owner.name,
        avatarUrl: owner.avatar_url,
        role: "owner",
      });
    }
  }

  const members = await db
    .prepare(
      `SELECT u.id, u.username, u.name, u.avatar_url, rm.role
         FROM repository_members rm JOIN users u ON u.id = rm.user_id
        WHERE rm.repository_id = ?
        ORDER BY u.username ASC`
    )
    .bind(repository.id)
    .all<{ id: string; username: string; name: string; avatar_url: string | null; role: RepositoryMember["role"] }>();

  for (const row of members.results) {
    if (rows.some((member) => member.id === row.id)) continue;
    rows.push({
      id: row.id,
      username: row.username,
      name: row.name,
      avatarUrl: row.avatar_url,
      role: row.role,
    });
  }

  return rows;
}

export async function isRepositoryMember(
  db: D1Database,
  repository: RepositoryRow,
  userId: string
): Promise<boolean> {
  if (repository.owner_user_id === userId) return true;
  const row = await db
    .prepare("SELECT 1 AS ok FROM repository_members WHERE repository_id = ? AND user_id = ?")
    .bind(repository.id, userId)
    .first();
  return Boolean(row);
}

/** Members can be assigned and asked for a review; the owner is always included. */
export async function requireAssignableUser(
  db: D1Database,
  repository: RepositoryRow,
  userId: string
): Promise<void> {
  if (!(await isRepositoryMember(db, repository, userId))) {
    throw new HttpError(422, "invalid_assignee", "That user is not a member of this repository.");
  }
}

/* ------------------------- numbering + notify ---------------------- */

/**
 * Reads the next per-repository number. The unique index on (repository_id,
 * number) is the final guard, so a rare race fails instead of duplicating.
 */
export async function nextRepositoryNumber(
  db: D1Database,
  table: "issues" | "pull_requests",
  repositoryId: string
): Promise<number> {
  const row = await db
    .prepare(`SELECT COALESCE(MAX(number), 0) + 1 AS next FROM ${table} WHERE repository_id = ?`)
    .bind(repositoryId)
    .first<{ next: number }>();
  return row?.next ?? 1;
}

export async function notifyUser(
  db: D1Database,
  input: {
    userId: string;
    actorUserId: string | null;
    type: string;
    title: string;
    url: string;
    repositoryId: string | null;
    issueId?: string | null;
    pullRequestId?: string | null;
  }
): Promise<void> {
  // Do not notify someone about their own action.
  if (input.userId === input.actorUserId) return;
  await db
    .prepare(
      `INSERT INTO notifications (id, user_id, type, repository_id, issue_id, pull_request_id,
          actor_user_id, title, url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      randomId("ntf"),
      input.userId,
      input.type,
      input.repositoryId,
      input.issueId ?? null,
      input.pullRequestId ?? null,
      input.actorUserId,
      input.title,
      input.url
    )
    .run();
}

/* ------------------------------ issues ----------------------------- */

export interface IssueRow {
  id: string;
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  milestone_id: string | null;
  milestone_title: string | null;
  created_at: string;
  updated_at: string;
  comment_count: number;
  user_id: string | null;
  user_username: string | null;
  user_name: string | null;
  user_avatar_url: string | null;
}

export const ISSUE_SELECT = `SELECT i.id, i.number, i.title, i.body, i.state, i.milestone_id,
       m.title AS milestone_title, i.created_at, i.updated_at,
       (SELECT count(*) FROM issue_comments c WHERE c.issue_id = i.id) AS comment_count,
       ${USER_JOIN_COLUMNS}
  FROM issues i
  LEFT JOIN users u ON u.id = i.author_user_id
  LEFT JOIN milestones m ON m.id = i.milestone_id`;

export async function labelsForIssues(
  db: D1Database,
  repositoryId: string,
  issueIds: string[]
): Promise<Map<string, LabelSummary[]>> {
  const map = new Map<string, LabelSummary[]>();
  if (issueIds.length === 0) return map;
  const placeholders = issueIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT il.issue_id, l.id, l.name, l.color, l.description, 0 AS issue_count
         FROM issue_labels il JOIN labels l ON l.id = il.label_id
        WHERE il.issue_id IN (${placeholders}) AND l.repository_id = ?
        ORDER BY l.name ASC`
    )
    .bind(...issueIds, repositoryId)
    .all<LabelRow & { issue_id: string }>();

  for (const row of rows.results) {
    const list = map.get(row.issue_id) ?? [];
    list.push(toLabel(row));
    map.set(row.issue_id, list);
  }
  return map;
}

export async function assigneesForIssues(
  db: D1Database,
  issueIds: string[]
): Promise<Map<string, UserRef[]>> {
  const map = new Map<string, UserRef[]>();
  if (issueIds.length === 0) return map;
  const placeholders = issueIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT ia.issue_id, u.id AS user_id, u.username AS user_username,
              u.name AS user_name, u.avatar_url AS user_avatar_url
         FROM issue_assignees ia JOIN users u ON u.id = ia.user_id
        WHERE ia.issue_id IN (${placeholders}) ORDER BY u.username ASC`
    )
    .bind(...issueIds)
    .all<UserJoinRow & { issue_id: string }>();

  for (const row of rows.results) {
    const user = toUserRef(row);
    if (!user) continue;
    const list = map.get(row.issue_id) ?? [];
    list.push(user);
    map.set(row.issue_id, list);
  }
  return map;
}

export function toIssueSummary(
  row: IssueRow,
  repository: RepositoryRow,
  labels: LabelSummary[],
  assignees: UserRef[]
): IssueSummary {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    state: row.state,
    author: toUserRef(row),
    labels,
    assignees,
    milestone: row.milestone_id
      ? { id: row.milestone_id, title: row.milestone_title ?? "Milestone" }
      : null,
    commentCount: row.comment_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    repository: {
      ownerUsername: repository.owner_username,
      name: repository.name,
    },
  };
}

export async function loadIssueComments(
  db: D1Database,
  issueId: string
): Promise<IssueComment[]> {
  const rows = await db
    .prepare(
      `SELECT c.id, c.body, c.created_at, c.updated_at, ${USER_JOIN_COLUMNS}
         FROM issue_comments c LEFT JOIN users u ON u.id = c.author_user_id
        WHERE c.issue_id = ? ORDER BY c.created_at ASC`
    )
    .bind(issueId)
    .all<{
      id: string;
      body: string;
      created_at: string;
      updated_at: string;
      user_id: string | null;
      user_username: string | null;
      user_name: string | null;
      user_avatar_url: string | null;
    }>();

  return rows.results.map((row) => ({
    id: row.id,
    body: row.body,
    author: toUserRef(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export interface IssueDetailResult {
  issue: IssueDetail;
  repository: RepositoryRow;
}

export async function loadIssueDetail(
  c: Context<AppEnv>,
  repository: RepositoryRow,
  number: number
): Promise<IssueDetailResult> {
  const row = await c.env.DB.prepare(`${ISSUE_SELECT} WHERE i.repository_id = ? AND i.number = ?`)
    .bind(repository.id, number)
    .first<IssueRow>();

  if (!row) {
    throw new HttpError(404, "not_found", "This issue does not exist.");
  }

  const [labels, assignees, comments] = await Promise.all([
    labelsForIssues(c.env.DB, repository.id, [row.id]),
    assigneesForIssues(c.env.DB, [row.id]),
    loadIssueComments(c.env.DB, row.id),
  ]);

  const summary = toIssueSummary(row, repository, labels.get(row.id) ?? [], assignees.get(row.id) ?? []);
  return {
    issue: { ...summary, body: row.body, comments },
    repository,
  };
}

/* --------------------------- pull requests ------------------------- */

export interface PullRequestRow {
  id: string;
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed" | "merged";
  is_draft: number;
  base_branch: string;
  head_branch: string;
  merged_at: string | null;
  closed_at: string | null;
  merge_commit_sha: string | null;
  created_at: string;
  updated_at: string;
  comment_count: number;
  user_id: string | null;
  user_username: string | null;
  user_name: string | null;
  user_avatar_url: string | null;
}

export const PULL_REQUEST_SELECT = `SELECT p.id, p.number, p.title, p.body, p.state, p.is_draft,
       p.base_branch, p.head_branch, p.merged_at, p.closed_at, p.merge_commit_sha,
       p.created_at, p.updated_at,
       (SELECT count(*) FROM pull_request_comments c WHERE c.pull_request_id = p.id) AS comment_count,
       ${USER_JOIN_COLUMNS}
  FROM pull_requests p LEFT JOIN users u ON u.id = p.author_user_id`;

export async function reviewsForPullRequests(
  db: D1Database,
  pullRequestIds: string[]
): Promise<Map<string, PullRequestReview[]>> {
  const map = new Map<string, PullRequestReview[]>();
  if (pullRequestIds.length === 0) return map;
  const placeholders = pullRequestIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT r.pull_request_id, r.id, r.state, r.body, r.requested_at, r.submitted_at,
              u.id AS reviewer_id, u.username AS reviewer_username, u.name AS reviewer_name,
              u.avatar_url AS reviewer_avatar_url
         FROM pull_request_reviews r JOIN users u ON u.id = r.reviewer_user_id
        WHERE r.pull_request_id IN (${placeholders})
        ORDER BY r.requested_at ASC`
    )
    .bind(...pullRequestIds)
    .all<{
      pull_request_id: string;
      id: string;
      state: ReviewState;
      body: string | null;
      requested_at: string;
      submitted_at: string | null;
      reviewer_id: string;
      reviewer_username: string;
      reviewer_name: string;
      reviewer_avatar_url: string | null;
    }>();

  for (const row of rows.results) {
    const list = map.get(row.pull_request_id) ?? [];
    list.push({
      id: row.id,
      reviewer: {
        id: row.reviewer_id,
        username: row.reviewer_username,
        name: row.reviewer_name,
        avatarUrl: row.reviewer_avatar_url,
      },
      state: row.state,
      body: row.body,
      requestedAt: row.requested_at,
      submittedAt: row.submitted_at,
    });
    map.set(row.pull_request_id, list);
  }
  return map;
}

export function toPullRequestSummary(
  row: PullRequestRow,
  repository: RepositoryRow,
  reviewers: PullRequestReview[]
): PullRequestSummary {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    state: row.state,
    isDraft: row.is_draft === 1,
    author: toUserRef(row),
    baseBranch: row.base_branch,
    headBranch: row.head_branch,
    reviewers,
    commentCount: row.comment_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    repository: {
      ownerUsername: repository.owner_username,
      name: repository.name,
    },
  };
}

/* -------------------------------- diff ----------------------------- */

function nativeText(value: string | null): string {
  return value ?? "";
}

/**
 * Compares stored file rows between two branches for a native repository.
 * Line counts are only reported when the stored rows contain a patch source,
 * so they stay at zero here instead of being invented.
 */
export async function computeNativeDiff(
  db: D1Database,
  repositoryId: string,
  base: string,
  head: string
): Promise<DiffData> {
  const [baseRows, headRows, commitCount] = await Promise.all([
    db
      .prepare("SELECT path, content FROM repository_files WHERE repository_id = ? AND branch_name = ?")
      .bind(repositoryId, base)
      .all<{ path: string; content: string | null }>(),
    db
      .prepare("SELECT path, content FROM repository_files WHERE repository_id = ? AND branch_name = ?")
      .bind(repositoryId, head)
      .all<{ path: string; content: string | null }>(),
    db
      .prepare(
        "SELECT count(*) AS total FROM commits WHERE repository_id = ? AND branch_name = ? AND committed_at > COALESCE((SELECT max(committed_at) FROM commits WHERE repository_id = ? AND branch_name = ?), '')"
      )
      .bind(repositoryId, head, repositoryId, base)
      .first<{ total: number }>(),
  ]);

  const baseMap = new Map(baseRows.results.map((row) => [row.path, nativeText(row.content)]));
  const headMap = new Map(headRows.results.map((row) => [row.path, nativeText(row.content)]));
  const paths = [...new Set([...baseMap.keys(), ...headMap.keys()])].sort();
  const files: DiffFile[] = [];

  for (const path of paths) {
    const inBase = baseMap.has(path);
    const inHead = headMap.has(path);
    if (inBase && inHead && baseMap.get(path) === headMap.get(path)) continue;
    const status: DiffFile["status"] = !inBase ? "added" : !inHead ? "removed" : "modified";
    files.push({
      path,
      previousPath: null,
      status,
      additions: inHead ? headMap.get(path)!.split("\n").length : 0,
      deletions: inBase ? baseMap.get(path)!.split("\n").length : 0,
      patch: null,
    });
  }

  const additions = files.reduce((total, file) => total + file.additions, 0);
  const deletions = files.reduce((total, file) => total + file.deletions, 0);

  return {
    base,
    head,
    aheadBy: commitCount?.total ?? 0,
    behindBy: 0,
    files,
    additions,
    deletions,
    available: true,
    message:
      files.length === 0
        ? "These branches store the same files."
        : "Line counts show stored file lines, because DevTrack has no Git history to diff for native branches.",
    truncated: false,
  };
}

export async function computeDiff(
  env: AppEnv["Bindings"],
  repository: RepositoryRow,
  base: string,
  head: string
): Promise<DiffData> {
  if (repository.source === "native") {
    return computeNativeDiff(env.DB, repository.id, base, head);
  }

  if (!repository.github_full_name) {
    return {
      base,
      head,
      aheadBy: 0,
      behindBy: 0,
      files: [],
      additions: 0,
      deletions: 0,
      available: false,
      message: "This repository has no GitHub link, so DevTrack cannot read a diff.",
      truncated: false,
    };
  }

  try {
    const token = await tokenForUser(env, repository.owner_user_id);
    const compare = await fetchGithubCompare(env, repository.github_full_name, base, head, token);
    const files: DiffFile[] = (compare.files ?? []).map((file) => ({
      path: file.filename,
      previousPath: file.previous_filename ?? null,
      status:
        file.status === "added" ||
        file.status === "removed" ||
        file.status === "modified" ||
        file.status === "renamed"
          ? file.status
          : "modified",
      additions: file.additions ?? 0,
      deletions: file.deletions ?? 0,
      patch: file.patch ?? null,
    }));

    return {
      base,
      head,
      aheadBy: compare.ahead_by ?? 0,
      behindBy: compare.behind_by ?? 0,
      files,
      additions: files.reduce((total, file) => total + file.additions, 0),
      deletions: files.reduce((total, file) => total + file.deletions, 0),
      available: true,
      message: compare.status === "identical" ? "These branches have the same content." : null,
      truncated: files.length >= 300,
    };
  } catch (error) {
    return {
      base,
      head,
      aheadBy: 0,
      behindBy: 0,
      files: [],
      additions: 0,
      deletions: 0,
      available: false,
      message: error instanceof Error ? error.message : "GitHub did not return a diff.",
      truncated: false,
    };
  }
}

export function buildMergeCheck(
  pull: PullRequestRow,
  reviewers: PullRequestReview[],
  diff: DiffData
): MergeCheck {
  const approvals = reviewers.filter((review) => review.state === "approved").length;
  const changesRequested = reviewers.filter((review) => review.state === "changes_requested").length;
  const pendingReviews = reviewers.filter((review) => review.state === "pending").length;
  const reasons: string[] = [];

  if (pull.state !== "open") reasons.push("This pull request is not open.");
  if (pull.is_draft === 1) reasons.push("This pull request is a draft.");
  if (!diff.available) reasons.push(diff.message ?? "A diff is not available.");
  if (changesRequested > 0) reasons.push("A reviewer asked for changes.");
  if (reviewers.length > 0 && approvals === 0) reasons.push("No reviewer approved yet.");
  if (pull.base_branch === pull.head_branch) reasons.push("The base and head branch are the same.");

  return {
    mergeable: reasons.length === 0,
    reasons,
    approvals,
    changesRequested,
    pendingReviews,
    diffAvailable: diff.available,
  };
}

export async function loadPullRequestComments(
  db: D1Database,
  pullRequestId: string
): Promise<PullRequestComment[]> {
  const rows = await db
    .prepare(
      `SELECT c.id, c.body, c.path, c.line, c.created_at, ${USER_JOIN_COLUMNS}
         FROM pull_request_comments c LEFT JOIN users u ON u.id = c.author_user_id
        WHERE c.pull_request_id = ? ORDER BY c.created_at ASC`
    )
    .bind(pullRequestId)
    .all<{
      id: string;
      body: string;
      path: string | null;
      line: number | null;
      created_at: string;
      user_id: string | null;
      user_username: string | null;
      user_name: string | null;
      user_avatar_url: string | null;
    }>();

  return rows.results.map((row) => ({
    id: row.id,
    body: row.body,
    path: row.path,
    line: row.line,
    author: toUserRef(row),
    createdAt: row.created_at,
  }));
}

export async function loadPullRequest(
  db: D1Database,
  repository: RepositoryRow,
  number: number
): Promise<PullRequestRow> {
  const row = await db
    .prepare(`${PULL_REQUEST_SELECT} WHERE p.repository_id = ? AND p.number = ?`)
    .bind(repository.id, number)
    .first<PullRequestRow>();
  if (!row) {
    throw new HttpError(404, "not_found", "This pull request does not exist.");
  }
  return row;
}

export async function toPullRequestDetail(
  env: AppEnv["Bindings"],
  repository: RepositoryRow,
  row: PullRequestRow
): Promise<PullRequestDetail> {
  const [reviews, comments, diff] = await Promise.all([
    reviewsForPullRequests(env.DB, [row.id]),
    loadPullRequestComments(env.DB, row.id),
    computeDiff(env, repository, row.base_branch, row.head_branch),
  ]);
  const reviewers = reviews.get(row.id) ?? [];
  const summary = toPullRequestSummary(row, repository, reviewers);

  return {
    ...summary,
    body: row.body,
    mergeCommitSha: row.merge_commit_sha,
    mergedAt: row.merged_at,
    closedAt: row.closed_at,
    diff,
    mergeCheck: buildMergeCheck(row, reviewers, diff),
    comments,
  };
}
