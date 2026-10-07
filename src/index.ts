export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BACKUPS: R2Bucket;
  SYNC_COORDINATOR: DurableObjectNamespace;
  SESSION_SECRET: string;
}

type TenantContext = { userId: string; tenantId: string; role: string; sessionId: string };
type SessionRow = { session_id: string; user_id: string; tenant_id: string; role: string };

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const tokenHash = async (value: string) => { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''); };
const bearer = (request: Request) => request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
async function tenantContext(request: Request, env: Env): Promise<TenantContext | null> {
  const token = bearer(request); if (!token) return null;
  const row = await env.DB.prepare('SELECT s.id AS session_id,u.id AS user_id,u.tenant_id,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?').bind(await tokenHash(token), new Date().toISOString()).first<SessionRow>();
  return row ? { userId: row.user_id, tenantId: row.tenant_id, role: row.role, sessionId: row.session_id } : null;
}
const requireTenant = async (request: Request, env: Env) => { const context = await tenantContext(request, env); if (!context) throw new Response(JSON.stringify({ error: 'Não autorizado' }), { status: 401, headers: { 'content-type': 'application/json' } }); return context; };

export class TenantSyncCoordinator {
  constructor(private readonly state: DurableObjectState, private readonly env: Env) {}
  async fetch(_request: Request) { return new Response(JSON.stringify({ ok: true, coordinator: this.state.id.toString() }), { headers: { 'content-type': 'application/json' } }); }
}

export default { async fetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' } });
  try {
    if (url.pathname === '/health' || url.pathname === '/api/v1/health') return json({ status: 'online', service: 'RB Gestão Financeira', apiVersion: '1', environment: 'production' });
    if (url.pathname === '/api/v1/me' && request.method === 'GET') { const context = await requireTenant(request, env); return json(context); }
    if (url.pathname === '/api/v1/tenant/summary' && request.method === 'GET') { const context = await requireTenant(request, env); const result = await env.DB.prepare('SELECT COUNT(*) AS records FROM financial_records WHERE tenant_id=?').bind(context.tenantId).first<{ records: number }>(); return json({ tenantId: context.tenantId, records: Number(result?.records || 0) }); }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Endpoint não encontrado' }, 404);
    if (url.pathname === '/financeiro' && env.ASSETS) return env.ASSETS.fetch(new Request(new URL('/financeiro.html', request.url), request));
    if (url.pathname === '/app' && env.ASSETS) return env.ASSETS.fetch(new Request(new URL('/app-clone/index.html', request.url), request));
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return json({ error: 'Not found' }, 404);
  } catch (error) { if (error instanceof Response) return error; console.error(JSON.stringify({ error: String(error) })); return json({ error: 'Erro interno' }, 500); }
} };
