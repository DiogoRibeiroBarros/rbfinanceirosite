import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const migration = fs.readFileSync(path.join(root, 'database/migrations/0011_banking_integrations.sql'), 'utf8');
const api = fs.readFileSync(path.join(root, 'src/banking.ts'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app-clone/app.js'), 'utf8');
const page = fs.readFileSync(path.join(root, 'public/app-clone/index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'public/app-clone/banking.js'), 'utf8');

test('módulo bancário possui persistência tenant-scoped para Open Finance, DDA e pagamentos', () => {
  for (const table of ['bank_providers', 'bank_connections', 'bank_consents', 'bank_accounts', 'dda_bills', 'bank_sync_jobs', 'bank_audit_logs', 'bank_payment_requests']) assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  assert.match(migration, /idx_dda_bills_tenant_due/);
  assert.match(migration, /tenant_id TEXT NOT NULL REFERENCES tenants/);
});

test('rotas bancárias exigem tenant e não executam pagamentos sem provedor homologado', () => {
  assert.match(api, /requireTenant\(request, env\)/);
  assert.match(api, /requireAdmin\(request, env\)/);
  assert.match(api, /api\/v1\/admin\/banking/);
  assert.match(api, /WHERE id=\? AND tenant_id=\?/);
  assert.match(api, /provider_adapter_pending/);
  assert.match(api, /payment_provider_not_configured/);
  assert.match(api, /integrationType === 'dda'/);
});

test('interface do módulo fica integrada ao app e oferece Open Finance, conexões, consentimentos e histórico', () => {
  assert.match(app, /id: 'banking'/);
  assert.match(app, /root\.RBBanking\.render/);
  assert.match(app, /banking:'Integrações bancárias'/);
  assert.match(app, /rb-banking-render/);
  assert.match(page, /<script src="banking\.js"><\/script>/);
  assert.match(ui, /renderSettings/);
  assert.doesNotMatch(ui, /\['settings','Configurações'\]/);
  for (const action of ['banking-connect', 'banking-sync-all', 'banking-revoke-consent']) assert.match(ui, new RegExp(action));
  assert.doesNotMatch(ui, /DDA|dda|Boletos/);
  assert.doesNotMatch(app, /settingsTab='dda'/);
});
