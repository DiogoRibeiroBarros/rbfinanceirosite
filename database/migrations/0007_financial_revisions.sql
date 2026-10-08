-- Keep the prior snapshot before replacing a base. No retention deletion.
CREATE TABLE tenant_profile_revisions (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  version INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  device_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, version)
);
INSERT OR IGNORE INTO tenant_profile_revisions (tenant_id,version,payload_json,saved_at,device_id)
SELECT tenant_id,version,payload_json,updated_at,device_id FROM tenant_profile_stores WHERE payload_json IS NOT NULL;
