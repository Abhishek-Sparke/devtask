"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Blocks, Building2, Loader2, Pencil, Plus, Settings2, Trash2, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import type {
  OrganizationDetail,
  OrganizationRole,
  TeamSummary,
} from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/app/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

const ROLES: OrganizationRole[] = ["owner", "administrator", "maintainer", "developer", "viewer"];

export default function OrganizationPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const [org, setOrg] = useState<OrganizationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ organization: OrganizationDetail }>(
        `/api/organizations/${encodeURIComponent(slug)}`
      );
      setOrg(data.organization);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the organization.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (error || !org) {
    return (
      <Card className="border-destructive/40">
        <CardContent className="p-5 text-sm text-destructive">
          {error ?? "The organization was not found."}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="size-5 text-muted-foreground" />
            <h1 className="text-2xl font-semibold tracking-tight">{org.name}</h1>
            <Badge variant="outline">{org.role ?? "not a member"}</Badge>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {org.description ?? "No description."}
          </p>
          <p className="mt-2 flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Users className="size-3.5" /> {org.memberCount} members
            </span>
            <span className="flex items-center gap-1">
              <Blocks className="size-3.5" /> {org.repositoryCount} repositories
            </span>
          </p>
        </div>
      </div>

      {org.canManage ? <OrganizationSettingsCard org={org} onDone={() => void load()} /> : null}

      {org.canManage ? <AddMemberCard slug={org.slug} onDone={() => void load()} /> : null}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Members</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {org.members.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              {org.role ? "No members." : "Members are visible to organization members only."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {org.members.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center gap-2 p-3">
                  <Link
                    href={`/u/${encodeURIComponent(member.username)}`}
                    className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
                  >
                    {member.name}{" "}
                    <span className="font-normal text-muted-foreground">@{member.username}</span>
                  </Link>
                  {org.canManage ? (
                    <>
                      <select
                        value={member.role}
                        onChange={async (event) => {
                          try {
                            await api.patch(
                              `/api/organizations/${encodeURIComponent(org.slug)}/members/${member.id}`,
                              { role: event.target.value }
                            );
                            toast.success("Role updated");
                            void load();
                          } catch (err) {
                            toast.error(err instanceof ApiError ? err.message : "Could not update the role.");
                          }
                        }}
                        className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                        aria-label={`Role for ${member.username}`}
                      >
                        {ROLES.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${member.username}`}
                        onClick={async () => {
                          try {
                            await api.delete(
                              `/api/organizations/${encodeURIComponent(org.slug)}/members/${member.id}`
                            );
                            toast.success("Member removed");
                            void load();
                          } catch (err) {
                            toast.error(err instanceof ApiError ? err.message : "Could not remove the member.");
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  ) : (
                    <Badge variant="outline">{member.role}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {org.role ? (
        <TeamsCard slug={org.slug} teams={org.teams} canManage={org.canManage} onDone={() => void load()} />
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm">Repositories</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {org.repositories.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No repositories in this organization yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {org.repositories.map((repo) => (
                <li key={repo.id} className="flex items-center gap-2 p-3">
                  <Link
                    href={`/repositories/${encodeURIComponent(repo.ownerUsername)}/${encodeURIComponent(repo.name)}`}
                    className="min-w-0 flex-1 truncate text-sm font-medium text-primary hover:underline"
                  >
                    {repo.ownerUsername}/{repo.name}
                  </Link>
                  <Badge variant="outline">{repo.visibility}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {org.canManage ? <NewRepositoryCard slug={org.slug} onDone={() => void load()} /> : null}
    </div>
  );
}

function OrganizationSettingsCard({
  org,
  onDone,
}: {
  org: OrganizationDetail;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    name: org.name,
    description: org.description ?? "",
  });
  const [saving, setSaving] = useState(false);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Settings2 className="size-4" /> Organization settings
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            setSaving(true);
            try {
              await api.patch(`/api/organizations/${encodeURIComponent(org.slug)}`, {
                name: form.name,
                description: form.description.trim() ? form.description : null,
              });
              toast.success("Organization updated");
              onDone();
            } catch (error) {
              toast.error(error instanceof ApiError ? error.message : "Could not save the organization.");
            } finally {
              setSaving(false);
            }
          }}
        >
          <div className="min-w-48 flex-1 space-y-1.5">
            <Label htmlFor="org-name">Name</Label>
            <Input
              id="org-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              required
            />
          </div>
          <div className="min-w-56 flex-[2] space-y-1.5">
            <Label htmlFor="org-description">Description</Label>
            <Input
              id="org-description"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              placeholder="What this organization works on"
            />
          </div>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : null} Save
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function AddMemberCard({ slug, onDone }: { slug: string; onDone: () => void }) {
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<OrganizationRole>("developer");
  const [saving, setSaving] = useState(false);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <UserPlus className="size-4" /> Add a member
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            setSaving(true);
            try {
              await api.post(`/api/organizations/${encodeURIComponent(slug)}/members`, {
                username,
                role,
              });
              toast.success("Member added");
              setUsername("");
              onDone();
            } catch (error) {
              toast.error(error instanceof ApiError ? error.message : "Could not add the member.");
            } finally {
              setSaving(false);
            }
          }}
        >
          <div className="min-w-48 flex-1 space-y-1.5">
            <Label htmlFor="member-username">Username</Label>
            <Input
              id="member-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="octocat"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="member-role">Role</Label>
            <select
              id="member-role"
              value={role}
              onChange={(event) => setRole(event.target.value as OrganizationRole)}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              {ROLES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Plus />} Add
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function TeamsCard({
  slug,
  teams,
  canManage,
  onDone,
}: {
  slug: string;
  teams: TeamSummary[];
  canManage: boolean;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [memberDraft, setMemberDraft] = useState<Record<string, string>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  async function addTeamMember(teamId: string, username: string) {
    if (!username.trim()) return;
    try {
      await api.post(
        `/api/organizations/${encodeURIComponent(slug)}/teams/${teamId}/members`,
        { username }
      );
      toast.success("Team member added");
      setMemberDraft({ ...memberDraft, [teamId]: "" });
      onDone();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not add the member.");
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Teams</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {teams.length === 0 ? (
          <p className="text-sm text-muted-foreground">No teams yet.</p>
        ) : (
          <ul className="space-y-2">
            {teams.map((team) => (
              <li key={team.id} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{team.name}</span>
                  <Badge variant="outline">{team.memberCount} members</Badge>
                  {canManage ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="ml-auto"
                      aria-label={`Rename ${team.name}`}
                      onClick={() => {
                        setRenaming(team.id);
                        setRenameValue(team.name);
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  ) : null}
                  {canManage ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${team.name}`}
                      onClick={async () => {
                        try {
                          await api.delete(
                            `/api/organizations/${encodeURIComponent(slug)}/teams/${team.id}`
                          );
                          toast.success("Team deleted");
                          onDone();
                        } catch (error) {
                          toast.error(error instanceof ApiError ? error.message : "Could not delete the team.");
                        }
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  ) : null}
                </div>
                {renaming === team.id ? (
                  <form
                    className="mt-2 flex gap-2"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      try {
                        await api.patch(
                          `/api/organizations/${encodeURIComponent(slug)}/teams/${team.id}`,
                          { name: renameValue }
                        );
                        toast.success("Team renamed");
                        setRenaming(null);
                        onDone();
                      } catch (error) {
                        toast.error(error instanceof ApiError ? error.message : "Could not rename the team.");
                      }
                    }}
                  >
                    <Input
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.target.value)}
                      className="h-8 max-w-56 text-sm"
                      aria-label={`New name for ${team.name}`}
                      required
                    />
                    <Button type="submit" size="sm" variant="secondary">
                      Save
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>
                      Cancel
                    </Button>
                  </form>
                ) : null}
                {team.description ? (
                  <p className="mt-1 text-xs text-muted-foreground">{team.description}</p>
                ) : null}
                <p className="mt-2 text-xs text-muted-foreground">
                  {team.members.length > 0
                    ? team.members.map((member) => `@${member.username}`).join(", ")
                    : "No members yet."}
                </p>
                {canManage ? (
                  <form
                    className="mt-2 flex gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void addTeamMember(team.id, memberDraft[team.id] ?? "");
                    }}
                  >
                    <Input
                      value={memberDraft[team.id] ?? ""}
                      onChange={(event) =>
                        setMemberDraft({ ...memberDraft, [team.id]: event.target.value })
                      }
                      placeholder="Username"
                      className="h-8 max-w-56 text-sm"
                      aria-label={`Add a member to ${team.name}`}
                    />
                    <Button type="submit" size="sm" variant="secondary">
                      Add
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canManage ? (
          <form
            className="flex gap-2"
            onSubmit={async (event) => {
              event.preventDefault();
              try {
                await api.post(`/api/organizations/${encodeURIComponent(slug)}/teams`, { name });
                toast.success("Team created");
                setName("");
                onDone();
              } catch (error) {
                toast.error(error instanceof ApiError ? error.message : "Could not create the team.");
              }
            }}
          >
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="New team name"
              className="max-w-56"
              aria-label="New team name"
              required
            />
            <Button type="submit" size="sm" variant="secondary">
              <Plus /> Team
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

function NewRepositoryCard({ slug, onDone }: { slug: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [saving, setSaving] = useState(false);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">New repository in this organization</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            setSaving(true);
            try {
              await api.post("/api/repositories", {
                name,
                visibility,
                organization: slug,
                initReadme: true,
              });
              toast.success("Repository created");
              setName("");
              onDone();
            } catch (error) {
              toast.error(error instanceof ApiError ? error.message : "Could not create the repository.");
            } finally {
              setSaving(false);
            }
          }}
        >
          <div className="min-w-48 flex-1 space-y-1.5">
            <Label htmlFor="org-repo-name">Name</Label>
            <Input
              id="org-repo-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="aurora-api"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="org-repo-visibility">Visibility</Label>
            <select
              id="org-repo-visibility"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as "private" | "public")}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="private">Private</option>
              <option value="public">Public</option>
            </select>
          </div>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Plus />} Create
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
