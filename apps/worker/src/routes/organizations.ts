import { Hono } from "hono";
import {
  addOrganizationMemberSchema,
  createOrganizationSchema,
  createTeamSchema,
  teamMemberSchema,
  updateOrganizationMemberSchema,
  updateOrganizationSchema,
  updateTeamSchema,
  type OrganizationDetail,
  type OrganizationRole,
  type OrganizationSummary,
  type RepositorySummary,
} from "@devtrack/shared";
import { HttpError, ok, parseBody } from "../lib/http";
import { requireUser } from "../lib/security";
import { logAudit } from "../lib/audit";
import { randomId } from "../lib/crypto";
import { notifyUser } from "../lib/collaboration";
import { REPOSITORY_DETAIL_SELECT, type RepositoryRow } from "../lib/repository";
import {
  countOwners,
  listMembers,
  listTeams,
  requireOrganizationManager,
  resolveOrganization,
  slugifyName,
} from "../lib/organizations";
import type { AppEnv } from "../types";

export const organizationRoutes = new Hono<AppEnv>();

function toSummary(row: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  avatar_url: string | null;
  role: OrganizationRole | null;
  member_count: number;
  repository_count: number;
}): OrganizationSummary {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    avatarUrl: row.avatar_url,
    role: row.role,
    memberCount: row.member_count,
    repositoryCount: row.repository_count,
  };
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

/* ------------------------------ list ------------------------------ */

organizationRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = await c.env.DB.prepare(
    `SELECT o.id, o.name, o.slug, o.description, o.avatar_url, m.role,
            (SELECT count(*) FROM organization_members om WHERE om.organization_id = o.id) AS member_count,
            (SELECT count(*) FROM repositories r WHERE r.owner_organization_id = o.id) AS repository_count
       FROM organizations o JOIN organization_members m ON m.organization_id = o.id
      WHERE m.user_id = ?
      ORDER BY lower(o.name) ASC`
  )
    .bind(user.id)
    .all<{
      id: string;
      name: string;
      slug: string;
      description: string | null;
      avatar_url: string | null;
      role: OrganizationRole;
      member_count: number;
      repository_count: number;
    }>();

  return ok<{ organizations: OrganizationSummary[] }>(c, {
    organizations: rows.results.map(toSummary),
  });
});

/* ----------------------------- create ----------------------------- */

organizationRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, createOrganizationSchema);
  const slug = slugifyName(input.name);

  if (!slug) {
    throw new HttpError(422, "validation_failed", "Some fields are not valid.", {
      name: "Use letters or numbers in the name.",
    });
  }

  const clash = await c.env.DB.prepare("SELECT 1 FROM organizations WHERE lower(slug) = lower(?)")
    .bind(slug)
    .first();

  if (clash) {
    throw new HttpError(409, "already_exists", "This organization name is taken.", {
      name: "This organization name is taken.",
    });
  }

  const id = randomId("org");
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO organizations (id, name, slug, description, created_by) VALUES (?, ?, ?, ?, ?)"
    ).bind(id, input.name, slug, input.description ?? null, user.id),
    c.env.DB.prepare(
      "INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'owner')"
    ).bind(id, user.id),
  ]);

  await logAudit(c, "organization.created", {
    actorUserId: user.id,
    targetType: "organization",
    targetId: id,
    metadata: { name: input.name, slug },
  });

  return ok<{ organization: OrganizationSummary }>(
    c,
    {
      organization: {
        id,
        name: input.name,
        slug,
        description: input.description ?? null,
        avatarUrl: null,
        role: "owner",
        memberCount: 1,
        repositoryCount: 0,
      },
    },
    201
  );
});

/* ----------------------------- detail ----------------------------- */

organizationRoutes.get("/:slug", async (c) => {
  requireUser(c);
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  const org = resolved.organization;
  const isMember = resolved.role !== null;

  const memberRows = await c.env.DB.prepare(
    "SELECT count(*) AS total FROM organization_members WHERE organization_id = ?"
  )
    .bind(org.id)
    .first<{ total: number }>();

  const repoRows = await c.env.DB.prepare(
    `${REPOSITORY_DETAIL_SELECT}
      WHERE r.owner_organization_id = ?
        ${isMember ? "" : "AND r.visibility = 'public'"}
      ORDER BY r.updated_at DESC`
  )
    .bind(org.id)
    .all<RepositoryRow>();

  const repositoryCount = isMember
    ? repoRows.results.length
    : await c.env.DB.prepare(
        "SELECT count(*) AS total FROM repositories WHERE owner_organization_id = ?"
      )
        .bind(org.id)
        .first<{ total: number }>()
        .then((row) => row?.total ?? 0);

  const data: OrganizationDetail = {
    id: org.id,
    name: org.name,
    slug: org.slug,
    description: org.description,
    avatarUrl: org.avatar_url,
    role: resolved.role,
    memberCount: memberRows?.total ?? 0,
    repositoryCount,
    createdAt: org.created_at,
    canManage: resolved.canManage,
    members: isMember ? await listMembers(c.env.DB, org.id) : [],
    teams: isMember ? await listTeams(c.env.DB, org.id) : [],
    repositories: repoRows.results.map(toRepositorySummary),
  };

  return ok<{ organization: OrganizationDetail }>(c, { organization: data });
});

