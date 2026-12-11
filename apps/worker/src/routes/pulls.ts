import { Hono } from "hono";
import {
  commentBodySchema,
  paginationSchema,
  createPullRequestSchema,
  mergePullRequestSchema,
  requestReviewSchema,
  reviewCommentSchema,
  reviewSchema,
  updatePullRequestSchema,
  type PullRequestDetail,
  type PullRequestSummary,
} from "@devtrack/shared";
import { HttpError, decodeCursor, encodeCursor, ok, parseBody, parseQuery } from "../lib/http";
import { enforceRateLimit, requireUser } from "../lib/security";
import { logAudit } from "../lib/audit";
import { randomId } from "../lib/crypto";
import { newCommitSha, resolveRepository, type RepositoryRow } from "../lib/repository";
import { mergeGithubBranches, tokenForUser } from "../lib/github";
import {
  PULL_REQUEST_SELECT,
  buildMergeCheck,
  computeDiff,
  loadPullRequest,
  loadPullRequestComments,
  nextRepositoryNumber,
  notifyUser,
  reviewsForPullRequests,
  toPullRequestDetail,
  toPullRequestSummary,
  type PullRequestRow,
} from "../lib/collaboration";
import type { AppEnv } from "../types";

export const pullRoutes = new Hono<AppEnv>();

function repositoryBase(repository: RepositoryRow): string {
  return `/repositories/${encodeURIComponent(repository.owner_username)}/${encodeURIComponent(repository.name)}`;
}

async function requireBranch(
  db: D1Database,
  repository: RepositoryRow,
  branch: string
): Promise<void> {
  const row = await db
    .prepare("SELECT 1 AS ok FROM branches WHERE repository_id = ? AND name = ?")
    .bind(repository.id, branch)
    .first();
  if (!row) {
    throw new HttpError(
      422,
      "unknown_branch",
      `The branch "${branch}" is not recorded for this repository.`
    );
  }
}

/* ------------------------------- list ----------------------------- */

pullRoutes.get("/:owner/:name/pulls", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const query = parseQuery(c, paginationSchema);
  // Read the state filter separately so an unknown value is a clear 422.
  const state = new URL(c.req.url).searchParams.get("state") ?? "open";
  if (!["open", "closed", "merged", "all"].includes(state)) {
    throw new HttpError(422, "validation_failed", "The state filter is not valid.");
  }
  const limit = Math.min(query.limit ?? 20, 50);
  const decoded = decodeCursor(query.cursor);

  const where = ["p.repository_id = ?"];
  const args: Array<string | number> = [repository.id];
  if (state !== "all") {
    where.push("p.state = ?");
    args.push(state);
  }
  if (decoded) {
    const [updatedAt, id] = decoded;
    where.push("(p.updated_at < ? OR (p.updated_at = ? AND p.id < ?))");
    args.push(updatedAt, updatedAt, id);
  }

  const rows = await c.env.DB.prepare(
    `${PULL_REQUEST_SELECT} WHERE ${where.join(" AND ")} ORDER BY p.updated_at DESC, p.id DESC LIMIT ?`
  )
    .bind(...args, limit + 1)
    .all<PullRequestRow>();

  const hasMore = rows.results.length > limit;
  const page = hasMore ? rows.results.slice(0, limit) : rows.results;
  const reviews = await reviewsForPullRequests(
    c.env.DB,
    page.map((row) => row.id)
  );
  const last = page[page.length - 1];

  const pulls: PullRequestSummary[] = page.map((row) =>
    toPullRequestSummary(row, repository, reviews.get(row.id) ?? [])
  );

  return ok<{ pullRequests: PullRequestSummary[]; nextCursor: string | null }>(c, {
    pullRequests: pulls,
    nextCursor: hasMore && last ? encodeCursor(last.updated_at, last.id) : null,
  });
});

/* ------------------------------ create ---------------------------- */

