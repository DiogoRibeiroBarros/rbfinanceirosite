import { importMobileStore, mobileRoutes } from './mobile';
import { monitorRoutes, recordMonitorError, monitorModule, monitorMaintenance, type MonitorSecrets } from './monitor';
export type Env = Cloudflare.Env & MonitorSecrets & { TERMS_URL?: string; PRIVACY_URL?: string; MP_ACCESS_TOKEN?: string; MP_WEBHOOK_SECRET?: string; MP_NOTIFICATION_URL?: string; MP_PLAN_PRICES_JSON?: string; MP_CONFIG_KEY?: string; ENVIRONMENT?: string };

export type TenantContext = { userId: string; tenantId: string; role: string; membershipRole: string; permissions: Record<string, unknown>; sessionId: string; idleTimeoutSeconds: number };
type SessionRow = { session_id: string; user_id: string; tenant_id: string; role: string; membership_role: string; membership_status: string; permissions_json: string; idle_timeout_seconds: number; last_activity_at: string };

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), microphone=(), geolocation=()' } });
const errorHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' };
const tokenHash = async (value: string) => { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''); };
const bearer = (request: Request) => request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
const id = () => crypto.randomUUID();
const normalizeEmail = (value: unknown) => String(value || '').trim().toLowerCase();
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
const passwordHash = async (password: string, salt = crypto.randomUUID().replaceAll('-', '')) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100000, hash: 'SHA-256' }, key, 256);
  return `pbkdf2$${salt}$${[...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
};
const verifyPassword = async (password: string, stored: string) => { const [, salt, expected] = stored.split('$'); return !!salt && !!expected && (await passwordHash(password, salt)).split('$')[2] === expected; };
const hmacHex = async (secret: string, message: string) => { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)))].map((b) => b.toString(16).padStart(2, '0')).join(''); };
const safeEqual = (a: string, b: string) => { if (a.length !== b.length) return false; let result = 0; for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i); return result === 0; };
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
async function configCryptoKey(env: Env) {
  if (!env.MP_CONFIG_KEY) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.MP_CONFIG_KEY));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function encryptConfig(env: Env, value: string) {
  const key = await configCryptoKey(env); if (!key) throw new Error('MP_CONFIG_KEY não configurada.');
  const iv = crypto.getRandomValues(new Uint8Array(12)); const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(value));
  return `${base64(iv)}.${base64(new Uint8Array(encrypted))}`;
}
async function decryptConfig(env: Env, value?: string | null) {
  if (!value) return '';
  try { const key = await configCryptoKey(env); if (!key) return ''; const [iv, encrypted] = value.split('.'); const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(encrypted)); return new TextDecoder().decode(plain); } catch { return ''; }
}
async function mercadoPagoConfig(env: Env) {
  const row = await env.DB.prepare('SELECT access_token_enc,webhook_secret_enc,notification_url,pix_enabled,card_enabled FROM mercadopago_config WHERE id=1').first<{ access_token_enc: string | null; webhook_secret_enc: string | null; notification_url: string | null; pix_enabled: number; card_enabled: number }>().catch(() => null);
  return { accessToken: await decryptConfig(env, row?.access_token_enc) || env.MP_ACCESS_TOKEN || '', webhookSecret: await decryptConfig(env, row?.webhook_secret_enc) || env.MP_WEBHOOK_SECRET || '', notificationUrl: row?.notification_url || env.MP_NOTIFICATION_URL || '', pixEnabled: row ? Boolean(row.pix_enabled) : true, cardEnabled: row ? Boolean(row.card_enabled) : true };
}
const mercadoPagoPrices = (env: Env) => { try { const value = JSON.parse(String(env.MP_PLAN_PRICES_JSON || '{}')) as Record<string, unknown>; return { PRO: Number(value.PRO || 0), BUSINESS: Number(value.BUSINESS || 0) }; } catch { return { PRO: 0, BUSINESS: 0 }; } };
const jsonObject = (value: unknown) => { try { const parsed = typeof value === 'string' ? JSON.parse(value) : value; return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}; } catch { return {}; } };
const mercadoPagoSignatureValid = async (request: Request, secret: string, dataId: string) => { const signature = request.headers.get('x-signature') || ''; const requestId = request.headers.get('x-request-id') || ''; const parts = Object.fromEntries(signature.split(',').map((item) => item.trim().split('=').map(String)).filter((item) => item.length === 2)); const timestamp = String(parts.ts || ''); const received = String(parts.v1 || ''); if (!timestamp || !received || !requestId || !dataId || Math.abs(Date.now() - Number(timestamp) * 1000) > 5 * 60 * 1000) return false; const manifest = `id:${dataId};request-id:${requestId};ts:${timestamp};`; return safeEqual(await hmacHex(secret, manifest), received); };
const body = async (request: Request) => await request.json().catch(() => ({})) as Record<string, unknown>;
const sessionResponse = (token: string, context: { userId: string; tenantId: string; role: string }) => json({ token, user: context });
const canManageUsers = (context: TenantContext) => context.role === 'admin' || context.membershipRole === 'owner' || context.membershipRole === 'admin' || context.permissions.all === true || context.permissions['users.administer'] === true;
async function tenantContext(request: Request, env: Env): Promise<TenantContext | null> {
  const token = bearer(request); if (!token) return null;
  let row: SessionRow | null = null;
  try { row = await env.DB.prepare("SELECT s.id AS session_id,s.last_activity_at,u.id AS user_id,u.tenant_id,u.role,m.role AS membership_role,m.status AS membership_status,m.permissions_json,ts.idle_timeout_seconds FROM sessions s JOIN users u ON u.id=s.user_id JOIN tenants t ON t.id=u.tenant_id JOIN tenant_memberships m ON m.user_id=u.id AND m.tenant_id=u.tenant_id JOIN tenant_security ts ON ts.tenant_id=u.tenant_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.status='active' AND t.status='active'").bind(await tokenHash(token), new Date().toISOString()).first<SessionRow>(); }
  catch (error) {
    // Compatibilidade exclusiva para uma base ainda não migrada. A migração
    // 0013 cria a associação explícita usada no caminho normal acima. Nunca
    // use esse caminho em caso de falha transitória do banco: isso poderia
    // transformar uma indisponibilidade em uma decisão de autorização.
    const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    if (!message.includes('no such table') && !message.includes('no such column')) throw error;
    const legacy = await env.DB.prepare("SELECT s.id AS session_id,s.created_at AS last_activity_at,u.id AS user_id,u.tenant_id,u.role FROM sessions s JOIN users u ON u.id=s.user_id JOIN tenants t ON t.id=u.tenant_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.status='active' AND t.status='active'").bind(await tokenHash(token), new Date().toISOString()).first<Partial<SessionRow>>();
    if (!legacy) return null;
    return { userId:String(legacy.user_id), tenantId:String(legacy.tenant_id), role:String(legacy.role), membershipRole:['admin','owner'].includes(String(legacy.role))?'owner':'user', permissions:String(legacy.role)==='admin'?{all:true}:{}, sessionId:String(legacy.session_id), idleTimeoutSeconds:3600 };
  }
  if (!row || row.membership_status !== 'active') return null;
  const idleTimeoutSeconds = Math.max(300, Math.min(43200, Number(row.idle_timeout_seconds || 3600)));
  const lastActivity = Date.parse(row.last_activity_at || '');
  if (!Number.isFinite(lastActivity) || lastActivity + idleTimeoutSeconds * 1000 <= Date.now()) { await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL').bind(new Date().toISOString(), row.session_id).run(); return null; }
  return { userId: row.user_id, tenantId: row.tenant_id, role: row.role, membershipRole: row.membership_role, permissions: jsonObject(row.permissions_json), sessionId: row.session_id, idleTimeoutSeconds };
}
const requireTenant = async (request: Request, env: Env) => { const context = await tenantContext(request, env); if (!context) throw new Response(JSON.stringify({ error: 'Não autorizado' }), { status: 401, headers: errorHeaders }); return context; };
const requireAdmin = async (request: Request, env: Env) => {
  const context = await requireTenant(request, env);
  if (context.role !== 'admin') throw new Response(JSON.stringify({ error: 'Acesso administrativo necessário.' }), { status: 403, headers: errorHeaders });
  return context;
};

const adminPlan = (value: unknown) => {
  const plan = String(value || 'FREE').trim().toUpperCase();
  return /^[A-Z0-9_-]{1,32}$/.test(plan) ? plan : null;
};
const adminStatus = (value: unknown) => {
  const status = String(value || 'active').trim().toLowerCase();
  if (['active', 'ativo'].includes(status)) return 'active';
  if (['blocked', 'bloqueado'].includes(status)) return 'blocked';
  return null;
};
const adminExpiry = (value: unknown, plan: string, durationDays: number | null = null, perpetual = false) => {
  if (perpetual || plan === 'VIP') return { value: null as string | null };
  const raw = String(value || '').trim();
  if (!raw) return { value: durationDays ? new Date(Date.now() + durationDays * 86400000).toISOString() : null as string | null };
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? { value: new Date(parsed).toISOString() } : { error: 'Data de vencimento inválida.' };
};

export class TenantSyncCoordinator {
  constructor(private readonly state: DurableObjectState, private readonly env: Env) {}
  async fetch(_request: Request) { return new Response(JSON.stringify({ ok: true, coordinator: this.state.id.toString() }), { headers: { 'content-type': 'application/json' } }); }
}

export default { async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
  ctx.waitUntil(monitorMaintenance(env).catch(() => { console.error('RB_MONITOR_MAINTENANCE_FAILED'); }));
}, async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') {
    const origin = request.headers.get('origin');
    const headers: Record<string, string> = { 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS', 'access-control-max-age': '600' };
    if (origin && origin === new URL(request.url).origin) { headers['access-control-allow-origin'] = origin; headers.vary = 'Origin'; }
    return new Response(null, { headers });
  }
  try {
    const monitor = await monitorRoutes(request, env, requireTenant);
    if (monitor) return monitor;
    const mobile = await mobileRoutes(request, env, requireTenant);
    if (mobile) return mobile;
    if (url.pathname === '/health' || url.pathname === '/api/v1/health') return json({ status: 'online', service: 'RB Gestão Financeira', apiVersion: '1', environment: env.ENVIRONMENT || 'production' });
    if (url.pathname === '/api/v1/payments/mercadopago/webhook' && request.method === 'POST') {
      const input = await body(request); const dataId = url.searchParams.get('data.id') || String((input.data as Record<string, unknown> | undefined)?.id || '');
      const mp = await mercadoPagoConfig(env);
      if (!mp.accessToken || !mp.webhookSecret) return json({ error: 'Mercado Pago ainda não configurado.' }, 503);
      if (!await mercadoPagoSignatureValid(request, mp.webhookSecret, dataId)) return json({ error: 'Assinatura de webhook inválida.' }, 401);
      if (String(input.type || input.topic || '') !== 'payment' || !dataId) return json({ ok: true });
      const paymentResponse = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, { headers: { authorization: `Bearer ${mp.accessToken}` } });
      if (!paymentResponse.ok) return json({ error: 'Não foi possível consultar o pagamento.' }, 502);
      const payment = await paymentResponse.json() as { id?: number; status?: string; transaction_amount?: number; external_reference?: string; date_approved?: string; money_release_date?: string };
      const reference = String(payment.external_reference || '');
      const record = await env.DB.prepare('SELECT id,tenant_id,user_id,plan,amount_cents,status FROM subscription_payments WHERE id=? AND provider=?').bind(reference, 'mercadopago').first<{ id: string; tenant_id: string; user_id: string; plan: string; amount_cents: number; status: string }>();
      if (!record) return json({ ok: true });
      const amountCents = Math.round(Number(payment.transaction_amount || 0) * 100);
      if (amountCents !== Number(record.amount_cents)) return json({ error: 'Valor do pagamento não confere.' }, 400);
      const now = new Date().toISOString();
      if (payment.status === 'approved' && !['paid', 'paid_pending_approval'].includes(record.status)) {
        const definition = await env.DB.prepare('SELECT duration_days AS durationDays,perpetual FROM plan_catalog WHERE code=?').bind(record.plan).first<{ durationDays: number | null; perpetual: number }>();
        if (definition?.perpetual || record.plan === 'VIP') {
          await env.DB.batch([
            env.DB.prepare('UPDATE subscription_payments SET status=?,paid_at=?,updated_at=? WHERE id=? AND status=?').bind('paid_pending_approval', payment.date_approved || now, now, record.id, record.status),
            env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), record.tenant_id, record.user_id, 'subscription.vip.awaiting_approval', JSON.stringify({ paymentId: dataId, plan: record.plan, activationWindowHours: 24 }), now)
          ]);
        } else {
          const current = await env.DB.prepare('SELECT plan_expires_at FROM users WHERE id=? AND tenant_id=?').bind(record.user_id, record.tenant_id).first<{ plan_expires_at: string | null }>();
          const currentExpiry = current?.plan_expires_at && Date.parse(current.plan_expires_at) > Date.now() ? Date.parse(current.plan_expires_at) : Date.now();
          const nextExpiry = new Date(currentExpiry + Number(definition?.durationDays || 30) * 86400000).toISOString();
          await env.DB.batch([
            env.DB.prepare('UPDATE subscription_payments SET status=?,paid_at=?,updated_at=? WHERE id=? AND status=?').bind('paid', payment.date_approved || now, now, record.id, record.status),
            env.DB.prepare('UPDATE users SET plan=?,plan_expires_at=?,status=? WHERE id=? AND tenant_id=?').bind(record.plan, nextExpiry, 'active', record.user_id, record.tenant_id),
            env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), record.tenant_id, record.user_id, 'subscription.payment.approved', JSON.stringify({ paymentId: dataId, plan: record.plan, expiresAt: nextExpiry }), now)
          ]);
        }
      } else if (payment.status && ['rejected', 'cancelled', 'refunded', 'charged_back'].includes(payment.status) && record.status !== 'paid') {
        await env.DB.prepare('UPDATE subscription_payments SET status=?,updated_at=? WHERE id=? AND status<>?').bind(payment.status, now, record.id, 'paid').run();
      }
      return json({ ok: true });
    }
    if (url.pathname === '/api/v1/auth/register' && request.method === 'POST') {
      const input = await body(request); const name = String(input.name || '').trim(); const email = normalizeEmail(input.email); const password = String(input.password || '');
      if (name.length < 2 || !validEmail(email) || password.length < 8) return json({ error: 'Informe um nome, um e-mail válido e uma senha de pelo menos 8 caracteres.' }, 400);
      const existing = await env.DB.prepare('SELECT id FROM users WHERE lower(email)=lower(?)').bind(email).first<{ id: string }>(); if (existing) return json({ error: 'Este e-mail já está cadastrado.' }, 409);
      const now = new Date().toISOString(); const tenantId = id(); const userId = id(); const sessionId = id(); const token = `${id()}${id()}`; const hash = await passwordHash(password);
      await env.DB.batch([
        env.DB.prepare('INSERT INTO tenants (id,name,status,created_at) VALUES (?,?,?,?)').bind(tenantId, `Conta de ${name}`, 'active', now),
        env.DB.prepare('INSERT INTO users (id,tenant_id,name,email,password_hash,role,status,created_at,plan,plan_expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(userId, tenantId, name, email, hash, 'owner', 'active', now, 'FREE', new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString()),
        env.DB.prepare('INSERT INTO tenant_memberships (id,tenant_id,user_id,role,status,permissions_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(id(), tenantId, userId, 'owner', 'active', '{"all":true}', now, now),
        env.DB.prepare('INSERT INTO tenant_security (tenant_id,idle_timeout_seconds,updated_at) VALUES (?,?,?)').bind(tenantId, 3600, now),
        env.DB.prepare('INSERT INTO sessions (id,user_id,token_hash,expires_at,last_activity_at,created_at) VALUES (?,?,?,?,?,?)').bind(sessionId, userId, await tokenHash(token), new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(), now, now)
      ]);
      return sessionResponse(token, { userId, tenantId, role: 'owner' });
    }
    if (url.pathname === '/api/v1/auth/login' && request.method === 'POST') {
      const input = await body(request); const email = normalizeEmail(input.email); const password = String(input.password || '');
      const user = await env.DB.prepare('SELECT id,tenant_id,role,password_hash,status FROM users WHERE lower(email)=lower(?) LIMIT 1').bind(email).first<{ id: string; tenant_id: string; role: string; password_hash: string; status: string }>();
      if (!user || user.status !== 'active' || !(await verifyPassword(password, user.password_hash))) return json({ error: 'E-mail ou senha inválidos.' }, 401);
      const token = `${id()}${id()}`; const now = new Date().toISOString(); await env.DB.prepare('INSERT INTO sessions (id,user_id,token_hash,expires_at,last_activity_at,created_at) VALUES (?,?,?,?,?,?)').bind(id(), user.id, await tokenHash(token), new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(), now, now).run();
      return sessionResponse(token, { userId: user.id, tenantId: user.tenant_id, role: user.role });
    }
    if (url.pathname === '/api/v1/auth/logout' && request.method === 'POST') { const context = await requireTenant(request, env); await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE id=?').bind(new Date().toISOString(), context.sessionId).run(); return json({ ok: true }); }
    if (url.pathname === '/api/v1/auth/activity' && request.method === 'POST') { const context = await requireTenant(request, env); const now = new Date().toISOString(); await env.DB.prepare('UPDATE sessions SET last_activity_at=? WHERE id=? AND revoked_at IS NULL').bind(now, context.sessionId).run(); return json({ ok:true, idleTimeoutSeconds:context.idleTimeoutSeconds, lastActivityAt:now }); }
    if (url.pathname === '/api/v1/me' && request.method === 'GET') { const context = await requireTenant(request, env); return json(context); }
    if (url.pathname === '/api/v1/account' && request.method === 'GET') {
      const context = await requireTenant(request, env);
      const account = await env.DB.prepare("SELECT u.id,u.tenant_id,u.name,u.email,u.role,COALESCE(owner.plan,u.plan) AS plan,COALESCE(owner.plan_expires_at,u.plan_expires_at) AS plan_expires_at,u.status,u.created_at,p.phone,p.avatar_url,p.email_verified_at,(SELECT COUNT(*) FROM devices d WHERE d.user_id=u.id AND d.tenant_id=u.tenant_id AND d.revoked_at IS NULL) AS device_count FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN tenant_memberships owner_membership ON owner_membership.tenant_id=u.tenant_id AND owner_membership.role='owner' AND owner_membership.status='active' LEFT JOIN users owner ON owner.id=owner_membership.user_id WHERE u.id=? AND u.tenant_id=?").bind(context.userId, context.tenantId).first<{ plan: string; plan_expires_at: string | null; status: string }>();
      if (!account) return json({ error: 'Conta não encontrada.' }, 404);
      const planDefinition = await env.DB.prepare('SELECT permissions_json,limits_json FROM plan_catalog WHERE code=?').bind(account.plan).first<{ permissions_json: string; limits_json: string }>();
      const expired = account.plan !== 'VIP' && account.plan_expires_at && Date.parse(account.plan_expires_at) <= Date.now();
      return json({ ...account, membership_role: context.membershipRole, user_permissions: context.permissions, can_manage_users: canManageUsers(context), plan_permissions: jsonObject(planDefinition?.permissions_json), plan_limits: jsonObject(planDefinition?.limits_json), subscription_status: expired ? 'expired' : account.status });
    }
    if (url.pathname === '/api/v1/account/security' && request.method === 'GET') { const context=await requireTenant(request,env); return json({ idleTimeoutSeconds:context.idleTimeoutSeconds, minimum:300, maximum:43200, canConfigure:canManageUsers(context) }); }
    if (url.pathname === '/api/v1/account/security' && request.method === 'PUT') {
      const context=await requireTenant(request,env); if(!canManageUsers(context))return json({error:'Sem permissão para alterar a segurança da conta.'},403);
      const seconds=Math.round(Number((await body(request)).idleTimeoutSeconds)); if(!Number.isInteger(seconds)||seconds<300||seconds>43200)return json({error:'Informe um período entre 5 minutos e 12 horas.'},400);
      const now=new Date().toISOString(); await env.DB.batch([env.DB.prepare('UPDATE tenant_security SET idle_timeout_seconds=?,updated_at=? WHERE tenant_id=?').bind(seconds,now,context.tenantId),env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(),context.tenantId,context.userId,'tenant.security.idle_timeout.updated',JSON.stringify({seconds}),now)]); return json({ok:true,idleTimeoutSeconds:seconds});
    }
    if (url.pathname === '/api/v1/account/users' && request.method === 'GET') {
      const context=await requireTenant(request,env); if(!canManageUsers(context))return json({error:'Sem permissão para administrar usuários.'},403);
      const rows=await env.DB.prepare('SELECT u.id,u.name,u.email,u.status,m.role,m.status AS membership_status,m.permissions_json,m.profile_id,m.created_at FROM tenant_memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=? ORDER BY CASE m.role WHEN \'owner\' THEN 0 WHEN \'admin\' THEN 1 ELSE 2 END,u.name').bind(context.tenantId).all();
      return json({ users:(rows.results||[]).map((row:any)=>({id:row.id,name:row.name,email:row.email,status:row.membership_status,role:row.role,permissions:jsonObject(row.permissions_json),profileId:row.profile_id||null,createdAt:row.created_at,isCurrent:row.id===context.userId})) });
    }
    if (url.pathname === '/api/v1/account/users' && request.method === 'POST') {
      const context=await requireTenant(request,env); if(!canManageUsers(context))return json({error:'Sem permissão para administrar usuários.'},403);
      const input=await body(request),name=String(input.name||'').trim(),email=normalizeEmail(input.email),rawPassword=String(input.password||''),role=['admin','user'].includes(String(input.role))?String(input.role):'user',profileId=String(input.profileId||'').trim()||null,permissions=jsonObject(input.permissions);
      if(name.length<2||!validEmail(email)||rawPassword.length<8)return json({error:'Informe nome, e-mail válido e senha de pelo menos 8 caracteres.'},400);
      const existing=await env.DB.prepare('SELECT id FROM users WHERE lower(email)=lower(?)').bind(email).first();if(existing)return json({error:'Este e-mail já está cadastrado.'},409);
      const now=new Date().toISOString(),userId=id(); await env.DB.batch([env.DB.prepare('INSERT INTO users (id,tenant_id,name,email,password_hash,role,status,created_at,plan,plan_expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(userId,context.tenantId,name,email,await passwordHash(rawPassword),role,'active',now,'FREE',null),env.DB.prepare('INSERT INTO tenant_memberships (id,tenant_id,user_id,role,status,permissions_json,profile_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id(),context.tenantId,userId,role,'active',JSON.stringify(permissions),profileId,now,now),env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(),context.tenantId,context.userId,'tenant.user.created',JSON.stringify({targetUserId:userId,role,profileId}),now)]); return json({ok:true,id:userId},201);
    }
    if (url.pathname.startsWith('/api/v1/account/users/') && request.method === 'PUT') {
      const context=await requireTenant(request,env); if(!canManageUsers(context))return json({error:'Sem permissão para administrar usuários.'},403);const userId=decodeURIComponent(url.pathname.split('/').pop()||'');const target=await env.DB.prepare('SELECT m.role,m.status FROM tenant_memberships m WHERE m.tenant_id=? AND m.user_id=?').bind(context.tenantId,userId).first<{role:string;status:string}>();if(!target)return json({error:'Usuário não encontrado.'},404);
      const input=await body(request),name=String(input.name||'').trim(),role=userId===context.userId&&target.role==='owner'?'owner':(['admin','user'].includes(String(input.role))?String(input.role):target.role),status=['active','blocked'].includes(String(input.status))?String(input.status):target.status,profileIdProvided=input.profileId!==undefined,profileId=profileIdProvided?(String(input.profileId||'').trim()||null):null,permissions=input.permissions===undefined?undefined:jsonObject(input.permissions),now=new Date().toISOString();if(name.length<2)return json({error:'Informe um nome válido.'},400);if(target.role==='owner'&&(status!=='active'||role!=='owner'))return json({error:'O titular da conta não pode ser bloqueado ou rebaixado.'},409);
      const statements=[env.DB.prepare('UPDATE users SET name=?,status=? WHERE id=? AND tenant_id=?').bind(name,status,userId,context.tenantId),env.DB.prepare('UPDATE tenant_memberships SET role=?,status=?,permissions_json=COALESCE(?,permissions_json),profile_id=CASE WHEN ? THEN ? ELSE profile_id END,updated_at=? WHERE tenant_id=? AND user_id=?').bind(role,status,permissions===undefined?null:JSON.stringify(permissions),profileIdProvided?1:0,profileId,now,context.tenantId,userId),env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(),context.tenantId,context.userId,'tenant.user.updated',JSON.stringify({targetUserId:userId,role,status}),now)];if(status==='blocked')statements.push(env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').bind(now,userId));await env.DB.batch(statements);return json({ok:true});
    }
    if (url.pathname === '/api/v1/account/device' && request.method === 'POST') {
      const context = await requireTenant(request, env); const input = await body(request);
      const installationId = String(input.installationId || '');
      if (!/^[a-f0-9-]{36}$/i.test(installationId)) return json({ error: 'Identificador de instalação inválido.' }, 400);
      const deviceId = await tokenHash(context.userId + ':' + installationId);
      const ua = request.headers.get('user-agent') || '';
      const browser = /Edg/i.test(ua) ? 'Edge' : /Firefox/i.test(ua) ? 'Firefox' : /Chrome|CriOS/i.test(ua) ? 'Chrome' : /Safari/i.test(ua) ? 'Safari' : 'Navegador';
      const platform = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Macintosh/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'Web';
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO devices (id,tenant_id,user_id,name,platform,app_version,last_seen_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET last_seen_at=excluded.last_seen_at,app_version=excluded.app_version,revoked_at=NULL WHERE devices.user_id=excluded.user_id AND devices.tenant_id=excluded.tenant_id').bind(deviceId, context.tenantId, context.userId, browser + ' · ' + platform, platform, String(input.appVersion || '').slice(0, 30), now),
        env.DB.prepare('UPDATE sessions SET device_id=? WHERE id=? AND user_id=? AND revoked_at IS NULL').bind(deviceId, context.sessionId, context.userId)
      ]);
      return json({ ok: true, deviceId });
    }
    if (url.pathname === '/api/v1/account/verification' && request.method === 'POST') {
      const context = await requireTenant(request, env);
      const profile = await env.DB.prepare('SELECT email_verified_at FROM user_profiles WHERE user_id=?').bind(context.userId).first<{ email_verified_at: string | null }>();
      if (profile?.email_verified_at) return json({ ok: true, message: 'E-mail já verificado.' });
      return json({ error: 'O envio de verificação por e-mail ainda não está configurado.' }, 503);
    }
    if (url.pathname === '/api/v1/account/checkout' && request.method === 'POST') {
      const context = await requireTenant(request, env); const input = await body(request); const plan = adminPlan(input.plan);
      if (!plan) return json({ error: 'Escolha um plano válido.' }, 400);
      const selectedPlan = plan;
      const mp = await mercadoPagoConfig(env); if (!mp.accessToken) return json({ error: 'Mercado Pago ainda não está configurado no servidor.' }, 503);
      const planDefinition = await env.DB.prepare('SELECT amount_cents AS amountCents,active FROM plan_catalog WHERE code=?').bind(selectedPlan).first<{ amountCents: number; active: number }>();
      const amount = Number(planDefinition?.amountCents || 0) / 100; if (!planDefinition || !planDefinition.active || !Number.isFinite(amount) || amount <= 0) return json({ error: 'O valor deste plano ainda não foi configurado.' }, 503);
      const requestedMethod = String(input.paymentMethod || 'pix').toLowerCase();
      if (!['pix', 'card'].includes(requestedMethod)) return json({ error: 'Forma de pagamento inválida.' }, 400);
      if (requestedMethod === 'card' && !mp.cardEnabled) return json({ error: 'Pagamento por cartão está desativado pelo administrador.' }, 403);
      if (requestedMethod === 'pix' && !mp.pixEnabled) return json({ error: 'Pagamento por Pix está desativado pelo administrador.' }, 403);
      const paymentId = id(); const now = new Date().toISOString(); const dueAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); const reference = paymentId;
      await env.DB.prepare('INSERT INTO subscription_payments (id,tenant_id,user_id,plan,amount_cents,currency,status,provider,due_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(paymentId, context.tenantId, context.userId, selectedPlan, Math.round(amount * 100), 'BRL', 'pending', 'mercadopago', dueAt, now, now).run();
      const payerEmail = (await env.DB.prepare('SELECT email FROM users WHERE id=? AND tenant_id=?').bind(context.userId, context.tenantId).first<{ email: string }>())?.email;
      const notificationUrl = mp.notificationUrl || `${url.origin}/api/v1/payments/mercadopago/webhook`;
      const preference = requestedMethod === 'card';
      const paymentBody = preference ? { items: [{ id: selectedPlan, title: `RB Gestão ${selectedPlan}`, quantity: 1, currency_id: 'BRL', unit_price: amount }], payer: { email: payerEmail }, external_reference: reference, notification_url: notificationUrl, back_urls: { success: `${url.origin}/app-clone/`, pending: `${url.origin}/app-clone/`, failure: `${url.origin}/app-clone/` }, auto_return: 'approved', payment_methods: { installments: 12 } } : { transaction_amount: amount, description: `RB Gestão ${selectedPlan}`, payment_method_id: 'pix', payer: { email: payerEmail }, external_reference: reference, notification_url: notificationUrl, date_of_expiration: dueAt };
      const mpResponse = await fetch(preference ? 'https://api.mercadopago.com/checkout/preferences' : 'https://api.mercadopago.com/v1/payments', { method: 'POST', headers: { authorization: `Bearer ${mp.accessToken}`, 'content-type': 'application/json', 'x-idempotency-key': paymentId }, body: JSON.stringify(paymentBody) });
      const mpBody = await mpResponse.json().catch(() => ({})) as Record<string, unknown>;
      if (!mpResponse.ok) { await env.DB.prepare('UPDATE subscription_payments SET status=?,updated_at=? WHERE id=?').bind('failed', new Date().toISOString(), paymentId).run(); return json({ error: `Mercado Pago recusou a criação do pagamento ${preference ? 'com cartão' : 'Pix'}.` }, 502); }
      if (preference) return json({ ok: true, paymentId, plan: selectedPlan, amount, method: 'card', checkoutUrl: String(mpBody.init_point || mpBody.sandbox_init_point || ''), status: 'pending', expiresAt: dueAt });
      const transactionDetails = (mpBody.point_of_interaction as Record<string, unknown> | undefined)?.transaction_data as Record<string, unknown> | undefined;
      await env.DB.prepare('UPDATE subscription_payments SET provider_reference=?,receipt_url=?,qr_code=?,qr_code_base64=?,updated_at=? WHERE id=?').bind(String(mpBody.id || ''), String(transactionDetails?.ticket_url || ''), String(transactionDetails?.qr_code || ''), String(transactionDetails?.qr_code_base64 || ''), new Date().toISOString(), paymentId).run();
      return json({ ok: true, paymentId, plan: selectedPlan, amount, status: mpBody.status || 'pending', qrCode: transactionDetails?.qr_code || '', qrCodeBase64: transactionDetails?.qr_code_base64 || '', ticketUrl: transactionDetails?.ticket_url || '', expiresAt: dueAt });
    }
    if (url.pathname === '/api/v1/account/plans' && request.method === 'GET') {
      await requireTenant(request, env);
      const result = await env.DB.prepare('SELECT code,name,amount_cents AS amountCents,duration_days AS durationDays,perpetual,active,permissions_json AS permissionsJson,limits_json AS limitsJson FROM plan_catalog WHERE active=1 ORDER BY amount_cents,code').all();
      return json({ plans: result.results.map((plan) => ({ ...plan, amountCents: Number(plan.amountCents || 0), durationDays: plan.durationDays == null ? null : Number(plan.durationDays), perpetual: Boolean(plan.perpetual), active: Boolean(plan.active), permissions: jsonObject(plan.permissionsJson), limits: jsonObject(plan.limitsJson) })) });
    }
    if (url.pathname === '/api/v1/account/legal' && request.method === 'GET') {
      await requireTenant(request, env);
      const safeLink = (value?: string) => { try { const link = new URL(value || ''); return link.protocol === 'https:' ? link.href : null; } catch { return null; } };
      const terms = safeLink(env.TERMS_URL), privacy = safeLink(env.PRIVACY_URL);
      return json({ terms: terms || `${url.origin}/legal/terms.html`, privacy: privacy || `${url.origin}/legal/privacy.html` });
    }
    if (url.pathname === '/api/v1/account/profile' && request.method === 'PUT') {
      const context = await requireTenant(request, env); const input = await body(request);
      const name = String(input.name || '').trim(); const phone = String(input.phone || '').trim(); const avatarUrl = String(input.avatarUrl || '').trim();
      if (name.length < 2 || name.length > 120) return json({ error: 'Informe um nome válido.' }, 400);
      if (avatarUrl.length > 500) return json({ error: 'Avatar inválido.' }, 400);
      if (phone.length > 30) return json({ error: 'Telefone inválido.' }, 400);
      if (avatarUrl) { try { if (new URL(avatarUrl).protocol !== 'https:') return json({ error: 'Use um endereço HTTPS para o avatar.' }, 400); } catch { return json({ error: 'Avatar inválido.' }, 400); } }
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET name=? WHERE id=? AND tenant_id=?').bind(name, context.userId, context.tenantId),
        env.DB.prepare('INSERT INTO user_profiles (user_id,phone,avatar_url,updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone,avatar_url=excluded.avatar_url,updated_at=excluded.updated_at').bind(context.userId, phone || null, avatarUrl || null, now),
        env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), context.tenantId, context.userId, 'account.profile.updated', JSON.stringify({ fields: ['name', 'phone', 'avatar_url'] }), now)
      ]);
      return json({ ok: true });
    }
    if (url.pathname === '/api/v1/account/password' && request.method === 'POST') {
      const context = await requireTenant(request, env); const input = await body(request); const current = String(input.currentPassword || ''); const next = String(input.newPassword || '');
      if (next.length < 8) return json({ error: 'A nova senha deve ter pelo menos 8 caracteres.' }, 400);
      const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id=? AND tenant_id=?').bind(context.userId, context.tenantId).first<{ password_hash: string }>();
      if (!row || !(await verifyPassword(current, row.password_hash))) return json({ error: 'Senha atual inválida.' }, 400);
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET password_hash=? WHERE id=? AND tenant_id=?').bind(await passwordHash(next), context.userId, context.tenantId),
        env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND id<>? AND revoked_at IS NULL').bind(new Date().toISOString(), context.userId, context.sessionId),
        env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), context.tenantId, context.userId, 'account.password.updated', '{}', new Date().toISOString())
      ]);
      return json({ ok: true });
    }
    if (url.pathname === '/api/v1/account/subscription' && request.method === 'GET') {
      const context = await requireTenant(request, env);
      const account = await env.DB.prepare('SELECT plan,plan_expires_at,status,created_at FROM users WHERE id=? AND tenant_id=?').bind(context.userId, context.tenantId).first();
      const payments = await env.DB.prepare('SELECT id,plan,amount_cents,currency,status,provider,provider_reference,due_at,paid_at,receipt_url,created_at FROM subscription_payments WHERE user_id=? AND tenant_id=? ORDER BY created_at DESC LIMIT 100').bind(context.userId, context.tenantId).all();
      return json({ subscription: account || {}, payments: payments.results });
    }
    if (url.pathname === '/api/v1/account/devices' && request.method === 'GET') {
      const context = await requireTenant(request, env); const devices = await env.DB.prepare('SELECT id,name,platform,app_version,last_seen_at,revoked_at FROM devices WHERE user_id=? AND tenant_id=? ORDER BY last_seen_at DESC').bind(context.userId, context.tenantId).all();
      const sessions = await env.DB.prepare('SELECT id,device_id,expires_at,created_at,revoked_at FROM sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC').bind(context.userId, new Date().toISOString()).all();
      return json({ devices: devices.results, sessions: sessions.results.map((s) => ({ ...s, current: s.id === context.sessionId })) });
    }
    if (url.pathname.startsWith('/api/v1/account/devices/') && request.method === 'POST') {
      const context = await requireTenant(request, env); const deviceId = url.pathname.split('/').pop() || ''; if (!deviceId) return json({ error: 'Dispositivo inválido.' }, 400);
      const input = await body(request); const action = String(input.action || 'revoke'); const now = new Date().toISOString();
      if (action !== 'revoke') return json({ error: 'Ação de dispositivo inválida.' }, 400);
      const device = await env.DB.prepare('SELECT id FROM devices WHERE id=? AND user_id=? AND tenant_id=?').bind(deviceId, context.userId, context.tenantId).first(); if (!device) return json({ error: 'Dispositivo não encontrado.' }, 404);
      await env.DB.batch([env.DB.prepare('UPDATE devices SET revoked_at=? WHERE id=? AND user_id=? AND tenant_id=?').bind(now, deviceId, context.userId, context.tenantId), env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE device_id=? AND user_id=? AND revoked_at IS NULL').bind(now, deviceId, context.userId)]);
      return json({ ok: true });
    }
    if (url.pathname.startsWith('/api/v1/account/sessions/') && request.method === 'POST') {
      const context = await requireTenant(request, env); const sessionId = url.pathname.split('/').pop() || ''; if (!sessionId || sessionId === context.sessionId) return json({ error: 'A sessão atual deve ser encerrada pelo logout.' }, 400);
      const result = await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL').bind(new Date().toISOString(), sessionId, context.userId).run(); return result.meta.changes ? json({ ok: true }) : json({ error: 'Sessão não encontrada.' }, 404);
    }
    if (url.pathname === '/api/v1/tenant/summary' && request.method === 'GET') { const context = await requireTenant(request, env); const result = await env.DB.prepare('SELECT COUNT(*) AS records FROM financial_records WHERE tenant_id=?').bind(context.tenantId).first<{ records: number }>(); return json({ tenantId: context.tenantId, records: Number(result?.records || 0) }); }
    if (url.pathname === '/api/v1/records' && request.method === 'GET') { const context = await requireTenant(request, env); const kind = url.searchParams.get('kind'); const result = kind ? await env.DB.prepare('SELECT id,kind,payload_json,created_at,updated_at FROM financial_records WHERE tenant_id=? AND kind=? ORDER BY updated_at DESC').bind(context.tenantId, kind).all() : await env.DB.prepare('SELECT id,kind,payload_json,created_at,updated_at FROM financial_records WHERE tenant_id=? ORDER BY updated_at DESC').bind(context.tenantId).all(); return json({ records: result.results }); }
    if (url.pathname === '/api/v1/records' && request.method === 'POST') { const context = await requireTenant(request, env); const input = await body(request); const recordId = String(input.id || id()); const kind = String(input.kind || 'general'); const payload = JSON.stringify(input.payload ?? {}); const now = new Date().toISOString(); await env.DB.prepare('INSERT INTO financial_records (id,tenant_id,kind,payload_json,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json,updated_at=excluded.updated_at WHERE financial_records.tenant_id=excluded.tenant_id').bind(recordId, context.tenantId, kind, payload, now, now).run(); return json({ ok: true, id: recordId, tenantId: context.tenantId }); }
    if (url.pathname === '/api/v1/import/desktop' && request.method === 'POST') {
      const context = await requireTenant(request, env); const input = await body(request); const profileStore = (input.profileStore && typeof input.profileStore === 'object') ? input.profileStore as Record<string, unknown> : null;
      const format = String(input.format || ''); if (!profileStore || (format && !format.startsWith('rb-gestao-profiles-'))) return json({ error: 'Arquivo de base inválido. Exporte a base pelo aplicativo Windows.' }, 400);
      if (!Array.isArray(profileStore.profiles) || !profileStore.sharedData || typeof profileStore.sharedData !== 'object') return json({ error: 'O arquivo deve conter os perfis e os dados compartilhados exportados pelo desktop.' }, 400);
      const serialized = JSON.stringify(profileStore); if (serialized.length > 900000) return json({ error: 'A base excede o limite permitido para importação.' }, 413);
      const now = new Date().toISOString(); const recordId = `${context.tenantId}:desktop-profile-store`;
      const legacy = env.DB.prepare('INSERT INTO financial_records (id,tenant_id,kind,payload_json,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json,updated_at=excluded.updated_at WHERE financial_records.tenant_id=excluded.tenant_id').bind(recordId, context.tenantId, 'desktop_backup', serialized, now, now);
      await importMobileStore(env, context.tenantId, profileStore, legacy);
      const importedStore = profileStore as { sharedData?: unknown };
      const shared = importedStore.sharedData && typeof importedStore.sharedData === 'object' ? importedStore.sharedData as Record<string, unknown> : {};
      return json({ ok: true, tenantId: context.tenantId, recordId, importedCollections: Object.keys(shared).length, importedAt: now });
    }
    if (url.pathname === '/api/v1/admin/mercadopago' && request.method === 'GET') {
      await requireAdmin(request, env); const mp = await mercadoPagoConfig(env); const row = await env.DB.prepare('SELECT access_token_enc,webhook_secret_enc,notification_url,pix_enabled,card_enabled,updated_at FROM mercadopago_config WHERE id=1').first<{ access_token_enc: string | null; webhook_secret_enc: string | null; notification_url: string | null; pix_enabled: number; card_enabled: number; updated_at: string }>().catch(() => null);
      return json({ configured: Boolean(mp.accessToken && mp.webhookSecret), accessTokenConfigured: Boolean(mp.accessToken), webhookSecretConfigured: Boolean(mp.webhookSecret), notificationUrl: row?.notification_url || env.MP_NOTIFICATION_URL || `${url.origin}/api/v1/payments/mercadopago/webhook`, pixEnabled: mp.pixEnabled, cardEnabled: mp.cardEnabled, updatedAt: row?.updated_at || null, secureStorage: Boolean(env.MP_CONFIG_KEY) });
    }
    if (url.pathname === '/api/v1/admin/mercadopago' && request.method === 'PUT') {
      const context = await requireAdmin(request, env); const input = await body(request); if (!env.MP_CONFIG_KEY) return json({ error: 'Configure primeiro o segredo MP_CONFIG_KEY no Cloudflare para habilitar o armazenamento seguro.' }, 503);
      const current = await env.DB.prepare('SELECT access_token_enc,webhook_secret_enc,notification_url,pix_enabled,card_enabled FROM mercadopago_config WHERE id=1').first<{ access_token_enc: string | null; webhook_secret_enc: string | null; notification_url: string | null; pix_enabled: number; card_enabled: number }>().catch(() => null);
      const accessToken = String(input.accessToken || '').trim(); const webhookSecret = String(input.webhookSecret || '').trim(); const notificationUrl = String(input.notificationUrl || '').trim();
      if (notificationUrl) { try { if (new URL(notificationUrl).protocol !== 'https:') return json({ error: 'A URL de notificações deve usar HTTPS.' }, 400); } catch { return json({ error: 'URL de notificações inválida.' }, 400); } }
      const now = new Date().toISOString(); const accessEnc = accessToken ? await encryptConfig(env, accessToken) : current?.access_token_enc || null; const webhookEnc = webhookSecret ? await encryptConfig(env, webhookSecret) : current?.webhook_secret_enc || null;
      await env.DB.batch([env.DB.prepare('INSERT INTO mercadopago_config (id,access_token_enc,webhook_secret_enc,notification_url,pix_enabled,card_enabled,updated_at) VALUES (1,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET access_token_enc=excluded.access_token_enc,webhook_secret_enc=excluded.webhook_secret_enc,notification_url=excluded.notification_url,pix_enabled=excluded.pix_enabled,card_enabled=excluded.card_enabled,updated_at=excluded.updated_at').bind(accessEnc, webhookEnc, notificationUrl || current?.notification_url || null, input.pixEnabled === false ? 0 : 1, input.cardEnabled === false ? 0 : 1, now), env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), context.tenantId, context.userId, 'admin.mercadopago.updated', JSON.stringify({ accessTokenChanged: Boolean(accessToken), webhookSecretChanged: Boolean(webhookSecret), pixEnabled: input.pixEnabled !== false, cardEnabled: input.cardEnabled !== false }), now)]);
      return json({ ok: true, updatedAt: now });
    }
    if (url.pathname === '/api/v1/admin/plans' && request.method === 'GET') {
      await requireAdmin(request, env); const result = await env.DB.prepare('SELECT code,name,amount_cents AS amountCents,duration_days AS durationDays,perpetual,active,permissions_json AS permissionsJson,limits_json AS limitsJson,created_at AS createdAt,updated_at AS updatedAt FROM plan_catalog ORDER BY code').all();
      return json({ plans: result.results.map((plan) => ({ ...plan, perpetual: Boolean(plan.perpetual), active: Boolean(plan.active), permissions: jsonObject(plan.permissionsJson), limits: jsonObject(plan.limitsJson) })) });
    }
    if (url.pathname === '/api/v1/admin/plan-requests' && request.method === 'GET') {
      await requireAdmin(request, env);
      const result = await env.DB.prepare(`SELECT sp.id,sp.tenant_id AS tenantId,sp.user_id AS userId,sp.plan,sp.amount_cents AS amountCents,sp.currency,sp.status,sp.provider,sp.provider_reference AS providerReference,sp.paid_at AS paidAt,sp.created_at AS createdAt,u.name,u.email FROM subscription_payments sp JOIN users u ON u.id=sp.user_id AND u.tenant_id=sp.tenant_id WHERE sp.status='paid_pending_approval' ORDER BY sp.paid_at DESC`).all();
      return json({ requests: result.results });
    }
    if (url.pathname.startsWith('/api/v1/admin/plan-requests/') && request.method === 'POST') {
      const context = await requireAdmin(request, env); const parts = url.pathname.split('/'); const requestId = parts[parts.length - 2]; const action = parts[parts.length - 1];
      if (action !== 'approve' || !requestId) return json({ error: 'Ação inválida.' }, 400);
      const payment = await env.DB.prepare('SELECT id,tenant_id,user_id,plan,status FROM subscription_payments WHERE id=?').bind(requestId).first<{ id:string; tenant_id:string; user_id:string; plan:string; status:string }>();
      if (!payment || payment.status !== 'paid_pending_approval') return json({ error: 'Solicitação não encontrada ou já processada.' }, 404);
      const definition = await env.DB.prepare('SELECT duration_days AS durationDays,perpetual FROM plan_catalog WHERE code=? AND active=1').bind(payment.plan).first<{ durationDays:number|null; perpetual:number }>();
      if (!definition) return json({ error: 'Plano não encontrado ou desativado.' }, 409);
      const now = new Date().toISOString(); const expiry = definition.perpetual ? null : new Date(Date.now() + Number(definition.durationDays || 30) * 86400000).toISOString();
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET plan=?,plan_expires_at=?,status=? WHERE id=? AND tenant_id=?').bind(payment.plan, expiry, 'active', payment.user_id, payment.tenant_id),
        env.DB.prepare('UPDATE subscription_payments SET status=?,updated_at=? WHERE id=? AND status=?').bind('paid', now, payment.id, 'paid_pending_approval'),
        env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), payment.tenant_id, context.userId, 'admin.subscription.approved', JSON.stringify({ paymentId: payment.id, userId: payment.user_id, plan: payment.plan, perpetual: Boolean(definition.perpetual) }), now)
      ]);
      return json({ ok: true, plan: payment.plan, planExpiresAt: expiry });
    }
    if (url.pathname === '/api/v1/admin/plans' && request.method === 'POST') {
      const context = await requireAdmin(request, env); const input = await body(request); const code = String(input.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32); const name = String(input.name || code).trim().slice(0, 80); const amountCents = Math.max(0, Math.round(Number(input.amountCents || 0))); const perpetual = input.perpetual === true || input.perpetual === 'true'; const durationDays = perpetual ? null : Math.max(1, Math.min(3650, Number(input.durationDays || 30))); const now = new Date().toISOString();
      if (!code || !name) return json({ error: 'Código e nome do plano são obrigatórios.' }, 400);
      try { await env.DB.batch([env.DB.prepare('INSERT INTO plan_catalog (code,name,amount_cents,duration_days,perpetual,active,permissions_json,limits_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(code,name,amountCents,durationDays,perpetual?1:0, input.active===false?0:1,JSON.stringify(jsonObject(input.permissions)),JSON.stringify(jsonObject(input.limits)),now,now),env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(),context.tenantId,context.userId,'admin.plan.created',JSON.stringify({code,name}),now)]); } catch { return json({ error: 'Já existe um plano com este código.' }, 409); }
      return json({ ok: true, code }, 201);
    }
    if (url.pathname.startsWith('/api/v1/admin/plans/') && request.method === 'PUT') {
      const context = await requireAdmin(request, env); const code = decodeURIComponent(url.pathname.slice('/api/v1/admin/plans/'.length)).toUpperCase(); const input = await body(request); const name = String(input.name || code).trim().slice(0,80); const amountCents = Math.max(0,Math.round(Number(input.amountCents||0))); const perpetual=input.perpetual===true||input.perpetual==='true'; const durationDays=perpetual?null:Math.max(1,Math.min(3650,Number(input.durationDays||30))); const now=new Date().toISOString(); if(!name)return json({error:'Nome do plano é obrigatório.'},400); const existing=await env.DB.prepare('SELECT code FROM plan_catalog WHERE code=?').bind(code).first(); if(!existing)return json({error:'Plano não encontrado.'},404); await env.DB.batch([env.DB.prepare('UPDATE plan_catalog SET name=?,amount_cents=?,duration_days=?,perpetual=?,active=?,permissions_json=?,limits_json=?,updated_at=? WHERE code=?').bind(name,amountCents,durationDays,perpetual?1:0,input.active===false?0:1,JSON.stringify(jsonObject(input.permissions)),JSON.stringify(jsonObject(input.limits)),now,code),env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(),context.tenantId,context.userId,'admin.plan.updated',JSON.stringify({code,name,amountCents}),now)]); return json({ok:true});
    }
    if (url.pathname.startsWith('/api/v1/admin/plans/') && request.method === 'DELETE') {
      const context=await requireAdmin(request,env); const code=decodeURIComponent(url.pathname.slice('/api/v1/admin/plans/'.length)).toUpperCase(); if(['FREE','PRO','BUSINESS','VIP'].includes(code))return json({error:'Os quatro planos padrão não podem ser excluídos; desative-os ou edite suas permissões.'},400); const used=await env.DB.prepare('SELECT COUNT(*) AS value FROM users WHERE plan=?').bind(code).first<{value:number}>(); if(Number(used?.value||0)>0)return json({error:'Este plano possui contas vinculadas. Desative-o para preservar o histórico.'},409); await env.DB.prepare('DELETE FROM plan_catalog WHERE code=?').bind(code).run(); return json({ok:true});
    }
    if (url.pathname === '/api/v1/admin/clients' && request.method === 'GET') {
      await requireAdmin(request, env);
      const clients = await env.DB.prepare(`SELECT u.id,u.tenant_id AS tenantId,u.name,u.email,u.role,u.plan,u.plan_expires_at AS planExpiresAt,u.status,u.created_at AS createdAt,
        (SELECT COUNT(*) FROM devices d WHERE d.user_id=u.id AND d.tenant_id=u.tenant_id AND d.revoked_at IS NULL) AS devices
        FROM users u WHERE u.status <> 'deleted' ORDER BY u.created_at DESC`).all();
      return json({ clients: clients.results });
    }
    if (url.pathname === '/api/v1/admin/clients' && request.method === 'POST') {
      const context = await requireAdmin(request, env); const input = await body(request);
      const name = String(input.name || '').trim(); const email = normalizeEmail(input.email); const password = String(input.password || '');
      const plan = adminPlan(input.plan); const status = adminStatus(input.status); const planDefinition = plan ? await env.DB.prepare('SELECT perpetual,duration_days AS durationDays FROM plan_catalog WHERE code=? AND active=1').bind(plan).first<{perpetual:number;durationDays:number|null}>() : null; const expiry = plan && planDefinition ? adminExpiry(input.planExpiresAt, plan, planDefinition.durationDays, Boolean(planDefinition.perpetual)) : null;
      if (name.length < 2 || name.length > 120 || !email.includes('@') || email.length > 254 || password.length < 8 || password.length > 128) return json({ error: 'Nome, e-mail e senha de pelo menos 8 caracteres são obrigatórios.' }, 400);
      if (!plan || !planDefinition) return json({ error: 'Plano inválido ou desativado.' }, 400);
      if (!status) return json({ error: 'Status inválido.' }, 400);
      if (expiry?.error) return json({ error: expiry.error }, 400);
      const existing = await env.DB.prepare('SELECT id FROM users WHERE lower(email)=lower(?)').bind(email).first();
      if (existing) return json({ error: 'Este e-mail já está cadastrado.' }, 409);
      const now = new Date().toISOString(); const tenantId = id(); const userId = id();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO tenants (id,name,status,created_at) VALUES (?,?,?,?)').bind(tenantId, `Conta de ${name}`, 'active', now),
        env.DB.prepare('INSERT INTO users (id,tenant_id,name,email,password_hash,role,status,created_at,plan,plan_expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(userId, tenantId, name, email, await passwordHash(password), 'owner', status, now, plan, expiry?.value ?? null),
        env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), context.tenantId, context.userId, 'admin.client.created', JSON.stringify({ targetUserId: userId, targetTenantId: tenantId, email, plan, status }), now)
      ]);
      return json({ ok: true, client: { id: userId, tenantId, name, email, role: 'owner', plan, planExpiresAt: expiry?.value ?? null, status, createdAt: now, devices: 0 } }, 201);
    }
    if (url.pathname.startsWith('/api/v1/admin/clients/') && request.method === 'DELETE') {
      const context = await requireAdmin(request, env); const userId = decodeURIComponent(url.pathname.slice('/api/v1/admin/clients/'.length));
      if (!userId || userId.includes('/') || userId === context.userId) return json({ error: 'A conta administradora não pode ser excluída por esta tela.' }, 400);
      const target = await env.DB.prepare('SELECT id,tenant_id,role,name,email FROM users WHERE id=?').bind(userId).first<{ id: string; tenant_id: string; role: string; name: string; email: string }>();
      if (!target) return json({ error: 'Cliente não encontrado.' }, 404);
      if (target.role === 'admin') return json({ error: 'A conta administradora principal não pode ser excluída.' }, 400);
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), context.tenantId, context.userId, 'admin.client.deleted', JSON.stringify({ targetUserId: target.id, targetTenantId: target.tenant_id, email: target.email }), now),
        env.DB.prepare('UPDATE users SET status=? WHERE id=? AND tenant_id=?').bind('deleted', target.id, target.tenant_id),
        env.DB.prepare('UPDATE tenants SET status=? WHERE id=?').bind('deleted', target.tenant_id),
        env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').bind(now, target.id),
        env.DB.prepare('UPDATE devices SET revoked_at=? WHERE user_id=? AND tenant_id=? AND revoked_at IS NULL').bind(now, target.id, target.tenant_id),
        env.DB.prepare('DELETE FROM mobile_pairing_codes WHERE user_id=? AND tenant_id=?').bind(target.id, target.tenant_id),
        env.DB.prepare('UPDATE mobile_pairing_requests SET status=? WHERE user_id=? AND tenant_id=? AND status=?').bind('denied', target.id, target.tenant_id, 'pending')
      ]);
      return json({ ok: true, deletedUserId: target.id, preserved: true });
    }
    if (url.pathname.startsWith('/api/v1/admin/clients/') && request.method === 'PUT') {
      const context = await requireAdmin(request, env); const userId = decodeURIComponent(url.pathname.slice('/api/v1/admin/clients/'.length)); const input = await body(request);
      if (!userId || userId.includes('/')) return json({ error: 'Cliente inválido.' }, 400);
      const current = await env.DB.prepare('SELECT id,tenant_id,role FROM users WHERE id=?').bind(userId).first<{ id: string; tenant_id: string; role: string }>();
      if (!current) return json({ error: 'Cliente não encontrado.' }, 404);
      const name = String(input.name || '').trim(); const email = normalizeEmail(input.email); const password = String(input.password || '');
      const plan = adminPlan(input.plan); const status = adminStatus(input.status); const planDefinition = plan ? await env.DB.prepare('SELECT perpetual,duration_days AS durationDays FROM plan_catalog WHERE code=? AND active=1').bind(plan).first<{perpetual:number;durationDays:number|null}>() : null; const expiry = plan && planDefinition ? adminExpiry(input.planExpiresAt, plan, planDefinition.durationDays, Boolean(planDefinition.perpetual)) : null;
      if (name.length < 2 || name.length > 120 || !email.includes('@') || email.length > 254 || password.length > 128) return json({ error: 'Informe nome e e-mail válidos.' }, 400);
      if (password && password.length < 8) return json({ error: 'A nova senha deve ter pelo menos 8 caracteres.' }, 400);
      if (!plan || !planDefinition) return json({ error: 'Plano inválido ou desativado.' }, 400);
      if (!status) return json({ error: 'Status inválido.' }, 400);
      if (current.role === 'admin' && status !== 'active') return json({ error: 'A conta administradora principal não pode ser bloqueada por esta tela.' }, 400);
      if (expiry?.error) return json({ error: expiry.error }, 400);
      const duplicate = await env.DB.prepare('SELECT id FROM users WHERE lower(email)=lower(?) AND id<>?').bind(email, userId).first();
      if (duplicate) return json({ error: 'Este e-mail já está cadastrado.' }, 409);
      const now = new Date().toISOString();
      const statements = [
        env.DB.prepare('UPDATE users SET name=?,email=?,plan=?,plan_expires_at=?,status=? WHERE id=?').bind(name, email, plan, expiry?.value ?? null, status, userId),
        env.DB.prepare('UPDATE tenants SET name=? WHERE id=?').bind(`Conta de ${name}`, current.tenant_id),
        env.DB.prepare('INSERT INTO audit_events (id,tenant_id,user_id,action,metadata_json,created_at) VALUES (?,?,?,?,?,?)').bind(id(), context.tenantId, context.userId, 'admin.client.updated', JSON.stringify({ targetUserId: userId, targetTenantId: current.tenant_id, email, plan, status, passwordChanged: Boolean(password) }), now)
      ];
      if (password) statements.push(env.DB.prepare('UPDATE users SET password_hash=? WHERE id=?').bind(await passwordHash(password), userId));
      if (password || status === 'blocked') statements.push(env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').bind(now, userId));
      await env.DB.batch(statements);
      return json({ ok: true });
    }
    if (url.pathname === '/api/v1/admin/devices' && request.method === 'GET') {
      await requireAdmin(request, env);
      const devices = await env.DB.prepare(`SELECT d.id,d.name,d.platform,d.app_version AS appVersion,d.last_seen_at AS lastSeenAt,d.revoked_at AS revokedAt,u.name AS clientName,u.email AS clientEmail
        FROM devices d JOIN users u ON u.id=d.user_id AND u.status <> 'deleted' ORDER BY d.last_seen_at DESC`).all();
      return json({ devices: devices.results });
    }
    if (url.pathname === '/api/v1/admin/overview' && request.method === 'GET') { await requireAdmin(request, env); const clients = await env.DB.prepare('SELECT COUNT(*) AS value FROM users').first<{ value: number }>(); const devices = await env.DB.prepare('SELECT COUNT(*) AS value FROM devices WHERE revoked_at IS NULL').first<{ value: number }>(); return json({ clients: Number(clients?.value || 0), devices: Number(devices?.value || 0) }); }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Endpoint não encontrado' }, 404);
    if (url.pathname === '/financeiro' && env.ASSETS) return env.ASSETS.fetch(new Request(new URL('/financeiro.html', request.url), request));
    if (url.pathname === '/app' && env.ASSETS) return env.ASSETS.fetch(new Request(new URL('/app-clone/index.html', request.url), request));
    if (url.pathname === '/gestao' && env.ASSETS) return env.ASSETS.fetch(new Request(new URL('/gestao.html', request.url), request));
    if (url.pathname === '/admin' && env.ASSETS) return env.ASSETS.fetch(new Request(new URL('/index.html', request.url), request));
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return json({ error: 'Not found' }, 404);
  } catch (error) {
    if (error instanceof Response) return error;
    console.error(JSON.stringify({ code: 'SERVER_EXCEPTION', module: monitorModule(url.pathname) }));
    if (!url.pathname.includes('/monitor') && !url.pathname.includes('/ai-monitor')) ctx.waitUntil(recordMonitorError(env, { code: 'SERVER_EXCEPTION', module: monitorModule(url.pathname), stack: error instanceof Error ? error.stack : '' }, true).catch(() => { console.error('RB_MONITOR_RECORD_FAILED'); }));
    return json({ error: 'Erro interno' }, 500);
  }
} };
