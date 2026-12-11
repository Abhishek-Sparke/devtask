"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  CalendarDays,
  Github,
  Globe,
  Lock,
  MapPin,
  Pencil,
  UserX,
} from "lucide-react";
import type { ProfileData } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { ActivityGrid } from "@/components/app/activity-grid";
import { formatDate } from "@/lib/utils";

export default function ProfilePage() {
  const params = useParams<{ username: string }>();
  const [data, setData] = useState<ProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<ProfileData>(`/api/users/${encodeURIComponent(params.username)}`));
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 404
          ? "This user does not exist."
          : err instanceof ApiError
            ? err.message
            : "Could not load this profile."
      );
    } finally {
      setLoading(false);
    }
  }, [params.username]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40" />
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardContent className="py-12">
          <EmptyState
            icon={UserX}
            title="Profile not available"
            description={error ?? "This user does not exist."}
            action={
              <Button asChild variant="secondary" size="sm">
                <Link href="/dashboard">Back to dashboard</Link>
              </Button>
            }
            className="border-0"
          />
        </CardContent>
      </Card>
    );
  }

  const { user } = data;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-5 p-6 sm:flex-row sm:items-start">
          <Avatar
            src={user.avatarUrl}
            fallback={user.name.slice(0, 2)}
            alt={user.name}
            className="size-20 text-lg"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-semibold leading-tight">{user.name}</h1>
                <p className="font-mono text-sm text-muted-foreground">@{user.username}</p>
              </div>
              <div className="flex gap-2">
                {data.isSelf ? (
                  <Button asChild variant="secondary" size="sm">
                    <Link href="/settings/profile">
                      <Pencil /> Edit profile
                    </Link>
                  </Button>
                ) : (
                  <Badge variant="outline">Public profile</Badge>
                )}
              </div>
            </div>

            <p className="max-w-xl text-sm text-muted-foreground">
              {user.bio ?? "This developer has not written a bio yet."}
            </p>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              {user.company ? (
                <span className="flex items-center gap-1.5">
                  <Building2 className="size-3.5" /> {user.company}
                </span>
              ) : null}
              {user.location ? (
                <span className="flex items-center gap-1.5">
                  <MapPin className="size-3.5" /> {user.location}
                </span>
              ) : null}
              {user.website ? (
                <a
                  href={user.website}
                  target="_blank"
                  rel="noreferrer noopener nofollow"
                  className="flex items-center gap-1.5 hover:text-foreground"
                >
                  <Globe className="size-3.5" /> {user.website.replace(/^https?:\/\//, "")}
                </a>
              ) : null}
              <span className="flex items-center gap-1.5">
                <CalendarDays className="size-3.5" /> Joined {formatDate(user.createdAt)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Repositories</CardTitle>
              <CardDescription>
                {data.isSelf ? "Every repository you own." : "Public repositories."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.repositories.length > 0 ? (
                <ul className="divide-y divide-border">
                  {data.repositories.map((repo) => (
                    <li key={repo.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/repositories/${encodeURIComponent(repo.ownerUsername)}/${encodeURIComponent(repo.name)}`}
                          className="text-sm font-medium text-primary hover:underline"
                        >
                          {repo.ownerUsername}/{repo.name}
                        </Link>
                        {repo.visibility === "private" ? (
                          <Lock className="size-3 text-muted-foreground" />
                        ) : null}
                        {repo.source === "github" ? (
                          <Github className="size-3 text-muted-foreground" />
                        ) : null}
                        <Badge variant="outline" className="ml-auto">
                          updated {formatDate(repo.updatedAt)}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {repo.description ?? "No description"}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={Github}
                  title="No repositories yet"
                  description="Create a repository or import one from GitHub to see it here."
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Activity</CardTitle>
              <CardDescription>
                Account events from the audit log.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ActivityGrid data={data.contributions} />
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Organizations</CardTitle>
            <CardDescription>Teams this developer belongs to.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.organizations.length > 0 ? (
              <ul className="space-y-2">
                {data.organizations.map((org) => (
                  <li
                    key={org.id}
                    className="flex items-center justify-between rounded-md border border-border bg-surface/50 px-3 py-2"
                  >
                    <span className="text-sm">{org.name}</span>
                    <Badge variant="outline" className="capitalize">
                      {org.role}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={Building2}
                title="No organizations"
                description="Organizations and teams arrive in Phase 4."
                className="py-6"
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
