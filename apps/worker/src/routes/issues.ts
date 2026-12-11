import { Hono } from "hono";
import {
  commentBodySchema,
  createIssueSchema,
  createLabelSchema,
  createMilestoneSchema,
  issueQuerySchema,
  updateIssueSchema,
  updateLabelSchema,
  updateMilestoneSchema,
  type IssueSummary,
  type LabelSummary,
  type MilestoneSummary,
  type RepositoryMember,
} from "@devtrack/shared";
import { HttpError, decodeCursor, encodeCursor, ok, parseBody, parseQuery } from "../lib/http";
import { enforceRateLimit, requireUser } from "../lib/security";
import { logAudit } from "../lib/audit";
import { randomId } from "../lib/crypto";
import { resolveRepository, type RepositoryRow } from "../lib/repository";
import {
  ISSUE_SELECT,
  assigneesForIssues,
  labelsForIssues,
  listLabels,
  listMilestones,
  listRepositoryMembers,
  loadIssueComments,
  loadIssueDetail,
  nextRepositoryNumber,
  notifyUser,
  requireAssignableUser,
  toIssueSummary,
  type IssueRow,
} from "../lib/collaboration";
import type { AppEnv } from "../types";

export const issueRoutes = new Hono<AppEnv>();

/* ----------------------------- helpers ---------------------------- */

function repositoryBase(repository: RepositoryRow): string {
  return `/repositories/${encodeURIComponent(repository.owner_username)}/${encodeURIComponent(repository.name)}`;
}

async function validateLabelIds(
  db: D1Database,
  repository: RepositoryRow,
  labelIds: string[]
): Promise<string[]> {
  if (labelIds.length === 0) return [];
  const unique = [...new Set(labelIds)];
  const placeholders = unique.map(() => "?").join(", ");
  const rows = await db
    .prepare(`SELECT id FROM labels WHERE repository_id = ? AND id IN (${placeholders})`)
    .bind(repository.id, ...unique)
    .all<{ id: string }>();
  const known = new Set(rows.results.map((row) => row.id));
  const missing = unique.filter((id) => !known.has(id));
  if (missing.length > 0) {
    throw new HttpError(422, "invalid_label", "One of the chosen labels does not exist.");
  }
  return unique;
}

async function validateMilestoneId(
  db: D1Database,
  repository: RepositoryRow,
  milestoneId: string | null | undefined
): Promise<string | null> {
  if (!milestoneId) return null;
  const row = await db
    .prepare("SELECT id FROM milestones WHERE id = ? AND repository_id = ?")
    .bind(milestoneId, repository.id)
    .first();
  if (!row) throw new HttpError(422, "invalid_milestone", "That milestone does not exist.");
  return milestoneId;
}

async function validateAssignees(
  db: D1Database,
  repository: RepositoryRow,
  assigneeIds: string[]
): Promise<string[]> {
  const unique = [...new Set(assigneeIds)];
  for (const id of unique) await requireAssignableUser(db, repository, id);
  return unique;
}

async function replaceIssueLabels(
  db: D1Database,
  issueId: string,
  labelIds: string[]
): Promise<void> {
  await db.prepare("DELETE FROM issue_labels WHERE issue_id = ?").bind(issueId).run();
  if (labelIds.length === 0) return;
  await db.batch(
    labelIds.map((labelId) =>
      db
        .prepare("INSERT OR IGNORE INTO issue_labels (issue_id, label_id) VALUES (?, ?)")
        .bind(issueId, labelId)
    )
  );
}

async function replaceIssueAssignees(
  db: D1Database,
  issueId: string,
  userIds: string[]
): Promise<void> {
  await db.prepare("DELETE FROM issue_assignees WHERE issue_id = ?").bind(issueId).run();
  if (userIds.length === 0) return;
  await db.batch(
    userIds.map((userId) =>
      db
        .prepare("INSERT OR IGNORE INTO issue_assignees (issue_id, user_id) VALUES (?, ?)")
        .bind(issueId, userId)
    )
  );
}

/* ------------------------------ labels ---------------------------- */

issueRoutes.get("/:owner/:name/labels", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const labels = await listLabels(c.env.DB, resolved.repository.id);
  return ok<{ labels: LabelSummary[] }>(c, { labels });
});

