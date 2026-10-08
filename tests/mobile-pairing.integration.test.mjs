import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const base = process.env.RB_ACCOUNT_TEST_URL;
if (base && !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Testes de pareamento só podem escrever no Worker local.');
const headers = { 'content-type': 'application/json', 'X-RB-Mobile-Client': '2', 'cf-connecting-ip': '2001:db8:' + randomUUID().replaceAll('-', '').slice(0, 12) };
function localSql(sql) {
  execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'rbfinanceiro-prod', '--local', '--command', sql], { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'pipe' });
}
async function api(path, token, data, method, extra = {}) {
  const response = await fetch(base + path, { method: method || (data === undefined ? 'GET' : 'POST'), headers: { ...headers, ...(token ? { authorization: 'Bearer ' + token } : {}), ...extra }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: response.status, headers: response.headers, data: (response.headers.get('content-type') || '').includes('json') ? await response.json() : await response.text() };
}
const store = (label) => ({ profiles: [{ id: 'main', name: label, role: 'admin' }], activeProfileId: 'main', sharedData: { entries: [{ id: 'entry', title: label, amount: 100 }] } });

test('APK v2: pareamento, aprovação, sessão e dados isolados no D1 local', { skip: !base }, async (t) => {
  const suffix = randomUUID();
  const a = (await api('/api/v1/auth/register', null, { name: 'Dono A', email: `mobile-a-${suffix}@example.test`, password: 'Local-Mobile-123!' })).data;
  const b = (await api('/api/v1/auth/register', null, { name: 'Dono B', email: `mobile-b-${suffix}@example.test`, password: 'Local-Mobile-123!' })).data;
  assert.ok(a.token && b.token);
  const identity = (await api('/v2/mobile/identity')).data;
  assert.equal(identity.protocol, 2);
  assert.ok(identity.installationId);
  let pending, paired, cookie, denied, code;
  const operation = (payload, baseVersion, operationId = randomUUID()) => ({ operationId, entityType: 'profile_store', entityId: 'shared', operation: 'UPDATE', payload: { ...payload, cloudTenantId: a.user.tenantId, cloudDeviceId: paired.deviceId }, baseVersion });
  await t.test('código de seis números e link compatível com o APK existente', async () => {
    assert.equal((await api('/api/v1/mobile-access')).status, 401);
    const first = await api('/api/v1/mobile-access/code', a.token, {});
    assert.equal(first.status, 200); code = first.data.pairingCode;
    assert.match(code, /^\d{6}$/);
    assert.equal(first.data.publicUrl, base);
    assert.equal(first.data.approvalRequired, true);
    assert.equal((await api('/api/v1/mobile-access', b.token)).data.pairingCode, null);
    assert.equal((await api('/api/v1/mobile-access?tenantId=' + a.user.tenantId, b.token)).status, 409, 'Outra aba não pode operar com a conta trocada.');
    assert.equal((await api('/v2/mobile/pair/request', null, { code: 'invalid', name: 'Celular' })).status, 401);
    pending = (await api('/v2/mobile/pair/request', null, { code, name: 'S24 teste' })).data;
    assert.equal(pending.installationId, identity.installationId);
    assert.match(pending.requestSecret, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(pending.expiresIn, 300);
    assert.equal((await api('/api/v1/mobile-access', a.token)).data.pendingRequests[0].name, 'S24 teste');
    assert.equal((await api('/api/v1/mobile-access', b.token)).data.pendingRequests.length, 0);
  });
  await t.test('sem aprovação ou com segredo falso não existe acesso', async () => {
    assert.equal((await api('/v2/mobile/pair/complete', null, pending)).data.status, 'pending');
    assert.equal((await api('/v2/mobile/pair/complete', null, { ...pending, requestSecret: 'wrong' })).status, 401);
    assert.equal((await api('/v2/mobile/heartbeat', pending.requestSecret)).status, 401);
    assert.equal((await api('/mobile')).status, 401);
    assert.equal((await api('/api/v1/mobile-access/requests/' + pending.requestId, b.token, { approved: true })).status, 404);
    assert.equal((await api('/api/v1/mobile-access/requests/' + pending.requestId, a.token, { approved: true }, undefined, { origin: 'https://evil.example' })).status, 403);
  });
  await t.test('aprovação e conclusão são idempotentes e registram o celular real', async () => {
    assert.equal((await api('/api/v1/mobile-access/requests/' + pending.requestId, a.token, { approved: true })).status, 200);
    const completed = await Promise.all([api('/v2/mobile/pair/complete', null, pending), api('/v2/mobile/pair/complete', null, pending)]);
    paired = completed[0].data;
    assert.equal(completed[0].status, 200); assert.equal(paired.status, 'paired');
    assert.equal(paired.installationId, identity.installationId);
    assert.match(paired.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(completed[1].data.token, paired.token);
    assert.equal(completed[1].data.deviceId, paired.deviceId);
    assert.equal((await api('/api/v1/account/devices', a.token)).data.devices.length, 1);
    assert.equal((await api('/api/v1/account/devices', b.token)).data.devices.length, 0);
    assert.equal((await api('/v2/mobile/heartbeat', paired.token)).data.ready, true);
    assert.equal((await api('/api/v1/account', paired.token)).status, 401, 'Token do celular não administra a conta.');
  });
  await t.test('sessão HttpOnly abre a interface financeira completa, não o login', async () => {
    const session = await api('/v2/mobile/session', paired.token, {}, undefined, { origin: base });
    assert.equal(session.status, 200);
    assert.match(session.headers.get('set-cookie'), /HttpOnly/);
    cookie = session.headers.get('set-cookie').split(';')[0];
    const page = await api('/mobile', null, undefined, undefined, { cookie });
    assert.equal(page.status, 200);
    assert.match(page.data, /rb-mobile-state/);
    assert.match(page.data, /mobile-client\.js/);
    assert.match(page.data, /src="app\.js"/);
    assert.doesNotMatch(page.data, /web-sync\.js|web-account-service\.js|web-adapter\.js/);
    assert.equal((await api('/api/v1/account', null, undefined, undefined, { cookie })).status, 401);
    assert.equal((await api('/v2/mobile/session', paired.token, {}, undefined, { origin: 'https://evil.example' })).status, 403);
  });
  await t.test('importação do desktop chega ao celular, com versão e tenant corretos', async () => {
    const imported = store('Dados A'); imported.sharedData.notes = '</script><script id="injected-script">alert(1)</script>';
    assert.equal((await api('/api/v1/import/desktop', a.token, { format: 'rb-gestao-profiles-v1', profileStore: imported })).status, 200);
    await api('/api/v1/import/desktop', b.token, { format: 'rb-gestao-profiles-v1', profileStore: store('Dados secretos B') });
    const pulled = await api('/v2/sync/pull?cursor=0&tenantId=' + b.user.tenantId, paired.token);
    assert.equal(pulled.data.changes.length, 1); assert.equal(pulled.data.changes[0].payload.profiles[0].name, 'Dados A');
    assert.equal(pulled.data.changes[0].version, 1);
    const nativeHtml = (await api('/mobile', null, undefined, undefined, { cookie })).data;
    assert.doesNotMatch(nativeHtml, /<script id="injected-script"/);
    assert.match(nativeHtml, /\\u003c\/script>/);
    assert.equal((await api('/v2/sync/pull?cursor=1', paired.token)).data.changes.length, 0);
    assert.equal((await api('/v2/sync/pull?cursor=999', paired.token)).data.changes.length, 1, 'Cursor de um vínculo anterior recebe a base correta.');
    assert.equal((await api('/v2/sync/pull?cursor=-1', paired.token)).status, 400);
  });
  await t.test('sincronização bidirecional: CAS, retries e conflitos não apagam dados', async () => {
    const op = operation(store('Editado no celular'), 1);
    assert.equal((await api('/v2/sync/push', paired.token, { deviceId: 'wrong', operations: [op] })).status, 403);
    const pushed = await api('/v2/sync/push', paired.token, { deviceId: paired.deviceId, tenantId: b.user.tenantId, operations: [op] });
    assert.equal(pushed.data.results[0].status, 'SUCCESS');
    assert.equal((await api('/v2/sync/push', paired.token, { deviceId: paired.deviceId, operations: [op] })).data.results[0].status, 'ALREADY_PROCESSED');
    assert.equal((await api('/api/v1/mobile-access/store', a.token)).data.profileStore.profiles[0].name, 'Editado no celular');
    assert.equal((await api('/api/v1/mobile-access/store', a.token)).data.profileStore.cloudDeviceId, undefined, 'A marca da fila do aparelho não deve contaminar o snapshot compartilhado.');
    assert.equal((await api('/api/v1/mobile-access/store', b.token)).data.profileStore.profiles[0].name, 'Dados secretos B');
    assert.equal((await api('/api/v1/mobile-access/store', b.token, { tenantId: a.user.tenantId, operationId: randomUUID(), baseVersion: 1, profileStore: store('Base A errada') }, 'PUT')).status, 409);
    const changed = await api('/api/v1/mobile-access/store', a.token, { operationId: randomUUID(), baseVersion: 2, profileStore: store('Editado no site') }, 'PUT');
    assert.equal(changed.status, 200); assert.equal(changed.data.version, 3);
    const stale = await api('/v2/sync/push', paired.token, { deviceId: paired.deviceId, operations: [operation(store('Rascunho antigo'), 2)] });
    assert.equal(stale.data.results[0].status, 'CONFLICT');
    assert.equal((await api('/v2/sync/pull?cursor=2', paired.token)).data.changes[0].payload.profiles[0].name, 'Editado no site');
    const racers = await Promise.all(['Concorrente 1', 'Concorrente 2'].map(name => api('/api/v1/mobile-access/store', a.token, { operationId: randomUUID(), baseVersion: 3, profileStore: store(name) }, 'PUT')));
    assert.deepEqual(racers.map(x => x.status).sort(), [200, 409]);
    assert.equal((await api('/api/v1/mobile-access/store', a.token)).data.version, 4);
    const invalid = await api('/v2/sync/push', paired.token, { deviceId: paired.deviceId, operations: [{ ...operation({}, 4), entityType: 'users' }] });
    assert.equal(invalid.data.results[0].status, 'REJECTED');
    assert.equal((await api('/api/v1/mobile-access/store', a.token, { operationId: randomUUID(), baseVersion: 4, profileStore: {} }, 'PUT')).status, 400);
    for (const payload of [store('Fila antiga do desktop'), { ...store('Fila de outra conta'), cloudTenantId: b.user.tenantId, cloudDeviceId: paired.deviceId }, { ...store('Fila de outro vínculo'), cloudTenantId: a.user.tenantId, cloudDeviceId: 'old-device' }]) {
      const op = { ...operation(payload, 4), payload };
      assert.equal((await api('/v2/sync/push', paired.token, { deviceId: paired.deviceId, operations: [op] })).data.results[0].status, 'REJECTED');
    }
    assert.equal((await api('/api/v1/mobile-access/store', a.token)).data.version, 4);
  });
  await t.test('parcelamento com juros e pagamento sincronizam entre site e celular', async () => {
    const module = { exports: {} };
    new Script(readFileSync(new URL('../public/app-clone/app.js', import.meta.url), 'utf8')).runInNewContext({ module, console });
    const core = module.exports, state = core.defaultState();
    state.cards = [{ id: 'card', name: 'Cartão', limit: 5000 }];
    state.bankAccounts = [{ id: 'bank', name: 'Conta', initialBalanceCents: 200000 }];
    state.cardTransactions = [{ id: 'purchase', cardId: 'card', amount: 1000, date: '10/02/2026', installments: 1, billingMonthOffset: 0 }];
    const financed = core.applyInvoiceOperation(state, 'card', '2026-02', { mode: 'Parcelamento', amount: 1000, installments: 3, interestPercent: 10, date: '20/02/2026' });
    const webStore = { ...store('Conta com fatura'), sharedData: financed };
    const current = (await api('/api/v1/mobile-access/store', a.token)).data;
    const saved = await api('/api/v1/mobile-access/store', a.token, { operationId: randomUUID(), baseVersion: current.version, profileStore: webStore }, 'PUT');
    assert.equal(saved.status, 200);
    const pulled = (await api('/v2/sync/pull?cursor=0', paired.token)).data.changes[0];
    assert.equal(core.accountFinancials(pulled.payload.sharedData, 'bank').balance, 200000);
    assert.equal(core.cardSummary(pulled.payload.sharedData, '2026-03').openTotal, 366.66);
    const paid = core.applyInvoiceOperation(pulled.payload.sharedData, 'card', '2026-03', { mode: 'Integral', amount: 366.66, bankAccountId: 'bank', date: '20/03/2026' });
    const pushed = await api('/v2/sync/push', paired.token, { deviceId: paired.deviceId, operations: [operation({ ...pulled.payload, sharedData: paid }, pulled.version)] });
    assert.equal(pushed.data.results[0].status, 'SUCCESS');
    const received = (await api('/api/v1/mobile-access/store', a.token)).data.profileStore.sharedData;
    assert.equal(core.accountFinancials(received, 'bank').balance, 163334);
    assert.equal(core.cardSummary(received, '2026-03').openTotal, 0);
    assert.equal(core.cardSummary(received, '2026-04').openTotal, 366.66);
    assert.equal((await api('/api/v1/mobile-access/store', b.token)).data.profileStore.profiles[0].name, 'Dados secretos B');
  });
  await t.test('negação, troca de código e bloqueio funcionam sem misturar contas', async () => {
    denied = (await api('/v2/mobile/pair/request', null, { code, name: 'Não autorizado' })).data;
    assert.equal((await api('/api/v1/mobile-access/requests/' + denied.requestId, a.token, { approved: false })).status, 200);
    assert.equal((await api('/v2/mobile/pair/complete', null, denied)).status, 403);
    const rotated = await api('/api/v1/mobile-access/code', a.token, {});
    assert.notEqual(rotated.data.pairingCode, code);
    assert.equal((await api('/v2/mobile/pair/request', null, { code, name: 'Código antigo' })).status, 401);
    assert.equal((await api('/v2/mobile/heartbeat', paired.token)).status, 200, 'Trocar código não desconecta aparelhos aprovados.');
    assert.equal((await api('/api/v1/mobile-access/devices/' + paired.deviceId, b.token, { status: 'blocked' })).status, 404);
    assert.equal((await api('/api/v1/mobile-access/devices/' + paired.deviceId, a.token, { status: 'inactive' })).status, 200);
    assert.equal((await api('/v2/mobile/heartbeat', paired.token)).status, 401);
    await api('/api/v1/mobile-access/devices/' + paired.deviceId, a.token, { status: 'active' });
    assert.equal((await api('/v2/mobile/heartbeat', paired.token)).status, 200);
    await api('/api/v1/mobile-access/devices/' + paired.deviceId, a.token, { status: 'blocked' });
    assert.equal((await api('/mobile', null, undefined, undefined, { cookie })).status, 401);
    assert.equal((await api('/v2/sync/pull', paired.token)).status, 401);
    await api('/api/v1/mobile-access/devices/' + paired.deviceId, a.token, { status: 'active' });
    await api('/api/v1/account/devices/' + paired.deviceId, a.token, {});
    assert.equal((await api('/v2/mobile/heartbeat', paired.token)).status, 401);
  });
  await t.test('tentativas são limitadas, corpos inválidos rejeitados e APIs não viram HTML', async () => {
    const responses = [];
    for (let i = 0; i < 22; i++) responses.push(await api('/v2/mobile/pair/request', null, { code: 'invalid' }, undefined, { 'cf-connecting-ip': headers['cf-connecting-ip'] + ':44' }));
    assert.ok(responses.some(r => r.status === 429));
    assert.ok(Number(responses.at(-1).headers.get('retry-after')) > 0);
    assert.equal((await api('/v2/not-found')).status, 404);
    assert.equal((await api('/v2/mobile/pair/request', null, { code, name: 'a'.repeat(5000) })).status, 413);
    const malformed = await fetch(base + '/v2/mobile/pair/request', { method: 'POST', headers, body: '{invalid' });
    assert.equal(malformed.status, 400);
    assert.equal((await api('/v2/mobile/pair/request', null, { code }, undefined, { 'content-type': 'text/plain' })).status, 415);
  });
  await t.test('expiração e função de operador são verificadas no servidor', async () => {
    assert.match(a.user.userId, /^[a-f0-9-]{36}$/);
    assert.match(denied.requestId, /^[A-Za-z0-9_-]{43}$/);
    localSql(`UPDATE mobile_pairing_codes SET expires_at='2000-01-01T00:00:00.000Z' WHERE user_id='${a.user.userId}'; UPDATE mobile_pairing_requests SET expires_at='2000-01-01T00:00:00.000Z' WHERE id='${denied.requestId}';`);
    assert.equal((await api('/api/v1/mobile-access', a.token)).data.pairingCode, null);
    assert.equal((await api('/v2/mobile/pair/complete', null, denied)).status, 401);
    assert.match(b.user.userId, /^[a-f0-9-]{36}$/);
    localSql(`UPDATE users SET role='operator' WHERE id='${b.user.userId}'`);
    assert.equal((await api('/api/v1/mobile-access/code', b.token, {})).status, 403);
    assert.equal((await api('/api/v1/mobile-access/requests/' + pending.requestId, b.token, { approved: true })).status, 403);
  });
});
