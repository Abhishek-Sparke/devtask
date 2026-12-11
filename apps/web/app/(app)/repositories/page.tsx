"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Blocks,
  Github,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CreateRepositoryInput,
  GithubRepository,
  RepositorySummary,
} from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelativeTime } from "@/lib/utils";

export default function RepositoriesPage() {
  const { user } = useSession();
  const router = useRouter();
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  const [newOpen, setNewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ repositories: RepositorySummary[] }>("/api/repositories");
      setRepositories(data.repositories);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load repositories.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (window.location.hash === "#new") setNewOpen(true);
    if (window.location.hash === "#import") setImportOpen(true);
  }, []);

  const visible = repositories.filter((repo) => {
    if (!filter.trim()) return true;
    const needle = filter.trim().toLowerCase();
    return (
      repo.name.toLowerCase().includes(needle) ||
      (repo.description ?? "").toLowerCase().includes(needle)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Repositories</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Repositories you own or joined. Create one, or import from GitHub.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : undefined} /> Refresh
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
            <Github /> Import
          </Button>
          <Button type="button" size="sm" onClick={() => setNewOpen(true)}>
            <Plus /> New repository
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Find a repository"
            className="pl-9"
            aria-label="Find a repository"
          />
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/settings/integrations">
            <Settings2 /> GitHub connection
          </Link>
        </Button>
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

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : visible.length > 0 ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {visible.map((repo) => (
            <li key={repo.id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {repo.source === "github" ? (
                      <Github className="size-4 text-muted-foreground" />
                    ) : (
                      <Blocks className="size-4 text-muted-foreground" />
                    )}
                    <Link
                      href={`/repositories/${encodeURIComponent(repo.ownerUsername)}/${encodeURIComponent(repo.name)}`}
                      className="truncate text-sm font-semibold text-primary hover:underline"
                    >
                      {repo.ownerUsername}/{repo.name}
                    </Link>
                    <Badge variant="outline">
                      {repo.visibility === "private" ? <Lock /> : <Globe />}
                      {repo.visibility}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {repo.description ?? "No description"}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatRelativeTime(repo.updatedAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : repositories.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={Blocks}
              title="No repositories yet"
              description="Create an empty repository with a README, or import one from GitHub to browse its files and history."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="sm" onClick={() => setNewOpen(true)}>
                    <Plus /> New repository
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
                    <Github /> Import from GitHub
                  </Button>
                </div>
              }
              className="border-0"
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={Search}
              title="No match"
              description="No repository matches this filter."
              className="border-0"
            />
          </CardContent>
        </Card>
      )}

      <NewRepositoryDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        onCreated={(repo) => {
          setNewOpen(false);
          router.push(
            `/repositories/${encodeURIComponent(repo.ownerUsername)}/${encodeURIComponent(repo.name)}`
          );
        }}
      />

      <ImportRepositoryDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        username={user?.username ?? ""}
        onImported={(repo) => {
          setImportOpen(false);
          router.push(
            `/repositories/${encodeURIComponent(repo.ownerUsername)}/${encodeURIComponent(repo.name)}`
          );
        }}
      />
    </div>
  );
}

function NewRepositoryDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (repo: RepositorySummary) => void;
}) {
  const [form, setForm] = useState({
    name: "",
    description: "",
    visibility: "private" as "private" | "public",
    initReadme: true,
  });
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFieldError(null);
    try {
      const payload: CreateRepositoryInput = {
        name: form.name,
        description: form.description.trim() ? form.description : null,
        visibility: form.visibility,
        initReadme: form.initReadme,
      };
      const data = await api.post<{ repository: RepositorySummary }>("/api/repositories", payload);
      toast.success("Repository created");
      setForm({ name: "", description: "", visibility: "private", initReadme: true });
      onCreated(data.repository);
    } catch (error) {
      if (error instanceof ApiError) {
        setFieldError(error.fields?.name ?? error.message);
        toast.error(error.message);
      } else {
        toast.error("Could not create the repository.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-5">
        <DialogTitle>New repository</DialogTitle>
        <DialogDescription>
          A DevTrack repository starts with a real initial commit when you add a README.
        </DialogDescription>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="repo-name">Name</Label>
            <Input
              id="repo-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="aurora-api"
              aria-invalid={Boolean(fieldError)}
              required
            />
            {fieldError ? <p className="text-xs text-destructive">{fieldError}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="repo-description">Description</Label>
            <Textarea
              id="repo-description"
              rows={2}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              placeholder="What this repository is for."
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="repo-visibility">Visibility</Label>
            <select
              id="repo-visibility"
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
              checked={form.initReadme}
              onChange={(event) => setForm({ ...form, initReadme: event.target.checked })}
              className="size-4 rounded border-input accent-[hsl(var(--primary))]"
            />
            Add a README and an initial commit
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Plus />}
              Create repository
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ImportRepositoryDialog({
  open,
  onOpenChange,
  username,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  username: string;
  onImported: (repo: RepositorySummary) => void;
}) {
  const [repositories, setRepositories] = useState<GithubRepository[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [selected, setSelected] = useState<string>("");
  const [manual, setManual] = useState("");
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [importing, setImporting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingList(true);
    setListError(null);
    api
      .get<{ repositories: GithubRepository[]; configured: boolean }>("/api/github/repositories")
      .then((data) => {
        if (!cancelled) setRepositories(data.repositories);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setRepositories([]);
        setListError(error instanceof ApiError ? error.message : "Could not load GitHub repositories.");
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const fullName = (selected || manual).trim();
    if (!fullName) {
      setFormError("Choose a GitHub repository, or type owner/name.");
      return;
    }
    setImporting(true);
    setFormError(null);
    try {
      const data = await api.post<{
        repository: RepositorySummary;
        sync: { branches: number; commits: number } | null;
        syncError: string | null;
      }>("/api/repositories/import", {
        githubFullName: fullName,
        visibility,
      });
      if (data.syncError) {
        toast.warning("Repository imported, but the first sync failed", {
          description: `${data.syncError} Use Sync on the repository page to retry.`,
        });
      } else {
        toast.success("Repository imported", {
          description: `${data.sync?.branches ?? 0} branches and ${data.sync?.commits ?? 0} new commits copied.`,
        });
      }
      onImported(data.repository);
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        toast.error(error.message);
      } else {
        toast.error("Could not import the repository.");
      }
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-5">
        <DialogTitle>Import from GitHub</DialogTitle>
        <DialogDescription>
          File content is read from GitHub when you browse it. Branch and commit history is copied
          to DevTrack.
        </DialogDescription>
        <form onSubmit={submit} className="mt-4 space-y-3">
          {loadingList ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading your GitHub repositories…
            </div>
          ) : null}

          {repositories && repositories.length > 0 ? (
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border p-1">
              {repositories.map((repo) => {
                const disabled = Boolean(repo.importedId);
                return (
                  <button
                    key={repo.githubId}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSelected(repo.fullName);
                      setManual(repo.fullName);
                    }}
                    className={`flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-sm transition-colors ${
                      selected === repo.fullName
                        ? "bg-primary/12 text-foreground ring-1 ring-inset ring-primary/25"
                        : "hover:bg-accent"
                    } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
                  >
                    <Github className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{repo.fullName}</span>
                    {repo.isPrivate ? <Lock className="size-3 text-muted-foreground" /> : null}
                    {repo.importedId ? <Badge variant="outline">Imported</Badge> : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {listError ? (
            <div className="rounded-md border border-border bg-surface/50 p-3 text-xs text-muted-foreground">
              <p>{listError}</p>
              <Button asChild size="sm" variant="secondary" className="mt-2">
                <Link href="/settings/integrations">
                  <Settings2 /> Connect GitHub
                </Link>
              </Button>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="github-full-name">Repository</Label>
            <Input
              id="github-full-name"
              value={manual}
              onChange={(event) => {
                setManual(event.target.value);
                setSelected("");
              }}
              placeholder={username ? `${username}/example-repo` : "owner/name"}
              aria-invalid={Boolean(formError)}
            />
            <p className="text-xs text-muted-foreground">
              Public repositories work without a connection. Private ones need GitHub access.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="import-visibility">Visibility in DevTrack</Label>
            <select
              id="import-visibility"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as "private" | "public")}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="private">Private</option>
              <option value="public">Public</option>
            </select>
          </div>

          {formError ? <p className="text-xs text-destructive">{formError}</p> : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={importing}>
              {importing ? <Loader2 className="animate-spin" /> : <Github />}
              {importing ? "Importing…" : "Import repository"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
