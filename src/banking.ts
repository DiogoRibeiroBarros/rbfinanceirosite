import type { Env, TenantContext } from './index';

type Guard = (request: Request, env: Env) => Promise<TenantContext>;
type Provider = { id: string; name: string; type: string; environment: string; enabled: number; capabilities_json: string; status: string; created_at: string; updated_at: string };
type Connection = { id: string; tenant_id: string; user_id: string; provider_id: string; institution_id: string; external_connection_id: string | null; status: string; last_sync_at: string | null; created_at: string; updated_at: string; provider_name?: string; provider_type?: string; provider_environment?: string; capabilities_json?: string };

const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } });
const fail = (message: string, status = 400, reason?: string): never => { throw response({ error: message, ...(reason ? { reason } : {}) }, status); };
const newId = () => crypto.randomUUID();
const timestamp = () => new Date().toISOString();
const jsonObject = (value: unknown): Record<string, unknown> => { try { const parsed = typeof value === 'string' ? JSON.parse(value) : value; return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; } catch { return {}; } };
const jsonArray = (value: unknown): unknown[] => { try { const parsed = typeof value === 'string' ? JSON.parse(value) : value; return Array.isArray(parsed) ? parsed : []; } catch { return []; } };
const body = async (request: Request) => {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 64 * 1024) fail('Solicitação muito grande.', 413);
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('JSON inválido.', 400);
  return input as Record<string, unknown>;
};
const pathId = (value: string) => { const decoded = decodeURIComponent(value); if (!/^[A-Za-z0-9_-]{1,120}$/.test(decoded)) fail('Identificador inválido.', 400); return decoded; };
const mockEnabled = (env: Env) => String(env.BANKING_MOCK_ENABLED || '').toLowerCase() === 'true';
const capabilities = (provider: Provider) => jsonObject(provider.capabilities_json);
const publicProvider = (provider: Provider) => ({ id: provider.id, name: provider.name, type: provider.type, environment: provider.environment, enabled: Boolean(provider.enabled), status: provider.status, capabilities: capabilities(provider), configured: provider.status === 'active' || provider.status === 'homologated' });
const providerById = async (env: Env, providerId: string, includeDisabled = false) => env.DB.prepare(`SELECT id,name,type,environment,enabled,capabilities_json,status,created_at,updated_at FROM bank_providers WHERE id=?${includeDisabled ? '' : ' AND enabled=1'}`).bind(providerId).first<Provider>();
const accountPlan = async (env: Env, tenantId: string) => env.DB.prepare("SELECT p.permissions_json,p.limits_json FROM users u JOIN plan_catalog p ON p.code=u.plan AND p.active=1 WHERE u.tenant_id=? AND u.status='active' LIMIT 1").bind(tenantId).first<{ permissions_json: string; limits_json: string }>();
async function ensureFeature(env: Env, tenantId: string, feature: string): Promise<{ permissions: Record<string, unknown>; limits: Record<string, unknown> }> {
  const plan = await accountPlan(env, tenantId);
  if (!plan) throw response({ error: 'O plano da conta não está configurado.', reason: 'plan_restricted' }, 403);
  const permissions = jsonObject(plan.permissions_json);
  if (permissions.all === true || permissions[feature] !== false) return { permissions, limits: jsonObject(plan.limits_json) };
  throw response({ error: 'Este recurso não está habilitado no plano atual.', reason: 'plan_restricted' }, 403);
}
async function audit(env: Env, context: TenantContext, eventType: string, resourceType: string, resourceId: string | null, metadata: Record<string, unknown> = {}) {
  await env.DB.prepare('INSERT INTO bank_audit_logs (id,tenant_id,actor_user_id,event_type,resource_type,resource_id,metadata_sanitized,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(newId(), context.tenantId, context.userId, eventType, resourceType, resourceId, JSON.stringify(metadata), timestamp()).run();
}
function mapConnection(row: Connection) {
  return { id: row.id, institutionId: row.institution_id, status: row.status, externalConnectionId: row.external_connection_id, lastSyncAt: row.last_sync_at, createdAt: row.created_at, updatedAt: row.updated_at, provider: { id: row.provider_id, name: row.provider_name, type: row.provider_type, environment: row.provider_environment, capabilities: jsonObject(row.capabilities_json) } };
}
async function connections(env: Env, tenantId: string) {
  const result = await env.DB.prepare(`SELECT c.id,c.tenant_id,c.user_id,c.provider_id,c.institution_id,c.external_connection_id,c.status,c.last_sync_at,c.created_at,c.updated_at,p.name AS provider_name,p.type AS provider_type,p.environment AS provider_environment,p.capabilities_json FROM bank_connections c JOIN bank_providers p ON p.id=c.provider_id WHERE c.tenant_id=? ORDER BY c.updated_at DESC LIMIT 100`).bind(tenantId).all<Connection>();
  return result.results.map(mapConnection);
}
async function mockAuthorize(env: Env, context: TenantContext, connectionId: string) {
  if (!mockEnabled(env)) fail('O provedor de desenvolvimento está desativado.', 409, 'provider_not_configured');
  const connection = await env.DB.prepare('SELECT c.*,p.type,p.name FROM bank_connections c JOIN bank_providers p ON p.id=c.provider_id WHERE c.id=? AND c.tenant_id=?').bind(connectionId, context.tenantId).first<{ id: string; provider_id: string; type: string; name: string }>();
  if (!connection) throw response({ error: 'Conexão não encontrada.' }, 404);
  if (connection.type !== 'mock') fail('A autorização deve ser concluída no ambiente oficial do provedor.', 409, 'external_consent_required');
  const now = timestamp(), externalId = `mock-${connectionId}`, expires = new Date(Date.now() + 90 * 86400000).toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE bank_connections SET external_connection_id=?,status='active',updated_at=? WHERE id=? AND tenant_id=?").bind(externalId, now, connectionId, context.tenantId),
    env.DB.prepare("UPDATE bank_consents SET external_consent_id=?,status='active',expires_at=?,updated_at=? WHERE connection_id=? AND tenant_id=? AND status='pending'").bind(`consent-${connectionId}`, expires, now, connectionId, context.tenantId)
  ]);
  await audit(env, context, 'bank.consent.mock_authorized', 'connection', connectionId, { provider: 'mock', expiresAt: expires });
  return { ok: true, status: 'active', consentStatus: 'active', expiresAt: expires, mock: true };
}
async function createSyncJob(env: Env, context: TenantContext, jobType: string, connectionId: string | null, providerId: string | null, status: string, errorCode: string | null, errorMessage: string | null) {
  const jobId = newId(), now = timestamp();
  await env.DB.prepare('INSERT INTO bank_sync_jobs (id,tenant_id,connection_id,provider_id,job_type,status,started_at,finished_at,error_code,error_message,records_processed,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(jobId, context.tenantId, connectionId, providerId, jobType, status, now, now, errorCode, errorMessage, 0, now).run();
  return jobId;
}
async function mockSync(env: Env, context: TenantContext, connection: { id: string; provider_id: string; institution_id: string }, jobType: string) {
  const now = timestamp(), date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), externalId = `mock-dda-${context.tenantId.slice(0, 12)}`;
  const writes: D1PreparedStatement[] = [];
  if (jobType !== 'dda') writes.push(env.DB.prepare('INSERT INTO bank_accounts (id,tenant_id,connection_id,external_account_id,institution_name,account_type,account_identifier_masked,currency,balance_cents,last_sync_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(connection_id,external_account_id) DO UPDATE SET balance_cents=excluded.balance_cents,last_sync_at=excluded.last_sync_at,updated_at=excluded.updated_at').bind(`mock-account-${connection.id}`, context.tenantId, connection.id, 'mock-account-001', connection.institution_id, 'checking', '**** 0001', 'BRL', 125000, now, now, now));
  if (jobType === 'dda') writes.push(env.DB.prepare('INSERT INTO dda_bills (id,tenant_id,provider_id,external_bill_id,payer_document_hash,beneficiary_name,payer_name,bank_name,digitable_line_masked,barcode_masked,due_date,original_amount_cents,updated_amount_cents,provider_status,internal_status,last_seen_at,source_label,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,provider_id,external_bill_id) DO UPDATE SET updated_amount_cents=excluded.updated_amount_cents,due_date=excluded.due_date,last_seen_at=excluded.last_seen_at,updated_at=excluded.updated_at').bind(`mock-bill-${context.tenantId.slice(0, 12)}`, context.tenantId, connection.provider_id, externalId, 'mock-hash', 'Fornecedor fictício (Mock)', 'Pagador fictício', connection.institution_id, '23790.00000 00000.000000 00000.000000 0 00000000000000', '237900000000000000000000000000000000000000000', date, 45000, 45000, 'open_mock', 'open', now, 'MOCK — dados fictícios', now, now));
  await env.DB.batch(writes);
  await env.DB.prepare('UPDATE bank_connections SET last_sync_at=?,updated_at=? WHERE id=? AND tenant_id=?').bind(now, now, connection.id, context.tenantId).run();
  return writes.length;
}
async function sync(env: Env, context: TenantContext, input: Record<string, unknown>, jobType: 'accounts' | 'transactions' | 'dda' | 'reconciliation') {
  await ensureFeature(env, context.tenantId, jobType === 'dda' ? 'dda_enabled' : 'open_finance_enabled');
  const connectionId = String(input.connectionId || '').trim();
  const connection = connectionId ? await env.DB.prepare('SELECT c.id,c.provider_id,c.institution_id,c.status,p.type,p.capabilities_json FROM bank_connections c JOIN bank_providers p ON p.id=c.provider_id WHERE c.id=? AND c.tenant_id=?').bind(connectionId, context.tenantId).first<{ id: string; provider_id: string; institution_id: string; status: string; type: string; capabilities_json: string }>() : null;
  if (!connection) throw response({ error: 'Selecione uma conexão bancária ativa.' }, 400);
  if (connection.status !== 'active') fail('A conexão precisa estar autorizada antes da sincronização.', 409, 'consent_required');
  const providerCaps = jsonObject(connection.capabilities_json);
  if (providerCaps[jobType === 'dda' ? 'supportsDDA' : jobType === 'accounts' ? 'supportsAccounts' : jobType === 'transactions' ? 'supportsTransactions' : 'supportsTransactions'] !== true) {
    const jobId = await createSyncJob(env, context, jobType, connection.id, connection.provider_id, 'blocked', 'capability_unavailable', 'O provedor não declarou esta capacidade.');
    return { ok: false, jobId, status: 'blocked', message: 'O provedor conectado não oferece esta capacidade.' };
  }
  if (connection.type !== 'mock' || !mockEnabled(env)) {
    const jobId = await createSyncJob(env, context, jobType, connection.id, connection.provider_id, 'blocked', 'provider_adapter_pending', 'Adaptador real ainda não configurado. Nenhuma operação bancária foi executada.');
    return { ok: false, jobId, status: 'blocked', message: 'O provedor real ainda precisa ser configurado e homologado pelo administrador.' };
  }
  const processed = await mockSync(env, context, connection, jobType), jobId = await createSyncJob(env, context, jobType, connection.id, connection.provider_id, 'completed', null, null);
  await env.DB.prepare('UPDATE bank_sync_jobs SET records_processed=? WHERE id=? AND tenant_id=?').bind(processed, jobId, context.tenantId).run();
  await audit(env, context, 'bank.sync.completed', jobType, jobId, { provider: 'mock', recordsProcessed: processed });
  return { ok: true, jobId, status: 'completed', recordsProcessed: processed, mock: true };
}
async function ddaBill(env: Env, context: TenantContext, billId: string) {
  return env.DB.prepare('SELECT id,provider_id,external_bill_id,beneficiary_name,payer_name,payer_document_masked,bank_name,digitable_line_masked,barcode_masked,nosso_numero,issue_date,due_date,original_amount_cents,updated_amount_cents,interest_cents,fine_cents,discount_cents,provider_status,internal_status,financial_entry_id,last_seen_at,source_label,created_at,updated_at FROM dda_bills WHERE id=? AND tenant_id=?').bind(billId, context.tenantId).first<Record<string, unknown>>();
}
async function ddaBills(env: Env, context: TenantContext, url: URL) {
  const filter = String(url.searchParams.get('status') || 'all');
  const allowed = ['all','open','overdue','today','next7','next30','paid_confirmed','cancelled','imported','ignored'];
  if (!allowed.includes(filter)) fail('Filtro de boletos inválido.', 400);
  const today = new Date().toISOString().slice(0, 10), in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  let query = 'SELECT id,provider_id,external_bill_id,beneficiary_name,payer_name,payer_document_masked,bank_name,digitable_line_masked,barcode_masked,nosso_numero,issue_date,due_date,original_amount_cents,updated_amount_cents,interest_cents,fine_cents,discount_cents,provider_status,internal_status,financial_entry_id,last_seen_at,source_label,created_at,updated_at FROM dda_bills WHERE tenant_id=?';
  const binds: (string | number | null)[] = [context.tenantId];
  if (filter === 'open') query += " AND internal_status='open' AND due_date>=?", binds.push(today);
  if (filter === 'overdue') query += " AND internal_status='open' AND due_date<?", binds.push(today);
  if (filter === 'today') query += " AND internal_status='open' AND due_date=?", binds.push(today);
  if (filter === 'next7') query += " AND internal_status='open' AND due_date>? AND due_date<=?", binds.push(today, in7);
  if (filter === 'next30') query += " AND internal_status='open' AND due_date>? AND due_date<=?", binds.push(today, in30);
  if (filter === 'paid_confirmed') query += " AND internal_status='paid_confirmed'";
  if (filter === 'cancelled') query += " AND internal_status='cancelled'";
  if (filter === 'imported') query += " AND internal_status IN ('imported','linked')";
  if (filter === 'ignored') query += " AND internal_status='ignored'";
  query += ' ORDER BY due_date ASC, updated_at DESC LIMIT 200';
  const result = await env.DB.prepare(query).bind(...binds).all();
  return result.results;
}
async function importBill(env: Env, context: TenantContext, billId: string, linkId: string | null) {
  const bill = await ddaBill(env, context, billId); if (!bill) throw response({ error: 'Boleto DDA não encontrado.' }, 404);
  if (String(bill.internal_status) === 'cancelled') fail('Boleto cancelado não pode ser importado.', 409);
  const entryId = linkId || `dda-entry-${billId}`; const now = timestamp();
  await env.DB.batch([
    env.DB.prepare('UPDATE dda_bills SET internal_status=?,financial_entry_id=?,updated_at=? WHERE id=? AND tenant_id=?').bind(linkId ? 'linked' : 'imported', entryId, now, billId, context.tenantId),
    env.DB.prepare('INSERT INTO financial_records (id,tenant_id,kind,payload_json,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json,updated_at=excluded.updated_at WHERE financial_records.tenant_id=excluded.tenant_id').bind(entryId, context.tenantId, 'dda_bill_import', JSON.stringify({ ddaBillId: billId, beneficiary: bill.beneficiary_name, dueDate: bill.due_date, amountCents: bill.updated_amount_cents || bill.original_amount_cents, providerStatus: bill.provider_status, source: 'DDA', importedBy: context.userId }), now, now)
  ]);
  await audit(env, context, linkId ? 'dda.bill.linked' : 'dda.bill.imported', 'dda_bill', billId, { entryId });
  return { ok: true, billId, entryId, status: linkId ? 'linked' : 'imported' };
}

