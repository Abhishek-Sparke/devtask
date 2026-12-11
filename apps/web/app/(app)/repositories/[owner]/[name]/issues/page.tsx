"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  CircleDot,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Settings2,
  Tag,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CreateIssueInput,
  IssueSummary,
  LabelSummary,
  MilestoneSummary,
  RepositoryDetail,
  RepositoryMember,
} from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/app/empty-state";
import { RepoHeader, repoBase } from "@/components/repo/repo-header";
import { LabelPill } from "@/components/repo/label-pill";
import { formatRelativeTime } from "@/lib/utils";

export default function RepositoryIssuesPage() {
  const params = useParams<{ owner: string; name: string }>();
  const owner = params.owner;
  const name = params.name;
  const base = repoBase(owner, name);
  const prefix = `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  const [detail, setDetail] = useState<RepositoryDetail | null>(null);
  const [labels, setLabels] = useState<LabelSummary[]>([]);
  const [milestones, setMilestones] = useState<MilestoneSummary[]>([]);
  const [members, setMembers] = useState<RepositoryMember[]>([]);
  const [issues, setIssues] = useState<IssueSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"open" | "closed" | "all">("open");
  const [label, setLabel] = useState("");
  const [milestone, setMilestone] = useState("");
  const [assignee, setAssignee] = useState("");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);

  const loadMeta = useCallback(async () => {
    try {
      const data = await api.get<{ repository: RepositoryDetail }>(prefix);
      setDetail(data.repository);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load this repository.");
      return;
    }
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
  }, [prefix]);

  const loadIssues = useCallback(async () => {
    setLoading(true);
    setError(null);
    const query = new URLSearchParams({ state });
    if (label) query.set("label", label);
    if (milestone) query.set("milestone", milestone);
    if (assignee) query.set("assignee", assignee);
    if (appliedSearch.trim()) query.set("q", appliedSearch.trim());
    try {
      const data = await api.get<{ issues: IssueSummary[] }>(`${prefix}/issues?${query.toString()}`);
      setIssues(data.issues);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load issues.");
    } finally {
      setLoading(false);
    }
  }, [prefix, state, label, milestone, assignee, appliedSearch]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadIssues();
  }, [loadIssues]);

  if (!detail && error) {
    return (
      <Card>
        <CardContent className="p-6">
          <EmptyState
            icon={TriangleAlert}
            title="Repository not available"
            description={error}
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

  if (!detail) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-72" />
      </div>
    );
  }

  const openCount = issues.filter((issue) => issue.state === "open").length;

  return (
    <div className="space-y-4">
      <RepoHeader
        repository={detail}
        active="issues"
        actions={
          <>
            {detail.canManage ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => setManageOpen(true)}>
                <Settings2 /> Labels and milestones
              </Button>
            ) : null}
            {detail.canWrite ? (
              <Button type="button" size="sm" onClick={() => setNewOpen(true)}>
                <Plus /> New issue
              </Button>
            ) : null}
          </>
        }
      />

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <div className="flex rounded-md border border-border p-0.5">
              {(["open", "closed", "all"] as const).map((value) => (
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

            <select
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              aria-label="Filter by label"
            >
              <option value="">All labels</option>
              {labels.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>

            <select
              value={milestone}
              onChange={(event) => setMilestone(event.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              aria-label="Filter by milestone"
            >
              <option value="">All milestones</option>
              <option value="none">No milestone</option>
              {milestones.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>

            <select
              value={assignee}
              onChange={(event) => setAssignee(event.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              aria-label="Filter by assignee"
            >
              <option value="">Anyone</option>
              <option value="me">Assigned to me</option>
              <option value="none">Unassigned</option>
              {members.map((member) => (
                <option key={member.id} value={member.username}>
                  {member.username}
                </option>
              ))}
            </select>

            <form
              className="relative min-w-44 flex-1"
              onSubmit={(event) => {
                event.preventDefault();
                setAppliedSearch(search);
              }}
            >
              <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search issues"
                className="h-8 pl-8 text-xs"
                aria-label="Search issues"
              />
            </form>
          </div>

          {error ? (
            <p className="border-b border-border p-3 text-xs text-destructive">{error}</p>
          ) : null}

          {loading && issues.length === 0 ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : issues.length > 0 ? (
            <ul className="divide-y divide-border">
              {issues.map((issue) => (
                <li key={issue.id} className="flex items-start gap-3 p-4">
                  <CircleDot
                    className={`mt-0.5 size-4 shrink-0 ${
                      issue.state === "open" ? "text-success" : "text-muted-foreground"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`${base}/issues/${issue.number}`}
                      className="text-sm font-medium hover:text-primary hover:underline"
                    >
                      {issue.title}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {issue.labels.map((item) => (
                        <LabelPill key={item.id} label={item} />
                      ))}
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      #{issue.number} opened {formatRelativeTime(issue.createdAt)} by{" "}
                      {issue.author ? `@${issue.author.username}` : "a removed user"}
                      {issue.milestone ? ` · ${issue.milestone.title}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                    {issue.assignees.length > 0 ? (
                      <span>{issue.assignees.map((user) => `@${user.username}`).join(", ")}</span>
                    ) : null}
                    {issue.commentCount > 0 ? (
                      <span className="flex items-center gap-1">
                        <MessageSquare className="size-3.5" /> {issue.commentCount}
                      </span>
                    ) : null}
                    <Badge variant={issue.state === "open" ? "success" : "outline"}>
                      {issue.state}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="p-4">
              <EmptyState
                icon={CircleDot}
                title="No issues match"
                description={`There are ${openCount} open issues in this view. Change the filters, or open a new issue.`}
                className="border-0"
              />
            </div>
          )}
        </CardContent>
      </Card>

      <NewIssueDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        prefix={prefix}
        labels={labels}
        milestones={milestones}
        members={members}
        onCreated={(issue) => {
          setNewOpen(false);
          setState("open");
          setIssues((current) => [issue, ...current]);
        }}
      />

      <ManageDialog
        open={manageOpen}
        onOpenChange={setManageOpen}
        prefix={prefix}
        canManage={detail.canManage}
        labels={labels}
        milestones={milestones}
        onLabels={setLabels}
        onMilestones={setMilestones}
      />
    </div>
  );
}

function NewIssueDialog({
  open,
  onOpenChange,
  prefix,
  labels,
  milestones,
  members,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefix: string;
  labels: LabelSummary[];
  milestones: MilestoneSummary[];
  members: RepositoryMember[];
  onCreated: (issue: IssueSummary) => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [milestoneId, setMilestoneId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setBody("");
    setLabelIds([]);
    setAssigneeIds([]);
    setMilestoneId("");
    setError(null);
  }, [open]);

  function toggle(list: string[], value: string): string[] {
    return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: CreateIssueInput = {
        title,
        body: body.trim() ? body : null,
        labelIds,
        assigneeIds,
        milestoneId: milestoneId || null,
      };
      const data = await api.post<{ issue: IssueSummary }>(`${prefix}/issues`, payload);
      toast.success(`Issue #${data.issue.number} opened`);
      onCreated(data.issue);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.fields?.title ?? err.message);
        toast.error(err.message);
      } else {
        toast.error("Could not open the issue.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-5">
        <DialogTitle>New issue</DialogTitle>
        <DialogDescription>Describe the problem or the work. It is stored in this repository.</DialogDescription>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="issue-title">Title</Label>
            <Input
              id="issue-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Short summary"
              aria-invalid={Boolean(error)}
              required
            />
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="issue-body">Description</Label>
            <Textarea
              id="issue-body"
              rows={5}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Use Markdown for details. It renders as formatted text."
            />
          </div>

          {labels.length > 0 ? (
            <fieldset className="space-y-1.5">
              <legend className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Tag className="size-3.5" /> Labels
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {labels.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLabelIds((current) => toggle(current, item.id))}
                    className={`rounded-full border px-2 py-0.5 text-[11px] ${
                      labelIds.includes(item.id)
                        ? "border-primary/40 bg-primary/15 text-primary"
                        : "border-border text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="issue-milestone">Milestone</Label>
              <select
                id="issue-milestone"
                value={milestoneId}
                onChange={(event) => setMilestoneId(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">No milestone</option>
                {milestones
                  .filter((item) => item.state === "open")
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="issue-assignee">Assignees</Label>
              <div className="max-h-24 space-y-1 overflow-y-auto rounded-md border border-input p-1.5">
                {members.length > 0 ? (
                  members.map((member) => (
                    <label key={member.id} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={assigneeIds.includes(member.id)}
                        onChange={() =>
                          setAssigneeIds((current) => toggle(current, member.id))
                        }
                        className="size-3.5 rounded border-input accent-[hsl(var(--primary))]"
                      />
                      @{member.username}
                    </label>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">No members to assign.</p>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Plus />} Open issue
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ManageDialog({
  open,
  onOpenChange,
  prefix,
  canManage,
  labels,
  milestones,
  onLabels,
  onMilestones,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefix: string;
  canManage: boolean;
  labels: LabelSummary[];
  milestones: MilestoneSummary[];
  onLabels: (labels: LabelSummary[]) => void;
  onMilestones: (milestones: MilestoneSummary[]) => void;
}) {
  const [labelName, setLabelName] = useState("");
  const [labelColor, setLabelColor] = useState("8b5cf6");
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [milestoneDue, setMilestoneDue] = useState("");
  const [busy, setBusy] = useState(false);

  async function createLabel(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const data = await api.post<{ labels: LabelSummary[] }>(`${prefix}/labels`, {
        name: labelName,
        color: labelColor,
      });
      onLabels(data.labels);
      setLabelName("");
      toast.success("Label created");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create the label.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteLabel(id: string) {
    try {
      const data = await api.delete<{ labels: LabelSummary[] }>(`${prefix}/labels/${id}`);
      onLabels(data.labels);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not delete the label.");
    }
  }

  async function createMilestone(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const data = await api.post<{ milestones: MilestoneSummary[] }>(`${prefix}/milestones`, {
        title: milestoneTitle,
        dueDate: milestoneDue || null,
      });
      onMilestones(data.milestones);
      setMilestoneTitle("");
      setMilestoneDue("");
      toast.success("Milestone created");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create the milestone.");
    } finally {
      setBusy(false);
    }
  }

  async function closeMilestone(id: string, state: "open" | "closed") {
    try {
      const data = await api.patch<{ milestones: MilestoneSummary[] }>(
        `${prefix}/milestones/${id}`,
        { state }
      );
      onMilestones(data.milestones);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update the milestone.");
    }
  }

  async function deleteMilestone(id: string) {
    try {
      const data = await api.delete<{ milestones: MilestoneSummary[] }>(
        `${prefix}/milestones/${id}`
      );
      onMilestones(data.milestones);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not delete the milestone.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto p-5">
        <DialogTitle>Labels and milestones</DialogTitle>
        <DialogDescription>These are stored for this repository only.</DialogDescription>

        <div className="mt-4 space-y-4">
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Labels</h3>
            <div className="flex flex-wrap gap-1.5">
              {labels.map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px]"
                >
                  <LabelPill label={item} />
                  <span className="text-muted-foreground">{item.issueCount}</span>
                  {canManage ? (
                    <button
                      type="button"
                      onClick={() => void deleteLabel(item.id)}
                      className="text-muted-foreground hover:text-destructive"
                      aria-label={`Delete label ${item.name}`}
                    >
                      ×
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
            <form onSubmit={createLabel} className="flex flex-wrap items-end gap-2">
              <div className="min-w-32 flex-1 space-y-1">
                <Label htmlFor="label-name">Name</Label>
                <Input
                  id="label-name"
                  value={labelName}
                  onChange={(event) => setLabelName(event.target.value)}
                  placeholder="needs review"
                  className="h-8 text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="label-color">Colour</Label>
                <input
                  id="label-color"
                  type="color"
                  value={`#${labelColor}`}
                  onChange={(event) => setLabelColor(event.target.value.slice(1))}
                  className="h-8 w-12 cursor-pointer rounded border border-input bg-background"
                />
              </div>
              <Button type="submit" size="sm" variant="secondary" disabled={busy}>
                Add label
              </Button>
            </form>
          </section>

          <section className="space-y-2 border-t border-border pt-4">
            <h3 className="text-sm font-medium">Milestones</h3>
            {milestones.length > 0 ? (
              <ul className="space-y-1.5">
                {milestones.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="min-w-0 flex-1 truncate">{item.title}</span>
                    <span className="text-muted-foreground">
                      {item.openIssues} open · {item.closedIssues} closed
                    </span>
                    {item.dueDate ? (
                      <span className="text-muted-foreground">due {item.dueDate}</span>
                    ) : null}
                    <Badge variant={item.state === "open" ? "success" : "outline"}>
                      {item.state}
                    </Badge>
                    <button
                      type="button"
                      onClick={() =>
                        void closeMilestone(item.id, item.state === "open" ? "closed" : "open")
                      }
                      className="text-primary hover:underline"
                    >
                      {item.state === "open" ? "Close" : "Reopen"}
                    </button>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => void deleteMilestone(item.id)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        Delete
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">No milestones yet.</p>
            )}
            <form onSubmit={createMilestone} className="flex flex-wrap items-end gap-2">
              <div className="min-w-32 flex-1 space-y-1">
                <Label htmlFor="milestone-title">Title</Label>
                <Input
                  id="milestone-title"
                  value={milestoneTitle}
                  onChange={(event) => setMilestoneTitle(event.target.value)}
                  placeholder="v0.3"
                  className="h-8 text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="milestone-due">Due date</Label>
                <Input
                  id="milestone-due"
                  type="date"
                  value={milestoneDue}
                  onChange={(event) => setMilestoneDue(event.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <Button type="submit" size="sm" variant="secondary" disabled={busy}>
                Add milestone
              </Button>
            </form>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
