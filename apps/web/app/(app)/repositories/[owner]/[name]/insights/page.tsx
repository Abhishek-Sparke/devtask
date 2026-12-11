"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  CircleDot,
  GitCommitHorizontal,
  GitPullRequest,
  Tag,
  Users,
} from "lucide-react";
import type { RepositoryDetail, RepositoryInsights } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/app/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { RepoHeader } from "@/components/repo/repo-header";

const WEEKS_LABEL = 12;

export default function InsightsPage() {
  const params = useParams<{ owner: string; name: string }>();
  const owner = params.owner;
  const name = params.name;
  const base = `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  const [repository, setRepository] = useState<RepositoryDetail | null>(null);
  const [insights, setInsights] = useState<RepositoryInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [repoData, insightData] = await Promise.all([
        api.get<{ repository: RepositoryDetail }>(base),
        api.get<{ insights: RepositoryInsights }>(`${base}/insights`),
      ]);
      setRepository(repoData.repository);
      setInsights(insightData.insights);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the insights.");
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxWeek = insights
    ? Math.max(1, ...insights.weeks.map((week) => Math.max(week.issues, week.pullRequests, week.commits)))
    : 1;

  return (
    <div className="space-y-5">
      {repository ? <RepoHeader repository={repository} active="insights" /> : null}

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="p-5 text-sm text-destructive">{error}</CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24" />
          ))}
        </div>
      ) : insights ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={CircleDot}
              label="Open issues"
              value={insights.totals.openIssues}
              hint={`${insights.totals.closedIssues} closed`}
            />
            <StatCard
              icon={GitPullRequest}
              label="Open pull requests"
              value={insights.totals.openPullRequests}
              hint={`${insights.totals.mergedPullRequests} merged · ${insights.totals.closedPullRequests} closed`}
            />
            <StatCard
              icon={GitCommitHorizontal}
              label="Commits"
              value={insights.totals.commits}
              hint="recorded on DevTrack"
            />
            <StatCard
              icon={Users}
              label="Contributors"
              value={insights.totals.contributors}
              hint="people with commits, issues or pull requests"
            />
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <BarChart3 className="size-4" /> Last {WEEKS_LABEL} weeks
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-end gap-1 overflow-x-auto">
                {insights.weeks.map((week, index) => (
                  <div key={week.weekStart} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                    <div className="flex h-28 w-full items-end justify-center gap-0.5">
                      <Bar value={week.issues} max={maxWeek} className="bg-primary" title={`${week.issues} issues`} />
                      <Bar
                        value={week.pullRequests}
                        max={maxWeek}
                        className="bg-sky-400"
                        title={`${week.pullRequests} pull requests`}
                      />
                      <Bar
                        value={week.commits}
                        max={maxWeek}
                        className="bg-muted-foreground/50"
                        title={`${week.commits} commits`}
                      />
                    </div>
                    <span className="whitespace-nowrap text-[8px] text-muted-foreground sm:text-[10px]">
                      {week.weekStart.slice(5)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span className="size-2 rounded-sm bg-primary" /> Issues
                </span>
                <span className="flex items-center gap-1">
                  <span className="size-2 rounded-sm bg-sky-400" /> Pull requests
                </span>
                <span className="flex items-center gap-1">
                  <span className="size-2 rounded-sm bg-muted-foreground/50" /> Commits
                </span>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Tag className="size-4" /> Labels in use
                </CardTitle>
              </CardHeader>
              <CardContent>
                {insights.labels.length === 0 ? (
                  <EmptyState
                    icon={Tag}
                    title="No labels yet"
                    description="Add labels to issues to see them here."
                    className="border-0"
                  />
                ) : (
                  <ul className="space-y-2">
                    {insights.labels.map((label) => {
                      const top = Math.max(...insights.labels.map((item) => item.count), 1);
                      return (
                        <li key={label.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-1.5">
                              <span
                                className="size-2 rounded-full"
                                style={{ backgroundColor: `#${label.color}` }}
                              />
                              {label.name}
                            </span>
                            <span className="text-muted-foreground">{label.count}</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.round((label.count / top) * 100)}%`,
                                backgroundColor: `#${label.color}`,
                              }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Users className="size-4" /> Contributors
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {insights.contributors.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title="No contributors yet"
                    description="Commits, issues and pull requests by real accounts appear here."
                    className="border-0"
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {insights.contributors.map((contributor) => (
                      <li key={contributor.user.id} className="flex items-center gap-2 p-3">
                        <Link
                          href={`/u/${encodeURIComponent(contributor.user.username)}`}
                          className="min-w-0 flex-1 truncate text-sm hover:underline"
                        >
                          {contributor.user.name}{" "}
                          <span className="text-muted-foreground">@{contributor.user.username}</span>
                        </Link>
                        <Badge variant="outline">{contributor.commits} commits</Badge>
                        <Badge variant="outline">{contributor.issues} issues</Badge>
                        <Badge variant="outline">{contributor.pullRequests} PRs</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ElementType;
  label: string;
  value: number;
  hint: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="size-3.5" /> {label}
        </p>
        <p className="mt-1 text-2xl font-semibold">{value}</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

function Bar({
  value,
  max,
  className,
  title,
}: {
  value: number;
  max: number;
  className: string;
  title: string;
}) {
  const height = value === 0 ? 2 : Math.max(4, Math.round((value / max) * 100));
  return (
    <div
      title={title}
      className={`w-1.5 rounded-sm ${className}`}
      style={{ height: `${height}%`, minHeight: value === 0 ? 2 : 4 }}
    />
  );
}
