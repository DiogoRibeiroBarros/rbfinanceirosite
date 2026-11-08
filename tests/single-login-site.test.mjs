import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const gestao = readFileSync(new URL('../public/gestao.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app-clone/app.js', import.meta.url), 'utf8');
const accountService = readFileSync(new URL('../public/app-clone/web-account-service.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../database/migrations/0013_tenant_identity_access.sql', import.meta.url), 'utf8');

test('login do Gestão usa somente e-mail e senha e não é enviado pelo preenchimento automático', () => {
  assert.match(gestao, /id="email" name="email" type="email" autocomplete="username" value="" required/);
  assert.match(gestao, /id="password"[^>]*type="password"[^>]*autocomplete="current-password"/);
  assert.match(gestao, /form\.onsubmit=async e=>\{e\.preventDefault\(\)/);
  assert.doesNotMatch(gestao, /email\.on(?:input|change)|password\.on(?:input|change)/);
});

test('perfis financeiros não abrem uma segunda autenticação', () => {
  const lockStart = app.match(/function lockActiveProfileOnStart\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  const switchProfile = app.match(/function switchProfile\(id\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.doesNotMatch(lockStart, /openLoginScreen\(|requestProfileUnlock\(/);
  assert.doesNotMatch(switchProfile, /requestProfileUnlock\(/);
  assert.match(app, /Perfis financeiros/);
});

test('a migração cria membros explícitos sem atrelar perfis antigos automaticamente', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS tenant_memberships/);
  assert.match(migration, /ALTER TABLE sessions ADD COLUMN last_activity_at/);
  assert.match(migration, /\n  NULL, u\.created_at/);
  assert.doesNotMatch(migration, /FROM\s+user_profiles/i);
});

test('backend protege sessões inativas, membros bloqueados e administração de usuários', () => {
  assert.match(worker, /lastActivity \+ idleTimeoutSeconds \* 1000 <= Date\.now\(\)/);
  assert.match(worker, /\/api\/v1\/auth\/activity/);
  assert.match(worker, /\/api\/v1\/account\/users/);
  assert.match(worker, /UPDATE sessions SET revoked_at=.*user_id=/);
  assert.match(worker, /tenant_memberships/);
});

test('titular tem interface para usuários e segurança; membros comuns não recebem a ação', () => {
  assert.match(accountService, /function manageUsers\(\)/);
  assert.match(accountService, /Permissões por módulo/);
  assert.match(accountService, /\/api\/v1\/account\/security/);
  assert.match(readFileSync(new URL('../public/app-clone/commercial-ui.js', import.meta.url), 'utf8'), /user\.canManageUsers\?'<button class="secondary-btn" data-commercial="users">Gerenciar usuários<\/button>'/);
});
