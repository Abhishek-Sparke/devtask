import { Hono } from "hono";
import {
  blobQuerySchema,
  commitQuerySchema,
  createRepositorySchema,
  importRepositorySchema,
  paginationSchema,
  treeQuerySchema,
  updateRepositorySchema,
  type BlobData,
  type BranchSummary,
  type CommitSummary,
  type ReadmeData,
  type RepositoryDetail,
  type RepositoryFileEntry,
  type RepositorySummary,
  type TreeData,
} from "@devtrack/shared";
import { HttpError, decodeCursor, encodeCursor, ok, parseBody, parseQuery } from "../lib/http";
import { enforceRateLimit, requireUser } from "../lib/security";
import { logAudit } from "../lib/audit";
import { randomId } from "../lib/crypto";
import {
  nativeTree,
  REPOSITORY_DETAIL_SELECT,
  resolveRepository,
  seedNativeRepository,
  initialReadme,
  type RepositoryRow,
  type ResolvedRepository,
} from "../lib/repository";
import { syncRepository } from "../lib/sync";
import { createDefaultLabels } from "../lib/collaboration";
import {
  decodeBase64Content,
  fetchGithubContents,
  fetchGithubReadme,
  fetchGithubRepo,
  GitHubHttpError,
  tokenForUser,
} from "../lib/github";
import type { AppEnv } from "../types";

export const repositoryRoutes = new Hono<AppEnv>();

const MAX_TEXT_BYTES = 200_000;

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

function toSummary(row: RepositoryRow): RepositorySummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    defaultBranch: row.default_branch,
    updatedAt: row.updated_at,
    ownerUsername: row.owner_username,
    source: row.source,
  };
}

function toDetail(resolved: ResolvedRepository): RepositoryDetail {
  const row = resolved.repository;
  return {
    ...toSummary(row),
    archived: row.is_archived === 1,
    createdAt: row.created_at,
    githubFullName: row.github_full_name,
    htmlUrl: row.github_full_name ? `https://github.com/${row.github_full_name}` : null,
    role: resolved.role,
    canManage: resolved.canManage,
    canWrite: resolved.canWrite,
  };
}

function repoSummary(row: RepositoryRow) {
  return toSummary(row);
}

async function loadRepository(db: D1Database, id: string): Promise<RepositoryRow | null> {
  return db
    .prepare(`${REPOSITORY_DETAIL_SELECT} WHERE r.id = ?`)
    .bind(id)
    .first<RepositoryRow>();
}

/* ------------------------------ list ------------------------------ */

repositoryRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const query = parseQuery(c, paginationSchema);
  const limit = query.limit ?? 20;
  const decoded = decodeCursor(query.cursor);

  const where = [
    `(r.owner_user_id = ? OR r.id IN (SELECT repository_id FROM repository_members WHERE user_id = ?)
      OR r.owner_organization_id IN (SELECT organization_id FROM organization_members WHERE user_id = ?))`,
    "r.is_archived = 0",
  ];
  const args: Array<string | number> = [user.id, user.id, user.id];

  if (decoded) {
    const [updatedAt, id] = decoded;
    where.push("(r.updated_at < ? OR (r.updated_at = ? AND r.id < ?))");
    args.push(updatedAt, updatedAt, id);
  }

  const rows = await c.env.DB.prepare(
    `${REPOSITORY_DETAIL_SELECT} WHERE ${where.join(" AND ")}
      ORDER BY r.updated_at DESC, r.id DESC LIMIT ?`
  )
    .bind(...args, limit + 1)
    .all<RepositoryRow>();

  const hasMore = rows.results.length > limit;
  const page = hasMore ? rows.results.slice(0, limit) : rows.results;
  const last = page[page.length - 1];

  return ok<{ repositories: RepositorySummary[]; nextCursor: string | null }>(c, {
    repositories: page.map(repoSummary),
    nextCursor: hasMore && last ? encodeCursor(last.updated_at, last.id) : null,
  });
});

/* ----------------------------- create ----------------------------- */