issueRoutes.post("/:owner/:name/labels", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canWrite) {
    throw new HttpError(403, "forbidden", "You need write access to create a label.");
  }
  const input = await parseBody(c, createLabelSchema);
  const existing = await c.env.DB.prepare(
    "SELECT 1 FROM labels WHERE repository_id = ? AND lower(name) = lower(?)"
  )
    .bind(resolved.repository.id, input.name)
    .first();
  if (existing) {
    throw new HttpError(409, "already_exists", "A label with this name already exists.");
  }

  const id = randomId("lbl");
  await c.env.DB.prepare(
    "INSERT INTO labels (id, repository_id, name, color, description) VALUES (?, ?, ?, ?, ?)"
  )
    .bind(id, resolved.repository.id, input.name, input.color, input.description ?? null)
    .run();

  await logAudit(c, "label.created", {
    actorUserId: user.id,
    targetType: "repository",
    targetId: resolved.repository.id,
    metadata: { name: input.name },
  });

  const labels = await listLabels(c.env.DB, resolved.repository.id);
  return ok<{ labels: LabelSummary[] }>(c, { labels }, 201);
});

issueRoutes.patch("/:owner/:name/labels/:labelId", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canWrite) throw new HttpError(403, "forbidden", "You need write access to edit labels.");
  const input = await parseBody(c, updateLabelSchema);
  const labelId = c.req.param("labelId");

  const fields: string[] = [];
  const values: Array<string | null> = [];
  if (input.name !== undefined) {
    const clash = await c.env.DB.prepare(
      "SELECT 1 FROM labels WHERE repository_id = ? AND lower(name) = lower(?) AND id <> ?"
    )
      .bind(resolved.repository.id, input.name, labelId)
      .first();
    if (clash) throw new HttpError(409, "already_exists", "A label with this name already exists.");
    fields.push("name = ?");
    values.push(input.name);
  }
  if (input.color !== undefined) {
    fields.push("color = ?");
    values.push(input.color);
  }
  if (input.description !== undefined) {
    fields.push("description = ?");
    values.push(input.description === "" ? null : input.description);
  }

  const result = await c.env.DB.prepare(
    `UPDATE labels SET ${fields.join(", ")} WHERE id = ? AND repository_id = ?`
  )
    .bind(...values, labelId, resolved.repository.id)
    .run();
  if (!result.meta.changes) throw new HttpError(404, "not_found", "This label does not exist.");

  await logAudit(c, "label.updated", {
    actorUserId: user.id,
    targetType: "repository",
    targetId: resolved.repository.id,
    metadata: { labelId },
  });

  return ok<{ labels: LabelSummary[] }>(c, {
    labels: await listLabels(c.env.DB, resolved.repository.id),
  });
});

issueRoutes.delete("/:owner/:name/labels/:labelId", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canManage) throw new HttpError(403, "forbidden", "Only maintainers can delete labels.");
  const result = await c.env.DB.prepare("DELETE FROM labels WHERE id = ? AND repository_id = ?")
    .bind(c.req.param("labelId"), resolved.repository.id)
    .run();
  if (!result.meta.changes) throw new HttpError(404, "not_found", "This label does not exist.");
  return ok(c, { labels: await listLabels(c.env.DB, resolved.repository.id) });
});

/* ---------------------------- milestones -------------------------- */

issueRoutes.get("/:owner/:name/milestones", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  return ok<{ milestones: MilestoneSummary[] }>(c, {
    milestones: await listMilestones(c.env.DB, resolved.repository.id),
  });
});

issueRoutes.post("/:owner/:name/milestones", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canWrite) {
    throw new HttpError(403, "forbidden", "You need write access to create a milestone.");
  }
  const input = await parseBody(c, createMilestoneSchema);
  const id = randomId("mls");
  try {
    await c.env.DB.prepare(
      "INSERT INTO milestones (id, repository_id, title, description, due_date) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(id, resolved.repository.id, input.title, input.description ?? null, input.dueDate ?? null)
      .run();
  } catch {
    throw new HttpError(409, "already_exists", "A milestone with this title already exists.");
  }
  return ok<{ milestones: MilestoneSummary[] }>(
    c,
    { milestones: await listMilestones(c.env.DB, resolved.repository.id) },
    201
  );
});

