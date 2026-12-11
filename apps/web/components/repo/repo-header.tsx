"use client";

import Link from "next/link";
import { Blocks, Github, Lock, Globe, GitCommitHorizontal, Code2, CircleDot, GitPullRequest, Columns3, ChartNoAxesColumn } from "lucide-react";
import type { RepositoryDetail } from "@devtrack/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function repoBase(owner: string, name: string): string {
  return `/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

export function RepoHeader({
  repository,
  active,
  actions,
}: {
  repository: RepositoryDetail;
  active: "code" | "commits" | "issues" | "pulls" | "projects" | "insights";
  actions?: React.ReactNode;
}) {
  const base = repoBase(repository.ownerUsername, repository.name);
  const tabs = [
    { key: "code", label: "Code", icon: Code2, href: base },
    { key: "commits", label: "Commits", icon: GitCommitHorizontal, href: `${base}/commits` },
    { key: "issues", label: "Issues", icon: CircleDot, href: `${base}/issues` },
    { key: "pulls", label: "Pull requests", icon: GitPullRequest, href: `${base}/pulls` },
    { key: "projects", label: "Projects", icon: Columns3, href: `${base}/projects` },
    { key: "insights", label: "Insights", icon: ChartNoAxesColumn, href: `${base}/insights` },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Blocks className="size-4 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">{repository.ownerUsername} /</span>
            <h1 className="truncate text-xl font-semibold">{repository.name}</h1>
            <Badge variant="outline">
              {repository.visibility === "private" ? <Lock /> : <Globe />}
              {repository.visibility}
            </Badge>
            {repository.source === "github" ? (
              <Badge variant="outline">
                <Github /> GitHub
              </Badge>
            ) : (
              <Badge variant="outline">DevTrack</Badge>
            )}
            {repository.archived ? <Badge variant="warning">Archived</Badge> : null}
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {repository.description ?? "No description."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto border-b border-border">
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            className={cn(
              "flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors",
              active === tab.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <tab.icon className="size-4" />
            {tab.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