organizationRoutes.patch("/:slug", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const input = await parseBody(c, updateOrganizationSchema);

  await c.env.DB.prepare(
    "UPDATE organizations SET name = COALESCE(?, name), description = COALESCE(?, description), updated_at = datetime('now') WHERE id = ?"
  )
    .bind(input.name ?? null, input.description === undefined ? null : input.description, resolved.organization.id)
    .run();

  await logAudit(c, "organization.updated", {
    actorUserId: user.id,
    targetType: "organization",
    targetId: resolved.organization.id,
    metadata: { fields: Object.keys(input) },
  });

  return ok(c, { success: true });
});

/* ---------------------------- members ----------------------------- */

organizationRoutes.post("/:slug/members", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const input = await parseBody(c, addOrganizationMemberSchema);

  if (input.role === "owner" && resolved.role !== "owner") {
    throw new HttpError(403, "forbidden", "Only an owner can add another owner.");
  }

  const target = await c.env.DB.prepare(
    "SELECT id, username FROM users WHERE lower(username) = lower(?)"
  )
    .bind(input.username)
    .first<{ id: string; username: string }>();

  if (!target) {
    throw new HttpError(404, "not_found", "No user has this username.", {
      username: "No user has this username.",
    });
  }

  const existing = await c.env.DB.prepare(
    "SELECT 1 FROM organization_members WHERE organization_id = ? AND user_id = ?"
  )
    .bind(resolved.organization.id, target.id)
    .first();

  if (existing) {
    throw new HttpError(409, "already_exists", "This user is already a member.");
  }

  await c.env.DB.prepare(
    "INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, ?)"
  )
    .bind(resolved.organization.id, target.id, input.role)
    .run();

  await notifyUser(c.env.DB, {
    userId: target.id,
    actorUserId: user.id,
    type: "organization.member_added",
    title: `You joined ${resolved.organization.name} as ${input.role}`,
    url: `/organizations/${resolved.organization.slug}`,
    repositoryId: null,
  });

  await logAudit(c, "organization.member_added", {
    actorUserId: user.id,
    targetType: "organization",
    targetId: resolved.organization.id,
    metadata: { userId: target.id, role: input.role },
  });

  return ok(c, { success: true }, 201);
});

organizationRoutes.patch("/:slug/members/:userId", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const input = await parseBody(c, updateOrganizationMemberSchema);
  const targetId = c.req.param("userId");

  if (input.role === "owner" && resolved.role !== "owner") {
    throw new HttpError(403, "forbidden", "Only an owner can make another owner.");
  }

  const member = await c.env.DB.prepare(
    "SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?"
  )
    .bind(resolved.organization.id, targetId)
    .first<{ role: OrganizationRole }>();

  if (!member) {
    throw new HttpError(404, "not_found", "This user is not a member.");
  }

  if (member.role === "owner" && input.role !== "owner") {
    const owners = await countOwners(c.env.DB, resolved.organization.id);
    if (owners <= 1) {
      throw new HttpError(422, "validation_failed", "An organization needs at least one owner.");
    }
    if (resolved.role !== "owner") {
      throw new HttpError(403, "forbidden", "Only an owner can change another owner.");
    }
  }

  await c.env.DB.prepare(
    "UPDATE organization_members SET role = ? WHERE organization_id = ? AND user_id = ?"
  )
    .bind(input.role, resolved.organization.id, targetId)
    .run();

  await logAudit(c, "organization.member_role_changed", {
    actorUserId: user.id,
    targetType: "organization",
    targetId: resolved.organization.id,
    metadata: { userId: targetId, role: input.role },
  });

  return ok(c, { success: true });
});

