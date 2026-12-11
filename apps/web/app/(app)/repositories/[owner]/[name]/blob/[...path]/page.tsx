"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronRight, ExternalLink, FileWarning, TriangleAlert } from "lucide-react";
import type { BlobData, RepositoryDetail } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { RepoHeader, repoBase } from "@/components/repo/repo-header";

const MAX_RENDERED_LINES = 3000;

export default function BlobPage() {
  const params = useParams<{ owner: string; name: string; path: string[] }>();
  const owner = params.owner;
  const name = params.name;
  const path = (params.path ?? []).map((part) => decodeURIComponent(part)).join("/");
  const base = repoBase(owner, name);

  const [detail, setDetail] = useState<RepositoryDetail | null>(null);
  const [blob, setBlob] = useState<BlobData | null>(null);
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const requestedRef = new URLSearchParams(window.location.search).get("ref") ?? "";

    (async () => {
      try {
        const detailData = await api.get<{ repository: RepositoryDetail }>(
          `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
        );
        const branch = requestedRef || detailData.repository.defaultBranch;
        if (cancelled) return;
        setDetail(detailData.repository);
        setRef(branch);
        const blobData = await api.get<{ blob: BlobData }>(
          `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/blob?ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`
        );
        if (!cancelled) setBlob(blobData.blob);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Could not load this file.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [owner, name, path]);

  const parts = path.split("/");
  const lines = blob?.text ? blob.text.split("\n") : [];
  const shown = lines.slice(0, MAX_RENDERED_LINES);

  return (
    <div className="space-y-4">
      {detail ? <RepoHeader repository={detail} active="code" /> : <Skeleton className="h-16" />}

      <div className="flex flex-wrap items-center gap-1 text-sm">
        <Link href={base} className="rounded px-1 text-primary hover:underline">
          {name}
        </Link>
        {parts.map((part, index) => {
          const target = parts.slice(0, index + 1).join("/");
          const isLast = index === parts.length - 1;
          return (
            <span key={target} className="flex items-center gap-1">
              <ChevronRight className="size-3.5 text-muted-foreground" />
              {isLast ? (
                <span className="px-1 font-mono text-xs">{part}</span>
              ) : (
                <Link
                  href={`${base}/blob/${target.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`}
                  className="rounded px-1 text-primary hover:underline"
                >
                  {part}
                </Link>
              )}
            </span>
          );
        })}
        {ref ? <Badge variant="outline" className="ml-auto font-mono text-[10px]">{ref}</Badge> : null}
      </div>

      {loading ? (
        <Skeleton className="h-96" />
      ) : error || !blob ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={TriangleAlert}
              title="File not available"
              description={error ?? "This file does not exist on this branch."}
              action={
                <Button asChild variant="secondary" size="sm">
                  <Link href={base}>Back to files</Link>
                </Button>
              }
              className="border-0"
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground">
              <span className="truncate font-mono">{blob.path}</span>
              <span className="flex items-center gap-3">
                <span>
                  {blob.size < 1024
                    ? `${blob.size} B`
                    : `${Math.round(blob.size / 1024)} KB`}
                </span>
                <span>{lines.length} lines</span>
                {blob.htmlUrl ? (
                  <a
                    href={blob.htmlUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="flex items-center gap-1 text-primary hover:underline"
                  >
                    <ExternalLink className="size-3" /> GitHub
                  </a>
                ) : null}
              </span>
            </div>

            {blob.binary || blob.text === null ? (
              <div className="p-4">
                <EmptyState
                  icon={FileWarning}
                  title="This file is binary"
                  description="DevTrack does not render binary files in the code browser. Use the GitHub link to download it."
                  className="border-0"
                />
              </div>
            ) : (
              <div className="max-h-[70vh] overflow-auto">
                <table className="w-full border-collapse font-mono text-xs leading-relaxed">
                  <tbody>
                    {shown.map((line, index) => (
                      <tr key={index} className="align-top">
                        <td className="w-12 select-none border-r border-border px-2 py-0.5 text-right text-muted-foreground/60">
                          {index + 1}
                        </td>
                        <td className="whitespace-pre px-3 py-0.5">{line || " "}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {blob.truncated || lines.length > MAX_RENDERED_LINES ? (
              <p className="border-t border-border px-4 py-2 text-xs text-warning">
                The view is capped at 200 KB or {MAX_RENDERED_LINES} lines.
              </p>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
