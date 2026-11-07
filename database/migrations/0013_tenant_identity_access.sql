-- Identidades de acesso são separadas de perfis financeiros legados.
-- Esta migração é somente aditiva: não remove perfis, transações, permissões
-- nem associa perfis sem e-mail a uma identidade automaticamente.
CREATE TABLE IF NOT EXISTS tenant_memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active',
  permissions_json TEXT NOT NULL DEFAULT '{}',
  profile_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(tenant_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_memberships_tenant ON tenant_memberships(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_tenant_memberships_user ON tenant_memberships(user_id, status);

CREATE TABLE IF NOT EXISTS tenant_security (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  idle_timeout_seconds INTEGER NOT NULL DEFAULT 3600,
  updated_at TEXT NOT NULL
);

ALTER TABLE sessions ADD COLUMN last_activity_at TEXT;
UPDATE sessions SET last_activity_at=COALESCE(last_activity_at, created_at) WHERE last_activity_at IS NULL;

INSERT OR IGNORE INTO tenant_memberships (id, tenant_id, user_id, role, status, permissions_json, profile_id, created_at, updated_at)
SELECT 'legacy-membership-' || u.id, u.tenant_id, u.id,
  CASE WHEN u.role IN ('admin','owner') THEN 'owner' ELSE 'user' END,
  CASE WHEN u.status='active' THEN 'active' ELSE 'blocked' END,
  CASE WHEN u.role IN ('admin','owner') THEN '{"all":true}' ELSE '{}' END,
  NULL, u.created_at, u.created_at
FROM users u;

INSERT OR IGNORE INTO tenant_security (tenant_id, idle_timeout_seconds, updated_at)
SELECT id, 3600, created_at FROM tenants;
