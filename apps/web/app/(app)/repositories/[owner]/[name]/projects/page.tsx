"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Columns3, Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { IssueSummary, ProjectSummary } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/app/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { RepoHeader } from "@/components/repo/repo-header";
import type { RepositoryDetail } from "@devtrack/shared";

export default function ProjectsPage() {
  const params = useParams<{ owner: string; name: string }>();
  const owner = params.owner;
  const name = params.name;
  const base = `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  const [repository, setRepository] = useState<RepositoryDetail | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [issues, setIssues] = useState<IssueSummary[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newBoard, setNewBoard] = useState("");
  const [newColumn, setNewColumn] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<{ columnId: string; note: string; issueId: string } | null>(null);
  const [draggingCard, setDraggingCard] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [repoData, boardData, issueData] = await Promise.all([
        api.get<{ repository: RepositoryDetail }>(base),
        api.get<{ projects: ProjectSummary[]; canWrite: boolean }>(`${base}/projects`),
        api.get<{ issues: IssueSummary[] }>(`${base}/issues?state=open&limit=100`).catch(() => ({
          issues: [] as IssueSummary[],
        })),
      ]);
      setRepository(repoData.repository);
      setProjects(boardData.projects);
      setCanWrite(boardData.canWrite);
      setIssues(issueData.issues);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the boards.");
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  async function moveCard(projectId: string, cardId: string, columnId: string) {
    try {
      await api.patch(`${base}/projects/${projectId}/cards/${cardId}`, { columnId });
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not move the card.");
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Could not copy to the clipboard.");
    }
  }

  return (
    <div className="space-y-5">
      {repository ? (
        <RepoHeader
          repository={repository}
          active="projects"
          actions={
            canWrite ? (
              <Button size="sm" variant="secondary" onClick={() => void copy(`${window.location.origin}${window.location.pathname}`)}>
                Copy link
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="p-5 text-sm text-destructive">{error}</CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-64" />
        </div>
      ) : projects.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={Columns3}
              title="No board yet"
              description="A board has three columns that start empty: To do, In progress and Done. Cards can link to issues."
              action={
                canWrite ? (
                  <form
                    className="flex flex-wrap items-end justify-center gap-2"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      try {
                        await api.post(`${base}/projects`, { name: newBoard || "Board" });
                        toast.success("Board created");
                        setNewBoard("");
                        void load();
                      } catch (err) {
                        toast.error(err instanceof ApiError ? err.message : "Could not create the board.");
                      }
                    }}
                  >
                    <Input
                      value={newBoard}
                      onChange={(event) => setNewBoard(event.target.value)}
                      placeholder="Board name"
                      aria-label="Board name"
                    />
                    <Button type="submit" size="sm">
                      <Plus /> Create board
                    </Button>
                  </form>
                ) : undefined
              }
              className="border-0"
            />
          </CardContent>
        </Card>
      ) : (
        projects.map((project) => (
          <div key={project.id} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">{project.name}</h2>
                {project.description ? (
                  <p className="text-xs text-muted-foreground">{project.description}</p>
                ) : null}
              </div>
              {canWrite ? (
                <form
                  className="flex gap-2"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    try {
                      await api.post(`${base}/projects/${project.id}/columns`, {
                        name: newColumn[project.id] ?? "",
                      });
                      setNewColumn({ ...newColumn, [project.id]: "" });
                      void load();
                    } catch (err) {
                      toast.error(err instanceof ApiError ? err.message : "Could not add the column.");
                    }
                  }}
                >
                  <Input
                    value={newColumn[project.id] ?? ""}
                    onChange={(event) =>
                      setNewColumn({ ...newColumn, [project.id]: event.target.value })
                    }
                    placeholder="New column"
                    className="h-8 max-w-44 text-sm"
                    aria-label={`New column for ${project.name}`}
                  />
                  <Button type="submit" size="sm" variant="secondary">
                    <Plus /> Column
                  </Button>
                </form>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {project.columns.map((column) => (
                <div
                  key={column.id}
                  onDragOver={(event) => {
                    if (!canWrite || !draggingCard) return;
                    event.preventDefault();
                    setDragOverColumn(column.id);
                  }}
                  onDragLeave={() => setDragOverColumn((value) => (value === column.id ? null : value))}
                  onDrop={(event) => {
                    event.preventDefault();
                    const cardId = event.dataTransfer.getData("text/plain") || draggingCard;
                    setDragOverColumn(null);
                    setDraggingCard(null);
                    if (cardId) void moveCard(project.id, cardId, column.id);
                  }}
                  className={`flex min-h-40 flex-col rounded-lg border bg-card transition-colors ${
                    dragOverColumn === column.id ? "border-primary ring-2 ring-primary/30" : "border-border"
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-border px-3 py-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {column.name}
                    </span>
                    <Badge variant="outline">{column.cards.length}</Badge>
                  </div>

                  <ul className="flex-1 space-y-2 p-2">
                    {column.cards.map((card) => (
                      <li
                        key={card.id}
                        draggable={canWrite}
                        onDragStart={(event) => {
                          event.dataTransfer.setData("text/plain", card.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDraggingCard(card.id);
                        }}
                        onDragEnd={() => {
                          setDraggingCard(null);
                          setDragOverColumn(null);
                        }}
                        className={`rounded-md border border-border bg-background p-2.5 ${
                          canWrite ? "cursor-grab active:cursor-grabbing" : ""
                        } ${draggingCard === card.id ? "opacity-50" : ""}`}
                      >
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            {card.issueNumber !== null ? (
                              <Link
                                href={`/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/issues/${card.issueNumber}`}
                                className="line-clamp-2 text-sm font-medium text-primary hover:underline"
                              >
                                #{card.issueNumber} {card.issueTitle}
                              </Link>
                            ) : (
                              <p className="line-clamp-3 text-sm">{card.note}</p>
                            )}
                            {card.issueState === "closed" ? (
                              <Badge variant="outline" className="mt-1">
                                closed
                              </Badge>
                            ) : null}
                          </div>
                          {canWrite ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label="Delete card"
                              onClick={async () => {
                                try {
                                  await api.delete(`${base}/projects/${project.id}/cards/${card.id}`);
                                  void load();
                                } catch (err) {
                                  toast.error(err instanceof ApiError ? err.message : "Could not delete the card.");
                                }
                              }}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          ) : null}
                        </div>

                        {canWrite ? (
                          <select
                            value={card.columnId}
                            onChange={(event) => void moveCard(project.id, card.id, event.target.value)}
                            className="mt-2 h-7 w-full rounded border border-input bg-background px-1.5 text-xs"
                            aria-label="Move card"
                          >
                            {project.columns.map((option) => (
                              <option key={option.id} value={option.id}>
                                Move to {option.name}
                              </option>
                            ))}
                          </select>
                        ) : null}
                      </li>
                    ))}
                  </ul>

                  {canWrite ? (
                    draft?.columnId === column.id ? (
                      <form
                        className="space-y-2 border-t border-border p-2"
                        onSubmit={async (event) => {
                          event.preventDefault();
                          try {
                            await api.post(`${base}/projects/${project.id}/cards`, {
                              columnId: column.id,
                              issueId: draft.issueId || null,
                              note: draft.issueId ? null : draft.note,
                            });
                            setDraft(null);
                            void load();
                          } catch (err) {
                            toast.error(err instanceof ApiError ? err.message : "Could not add the card.");
                          }
                        }}
                      >
                        <select
                          value={draft.issueId}
                          onChange={(event) => setDraft({ ...draft, issueId: event.target.value })}
                          className="h-8 w-full rounded border border-input bg-background px-1.5 text-xs"
                          aria-label="Link an issue"
                        >
                          <option value="">No issue (write a note)</option>
                          {issues.map((issue) => (
                            <option key={issue.id} value={issue.id}>
                              #{issue.number} {issue.title}
                            </option>
                          ))}
                        </select>
                        {!draft.issueId ? (
                          <Input
                            value={draft.note}
                            onChange={(event) => setDraft({ ...draft, note: event.target.value })}
                            placeholder="Short note"
                            className="h-8 text-sm"
                            aria-label="Card note"
                            required
                          />
                        ) : null}
                        <div className="flex justify-end gap-1">
                          <Button type="button" size="icon" variant="ghost" onClick={() => setDraft(null)} aria-label="Cancel">
                            <X className="size-4" />
                          </Button>
                          <Button type="submit" size="sm">
                            Add
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDraft({ columnId: column.id, note: "", issueId: "" })}
                        className="flex items-center gap-1 border-t border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <Plus className="size-3.5" /> Add card
                      </button>
                    )
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
