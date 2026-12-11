"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ChevronRight,
  CircleDot,
  FileCode2,
  Folder,
  GitBranch,
  GitCommitHorizontal,
  Github,
  Loader2,
  RefreshCw,
  Settings2,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import type {
  BranchSummary,
  CommitSummary,
  ReadmeData,
  RepositoryDetail,
  TreeData,
  UpdateRepositoryInput,
} from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Markdown } from "@/components/app/markdown";
import { RepoHeader, repoBase } from "@/components/repo/repo-header";
import { formatRelativeTime } from "@/lib/utils";

export default function RepositoryPage() {
  const params = useParams<{ owner: string; name: string }>();
  const router = useRouter();
  const { user } = useSession();
  const owner = params.owner;
  const name = params.name;
  const base = repoBase(owner, name);

  const [detail, setDetail] = useState<RepositoryDetail | null>(null);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [tree, setTree] = useState<TreeData | null>(null);
  const [readme, setReadme] = useState<ReadmeData | null>(null);
  const [commits, setCommits] = useState<CommitSummary[]>([]);
  const [ref, setRef] = useState("");
  const [path, setPath] = useState("");
  const [loading, setLoading] = useState(true);
  const [contentLoading, setContentLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ repository: RepositoryDetail }>(
        `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
      );
      setDetail(data.repository);
      setRef((current) => current || data.repository.defaultBranch);
      const branchData = await api
        .get<{ branches: BranchSummary[] }>(
          `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/branches`
        )
        .catch(() => ({ branches: [] as BranchSummary[] }));
      setBranches(branchData.branches);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load this repository.");
    } finally {
      setLoading(false);
    }
  }, [owner, name]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadContent = useCallback(
    async (branch: string, directory: string) => {
      if (!branch) return;
      setContentLoading(true);
      const prefix = `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
      try {
        const [treeData, readmeData, commitData] = await Promise.all([
          api.get<{ tree: TreeData }>(
            `${prefix}/tree?ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(directory)}`
          ),
          directory
            ? Promise.resolve(null)
            : api
                .get<{ readme: ReadmeData }>(`${prefix}/readme?ref=${encodeURIComponent(branch)}`)
                .catch(() => null),
          directory
            ? Promise.resolve(null)
            : api
                .get<{ commits: CommitSummary[] }>(
                  `${prefix}/commits?branch=${encodeURIComponent(branch)}&limit=3`
                )
                .catch(() => null),
        ]);
        setTree(treeData.tree);
        if (readmeData) setReadme(readmeData.readme);
        if (commitData) setCommits(commitData.commits);
      } catch (err) {
        setTree(null);
        toast.error(err instanceof ApiError ? err.message : "Could not load the files.");
      } finally {
        setContentLoading(false);
      }
    },
    [owner, name]
  );

  useEffect(() => {
    if (!detail) return;
    void loadContent(ref || detail.defaultBranch, path);
  }, [detail, ref, path, loadContent]);

  async function sync() {
    setSyncing(true);
    try {
      const data = await api.post<{ sync: { branches: number; commits: number } }>(
        `${base}/sync`
      );
      toast.success("Repository synced", {
        description: `${data.sync.branches} branches checked, ${data.sync.commits} new commits.`,
      });
      await load();
      await loadContent(ref, path);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not sync with GitHub.");
    } finally {
      setSyncing(false);
    }
  }

  if (loading && !detail) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16" />
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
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

  const parts = path ? path.split("/") : [];
  const readmeText = readme?.text?.trim() ? readme.text : null;

  return (
    <div className="space-y-4">
      <RepoHeader
        repository={detail}
        active="code"
        actions={
          <>
            {detail.htmlUrl ? (
              <Button asChild size="sm" variant="outline">
                <a href={detail.htmlUrl} target="_blank" rel="noreferrer noopener">
                  <Github /> GitHub
                </a>
              </Button>
            ) : null}
            {detail.source === "github" && detail.canManage ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => void sync()} disabled={syncing}>
                {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync
              </Button>
            ) : null}
            {detail.canManage ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => setSettingsOpen(true)}>
                <Settings2 /> Settings
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardContent className="p-0">
              <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
                <div className="flex items-center gap-1.5 text-sm">
                  <GitBranch className="size-4 text-muted-foreground" />
                  <select
                    value={ref || detail.defaultBranch}
                    onChange={(event) => {
                      setRef(event.target.value);
                      setPath("");
                    }}
                    className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                    aria-label="Branch"
                  >
                    {branches.length === 0 ? (
                      <option value={detail.defaultBranch}>{detail.defaultBranch}</option>
                    ) : (
                      branches.map((branch) => (
                        <option key={branch.name} value={branch.name}>
                          {branch.name}
                          {branch.isDefault ? " (default)" : ""}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <nav className="flex min-w-0 flex-wrap items-center gap-1 text-sm" aria-label="Path">
                  <button
                    type="button"
                    onClick={() => setPath("")}
                    className="rounded px-1 text-primary hover:underline"
                  >
                    {detail.name}
                  </button>
                  {parts.map((part, index) => {
                    const target = parts.slice(0, index + 1).join("/");
                    return (
                      <span key={target} className="flex items-center gap-1">
                        <ChevronRight className="size-3.5 text-muted-foreground" />
                        <button
                          type="button"
                          onClick={() => setPath(target)}
                          className="rounded px-1 text-primary hover:underline"
                        >
                          {part}
                        </button>
                      </span>
                    );
                  })}
                </nav>
              </div>

              {contentLoading && !tree ? (
                <div className="space-y-2 p-4">
                  <Skeleton className="h-8" />
                  <Skeleton className="h-8" />
                  <Skeleton className="h-8" />
                </div>
              ) : tree && tree.entries.length > 0 ? (
                <ul className="divide-y divide-border">
                  {tree.entries.map((entry) => (
                    <li key={entry.path}>
                      {entry.type === "dir" ? (
                        <button
                          type="button"
                          onClick={() => setPath(entry.path)}
                          className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm hover:bg-accent/60"
                        >
                          <Folder className="size-4 shrink-0 text-primary/80" />
                          <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                          <span className="text-xs text-muted-foreground">folder</span>
                        </button>
                      ) : (
                        <Link
                          href={`${base}/blob/${entry.path
                            .split("/")
                            .map(encodeURIComponent)
                            .join("/")}?ref=${encodeURIComponent(ref || detail.defaultBranch)}`}
                          className="flex items-center gap-2.5 px-4 py-2.5 text-sm hover:bg-accent/60"
                        >
                          <FileCode2 className="size-4 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {formatBytes(entry.size)}
                          </span>
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="p-4">
                  <EmptyState
                    icon={Folder}
                    title={path ? "This folder is empty" : "This repository has no files"}
                    description={
                      detail.source === "github"
                        ? "GitHub returned no entries for this branch and path."
                        : "DevTrack does not accept native Git push yet, so only the initial README exists."
                    }
                    className="border-0"
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {!path ? (
            <Card>
              <CardContent className="p-5">
                {readmeText ? (
                  <>
                    <div className="mb-3 flex items-center gap-2 border-b border-border pb-2 text-xs text-muted-foreground">
                      <FileCode2 className="size-3.5" />
                      {readme?.path}
                    </div>
                    <Markdown text={readmeText} />
                    {readme?.truncated ? (
                      <p className="mt-3 text-xs text-warning">This README is cut at 200 KB.</p>
                    ) : null}
                  </>
                ) : (
                  <EmptyState
                    icon={FileCode2}
                    title="No README on this branch"
                    description="Add a README to your default branch to describe the repository."
                    className="border-0"
                  />
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>About</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-muted-foreground">{detail.description ?? "No description."}</p>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Default branch</span>
                <span className="font-mono text-xs">{detail.defaultBranch}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Visibility</span>
                <Badge variant="outline">{detail.visibility}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Created</span>
                <span className="text-xs">{formatRelativeTime(detail.createdAt)}</span>
              </div>
              {detail.githubFullName ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">Source</span>
                  <span className="truncate font-mono text-xs">{detail.githubFullName}</span>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Branches</CardTitle>
              <Badge variant="outline">{branches.length}</Badge>
            </CardHeader>
            <CardContent>
              {branches.length > 0 ? (
                <ul className="space-y-1.5">
                  {branches.slice(0, 8).map((branch) => (
                    <li key={branch.name}>
                      <button
                        type="button"
                        onClick={() => {
                          setRef(branch.name);
                          setPath("");
                        }}
                        className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent ${
                          branch.name === ref ? "bg-accent/70" : ""
                        }`}
                      >
                        <GitBranch className="size-3.5 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate font-mono text-xs">{branch.name}</span>
                        {branch.isDefault ? <Badge variant="outline">default</Badge> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">No branches are recorded yet.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Latest commits</CardTitle>
              <Link href={`${base}/commits`} className="text-xs text-primary hover:underline">
                All commits
              </Link>
            </CardHeader>
            <CardContent>
              {commits.length > 0 ? (
                <ul className="space-y-3">
                  {commits.map((commit) => (
                    <li key={commit.sha} className="flex gap-2.5">
                      <GitCommitHorizontal className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="line-clamp-2 text-xs">{commit.message.split("\n")[0]}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {commit.authorLogin ?? commit.authorName} · {formatRelativeTime(commit.committedAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <CircleDot className="size-3.5" /> No commits are recorded for this branch.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <RepositorySettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        repository={detail}
        onSaved={async (nextOwner, nextName) => {
          setSettingsOpen(false);
          if (nextName !== detail.name) {
            router.push(`/repositories/${encodeURIComponent(nextOwner)}/${encodeURIComponent(nextName)}`);
            return;
          }
          await load();
        }}
        onDelete={() => {
          setSettingsOpen(false);
          setDeleteOpen(true);
        }}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="p-5">
          <DialogTitle>Delete {detail.name}?</DialogTitle>
          <DialogDescription>
            This removes the repository, its branches, commit history and stored files from DevTrack.
            The GitHub repository is not changed.
          </DialogDescription>
          <DeleteConfirm
            onCancel={() => setDeleteOpen(false)}
            onConfirm={async () => {
              try {
                await api.delete(`${base}`);
                toast.success("Repository deleted");
                router.push("/repositories");
              } catch (err) {
                toast.error(err instanceof ApiError ? err.message : "Could not delete the repository.");
              }
            }}
            name={detail.name}
            isOwner={detail.role === "owner"}
            username={user?.username ?? ""}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function formatBytes(size: number): string {
  if (!size) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function DeleteConfirm({
  name,
  onCancel,
  onConfirm,
  isOwner,
  username,
}: {
  name: string;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
  isOwner: boolean;
  username: string;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const matches = value === name;

  return (
    <div className="mt-4 space-y-3">
      {isOwner ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-delete">Type {name} to confirm</Label>
            <Input
              id="confirm-delete"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={name}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!matches || busy}
              onClick={async () => {
                setBusy(true);
                await onConfirm();
                setBusy(false);
              }}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete forever
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Only @{username || "the owner"} can delete this repository.
          </p>
          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={onCancel}>
              Close
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function RepositorySettingsDialog({
  open,
  onOpenChange,
  repository,
  onSaved,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  repository: RepositoryDetail;
  onSaved: (owner: string, name: string) => Promise<void>;
  onDelete: () => void;
}) {
  const [form, setForm] = useState({
    name: repository.name,
    description: repository.description ?? "",
    visibility: repository.visibility,
    archived: repository.archived,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm({
      name: repository.name,
      description: repository.description ?? "",
      visibility: repository.visibility,
      archived: repository.archived,
    });
    setError(null);
  }, [open, repository]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: UpdateRepositoryInput = {
        name: form.name,
        description: form.description.trim() ? form.description : null,
        visibility: form.visibility,
        archived: form.archived,
      };
      await api.patch(`/api/repositories/${encodeURIComponent(repository.ownerUsername)}/${encodeURIComponent(repository.name)}`, payload);
      toast.success("Repository settings saved");
      await onSaved(repository.ownerUsername, form.name);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.fields?.name ?? err.message);
        toast.error(err.message);
      } else {
        toast.error("Could not save the settings.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-5">
        <DialogTitle>Repository settings</DialogTitle>
        <DialogDescription>Rename, change visibility or archive this repository.</DialogDescription>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="settings-name">Name</Label>
            <Input
              id="settings-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              aria-invalid={Boolean(error)}
            />
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-description">Description</Label>
            <Textarea
              id="settings-description"
              rows={2}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-visibility">Visibility</Label>
            <select
              id="settings-visibility"
              value={form.visibility}
              onChange={(event) =>
                setForm({ ...form, visibility: event.target.value as "private" | "public" })
              }
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="private">Private</option>
              <option value="public">Public</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.archived}
              onChange={(event) => setForm({ ...form, archived: event.target.checked })}
              className="size-4 rounded border-input accent-[hsl(var(--primary))]"
            />
            Archive this repository
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {repository.role === "owner" ? (
              <Button type="button" variant="destructive" size="sm" onClick={onDelete}>
                <Trash2 /> Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : null} Save
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
