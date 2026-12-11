"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import {
  Blocks,
  Building2,
  CircleDot,
  GitPullRequest,
  Loader2,
  Search,
  User,
} from "lucide-react";
import type { SearchResults, SearchType } from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/app/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelativeTime } from "@/lib/utils";

const TYPES: Array<{ value: SearchType; label: string }> = [
  { value: "all", label: "Everything" },
  { value: "repositories", label: "Repositories" },
  { value: "issues", label: "Issues" },
  { value: "pull-requests", label: "Pull requests" },
  { value: "users", label: "People" },
  { value: "organizations", label: "Organizations" },
];

export default function SearchPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <SearchView />
    </Suspense>
  );
}

function SearchView() {
  const router = useRouter();
  const params = useSearchParams();
  const initialQuery = params.get("q") ?? "";
  const initialType = (params.get("type") ?? "all") as SearchType;

  const [query, setQuery] = useState(initialQuery);
  const [type, setType] = useState<SearchType>(TYPES.some((item) => item.value === initialType) ? initialType : "all");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (text: string, searchType: SearchType) => {
    if (text.trim().length < 2) {
      setResults(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<SearchResults>(
        `/api/search?q=${encodeURIComponent(text.trim())}&type=${searchType}`
      );
      setResults(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The search failed.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const text = (params.get("q") ?? "").trim();
    if (text.length >= 2) {
      setQuery(text);
      void run(text, type);
    }
    // The URL is the source for a new search from another page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const text = query.trim();
    router.replace(`/search?q=${encodeURIComponent(text)}&type=${type}`);
    void run(text, type);
  }

  const total =
    (results?.repositories.length ?? 0) +
    (results?.issues.length ?? 0) +
    (results?.pullRequests.length ?? 0) +
    (results?.users.length ?? 0) +
    (results?.organizations.length ?? 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Search className="size-5 text-muted-foreground" /> Search
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Search repositories, issues, pull requests, people and organizations.
        </p>
      </div>

      <Card>
        <CardContent className="p-4">
          <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
            <div className="min-w-52 flex-1">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="For example: board, auth, octocat"
                aria-label="Search text"
                autoFocus
              />
            </div>
            <select
              value={type}
              onChange={(event) => {
                const next = event.target.value as SearchType;
                setType(next);
                void run(query, next);
              }}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              aria-label="Result type"
            >
              {TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            <Button type="submit" disabled={loading}>
              {loading ? <Loader2 className="animate-spin" /> : <Search />} Search
            </Button>
          </form>
        </CardContent>
      </Card>

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="p-5 text-sm text-destructive">{error}</CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : !results ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={Search}
              title="Search DevTrack"
              description="Type at least 2 characters. Results only include repositories, issues and pull requests that you can read."
              className="border-0"
            />
          </CardContent>
        </Card>
      ) : total === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={Search}
              title="No results"
              description={`Nothing matches “${results.query}”. Try a shorter word or a different type.`}
              className="border-0"
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            {total} result{total === 1 ? "" : "s"} for “{results.query}”
          </p>

          {results.repositories.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Blocks className="size-4" /> Repositories
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {results.repositories.map((repo) => (
                    <li key={repo.id} className="p-3">
                      <Link
                        href={`/repositories/${encodeURIComponent(repo.ownerUsername)}/${encodeURIComponent(repo.name)}`}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {repo.ownerUsername}/{repo.name}
                      </Link>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                        {repo.description ?? "No description."}
                      </p>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {results.organizations.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Building2 className="size-4" /> Organizations
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {results.organizations.map((org) => (
                    <li key={org.id} className="p-3">
                      <Link
                        href={`/organizations/${encodeURIComponent(org.slug)}`}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {org.name}
                      </Link>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                        {org.description ?? "No description."}
                      </p>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {results.issues.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <CircleDot className="size-4" /> Issues
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {results.issues.map((issue) => (
                    <li key={issue.id} className="flex flex-wrap items-center gap-2 p-3">
                      <Link
                        href={`/repositories/${encodeURIComponent(issue.repository.ownerUsername)}/${encodeURIComponent(issue.repository.name)}/issues/${issue.number}`}
                        className="min-w-0 flex-1 truncate text-sm font-medium text-primary hover:underline"
                      >
                        #{issue.number} {issue.title}
                      </Link>
                      <Badge variant="outline">{issue.state}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatRelativeTime(issue.updatedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {results.pullRequests.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <GitPullRequest className="size-4" /> Pull requests
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {results.pullRequests.map((pull) => (
                    <li key={pull.id} className="flex flex-wrap items-center gap-2 p-3">
                      <Link
                        href={`/repositories/${encodeURIComponent(pull.repository.ownerUsername)}/${encodeURIComponent(pull.repository.name)}/pulls/${pull.number}`}
                        className="min-w-0 flex-1 truncate text-sm font-medium text-primary hover:underline"
                      >
                        #{pull.number} {pull.title}
                      </Link>
                      <Badge variant="outline">{pull.state}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatRelativeTime(pull.updatedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {results.users.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <User className="size-4" /> People
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {results.users.map((person) => (
                    <li key={person.id} className="p-3">
                      <Link
                        href={`/u/${encodeURIComponent(person.username)}`}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {person.name} <span className="font-normal text-muted-foreground">@{person.username}</span>
                      </Link>
                      {person.bio ? (
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{person.bio}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