issueRoutes.patch("/:owner/:name/milestones/:milestoneId", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canWrite) {
    throw new HttpError(403, "forbidden", "You need write access to edit a milestone.");
  }
  const input = await parseBody(c, updateMilestoneSchema);
  const fields: string[] = [];
  const values: Array<string | null> = [];
  if (input.title !== undefined) {
    fields.push("title = ?");
    values.push(input.title);
  }
  if (input.description !== undefined) {
    fields.push("description = ?");
    values.push(input.description === "" ? null : input.description);
  }
  if (input.dueDate !== undefined) {
    fields.push("due_date = ?");
    values.push(input.dueDate ?? null);
  }
  if (input.state !== undefined) {
    fields.push("state = ?");
    values.push(input.state);
  }

  const result = await c.env.DB.prepare(
    `UPDATE milestones SET ${fields.join(", ")}, updated_at = datetime('now')
      WHERE id = ? AND repository_id = ?`
  )
    .bind(...values, c.req.param("milestoneId"), resolved.repository.id)
    .run();
  if (!result.meta.changes) throw new HttpError(404, "not_found", "This milestone does not exist.");

  return ok<{ milestones: MilestoneSummary[] }>(c, {
    milestones: await listMilestones(c.env.DB, resolved.repository.id),
  });
});

issueRoutes.delete("/:owner/:name/milestones/:milestoneId", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canManage) {
    throw new HttpError(403, "forbidden", "Only maintainers can delete a milestone.");
  }
  const result = await c.env.DB.prepare(
    "DELETE FROM milestones WHERE id = ? AND repository_id = ?"
  )
    .bind(c.req.param("milestoneId"), resolved.repository.id)
    .run();
  if (!result.meta.changes) throw new HttpError(404, "not_found", "This milestone does not exist.");
  return ok(c, { milestones: await listMilestones(c.env.DB, resolved.repository.id) });
});

/* ----------------------------- members ---------------------------- */

issueRoutes.get("/:owner/:name/members", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  return ok<{ members: RepositoryMember[] }>(c, {
    members: await listRepositoryMembers(c.env.DB, resolved.repository),
  });
});

/* ------------------------------ issues ---------------------------- */

issueRoutes.get("/:owner/:name/issues", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const query = parseQuery(c, issueQuerySchema);
  const limit = Math.min(query.limit ?? 20, 50);
  const decoded = decodeCursor(query.cursor);

  const where = ["i.repository_id = ?"];
  const args: Array<string | number> = [repository.id];

  const state = query.state ?? "open";
  if (state !== "all") {
    where.push("i.state = ?");
    args.push(state);
  }
  if (query.q) {
    where.push("(lower(i.title) LIKE ? OR lower(COALESCE(i.body, '')) LIKE ?)");
    const needle = `%${query.q.toLowerCase()}%`;
    args.push(needle, needle);
  }
  if (query.label) {
    where.push(
      `i.id IN (SELECT il.issue_id FROM issue_labels il JOIN labels l ON l.id = il.label_id
                WHERE l.repository_id = ? AND (l.id = ? OR lower(l.name) = lower(?)))`
    );
    args.push(repository.id, query.label, query.label);
  }
  if (query.milestone) {
    if (query.milestone === "none") {
      where.push("i.milestone_id IS NULL");
    } else {
      where.push("i.milestone_id = ?");
      args.push(query.milestone);
    }
  }
  if (query.assignee) {
    if (query.assignee === "none") {
      where.push("NOT EXISTS (SELECT 1 FROM issue_assignees ia WHERE ia.issue_id = i.id)");
    } else if (query.assignee === "me") {
      where.push("EXISTS (SELECT 1 FROM issue_assignees ia WHERE ia.issue_id = i.id AND ia.user_id = ?)");
      args.push(c.get("user")?.id ?? "");
    } else {
      where.push(
        `EXISTS (SELECT 1 FROM issue_assignees ia JOIN users a ON a.id = ia.user_id
                  WHERE ia.issue_id = i.id AND (ia.user_id = ? OR lower(a.username) = lower(?)))`
      );
      args.push(query.assignee, query.assignee);
    }
  }
  if (decoded) {
    const [updatedAt, id] = decoded;
    where.push("(i.updated_at < ? OR (i.updated_at = ? AND i.id < ?))");
    args.push(updatedAt, updatedAt, id);
  }

  const rows = await c.env.DB.prepare(
    `${ISSUE_SELECT} WHERE ${where.join(" AND ")}
      ORDER BY i.updated_at DESC, i.id DESC LIMIT ?`
  )
    .bind(...args, limit + 1)
    .all<IssueRow>();

  const hasMore = rows.results.length > limit;
  const page = hasMore ? rows.results.slice(0, limit) : rows.results;
  const ids = page.map((row) => row.id);
  const [labels, assignees] = await Promise.all([
    labelsForIssues(c.env.DB, repository.id, ids),
    assigneesForIssues(c.env.DB, ids),
  ]);
  const last = page[page.length - 1];

  const issues: IssueSummary[] = page.map((row) =>
    toIssueSummary(row, repository, labels.get(row.id) ?? [], assignees.get(row.id) ?? [])
  );

  return ok<{ issues: IssueSummary[]; nextCursor: string | null }>(c, {
    issues,
    nextCursor: hasMore && last ? encodeCursor(last.updated_at, last.id) : null,
  });
});

