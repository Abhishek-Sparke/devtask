"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check, Github, Loader2, TriangleAlert, Unplug } from "lucide-react";
import { toast } from "sonner";
import type { GithubIntegrationStatus } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelativeTime } from "@/lib/utils";

export default function IntegrationsPage() {
  const [status, setStatus] = useState<GithubIntegrationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await api.get<GithubIntegrationStatus>("/api/github/status"));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not load the GitHub status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const result = params.get("github");
    if (result === "connected") {
      setNotice({ tone: "success", text: "GitHub is connected. You can import repositories now." });
    } else if (result === "error") {
      setNotice({
        tone: "error",
        text: `GitHub connection failed: ${params.get("reason") ?? "unknown reason"}.`,
      });
    }
  }, [load]);

  async function connect() {
    setBusy(true);
    try {
      const data = await api.get<{ url: string }>("/api/github/oauth/start");
      window.location.href = data.url;
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not start the GitHub connection.");
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!window.confirm("Disconnect GitHub? Imported repositories keep their copied history.")) return;
    setBusy(true);
    try {
      await api.delete("/api/github/integration");
      toast.success("GitHub disconnected");
      await load();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not disconnect GitHub.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/settings/profile">
            <ArrowLeft /> Settings
          </Link>
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">Integrations</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Connect GitHub to import private repositories and to browse their files.
        </p>
      </div>

      {notice ? (
        <Card
          className={
            notice.tone === "success" ? "border-success/40" : "border-destructive/40"
          }
        >
          <CardContent className="flex items-center gap-2 p-4 text-sm">
            {notice.tone === "success" ? (
              <Check className="size-4 text-success" />
            ) : (
              <TriangleAlert className="size-4 text-destructive" />
            )}
            <span className={notice.tone === "success" ? "text-success" : "text-destructive"}>
              {notice.text}
            </span>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <Skeleton className="h-48" />
      ) : status ? (
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Github className="size-4" /> GitHub
              </CardTitle>
              <CardDescription>
                DevTrack stores an encrypted access token. It never reaches the browser.
              </CardDescription>
            </div>
            <Badge variant={status.connected ? "success" : "outline"}>
              {status.connected ? "Connected" : "Not connected"}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            {!status.configured ? (
              <div className="rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
                <p className="font-medium">OAuth is not configured on this server.</p>
                <p className="mt-1 text-muted-foreground">
                  Set <code>GITHUB_CLIENT_ID</code>, <code>GITHUB_CLIENT_SECRET</code> and{" "}
                  <code>TOKEN_ENCRYPTION_KEY</code>. Public repositories can still be imported by
                  owner and name.
                </p>
              </div>
            ) : null}

            {status.connected ? (
              <>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Account</dt>
                    <dd className="mt-0.5 font-mono text-sm">@{status.login}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Scopes</dt>
                    <dd className="mt-0.5 font-mono text-xs">{status.scopes ?? "unknown"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Connected</dt>
                    <dd className="mt-0.5 text-sm">
                      {status.connectedAt ? formatRelativeTime(status.connectedAt) : "just now"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Last sync</dt>
                    <dd className="mt-0.5 text-sm">
                      {status.lastSyncedAt ? formatRelativeTime(status.lastSyncedAt) : "No sync yet"}
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm">
                    <Link href="/repositories#import">Import a repository</Link>
                  </Button>
                  <Button type="button" size="sm" variant="destructive" onClick={() => void disconnect()} disabled={busy}>
                    {busy ? <Loader2 className="animate-spin" /> : <Unplug />} Disconnect
                  </Button>
                </div>
              </>
            ) : (
              <Button type="button" size="sm" onClick={() => void connect()} disabled={busy || !status.configured}>
                {busy ? <Loader2 className="animate-spin" /> : <Github />} Connect GitHub
              </Button>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Webhooks</CardTitle>
          <CardDescription>
            Send GitHub push events to <code className="font-mono text-xs">/api/webhooks/github</code>.
            The signature is checked with <code>GITHUB_WEBHOOK_SECRET</code>. A signed push updates
            the branch head and the repository time.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
