import type { Context } from "hono";
import type { RepositoryRole } from "@devtrack/shared";
import { HttpError } from "./http";
import { randomHex, randomId, sha256Hex } from "./crypto";
import type { AppEnv, SessionUserRow } from "../types";

export interface RepositoryRow {
  id: string;
  name: string;
  description: string | null;
  visibility: "public" | "private";
  default_branch: string;
  updated_at: string;
  created_at: string;
  source: "native" | "github";
  is_archived: number;
  github_full_name: string | null;
  owner_user_id: string | null;
  owner_organization_id: string | null;
  owner_username: string;
  owner_name: string;
  owner_avatar_url: string | null;
}

export interface ResolvedRepository {
  repository: RepositoryRow;
  role: RepositoryRole;
  canManage: boolean;
  canWrite: boolean;
}

export const REPOSITORY_DETAIL_SELECT = `SELECT r.id, r.name, r.description, r.visibility, r.default_branch,
       r.updated_at, r.created_at, r.source, r.is_archived, r.github_full_name,
       r.owner_user_id, r.owner_organization_id,
       COALESCE(u.username, o.slug) AS owner_username,
       COALESCE(u.name, o.name) AS owner_name,
       COALESCE(u.avatar_url, o.avatar_url) AS owner_avatar_url
  FROM repositories r
  LEFT JOIN users u ON u.id = r.owner_user_id
  LEFT JOIN organizations o ON o.id = r.owner_organization_id`;

const MANAGE_ROLES: RepositoryRole[] = ["owner", "administrator", "maintainer"];

/**
 * Finds a repository by owner name and slug, then works out what the viewer may
 * do. Private repositories resolve only for the owner and members.
 */
export async function resolveRepository(
  c: Context<AppEnv>,
  owner: string,
  name: string
): Promise<ResolvedRepository> {
  const row = await c.env.DB.prepare(
    `${REPOSITORY_DETAIL_SELECT}
      WHERE (lower(COALESCE(u.username, o.slug)) = lower(?) AND lower(r.name) = lower(?))`
  )
    .bind(owner, name)
    .first<RepositoryRow>();

  if (!row) {
    throw new HttpError(404, "not_found", "This repository does not exist.");
  }

  const user = c.get("user");
  let role: RepositoryRole | null = null;

  if (user && row.owner_user_id === user.id) {
    role = "owner";
  } else if (user) {
    const member = await c.env.DB.prepare(
      "SELECT role FROM repository_members WHERE repository_id = ? AND user_id = ?"
    )
      .bind(row.id, user.id)
      .first<{ role: RepositoryRole }>();
    if (member) role = member.role;

    // Organization members inherit access to the organization's repositories.
    if (!role && row.owner_organization_id) {
      const orgMember = await c.env.DB.prepare(
        "SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?"
      )
        .bind(row.owner_organization_id, user.id)
        .first<{ role: RepositoryRole }>();
      if (orgMember) role = orgMember.role;
    }
  }

  if (!role) {
    if (row.visibility !== "public") {
      throw new HttpError(404, "not_found", "This repository does not exist.");
    }
    role = "viewer";
  }

  return {
    repository: row,
    role,
    canManage: MANAGE_ROLES.includes(role),
    canWrite: role !== "viewer",
  };
}

export function requireWritable(repo: ResolvedRepository): void {
  if (!repo.canWrite) {
    throw new HttpError(403, "forbidden", "You do not have write access to this repository.");
  }
}

/** The user who receives GitHub sync errors and owns imported tokens. */
export function syncActorId(repo: RepositoryRow): string | null {
  return repo.owner_user_id;
}

export function newCommitSha(): string {
  return randomHex(20);
}

export interface NativeFileInput {
  path: string;
  content: string;
}

/** Creates a branch row and a first commit for a repository made on DevTrack. */
export async function seedNativeRepository(
  db: D1Database,
  options: {
    repositoryId: string;
    branchName: string;
    user: SessionUserRow;
    message: string;
    files: NativeFileInput[];
  }
): Promise<string> {
  const sha = newCommitSha();
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO branches (id, repository_id, name, is_default, head_sha, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?)`
      )
      .bind(randomId("brn"), options.repositoryId, options.branchName, sha, now, now),
    db
      .prepare(
        `INSERT INTO commits (id, repository_id, sha, branch_name, message, author_name,
            author_email, author_login, author_user_id, committed_at, additions, deletions,
            files_changed, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(
        randomId("cmt"),
        options.repositoryId,
        sha,
        options.branchName,
        options.message,
        options.user.name,
        options.user.email,
        options.user.username,
        options.user.id,
        now,
        options.files.reduce((total, file) => total + countLines(file.content), 0),
        options.files.length,
        now
      ),
  ];

  for (const file of options.files) {
    const size = new TextEncoder().encode(file.content).length;
    statements.push(
      db
        .prepare(
          `INSERT INTO repository_files (repository_id, branch_name, path, content, size, sha, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          options.repositoryId,
          options.branchName,
          file.path,
          file.content,
          size,
          (await sha256Hex(file.content)).slice(0, 40),
          now
        )
    );
  }

  await db.batch(statements);
  return sha;
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split("\n").length;
}

export function initialReadme(name: string, description: string | null): string {
  return `# ${name}\n\n${description ?? "A repository on DevTrack."}\n\n## About this repository\n\nThis repository is stored in DevTrack. It starts with a README and an\ninitial commit so the code browser has real content to show.\n\nNative Git push (smart HTTP and SSH) is not available: ordinary Cloudflare\nWorkers cannot keep a Git server running. See Phase 7 in the progress notes.\n\n## Next steps\n\n- Import a repository from GitHub to browse its files and commit history.\n- Set the visibility in the repository settings.\n`;
}

/** Builds a directory listing for native repositories from their stored paths. */
export function nativeTree(
  paths: Array<{ path: string; size: number; sha: string | null }>,
  basePath: string
): Array<{ name: string; path: string; type: "file" | "dir"; size: number; sha: string | null }> {
  const prefix = basePath ? `${basePath}/` : "";
  const seen = new Map<
    string,
    { name: string; path: string; type: "file" | "dir"; size: number; sha: string | null }
  >();

  for (const entry of paths) {
    if (!entry.path.startsWith(prefix)) continue;
    const rest = entry.path.slice(prefix.length);
    if (!rest) continue;
    const slash = rest.indexOf("/");
    if (slash === -1) {
      seen.set(rest, {
        name: rest,
        path: entry.path,
        type: "file",
        size: entry.size,
        sha: entry.sha,
      });
    } else {
      const dirName = rest.slice(0, slash);
      seen.set(dirName, {
        name: dirName,
        path: `${prefix}${dirName}`,
        type: "dir",
        size: 0,
        sha: null,
      });
    }
  }

  return [...seen.values()].sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function isTextContent(text: string | null): boolean {
  if (text === null) return false;
  return !text.includes("\u0000");
}
