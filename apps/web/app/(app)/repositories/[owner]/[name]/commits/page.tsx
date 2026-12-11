"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { GitBranch, GitCommitHorizontal, Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import type { BranchSummary, CommitSummary, RepositoryDetail } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { RepoHeader, repoBase } from "@/components/repo/repo-header";
import { formatRelativeTime } from "@/lib/utils";

export default function CommitsPage() {
  const params = useParams<{ owner: string; name: string }>();
  const owner = params.owner;
  const name = params.name;
  const base = repoBase(owner, name);

  const [detail, setDetail] = useState<RepositoryDetail | null>(null);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [commits, setCommits] = useState<CommitSummary[]>([]);
  const [branch, setBranch] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prefix = `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ repository: RepositoryDetail }>(prefix);
      setDetail(data.repository);
      const branchData = await api
        .get<{ branches: BranchSummary[] }>(`${prefix}/branches`)
        .catch(() => ({ branches: [] as BranchSummary[] }));
      setBranches(branchData.branches);
      const selected = branch || data.repository.defaultBranch;
      setBranch(selected);
      const commitData = await api.get<{ commits: CommitSummary[]; nextCursor: string | null }>(
        `${prefix}/commits?branch=${encodeURIComponent(selected)}`
      );
      setCommits(commitData.commits);
      setCursor(commitData.nextCursor);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the commit history.");
    } finally {
      setLoading(false);
    }
  }, [prefix, branch]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, name]);

  async function changeBranch(next: string) {
    setBranch(next);
    setLoading(true);
    try {
      const data = await api.get<{ commits: CommitSummary[]; nextCursor: string | null }>(
        `${prefix}/commits?branch=${encodeURIComponent(next)}`
      );
      setCommits(data.commits);
      setCursor(data.nextCursor);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not load this branch.");
    } finally {
      setLoading(false);
    }
  }

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const data = await api.get<{ commits: CommitSummary[]; nextCursor: string | null }>(
        `${prefix}/commits?branch=${encodeURIComponent(branch)}&cursor=${encodeURIComponent(cursor)}`
      );
      setCommits((current) => [...current, ...data.commits]);
      setCursor(data.nextCursor);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not load more commits.");
    } finally {
      setLoadingMore(false);
    }
  }

  if (loading && !detail) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-80" />
      </div>
    );
  }

  if (!detail) {
    return (
      <Card>
        <CardContent className="p-6">
          <EmptyState
            icon={TriangleAlert}
            title="Repository not available"
            description={error ?? "This repository does not exist, or you do not have access."}
            action={
              <Button asChild variant="secondary" size="sm">
                <Link href="/repositories">Back to repositories</Link>
              </Button>
            }
            className="border-0"
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <RepoHeader repository={detail} active="commits" />

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
            <div className="flex items-center gap-1.5 text-sm">
              <GitBranch className="size-4 text-muted-foreground" />
              <select
                value={branch}
                onChange={(event) => void changeBranch(event.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                aria-label="Branch"
              >
                {branches.length === 0 ? (
                  <option value={detail.defaultBranch}>{detail.defaultBranch}</option>
                ) : (
                  branches.map((item) => (
                    <option key={item.name} value={item.name}>
                      {item.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <span className="text-xs text-muted-foreground">
              History copied from {detail.source === "github" ? "GitHub" : "DevTrack"}
            </span>
          </div>

          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : commits.length > 0 ? (
            <ul className="divide-y divide-border">
              {commits.map((commit) => (
                <li key={commit.sha} className="flex flex-wrap items-start gap-3 p-4">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <GitCommitHorizontal className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {commit.htmlUrl ? (
                        <a
                          href={commit.htmlUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="hover:underline"
                        >
                          {commit.message.split("\n")[0]}
                        </a>
                      ) : (
                        commit.message.split("\n")[0]
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {commit.authorLogin ? `@${commit.authorLogin}` : commit.authorName} ·{" "}
                      {formatRelativeTime(commit.committedAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs">
                    {commit.filesChanged > 0 ? (
                      <span className="text-muted-foreground">
                        {commit.filesChanged} file{commit.filesChanged === 1 ? "" : "s"}
                      </span>
                    ) : null}
                    <span className="text-success">+{commit.additions}</span>
                    <span className="text-destructive">−{commit.deletions}</span>
                    <Badge variant="outline" className="font-mono">
                      {commit.shortSha}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="p-4">
              <EmptyState
                icon={GitCommitHorizontal}
                title="No commits on this branch"
                description={
                  detail.source === "github"
                    ? "Run Sync on the repository page to copy the latest history from GitHub."
                    : "This repository has no commits yet."
                }
                className="border-0"
              />
            </div>
          )}

          {cursor ? (
            <div className="border-t border-border p-3 text-center">
              <Button type="button" variant="secondary" size="sm" onClick={() => void loadMore()} disabled={loadingMore}>
                {loadingMore ? <Loader2 className="animate-spin" /> : null} Load more commits
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
