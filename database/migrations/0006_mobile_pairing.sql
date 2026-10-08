-- Cloud pairing is scoped to the authenticated owner, never to a client-supplied tenant.
CREATE TABLE mobile_pairing_codes (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL
);
CREATE TABLE mobile_pairing_requests (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  device_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_mobile_pending ON mobile_pairing_requests(user_id, tenant_id, status, expires_at);
CREATE TABLE mobile_credentials (
  device_id TEXT PRIMARY KEY REFERENCES devices(id),
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TEXT NOT NULL
);
CREATE TABLE mobile_pairing_budgets (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  resets_at INTEGER NOT NULL
);
CREATE TABLE tenant_profile_stores (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  payload_json TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  device_id TEXT NOT NULL,
  last_operation_id TEXT
);
CREATE TABLE mobile_sync_receipts (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  operation_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, operation_id)
);