repositoryRoutes.post("/", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "repository-create", limit: 20, windowSeconds: 60 * 60 });
  const input = await parseBody(c, createRepositorySchema);
  const slug = slugify(input.name);

  if (!slug) {
    throw new HttpError(422, "validation_failed", "Some fields are not valid.", {
      name: "Use letters or numbers in the name.",
    });
  }

  let ownerOrganizationId: string | null = null;
  let ownerSlug = user.username;

  if (input.organization) {
    const org = await c.env.DB.prepare(
      "SELECT id, slug FROM organizations WHERE lower(slug) = lower(?)"
    )
      .bind(input.organization)
      .first<{ id: string; slug: string }>();

    if (!org) {
      throw new HttpError(404, "not_found", "This organization does not exist.");
    }

    const membership = await c.env.DB.prepare(
      "SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?"
    )
      .bind(org.id, user.id)
      .first<{ role: string }>();

    if (!membership || !["owner", "administrator"].includes(membership.role)) {
      throw new HttpError(403, "forbidden", "Only an organization owner or administrator can add a repository.");
    }

    ownerOrganizationId = org.id;
    ownerSlug = org.slug;
  }

  const clash = await c.env.DB.prepare(
    ownerOrganizationId
      ? "SELECT 1 FROM repositories WHERE owner_organization_id = ? AND lower(name) = lower(?)"
      : "SELECT 1 FROM repositories WHERE owner_user_id = ? AND lower(name) = lower(?)"
  )
    .bind(ownerOrganizationId ?? user.id, input.name)
    .first();

  if (clash) {
    throw new HttpError(409, "already_exists", "There is already a repository with this name.", {
      name: "There is already a repository with this name.",
    });
  }

  const id = randomId("repo");
  const branch = "main";

  await c.env.DB.prepare(
    `INSERT INTO repositories (id, name, slug, description, visibility, default_branch,
        owner_user_id, owner_organization_id, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'native')`
  )
    .bind(
      id,
      input.name,
      slug,
      input.description ?? null,
      input.visibility,
      branch,
      ownerOrganizationId ? null : user.id,
      ownerOrganizationId
    )
    .run();

  if (input.initReadme) {
    await seedNativeRepository(c.env.DB, {
      repositoryId: id,
      branchName: branch,
      user,
      message: "Initial commit",
      files: [
        {
          path: "README.md",
          content: initialReadme(input.name, input.description ?? null),
        },
      ],
    });
  } else {
    await c.env.DB.prepare(
      "INSERT INTO branches (id, repository_id, name, is_default) VALUES (?, ?, ?, 1)"
    )
      .bind(randomId("brn"), id, branch)
      .run();
  }

  await createDefaultLabels(c.env.DB, id);

  await logAudit(c, "repository.created", {
    actorUserId: user.id,
    targetType: "repository",
    targetId: id,
    metadata: { name: input.name, visibility: input.visibility },
  });

  const resolved = await resolveRepository(c, ownerSlug, input.name);
  return ok<{ repository: RepositoryDetail }>(c, { repository: toDetail(resolved) }, 201);
});

/* ----------------------------- import ----------------------------- */

repositoryRoutes.post("/import", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "repository-import", limit: 10, windowSeconds: 60 * 60 });
  const input = await parseBody(c, importRepositorySchema);
  const token = await tokenForUser(c.env, user.id);

  const github = await fetchGithubRepo(input.githubFullName, token);

  const existing = await c.env.DB.prepare(
    "SELECT id FROM repositories WHERE github_repo_id = ?"
  )
    .bind(String(github.id))
    .first<{ id: string }>();

  if (existing) {
    throw new HttpError(409, "already_imported", "This GitHub repository is already imported.");
  }

  const name = input.name ?? github.name;
  const slug = slugify(name);
  const clash = await c.env.DB.prepare(
    "SELECT 1 FROM repositories WHERE owner_user_id = ? AND lower(name) = lower(?)"
  )
    .bind(user.id, name)
    .first();

  if (clash) {
    throw new HttpError(409, "already_exists", "You already have a repository with this name.", {
      name: "You already have a repository with this name.",
    });
  }

  const id = randomId("repo");
  await c.env.DB.prepare(
    `INSERT INTO repositories (id, name, slug, description, visibility, default_branch,
        owner_user_id, source, github_repo_id, github_full_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'github', ?, ?)`
  )
    .bind(
      id,
      name,
      slug,
      input.description ?? github.description,
      input.visibility,
      github.default_branch || "main",
      user.id,
      String(github.id),
      github.full_name
    )
    .run();

  const row = await loadRepository(c.env.DB, id);
  if (!row) {
    throw new HttpError(500, "internal_error", "The repository could not be created.");
  }

  let sync: { branches: number; commits: number } | null = null;
  let syncError: string | null = null;
  try {
    sync = await syncRepository(c.env, row);
  } catch (error) {
    // The import is kept. The user can retry the sync from the repository page.
    syncError = error instanceof Error ? error.message : "The first sync failed.";
  }

  await createDefaultLabels(c.env.DB, id);

  await logAudit(c, "repository.imported", {
    actorUserId: user.id,
    targetType: "repository",
    targetId: id,
    metadata: { githubFullName: github.full_name },
  });

  const resolved = await resolveRepository(c, user.username, name);
  return ok<{ repository: RepositoryDetail; sync: typeof sync; syncError: string | null }>(
    c,
    { repository: toDetail(resolved), sync, syncError },
    201
  );
});

