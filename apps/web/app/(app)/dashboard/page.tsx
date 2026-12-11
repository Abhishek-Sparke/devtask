"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Blocks,
  Building2,
  CircleDot,
  Github,
  GitPullRequest,
  History,
  ListChecks,
  Plus,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import type { DashboardData } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/app/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelativeTime } from "@/lib/utils";

const quickActions = [
  { label: "New repository", icon: Plus, href: "/repositories#new", phase: "" },
  { label: "Import from GitHub", icon: Github, href: "/repositories#import", phase: "" },
  { label: "New project", icon: Blocks, href: null, phase: "Phase 4" },
  { label: "New organization", icon: Building2, href: null, phase: "Phase 4" },
];

export default function DashboardPage() {
  const { user } = useSession();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<DashboardData>("/api/dashboard"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = data?.stats;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Welcome back, {user?.name.split(" ")[0] ?? "developer"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            A summary of your repositories, work and account activity.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={loading ? "animate-spin" : undefined} /> Refresh
        </Button>
      </div>

      {/* Quick actions */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {quickActions.map((action) => {
          const inner = (
            <>
              <span className="flex size-8 items-center justify-center rounded-md bg-primary/12 text-primary">
                <action.icon className="size-4" />
              </span>
              <span className="flex-1">
                <span className="block font-medium">{action.label}</span>
                {action.phase ? (
                  <span className="block text-[11px] text-muted-foreground">{action.phase}</span>
                ) : null}
              </span>
              <ArrowRight className="size-3.5 text-muted-foreground" />
            </>
          );
          const className =
            "flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left text-sm transition-colors hover:border-primary/40 hover:bg-surface/60";

          return action.href ? (
            <Link key={action.label} href={action.href} className={className}>
              {inner}
            </Link>
          ) : (
            <button
              key={action.label}
              type="button"
              onClick={() =>
                toast(`${action.label} is not in this build yet.`, {
                  description: `${action.label} arrives in ${action.phase}.`,
                })
              }
              className={className}
            >
              {inner}
            </button>
          );
        })}
      </div>

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm text-destructive">{error}</p>
            <Button size="sm" variant="secondary" onClick={() => void load()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {/* Stats */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {loading && !data
          ? Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-[86px]" />)
          : [
              { label: "Repositories", value: stats?.repositoryCount ?? 0, icon: Blocks, note: null },
              {
                label: "Open issues",
                value: stats?.openIssueCount ?? 0,
                icon: CircleDot,
                note: null,
              },
              {
                label: "Open pull requests",
                value: stats?.openPullRequestCount ?? 0,
                icon: GitPullRequest,
                note: null,
              },
              { label: "Organizations", value: stats?.organizationCount ?? 0, icon: Building2, note: null },
            ].map((stat) => (
              <Card key={stat.label}>
                <CardContent className="flex items-start justify-between p-5">
                  <div>
                    <p className="text-xs text-muted-foreground">{stat.label}</p>
                    <p className="mt-2 text-2xl font-semibold tabular-nums">{stat.value}</p>
                  </div>
                  <stat.icon className="size-4 text-muted-foreground" />
                </CardContent>
              </Card>
            ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-4">
          {/* Recent repositories */}
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Recent repositories</CardTitle>
                <CardDescription>Repositories you own or joined.</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href="/repositories">View all</Link>
              </Button>
            </CardHeader>
            <CardContent>
              {loading && !data ? (
                <div className="space-y-2">
                  <Skeleton className="h-14" />
                  <Skeleton className="h-14" />
                </div>
              ) : data && data.repositories.length > 0 ? (
                <ul className="divide-y divide-border">
                  {data.repositories.map((repo) => (
                    <li key={repo.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <Link
                          href={`/repositories/${encodeURIComponent(repo.ownerUsername)}/${encodeURIComponent(repo.name)}`}
                          className="block truncate text-sm font-medium text-primary hover:underline"
                        >
                          {repo.ownerUsername}/{repo.name}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">
                          {repo.description ?? "No description"} · {repo.defaultBranch}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatRelativeTime(repo.updatedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={Blocks}
                  title="No repositories yet"
                  description="Create a repository with a README, or import one from GitHub."
                  action={
                    <Button asChild size="sm" variant="secondary">
                      <Link href="/repositories#new">
                        <Plus /> New repository
                      </Link>
                    </Button>
                  }
                />
              )}
            </CardContent>
          </Card>

          {/* Assigned issues + PRs */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Assigned issues</CardTitle>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/issues">View all</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data && data.assignedIssues.length > 0 ? (
                  <ul className="space-y-3">
                    {data.assignedIssues.map((issue) => (
                      <li key={issue.id}>
                        <Link
                          href={`/repositories/${encodeURIComponent(issue.repositoryOwner)}/${encodeURIComponent(issue.repositoryName)}/issues/${issue.number}`}
                          className="text-xs font-medium hover:text-primary hover:underline"
                        >
                          {issue.title}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">
                          {issue.repositoryOwner}/{issue.repositoryName} #{issue.number} ·{" "}
                          {formatRelativeTime(issue.updatedAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    icon={ListChecks}
                    title="No issues assigned"
                    description="Issues assigned to you appear here. Open one from a repository's Issues tab."
                    className="py-6"
                  />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Open pull requests</CardTitle>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/pull-requests">View all</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data && data.openPullRequests.length > 0 ? (
                  <ul className="space-y-3">
                    {data.openPullRequests.map((pull) => (
                      <li key={pull.id}>
                        <Link
                          href={`/repositories/${encodeURIComponent(pull.repositoryOwner)}/${encodeURIComponent(pull.repositoryName)}/pulls/${pull.number}`}
                          className="text-xs font-medium hover:text-primary hover:underline"
                        >
                          {pull.title}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">
                          {pull.repositoryOwner}/{pull.repositoryName} #{pull.number} ·{" "}
                          {formatRelativeTime(pull.updatedAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    icon={GitPullRequest}
                    title="No open pull requests"
                    description="Pull requests you opened or review appear here."
                    className="py-6"
                  />
                )}
              </CardContent>
            </Card>
          </div>

          {/* Activity */}
          <Card>
            <CardHeader>
              <CardTitle>Your recent activity</CardTitle>
              <CardDescription>Account events recorded in the audit log.</CardDescription>
            </CardHeader>
            <CardContent>
              {loading && !data ? (
                <div className="space-y-2">
                  <Skeleton className="h-10" />
                  <Skeleton className="h-10" />
                  <Skeleton className="h-10" />
                </div>
              ) : data && data.activity.length > 0 ? (
                <ul className="space-y-3">
                  {data.activity.map((item) => (
                    <li key={item.id} className="flex items-start gap-3">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">{item.message}</p>
                        <p className="text-xs text-muted-foreground">{formatRelativeTime(item.createdAt)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={History} title="No activity recorded" description="Account events appear here." />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Side column */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Getting started</CardTitle>
              <CardDescription>Your setup progress.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                { label: "Create your account", done: true },
                { label: "Add a profile bio", done: Boolean(user?.bio) },
                { label: "Connect a repository", done: (stats?.repositoryCount ?? 0) > 0, note: "" },
              ].map((step) => (
                <div key={step.label} className="flex items-center gap-2.5 text-sm">
                  <span
                    className={
                      step.done
                        ? "flex size-4 items-center justify-center rounded-full bg-success/20 text-[10px] text-success"
                        : "flex size-4 items-center justify-center rounded-full border border-border text-[10px] text-muted-foreground"
                    }
                  >
                    {step.done ? "✓" : ""}
                  </span>
                  <span className={step.done ? "text-muted-foreground line-through" : ""}>{step.label}</span>
                  {step.note ? (
                    <span className="ml-auto text-[10px] text-muted-foreground">{step.note}</span>
                  ) : null}
                </div>
              ))}
              <Button asChild variant="secondary" size="sm" className="mt-2 w-full">
                <Link href="/settings/profile">Edit profile</Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your account</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Username</p>
                <p className="font-mono text-sm">@{user?.username}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Email</p>
                <p className="truncate">{user?.email}</p>
              </div>
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">Email status</p>
                <Badge variant={user?.emailVerified ? "success" : "warning"}>
                  {user?.emailVerified ? "Verified" : "Not verified"}
                </Badge>
              </div>
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link href={`/u/${user?.username}`}>View public profile</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
