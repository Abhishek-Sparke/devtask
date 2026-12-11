-- Migration 0003: issues, labels, milestones, comments, pull requests, reviews,
-- review comments and notification rows. Phase 3 of DevTrack.

PRAGMA foreign_keys = ON;

CREATE TABLE labels (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL REFERENCES repositories (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- Six hex digits without a leading #.
  color TEXT NOT NULL DEFAULT '8b5cf6',
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (repository_id, name)
);

CREATE INDEX idx_labels_repository ON labels (repository_id, name);

CREATE TABLE milestones (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL REFERENCES repositories (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  due_date TEXT,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (repository_id, title)
);

CREATE INDEX idx_milestones_repository ON milestones (repository_id, state);

CREATE TABLE issues (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL REFERENCES repositories (id) ON DELETE CASCADE,
  -- Per-repository number, shown as #12.
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  author_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  milestone_id TEXT REFERENCES milestones (id) ON DELETE SET NULL,
  closed_at TEXT,
  closed_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (repository_id, number)
);

CREATE INDEX idx_issues_repository_state ON issues (repository_id, state, updated_at DESC);
CREATE INDEX idx_issues_author ON issues (author_user_id, updated_at DESC);
CREATE INDEX idx_issues_milestone ON issues (milestone_id);

CREATE TABLE issue_labels (
  issue_id TEXT NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
  label_id TEXT NOT NULL REFERENCES labels (id) ON DELETE CASCADE,
  PRIMARY KEY (issue_id, label_id)
);

CREATE INDEX idx_issue_labels_label ON issue_labels (label_id);

CREATE TABLE issue_assignees (
  issue_id TEXT NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (issue_id, user_id)
);

CREATE INDEX idx_issue_assignees_user ON issue_assignees (user_id);

CREATE TABLE issue_comments (
  id TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
  author_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_issue_comments_issue ON issue_comments (issue_id, created_at);

CREATE TABLE pull_requests (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL REFERENCES repositories (id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed', 'merged')),
  is_draft INTEGER NOT NULL DEFAULT 0,
  author_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  base_branch TEXT NOT NULL,
  head_branch TEXT NOT NULL,
  merged_at TEXT,
  merged_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  merge_commit_sha TEXT,
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (repository_id, number)
);

CREATE INDEX idx_pull_requests_repository ON pull_requests (repository_id, state, updated_at DESC);
CREATE INDEX idx_pull_requests_author ON pull_requests (author_user_id, updated_at DESC);

CREATE TABLE pull_request_reviews (
  id TEXT PRIMARY KEY,
  pull_request_id TEXT NOT NULL REFERENCES pull_requests (id) ON DELETE CASCADE,
  reviewer_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'approved', 'changes_requested', 'commented')),
  body TEXT,
  requested_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  requested_at TEXT NOT NULL DEFAULT (datetime('now')),
  submitted_at TEXT,
  UNIQUE (pull_request_id, reviewer_user_id)
);

CREATE INDEX idx_pull_reviews_reviewer ON pull_request_reviews (reviewer_user_id, state);

CREATE TABLE pull_request_comments (
  id TEXT PRIMARY KEY,
  pull_request_id TEXT NOT NULL REFERENCES pull_requests (id) ON DELETE CASCADE,
  author_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  -- File path and line for a file-level thread; both null for a general comment.
  path TEXT,
  line INTEGER,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_pull_comments_pull ON pull_request_comments (pull_request_id, created_at);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  repository_id TEXT REFERENCES repositories (id) ON DELETE CASCADE,
  issue_id TEXT REFERENCES issues (id) ON DELETE CASCADE,
  pull_request_id TEXT REFERENCES pull_requests (id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_notifications_user ON notifications (user_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications (user_id) WHERE read_at IS NULL;

-- Give every existing repository the same starter labels that new repositories
-- receive from the API.
INSERT INTO labels (id, repository_id, name, color, description)
SELECT 'lbl_' || lower(hex(randomblob(12))), r.id, 'bug', 'ef4444', 'Something is not working.'
FROM repositories r;

INSERT INTO labels (id, repository_id, name, color, description)
SELECT 'lbl_' || lower(hex(randomblob(12))), r.id, 'enhancement', '8b5cf6', 'A new feature or improvement.'
FROM repositories r;

INSERT INTO labels (id, repository_id, name, color, description)
SELECT 'lbl_' || lower(hex(randomblob(12))), r.id, 'documentation', '0ea5e9', 'Docs and examples.'
FROM repositories r;

INSERT INTO labels (id, repository_id, name, color, description)
SELECT 'lbl_' || lower(hex(randomblob(12))), r.id, 'good first issue', '22c55e', 'A small task for a new contributor.'
FROM repositories r;