export async function bankingRoutes(request: Request, env: Env, requireTenant: Guard, requireAdmin: Guard): Promise<Response | null> {
  const url = new URL(request.url), path = url.pathname;
  if (!path.startsWith('/api/v1/banking') && !path.startsWith('/api/v1/dda') && !path.startsWith('/api/v1/admin/banking')) return null;
  if (path.startsWith('/api/v1/admin/banking/')) {
    const context = await requireAdmin(request, env);
    const providerMatch = /^\/api\/v1\/admin\/banking\/providers(?:\/([^/]+))?$/.exec(path);
    if (providerMatch && request.method === 'GET') {
      const result = await env.DB.prepare('SELECT id,name,type,environment,enabled,capabilities_json,status,created_at,updated_at FROM bank_providers ORDER BY name').all<Provider>();
      return response({ providers: result.results.map(publicProvider) });
    }
    if (providerMatch && request.method === 'POST' && !providerMatch[1]) {
      const input = await body(request), providerId = String(input.id || '').trim().toLowerCase();
      const name = String(input.name || '').trim().slice(0, 120), type = String(input.type || '').trim();
      if (!/^[a-z0-9_-]{3,80}$/.test(providerId) || !name || !['open_finance','dda','payment','mock'].includes(type)) fail('Informe identificador, nome e tipo de provedor válidos.');
      const environment = input.environment === 'production' ? 'production' : 'sandbox', now = timestamp();
      try { await env.DB.prepare('INSERT INTO bank_providers (id,name,type,environment,enabled,capabilities_json,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(providerId, name, type, environment, input.enabled === true ? 1 : 0, JSON.stringify(jsonObject(input.capabilities)), input.enabled === true ? 'active' : 'not_configured', now, now).run(); } catch { fail('Já existe um provedor com este identificador.', 409); }
      await audit(env, context, 'bank.provider.created', 'provider', providerId, { name, type, environment });
      return response({ ok: true, provider: providerId }, 201);
    }
    if (providerMatch && request.method === 'PUT' && providerMatch[1]) {
      const providerId = pathId(providerMatch[1]), input = await body(request), current = await providerById(env, providerId, true); if (!current) throw response({ error: 'Provedor não encontrado.' }, 404);
      const enabled = input.enabled === true ? 1 : input.enabled === false ? 0 : current.enabled, status = String(input.status || current.status); if (!['not_configured','sandbox','homologated','active','disabled'].includes(status)) fail('Status de provedor inválido.');
      await env.DB.prepare('UPDATE bank_providers SET enabled=?,status=?,environment=?,capabilities_json=?,updated_at=? WHERE id=?').bind(enabled, status, input.environment === 'production' ? 'production' : current.environment, JSON.stringify(input.capabilities === undefined ? capabilities(current) : jsonObject(input.capabilities)), timestamp(), providerId).run();
      await audit(env, context, 'bank.provider.updated', 'provider', providerId, { enabled: Boolean(enabled), status });
      return response({ ok: true });
    }
    return response({ error: 'Endpoint administrativo não encontrado.' }, 404);
  }
  const context = await requireTenant(request, env);
  if (path === '/api/v1/banking/providers' && request.method === 'GET') {
    const result = await env.DB.prepare(`SELECT id,name,type,environment,enabled,capabilities_json,status,created_at,updated_at FROM bank_providers WHERE enabled=1${mockEnabled(env) ? " OR id='mock-development'" : ''} ORDER BY name`).all<Provider>();
    return response({ providers: result.results.map(publicProvider) });
  }
  if (path === '/api/v1/banking/connections' && request.method === 'GET') return response({ connections: await connections(env, context.tenantId) });
  if (path === '/api/v1/banking/connections' && request.method === 'POST') {
    const input = await body(request), integrationType = input.integrationType === 'dda' ? 'dda' : 'open_finance', policy = await ensureFeature(env, context.tenantId, `${integrationType}_enabled`), providerId = String(input.providerId || '').trim(), institutionId = String(input.institutionId || '').trim().slice(0, 120);
    if (!providerId || !institutionId) fail('Selecione o provedor e a instituição.');
    const provider = await providerById(env, providerId, providerId === 'mock-development' && mockEnabled(env)); if (!provider || (provider.type === 'mock' && !mockEnabled(env))) throw response({ error: 'Provedor indisponível.', reason: 'provider_not_configured' }, 409);
    if (provider.type !== 'mock' && provider.type !== integrationType) fail('O provedor escolhido não corresponde ao tipo de integração.', 409, 'provider_type_mismatch');
    const count = await env.DB.prepare("SELECT COUNT(*) AS value FROM bank_connections WHERE tenant_id=? AND status NOT IN ('revoked','disconnected')").bind(context.tenantId).first<{ value: number }>();
    const max = Number(policy.limits.max_bank_connections); if (Number.isFinite(max) && max >= 0 && Number(count?.value || 0) >= max) fail('O limite de conexões do plano foi atingido.', 403, 'plan_limit');
    const connectionId = newId(), now = timestamp();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO bank_connections (id,tenant_id,user_id,provider_id,institution_id,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(connectionId, context.tenantId, context.userId, providerId, institutionId, 'pending_consent', now, now),
      env.DB.prepare('INSERT INTO bank_consents (id,tenant_id,connection_id,permissions_json,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').bind(newId(), context.tenantId, connectionId, JSON.stringify(input.permissions && Array.isArray(input.permissions) ? input.permissions : ['accounts','balances','transactions']), 'pending', now, now)
    ]);
    await audit(env, context, 'bank.connection.created', 'connection', connectionId, { providerId, institutionId });
    return response({ ok: true, connectionId, status: 'pending_consent', integrationType, authorizationUrl: provider.type === 'mock' ? null : null, nextStep: provider.type === 'mock' ? 'Use o fluxo de autorização do Mock somente em desenvolvimento.' : 'O administrador deve configurar e homologar o provedor antes do consentimento.' }, 201);
  }
  const connectionMatch = /^\/api\/v1\/banking\/connections\/([^/]+)(?:\/(authorize|sync))?$/.exec(path);
  if (connectionMatch) {
    const connectionId = pathId(connectionMatch[1]), action = connectionMatch[2] || '';
    if (request.method === 'GET' && !action) {
      const rows = await env.DB.prepare(`SELECT c.id,c.tenant_id,c.user_id,c.provider_id,c.institution_id,c.external_connection_id,c.status,c.last_sync_at,c.created_at,c.updated_at,p.name AS provider_name,p.type AS provider_type,p.environment AS provider_environment,p.capabilities_json FROM bank_connections c JOIN bank_providers p ON p.id=c.provider_id WHERE c.id=? AND c.tenant_id=?`).bind(connectionId, context.tenantId).all<Connection>();
      if (!rows.results[0]) throw response({ error: 'Conexão não encontrada.' }, 404); const consent = await env.DB.prepare('SELECT id,status,permissions_json,expires_at,revoked_at,created_at,updated_at FROM bank_consents WHERE connection_id=? AND tenant_id=? ORDER BY created_at DESC LIMIT 1').bind(connectionId, context.tenantId).first(); return response({ connection: mapConnection(rows.results[0]), consent });
    }
    if (request.method === 'POST' && action === 'authorize') return response(await mockAuthorize(env, context, connectionId));
    if (request.method === 'POST' && action === 'sync') return response(await sync(env, context, { connectionId }, 'accounts'));
    if (request.method === 'DELETE' && !action) {
      const now = timestamp(), result = await env.DB.prepare("UPDATE bank_connections SET status='revoked',updated_at=? WHERE id=? AND tenant_id=? AND status NOT IN ('revoked','disconnected')").bind(now, connectionId, context.tenantId).run();
      if (!result.meta.changes) fail('Conexão não encontrada ou já revogada.', 404);
      await env.DB.batch([env.DB.prepare("UPDATE bank_consents SET status='revoked',revoked_at=?,updated_at=? WHERE connection_id=? AND tenant_id=? AND status IN ('pending','active')").bind(now, now, connectionId, context.tenantId), env.DB.prepare('UPDATE bank_accounts SET linked_financial_account_id=NULL,updated_at=? WHERE connection_id=? AND tenant_id=?').bind(now, connectionId, context.tenantId)]);
      await audit(env, context, 'bank.connection.revoked', 'connection', connectionId); return response({ ok: true });
    }
  }
  if (path === '/api/v1/banking/accounts' && request.method === 'GET') { const result = await env.DB.prepare('SELECT id,connection_id,external_account_id,institution_name,account_type,account_identifier_masked,currency,linked_financial_account_id,balance_cents,last_sync_at,created_at,updated_at FROM bank_accounts WHERE tenant_id=? ORDER BY institution_name').bind(context.tenantId).all(); return response({ accounts: result.results }); }
  if (path === '/api/v1/banking/sync' && request.method === 'POST') { const input = await body(request), type = String(input.type || 'accounts'); if (!['accounts','transactions','dda','reconciliation'].includes(type)) fail('Tipo de sincronização inválido.'); return response(await sync(env, context, input, type as 'accounts' | 'transactions' | 'dda' | 'reconciliation')); }
  if (path === '/api/v1/banking/sync-jobs' && request.method === 'GET') { const result = await env.DB.prepare('SELECT id,connection_id AS connectionId,provider_id AS providerId,job_type AS jobType,status,started_at AS startedAt,finished_at AS finishedAt,error_code AS errorCode,error_message AS errorMessage,records_processed AS recordsProcessed,created_at AS createdAt FROM bank_sync_jobs WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100').bind(context.tenantId).all(); return response({ jobs: result.results }); }
  if (path === '/api/v1/banking/consents' && request.method === 'GET') { const result = await env.DB.prepare('SELECT bc.id,bc.connection_id AS connectionId,bc.external_consent_id AS externalConsentId,bc.permissions_json AS permissions,bc.status,bc.expires_at AS expiresAt,bc.revoked_at AS revokedAt,bc.created_at AS createdAt,bc.updated_at AS updatedAt,c.institution_id AS institutionId,p.name AS providerName FROM bank_consents bc JOIN bank_connections c ON c.id=bc.connection_id JOIN bank_providers p ON p.id=c.provider_id WHERE bc.tenant_id=? ORDER BY bc.created_at DESC LIMIT 100').bind(context.tenantId).all(); return response({ consents: result.results.map((item) => ({ ...item, permissions: jsonArray(item.permissions) })) }); }
  const revokeConsent = /^\/api\/v1\/banking\/consents\/([^/]+)\/revoke$/.exec(path);
  if (revokeConsent && request.method === 'POST') { const consentId = pathId(revokeConsent[1]), now = timestamp(), row = await env.DB.prepare('SELECT id,connection_id FROM bank_consents WHERE id=? AND tenant_id=?').bind(consentId, context.tenantId).first<{ id: string; connection_id: string }>(); if (!row) throw response({ error: 'Consentimento não encontrado.' }, 404); await env.DB.batch([env.DB.prepare("UPDATE bank_consents SET status='revoked',revoked_at=?,updated_at=? WHERE id=? AND tenant_id=?").bind(now, now, consentId, context.tenantId), env.DB.prepare("UPDATE bank_connections SET status='revoked',updated_at=? WHERE id=? AND tenant_id=?").bind(now, row.connection_id, context.tenantId)]); await audit(env, context, 'bank.consent.revoked', 'consent', consentId); return response({ ok: true }); }
  if (path === '/api/v1/dda/bills' && request.method === 'GET') return response({ bills: await ddaBills(env, context, url) });
  if (path === '/api/v1/dda/sync' && request.method === 'POST') return response(await sync(env, context, await body(request), 'dda'));
  const billAction = /^\/api\/v1\/dda\/bills\/([^/]+)(?:\/(import|link-expense|ignore|reactivate))?$/.exec(path);
  if (billAction) {
    const billId = pathId(billAction[1]), action = billAction[2] || '';
    if (request.method === 'GET' && !action) { const bill = await ddaBill(env, context, billId); if (!bill) fail('Boleto DDA não encontrado.', 404); return response({ bill }); }
    if (request.method === 'POST' && action === 'import') return response(await importBill(env, context, billId, null));
    if (request.method === 'POST' && action === 'link-expense') { const input = await body(request), expenseId = String(input.expenseId || '').trim(); if (!/^[A-Za-z0-9_-]{1,150}$/.test(expenseId)) fail('Identificador de despesa inválido.'); return response(await importBill(env, context, billId, expenseId)); }
    if (request.method === 'POST' && (action === 'ignore' || action === 'reactivate')) { const next = action === 'ignore' ? 'ignored' : 'open', result = await env.DB.prepare('UPDATE dda_bills SET internal_status=?,updated_at=? WHERE id=? AND tenant_id=?').bind(next, timestamp(), billId, context.tenantId).run(); if (!result.meta.changes) fail('Boleto DDA não encontrado.', 404); await audit(env, context, `dda.bill.${action}`, 'dda_bill', billId); return response({ ok: true, status: next }); }
  }
  if (path === '/api/v1/banking/payments' && request.method === 'POST') return response({ error: 'Iniciação de pagamentos está desabilitada até existir provedor homologado e consentimento específico.', reason: 'payment_provider_not_configured' }, 501);
  if (path === '/api/v1/banking/payments' && request.method === 'GET') return response({ payments: [], enabled: false, reason: 'payment_provider_not_configured' });
  return response({ error: 'Endpoint bancário não encontrado.' }, 404);
}
