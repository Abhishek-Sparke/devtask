import { Hono } from "hono";
import {
  createProjectCardSchema,
  createProjectColumnSchema,
  createProjectSchema,
  updateProjectCardSchema,
  type ProjectCard,
  type ProjectColumn,
  type ProjectSummary,
} from "@devtrack/shared";
import { HttpError, ok, parseBody } from "../lib/http";
import { requireUser } from "../lib/security";
import { logAudit } from "../lib/audit";
import { randomId } from "../lib/crypto";
import { requireWritable, resolveRepository } from "../lib/repository";
import type { AppEnv } from "../types";

/** Project boards: columns of cards that link to issues or hold a short note. */
export const projectRoutes = new Hono<AppEnv>();

const DEFAULT_COLUMNS = ["To do", "In progress", "Done"];

async function loadBoard(c: Parameters<typeof resolveRepository>[0], owner: string, name: string) {
  const resolved = await resolveRepository(c, owner, name);
  return resolved;
}

async function boardRows(db: D1Database, projectIds: string[]) {
  const columns = new Map<string, ProjectColumn[]>();
  const cards = new Map<string, ProjectCard[]>();
  if (projectIds.length === 0) return { columns, cards };

  const placeholders = projectIds.map(() => "?").join(", ");
  const columnRows = await db
    .prepare(
      `SELECT id, project_id, name, position FROM project_columns
        WHERE project_id IN (${placeholders}) ORDER BY position ASC, created_at ASC`
    )
    .bind(...projectIds)
    .all<{ id: string; project_id: string; name: string; position: number }>();

  for (const row of columnRows.results) {
    const list = columns.get(row.project_id) ?? [];
    list.push({ id: row.id, name: row.name, position: row.position, cards: [] });
    columns.set(row.project_id, list);
  }

  const columnIds = columnRows.results.map((row) => row.id);
  if (columnIds.length === 0) return { columns, cards };

  const cardPlaceholders = columnIds.map(() => "?").join(", ");
  const cardRows = await db
    .prepare(
      `SELECT pc.id, pc.column_id, pc.issue_id, pc.note, pc.position, pc.created_at,
              i.number AS issue_number, i.title AS issue_title, i.state AS issue_state
         FROM project_cards pc LEFT JOIN issues i ON i.id = pc.issue_id
        WHERE pc.column_id IN (${cardPlaceholders})
        ORDER BY pc.position ASC, pc.created_at ASC`
    )
    .bind(...columnIds)
    .all<{
      id: string;
      column_id: string;
      issue_id: string | null;
      note: string | null;
      position: number;
      created_at: string;
      issue_number: number | null;
      issue_title: string | null;
      issue_state: "open" | "closed" | null;
    }>();

  for (const row of cardRows.results) {
    const list = cards.get(row.column_id) ?? [];
    list.push({
      id: row.id,
      columnId: row.column_id,
      issueId: row.issue_id,
      issueNumber: row.issue_number,
      issueTitle: row.issue_title,
      issueState: row.issue_state,
      note: row.note,
      position: row.position,
      createdAt: row.created_at,
    });
    cards.set(row.column_id, list);
  }

  return { columns, cards };
}

projectRoutes.get("/:owner/:name/projects", async (c) => {
  const resolved = await loadBoard(c, c.req.param("owner"), c.req.param("name"));
  const rows = await c.env.DB.prepare(
    `SELECT id, name, description, created_at FROM projects
      WHERE repository_id = ? ORDER BY created_at ASC`
  )
    .bind(resolved.repository.id)
    .all<{
      id: string;
      name: string;
      description: string | null;
      created_at: string;
    }>();

  const ids = rows.results.map((row) => row.id);
  const { columns, cards } = await boardRows(c.env.DB, ids);

  const projects: ProjectSummary[] = rows.results.map((row) => {
    const boardColumns = (columns.get(row.id) ?? []).map((column) => ({
      ...column,
      cards: cards.get(column.id) ?? [],
    }));
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      createdAt: row.created_at,
      columns: boardColumns,
    };
  });

  return ok<{ projects: ProjectSummary[]; canWrite: boolean; canManage: boolean }>(c, {
    projects,
    canWrite: resolved.canWrite,
    canManage: resolved.canManage,
  });
});

