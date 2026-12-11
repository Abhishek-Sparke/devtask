import { Hono } from "hono";
import {
  searchQuerySchema,
  type PublicUser,
  type RepositorySummary,
  type SearchIssueHit,
  type SearchOrganizationHit,
  type SearchPullRequestHit,
  type SearchResults,
} from "@devtrack/shared";
import { ok, parseQuery } from "../lib/http";
import { enforceRateLimit, requireUser } from "../lib/security";
import { REPOSITORY_DETAIL_SELECT, type RepositoryRow } from "../lib/repository";
import type { AppEnv } from "../types";

/** One search across repositories, issues, pull requests, people and organizations. */
export const searchRoutes = new Hono<AppEnv>();

const ACCESS = `(r.owner_user_id = ? OR r.id IN (SELECT repository_id FROM repository_members WHERE user_id = ?)
  OR r.owner_organization_id IN (SELECT organization_id FROM organization_members WHERE user_id = ?))`;

const LIMIT = 10;

/** Escapes LIKE wildcards so a search for "50%" does not match everything. */
function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

function toRepositorySummary(row: RepositoryRow): RepositorySummary {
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

searchRoutes.get("/", async (c) => {
  const user = requireUser(c);
  await enforceRateLimit(c, { name: "search", limit: 120, windowSeconds: 60 });
  const query = parseQuery(c, searchQuerySchema);
  const type = query.type ?? "all";
  const pattern = likePattern(query.q.toLowerCase());
  const db = c.env.DB;
  const all = type === "all";

  const results: SearchResults = {
    query: query.q,
    type,
    repositories: [],
    issues: [],
    pullRequests: [],
    users: [],
    organizations: [],
  };

  if (all || type === "repositories") {
    const rows = await db
      .prepare(
        `${REPOSITORY_DETAIL_SELECT}
          WHERE ${ACCESS}
            AND r.is_archived = 0
            AND (lower(r.name) LIKE ? ESCAPE '\\'
              OR lower(COALESCE(r.description, '')) LIKE ? ESCAPE '\\')
          ORDER BY r.updated_at DESC LIMIT ?`
      )
      .bind(user.id, user.id, user.id, pattern, pattern, LIMIT)
      .all<RepositoryRow>();
    results.repositories = rows.results.map(toRepositorySummary);
  }

  if (all || type === "issues") {
    const rows = await db
      .prepare(
        `SELECT i.id, i.number, i.title, i.state, i.updated_at,
                r.name AS repo_name, COALESCE(ou.username, oo.slug) AS owner_username
           FROM issues i
           JOIN repositories r ON r.id = i.repository_id
           LEFT JOIN users ou ON ou.id = r.owner_user_id
           LEFT JOIN organizations oo ON oo.id = r.owner_organization_id
          WHERE ${ACCESS}
            AND (lower(i.title) LIKE ? ESCAPE '\\'
              OR lower(COALESCE(i.body, '')) LIKE ? ESCAPE '\\')
          ORDER BY i.updated_at DESC LIMIT ?`
      )
      .bind(user.id, user.id, user.id, pattern, pattern, LIMIT)
      .all<{
        id: string;
        number: number;
        title: string;
        state: "open" | "closed";
        updated_at: string;
        repo_name: string;
        owner_username: string;
      }>();

    results.issues = rows.results.map<SearchIssueHit>((row) => ({
      id: row.id,
      number: row.number,
      title: row.title,
      state: row.state,
      updatedAt: row.updated_at,
      repository: { ownerUsername: row.owner_username, name: row.repo_name },
    }));
  }

  if (all || type === "pull-requests") {
    const rows = await db
      .prepare(
        `SELECT p.id, p.number, p.title, p.state, p.updated_at,
                r.name AS repo_name, COALESCE(ou.username, oo.slug) AS owner_username
           FROM pull_requests p
           JOIN repositories r ON r.id = p.repository_id
           LEFT JOIN users ou ON ou.id = r.owner_user_id
           LEFT JOIN organizations oo ON oo.id = r.owner_organization_id
          WHERE ${ACCESS}
            AND (lower(p.title) LIKE ? ESCAPE '\\'
              OR lower(COALESCE(p.body, '')) LIKE ? ESCAPE '\\')
          ORDER BY p.updated_at DESC LIMIT ?`
      )
      .bind(user.id, user.id, user.id, pattern, pattern, LIMIT)
      .all<{
        id: string;
        number: number;
        title: string;
        state: "open" | "closed" | "merged";
        updated_at: string;
        repo_name: string;
        owner_username: string;
      }>();

    results.pullRequests = rows.results.map<SearchPullRequestHit>((row) => ({
      id: row.id,
      number: row.number,
      title: row.title,
      state: row.state,
      updatedAt: row.updated_at,
      repository: { ownerUsername: row.owner_username, name: row.repo_name },
    }));
  }

  if (all || type === "users") {
    const rows = await db
      .prepare(
        `SELECT id, username, name, bio, location, website, company, avatar_url, created_at
           FROM users
          WHERE lower(username) LIKE ? ESCAPE '\\' OR lower(name) LIKE ? ESCAPE '\\'
          ORDER BY lower(username) ASC LIMIT ?`
      )
      .bind(pattern, pattern, LIMIT)
      .all<{
        id: string;
        username: string;
        name: string;
        bio: string | null;
        location: string | null;
        website: string | null;
        company: string | null;
        avatar_url: string | null;
        created_at: string;
      }>();

    results.users = rows.results.map<PublicUser>((row) => ({
      id: row.id,
      username: row.username,
      name: row.name,
      bio: row.bio,
      location: row.location,
      website: row.website,
      company: row.company,
      avatarUrl: row.avatar_url,
      createdAt: row.created_at,
    }));
  }

  if (all || type === "organizations") {
    const rows = await db
      .prepare(
        `SELECT id, name, slug, description FROM organizations
          WHERE lower(name) LIKE ? ESCAPE '\\' OR lower(COALESCE(description, '')) LIKE ? ESCAPE '\\'
          ORDER BY lower(name) ASC LIMIT ?`
      )
      .bind(pattern, pattern, LIMIT)
      .all<{ id: string; name: string; slug: string; description: string | null }>();

    results.organizations = rows.results.map<SearchOrganizationHit>((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
    }));
  }

  return ok<SearchResults>(c, results);
});
