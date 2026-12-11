import type { HttpError } from "./http";
import { HttpError as HttpErrorClass } from "./http";
import { openSecret } from "./crypto";
import type { Bindings } from "../types";

const GITHUB_API = "https://api.github.com";
const CACHE_SECONDS = 60;

export function githubOAuthConfigured(env: Bindings): boolean {
  return Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
}

export function githubTokenKeyConfigured(env: Bindings): boolean {
  return Boolean(env.TOKEN_ENCRYPTION_KEY);
}

/** The GitHub token saved by the given user, or the server token if there is one. */
export async function tokenForUser(env: Bindings, userId: string | null): Promise<string | null> {
  if (userId && env.TOKEN_ENCRYPTION_KEY) {
    const row = await env.DB.prepare(
      "SELECT access_token FROM github_integrations WHERE user_id = ?"
    )
      .bind(userId)
      .first<{ access_token: string }>();
    if (row) {
      try {
        return await openSecret(row.access_token, env.TOKEN_ENCRYPTION_KEY);
      } catch {
        // A key change or a corrupt row must not take the whole route down.
        return env.GITHUB_TOKEN ?? null;
      }
    }
  }
  return env.GITHUB_TOKEN ?? null;
}

export class GitHubError extends HttpErrorClass {
  constructor(status: number, code: string, message: string) {
    super(status, code, message);
  }
}

export async function githubRequest<T>(
  path: string,
  token: string | null,
  init?: RequestInit
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${GITHUB_API}${path}`, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "devtrack",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new GitHubError(502, "github_unreachable", "Cannot reach GitHub. Try again.");
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new GitHubError(
        404,
        "github_not_found",
        "GitHub cannot find this repository or file. It may be private or removed."
      );
    }
    if (response.status === 403 || response.status === 429) {
      if (response.headers.get("x-ratelimit-remaining") === "0") {
        throw new GitHubError(
          429,
          "github_rate_limited",
          "The GitHub rate limit is used up. Connect GitHub or wait an hour."
        );
      }
      throw new GitHubError(
        403,
        "github_forbidden",
        "GitHub refused the request. Check the token scopes."
      );
    }
    throw new GitHubError(502, "github_error", `GitHub returned error ${response.status}.`);
  }

  return (await response.json()) as T;
}

/* ------------------------------- shapes ------------------------------- */

export interface GitHubRepo {
  id: number;
  full_name: string;
  name: string;
  private: boolean;
  description: string | null;
  default_branch: string;
  language: string | null;
  stargazers_count: number;
  updated_at: string;
  owner: { login: string };
}

export interface GitHubBranch {
  name: string;
  commit: { sha: string };
}

export interface GitHubCommitListItem {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: { name: string; email: string | null; date: string } | null;
  };
  author: { login: string } | null;
}

export interface GitHubCommitDetail extends GitHubCommitListItem {
  stats?: { additions: number; deletions: number; total: number };
  files?: unknown[];
}

export interface GitHubContentEntry {
  name: string;
  path: string;
  type: "file" | "dir" | "symlink" | "submodule";
  size: number;
  sha: string;
  content?: string;
  encoding?: string;
}

export interface GitHubReadme extends GitHubContentEntry {
  content: string;
  encoding: string;
}

export async function fetchGithubRepo(
  fullName: string,
  token: string | null
): Promise<GitHubRepo> {
  return githubRequest<GitHubRepo>(`/repos/${fullName}`, token);
}

export async function listGithubRepos(token: string | null): Promise<GitHubRepo[]> {
  const repos = await githubRequest<GitHubRepo[]>(
    "/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator",
    token
  );
  return repos;
}

/** Public repositories can be browsed without a token, which the API allows at 60 requests/hour. */
export async function fetchGithubBranches(
  fullName: string,
  token: string | null
): Promise<GitHubBranch[]> {
  return githubRequest<GitHubBranch[]>(`/repos/${fullName}/branches?per_page=100`, token);
}

export async function fetchGithubCommits(
  fullName: string,
  ref: string,
  token: string | null,
  limit = 15
): Promise<GitHubCommitDetail[]> {
  return githubRequest<GitHubCommitDetail[]>(
    `/repos/${fullName}/commits?sha=${encodeURIComponent(ref)}&per_page=${limit}`,
    token
  );
}

export async function fetchGithubCommitDetail(
  fullName: string,
  sha: string,
  token: string | null
): Promise<GitHubCommitDetail> {
  return githubRequest<GitHubCommitDetail>(`/repos/${fullName}/commits/${sha}`, token);
}

export function decodeBase64Content(value: string): string {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return "";
  }
}

function cacheKey(fullName: string, part: string): string {
  return `gh:${fullName}:${part}`;
}

async function cached<T>(env: Bindings, key: string, load: () => Promise<T>): Promise<T> {
  try {
    const hit = await env.CACHE.get(key);
    if (hit) return JSON.parse(hit) as T;
  } catch {
    // A cache miss of any kind falls through to the API.
  }
  const value = await load();
  try {
    await env.CACHE.put(key, JSON.stringify(value), { expirationTtl: CACHE_SECONDS });
  } catch {
    // Caching is optional.
  }
  return value;
}

export async function fetchGithubContents(
  env: Bindings,
  fullName: string,
  ref: string,
  path: string,
  token: string | null
): Promise<GitHubContentEntry | GitHubContentEntry[]> {
  const clean = path.replace(/^\/+|\/+$/g, "");
  return cached(env, cacheKey(fullName, `contents:${ref}:${clean}`), () =>
    githubRequest<GitHubContentEntry | GitHubContentEntry[]>(
      `/repos/${fullName}/contents/${encodeURI(clean)}?ref=${encodeURIComponent(ref)}`,
      token
    )
  );
}

export interface GitHubCompareFile {
  filename: string;
  previous_filename?: string;
  status: "added" | "removed" | "modified" | "renamed" | "changed" | "copied";
  additions: number;
  deletions: number;
  patch?: string;
}

export interface GitHubCompare {
  status: "ahead" | "behind" | "diverged" | "identical";
  ahead_by: number;
  behind_by: number;
  total_commits: number;
  files?: GitHubCompareFile[];
}

/** Real branch comparison from GitHub. GitHub caps the file list at 300. */
export async function fetchGithubCompare(
  env: Bindings,
  fullName: string,
  base: string,
  head: string,
  token: string | null
): Promise<GitHubCompare> {
  return cached(env, cacheKey(fullName, `compare:${base}...${head}`), () =>
    githubRequest<GitHubCompare>(
      `/repos/${fullName}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
      token
    )
  );
}

