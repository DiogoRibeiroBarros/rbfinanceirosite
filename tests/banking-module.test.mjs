import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const source = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('módulo de integrações bancárias foi removido do runtime', () => {
  const worker = source('src/index.ts');
  const app = source('public/app-clone/app.js');
  const page = source('public/app-clone/index.html');

  assert.equal(fs.existsSync(path.join(root, 'src/banking.ts')), false);
  assert.equal(fs.existsSync(path.join(root, 'public/app-clone/banking.js')), false);
  assert.doesNotMatch(worker, /bankingRoutes|\.\/banking/);
  assert.doesNotMatch(page, /banking\.js/);
  assert.doesNotMatch(app, /RBBanking|rb-banking-render|Open Finance|DDA/);
});

test('migração histórica permanece arquivada para evitar perda de dados', () => {
  const migration = source('database/migrations/0011_banking_integrations.sql');
  assert.match(migration, /CREATE TABLE IF NOT EXISTS bank_connections/);
  assert.match(migration, /tenant_id TEXT NOT NULL REFERENCES tenants/);
});
