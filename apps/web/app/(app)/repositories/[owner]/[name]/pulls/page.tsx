"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  GitBranch,
  GitPullRequest,
  Loader2,
  MessageSquare,
  Plus,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import type {
  BranchSummary,
  CreatePullRequestInput,
  PullRequestDetail,
  PullRequestSummary,
  RepositoryDetail,
} from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/app/empty-state";
import { RepoHeader, repoBase } from "@/components/repo/repo-header";
import { formatRelativeTime } from "@/lib/utils";

export default function RepositoryPullsPage() {
  const params = useParams<{ owner: string; name: string }>();
  const router = useRouter();
  const { user } = useSession();
  const owner = params.owner;
  const name = params.name;
  const base = repoBase(owner, name);
  const prefix = `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  const [detail, setDetail] = useState<RepositoryDetail | null>(null);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [pulls, setPulls] = useState<PullRequestSummary[]>([]);
  const [state, setState] = useState<"open" | "closed" | "merged" | "all">("open");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [repoData, branchData] = await Promise.all([
        api.get<{ repository: RepositoryDetail }>(prefix),
        api
          .get<{ branches: BranchSummary[] }>(`${prefix}/branches`)
          .catch(() => ({ branches: [] as BranchSummary[] })),
      ]);
      setDetail(repoData.repository);
      setBranches(branchData.branches);
      const data = await api.get<{ pullRequests: PullRequestSummary[] }>(
        `${prefix}/pulls?state=${state}`
      );
      setPulls(data.pullRequests);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load pull requests.");
    } finally {
      setLoading(false);
    }
  }, [prefix, state]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !detail) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-64" />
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
              <Button asChild size="sm" variant="secondary">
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
      <RepoHeader
        repository={detail}
        active="pulls"
        actions={
          detail.canWrite ? (
            <Button type="button" size="sm" onClick={() => setNewOpen(true)}>
              <Plus /> New pull request
            </Button>
          ) : null
        }
      />

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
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
            <span className="text-xs text-muted-foreground">
              {detail.source === "github"
                ? "The diff comes from the GitHub compare API."
                : "The diff compares the stored files of both branches."}
            </span>
          </div>

          {error ? <p className="border-b border-border p-3 text-xs text-destructive">{error}</p> : null}

          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : pulls.length > 0 ? (
            <ul className="divide-y divide-border">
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
                      href={`${base}/pulls/${pull.number}`}
                      className="text-sm font-medium hover:text-primary hover:underline"
                    >
                      {pull.title}
                    </Link>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      #{pull.number} opened {formatRelativeTime(pull.createdAt)} by{" "}
                      {pull.author ? `@${pull.author.username}` : "a removed user"} ·{" "}
                      <span className="font-mono text-[10px]">
                        {pull.headBranch} → {pull.baseBranch}
                      </span>
                    </p>
                    {pull.reviewers.length > 0 ? (
                      <p className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                        {pull.reviewers.map((review) => (
                          <span key={review.id} className="text-muted-foreground">
                            @{review.reviewer.username}:{" "}
                            <span
                              className={
                                review.state === "approved"
                                  ? "text-success"
                                  : review.state === "changes_requested"
                                    ? "text-destructive"
                                    : "text-warning"
                              }
                            >
                              {review.state.replace("_", " ")}
                            </span>
                          </span>
                        ))}
                      </p>
                    ) : null}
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
            <div className="p-4">
              <EmptyState
                icon={GitPullRequest}
                title="No pull requests here"
                description="Compare two branches to open a pull request, or change the filter."
                className="border-0"
                action={
                  detail.canWrite ? (
                    <Button type="button" size="sm" variant="secondary" onClick={() => setNewOpen(true)}>
                      <Plus /> New pull request
                    </Button>
                  ) : undefined
                }
              />
            </div>
          )}
        </CardContent>
      </Card>

      <NewPullDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        prefix={prefix}
        branches={branches}
        defaultBranch={detail.defaultBranch}
        username={user?.username ?? ""}
        onCreated={(pull) => {
          setNewOpen(false);
          router.push(`${base}/pulls/${pull.number}`);
        }}
      />
    </div>
  );
}

function NewPullDialog({
  open,
  onOpenChange,
  prefix,
  branches,
  defaultBranch,
  username,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefix: string;
  branches: BranchSummary[];
  defaultBranch: string;
  username: string;
  onCreated: (pull: PullRequestDetail) => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [baseBranch, setBaseBranch] = useState(defaultBranch);
  const [headBranch, setHeadBranch] = useState("");
  const [isDraft, setIsDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setBody("");
    setBaseBranch(defaultBranch);
    setHeadBranch(branches.find((branch) => branch.name !== defaultBranch)?.name ?? "");
    setIsDraft(false);
    setError(null);
  }, [open, branches, defaultBranch]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: CreatePullRequestInput = {
        title,
        body: body.trim() ? body : null,
        baseBranch,
        headBranch,
        isDraft,
      };
      const data = await api.post<{ pullRequest: PullRequestDetail }>(`${prefix}/pulls`, payload);
      toast.success(`Pull request #${data.pullRequest.number} opened`);
      onCreated(data.pullRequest);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.fields?.headBranch ?? err.message);
        toast.error(err.message);
      } else {
        toast.error("Could not open the pull request.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-5">
        <DialogTitle>New pull request</DialogTitle>
        <DialogDescription>
          Compare a branch with its base. Both branches must be recorded for this repository.
        </DialogDescription>
        {branches.length < 2 ? (
          <p className="mt-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
            This repository records {branches.length} branch{branches.length === 1 ? "" : "es"}. A pull
            request needs two. Import or sync a repository with more branches, or use its default branch.
          </p>
        ) : null}
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pr-base">
                <GitBranch className="mr-1 inline size-3.5" /> Base
              </Label>
              <select
                id="pr-base"
                value={baseBranch}
                onChange={(event) => setBaseBranch(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                {branches.map((branch) => (
                  <option key={branch.name} value={branch.name}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-head">
                <GitBranch className="mr-1 inline size-3.5" /> Compare
              </Label>
              <select
                id="pr-head"
                value={headBranch}
                onChange={(event) => setHeadBranch(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">Choose a branch</option>
                {branches
                  .filter((branch) => branch.name !== baseBranch)
                  .map((branch) => (
                    <option key={branch.name} value={branch.name}>
                      {branch.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-title">Title</Label>
            <Input
              id="pr-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={`${username || "you"}: short summary`}
              aria-invalid={Boolean(error)}
              required
            />
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-body">Description</Label>
            <Textarea
              id="pr-body"
              rows={4}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="What changes, and why? Markdown is supported."
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isDraft}
              onChange={(event) => setIsDraft(event.target.checked)}
              className="size-4 rounded border-input accent-[hsl(var(--primary))]"
            />
            Open as a draft
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !headBranch}>
              {saving ? <Loader2 className="animate-spin" /> : <GitPullRequest />}
              Open pull request
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
