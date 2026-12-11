import type { Context } from "hono";
import type {
  OrganizationMember,
  OrganizationRole,
  TeamMember,
  TeamSummary,
} from "@devtrack/shared";
import { HttpError } from "./http";
import type { AppEnv } from "../types";

export interface OrganizationRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  avatar_url: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ResolvedOrganization {
  organization: OrganizationRow;
  role: OrganizationRole | null;
  canManage: boolean;
  canWrite: boolean;
}

const MANAGE_ROLES: OrganizationRole[] = ["owner", "administrator"];

export function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Organizations are readable by any signed-in user; management needs a role. */
export async function resolveOrganization(
  c: Context<AppEnv>,
  slug: string
): Promise<ResolvedOrganization> {
  const row = await c.env.DB.prepare(
    `SELECT id, name, slug, description, avatar_url, created_by, created_at, updated_at
       FROM organizations WHERE lower(slug) = lower(?)`
  )
    .bind(slug)
    .first<OrganizationRow>();

  if (!row) {
    throw new HttpError(404, "not_found", "This organization does not exist.");
  }

  const user = c.get("user");
  let role: OrganizationRole | null = null;
  if (user) {
    const member = await c.env.DB.prepare(
      "SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?"
    )
      .bind(row.id, user.id)
      .first<{ role: OrganizationRole }>();
    if (member) role = member.role;
  }

  return {
    organization: row,
    role,
    canManage: role !== null && MANAGE_ROLES.includes(role),
    canWrite: role !== null && role !== "viewer",
  };
}

export function requireOrganizationManager(resolved: ResolvedOrganization): void {
  if (!resolved.canManage) {
    throw new HttpError(403, "forbidden", "Only an organization owner or administrator can do this.");
  }
}

export async function listMembers(
  db: D1Database,
  organizationId: string
): Promise<OrganizationMember[]> {
  const rows = await db
    .prepare(
      `SELECT u.id, u.username, u.name, u.avatar_url, m.role, m.created_at
         FROM organization_members m JOIN users u ON u.id = m.user_id
        WHERE m.organization_id = ?
        ORDER BY CASE m.role
                   WHEN 'owner' THEN 0 WHEN 'administrator' THEN 1
                   WHEN 'maintainer' THEN 2 WHEN 'developer' THEN 3 ELSE 4 END,
                 lower(u.username) ASC`
    )
    .bind(organizationId)
    .all<{
      id: string;
      username: string;
      name: string;
      avatar_url: string | null;
      role: OrganizationRole;
      created_at: string;
    }>();

  return rows.results.map((row) => ({
    id: row.id,
    username: row.username,
    name: row.name,
    avatarUrl: row.avatar_url,
    role: row.role,
    joinedAt: row.created_at,
  }));
}

export async function listTeams(db: D1Database, organizationId: string): Promise<TeamSummary[]> {
  const teams = await db
    .prepare(
      `SELECT t.id, t.name, t.slug, t.description,
              (SELECT count(*) FROM team_members tm WHERE tm.team_id = t.id) AS member_count
         FROM teams t WHERE t.organization_id = ? ORDER BY lower(t.name) ASC`
    )
    .bind(organizationId)
    .all<{
      id: string;
      name: string;
      slug: string;
      description: string | null;
      member_count: number;
    }>();

  if (teams.results.length === 0) return [];

  const ids = teams.results.map((team) => team.id);
  const placeholders = ids.map(() => "?").join(", ");
  const members = await db
    .prepare(
      `SELECT tm.team_id, tm.role, u.id, u.username, u.name, u.avatar_url
         FROM team_members tm JOIN users u ON u.id = tm.user_id
        WHERE tm.team_id IN (${placeholders})
        ORDER BY lower(u.username) ASC`
    )
    .bind(...ids)
    .all<{
      team_id: string;
      role: "maintainer" | "member";
      id: string;
      username: string;
      name: string;
      avatar_url: string | null;
    }>();

  const byTeam = new Map<string, TeamMember[]>();
  for (const row of members.results) {
    const list = byTeam.get(row.team_id) ?? [];
    list.push({
      id: row.id,
      username: row.username,
      name: row.name,
      avatarUrl: row.avatar_url,
      role: row.role,
    });
    byTeam.set(row.team_id, list);
  }

  return teams.results.map((team) => ({
    id: team.id,
    name: team.name,
    slug: team.slug,
    description: team.description,
    memberCount: team.member_count,
    members: byTeam.get(team.id) ?? [],
  }));
}

export async function countOwners(db: D1Database, organizationId: string): Promise<number> {
  const row = await db
    .prepare(
      "SELECT count(*) AS total FROM organization_members WHERE organization_id = ? AND role = 'owner'"
    )
    .bind(organizationId)
    .first<{ total: number }>();
  return row?.total ?? 0;
}