projectRoutes.post("/:owner/:name/projects", async (c) => {
  const user = requireUser(c);
  const resolved = await loadBoard(c, c.req.param("owner"), c.req.param("name"));
  requireWritable(resolved);
  const input = await parseBody(c, createProjectSchema);

  const clash = await c.env.DB.prepare(
    "SELECT 1 FROM projects WHERE repository_id = ? AND lower(name) = lower(?)"
  )
    .bind(resolved.repository.id, input.name)
    .first();
  if (clash) {
    throw new HttpError(409, "already_exists", "This repository already has a board with that name.", {
      name: "This board already exists.",
    });
  }

  const projectId = randomId("prj");
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      "INSERT INTO projects (id, repository_id, name, description, created_by) VALUES (?, ?, ?, ?, ?)"
    ).bind(projectId, resolved.repository.id, input.name, input.description ?? null, user.id),
  ];

  DEFAULT_COLUMNS.forEach((columnName, index) => {
    statements.push(
      c.env.DB.prepare(
        "INSERT INTO project_columns (id, project_id, name, position) VALUES (?, ?, ?, ?)"
      ).bind(randomId("col"), projectId, columnName, index)
    );
  });

  await c.env.DB.batch(statements);

  await logAudit(c, "project.created", {
    actorUserId: user.id,
    targetType: "project",
    targetId: projectId,
    metadata: { repositoryId: resolved.repository.id, name: input.name },
  });

  return ok(c, { id: projectId }, 201);
});

projectRoutes.delete("/:owner/:name/projects/:projectId", async (c) => {
  const user = requireUser(c);
  const resolved = await loadBoard(c, c.req.param("owner"), c.req.param("name"));
  requireWritable(resolved);

  const result = await c.env.DB.prepare(
    "DELETE FROM projects WHERE id = ? AND repository_id = ?"
  )
    .bind(c.req.param("projectId"), resolved.repository.id)
    .run();

  if (!result.meta.changes) {
    throw new HttpError(404, "not_found", "This board does not exist.");
  }

  await logAudit(c, "project.deleted", {
    actorUserId: user.id,
    targetType: "project",
    targetId: c.req.param("projectId"),
    metadata: { repositoryId: resolved.repository.id },
  });

  return ok(c, { success: true });
});

async function requireProject(c: Parameters<typeof resolveRepository>[0], repositoryId: string, projectId: string) {
  const project = await c.env.DB.prepare(
    "SELECT id FROM projects WHERE id = ? AND repository_id = ?"
  )
    .bind(projectId, repositoryId)
    .first<{ id: string }>();
  if (!project) {
    throw new HttpError(404, "not_found", "This board does not exist.");
  }
  return project;
}

projectRoutes.post("/:owner/:name/projects/:projectId/columns", async (c) => {
  const resolved = await loadBoard(c, c.req.param("owner"), c.req.param("name"));
  requireWritable(resolved);
  await requireProject(c, resolved.repository.id, c.req.param("projectId"));
  const input = await parseBody(c, createProjectColumnSchema);

  const last = await c.env.DB.prepare(
    "SELECT COALESCE(max(position), -1) AS last FROM project_columns WHERE project_id = ?"
  )
    .bind(c.req.param("projectId"))
    .first<{ last: number }>();

  const id = randomId("col");
  await c.env.DB.prepare(
    "INSERT INTO project_columns (id, project_id, name, position) VALUES (?, ?, ?, ?)"
  )
    .bind(id, c.req.param("projectId"), input.name, (last?.last ?? -1) + 1)
    .run();

  return ok(c, { id }, 201);
});

projectRoutes.delete("/:owner/:name/projects/:projectId/columns/:columnId", async (c) => {
  const resolved = await loadBoard(c, c.req.param("owner"), c.req.param("name"));
  requireWritable(resolved);
  await requireProject(c, resolved.repository.id, c.req.param("projectId"));

  const columns = await c.env.DB.prepare(
    "SELECT id FROM project_columns WHERE project_id = ?"
  )
    .bind(c.req.param("projectId"))
    .all<{ id: string }>();

  if (columns.results.length <= 1) {
    throw new HttpError(422, "validation_failed", "A board needs at least one column.");
  }

  const result = await c.env.DB.prepare(
    "DELETE FROM project_columns WHERE id = ? AND project_id = ?"
  )
    .bind(c.req.param("columnId"), c.req.param("projectId"))
    .run();

  if (!result.meta.changes) {
    throw new HttpError(404, "not_found", "This column does not exist.");
  }
  return ok(c, { success: true });
});

