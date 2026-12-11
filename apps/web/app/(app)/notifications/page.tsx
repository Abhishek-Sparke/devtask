"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { NotificationPageData } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { formatRelativeTime } from "@/lib/utils";

export default function NotificationsPage() {
  const [data, setData] = useState<NotificationPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<NotificationPageData>("/api/notifications"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function markAll() {
    setBusy(true);
    try {
      await api.post("/api/notifications/read-all");
      setData((current) =>
        current
          ? {
              ...current,
              unreadCount: 0,
              notifications: current.notifications.map((item) => ({
                ...item,
                readAt: item.readAt ?? new Date().toISOString(),
              })),
            }
          : current
      );
      toast.success("All notifications marked as read");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not mark them as read.");
    } finally {
      setBusy(false);
    }
  }

  async function markOne(id: string) {
    try {
      await api.patch(`/api/notifications/${id}`);
      setData((current) =>
        current
          ? {
              ...current,
              unreadCount: Math.max(0, current.unreadCount - 1),
              notifications: current.notifications.map((item) =>
                item.id === id ? { ...item, readAt: item.readAt ?? new Date().toISOString() } : item
              ),
            }
          : current
      );
    } catch {
      // The click still navigates; a missed read flag is not worth an error toast.
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Assignments, reviews and merges that involve you.
            {data ? ` ${data.unreadCount} unread.` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : undefined} /> Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void markAll()}
            disabled={busy || !data || data.unreadCount === 0}
          >
            {busy ? <Loader2 className="animate-spin" /> : <CheckCheck />} Mark all read
          </Button>
        </div>
      </div>

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center gap-3 p-4">
            <p className="flex-1 text-sm text-destructive">{error}</p>
            <Button size="sm" variant="secondary" onClick={() => void load()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : data && data.notifications.length > 0 ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {data.notifications.map((item) => (
            <li key={item.id}>
              <Link
                href={item.url}
                onClick={() => {
                  if (!item.readAt) void markOne(item.id);
                }}
                className="flex items-start gap-3 p-4 transition-colors hover:bg-accent/50"
              >
                <span
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${
                    item.readAt ? "bg-border" : "bg-primary"
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm ${item.readAt ? "text-muted-foreground" : "font-medium"}`}>
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {item.repository
                      ? `${item.repository.ownerUsername}/${item.repository.name} · `
                      : ""}
                    {formatRelativeTime(item.createdAt)}
                  </p>
                </div>
                <Badge variant="outline">{item.type.replace(/_/g, " ")}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={Bell}
              title="No notifications"
              description="When someone assigns you an issue, asks for a review or merges your pull request, it appears here."
              className="border-0"
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
