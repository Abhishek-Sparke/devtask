import { Hono } from "hono";
import type { InsightContributor, InsightWeek, RepositoryInsights } from "@devtrack/shared";
import { ok } from "../lib/http";
import { resolveRepository } from "../lib/repository";
import type { AppEnv } from "../types";

/** Repository analytics computed from the rows DevTrack already stores. */
export const insightRoutes = new Hono<AppEnv>();

const WEEKS = 12;

/** Monday of the UTC week that contains this date, as YYYY-MM-DD. */
function weekStart(date: Date): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const offset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - offset);
  return day.toISOString().slice(0, 10);
}

function buildWeeks(today: Date): InsightWeek[] {
  const weeks: InsightWeek[] = [];
  for (let index = WEEKS - 1; index >= 0; index -= 1) {
    const start = new Date(today.getTime() - index * 7 * 24 * 60 * 60 * 1000);
    const key = weekStart(start);
    if (!weeks.some((week) => week.weekStart === key)) {
      weeks.push({ weekStart: key, issues: 0, pullRequests: 0, commits: 0 });
    }
  }
  return weeks;
}

function addToWeek(weeks: InsightWeek[], day: string, field: keyof Omit<InsightWeek, "weekStart">) {
  const key = weekStart(new Date(`${day}T00:00:00Z`));
  const week = weeks.find((item) => item.weekStart === key);
  if (week) week[field] += 1;
}

insightRoutes.get("/:owner/:name/insights", async (c) => {
  const resolved = await resolveRepository(c, c.req.param("owner"), c.req.param("name"));
  const repositoryId = resolved.repository.id;
  const db = c.env.DB;

  const [counts, activity, labels, commitAuthors, issueAuthors, pullAuthors] = await Promise.all([
    db
      .prepare(
        `SELECT 'issue' AS kind, state, count(*) AS total FROM issues
          WHERE repository_id = ? GROUP BY state
         UNION ALL
         SELECT 'pull', state, count(*) FROM pull_requests
          WHERE repository_id = ? GROUP BY state
         UNION ALL
         SELECT 'commit', 'all', count(*) FROM commits
          WHERE repository_id = ?`
      )
      .bind(repositoryId, repositoryId, repositoryId)
      .all<{ kind: string; state: string; total: number }>(),
    db
      .prepare(
        `SELECT 'issue' AS kind, date(created_at) AS day, count(*) AS total FROM issues
          WHERE repository_id = ? AND created_at >= date('now', '-84 days') GROUP BY day
         UNION ALL
         SELECT 'pull', date(created_at), count(*) FROM pull_requests
          WHERE repository_id = ? AND created_at >= date('now', '-84 days') GROUP BY date(created_at)
         UNION ALL
         SELECT 'commit', date(committed_at), count(*) FROM commits
          WHERE repository_id = ? AND committed_at >= date('now', '-84 days') GROUP BY date(committed_at)`
      )
      .bind(repositoryId, repositoryId, repositoryId)
      .all<{ kind: string; day: string; total: number }>(),
    db
      .prepare(
        `SELECT l.id, l.name, l.color, count(*) AS total
           FROM issue_labels il
           JOIN labels l ON l.id = il.label_id
           JOIN issues i ON i.id = il.issue_id
          WHERE i.repository_id = ?
          GROUP BY l.id ORDER BY total DESC LIMIT 8`
      )
      .bind(repositoryId)
      .all<{ id: string; name: string; color: string; total: number }>(),
    db
      .prepare(
        `SELECT u.id, u.username, u.name, u.avatar_url, count(*) AS total
           FROM commits c JOIN users u ON u.id = c.author_user_id
          WHERE c.repository_id = ? AND c.author_user_id IS NOT NULL
          GROUP BY u.id ORDER BY total DESC LIMIT 10`
      )
      .bind(repositoryId)
      .all<{ id: string; username: string; name: string; avatar_url: string | null; total: number }>(),
    db
      .prepare(
        `SELECT u.id, u.username, u.name, u.avatar_url, count(*) AS total
           FROM issues i JOIN users u ON u.id = i.author_user_id
          WHERE i.repository_id = ? GROUP BY u.id ORDER BY total DESC LIMIT 10`
      )
      .bind(repositoryId)
      .all<{ id: string; username: string; name: string; avatar_url: string | null; total: number }>(),
    db
      .prepare(
        `SELECT u.id, u.username, u.name, u.avatar_url, count(*) AS total
           FROM pull_requests p JOIN users u ON u.id = p.author_user_id
          WHERE p.repository_id = ? GROUP BY u.id ORDER BY total DESC LIMIT 10`
      )
      .bind(repositoryId)
      .all<{ id: string; username: string; name: string; avatar_url: string | null; total: number }>(),
  ]);

  const totals = {
    openIssues: 0,
    closedIssues: 0,
    openPullRequests: 0,
    mergedPullRequests: 0,
    closedPullRequests: 0,
    commits: 0,
    contributors: 0,
  };

  for (const row of counts.results) {
    if (row.kind === "issue" && row.state === "open") totals.openIssues = row.total;
    if (row.kind === "issue" && row.state === "closed") totals.closedIssues = row.total;
    if (row.kind === "pull" && row.state === "open") totals.openPullRequests = row.total;
    if (row.kind === "pull" && row.state === "merged") totals.mergedPullRequests = row.total;
    if (row.kind === "pull" && row.state === "closed") totals.closedPullRequests = row.total;
    if (row.kind === "commit") totals.commits = row.total;
  }

  const weeks = buildWeeks(new Date());
  for (const row of activity.results) {
    const field =
      row.kind === "issue" ? "issues" : row.kind === "pull" ? "pullRequests" : "commits";
    for (let index = 0; index < row.total; index += 1) {
      addToWeek(weeks, row.day, field);
    }
  }

  const contributors = new Map<string, InsightContributor>();
  function merge(
    rows: typeof commitAuthors.results,
    field: "commits" | "issues" | "pullRequests"
  ) {
    for (const row of rows) {
      const entry = contributors.get(row.id) ?? {
        user: {
          id: row.id,
          username: row.username,
          name: row.name,
          avatarUrl: row.avatar_url,
        },
        commits: 0,
        issues: 0,
        pullRequests: 0,
      };
      entry[field] = row.total;
      contributors.set(row.id, entry);
    }
  }
  merge(commitAuthors.results, "commits");
  merge(issueAuthors.results, "issues");
  merge(pullAuthors.results, "pullRequests");

  const contributorList = [...contributors.values()].sort(
    (a, b) =>
      b.commits + b.issues + b.pullRequests - (a.commits + a.issues + a.pullRequests)
  );
  totals.contributors = contributorList.length;

  const data: RepositoryInsights = {
    totals,
    weeks,
    labels: labels.results.map((row) => ({
      id: row.id,
      name: row.name,
      color: row.color,
      count: row.total,
    })),
    contributors: contributorList,
  };

  return ok<{ insights: RepositoryInsights }>(c, { insights: data });
});
