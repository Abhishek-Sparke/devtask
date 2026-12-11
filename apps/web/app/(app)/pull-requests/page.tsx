"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { GitPullRequest, MessageSquare } from "lucide-react";
import type { PullRequestSummary } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { formatRelativeTime } from "@/lib/utils";

export default function PullRequestsPage() {
  const [pulls, setPulls] = useState<PullRequestSummary[]>([]);
  const [scope, setScope] = useState<"all" | "created" | "review">("all");
  const [state, setState] = useState<"open" | "closed" | "merged" | "all">("open");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ pullRequests: PullRequestSummary[] }>(
        `/api/pull-requests?scope=${scope}&state=${state}`
      );
      setPulls(data.pullRequests);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load pull requests.");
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
        <h1 className="text-2xl font-semibold tracking-tight">Pull requests</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every comparison you can see, with its real branch diff and review state.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-border p-0.5">
          {(["all", "created", "review"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setScope(value)}
              className={`rounded px-2.5 py-1 text-xs capitalize ${
                scope === value ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent"
              }`}
            >
              {value === "review" ? "Reviewing" : value}
            </button>
          ))}
        </div>
        <div className="flex rounded-md border border-border p-0.5">
          {(["open", "closed", "merged", "all"] as const).map((value) => (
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
        </div>
      ) : pulls.length > 0 ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {pulls.map((pull) => (
            <li key={pull.id} className="flex items-start gap-3 p-4">
              <GitPullRequest
                className={`mt-0.5 size-4 shrink-0 ${
                  pull.state === "open"
                    ? "text-success"
                    : pull.state === "merged"
                      ? "text-primary"
                      : "text-muted-foreground"
                }`}
              />
              <div className="min-w-0 flex-1">
                <Link
                  href={`/repositories/${encodeURIComponent(pull.repository.ownerUsername)}/${encodeURIComponent(pull.repository.name)}/pulls/${pull.number}`}
                  className="text-sm font-medium hover:text-primary hover:underline"
                >
                  {pull.title}
                </Link>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {pull.repository.ownerUsername}/{pull.repository.name} #{pull.number} ·{" "}
                  <span className="font-mono text-[10px]">
                    {pull.headBranch} → {pull.baseBranch}
                  </span>{" "}
                  · {pull.author ? `@${pull.author.username}` : "a removed user"} ·{" "}
                  {formatRelativeTime(pull.createdAt)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {pull.isDraft ? <Badge variant="outline">draft</Badge> : null}
                <Badge
                  variant={
                    pull.state === "open" ? "success" : pull.state === "merged" ? "primary" : "outline"
                  }
                >
                  {pull.state}
                </Badge>
                {pull.commentCount > 0 ? (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <MessageSquare className="size-3.5" /> {pull.commentCount}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={GitPullRequest}
              title="No pull requests here"
              description="Open one from a repository to compare two of its branches."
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
