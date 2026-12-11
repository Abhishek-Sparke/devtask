-- Migration 0002: branches, commits, native file content, GitHub integration
-- and webhook delivery records. Phase 2 of DevTrack.

PRAGMA foreign_keys = ON;

CREATE TABLE branches (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL REFERENCES repositories (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  head_sha TEXT,
  is_protected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (repository_id, name)
);

CREATE INDEX idx_branches_repository ON branches (repository_id, name);

CREATE TABLE commits (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL REFERENCES repositories (id) ON DELETE CASCADE,
  sha TEXT NOT NULL,
  branch_name TEXT,
  message TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_email TEXT,
  author_login TEXT,
  author_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  committed_at TEXT NOT NULL,
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  files_changed INTEGER NOT NULL DEFAULT 0,
  html_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (repository_id, sha)
);

CREATE INDEX idx_commits_repository_time ON commits (repository_id, committed_at DESC);

-- File content for repositories created on DevTrack. GitHub imports are read
-- from the GitHub API instead, so their content is not copied into D1.
CREATE TABLE repository_files (
  repository_id TEXT NOT NULL REFERENCES repositories (id) ON DELETE CASCADE,
  branch_name TEXT NOT NULL DEFAULT 'main',
  path TEXT NOT NULL,
  content TEXT,
  size INTEGER NOT NULL DEFAULT 0,
  sha TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (repository_id, branch_name, path)
);

CREATE TABLE github_integrations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  github_user_id TEXT NOT NULL,
  github_login TEXT NOT NULL,
  -- AES-GCM ciphertext. The key lives in the TOKEN_ENCRYPTION_KEY secret.
  access_token TEXT NOT NULL,
  scopes TEXT,
  token_type TEXT,
  connected_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_synced_at TEXT
);

CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY,
  delivery_id TEXT,
  event TEXT NOT NULL,
  action TEXT,
  repository_id TEXT REFERENCES repositories (id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processed', 'ignored', 'failed')),
  payload TEXT NOT NULL,
  error TEXT,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT
);

CREATE INDEX idx_webhook_events_received ON webhook_events (received_at DESC);
CREATE UNIQUE INDEX idx_webhook_events_delivery
  ON webhook_events (delivery_id) WHERE delivery_id IS NOT NULL;
