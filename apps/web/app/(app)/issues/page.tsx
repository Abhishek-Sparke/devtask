"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CircleCheck, CircleDot, MessageSquare, TriangleAlert } from "lucide-react";
import type { IssueSummary } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { LabelPill } from "@/components/repo/label-pill";
import { formatRelativeTime } from "@/lib/utils";

export default function IssuesPage() {
  const [issues, setIssues] = useState<IssueSummary[]>([]);
  const [scope, setScope] = useState<"assigned" | "created" | "all">("assigned");
  const [state, setState] = useState<"open" | "closed">("open");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ issues: IssueSummary[] }>(
        `/api/issues?scope=${scope}&state=${state}`
      );
      setIssues(data.issues);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load issues.");
    } finally {
      setLoading(false);
    }
  }, [scope, state]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Issues</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Issues from the repositories you can access. Open them on a repository to comment.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-border p-0.5">
          {(["assigned", "created", "all"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setScope(value)}
              className={`rounded px-2.5 py-1 text-xs capitalize ${
                scope === value ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent"
              }`}
            >
              {value}
            </button>
          ))}
        </div>
        <div className="flex rounded-md border border-border p-0.5">
          {(["open", "closed"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setState(value)}
              className={`rounded px-2.5 py-1 text-xs capitalize ${
                state === value ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent"
              }`}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center gap-3 p-4">
            <p className="flex-1 text-sm text-destructive">{error}</p>
            <Button size="sm" variant="secondary" onClick={() => void load()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : issues.length > 0 ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {issues.map((issue) => (
            <li key={issue.id} className="flex items-start gap-3 p-4">
              <CircleDot
                className={`mt-0.5 size-4 shrink-0 ${
                  issue.state === "open" ? "text-success" : "text-muted-foreground"
                }`}
              />
              <div className="min-w-0 flex-1">
                <Link
                  href={`/repositories/${encodeURIComponent(issue.repository.ownerUsername)}/${encodeURIComponent(issue.repository.name)}/issues/${issue.number}`}
                  className="text-sm font-medium hover:text-primary hover:underline"
                >
                  {issue.title}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">
                    {issue.repository.ownerUsername}/{issue.repository.name} #{issue.number}
                  </span>
                  {issue.labels.map((label) => (
                    <LabelPill key={label.id} label={label} />
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {issue.author ? `@${issue.author.username}` : "A removed user"} · opened{" "}
                  {formatRelativeTime(issue.createdAt)}
                  {issue.assignees.length > 0
                    ? ` · assigned to ${issue.assignees.map((a) => `@${a.username}`).join(", ")}`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {issue.commentCount > 0 ? (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <MessageSquare className="size-3.5" /> {issue.commentCount}
                  </span>
                ) : null}
                <Badge variant={issue.state === "open" ? "success" : "outline"}>
                  {issue.state === "open" ? <CircleDot /> : <CircleCheck />}
                  {issue.state}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={CircleDot}
              title={scope === "assigned" ? "No issues are assigned to you" : "No issues here"}
              description="Open an issue from a repository to see it in this list."
              action={
                <Button asChild size="sm" variant="secondary">
                  <Link href="/repositories">Go to repositories</Link>
                </Button>
              }
              className="border-0"
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
