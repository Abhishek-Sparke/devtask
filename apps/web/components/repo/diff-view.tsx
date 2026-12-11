"use client";

import { FileCode2, FileMinus2, FilePlus2, FileSymlink } from "lucide-react";
import type { DiffData } from "@devtrack/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

function lineClass(line: string): string {
  if (line.startsWith("@@")) return "bg-primary/10 text-primary";
  if (line.startsWith("+") && !line.startsWith("+++")) return "bg-success/10 text-success";
  if (line.startsWith("-") && !line.startsWith("---")) return "bg-destructive/10 text-destructive";
  if (line.startsWith("diff --git") || line.startsWith("+++") || line.startsWith("---")) {
    return "text-muted-foreground";
  }
  return "text-foreground";
}

export function DiffView({ diff }: { diff: DiffData }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-muted-foreground">
          {diff.files.length} file{diff.files.length === 1 ? "" : "s"} changed
        </span>
        <span className="text-success">+{diff.additions}</span>
        <span className="text-destructive">−{diff.deletions}</span>
        {diff.aheadBy > 0 ? (
          <span className="text-xs text-muted-foreground">{diff.aheadBy} commit(s) ahead</span>
        ) : null}
        {diff.behindBy > 0 ? (
          <span className="text-xs text-muted-foreground">{diff.behindBy} commit(s) behind</span>
        ) : null}
      </div>

      {!diff.available ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
          {diff.message ?? "A diff is not available."}
        </p>
      ) : diff.files.length === 0 ? (
        <p className="rounded-md border border-border bg-surface/40 p-3 text-xs text-muted-foreground">
          {diff.message ?? "No file changes between these branches."}
        </p>
      ) : (
        <>
          {diff.message ? (
            <p className="rounded-md border border-border bg-surface/40 p-3 text-xs text-muted-foreground">
              {diff.message}
            </p>
          ) : null}
          {diff.files.map((file) => (
            <div key={file.path} className="overflow-hidden rounded-md border border-border">
              <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface/50 px-3 py-2 text-xs">
                {file.status === "added" ? (
                  <FilePlus2 className="size-3.5 text-success" />
                ) : file.status === "removed" ? (
                  <FileMinus2 className="size-3.5 text-destructive" />
                ) : file.status === "renamed" ? (
                  <FileSymlink className="size-3.5 text-warning" />
                ) : (
                  <FileCode2 className="size-3.5 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate font-mono">{file.path}</span>
                <Badge variant="outline">{file.status}</Badge>
                <span className="text-success">+{file.additions}</span>
                <span className="text-destructive">−{file.deletions}</span>
              </div>
              {file.patch ? (
                <pre className="max-h-[28rem] overflow-auto bg-background p-0 font-mono text-[11px] leading-relaxed">
                  {file.patch.split("\n").map((line, index) => (
                    <div key={index} className={cn("whitespace-pre px-3", lineClass(line))}>
                      {line || " "}
                    </div>
                  ))}
                </pre>
              ) : (
                <p className="p-3 text-xs text-muted-foreground">
                  No line patch is available for this file. The change still counts in the totals.
                </p>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
