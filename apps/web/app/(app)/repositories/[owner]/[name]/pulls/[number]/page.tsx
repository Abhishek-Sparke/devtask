"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  CircleCheck,
  CircleDot,
  GitMerge,
  Loader2,
  MessageSquare,
  Send,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type {
  PullRequestDetail,
  RepositoryDetail,
  RepositoryMember,
} from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { Markdown } from "@/components/app/markdown";
import { DiffView } from "@/components/repo/diff-view";
import { RepoHeader, repoBase } from "@/components/repo/repo-header";
import { formatRelativeTime } from "@/lib/utils";

export default function PullRequestPage() {
  const params = useParams<{ owner: string; name: string; number: string }>();
  const { user } = useSession();
  const owner = params.owner;
  const name = params.name;
  const number = params.number;
  const base = repoBase(owner, name);
  const prefix = `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  const [detail, setDetail] = useState<RepositoryDetail | null>(null);
  const [pull, setPull] = useState<PullRequestDetail | null>(null);
  const [members, setMembers] = useState<RepositoryMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState("");
  const [commentPath, setCommentPath] = useState("");
  const [commentLine, setCommentLine] = useState("");
  const [reviewBody, setReviewBody] = useState("");
  const [reviewerId, setReviewerId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [repoData, pullData, memberData] = await Promise.all([
        api.get<{ repository: RepositoryDetail }>(prefix),
        api.get<{ pullRequest: PullRequestDetail }>(`${prefix}/pulls/${number}`),
        api
          .get<{ members: RepositoryMember[] }>(`${prefix}/members`)
          .catch(() => ({ members: [] as RepositoryMember[] })),
      ]);
      setDetail(repoData.repository);
      setPull(pullData.pullRequest);
      setMembers(memberData.members.filter((member) => member.id !== pullData.pullRequest.author?.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load this pull request.");
    } finally {
      setLoading(false);
    }
  }, [prefix, number]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<{ pullRequest: PullRequestDetail }>, success: string) {
    setBusy(true);
    try {
      const data = await action();
      setPull(data.pullRequest);
      toast.success(success);
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "The request failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (loading && !pull) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-80" />
      </div>
    );
  }

  if (!pull || !detail) {
    return (
      <Card>
        <CardContent className="p-6">
          <EmptyState
            icon={TriangleAlert}
            title="Pull request not available"
            description={error ?? "This pull request does not exist, or you do not have access."}
            action={
              <Button asChild size="sm" variant="secondary">
                <Link href={`${base}/pulls`}>Back to pull requests</Link>
              </Button>
            }
            className="border-0"
          />
        </CardContent>
      </Card>
    );
  }

  const isAuthor = pull.author?.id === user?.id;
  const canMerge = detail.canWrite && pull.state === "open";
  const fileComments = pull.comments.filter((item) => item.path);
  const generalComments = pull.comments.filter((item) => !item.path);

  return (
    <div className="space-y-4">
      <RepoHeader repository={detail} active="pulls" />

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="ghost">
          <Link href={`${base}/pulls`}>
            <ArrowLeft /> All pull requests
          </Link>
        </Button>
        <Badge
          variant={
            pull.state === "open" ? "success" : pull.state === "merged" ? "primary" : "outline"
          }
        >
          {pull.state === "merged" ? <GitMerge /> : pull.state === "open" ? <CircleDot /> : <CircleCheck />}
          {pull.state}
        </Badge>
        {pull.isDraft ? <Badge variant="outline">draft</Badge> : null}
        <span className="text-xs text-muted-foreground">
          #{pull.number} · opened {formatRelativeTime(pull.createdAt)} by{" "}
          {pull.author ? `@${pull.author.username}` : "a removed user"}
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.8fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-3 p-5">
              <h1 className="text-xl font-semibold">{pull.title}</h1>
              <p className="font-mono text-xs text-muted-foreground">
                {pull.headBranch} → {pull.baseBranch}
              </p>
              {pull.body ? (
                <Markdown text={pull.body} />
              ) : (
                <p className="text-sm text-muted-foreground">No description was given.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <ShieldCheck className="size-4 text-muted-foreground" />
              <CardTitle>Changes</CardTitle>
            </CardHeader>
            <CardContent>
              <DiffView diff={pull.diff} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <MessageSquare className="size-4 text-muted-foreground" />
              <CardTitle>Conversation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {pull.reviewers.filter((review) => review.body).length > 0 ? (
                <ul className="space-y-2">
                  {pull.reviewers
                    .filter((review) => review.body)
                    .map((review) => (
                      <li key={review.id} className="rounded-md border border-border bg-surface/40 p-3">
                        <p className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">@{review.reviewer.username}</span>{" "}
                          reviewed {formatRelativeTime(review.submittedAt ?? review.requestedAt)} ·{" "}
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
                        </p>
                        <div className="mt-2">
                          <Markdown text={review.body ?? ""} />
                        </div>
                      </li>
                    ))}
                </ul>
              ) : null}

              {fileComments.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">File threads</p>
                  {fileComments.map((item) => (
                    <div key={item.id} className="rounded-md border border-border p-3">
                      <p className="font-mono text-[11px] text-primary">
                        {item.path}
                        {item.line ? `:${item.line}` : ""}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        @{item.author?.username ?? "removed user"} · {formatRelativeTime(item.createdAt)}
                      </p>
                      <div className="mt-1">
                        <Markdown text={item.body} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {generalComments.length > 0 ? (
                <ul className="space-y-2">
                  {generalComments.map((item) => (
                    <li key={item.id} className="rounded-md border border-border p-3">
                      <p className="text-xs text-muted-foreground">
                        @{item.author?.username ?? "removed user"} ·{" "}
                        {formatRelativeTime(item.createdAt)}
                      </p>
                      <div className="mt-1">
                        <Markdown text={item.body} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              {pull.comments.length === 0 ? (
                <p className="text-xs text-muted-foreground">No comments yet.</p>
              ) : null}

              {detail.canWrite && pull.state === "open" ? (
                <form
                  className="space-y-2 border-t border-border pt-3"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (!comment.trim()) return;
                    const ok = await run(
                      () =>
                        api.post<{ pullRequest: PullRequestDetail }>(
                          `${prefix}/pulls/${number}/comments`,
                          {
                            body: comment,
                            path: commentPath || undefined,
                            line: commentPath && commentLine ? Number(commentLine) : undefined,
                          }
                        ),
                      "Comment added"
                    );
                    if (ok) {
                      setComment("");
                      setCommentLine("");
                    }
                  }}
                >
                  <Label htmlFor="pr-comment">Add a comment</Label>
                  <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
                    <select
                      value={commentPath}
                      onChange={(event) => setCommentPath(event.target.value)}
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                      aria-label="File for this comment"
                    >
                      <option value="">General comment</option>
                      {pull.diff.files.map((file) => (
                        <option key={file.path} value={file.path}>
                          {file.path}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={commentLine}
                      onChange={(event) => setCommentLine(event.target.value)}
                      placeholder="Line"
                      inputMode="numeric"
                      disabled={!commentPath}
                      className="h-8 text-xs"
                      aria-label="Line number"
                    />
                  </div>
                  <Textarea
                    id="pr-comment"
                    rows={3}
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="Write a comment for the author."
                  />
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={busy || !comment.trim()}>
                      {busy ? <Loader2 className="animate-spin" /> : <Send />} Comment
                    </Button>
                  </div>
                </form>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Merge</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {pull.state === "merged" ? (
                <div className="space-y-1 text-xs text-muted-foreground">
                  <p className="flex items-center gap-1.5 text-primary">
                    <GitMerge className="size-4" /> Merged {pull.mergedAt ? formatRelativeTime(pull.mergedAt) : ""}
                  </p>
                  {pull.mergeCommitSha ? (
                    <p className="truncate font-mono text-[11px]">{pull.mergeCommitSha}</p>
                  ) : (
                    <p>GitHub reported the branches already matched.</p>
                  )}
                </div>
              ) : pull.state === "closed" ? (
                <p className="text-xs text-muted-foreground">This pull request is closed.</p>
              ) : (
                <>
                  <p className="flex items-center gap-1.5 text-xs">
                    {pull.mergeCheck.mergeable ? (
                      <>
                        <Check className="size-4 text-success" /> Ready to merge
                      </>
                    ) : (
                      <>
                        <X className="size-4 text-destructive" /> Merge is blocked
                      </>
                    )}
                  </p>
                  {pull.mergeCheck.reasons.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                      {pull.mergeCheck.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {pull.mergeCheck.approvals} approved · {pull.mergeCheck.changesRequested} changes
                    requested · {pull.mergeCheck.pendingReviews} pending
                  </p>
                  {canMerge ? (
                    <Button
                      type="button"
                      className="w-full"
                      disabled={busy || !pull.mergeCheck.mergeable}
                      onClick={() => void run(() => api.post(`${prefix}/pulls/${number}/merge`, { method: "merge" }), "Pull request merged")}
                    >
                      {busy ? <Loader2 className="animate-spin" /> : <GitMerge />} Merge pull request
                    </Button>
                  ) : null}
                  <p className="text-[11px] text-muted-foreground">
                    {detail.source === "github"
                      ? "This merge runs on GitHub through the connected token."
                      : "This merge copies the head branch files onto the base branch and records a commit."}
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Reviewers</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {pull.reviewers.length === 0 ? (
                <p className="text-xs text-muted-foreground">No reviewers requested.</p>
              ) : (
                <ul className="space-y-1.5">
                  {pull.reviewers.map((review) => (
                    <li key={review.id} className="flex items-center justify-between gap-2 text-xs">
                      <span>@{review.reviewer.username}</span>
                      <Badge
                        variant={
                          review.state === "approved"
                            ? "success"
                            : review.state === "changes_requested"
                              ? "destructive"
                              : "outline"
                        }
                      >
                        {review.state.replace("_", " ")}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}

              {detail.canWrite && pull.state === "open" && members.length > 0 ? (
                <div className="flex gap-2 border-t border-border pt-3">
                  <select
                    value={reviewerId}
                    onChange={(event) => setReviewerId(event.target.value)}
                    className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs"
                    aria-label="Request a review from"
                  >
                    <option value="">Choose a member</option>
                    {members.map((member) => (
                      <option key={member.id} value={member.id}>
                        @{member.username}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!reviewerId || busy}
                    onClick={async () => {
                      const ok = await run(
                        () =>
                          api.post<{ pullRequest: PullRequestDetail }>(
                            `${prefix}/pulls/${number}/reviewers`,
                            { userId: reviewerId }
                          ),
                        "Review requested"
                      );
                      if (ok) setReviewerId("");
                    }}
                  >
                    Request
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {pull.state === "open" && (detail.canWrite || isAuthor) ? (
            <Card>
              <CardHeader>
                <CardTitle>Submit a review</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <Textarea
                  rows={3}
                  value={reviewBody}
                  onChange={(event) => setReviewBody(event.target.value)}
                  placeholder="Explain your review. A request for changes needs a comment."
                  aria-label="Review comment"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await run(
                        () =>
                          api.post<{ pullRequest: PullRequestDetail }>(
                            `${prefix}/pulls/${number}/reviews`,
                            { state: "approved", body: reviewBody || null }
                          ),
                        "Review submitted"
                      );
                      if (ok) setReviewBody("");
                    }}
                  >
                    <Check /> Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await run(
                        () =>
                          api.post<{ pullRequest: PullRequestDetail }>(
                            `${prefix}/pulls/${number}/reviews`,
                            { state: "changes_requested", body: reviewBody || null }
                          ),
                        "Review submitted"
                      );
                      if (ok) setReviewBody("");
                    }}
                  >
                    <X /> Request changes
                  </Button>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={busy || !reviewBody.trim()}
                  onClick={async () => {
                    const ok = await run(
                      () =>
                        api.post<{ pullRequest: PullRequestDetail }>(
                          `${prefix}/pulls/${number}/reviews`,
                          { state: "commented", body: reviewBody || null }
                        ),
                      "Comment added to the review"
                    );
                    if (ok) setReviewBody("");
                  }}
                >
                  <MessageSquare /> Comment only
                </Button>
                {isAuthor && detail.canWrite ? (
                  <p className="text-[11px] text-muted-foreground">
                    You opened this pull request, so you cannot approve it. A comment still works.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {detail.canWrite && pull.state === "open" ? (
            <Card>
              <CardContent className="p-4">
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        api.patch<{ pullRequest: PullRequestDetail }>(`${prefix}/pulls/${number}`, {
                          state: "closed",
                        }),
                      "Pull request closed"
                    )
                  }
                >
                  Close without merging
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
