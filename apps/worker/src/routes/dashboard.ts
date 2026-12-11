import { Hono } from "hono";
import type { DashboardData, RepositorySummary } from "@devtrack/shared";
import { ok } from "../lib/http";
import { requireUser } from "../lib/security";
import type { AppEnv } from "../types";

export const dashboardRoutes = new Hono<AppEnv>();

interface RepositoryRow {
  id: string;
  name: string;
  description: string | null;
  visibility: "public" | "private";
  default_branch: string;
  updated_at: string;
  source: "native" | "github";
  owner_username: string;
}

export const REPOSITORY_SELECT = `SELECT r.id, r.name, r.description, r.visibility, r.default_branch,
       r.updated_at, r.source, COALESCE(u.username, o.slug) AS owner_username
  FROM repositories r
  LEFT JOIN users u ON u.id = r.owner_user_id
  LEFT JOIN organizations o ON o.id = r.owner_organization_id`;

export function toRepositorySummary(row: RepositoryRow): RepositorySummary {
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

dashboardRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const db = c.env.DB;

  const [repositories, counts, activity, assignedIssues, openPulls] = await Promise.all([
    db
      .prepare(
        `${REPOSITORY_SELECT}
          WHERE (r.owner_user_id = ? OR r.id IN (SELECT repository_id FROM repository_members WHERE user_id = ?)
             OR r.owner_organization_id IN (SELECT organization_id FROM organization_members WHERE user_id = ?))
            AND r.is_archived = 0
          ORDER BY r.updated_at DESC LIMIT 5`
      )
      .bind(user.id, user.id, user.id)
      .all<RepositoryRow>(),
    db
      .prepare(
        `SELECT
           (SELECT count(*) FROM repositories r
             WHERE (r.owner_user_id = ? OR r.id IN (SELECT repository_id FROM repository_members WHERE user_id = ?)
                OR r.owner_organization_id IN (SELECT organization_id FROM organization_members WHERE user_id = ?))
               AND r.is_archived = 0) AS repository_count,
           (SELECT count(*) FROM organization_members WHERE user_id = ?) AS organization_count,
           (SELECT count(*) FROM issue_assignees ia JOIN issues i ON i.id = ia.issue_id
             WHERE ia.user_id = ? AND i.state = 'open') AS open_issue_count,
           (SELECT count(*) FROM pull_requests p
             WHERE p.state = 'open' AND (
               p.author_user_id = ? OR EXISTS (
                 SELECT 1 FROM pull_request_reviews prr
                  WHERE prr.pull_request_id = p.id AND prr.reviewer_user_id = ?
               )
             )) AS open_pull_request_count,
           (SELECT count(*) FROM notifications
             WHERE user_id = ? AND read_at IS NULL) AS unread_notification_count`
      )
      .bind(user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id)
      .first<{
        repository_count: number;
        organization_count: number;
        open_issue_count: number;
        open_pull_request_count: number;
        unread_notification_count: number;
      }>(),
    db
      .prepare(
        `SELECT id, action, created_at FROM audit_logs
          WHERE actor_user_id = ? ORDER BY created_at DESC LIMIT 8`
      )
      .bind(user.id)
      .all<{ id: string; action: string; created_at: string }>(),
    db
      .prepare(
        `SELECT i.id, i.number, i.title, i.state, i.updated_at,
                r.name AS repo_name, COALESCE(ou.username, oo.slug) AS owner_username
           FROM issue_assignees ia
           JOIN issues i ON i.id = ia.issue_id
           JOIN repositories r ON r.id = i.repository_id
           LEFT JOIN users ou ON ou.id = r.owner_user_id
           LEFT JOIN organizations oo ON oo.id = r.owner_organization_id
          WHERE ia.user_id = ? AND i.state = 'open' AND r.is_archived = 0
          ORDER BY i.updated_at DESC LIMIT 5`
      )
      .bind(user.id)
      .all<{
        id: string;
        number: number;
        title: string;
        state: string;
        updated_at: string;
        repo_name: string;
        owner_username: string;
      }>(),
    db
      .prepare(
        `SELECT p.id, p.number, p.title, p.state, p.updated_at,
                r.name AS repo_name, COALESCE(ou.username, oo.slug) AS owner_username
           FROM pull_requests p
           JOIN repositories r ON r.id = p.repository_id
           LEFT JOIN users ou ON ou.id = r.owner_user_id
           LEFT JOIN organizations oo ON oo.id = r.owner_organization_id
          WHERE p.state = 'open' AND (
              p.author_user_id = ? OR EXISTS (
                SELECT 1 FROM pull_request_reviews prr
                 WHERE prr.pull_request_id = p.id AND prr.reviewer_user_id = ?
              )
            ) AND r.is_archived = 0
          ORDER BY p.updated_at DESC LIMIT 5`
      )
      .bind(user.id, user.id)
      .all<{
        id: string;
        number: number;
        title: string;
        state: string;
        updated_at: string;
        repo_name: string;
        owner_username: string;
      }>(),
  ]);

  const payload: DashboardData = {
    repositories: repositories.results.map(toRepositorySummary),
    assignedIssues: assignedIssues.results.map((row) => ({
      id: row.id,
      number: row.number,
      title: row.title,
      status: row.state,
      repositoryName: row.repo_name,
      repositoryOwner: row.owner_username,
      updatedAt: row.updated_at,
    })),
    openPullRequests: openPulls.results.map((row) => ({
      id: row.id,
      number: row.number,
      title: row.title,
      status: row.state,
      repositoryName: row.repo_name,
      repositoryOwner: row.owner_username,
      updatedAt: row.updated_at,
    })),
    pendingModules: [],
    unreadNotificationCount: counts?.unread_notification_count ?? 0,
    activity: activity.results.map((item) => ({
      id: item.id,
      type: item.action,
      message: describeAction(item.action),
      createdAt: item.created_at,
      actorUsername: user.username,
    })),
    stats: {
      repositoryCount: counts?.repository_count ?? 0,
      openIssueCount: counts?.open_issue_count ?? 0,
      openPullRequestCount: counts?.open_pull_request_count ?? 0,
      organizationCount: counts?.organization_count ?? 0,
    },
  };

  return ok<DashboardData>(c, payload);
});

function describeAction(action: string): string {
  const labels: Record<string, string> = {
    "user.registered": "Created an account",
    "user.logged_in": "Signed in",
    "user.logged_out": "Signed out",
    "user.profile_updated": "Updated profile details",
    "user.password_reset": "Changed password with a reset link",
    "user.password_reset_requested": "Requested a password reset",
    "user.email_verification_requested": "Requested email verification",
    "repository.created": "Created a repository",
    "repository.imported": "Imported a repository from GitHub",
    "repository.synced": "Synced a repository with GitHub",
    "repository.updated": "Changed repository settings",
    "repository.archived": "Archived a repository",
    "repository.deleted": "Deleted a repository",
    "github.connected": "Connected GitHub",
    "github.disconnected": "Disconnected GitHub",
    "issue.created": "Opened an issue",
    "issue.updated": "Changed an issue",
    "label.created": "Created a label",
    "label.updated": "Changed a label",
    "pull_request.created": "Opened a pull request",
    "pull_request.reviewed": "Reviewed a pull request",
    "pull_request.merged": "Merged a pull request",
  };
  return labels[action] ?? action.replace(/[._]/g, " ");
}