issueRoutes.post("/:owner/:name/issues", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "issue-create", limit: 40, windowSeconds: 60 * 60 });
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canWrite) {
    throw new HttpError(403, "forbidden", "You need write access to open an issue.");
  }
  const repository = resolved.repository;
  if (repository.is_archived === 1) {
    throw new HttpError(400, "archived", "This repository is archived. Reopen it to add issues.");
  }

  const input = await parseBody(c, createIssueSchema);
  const labelIds = await validateLabelIds(c.env.DB, repository, input.labelIds ?? []);
  const milestoneId = await validateMilestoneId(c.env.DB, repository, input.milestoneId);
  const assigneeIds = await validateAssignees(c.env.DB, repository, input.assigneeIds ?? []);
  const number = await nextRepositoryNumber(c.env.DB, "issues", repository.id);
  const id = randomId("iss");

  await c.env.DB.prepare(
    `INSERT INTO issues (id, repository_id, number, title, body, author_user_id, milestone_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, repository.id, number, input.title, input.body ?? null, user.id, milestoneId)
    .run();

  await replaceIssueLabels(c.env.DB, id, labelIds);
  await replaceIssueAssignees(c.env.DB, id, assigneeIds);

  const url = `${repositoryBase(repository)}/issues/${number}`;
  for (const assigneeId of assigneeIds) {
    await notifyUser(c.env.DB, {
      userId: assigneeId,
      actorUserId: user.id,
      type: "issue_assigned",
      title: `@${user.username} assigned you to #${number} ${input.title}`,
      url,
      repositoryId: repository.id,
      issueId: id,
    });
  }

  await logAudit(c, "issue.created", {
    actorUserId: user.id,
    targetType: "issue",
    targetId: id,
    metadata: { repository: repository.name, number },
  });

  const detail = await loadIssueDetail(c, repository, number);
  return ok<{ issue: typeof detail.issue }>(c, { issue: detail.issue }, 201);
});

issueRoutes.get("/:owner/:name/issues/:number", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const detail = await loadIssueDetail(c, resolved.repository, Number(c.req.param("number")));
  return ok(c, { issue: detail.issue });
});

issueRoutes.patch("/:owner/:name/issues/:number", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const number = Number(c.req.param("number"));
  const existing = await loadIssueDetail(c, repository, number);

  const isAuthor = existing.issue.author?.id === user.id;
  if (!resolved.canWrite || (!resolved.canManage && !isAuthor)) {
    throw new HttpError(403, "forbidden", "Only the author or a maintainer can edit this issue.");
  }
  if (resolved.repository.is_archived === 1) {
    throw new HttpError(400, "archived", "This repository is archived. Reopen it to change issues.");
  }

  const input = await parseBody(c, updateIssueSchema);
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
  if (input.milestoneId !== undefined) {
    fields.push("milestone_id = ?");
    values.push(await validateMilestoneId(c.env.DB, repository, input.milestoneId));
  }
  if (input.state !== undefined && input.state !== existing.issue.state) {
    fields.push("state = ?", "closed_at = ?", "closed_by = ?");
    values.push(
      input.state,
      input.state === "closed" ? new Date().toISOString() : null,
      input.state === "closed" ? user.id : null
    );
  }

  if (fields.length > 0) {
    await c.env.DB.prepare(
      `UPDATE issues SET ${fields.join(", ")}, updated_at = datetime('now')
        WHERE id = ? AND repository_id = ?`
    )
      .bind(...values, existing.issue.id, repository.id)
      .run();
  }

  if (input.labelIds !== undefined) {
    const labelIds = await validateLabelIds(c.env.DB, repository, input.labelIds);
    await replaceIssueLabels(c.env.DB, existing.issue.id, labelIds);
  }

  if (input.assigneeIds !== undefined) {
    const assigneeIds = await validateAssignees(c.env.DB, repository, input.assigneeIds);
    await replaceIssueAssignees(c.env.DB, existing.issue.id, assigneeIds);
    const previous = new Set(existing.issue.assignees.map((assignee) => assignee.id));
    for (const assigneeId of assigneeIds) {
      if (previous.has(assigneeId)) continue;
      await notifyUser(c.env.DB, {
        userId: assigneeId,
        actorUserId: user.id,
        type: "issue_assigned",
        title: `@${user.username} assigned you to #${number} ${existing.issue.title}`,
        url: `${repositoryBase(repository)}/issues/${number}`,
        repositoryId: repository.id,
        issueId: existing.issue.id,
      });
    }
  }

  if (input.state === "closed" && existing.issue.state === "open") {
    await c.env.DB.prepare("UPDATE issues SET updated_at = datetime('now') WHERE id = ?")
      .bind(existing.issue.id)
      .run();
  }

  await logAudit(c, "issue.updated", {
    actorUserId: user.id,
    targetType: "issue",
    targetId: existing.issue.id,
    metadata: { fields: Object.keys(input) },
  });

  const detail = await loadIssueDetail(c, repository, number);
  return ok(c, { issue: detail.issue });
});

