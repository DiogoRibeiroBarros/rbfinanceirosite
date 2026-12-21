import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const base = process.env.RB_ACCOUNT_TEST_URL;
if (base && !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Testes administrativos só podem escrever no Worker local.');
const cwd = fileURLToPath(new URL('../', import.meta.url));
const password = 'Admin-Client-Test-123!';
const changedPassword = 'Admin-Client-Test-456!';

function localSql(sql) {
  return JSON.parse(execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'rbfinanceiro-prod', '--local', '--command', sql, '--json'], { cwd, stdio: 'pipe' }).toString());
}
async function api(path, token, data, method) {
  const response = await fetch(base + path, {
    method: method || (data === undefined ? 'GET' : 'POST'),
    headers: { connection: 'close', 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  return { status: response.status, data: await response.json() };
}

test('admin cadastra cliente persistente e o cliente autentica no próprio tenant', { skip: !base }, async (t) => {
  const suffix = randomUUID();
  const admin = (await api('/api/v1/auth/register', null, { name: 'Administrador teste', email: `admin-${suffix}@example.test`, password })).data;
  localSql(`UPDATE users SET role='admin' WHERE id='${admin.user.userId}'`);
  const customerEmail = `cliente-${suffix}@example.test`;
  let customer;

  await t.test('cliente comum não recebe acesso global ao painel', async () => {
    const owner = (await api('/api/v1/auth/register', null, { name: 'Dono comum', email: `owner-${suffix}@example.test`, password })).data;
    assert.equal((await api('/api/v1/admin/clients', owner.token)).status, 403);
  });

  await t.test('cadastro cria tenant, hash e licença VIP', async () => {
    const created = await api('/api/v1/admin/clients', admin.token, { name: 'Cliente novo', email: `  ${customerEmail.toUpperCase()}  `, password, plan: 'VIP', status: 'active' });
    assert.equal(created.status, 201);
    customer = created.data.client;
    assert.equal(customer.email, customerEmail);
    assert.equal(customer.plan, 'VIP');
    assert.equal(customer.planExpiresAt, null);
    assert.notEqual(customer.tenantId, admin.user.tenantId);
    const stored = localSql(`SELECT length(password_hash) AS hashLength,role,status FROM users WHERE id='${customer.id}'`)[0].results[0];
    assert.ok(stored.hashLength > password.length);
    assert.equal(stored.role, 'owner');
    assert.equal(stored.status, 'active');
  });

  await t.test('lista persiste e login aceita e-mail normalizado', async () => {
    const listed = await api('/api/v1/admin/clients', admin.token);
    assert.ok(listed.data.clients.some((item) => item.id === customer.id && item.email === customerEmail));
    const login = await api('/api/v1/auth/login', null, { email: ` ${customerEmail.toUpperCase()} `, password });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.tenantId, customer.tenantId);
  });

  await t.test('edição vazia mantém senha e nova senha revoga a antiga', async () => {
    const kept = await api(`/api/v1/admin/clients/${customer.id}`, admin.token, { name: 'Cliente novo', email: customerEmail, password: '', plan: 'PRO', status: 'active', planExpiresAt: '' }, 'PUT');
    assert.equal(kept.status, 200);
    assert.equal((await api('/api/v1/auth/login', null, { email: customerEmail, password })).status, 200);
    const changed = await api(`/api/v1/admin/clients/${customer.id}`, admin.token, { name: 'Cliente novo', email: customerEmail, password: changedPassword, plan: 'PRO', status: 'active', planExpiresAt: '' }, 'PUT');
    assert.equal(changed.status, 200);
    assert.equal((await api('/api/v1/auth/login', null, { email: customerEmail, password })).status, 401);
    assert.equal((await api('/api/v1/auth/login', null, { email: customerEmail, password: changedPassword })).status, 200);
  });

  await t.test('bloqueio impede login e reativação restaura o acesso', async () => {
    const payload = { name: 'Cliente novo', email: customerEmail, password: '', plan: 'PRO', planExpiresAt: '' };
    assert.equal((await api(`/api/v1/admin/clients/${customer.id}`, admin.token, { ...payload, status: 'blocked' }, 'PUT')).status, 200);
    assert.equal((await api('/api/v1/auth/login', null, { email: customerEmail, password: changedPassword })).status, 401);
    assert.equal((await api(`/api/v1/admin/clients/${customer.id}`, admin.token, { ...payload, status: 'active' }, 'PUT')).status, 200);
    assert.equal((await api('/api/v1/auth/login', null, { email: customerEmail, password: changedPassword })).status, 200);
  });

  await t.test('exclusão remove permanentemente a conta criada, sem permitir excluir o administrador', async () => {
    assert.equal((await api(`/api/v1/admin/clients/${admin.user.userId}`, admin.token, undefined, 'DELETE')).status, 400);
    const removed = await api(`/api/v1/admin/clients/${customer.id}`, admin.token, undefined, 'DELETE');
    assert.equal(removed.status, 200);
    assert.equal((await api('/api/v1/auth/login', null, { email: customerEmail, password: changedPassword })).status, 401);
    assert.equal(localSql(`SELECT status FROM users WHERE id='${customer.id}'`)[0].results[0].status, 'deleted');
  });
});