pullRoutes.post("/:owner/:name/pulls", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "pull-create", limit: 40, windowSeconds: 60 * 60 });
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canWrite) {
    throw new HttpError(403, "forbidden", "You need write access to open a pull request.");
  }
  const repository = resolved.repository;
  if (repository.is_archived === 1) {
    throw new HttpError(400, "archived", "This repository is archived. Reopen it first.");
  }

  const input = await parseBody(c, createPullRequestSchema);
  await requireBranch(c.env.DB, repository, input.baseBranch);
  await requireBranch(c.env.DB, repository, input.headBranch);

  const duplicate = await c.env.DB.prepare(
    `SELECT number FROM pull_requests
      WHERE repository_id = ? AND base_branch = ? AND head_branch = ? AND state = 'open'`
  )
    .bind(repository.id, input.baseBranch, input.headBranch)
    .first<{ number: number }>();
  if (duplicate) {
    throw new HttpError(
      409,
      "already_exists",
      `An open pull request already compares these branches (#${duplicate.number}).`
    );
  }

  const number = await nextRepositoryNumber(c.env.DB, "pull_requests", repository.id);
  const id = randomId("prq");

  await c.env.DB.prepare(
    `INSERT INTO pull_requests (id, repository_id, number, title, body, author_user_id,
        base_branch, head_branch, is_draft)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      repository.id,
      number,
      input.title,
      input.body ?? null,
      user.id,
      input.baseBranch,
      input.headBranch,
      input.isDraft ? 1 : 0
    )
    .run();

  await logAudit(c, "pull_request.created", {
    actorUserId: user.id,
    targetType: "pull_request",
    targetId: id,
    metadata: { repository: repository.name, number, base: input.baseBranch, head: input.headBranch },
  });

  const row = await loadPullRequest(c.env.DB, repository, number);
  return ok<{ pullRequest: PullRequestDetail }>(
    c,
    { pullRequest: await toPullRequestDetail(c.env, repository, row) },
    201
  );
});

/* ------------------------------ detail ---------------------------- */

pullRoutes.get("/:owner/:name/pulls/:number", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const row = await loadPullRequest(
    c.env.DB,
    resolved.repository,
    Number(c.req.param("number"))
  );
  return ok<{ pullRequest: PullRequestDetail }>(c, {
    pullRequest: await toPullRequestDetail(c.env, resolved.repository, row),
  });
});

pullRoutes.patch("/:owner/:name/pulls/:number", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const row = await loadPullRequest(c.env.DB, repository, Number(c.req.param("number")));
  const isAuthor = row.user_id === user.id;
  if (!resolved.canManage && !isAuthor) {
    throw new HttpError(403, "forbidden", "Only the author or a maintainer can edit this pull request.");
  }

  const input = await parseBody(c, updatePullRequestSchema);
  const fields: string[] = [];
  const values: Array<string | number | null> = [];
  if (input.title !== undefined) {
    fields.push("title = ?");
    values.push(input.title);
  }
  if (input.body !== undefined) {
    fields.push("body = ?");
    values.push(input.body === "" ? null : input.body);
  }
  if (input.isDraft !== undefined) {
    fields.push("is_draft = ?");
    values.push(input.isDraft ? 1 : 0);
  }
  if (input.state !== undefined && row.state !== "merged") {
    fields.push("state = ?", "closed_at = ?");
    values.push(input.state, input.state === "closed" ? new Date().toISOString() : null);
  }

  if (fields.length > 0) {
    await c.env.DB.prepare(
      `UPDATE pull_requests SET ${fields.join(", ")}, updated_at = datetime('now')
        WHERE id = ? AND repository_id = ?`
    )
      .bind(...values, row.id, repository.id)
      .run();
  }

  const next = await loadPullRequest(c.env.DB, repository, row.number);
  return ok<{ pullRequest: PullRequestDetail }>(c, {
    pullRequest: await toPullRequestDetail(c.env, repository, next),
  });
});

/* ---------------------------- reviewers --------------------------- */

pullRoutes.post("/:owner/:name/pulls/:number/reviewers", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const row = await loadPullRequest(c.env.DB, repository, Number(c.req.param("number")));
  if (!resolved.canWrite) {
    throw new HttpError(403, "forbidden", "You need write access to request a review.");
  }
  const input = await parseBody(c, requestReviewSchema);

  const reviewer = await c.env.DB.prepare(
    "SELECT id, username FROM users WHERE id = ?"
  )
    .bind(input.userId)
    .first<{ id: string; username: string }>();
  if (!reviewer) throw new HttpError(422, "invalid_reviewer", "That user does not exist.");

  const member = await c.env.DB.prepare(
    `SELECT 1 AS ok FROM repository_members WHERE repository_id = ? AND user_id = ?
     UNION SELECT 1 FROM repositories WHERE id = ? AND owner_user_id = ?`
  )
    .bind(repository.id, reviewer.id, repository.id, reviewer.id)
    .first();
  if (!member) {
    throw new HttpError(422, "invalid_reviewer", "Reviews come from repository members only.");
  }
  if (reviewer.id === row.user_id) {
    throw new HttpError(422, "invalid_reviewer", "The author cannot review their own pull request.");
  }

  await c.env.DB.prepare(
    `INSERT INTO pull_request_reviews (id, pull_request_id, reviewer_user_id, state, requested_by)
     VALUES (?, ?, ?, 'pending', ?)
     ON CONFLICT (pull_request_id, reviewer_user_id) DO UPDATE SET
       state = CASE WHEN pull_request_reviews.state = 'pending' THEN 'pending' ELSE pull_request_reviews.state END,
       requested_at = datetime('now')`
  )
    .bind(randomId("rev"), row.id, reviewer.id, user.id)
    .run();

  await notifyUser(c.env.DB, {
    userId: reviewer.id,
    actorUserId: user.id,
    type: "review_requested",
    title: `@${user.username} asked you to review #${row.number} ${row.title}`,
    url: `${repositoryBase(repository)}/pulls/${row.number}`,
    repositoryId: repository.id,
    pullRequestId: row.id,
  });

  return ok<{ pullRequest: PullRequestDetail }>(c, {
    pullRequest: await toPullRequestDetail(c.env, repository, row),
  });
});