/* ------------------------------ detail ---------------------------- */

repositoryRoutes.get("/:owner/:name", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  return ok<{ repository: RepositoryDetail }>(c, { repository: toDetail(resolved) });
});

repositoryRoutes.patch("/:owner/:name", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canManage) {
    throw new HttpError(403, "forbidden", "Only the owner or a maintainer can change this repository.");
  }

  const input = await parseBody(c, updateRepositorySchema);
  const repository = resolved.repository;
  const fields: string[] = [];
  const values: Array<string | number | null> = [];

  if (input.name !== undefined && input.name !== repository.name) {
    const slug = slugify(input.name);
    const clash = await c.env.DB.prepare(
      `SELECT 1 FROM repositories WHERE owner_user_id = ? AND lower(name) = lower(?) AND id <> ?`
    )
      .bind(repository.owner_user_id, input.name, repository.id)
      .first();
    if (clash) {
      throw new HttpError(409, "already_exists", "You already have a repository with this name.", {
        name: "You already have a repository with this name.",
      });
    }
    fields.push("name = ?", "slug = ?");
    values.push(input.name, slug);
  }

  if (input.description !== undefined) {
    fields.push("description = ?");
    values.push(input.description === "" ? null : input.description);
  }
  if (input.visibility !== undefined) {
    fields.push("visibility = ?");
    values.push(input.visibility);
  }
  if (input.archived !== undefined) {
    fields.push("is_archived = ?");
    values.push(input.archived ? 1 : 0);
  }

  if (fields.length === 0) {
    throw new HttpError(422, "validation_failed", "Send at least one changed field.");
  }

  await c.env.DB.prepare(
    `UPDATE repositories SET ${fields.join(", ")}, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(...values, repository.id)
    .run();

  await logAudit(c, input.archived === true ? "repository.archived" : "repository.updated", {
    actorUserId: user.id,
    targetType: "repository",
    targetId: repository.id,
    metadata: { fields: Object.keys(input) },
  });

  const next = await resolveRepository(c, c.req.param("owner"), input.name ?? repository.name);
  return ok<{ repository: RepositoryDetail }>(c, { repository: toDetail(next) });
});

repositoryRoutes.delete("/:owner/:name", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));

  if (resolved.role !== "owner") {
    throw new HttpError(403, "forbidden", "Only the repository owner can delete it.");
  }

  await c.env.DB.prepare("DELETE FROM repositories WHERE id = ?")
    .bind(resolved.repository.id)
    .run();

  await logAudit(c, "repository.deleted", {
    actorUserId: user.id,
    targetType: "repository",
    targetId: resolved.repository.id,
    metadata: { name: resolved.repository.name },
  });

  return ok(c, { success: true });
});

/* ------------------------------- sync ----------------------------- */

repositoryRoutes.post("/:owner/:name/sync", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "repository-sync", limit: 20, windowSeconds: 60 * 60 });
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  if (!resolved.canWrite) {
    throw new HttpError(403, "forbidden", "You do not have write access to this repository.");
  }
  if (resolved.repository.source !== "github" || !resolved.repository.github_full_name) {
    throw new HttpError(400, "not_linked", "This repository is not linked to GitHub.");
  }

  const result = await syncRepository(c.env, resolved.repository);
  await logAudit(c, "repository.synced", {
    actorUserId: user.id,
    targetType: "repository",
    targetId: resolved.repository.id,
    metadata: { ...result },
  });

  return ok(c, { sync: result });
});

/* ----------------------------- branches --------------------------- */

repositoryRoutes.get("/:owner/:name/branches", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const rows = await c.env.DB.prepare(
    `SELECT name, is_default, head_sha, updated_at FROM branches
      WHERE repository_id = ? ORDER BY is_default DESC, name ASC LIMIT 200`
  )
    .bind(resolved.repository.id)
    .all<{ name: string; is_default: number; head_sha: string | null; updated_at: string }>();

  const branches: BranchSummary[] = rows.results.map((row) => ({
    name: row.name,
    isDefault: row.is_default === 1,
    headSha: row.head_sha,
    updatedAt: row.updated_at,
  }));

  return ok<{ branches: BranchSummary[] }>(c, { branches });
});

/* ------------------------------ commits --------------------------- */

repositoryRoutes.get("/:owner/:name/commits", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const query = parseQuery(c, commitQuerySchema);
  const limit = Math.min(query.limit ?? 20, 50);
  const branch = query.branch ?? resolved.repository.default_branch;
  const decoded = decodeCursor(query.cursor);

  const where = ["repository_id = ?", "branch_name = ?"];
  const args: Array<string | number> = [resolved.repository.id, branch];

  if (decoded) {
    const [committedAt, sha] = decoded;
    where.push("(committed_at < ? OR (committed_at = ? AND sha < ?))");
    args.push(committedAt, committedAt, sha);
  }

  const rows = await c.env.DB.prepare(
    `SELECT sha, message, author_name, author_login, committed_at, additions, deletions,
            files_changed, html_url
       FROM commits WHERE ${where.join(" AND ")}
      ORDER BY committed_at DESC, sha DESC LIMIT ?`
  )
    .bind(...args, limit + 1)
    .all<{
      sha: string;
      message: string;
      author_name: string;
      author_login: string | null;
      committed_at: string;
      additions: number;
      deletions: number;
      files_changed: number;
      html_url: string | null;
    }>();

  const hasMore = rows.results.length > limit;
  const page = hasMore ? rows.results.slice(0, limit) : rows.results;
  const last = page[page.length - 1];

  const commits: CommitSummary[] = page.map((row) => ({
    sha: row.sha,
    shortSha: row.sha.slice(0, 7),
    message: row.message,
    authorName: row.author_name,
    authorLogin: row.author_login,
    committedAt: row.committed_at,
    additions: row.additions,
    deletions: row.deletions,
    filesChanged: row.files_changed,
    htmlUrl: row.html_url,
  }));

  return ok<{ commits: CommitSummary[]; branch: string; nextCursor: string | null }>(c, {
    commits,
    branch,
    nextCursor: hasMore && last ? encodeCursor(last.committed_at, last.sha) : null,
  });
});

/* -------------------------------- tree ---------------------------- */

repositoryRoutes.get("/:owner/:name/tree", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const query = parseQuery(c, treeQuerySchema);
  const repository = resolved.repository;
  const ref = query.ref ?? repository.default_branch;
  const path = (query.path ?? "").replace(/^\/+|\/+$/g, "");

  if (repository.source === "native") {
    const files = await c.env.DB.prepare(
      "SELECT path, size, sha FROM repository_files WHERE repository_id = ? AND branch_name = ?"
    )
      .bind(repository.id, ref)
      .all<{ path: string; size: number; sha: string | null }>();

    const data: TreeData = {
      ref,
      path,
      entries: nativeTree(files.results, path),
      truncated: false,
    };
    return ok<{ tree: TreeData }>(c, { tree: data });
  }

  if (!repository.github_full_name) {
    throw new HttpError(400, "not_linked", "This repository has no GitHub link.");
  }

  const token = await tokenForUser(c.env, repository.owner_user_id);
  let contents;
  try {
    contents = await fetchGithubContents(c.env, repository.github_full_name, ref, path, token);
  } catch (error) {
    if (error instanceof GitHubHttpError && error.status === 404 && !token) {
      throw new HttpError(
        404,
        "github_not_found",
        "GitHub returned no content. Connect GitHub to browse private repositories."
      );
    }
    throw error;
  }

  const entries: RepositoryFileEntry[] = Array.isArray(contents)
    ? contents
        .filter((entry) => entry.type === "file" || entry.type === "dir")
        .map((entry) => ({
          name: entry.name,
          path: entry.path,
          type: entry.type as "file" | "dir",
          size: entry.size ?? 0,
          sha: entry.sha ?? null,
        }))
        .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1))
    : [
        {
          name: contents.name,
          path: contents.path,
          type: contents.type === "dir" ? "dir" : "file",
          size: contents.size ?? 0,
          sha: contents.sha ?? null,
        },
      ];

  const data: TreeData = { ref, path, entries, truncated: false };
  return ok<{ tree: TreeData }>(c, { tree: data });
});

/* -------------------------------- blob ---------------------------- */

repositoryRoutes.get("/:owner/:name/blob", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const query = parseQuery(c, blobQuerySchema);
  const repository = resolved.repository;
  const ref = query.ref ?? repository.default_branch;
  const path = query.path.replace(/^\/+/, "");

  if (repository.source === "native") {
    const row = await c.env.DB.prepare(
      "SELECT content, size FROM repository_files WHERE repository_id = ? AND branch_name = ? AND path = ?"
    )
      .bind(repository.id, ref, path)
      .first<{ content: string | null; size: number }>();

    if (!row) {
      throw new HttpError(404, "not_found", "This file does not exist on this branch.");
    }

    const text = row.content ?? "";
    const data: BlobData = {
      path,
      name: path.split("/").pop() ?? path,
      ref,
      size: row.size,
      text: text.includes("\u0000") ? null : text.slice(0, MAX_TEXT_BYTES),
      binary: text.includes("\u0000"),
      truncated: text.length > MAX_TEXT_BYTES,
      htmlUrl: null,
    };
    return ok<{ blob: BlobData }>(c, { blob: data });
  }

  if (!repository.github_full_name) {
    throw new HttpError(400, "not_linked", "This repository has no GitHub link.");
  }

  const token = await tokenForUser(c.env, repository.owner_user_id);
  const contents = await fetchGithubContents(c.env, repository.github_full_name, ref, path, token);

  if (Array.isArray(contents)) {
    throw new HttpError(400, "is_directory", "This path is a directory. Use the tree endpoint.");
  }

  const decoded =
    contents.encoding === "base64" && contents.content
      ? decodeBase64Content(contents.content)
      : null;
  const binary = decoded === null || decoded.includes("\u0000");

  const data: BlobData = {
    path,
    name: contents.name,
    ref,
    size: contents.size ?? 0,
    text: binary ? null : (decoded ?? "").slice(0, MAX_TEXT_BYTES),
    binary,
    truncated: (decoded?.length ?? 0) > MAX_TEXT_BYTES,
    htmlUrl: `https://github.com/${repository.github_full_name}/blob/${encodeURIComponent(ref)}/${path}`,
  };
  return ok<{ blob: BlobData }>(c, { blob: data });
});