organizationRoutes.delete("/:slug/members/:userId", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const targetId = c.req.param("userId");

  const member = await c.env.DB.prepare(
    "SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?"
  )
    .bind(resolved.organization.id, targetId)
    .first<{ role: OrganizationRole }>();

  if (!member) {
    throw new HttpError(404, "not_found", "This user is not a member.");
  }
  if (member.role === "owner") {
    if (resolved.role !== "owner") {
      throw new HttpError(403, "forbidden", "Only an owner can remove an owner.");
    }
    const owners = await countOwners(c.env.DB, resolved.organization.id);
    if (owners <= 1) {
      throw new HttpError(422, "validation_failed", "An organization needs at least one owner.");
    }
  }

  await c.env.DB.prepare(
    "DELETE FROM organization_members WHERE organization_id = ? AND user_id = ?"
  )
    .bind(resolved.organization.id, targetId)
    .run();

  await logAudit(c, "organization.member_removed", {
    actorUserId: user.id,
    targetType: "organization",
    targetId: resolved.organization.id,
    metadata: { userId: targetId },
  });

  return ok(c, { success: true });
});

/* ----------------------------- teams ------------------------------ */

organizationRoutes.post("/:slug/teams", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const input = await parseBody(c, createTeamSchema);
  const slug = slugifyName(input.name);

  const clash = await c.env.DB.prepare(
    "SELECT 1 FROM teams WHERE organization_id = ? AND lower(slug) = lower(?)"
  )
    .bind(resolved.organization.id, slug)
    .first();
  if (clash) {
    throw new HttpError(409, "already_exists", "This organization already has a team with that name.");
  }

  const id = randomId("tem");
  await c.env.DB.prepare(
    "INSERT INTO teams (id, organization_id, name, slug, description, created_by) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(id, resolved.organization.id, input.name, slug, input.description ?? null, user.id)
    .run();

  await logAudit(c, "team.created", {
    actorUserId: user.id,
    targetType: "team",
    targetId: id,
    metadata: { organizationId: resolved.organization.id, name: input.name },
  });

  return ok(c, { id }, 201);
});

async function requireTeam(
  c: Parameters<typeof resolveOrganization>[0],
  organizationId: string,
  teamId: string
): Promise<{ id: string; name: string }> {
  const team = await c.env.DB.prepare(
    "SELECT id, name FROM teams WHERE id = ? AND organization_id = ?"
  )
    .bind(teamId, organizationId)
    .first<{ id: string; name: string }>();
  if (!team) {
    throw new HttpError(404, "not_found", "This team does not exist.");
  }
  return team;
}

organizationRoutes.patch("/:slug/teams/:teamId", async (c) => {
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const team = await requireTeam(c, resolved.organization.id, c.req.param("teamId"));
  const input = await parseBody(c, updateTeamSchema);

  await c.env.DB.prepare(
    "UPDATE teams SET name = COALESCE(?, name), description = ?, updated_at = datetime('now') WHERE id = ?"
  )
    .bind(input.name ?? null, input.description === undefined ? null : input.description, team.id)
    .run();

  return ok(c, { success: true });
});

organizationRoutes.delete("/:slug/teams/:teamId", async (c) => {
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const team = await requireTeam(c, resolved.organization.id, c.req.param("teamId"));

  await c.env.DB.prepare("DELETE FROM teams WHERE id = ?").bind(team.id).run();
  return ok(c, { success: true });
});

organizationRoutes.post("/:slug/teams/:teamId/members", async (c) => {
  const user = requireUser(c);
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const team = await requireTeam(c, resolved.organization.id, c.req.param("teamId"));
  const input = await parseBody(c, teamMemberSchema);

  const target = await c.env.DB.prepare(
    `SELECT u.id, u.username FROM users u
       JOIN organization_members m ON m.user_id = u.id AND m.organization_id = ?
      WHERE lower(u.username) = lower(?)`
  )
    .bind(resolved.organization.id, input.username)
    .first<{ id: string; username: string }>();

  if (!target) {
    throw new HttpError(404, "not_found", "Add this user to the organization first.", {
      username: "This user is not an organization member.",
    });
  }

  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO team_members (team_id, user_id) VALUES (?, ?)"
  )
    .bind(team.id, target.id)
    .run();

  await notifyUser(c.env.DB, {
    userId: target.id,
    actorUserId: user.id,
    type: "team.member_added",
    title: `You joined the ${team.name} team`,
    url: `/organizations/${resolved.organization.slug}`,
    repositoryId: null,
  });

  await logAudit(c, "team.member_added", {
    actorUserId: user.id,
    targetType: "team",
    targetId: team.id,
    metadata: { userId: target.id },
  });

  return ok(c, { success: true }, 201);
});

organizationRoutes.delete("/:slug/teams/:teamId/members/:userId", async (c) => {
  const resolved = await resolveOrganization(c, c.req.param("slug"));
  requireOrganizationManager(resolved);
  const team = await requireTeam(c, resolved.organization.id, c.req.param("teamId"));

  await c.env.DB.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ?")
    .bind(team.id, c.req.param("userId"))
    .run();

  return ok(c, { success: true });
});