/* ---------------------------- comments ---------------------------- */

issueRoutes.post("/:owner/:name/issues/:number/comments", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "comment-create", limit: 120, windowSeconds: 60 * 60 });
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repository = resolved.repository;
  const number = Number(c.req.param("number"));
  const existing = await loadIssueDetail(c, repository, number);
  const input = await parseBody(c, commentBodySchema);
  const id = randomId("cmt");

  await c.env.DB.prepare(
    "INSERT INTO issue_comments (id, issue_id, author_user_id, body) VALUES (?, ?, ?, ?)"
  )
    .bind(id, existing.issue.id, user.id, input.body)
    .run();
  await c.env.DB.prepare("UPDATE issues SET updated_at = datetime('now') WHERE id = ?")
    .bind(existing.issue.id)
    .run();

  // Tell the author and the assignees, but never the commenter.
  const recipients = new Set<string>();
  if (existing.issue.author) recipients.add(existing.issue.author.id);
  for (const assignee of existing.issue.assignees) recipients.add(assignee.id);
  for (const userId of recipients) {
    await notifyUser(c.env.DB, {
      userId,
      actorUserId: user.id,
      type: "issue_comment",
      title: `@${user.username} commented on #${number} ${existing.issue.title}`,
      url: `${repositoryBase(repository)}/issues/${number}`,
      repositoryId: repository.id,
      issueId: existing.issue.id,
    });
  }

  return ok(c, { comments: await loadIssueComments(c.env.DB, existing.issue.id) }, 201);
});

issueRoutes.patch("/:owner/:name/issues/:number/comments/:commentId", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const existing = await loadIssueDetail(c, resolved.repository, Number(c.req.param("number")));
  const input = await parseBody(c, commentBodySchema);
  const commentId = c.req.param("commentId");
  const comment = existing.issue.comments.find((item) => item.id === commentId);
  if (!comment) throw new HttpError(404, "not_found", "This comment does not exist.");
  if (comment.author?.id !== user.id && !resolved.canManage) {
    throw new HttpError(403, "forbidden", "You can only edit your own comments.");
  }

  await c.env.DB.prepare(
    "UPDATE issue_comments SET body = ?, updated_at = datetime('now') WHERE id = ?"
  )
    .bind(input.body, commentId)
    .run();

  return ok(c, { comments: await loadIssueComments(c.env.DB, existing.issue.id) });
});

issueRoutes.delete("/:owner/:name/issues/:number/comments/:commentId", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const existing = await loadIssueDetail(c, resolved.repository, Number(c.req.param("number")));
  const commentId = c.req.param("commentId");
  const comment = existing.issue.comments.find((item) => item.id === commentId);
  if (!comment) throw new HttpError(404, "not_found", "This comment does not exist.");
  if (comment.author?.id !== user.id && !resolved.canManage) {
    throw new HttpError(403, "forbidden", "You can only delete your own comments.");
  }

  await c.env.DB.prepare("DELETE FROM issue_comments WHERE id = ?").bind(commentId).run();
  return ok(c, { comments: await loadIssueComments(c.env.DB, existing.issue.id) });
});
