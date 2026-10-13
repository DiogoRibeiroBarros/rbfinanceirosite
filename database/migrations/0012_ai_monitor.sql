-- Additive monitoring storage. No financial tables are changed.
CREATE TABLE ai_monitor_config (
  id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0,
  min_severity TEXT NOT NULL DEFAULT 'error', auto_issues INTEGER NOT NULL DEFAULT 0,
  daily_limit INTEGER NOT NULL DEFAULT 1000, retention_days INTEGER NOT NULL DEFAULT 30,
  notifications INTEGER NOT NULL DEFAULT 1, github_enabled INTEGER NOT NULL DEFAULT 1,
  github_token_enc TEXT, updated_at TEXT NOT NULL
);
INSERT INTO ai_monitor_config(id,updated_at) VALUES(1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
CREATE TABLE ai_monitor_errors (
  id TEXT PRIMARY KEY, module TEXT NOT NULL, code TEXT NOT NULL, severity TEXT NOT NULL,
  message TEXT NOT NULL, stack TEXT NOT NULL, occurrences INTEGER NOT NULL DEFAULT 1,
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  issue_number INTEGER, issue_state TEXT, issue_attempt TEXT,
  pr_number INTEGER, pr_state TEXT, pr_sha TEXT, review_state TEXT,
  diagnosis TEXT NOT NULL DEFAULT '', github_synced_at TEXT
);
CREATE INDEX ai_monitor_errors_recent ON ai_monitor_errors(last_seen);
CREATE TABLE ai_monitor_daily (
  day TEXT NOT NULL, error_id TEXT NOT NULL REFERENCES ai_monitor_errors(id) ON DELETE CASCADE,
  total INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(day,error_id)
);
CREATE TABLE ai_monitor_budget(day TEXT PRIMARY KEY,total INTEGER NOT NULL DEFAULT 0);
CREATE TABLE ai_monitor_sender_budget(hour TEXT NOT NULL,sender TEXT NOT NULL,total INTEGER NOT NULL,PRIMARY KEY(hour,sender));
CREATE TABLE ai_monitor_reviews(error_id TEXT NOT NULL,sha TEXT NOT NULL,event TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(error_id,sha,event));
CREATE TABLE ai_monitor_activity (
  id TEXT PRIMARY KEY, error_id TEXT, actor_id TEXT, action TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX ai_monitor_activity_recent ON ai_monitor_activity(created_at);
CREATE TABLE ai_monitor_read (
  user_id TEXT NOT NULL, error_id TEXT NOT NULL REFERENCES ai_monitor_errors(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,error_id)
);
