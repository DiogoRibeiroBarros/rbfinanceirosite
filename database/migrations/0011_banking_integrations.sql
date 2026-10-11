-- Banking integrations are separate from the local financial profile store.
-- All rows are tenant-scoped and external secrets/tokens are never stored here.
CREATE TABLE IF NOT EXISTS bank_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('open_finance','dda','payment','mock')),
  environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox','production')),
  enabled INTEGER NOT NULL DEFAULT 0,
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'not_configured' CHECK (status IN ('not_configured','sandbox','homologated','active','disabled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_connections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  provider_id TEXT NOT NULL REFERENCES bank_providers(id),
  institution_id TEXT NOT NULL,
  external_connection_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending_consent' CHECK (status IN ('pending_consent','active','expired','revoked','error','disconnected')),
  last_sync_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, provider_id, external_connection_id)
);

CREATE TABLE IF NOT EXISTS bank_consents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  connection_id TEXT NOT NULL REFERENCES bank_connections(id),
  external_consent_id TEXT,
  permissions_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','expired','revoked','rejected')),
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  connection_id TEXT NOT NULL REFERENCES bank_connections(id),
  external_account_id TEXT NOT NULL,
  institution_name TEXT NOT NULL,
  account_type TEXT NOT NULL DEFAULT 'checking',
  account_identifier_masked TEXT,
  currency TEXT NOT NULL DEFAULT 'BRL',
  linked_financial_account_id TEXT,
  balance_cents INTEGER,
  last_sync_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (connection_id, external_account_id)
);

CREATE TABLE IF NOT EXISTS dda_bills (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  provider_id TEXT NOT NULL REFERENCES bank_providers(id),
  external_bill_id TEXT NOT NULL,
  payer_document_hash TEXT,
  beneficiary_name TEXT NOT NULL,
  beneficiary_document_enc TEXT,
  payer_name TEXT,
  payer_document_masked TEXT,
  bank_name TEXT,
  digitable_line_enc TEXT,
  digitable_line_masked TEXT,
  barcode_enc TEXT,
  barcode_masked TEXT,
  nosso_numero TEXT,
  issue_date TEXT,
  due_date TEXT NOT NULL,
  original_amount_cents INTEGER NOT NULL,
  updated_amount_cents INTEGER,
  interest_cents INTEGER,
  fine_cents INTEGER,
  discount_cents INTEGER,
  provider_status TEXT NOT NULL DEFAULT 'unknown',
  internal_status TEXT NOT NULL DEFAULT 'open' CHECK (internal_status IN ('open','imported','linked','ignored','paid_confirmed','cancelled')),
  financial_entry_id TEXT,
  last_seen_at TEXT NOT NULL,
  source_label TEXT NOT NULL DEFAULT 'DDA',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, provider_id, external_bill_id)
);

CREATE TABLE IF NOT EXISTS bank_sync_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  connection_id TEXT,
  provider_id TEXT REFERENCES bank_providers(id),
  job_type TEXT NOT NULL CHECK (job_type IN ('connections','accounts','transactions','dda','reconciliation')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','blocked')),
  started_at TEXT,
  finished_at TEXT,
  error_code TEXT,
  error_message TEXT,
  records_processed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata_sanitized TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_payment_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  bill_id TEXT REFERENCES dda_bills(id),
  provider_id TEXT REFERENCES bank_providers(id),
  external_payment_id TEXT,
  idempotency_key TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'disabled' CHECK (status IN ('disabled','pending_authorization','authorized','processing','confirmed','rejected','failed')),
  authorized_at TEXT,
  confirmed_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_bank_providers_enabled ON bank_providers(enabled, type);
CREATE INDEX IF NOT EXISTS idx_bank_connections_tenant ON bank_connections(tenant_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_bank_connections_user ON bank_connections(user_id, status);
CREATE INDEX IF NOT EXISTS idx_bank_consents_tenant ON bank_consents(tenant_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_bank_accounts_tenant ON bank_accounts(tenant_id, connection_id);
CREATE INDEX IF NOT EXISTS idx_dda_bills_tenant_due ON dda_bills(tenant_id, internal_status, due_date);
CREATE INDEX IF NOT EXISTS idx_dda_bills_external ON dda_bills(provider_id, external_bill_id);
CREATE INDEX IF NOT EXISTS idx_bank_sync_jobs_tenant ON bank_sync_jobs(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_bank_audit_tenant ON bank_audit_logs(tenant_id, created_at);

-- The mock is intentionally disabled. It is available only when an explicit
-- BANKING_MOCK_ENABLED deployment flag is enabled for development/testing.
INSERT OR IGNORE INTO bank_providers (id,name,type,environment,enabled,capabilities_json,status,created_at,updated_at)
VALUES ('mock-development','Mock de desenvolvimento','mock','sandbox',0,'{"supportsAccounts":true,"supportsBalances":true,"supportsTransactions":true,"supportsDDA":true,"supportsBillPayments":false,"supportsWebhooks":false,"supportsConsentRevocation":true}','disabled',datetime('now'),datetime('now'));
