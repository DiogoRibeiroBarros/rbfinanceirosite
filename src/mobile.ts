import type { Env, TenantContext } from './index';
import { profileFinancialCount, validateProfileStoreMutation } from './profile-permissions';

// Stable, public service identity expected by the existing APK's v2 protocol.
// Authorization and financial data are always resolved separately from credentials.
const installationId = 'rbfinanceirosite-cloud-v2';
const deviceLifetime = 180 * 86400;
type Context = Pick<TenantContext, 'userId' | 'tenantId'>;
type Device = Context & { deviceId: string; name: string };
type Store = { payload_json: string | null; version: number; updated_at: string; device_id: string };
type Pending = { id: string; secret_hash: string; tenant_id: string; user_id: string; name: string; status: string; device_id: string; expires_at: string };
const now = () => new Date().toISOString();
const hash = async (value: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(x => x.toString(16).padStart(2, '0')).join('');
const randomSecret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const json = (value: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), microphone=(), geolocation=()', ...extra } });
function fail(message: string, status = 400, reason = 'request_failed'): never { throw json({ ok: false, error: message, message, reason }, status); }
function sameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if ((origin && origin !== new URL(request.url).origin) || (site && !['same-origin', 'none'].includes(site))) fail('Origem não autorizada.', 403, 'origin_denied');
}
async function input(request: Request, limit = 4096): Promise<Record<string, unknown>> {
  sameOrigin(request); // Native APK requests have no Origin; browser mutations must be same-origin.
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) fail('Use JSON.', 415);
  const reader = request.body?.getReader(); let size = 0; const parts: Uint8Array[] = [];
  if (reader) { while (true) { const item = await reader.read(); if (item.done) break; size += item.value.byteLength; if (size > limit) { await reader.cancel(); fail('Solicitação muito grande.', 413); } parts.push(item.value); } }
  const bytes = new Uint8Array(size); let offset = 0; for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  try { const parsed = JSON.parse(new TextDecoder().decode(bytes) || '{}'); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail('JSON inválido.'); return parsed; } catch (error) { if (error instanceof Response) throw error; fail('JSON inválido.'); }
}
export function validStore(value: unknown): value is Record<string, unknown> {
  const store = value as Record<string, unknown> | null;
  return !!store && typeof store === 'object' && Array.isArray(store.profiles) && store.profiles.length > 0 && !!store.sharedData && typeof store.sharedData === 'object' && !Array.isArray(store.sharedData);
}
function financialCount(value: Record<string, unknown>): number {
  return profileFinancialCount(value);
}
type PlanPolicy = { permissions: Record<string, unknown>; limits: Record<string, unknown> };
async function planPolicy(env: Env, tenantId: string): Promise<PlanPolicy | null> {
  const row = await env.DB.prepare("SELECT p.permissions_json,p.limits_json FROM users u JOIN plan_catalog p ON p.code=u.plan AND p.active=1 WHERE u.tenant_id=? AND u.status='active' LIMIT 1").bind(tenantId).first<{ permissions_json: string; limits_json: string }>();
  if (!row) return null;
  try {
    const permissions = JSON.parse(row.permissions_json || '{}');
    const limits = JSON.parse(row.limits_json || '{}');
    return { permissions: permissions && typeof permissions === 'object' ? permissions : {}, limits: limits && typeof limits === 'object' ? limits : {} };
  } catch { return null; }
}
function collectionCount(value: Record<string, unknown>, keys: string[]): number {
  const sources: Array<Record<string,unknown>|undefined> = String(value.version||'').startsWith('3.') && Array.isArray(value.profiles)
    ? value.profiles.map(profile => profile && typeof profile === 'object' ? (profile as Record<string,unknown>).data as Record<string,unknown> : undefined)
    : [value.sharedData as Record<string,unknown>];
  return sources.reduce((grandTotal,source)=>{const home=source?.homeExpenses as Record<string,unknown>|undefined;return grandTotal+keys.reduce((total,key)=>{const target=['residents','bills','residentDebts'].includes(key)?home:source;return total+(target&&Array.isArray(target[key])?target[key].length:0);},0);},0);
}
function enforcePlanPolicy(policy: PlanPolicy | null, before: Record<string, unknown> | null, after: Record<string, unknown>): string | null {
  if (!policy) return 'O plano da conta não está configurado. A alteração foi preservada localmente.';
  const groups: Record<string, string[]> = { entries: ['entries', 'bankTransactions', 'invoicePayments', 'salaryRecords', 'bills', 'residentDebts'], accounts: ['bankAccounts'], cards: ['cards', 'cardTransactions'], loans: ['loans'], subscriptions: ['subscriptions'], investments: ['investments', 'investmentMovements'], savings: ['savingsBoxes', 'savingsMovements'], residents: ['residents'] };
  for (const [feature, keys] of Object.entries(groups)) {
    const next = collectionCount(after, keys), previous = before ? collectionCount(before, keys) : 0;
    if (next <= previous) continue;
    const allowed = policy.permissions.all === true || policy.permissions[feature] === true;
    if (!allowed) return `O plano atual não permite o recurso ${feature}. Faça upgrade para continuar.`;
    const limit = Number(policy.limits[feature]);
    if (Number.isFinite(limit) && limit >= 0 && next > limit) return `O limite do plano para ${feature} foi atingido.`;
  }
  return null;
}
function revision(env: Env, tenantId: string, version?: number) {
  return env.DB.prepare('INSERT OR IGNORE INTO tenant_profile_revisions (tenant_id,version,payload_json,saved_at,device_id) SELECT tenant_id,version,payload_json,updated_at,device_id FROM tenant_profile_stores WHERE tenant_id=? AND payload_json IS NOT NULL' + (version === undefined ? '' : ' AND version=?')).bind(...(version === undefined ? [tenantId] : [tenantId,version]));
}
async function readStore(env: Env, tenantId: string): Promise<Store> {
  let store = await env.DB.prepare('SELECT * FROM tenant_profile_stores WHERE tenant_id=?').bind(tenantId).first<Store>();
  if (!store) {
    const legacy = await env.DB.prepare("SELECT payload_json FROM financial_records WHERE tenant_id=? AND kind IN ('profile_store','desktop_backup') ORDER BY updated_at DESC LIMIT 1").bind(tenantId).first<{ payload_json: string }>();
    let payload: string | null = null; try { if (legacy && validStore(JSON.parse(legacy.payload_json))) payload = legacy.payload_json; } catch { /* Preserve malformed legacy records; don't import them. */ }
    await env.DB.prepare('INSERT OR IGNORE INTO tenant_profile_stores (tenant_id,payload_json,version,updated_at,device_id) VALUES (?,?,?,?,?)').bind(tenantId, payload, payload ? 1 : 0, now(), 'site').run();
    store = await env.DB.prepare('SELECT * FROM tenant_profile_stores WHERE tenant_id=?').bind(tenantId).first<Store>();
  }
  return store!;
}
export async function importMobileStore(env: Env, tenantId: string, payload: unknown, legacy: D1PreparedStatement) {
  if (!validStore(payload)) fail('Base financeira inválida.');
  if (new TextEncoder().encode(JSON.stringify(payload)).byteLength > 900000) fail('A base excede 900 KB. Nenhum dado foi importado.', 413);
  const current = await readStore(env, tenantId);
  let previousSnapshot: Record<string, unknown> | null = null;
  try { previousSnapshot = current.payload_json ? JSON.parse(current.payload_json) as Record<string, unknown> : null; } catch { previousSnapshot = null; }
  const policyError = enforcePlanPolicy(await planPolicy(env, tenantId), previousSnapshot, payload as Record<string, unknown>);
  if (policyError) fail(policyError, 403, 'plan_restricted');
  if (current.payload_json && financialCount(JSON.parse(current.payload_json)) > 0 && financialCount(payload) === 0) fail('Uma base vazia não pode substituir seus dados. A base anterior foi preservada.', 409, 'data_protected');
  await env.DB.batch([revision(env, tenantId), legacy, env.DB.prepare("INSERT INTO tenant_profile_stores (tenant_id,payload_json,version,updated_at,device_id) VALUES (?,?,1,?,'site') ON CONFLICT(tenant_id) DO UPDATE SET payload_json=excluded.payload_json,version=tenant_profile_stores.version+1,updated_at=excluded.updated_at,device_id='site',last_operation_id=NULL").bind(tenantId, JSON.stringify(payload), now())]);
}
async function writeStore(env: Env, tenantId: string, deviceId: string, operation: Record<string, unknown>) {
  const operationId = String(operation.operationId || '');
  if (!/^[A-Za-z0-9_-]{8,150}$/.test(operationId) || operation.entityType !== 'profile_store' || operation.entityId !== 'shared' || !['CREATE', 'UPDATE'].includes(String(operation.operation)) || !validStore(operation.payload) || !Number.isSafeInteger(operation.baseVersion) || Number(operation.baseVersion) < 0) return { operationId, status: 'REJECTED', message: 'Operação de base financeira inválida.' };
  const snapshot = { ...operation.payload };
  if (deviceId !== 'site' && (snapshot.cloudTenantId !== tenantId || snapshot.cloudDeviceId !== deviceId)) return { operationId, status: 'REJECTED', message: 'Alteração de outro vínculo preservada no celular. Abra a base deste vínculo antes de sincronizar.' };
  delete snapshot.cloudTenantId; delete snapshot.cloudDeviceId;
  const payload = JSON.stringify(snapshot);
  if (new TextEncoder().encode(payload).byteLength > 900000) return { operationId, status: 'REJECTED', message: 'A base excede 900 KB.' };
  const before = await readStore(env, tenantId);
  let previousSnapshot: Record<string, unknown> | null = null;
  try { previousSnapshot = before.payload_json ? JSON.parse(before.payload_json) as Record<string, unknown> : null; } catch { previousSnapshot = null; }
  const policyError = enforcePlanPolicy(await planPolicy(env, tenantId), previousSnapshot, snapshot);
  if (policyError) return { operationId, status: 'REJECTED', reason: 'plan_restricted', message: policyError };
  const actorProfileId=String(previousSnapshot?.activeProfileId||snapshot.activeProfileId||'');
  const permissionCheck=validateProfileStoreMutation(previousSnapshot,snapshot,actorProfileId);
  if(!permissionCheck.ok)return {operationId,status:'REJECTED',reason:'profile_permission_denied',message:permissionCheck.message};
  if (before.version === Number(operation.baseVersion) && before.payload_json && financialCount(JSON.parse(before.payload_json)) > 0 && financialCount(snapshot) === 0) return { operationId, status: 'CONFLICT', reason: 'data_protected', serverVersion: before.version, serverData: JSON.parse(before.payload_json), message: 'Uma base vazia não pode substituir seus dados. Reabra a base do servidor; os dados foram preservados.' };
  const version = Number(operation.baseVersion) + 1, timestamp = now();
  // Compare-and-swap + receipt + legacy mirror in a single D1 transaction.
  // Parallel writes cannot silently replace a newer snapshot; retries are idempotent.
  const statements=[
    revision(env, tenantId, Number(operation.baseVersion)),
    env.DB.prepare('UPDATE tenant_profile_stores SET payload_json=?,version=version+1,updated_at=?,device_id=?,last_operation_id=? WHERE tenant_id=? AND version=? AND NOT EXISTS (SELECT 1 FROM mobile_sync_receipts WHERE tenant_id=? AND operation_id=?)').bind(payload, timestamp, deviceId, operationId, tenantId, Number(operation.baseVersion), tenantId, operationId),
    env.DB.prepare('INSERT OR IGNORE INTO mobile_sync_receipts (tenant_id,operation_id,device_id,version) SELECT tenant_id,?,?,version FROM tenant_profile_stores WHERE tenant_id=? AND last_operation_id=? AND version=?').bind(operationId, deviceId, tenantId, operationId, version),
    env.DB.prepare("INSERT INTO financial_records (id,tenant_id,kind,payload_json,created_at,updated_at) SELECT tenant_id||':cloud-profile-store',tenant_id,'profile_store',payload_json,updated_at,updated_at FROM tenant_profile_stores WHERE tenant_id=? AND last_operation_id=? AND version=? ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json,updated_at=excluded.updated_at WHERE financial_records.tenant_id=excluded.tenant_id").bind(tenantId, operationId, version)
  ];
  const results = await env.DB.batch(statements);
  if (results[1].meta.changes) {
    if(permissionCheck.audit.length)await env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),tenantId,null,'profile.store.authorized',JSON.stringify({actorProfileId,changes:permissionCheck.audit.slice(0,100),deviceId,operationId}),timestamp).run();
    return { operationId, status: 'SUCCESS', version, sequence: version };
  }
  const receipt = await env.DB.prepare('SELECT version FROM mobile_sync_receipts WHERE tenant_id=? AND operation_id=?').bind(tenantId, operationId).first<{ version: number }>();
  if (receipt) return { operationId, status: 'ALREADY_PROCESSED', version: receipt.version };
  const current = await readStore(env, tenantId);
  return { operationId, status: 'CONFLICT', serverVersion: current.version, serverData: current.payload_json ? JSON.parse(current.payload_json) : null, message: 'A base foi alterada em outro dispositivo. Seus dados locais foram preservados.' };
}
async function budget(env: Env, key: string, limit: number) {
  const time = Date.now(), resets = time + 15 * 60000;
  const row = await env.DB.prepare('INSERT INTO mobile_pairing_budgets (key,attempts,resets_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN resets_at<=? THEN 1 ELSE attempts+1 END,resets_at=CASE WHEN resets_at<=? THEN excluded.resets_at ELSE resets_at END RETURNING attempts,resets_at').bind(key, resets, time, time).first<{ attempts: number; resets_at: number }>();
  if (row!.attempts > limit) { const retry = Math.max(1, Math.ceil((row!.resets_at - time) / 1000)); throw json({ ok: false, reason: 'rate_limited', message: 'Muitas tentativas. Aguarde antes de tentar novamente.', retryAfter: retry }, 429, { 'retry-after': String(retry) }); }
}
async function status(env: Env, context: Context, origin: string) {
  const timestamp = now();
  const code = await env.DB.prepare('SELECT code,expires_at FROM mobile_pairing_codes WHERE user_id=? AND tenant_id=? AND expires_at>?').bind(context.userId, context.tenantId, timestamp).first<{ code: string; expires_at: string }>();
  const pending = await env.DB.prepare("SELECT id,name,created_at,expires_at FROM mobile_pairing_requests WHERE user_id=? AND tenant_id=? AND status='pending' AND expires_at>? ORDER BY created_at").bind(context.userId, context.tenantId, timestamp).all();
  const devices = await env.DB.prepare("SELECT d.id,d.name,d.last_seen_at,c.status,c.expires_at FROM devices d JOIN mobile_credentials c ON c.device_id=d.id WHERE d.user_id=? AND d.tenant_id=? AND d.revoked_at IS NULL AND c.expires_at>? ORDER BY d.last_seen_at DESC").bind(context.userId, context.tenantId, timestamp).all();
  return { ok: true, tenantId: context.tenantId, publicUrl: origin, pairingCode: code?.code || null, codeExpiresAt: code?.expires_at || null, approvalRequired: true, pendingRequests: pending.results, devices: devices.results };
}
async function authenticatedDevice(request: Request, env: Env): Promise<Device> {
  let token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
  if (!token) token = /(?:^|;\s*)rb_mobile_device=([A-Za-z0-9_-]{43})(?:;|$)/.exec(request.headers.get('cookie') || '')?.[1] || '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) fail('Dispositivo não autorizado.', 401, 'unauthorized');
  const device = await env.DB.prepare("SELECT d.id AS deviceId,d.tenant_id AS tenantId,d.user_id AS userId,d.name FROM mobile_credentials c JOIN devices d ON d.id=c.device_id JOIN users u ON u.id=d.user_id AND u.tenant_id=d.tenant_id JOIN tenants t ON t.id=d.tenant_id WHERE c.token_hash=? AND c.status='active' AND c.expires_at>? AND d.revoked_at IS NULL AND u.status='active' AND t.status='active'").bind(await hash(token), now()).first<Device>();
  if (!device) fail('O acesso deste dispositivo foi encerrado ou bloqueado.', 401, 'unauthorized');
  await env.DB.prepare('UPDATE devices SET last_seen_at=? WHERE id=?').bind(now(), device.deviceId).run();
  return device;
}
export async function mobileRoutes(request: Request, env: Env, requireOwner: (request: Request, env: Env) => Promise<TenantContext>): Promise<Response | null> {
  const url = new URL(request.url), path = url.pathname;
  if (path.startsWith('/api/v1/mobile-access')) {
    const context = await requireOwner(request, env);
    if (!['owner', 'admin'].includes(context.role)) fail('Somente o responsável da conta pode autorizar celulares.', 403);
    const expectedTenant = url.searchParams.get('tenantId');
    if (expectedTenant && expectedTenant !== context.tenantId) fail('A conta autenticada mudou. Reabra o site para acessar a base correta.', 409, 'tenant_mismatch');
    if (path === '/api/v1/mobile-access' && request.method === 'GET') return json(await status(env, context, url.origin));
    if (path === '/api/v1/mobile-access/store' && request.method === 'GET') { const store = await readStore(env, context.tenantId); return json({ tenantId: context.tenantId, profileStore: store.payload_json ? JSON.parse(store.payload_json) : null, version: store.version }); }
    if (path === '/api/v1/mobile-access/store' && request.method === 'PUT') {
      const data = await input(request, 1000000);
      if (data.tenantId && data.tenantId !== context.tenantId) fail('A conta autenticada mudou. Reabra o site.', 409, 'tenant_mismatch');
      const result = await writeStore(env, context.tenantId, 'site', { operationId: data.operationId, entityType: 'profile_store', entityId: 'shared', operation: 'UPDATE', payload: data.profileStore, baseVersion: data.baseVersion });
      return json(result, result.status === 'CONFLICT' ? 409 : result.status === 'REJECTED' ? 400 : 200);
    }
    if (path === '/api/v1/mobile-access/code' && request.method === 'POST') {
      await input(request); await budget(env, 'owner:' + context.userId, 30);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM mobile_pairing_requests WHERE user_id=? AND expires_at<=?').bind(context.userId, now()),
        env.DB.prepare('DELETE FROM mobile_pairing_budgets WHERE resets_at<=?').bind(Date.now())
      ]);
      // Rejection sampling prevents modulo bias; uniqueness separates active accounts.
      for (let attempt = 0; attempt < 10; attempt++) {
        let number: number; do { number = crypto.getRandomValues(new Uint32Array(1))[0]; } while (number >= 4294000000);
        const code = String(number % 1000000).padStart(6, '0');
        const previous = await env.DB.prepare('SELECT code FROM mobile_pairing_codes WHERE user_id=?').bind(context.userId).first<{ code: string }>();
        if (code === previous?.code) continue;
        try { await env.DB.prepare('INSERT INTO mobile_pairing_codes (user_id,tenant_id,code,expires_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET tenant_id=excluded.tenant_id,code=excluded.code,expires_at=excluded.expires_at').bind(context.userId, context.tenantId, code, new Date(Date.now() + 15 * 60000).toISOString()).run(); return json(await status(env, context, url.origin)); } catch (error) { if (!String(error).includes('UNIQUE')) throw error; }
      }
      fail('Não foi possível gerar o código. Tente novamente.', 503);
    }
    const decision = /^\/api\/v1\/mobile-access\/requests\/([^/]+)$/.exec(path);
    if (decision && request.method === 'POST') {
      const data = await input(request); if (typeof data.approved !== 'boolean') fail('Informe aprovar ou negar.');
      const result = await env.DB.prepare("UPDATE mobile_pairing_requests SET status=? WHERE id=? AND user_id=? AND tenant_id=? AND status='pending' AND expires_at>?").bind(data.approved ? 'approved' : 'denied', decision[1], context.userId, context.tenantId, now()).run();
      if (!result.meta.changes) fail('Solicitação não encontrada ou expirada.', 404);
      await env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(), context.tenantId, context.userId, data.approved ? 'mobile.approved' : 'mobile.denied', JSON.stringify({ requestId: decision[1] }), now()).run();
      return json(await status(env, context, url.origin));
    }
    const device = /^\/api\/v1\/mobile-access\/devices\/([^/]+)$/.exec(path);
    if (device && request.method === 'POST') {
      const data = await input(request); if (!['active', 'inactive', 'blocked'].includes(String(data.status))) fail('Estado de dispositivo inválido.');
      const result = await env.DB.prepare('UPDATE mobile_credentials SET status=? WHERE device_id=? AND device_id IN (SELECT id FROM devices WHERE user_id=? AND tenant_id=? AND revoked_at IS NULL)').bind(String(data.status), device[1], context.userId, context.tenantId).run();
      if (!result.meta.changes) fail('Dispositivo não encontrado.', 404);
      return json(await status(env, context, url.origin));
    }
    return json({ error: 'Endpoint não encontrado.' }, 404);
  }
  if (path === '/v2/mobile/identity' && request.method === 'GET') return json({ ok: true, protocol: 2, installationId });
  if (path === '/v2/mobile/pair/request' && request.method === 'POST') {
    const data = await input(request);
    await budget(env, 'ip:' + await hash(request.headers.get('cf-connecting-ip') || 'local'), 20);
    const code = String(data.code || ''); if (!/^\d{6}$/.test(code)) fail('Código inválido ou expirado. Confira o código no site.', 401, 'invalid_code');
    const owner = await env.DB.prepare("SELECT c.user_id,c.tenant_id FROM mobile_pairing_codes c JOIN users u ON u.id=c.user_id AND u.tenant_id=c.tenant_id JOIN tenants t ON t.id=c.tenant_id WHERE c.code=? AND c.expires_at>? AND u.status='active' AND t.status='active'").bind(code, now()).first<{ user_id: string; tenant_id: string }>();
    if (!owner) fail('Código inválido ou expirado. Confira o código no site.', 401, 'invalid_code');
    await budget(env, 'account:' + owner.user_id, 20);
    const secret = randomSecret(), requestId = randomSecret(), timestamp = now();
    const name = String(data.name || 'Meu celular').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60) || 'Meu celular';
    const result = await env.DB.prepare("INSERT INTO mobile_pairing_requests (id,secret_hash,tenant_id,user_id,name,status,device_id,created_at,expires_at) SELECT ?,?,?,?,?,'pending',?,?,? WHERE (SELECT COUNT(*) FROM mobile_pairing_requests WHERE tenant_id=? AND user_id=? AND status IN ('pending','approved') AND expires_at>?)<5").bind(requestId, await hash(secret), owner.tenant_id, owner.user_id, name, 'mobile-' + requestId, timestamp, new Date(Date.now() + 5 * 60000).toISOString(), owner.tenant_id, owner.user_id, timestamp).run();
    if (!result.meta.changes) fail('Já existem solicitações aguardando. Confirme no site.', 429);
    return json({ ok: true, status: 'pending', requestId, requestSecret: secret, expiresIn: 300, installationId, tenantId: owner.tenant_id }, 202);
  }
  if (path === '/v2/mobile/pair/complete' && request.method === 'POST') {
    const data = await input(request), requestId = String(data.requestId || ''), secret = String(data.requestSecret || '');
    const row = await env.DB.prepare("SELECT r.* FROM mobile_pairing_requests r JOIN users u ON u.id=r.user_id AND u.tenant_id=r.tenant_id JOIN tenants t ON t.id=r.tenant_id WHERE r.id=? AND r.secret_hash=? AND r.expires_at>? AND u.status='active' AND t.status='active'").bind(requestId, await hash(secret), now()).first<Pending>();
    if (!row) fail('Solicitação expirada ou inválida. Inicie novamente.', 401, 'invalid_request');
    if (row.status === 'denied') fail('A solicitação não foi aprovada no site.', 403, 'denied');
    if (row.status === 'pending') return json({ ok: true, status: 'pending', installationId, tenantId: row.tenant_id }, 202);
    const token = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('rb-mobile-v2:' + requestId + ':' + secret))))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO devices (id,tenant_id,user_id,name,platform,app_version,last_seen_at) SELECT device_id,tenant_id,user_id,name,'Android','protocol-v2',? FROM mobile_pairing_requests WHERE id=? AND status='approved'").bind(now(), requestId),
      env.DB.prepare("INSERT OR IGNORE INTO mobile_credentials (device_id,token_hash,status,expires_at) SELECT device_id,?,'active',? FROM mobile_pairing_requests WHERE id=? AND status='approved'").bind(await hash(token), new Date(Date.now() + deviceLifetime * 1000).toISOString(), requestId),
      env.DB.prepare("UPDATE mobile_pairing_requests SET status='paired' WHERE id=? AND status='approved' AND EXISTS (SELECT 1 FROM mobile_credentials WHERE device_id=mobile_pairing_requests.device_id)").bind(requestId)
    ]);
    const device = await authenticatedDevice(new Request(request.url, { headers: { authorization: 'Bearer ' + token } }), env);
    return json({ ok: true, status: 'paired', token, deviceId: device.deviceId, expiresIn: deviceLifetime, installationId, tenantId: device.tenantId });
  }
  if (path === '/v2/mobile/bootstrap' && request.method === 'GET') return new Response('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conectando ao RB Gestão</title><script defer src="/v2/mobile/bootstrap.js"></script><body><p>Conectando ao RB Gestão…</p></body></html>', { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'" } });
  if (path === '/v2/mobile/bootstrap.js' && request.method === 'GET') return new Response("window.rbStartMobileSession=async function(token,expected){try{var r=await fetch('/v2/mobile/session',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(expected||{})});if(!r.ok)throw new Error('session_'+r.status);location.replace('/mobile');}catch(e){if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify({type:'session-error',reason:String(e.message)}));}};", { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' } });
  if (path === '/v2/mobile/session' && request.method === 'POST') {
    const expected = await input(request), device = await authenticatedDevice(request, env);
    if ((expected.tenantId && expected.tenantId !== device.tenantId) || (expected.deviceId && expected.deviceId !== device.deviceId)) fail('A sessão não corresponde à base aprovada.', 409, 'tenant_mismatch');
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
    if (!token) fail('Credencial nativa obrigatória.', 401);
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return json({ ok: true, next: '/mobile' }, 200, { 'set-cookie': `rb_mobile_device=${token}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${deviceLifetime}` });
  }
  if (path === '/v2/mobile/heartbeat' && request.method === 'GET') { const device = await authenticatedDevice(request, env); return json({ ok: true, ready: true, installationId, deviceId: device.deviceId, tenantId: device.tenantId }); }
  if (path === '/v2/sync/pull' && request.method === 'GET') {
    const device = await authenticatedDevice(request, env), store = await readStore(env, device.tenantId);
    const cursor = Number(url.searchParams.get('cursor') || 0); if (!Number.isSafeInteger(cursor) || cursor < 0) fail('Cursor inválido.');
    const changes = store.payload_json && store.version !== cursor ? [{ sequence: store.version, entityType: 'profile_store', entityId: 'shared', operation: 'UPDATE', payload: JSON.parse(store.payload_json), version: store.version, updatedAt: store.updated_at, deletedAt: null, deviceId: store.device_id }] : [];
    return json({ ok: true, tenantId: device.tenantId, deviceId: device.deviceId, changes, nextCursor: store.version, hasMore: false });
  }
  if (path === '/v2/sync/push' && request.method === 'POST') {
    const device = await authenticatedDevice(request, env), data = await input(request, 4000000);
    if (data.deviceId !== device.deviceId) fail('Dispositivo inválido.', 403, 'device_mismatch');
    if (!Array.isArray(data.operations) || data.operations.length > 50) fail('Envie até 50 operações.');
    const results = []; for (const operation of data.operations) results.push(await writeStore(env, device.tenantId, device.deviceId, operation && typeof operation === 'object' ? operation : {}));
    return json({ ok: true, tenantId: device.tenantId, deviceId: device.deviceId, results });
  }
  if (path === '/mobile' && request.method === 'GET') {
    const device = await authenticatedDevice(request, env), store = await readStore(env, device.tenantId);
    const source = await env.ASSETS.fetch(new Request(new URL('/app-clone/index.html', request.url)));
    const bootstrap = JSON.stringify({ tenantId: device.tenantId, deviceId: device.deviceId, profileStore: store.payload_json ? JSON.parse(store.payload_json) : null, version: store.version }).replaceAll('<', '\\u003c');
    const html = (await source.text()).replace('<head>', '<head><base href="/app-clone/">').replace('<script src="web-account-service.js"></script>', '').replace('<script src="web-sync.js"></script>', '<script type="application/json" id="rb-mobile-state">' + bootstrap + '</script><script src="mobile-client.js"></script><script src="app.js"></script>').replace('<script src="web-adapter.js"></script>', '').replace('<script src="web-pairing.js"></script>', '');
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'" } });
  }
  if (path.startsWith('/v2/') || path === '/mobile') return json({ ok: false, reason: 'not_found' }, 404);
  return null;
}