pullRoutes.post("/:owner/:name/pulls/:number/reviews", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const row = await loadPullRequest(c.env.DB, repository, Number(c.req.param("number")));
  const input = await parseBody(c, reviewSchema);

  if (row.user_id === user.id && input.state !== "commented") {
    throw new HttpError(422, "self_review", "You cannot approve or block your own pull request.");
  }
  if (!resolved.canWrite && input.state !== "commented") {
    throw new HttpError(403, "forbidden", "You need write access to review this pull request.");
  }
  if (input.state === "changes_requested" && !input.body?.trim()) {
    throw new HttpError(422, "validation_failed", "Write a comment when you ask for changes.", {
      body: "Write a comment when you ask for changes.",
    });
  }

  await c.env.DB.prepare(
    `INSERT INTO pull_request_reviews (id, pull_request_id, reviewer_user_id, state, body, submitted_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT (pull_request_id, reviewer_user_id) DO UPDATE SET
       state = excluded.state, body = excluded.body, submitted_at = datetime('now')`
  )
    .bind(randomId("rev"), row.id, user.id, input.state, input.body ?? null)
    .run();

  if (row.user_id) {
    await notifyUser(c.env.DB, {
      userId: row.user_id,
      actorUserId: user.id,
      type: "pull_review",
      title: `@${user.username} reviewed #${row.number} ${row.title} (${input.state.replace("_", " ")})`,
      url: `${repositoryBase(repository)}/pulls/${row.number}`,
      repositoryId: repository.id,
      pullRequestId: row.id,
    });
  }

  await logAudit(c, "pull_request.reviewed", {
    actorUserId: user.id,
    targetType: "pull_request",
    targetId: row.id,
    metadata: { state: input.state },
  });

  return ok<{ pullRequest: PullRequestDetail }>(c, {
    pullRequest: await toPullRequestDetail(c.env, repository, row),
  });
});

/* ------------------------ review comments ------------------------- */

