"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CircleCheck,
  CircleDot,
  Loader2,
  MessageSquare,
  Pencil,
  Send,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import type {
  IssueDetail,
  LabelSummary,
  MilestoneSummary,
  RepositoryDetail,
  RepositoryMember,
  UpdateIssueInput,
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
import { RepoHeader, repoBase } from "@/components/repo/repo-header";
import { LabelPill } from "@/components/repo/label-pill";
import { formatRelativeTime } from "@/lib/utils";

export default function IssueDetailPage() {
  const params = useParams<{ owner: string; name: string; number: string }>();
  const { user } = useSession();
  const owner = params.owner;
  const name = params.name;
  const number = Number(params.number);
  const base = repoBase(owner, name);
  const prefix = `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  const [detail, setDetail] = useState<RepositoryDetail | null>(null);
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [labels, setLabels] = useState<LabelSummary[]>([]);
  const [milestones, setMilestones] = useState<MilestoneSummary[]>([]);
  const [members, setMembers] = useState<RepositoryMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [posting, setPosting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [repoData, issueData] = await Promise.all([
        api.get<{ repository: RepositoryDetail }>(prefix),
        api.get<{ issue: IssueDetail }>(`${prefix}/issues/${number}`),
      ]);
      setDetail(repoData.repository);
      setIssue(issueData.issue);
      setEditTitle(issueData.issue.title);
      setEditBody(issueData.issue.body ?? "");
      const [labelData, milestoneData, memberData] = await Promise.all([
        api.get<{ labels: LabelSummary[] }>(`${prefix}/labels`).catch(() => ({ labels: [] })),
        api
          .get<{ milestones: MilestoneSummary[] }>(`${prefix}/milestones`)
          .catch(() => ({ milestones: [] })),
        api
          .get<{ members: RepositoryMember[] }>(`${prefix}/members`)
          .catch(() => ({ members: [] })),
      ]);
      setLabels(labelData.labels);
      setMilestones(milestoneData.milestones);
      setMembers(memberData.members);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load this issue.");
    } finally {
      setLoading(false);
    }
  }, [prefix, number]);

  useEffect(() => {
    void load();
  }, [load]);

  async function patch(input: UpdateIssueInput) {
    try {
      const data = await api.patch<{ issue: IssueDetail }>(`${prefix}/issues/${number}`, input);
      setIssue(data.issue);
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update the issue.");
      return false;
    }
  }

  async function submitComment(event: React.FormEvent) {
    event.preventDefault();
    if (!comment.trim()) return;
    setPosting(true);
    try {
      const data = await api.post<{ comments: IssueDetail["comments"] }>(
        `${prefix}/issues/${number}/comments`,
        { body: comment }
      );
      setIssue((current) => (current ? { ...current, comments: data.comments } : current));
      setComment("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not add the comment.");
    } finally {
      setPosting(false);
    }
  }

  async function deleteComment(id: string) {
    try {
      const data = await api.delete<{ comments: IssueDetail["comments"] }>(
        `${prefix}/issues/${number}/comments/${id}`
      );
      setIssue((current) => (current ? { ...current, comments: data.comments } : current));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not delete the comment.");
    }
  }

  if (loading && !issue) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!issue || !detail) {
    return (
      <Card>
        <CardContent className="p-6">
          <EmptyState
            icon={TriangleAlert}
            title="Issue not available"
            description={error ?? "This issue does not exist, or you do not have access."}
            action={
              <Button asChild size="sm" variant="secondary">
                <Link href={`${base}/issues`}>Back to issues</Link>
              </Button>
            }
            className="border-0"
          />
        </CardContent>
      </Card>
    );
  }

  const canEdit = detail.canWrite && (detail.canManage || issue.author?.id === user?.id);
  const closed = issue.state === "closed";

  return (
    <div className="space-y-4">
      <RepoHeader repository={detail} active="issues" />

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="ghost">
          <Link href={`${base}/issues`}>
            <ArrowLeft /> All issues
          </Link>
        </Button>
        <Badge variant={closed ? "outline" : "success"}>
          {closed ? <CircleCheck /> : <CircleDot />} {issue.state}
        </Badge>
        <span className="text-xs text-muted-foreground">
          #{issue.number} · opened {formatRelativeTime(issue.createdAt)} by{" "}
          {issue.author ? `@${issue.author.username}` : "a removed user"}
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-3 p-5">
              {editing ? (
                <form
                  className="space-y-3"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const ok = await patch({ title: editTitle, body: editBody });
                    if (ok) {
                      setEditing(false);
                      toast.success("Issue updated");
                    }
                  }}
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-title">Title</Label>
                    <Input
                      id="edit-title"
                      value={editTitle}
                      onChange={(event) => setEditTitle(event.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-body">Description</Label>
                    <Textarea
                      id="edit-body"
                      rows={8}
                      value={editBody}
                      onChange={(event) => setEditBody(event.target.value)}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                      Cancel
                    </Button>
                    <Button type="submit">Save</Button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <h1 className="text-xl font-semibold">{issue.title}</h1>
                    {canEdit ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setEditing(true)}
                      >
                        <Pencil /> Edit
                      </Button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {issue.labels.map((item) => (
                      <LabelPill key={item.id} label={item} />
                    ))}
                  </div>
                  {issue.body ? (
                    <Markdown text={issue.body} />
                  ) : (
                    <p className="text-sm text-muted-foreground">No description was given.</p>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <MessageSquare className="size-4 text-muted-foreground" />
              <CardTitle>
                {issue.comments.length} comment{issue.comments.length === 1 ? "" : "s"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {issue.comments.length === 0 ? (
                <p className="text-xs text-muted-foreground">No comments yet.</p>
              ) : (
                issue.comments.map((item) => (
                  <div key={item.id} className="rounded-md border border-border bg-surface/40 p-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        <span className="font-medium text-foreground">
                          {item.author ? `@${item.author.username}` : "Removed user"}
                        </span>{" "}
                        commented {formatRelativeTime(item.createdAt)}
                      </span>
                      {item.author?.id === user?.id || detail.canManage ? (
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => void deleteComment(item.id)}
                        >
                          Delete
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-2">
                      <Markdown text={item.body} />
                    </div>
                  </div>
                ))
              )}

              {detail.canWrite ? (
                <form onSubmit={submitComment} className="space-y-2 border-t border-border pt-3">
                  <Label htmlFor="issue-comment">Add a comment</Label>
                  <Textarea
                    id="issue-comment"
                    rows={3}
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="Write a reply. Markdown is supported."
                  />
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={posting || !comment.trim()}>
                      {posting ? <Loader2 className="animate-spin" /> : <Send />} Comment
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="border-t border-border pt-3 text-xs text-muted-foreground">
                  Only repository members can comment.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Labels</p>
                {detail.canWrite ? (
                  <div className="flex flex-wrap gap-1.5">
                    {labels.map((item) => {
                      const active = issue.labels.some((label) => label.id === item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            void patch({
                              labelIds: active
                                ? issue.labels.filter((label) => label.id !== item.id).map((l) => l.id)
                                : [...issue.labels.map((label) => label.id), item.id],
                            })
                          }
                          className={`rounded-full border px-2 py-0.5 text-[11px] ${
                            active
                              ? "border-primary/40 bg-primary/15 text-primary"
                              : "border-border text-muted-foreground hover:bg-accent"
                          }`}
                        >
                          {item.name}
                        </button>
                      );
                    })}
                    {labels.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No labels defined.</p>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {issue.labels.map((item) => (
                      <LabelPill key={item.id} label={item} />
                    ))}
                    {issue.labels.length === 0 ? (
                      <p className="text-xs text-muted-foreground">None</p>
                    ) : null}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Assignees</p>
                {detail.canWrite ? (
                  <div className="max-h-28 space-y-1 overflow-y-auto">
                    {members.map((member) => (
                      <label key={member.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={issue.assignees.some((assignee) => assignee.id === member.id)}
                          onChange={() =>
                            void patch({
                              assigneeIds: issue.assignees.some((a) => a.id === member.id)
                                ? issue.assignees.filter((a) => a.id !== member.id).map((a) => a.id)
                                : [...issue.assignees.map((a) => a.id), member.id],
                            })
                          }
                          className="size-3.5 rounded border-input accent-[hsl(var(--primary))]"
                        />
                        @{member.username}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs">
                    {issue.assignees.map((user) => `@${user.username}`).join(", ") || "Nobody"}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="detail-milestone" className="text-xs text-muted-foreground">
                  Milestone
                </Label>
                <select
                  id="detail-milestone"
                  value={issue.milestone?.id ?? ""}
                  disabled={!detail.canWrite}
                  onChange={(event) =>
                    void patch({ milestoneId: event.target.value || null })
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">No milestone</option>
                  {milestones.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </div>
            </CardContent>
          </Card>

          {canEdit ? (
            <Card>
              <CardContent className="p-4">
                <Button
                  type="button"
                  variant={closed ? "secondary" : "destructive"}
                  className="w-full"
                  onClick={() => void patch({ state: closed ? "open" : "closed" })}
                >
                  {closed ? <CircleDot /> : <CircleCheck />}
                  {closed ? "Reopen issue" : "Close issue"}
                </Button>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Repository</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <Link href={base} className="text-primary hover:underline">
                {detail.ownerUsername}/{detail.name}
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