projectRoutes.post("/:owner/:name/projects/:projectId/cards", async (c) => {
  const user = requireUser(c);
  const resolved = await loadBoard(c, c.req.param("owner"), c.req.param("name"));
  requireWritable(resolved);
  await requireProject(c, resolved.repository.id, c.req.param("projectId"));
  const input = await parseBody(c, createProjectCardSchema);

  const column = await c.env.DB.prepare(
    "SELECT id FROM project_columns WHERE id = ? AND project_id = ?"
  )
    .bind(input.columnId, c.req.param("projectId"))
    .first<{ id: string }>();
  if (!column) {
    throw new HttpError(404, "not_found", "This column does not exist.");
  }

  if (input.issueId) {
    const issue = await c.env.DB.prepare(
      "SELECT 1 AS found FROM issues WHERE id = ? AND repository_id = ?"
    )
      .bind(input.issueId, resolved.repository.id)
      .first();
    if (!issue) {
      throw new HttpError(404, "not_found", "This issue does not belong to this repository.");
    }
  }

  const last = await c.env.DB.prepare(
    "SELECT COALESCE(max(position), -1) AS last FROM project_cards WHERE column_id = ?"
  )
    .bind(input.columnId)
    .first<{ last: number }>();

  const id = randomId("crd");
  await c.env.DB.prepare(
    "INSERT INTO project_cards (id, column_id, issue_id, note, position) VALUES (?, ?, ?, ?, ?)"
  )
    .bind(
      id,
      input.columnId,
      input.issueId ?? null,
      input.note ?? null,
      (last?.last ?? -1) + 1
    )
    .run();

  await logAudit(c, "project.card_added", {
    actorUserId: user.id,
    targetType: "project",
    targetId: c.req.param("projectId"),
    metadata: { repositoryId: resolved.repository.id, issueId: input.issueId ?? null },
  });

  return ok(c, { id }, 201);
});

projectRoutes.patch("/:owner/:name/projects/:projectId/cards/:cardId", async (c) => {
  const resolved = await loadBoard(c, c.req.param("owner"), c.req.param("name"));
  requireWritable(resolved);
  await requireProject(c, resolved.repository.id, c.req.param("projectId"));
  const input = await parseBody(c, updateProjectCardSchema);

  const column = await c.env.DB.prepare(
    "SELECT id FROM project_columns WHERE id = ? AND project_id = ?"
  )
    .bind(input.columnId, c.req.param("projectId"))
    .first<{ id: string }>();
  if (!column) {
    throw new HttpError(404, "not_found", "This column does not exist.");
  }

  const card = await c.env.DB.prepare(
    `SELECT pc.id FROM project_cards pc JOIN project_columns col ON col.id = pc.column_id
      WHERE pc.id = ? AND col.project_id = ?`
  )
    .bind(c.req.param("cardId"), c.req.param("projectId"))
    .first<{ id: string }>();
  if (!card) {
    throw new HttpError(404, "not_found", "This card does not exist.");
  }

  const last = await c.env.DB.prepare(
    "SELECT COALESCE(max(position), -1) AS last FROM project_cards WHERE column_id = ?"
  )
    .bind(input.columnId)
    .first<{ last: number }>();

  await c.env.DB.prepare(
    "UPDATE project_cards SET column_id = ?, position = ?, updated_at = datetime('now') WHERE id = ?"
  )
    .bind(input.columnId, (last?.last ?? -1) + 1, c.req.param("cardId"))
    .run();

  return ok(c, { success: true });
});

projectRoutes.delete("/:owner/:name/projects/:projectId/cards/:cardId", async (c) => {
  const resolved = await loadBoard(c, c.req.param("owner"), c.req.param("name"));
  requireWritable(resolved);
  await requireProject(c, resolved.repository.id, c.req.param("projectId"));

  const result = await c.env.DB.prepare(
    `DELETE FROM project_cards WHERE id = ? AND column_id IN
      (SELECT id FROM project_columns WHERE project_id = ?)`
  )
    .bind(c.req.param("cardId"), c.req.param("projectId"))
    .run();

  if (!result.meta.changes) {
    throw new HttpError(404, "not_found", "This card does not exist.");
  }
  return ok(c, { success: true });
});