/* ------------------------------- readme --------------------------- */

repositoryRoutes.get("/:owner/:name/readme", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const query = parseQuery(c, treeQuerySchema);
  const repository = resolved.repository;
  const ref = query.ref ?? repository.default_branch;

  if (repository.source === "native") {
    const row = await c.env.DB.prepare(
      `SELECT path, content FROM repository_files
        WHERE repository_id = ? AND branch_name = ?
          AND lower(path) IN ('readme.md', 'readme.markdown', 'readme.txt', 'readme')
        LIMIT 1`
    )
      .bind(repository.id, ref)
      .first<{ path: string; content: string | null }>();

    const data: ReadmeData = {
      path: row?.path ?? "",
      ref,
      text: row?.content?.slice(0, MAX_TEXT_BYTES) ?? null,
      truncated: (row?.content?.length ?? 0) > MAX_TEXT_BYTES,
    };
    return ok<{ readme: ReadmeData }>(c, { readme: data });
  }

  if (!repository.github_full_name) {
    throw new HttpError(400, "not_linked", "This repository has no GitHub link.");
  }

  const token = await tokenForUser(c.env, repository.owner_user_id);
  const readme = await fetchGithubReadme(c.env, repository.github_full_name, ref, token);

  if (!readme) {
    const empty: ReadmeData = { path: "", ref, text: null, truncated: false };
    return ok<{ readme: ReadmeData }>(c, { readme: empty });
  }

  const text = decodeBase64Content(readme.content);
  const data: ReadmeData = {
    path: readme.path,
    ref,
    text: text ? text.slice(0, MAX_TEXT_BYTES) : null,
    truncated: text.length > MAX_TEXT_BYTES,
  };
  return ok<{ readme: ReadmeData }>(c, { readme: data });
});
