import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.RB_ACCOUNT_TEST_URL;
if (base && !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) {
  throw new Error('Os testes de escrita só podem executar no Worker local.');
}
const password = 'Local-Account-Test-123!';
async function api(path, token, data, method) {
  const response = await fetch(base + path, {
    method: method || (data === undefined ? 'GET' : 'POST'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  return { status: response.status, data: await response.json() };
}
test('central da conta: identidade, importação e revogação isoladas no D1 local', { skip: !base }, async (t) => {
  const suffix = randomUUID();
  const a = (await api('/api/v1/auth/register', null, { name: 'Conta A', email: 'a-' + suffix + '@example.test', password })).data;
  const b = (await api('/api/v1/auth/register', null, { name: 'Conta B', email: 'b-' + suffix + '@example.test', password })).data;
  assert.ok(a.token && b.token);
  let deviceA;
  await t.test('perfil e assinatura são resolvidos pela sessão', async () => {
    const first = await api('/api/v1/account?user_id=' + b.user.userId, a.token);
    assert.equal(first.status, 200);
    assert.equal(first.data.id, a.user.userId);
    const saved = await api('/api/v1/account/profile', a.token, { userId: b.user.userId, tenantId: b.user.tenantId, name: 'Conta A editada', phone: '11999990000' }, 'PUT');
    assert.equal(saved.status, 200);
    assert.equal((await api('/api/v1/account', b.token)).data.name, 'Conta B');
    assert.equal((await api('/api/v1/account/subscription', a.token)).data.subscription.plan, 'FREE');
  });
  await t.test('dispositivos e sessões não podem ser revogados por outro usuário', async () => {
    deviceA = (await api('/api/v1/account/device', a.token, { installationId: randomUUID(), appVersion: '2.4.36' })).data.deviceId;
    const list = await api('/api/v1/account/devices', a.token);
    assert.equal(list.data.devices.length, 1);
    assert.equal(list.data.sessions[0].current, true);
    assert.equal((await api('/api/v1/account/devices/' + deviceA, b.token, {})).status, 404);
    assert.equal((await api('/api/v1/account/sessions/' + list.data.sessions[0].id, b.token, {})).status, 404);
  });
  await t.test('a importação valida o JSON e grava apenas na base autenticada', async () => {
    assert.equal((await api('/api/v1/import/desktop', a.token, { profileStore: {} })).status, 400);
    const store = { profiles: [{ id: 'test-profile', name: 'Perfil A' }], sharedData: { entries: [] } };
    assert.equal((await api('/api/v1/import/desktop', a.token, { tenantId: b.user.tenantId, format: 'rb-gestao-profiles-v1', profileStore: store })).status, 200);
    assert.equal((await api('/api/v1/records?kind=desktop_backup', a.token)).data.records.length, 1);
    assert.equal((await api('/api/v1/records?kind=desktop_backup', b.token)).data.records.length, 0);
  });
  await t.test('integrações ausentes não confirmam envio ou pagamento', async () => {
    assert.equal((await api('/api/v1/account/verification', a.token, {})).status, 503);
    assert.equal((await api('/api/v1/account/checkout', a.token, { plan: 'PRO', paid: true })).status, 503);
    assert.equal((await api('/api/v1/account', a.token)).data.plan, 'FREE');
  });
  await t.test('encerrar o dispositivo invalida a sessão de acesso', async () => {
    assert.equal((await api('/api/v1/account/devices/' + deviceA, a.token, {})).status, 200);
    assert.equal((await api('/api/v1/account', a.token)).status, 401);
    assert.equal((await api('/api/v1/account', b.token)).status, 200);
  });
});