/** A real branch merge performed by GitHub, used when a pull request is merged. */
export async function mergeGithubBranches(
  fullName: string,
  base: string,
  head: string,
  message: string,
  token: string | null
): Promise<{ sha: string | null }> {
  let response: Response;
  try {
    response = await fetch(`${GITHUB_API}/repos/${fullName}/merges`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "devtrack",
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ base, head, commit_message: message }),
    });
  } catch {
    throw new GitHubError(502, "github_unreachable", "Cannot reach GitHub. Try again.");
  }

  if (response.status === 204) return { sha: null };
  if (response.ok) {
    const body = (await response.json()) as { sha?: string };
    return { sha: body.sha ?? null };
  }
  if (response.status === 404) {
    throw new GitHubError(404, "github_not_found", "GitHub cannot find this repository or branch.");
  }
  if (response.status === 409) {
    throw new GitHubError(409, "merge_conflict", "GitHub reported a merge conflict on this branch.");
  }
  if (response.status === 403 || response.status === 401) {
    throw new GitHubError(
      403,
      "github_forbidden",
      "GitHub refused the merge. Connect GitHub with a token that can push."
    );
  }
  throw new GitHubError(502, "github_error", `GitHub returned error ${response.status}.`);
}

export async function fetchGithubReadme(
  env: Bindings,
  fullName: string,
  ref: string,
  token: string | null
): Promise<GitHubReadme | null> {
  try {
    return await cached(env, cacheKey(fullName, `readme:${ref}`), () =>
      githubRequest<GitHubReadme>(
        `/repos/${fullName}/readme?ref=${encodeURIComponent(ref)}`,
        token
      )
    );
  } catch (error) {
    if (error instanceof HttpErrorClass && error.status === 404) return null;
    throw error;
  }
}

export { HttpErrorClass as GitHubHttpError };