pullRoutes.post("/:owner/:name/pulls/:number/comments", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "comment-create", limit: 120, windowSeconds: 60 * 60 });
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const row = await loadPullRequest(c.env.DB, repository, Number(c.req.param("number")));
  const input = await parseBody(c, reviewCommentSchema);

  if (input.path) {
    const diff = await computeDiff(c.env, repository, row.base_branch, row.head_branch);
    if (!diff.files.some((file) => file.path === input.path)) {
      throw new HttpError(422, "invalid_path", "That file is not part of this comparison.");
    }
  }

  await c.env.DB.prepare(
    `INSERT INTO pull_request_comments (id, pull_request_id, author_user_id, path, line, body)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(randomId("prc"), row.id, user.id, input.path ?? null, input.line ?? null, input.body)
    .run();
  await c.env.DB.prepare("UPDATE pull_requests SET updated_at = datetime('now') WHERE id = ?")
    .bind(row.id)
    .run();

  return ok<{ pullRequest: PullRequestDetail }>(c, {
    pullRequest: await toPullRequestDetail(c.env, repository, row),
  });
});

/* ------------------------------- merge ---------------------------- */

pullRoutes.post("/:owner/:name/pulls/:number/merge", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  if (!resolved.canWrite) {
    throw new HttpError(403, "forbidden", "You need write access to merge a pull request.");
  }
  const row = await loadPullRequest(c.env.DB, repository, Number(c.req.param("number")));
  const input = await parseBody(c, mergePullRequestSchema);

  const reviews = await reviewsForPullRequests(c.env.DB, [row.id]);
  const diff = await computeDiff(c.env, repository, row.base_branch, row.head_branch);
  const check = buildMergeCheck(row, reviews.get(row.id) ?? [], diff);
  if (!check.mergeable) {
    throw new HttpError(422, "not_mergeable", check.reasons.join(" "), {
      merge: check.reasons.join(" "),
    });
  }

  const message = `Merge branch '${row.head_branch}' into '${row.base_branch}'\n\nDevTrack pull request #${row.number}: ${row.title}`;

  if (repository.source === "github") {
    if (!repository.github_full_name) {
      throw new HttpError(400, "not_linked", "This repository has no GitHub link.");
    }
    const token = await tokenForUser(c.env, repository.owner_user_id);
    const result = await mergeGithubBranches(
      repository.github_full_name,
      row.base_branch,
      row.head_branch,
      message,
      token
    );
    if (!result.sha) {
      // GitHub returned "already up to date"; record the merge without a new commit.
      await c.env.DB.prepare(
        `UPDATE pull_requests SET state = 'merged', merged_at = datetime('now'), merged_by = ?,
            updated_at = datetime('now') WHERE id = ?`
      )
        .bind(user.id, row.id)
        .run();
    } else {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `UPDATE pull_requests SET state = 'merged', merged_at = datetime('now'), merged_by = ?,
              merge_commit_sha = ?, updated_at = datetime('now') WHERE id = ?`
        ).bind(user.id, result.sha, row.id),
        c.env.DB.prepare(
          "UPDATE branches SET head_sha = ?, updated_at = datetime('now') WHERE repository_id = ? AND name = ?"
        ).bind(result.sha, repository.id, row.base_branch),
      ]);
    }
  } else {
    // Native merge: copy the head branch file state onto the base branch and
    // record a real commit. Base-only files are kept.
    const files = await c.env.DB.prepare(
      "SELECT path, content, size, sha FROM repository_files WHERE repository_id = ? AND branch_name = ?"
    )
      .bind(repository.id, row.head_branch)
      .all<{ path: string; content: string | null; size: number; sha: string | null }>();

    const sha = newCommitSha();
    const now = new Date().toISOString();
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        `INSERT INTO commits (id, repository_id, sha, branch_name, message, author_name,
            author_email, author_login, author_user_id, committed_at, additions, deletions,
            files_changed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
      ).bind(
        randomId("cmt"),
        repository.id,
        sha,
        row.base_branch,
        message,
        user.name,
        user.email,
        user.username,
        user.id,
        now,
        files.results.length
      ),
      c.env.DB.prepare(
        "UPDATE branches SET head_sha = ?, updated_at = ? WHERE repository_id = ? AND name = ?"
      ).bind(sha, now, repository.id, row.base_branch),
      c.env.DB.prepare(
        `UPDATE pull_requests SET state = 'merged', merged_at = ?, merged_by = ?,
            merge_commit_sha = ?, updated_at = ? WHERE id = ?`
      ).bind(now, user.id, sha, now, row.id),
    ];

    for (const file of files.results) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO repository_files (repository_id, branch_name, path, content, size, sha, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (repository_id, branch_name, path) DO UPDATE SET
             content = excluded.content, size = excluded.size, sha = excluded.sha,
             updated_at = excluded.updated_at`
        ).bind(repository.id, row.base_branch, file.path, file.content, file.size, file.sha, now)
      );
    }

    await c.env.DB.batch(statements);
  }

  if (row.user_id) {
    await notifyUser(c.env.DB, {
      userId: row.user_id,
      actorUserId: user.id,
      type: "pull_merged",
      title: `@${user.username} merged #${row.number} ${row.title}`,
      url: `${repositoryBase(repository)}/pulls/${row.number}`,
      repositoryId: repository.id,
      pullRequestId: row.id,
    });
  }

  await logAudit(c, "pull_request.merged", {
    actorUserId: user.id,
    targetType: "pull_request",
    targetId: row.id,
    metadata: { method: input.method, base: row.base_branch, head: row.head_branch },
  });

  const next = await loadPullRequest(c.env.DB, repository, row.number);
  return ok<{ pullRequest: PullRequestDetail }>(c, {
    pullRequest: await toPullRequestDetail(c.env, repository, next),
  });
});

/* --------------------------- review threads ----------------------- */

pullRoutes.get("/:owner/:name/pulls/:number/comments", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const row = await loadPullRequest(
    c.env.DB,
    resolved.repository,
    Number(c.req.param("number"))
  );
  return ok(c, { comments: await loadPullRequestComments(c.env.DB, row.id) });
});

pullRoutes.post("/:owner/:name/pulls/:number/comments/:commentId/reply", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const row = await loadPullRequest(c.env.DB, repository, Number(c.req.param("number")));
  const input = await parseBody(c, commentBodySchema);
  const parent = await c.env.DB.prepare(
    "SELECT path, line FROM pull_request_comments WHERE id = ? AND pull_request_id = ?"
  )
    .bind(c.req.param("commentId"), row.id)
    .first<{ path: string | null; line: number | null }>();
  if (!parent) throw new HttpError(404, "not_found", "This review comment does not exist.");

  await c.env.DB.prepare(
    `INSERT INTO pull_request_comments (id, pull_request_id, author_user_id, path, line, body)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(randomId("prc"), row.id, user.id, parent.path, parent.line, input.body)
    .run();

  return ok<{ pullRequest: PullRequestDetail }>(c, {
    pullRequest: await toPullRequestDetail(c.env, repository, row),
  });
});
