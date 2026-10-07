CREATE INDEX IF NOT EXISTS idx_records_tenant_kind ON financial_records(tenant_id, kind);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_events(tenant_id, created_at);
