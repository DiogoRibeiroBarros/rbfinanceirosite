import type { Env, TenantContext } from './index';

export type MonitorSecrets = { MONITOR_ADMIN_IDS?: string; MONITOR_GITHUB_TOKEN?: string; MONITOR_CONFIG_KEY?: string };
const REPO = 'DiogoRibeiroBarros/rbfinanceirosite';
const githubUrl = `https://github.com/${REPO}`;
type Config = { enabled: number; min_severity: string; auto_issues: number; daily_limit: number; retention_days: number; notifications: number; github_enabled: number; github_token_enc: string | null };
type Incident = { id: string; module: string; code: string; severity: string; message: string; stack: string; occurrences: number; first_seen: string; last_seen: string; status: string; issue_number: number | null; issue_state: string | null; issue_attempt: string | null; pr_number: number | null; pr_state: string | null; pr_sha: string | null; review_state: string | null; diagnosis: string; github_synced_at: string | null };
type Authorize = (request: Request, env: Env) => Promise<TenantContext>;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const fail = (message: string, status = 400): never => { throw json({ error: message }, status); };
const now = () => new Date().toISOString();
const MODULES = ['admin', 'auth', 'account', 'payments', 'mobile', 'sync', 'bills', 'app', 'api'];
const CODES: Record<string, { message: string; severity: string }> = {
  SERVER_EXCEPTION: { message: 'Exceção não tratada no servidor.', severity: 'critical' },
  CLIENT_EXCEPTION: { message: 'Falha de execução no navegador.', severity: 'error' },
  CLIENT_REJECTION: { message: 'Operação assíncrona não concluída no navegador.', severity: 'error' },
  COMMUNICATION_FAILURE: { message: 'Falha de comunicação com o serviço.', severity: 'warning' }
};
export function monitorAllowed(context: TenantContext, env: MonitorSecrets) {
  return context.role === 'admin' && (env.MONITOR_ADMIN_IDS || '').split(',').map(s => s.trim()).filter(Boolean).includes(context.userId);
}
export function monitorModule(path: string) {
  if (path.startsWith('/v2/') || path.startsWith('/api/v1/mobile')) return 'mobile';
  for (const module of ['admin', 'auth', 'account', 'payments']) if (path.startsWith(`/api/v1/${module}`)) return module;
  return path.includes('/store') || path.includes('/state') ? 'sync' : 'api';
}
// Only static file names + numeric positions survive. Never retain messages,
// function names, URLs, query strings, SQL, request bodies or financial values.
export function safeFrames(value: unknown) {
  const allowed = '(?:index|mobile|monitor)\\.ts|(?:app|admin-app|ai-monitor|web-sync|web-adapter|web-account-service|commercial-ui|storage-service|worker)\\.js';
  const pattern = new RegExp(`(?:^|[/\\s(])(${allowed}):(\\d{1,7}):(\\d{1,7})(?=[)\\s]|$)`, 'g');
  return [...String(value || '').slice(0, 8000).matchAll(pattern)].slice(0, 8).map(m => `${m[1]}:${m[2]}:${m[3]}`).join('\n');
}
export function safeTelemetry(input: Record<string, unknown>, server = false) {
  const code = String(input.code || '');
  if (!CODES[code] || (!server && code === 'SERVER_EXCEPTION')) return null;
  const module = MODULES.includes(String(input.module)) ? String(input.module) : 'app';
  return { code, module, ...CODES[code], stack: safeFrames(input.stack) };
}
async function config(env: Env) { return env.DB.prepare('SELECT * FROM ai_monitor_config WHERE id=1').first<Config>(); }
async function secretKey(env: Env) {
  const seed=env.MONITOR_CONFIG_KEY || env.MP_CONFIG_KEY;
  if(!seed)return fail('Configure a chave de criptografia do monitor no servidor.',503);
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('rb-ai-monitor:'+seed));
  return crypto.subtle.importKey('raw',hash,{name:'AES-GCM'},false,['encrypt','decrypt']);
}
async function encryptToken(env: Env, value: string) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},await secretKey(env),new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...iv))+'.'+btoa(String.fromCharCode(...new Uint8Array(encrypted)));
}
async function githubToken(env: Env) {
  const settings=await config(env);if(!settings?.github_enabled)return '';
  if(!settings.github_token_enc)return env.MONITOR_GITHUB_TOKEN || '';
  const [iv,cipher]=settings.github_token_enc.split('.');
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:Uint8Array.from(atob(iv),c=>c.charCodeAt(0))},await secretKey(env),Uint8Array.from(atob(cipher),c=>c.charCodeAt(0)))); }
  catch { return fail('Não foi possível abrir a credencial GitHub. Confira a chave de criptografia.',503); }
}
async function activity(env: Env, errorId: string | null, actor: string | null, action: string) {
  await env.DB.prepare('INSERT INTO ai_monitor_activity(id,error_id,actor_id,action,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(), errorId, actor, action, now()).run();
}
export async function recordMonitorError(env: Env, input: Record<string, unknown>, server = false) {
  const event = safeTelemetry(input, server); if (!event) return;
  const settings = await config(env); if (!settings?.enabled) return;
  const levels = ['warning', 'error', 'critical'];
  if (levels.indexOf(event.severity) < levels.indexOf(settings.min_severity)) return;
  const time = now(), day = time.slice(0, 10);
  const admission = await env.DB.prepare('INSERT INTO ai_monitor_budget(day,total) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET total=total+1 WHERE total<? RETURNING total').bind(day, settings.daily_limit).first();
  if (!admission) return;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(event)));
  const id = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO ai_monitor_errors(id,module,code,severity,message,stack,first_seen,last_seen) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET occurrences=occurrences+1,last_seen=excluded.last_seen,status=CASE WHEN status='resolved' THEN 'open' ELSE status END").bind(id,event.module,event.code,event.severity,event.message,event.stack,time,time),
    env.DB.prepare('INSERT INTO ai_monitor_daily(day,error_id,total) VALUES(?,?,1) ON CONFLICT(day,error_id) DO UPDATE SET total=total+1').bind(day,id)
  ]);
}
async function inputBody(request: Request) {
  if (Number(request.headers.get('content-length') || 0) > 12000) fail('Requisição muito grande.', 413);
  const reader = request.body?.getReader(); if (!reader) return {} as Record<string, unknown>;
  let size = 0, text = ''; const decoder = new TextDecoder();
  while (true) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 12000) { await reader.cancel(); fail('Requisição muito grande.', 413); } text += decoder.decode(chunk.value, { stream: true }); }
  try { const parsed = JSON.parse(text + decoder.decode()); if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') fail('Dados inválidos.'); return parsed as Record<string, unknown>; } catch { return fail('Dados inválidos.'); }
}
async function github<T>(env: Env, path: string, method = 'GET', data?: unknown): Promise<T> {
  const token=await githubToken(env);
  if (!token) return fail('Configure a integração GitHub nas configurações do monitor.', 503);
  let response: Response;
  try { response = await fetch(`https://api.github.com/repos/${REPO}${path}`, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'RB-AI-Monitor', 'content-type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) }); }
  catch { return fail('GitHub indisponível. Verifique o resultado no GitHub antes de repetir uma ação.', 502); }
  if (!response.ok) return fail(`GitHub recusou a operação (HTTP ${response.status}). Confira as permissões da integração.`, 502);
  // Responses are bounded even if a repository contains oversized diffs or text.
  const reader = response.body!.getReader(); let size = 0, text = ''; const decoder = new TextDecoder();
  while (true) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 2_000_000) { await reader.cancel(); return fail('Resposta extensa: consulte os detalhes diretamente no GitHub.', 502); } text += decoder.decode(chunk.value, { stream: true }); }
  return JSON.parse(text + decoder.decode()) as T;
}
function issueBody(row: Incident) {
  return `RB AI Monitor — ocorrência ${row.id}\n\nMódulo: ${row.module}\nCódigo: ${row.code}\nSeveridade: ${row.severity}\nMensagem: ${row.message}\nOcorrências: ${row.occurrences}\nPrimeira: ${row.first_seen}\nÚltima: ${row.last_seen}\n\nLocalizações sanitizadas:\n\n${row.stack || 'Não disponíveis'}\n\nInvestigar a causa, propor testes e abrir PR para revisão humana. Não publicar automaticamente. Nenhum dado de cliente foi incluído.`;
}
async function incident(env: Env, id: string) { const row = await env.DB.prepare('SELECT * FROM ai_monitor_errors WHERE id=?').bind(id).first<Incident>(); if (!row) return fail('Ocorrência não encontrada.', 404); return row; }
async function createIssue(env: Env, row: Incident, actor: string | null) {
  if (row.issue_number) return row.issue_number;
  if (!await githubToken(env)) return fail('Integração GitHub não configurada.', 503);
  const claimed = await env.DB.prepare("UPDATE ai_monitor_errors SET issue_attempt='pending' WHERE id=? AND issue_number IS NULL AND issue_attempt IS NULL RETURNING id").bind(row.id).first();
  if (!claimed) return fail('Abertura já solicitada. Se houve falha, vincule a issue existente após conferir o GitHub.', 409);
  await activity(env,row.id,actor,'issue.requested');
  try {
    const issue = await github<{number:number}>(env,'/issues','POST',{ title: `[RB Monitor] ${row.module}: ${row.code}`, body: issueBody(row) });
    await env.DB.prepare("UPDATE ai_monitor_errors SET issue_number=?,issue_state='open',issue_attempt='created' WHERE id=?").bind(issue.number,row.id).run();
    await activity(env,row.id,actor,'issue.created'); return issue.number;
  } catch (error) { await activity(env,row.id,actor,'issue.result_unknown'); throw error; }
}
type Pull = { number:number; title:string; body:string|null; state:string; merged:boolean; auto_merge?:unknown; head:{sha:string}; changed_files:number };
type PullFile = { filename:string; additions:number; deletions:number; patch?:string };
type Review = { user:{login:string}; state:string; commit_id:string };
async function syncGithubIncident(env: Env, row: Incident) {
  let issueState=row.issue_state, prState=row.pr_state, sha=row.pr_sha, reviewState=row.review_state;
  if(row.issue_number) issueState=(await github<{state:string}>(env,`/issues/${row.issue_number}`)).state;
  if(row.pr_number) {
    const pull=await github<Pull>(env,`/pulls/${row.pr_number}`);
    prState=pull.merged?'merged':pull.state;sha=pull.head.sha;
    const reviews=await github<Review[]>(env,`/pulls/${row.pr_number}/reviews?per_page=100`);
    const latest=new Map<string,Review>(); for(const review of reviews) if(review.state!=='COMMENTED')latest.set(review.user.login,review);
    const currentReviews=[...latest.values()].filter(r=>r.commit_id===sha);
    reviewState=currentReviews.some(r=>r.state==='CHANGES_REQUESTED')?`REQUEST_CHANGES:${sha}`:currentReviews.some(r=>r.state==='APPROVED')?`APPROVE:${sha}`:null;
  }
  await env.DB.prepare('UPDATE ai_monitor_errors SET issue_state=?,pr_state=?,pr_sha=?,review_state=?,github_synced_at=? WHERE id=?').bind(issueState,prState,sha,reviewState,now(),row.id).run();
}
async function pullDetails(env: Env, number: number) {
  const pull = await github<Pull>(env,`/pulls/${number}`);
  const [files,checks,status] = await Promise.all([
    github<PullFile[]>(env,`/pulls/${number}/files?per_page=100`),
    github<{total_count:number;check_runs:{name:string;status:string;conclusion:string|null}[]}>(env,`/commits/${pull.head.sha}/check-runs?per_page=100`),
    github<{state:string;statuses:{context:string;state:string}[]}>(env,`/commits/${pull.head.sha}/status?per_page=100`)
  ]);
  return { number, title:pull.title, summary:pull.body || '', state:pull.merged?'merged':pull.state, autoMerge:Boolean(pull.auto_merge), sha:pull.head.sha, files, filesTruncated:pull.changed_files>files.length, checks:checks.check_runs, checksTruncated:checks.total_count>checks.check_runs.length, statuses:status.statuses, combinedStatus:status.state, url:`${githubUrl}/pull/${number}`, risks:'Revisão humana necessária. Os resultados de CI não garantem ausência de regressões.' };
}
export async function monitorMaintenance(env: Env) {
  const settings = await config(env); if (!settings) return;
  const cutoff = new Date(Date.now()-settings.retention_days*86400000).toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM ai_monitor_daily WHERE day<?').bind(cutoff.slice(0,10)),
    env.DB.prepare('DELETE FROM ai_monitor_budget WHERE day<?').bind(cutoff.slice(0,10)),
    env.DB.prepare('DELETE FROM ai_monitor_sender_budget WHERE hour<?').bind(cutoff.slice(0,13)),
    env.DB.prepare('DELETE FROM ai_monitor_reviews WHERE created_at<?').bind(cutoff),
    env.DB.prepare('DELETE FROM ai_monitor_activity WHERE created_at<?').bind(cutoff),
    env.DB.prepare("DELETE FROM ai_monitor_errors WHERE last_seen<? AND status='resolved'").bind(cutoff)
  ]);
  const connected=Boolean(await githubToken(env));
  if (settings.enabled && connected) {
    const linked=await env.DB.prepare('SELECT * FROM ai_monitor_errors WHERE issue_number IS NOT NULL OR pr_number IS NOT NULL ORDER BY github_synced_at ASC LIMIT 10').all<Incident>();
    for(const row of linked.results) { try { await syncGithubIncident(env,row); } catch { await activity(env,row.id,null,'github.sync_failed'); } }
  }
  if (settings.enabled && settings.auto_issues && connected) {
    const rows = await env.DB.prepare("SELECT * FROM ai_monitor_errors WHERE issue_number IS NULL AND issue_attempt IS NULL AND status<>'resolved' ORDER BY last_seen DESC LIMIT 3").all<Incident>();
    for (const row of rows.results) { try { await createIssue(env,row,null); } catch { /* Attempt is persisted; never blindly retry a write. */ } }
  }
  await activity(env,null,null,'maintenance.completed');
}
export async function monitorRoutes(request: Request, env: Env, authorize: Authorize): Promise<Response|null> {
  const path = new URL(request.url).pathname;
  if (path === '/api/v1/monitor/events' && request.method === 'POST') {
    const sender=await authorize(request,env);
    const data = await inputBody(request); if (!safeTelemetry(data)) return json({error:'Evento inválido.'},400);
    const settings=await config(env);if(!settings?.enabled)return json({ok:true},202);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sender.userId));
    const senderHash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
    const admitted=await env.DB.prepare('INSERT INTO ai_monitor_sender_budget(hour,sender,total) VALUES(?,?,1) ON CONFLICT(hour,sender) DO UPDATE SET total=total+1 WHERE total<5 RETURNING total').bind(now().slice(0,13),senderHash).first();
    if(!admitted)return json({error:'Limite de telemetria atingido.'},429);
    await recordMonitorError(env,data); return json({ok:true},202);
  }
  const base = '/api/v1/admin/ai-monitor'; if (path !== base && !path.startsWith(base+'/')) return null;
  const context = await authorize(request,env);
  if (!monitorAllowed(context,env)) return json({error:'RB AI Monitor é exclusivo dos administradores globais autorizados.'},403);
  const route = path.slice(base.length);
  if(route==='/github-test'&&request.method==='POST'){await github(env,'');await activity(env,null,context.userId,'github.connection_checked');return json({ok:true});}
  if (route === '/config' && request.method === 'GET') {
    const settings=await config(env);if(!settings)return fail('A migration do monitor ainda não foi aplicada.',503);
    const {github_token_enc,...visible}=settings;
    return json({config:visible,githubConfigured:Boolean(settings.github_enabled&&(github_token_enc||env.MONITOR_GITHUB_TOKEN)),encryptionConfigured:Boolean(env.MONITOR_CONFIG_KEY||env.MP_CONFIG_KEY),repository:REPO,codexMode:'manual',codexUrl:'https://chatgpt.com/codex'});
  }
  if(route==='/github-config'&&request.method==='PUT') {
    const data=await inputBody(request),token=String(data.token||'').trim();
    if(token&&(token.length<20||token.length>1000||/\s/.test(token)))return json({error:'Credencial GitHub inválida.'},400);
    const encrypted=token?await encryptToken(env,token):null;
    await env.DB.prepare('UPDATE ai_monitor_config SET github_enabled=?,github_token_enc=COALESCE(?,github_token_enc),auto_issues=CASE WHEN ?=0 THEN 0 ELSE auto_issues END,updated_at=? WHERE id=1').bind(data.enabled===true?1:0,encrypted,data.enabled===true?1:0,now()).run();
    await activity(env,null,context.userId,'github.config_updated');return json({ok:true});
  }
  if (route === '/config' && request.method === 'PUT') {
    const data = await inputBody(request);
    if (!['warning','error','critical'].includes(String(data.min_severity)) || !Number.isInteger(data.daily_limit) || Number(data.daily_limit)<10 || Number(data.daily_limit)>10000 || !Number.isInteger(data.retention_days) || Number(data.retention_days)<7 || Number(data.retention_days)>90) return json({error:'Informe severidade, limite de 10 a 10.000 e retenção de 7 a 90 dias.'},400);
    if (data.auto_issues === true && !await githubToken(env)) return json({error:'Configure o GitHub antes de habilitar abertura automática.'},400);
    await env.DB.prepare('UPDATE ai_monitor_config SET enabled=?,min_severity=?,auto_issues=?,daily_limit=?,retention_days=?,notifications=?,updated_at=? WHERE id=1').bind(data.enabled===true?1:0,String(data.min_severity),data.auto_issues===true?1:0,Number(data.daily_limit),Number(data.retention_days),data.notifications===true?1:0,now()).run();
    await activity(env,null,context.userId,'config.updated'); return json({ok:true});
  }
  if (route === '/overview' && request.method === 'GET') {
    const [stats,days,modules,errors] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS detected,COALESCE(SUM(severity='critical'),0) AS critical,COALESCE(SUM(occurrences>1),0) AS recurring,COALESCE(SUM(status='investigating'),0) AS investigating,COALESCE(SUM(issue_state='open'),0) AS issues,COALESCE(SUM(pr_number IS NOT NULL),0) AS proposed,COALESCE(SUM(pr_state='open' AND (review_state IS NULL OR review_state NOT LIKE 'APPROVE:%')),0) AS pending,COALESCE(SUM(status='resolved'),0) AS resolved FROM ai_monitor_errors").first(),
      env.DB.prepare('SELECT day,SUM(total) AS total FROM ai_monitor_daily WHERE day>=? GROUP BY day ORDER BY day').bind(new Date(Date.now()-29*86400000).toISOString().slice(0,10)).all(),
      env.DB.prepare('SELECT e.module,SUM(d.total) AS total FROM ai_monitor_daily d JOIN ai_monitor_errors e ON e.id=d.error_id WHERE d.day>=? GROUP BY e.module ORDER BY total DESC').bind(new Date(Date.now()-29*86400000).toISOString().slice(0,10)).all(),
      env.DB.prepare('SELECT * FROM ai_monitor_errors ORDER BY last_seen DESC LIMIT 200').all()
    ]);
    return json({stats,days:days.results,modules:modules.results,errors:errors.results,updatedAt:now()});
  }
  if (route === '/activities' && request.method === 'GET') return json({activities:(await env.DB.prepare('SELECT * FROM ai_monitor_activity ORDER BY created_at DESC LIMIT 200').all()).results});
  if (route === '/notifications' && request.method === 'GET') {
    const settings = await config(env);
    return json({notifications:settings?.notifications ? (await env.DB.prepare("SELECT id,module,message,last_seen FROM ai_monitor_errors WHERE severity='critical' AND status<>'resolved' AND id NOT IN (SELECT error_id FROM ai_monitor_read WHERE user_id=?) ORDER BY last_seen DESC LIMIT 20").bind(context.userId).all()).results : []});
  }
  const match = route.match(/^\/errors\/([a-f0-9]{64})(?:\/(issue|investigate|status|pull|review|read|link-issue))?$/);
  if (!match) return json({error:'Rota não encontrada.'},404);
  const row = await incident(env,match[1]), action = match[2];
  if (!action && request.method === 'GET') return json({error:row,issueUrl:row.issue_number?`${githubUrl}/issues/${row.issue_number}`:null,activities:(await env.DB.prepare('SELECT * FROM ai_monitor_activity WHERE error_id=? ORDER BY created_at DESC LIMIT 100').bind(row.id).all()).results});
  if (action === 'pull' && request.method === 'GET') {
    if (!row.pr_number) return json({error:'Nenhum PR vinculado.'},404);
    const pull = await pullDetails(env,row.pr_number);
    await syncGithubIncident(env,row);
    return json({pull});
  }
  if (request.method !== 'POST') return json({error:'Método não permitido.'},405);
  const data = await inputBody(request);
  if (action === 'read') { await env.DB.prepare('INSERT OR IGNORE INTO ai_monitor_read(user_id,error_id) VALUES(?,?)').bind(context.userId,row.id).run(); return json({ok:true}); }
  if (action === 'issue') return json({number:await createIssue(env,row,context.userId)});
  if (action === 'link-issue') {
    const number=Number(data.number); if(!Number.isSafeInteger(number)||number<1) return json({error:'Número inválido.'},400);
    const issue=await github<{state:string;pull_request?:unknown}>(env,`/issues/${number}`); if(issue.pull_request) return json({error:'Informe uma issue, não um PR.'},400);
    await env.DB.prepare("UPDATE ai_monitor_errors SET issue_number=?,issue_state=?,issue_attempt='linked',github_synced_at=? WHERE id=?").bind(number,issue.state,now(),row.id).run(); await activity(env,row.id,context.userId,'issue.linked'); return json({ok:true});
  }
  if (action === 'investigate') {
    await env.DB.prepare("UPDATE ai_monitor_errors SET status='investigating' WHERE id=?").bind(row.id).run(); await activity(env,row.id,context.userId,'investigation.manual_handoff');
    return json({url:'https://chatgpt.com/codex',prompt:issueBody(row)+(row.issue_number?`\nIssue: ${githubUrl}/issues/${row.issue_number}`:''),message:'Copie o contexto e inicie a tarefa no Codex com sua conta ChatGPT. O painel não iniciou uma execução automática.'});
  }
  if (action === 'status') {
    if (!['open','investigating','resolved'].includes(String(data.status))) return json({error:'Situação inválida.'},400);
    await env.DB.prepare('UPDATE ai_monitor_errors SET status=? WHERE id=?').bind(String(data.status),row.id).run(); await activity(env,row.id,context.userId,`status.${data.status}`); return json({ok:true});
  }
  if (action === 'pull') {
    const number=Number(data.number); if(!Number.isSafeInteger(number)||number<1) return json({error:'Número de PR inválido.'},400);
    const pull=await pullDetails(env,number);
    await env.DB.prepare('UPDATE ai_monitor_errors SET pr_number=?,pr_state=?,pr_sha=?,review_state=NULL,github_synced_at=? WHERE id=?').bind(number,pull.state,pull.sha,now(),row.id).run(); await activity(env,row.id,context.userId,'pull.linked'); return json({pull});
  }
  if (action === 'review') {
    if (!row.pr_number || !['APPROVE','REQUEST_CHANGES'].includes(String(data.event))) return json({error:'Revisão inválida.'},400);
    const pull=await pullDetails(env,row.pr_number);
    if(pull.state!=='open'||pull.sha!==data.sha) return json({error:'O PR mudou. Atualize e revise a versão atual.'},409);
    if(data.event==='APPROVE'&&pull.autoMerge)return json({error:'Desative o auto-merge deste PR no GitHub antes de aprovar pelo painel.'},409);
    const claimed=await env.DB.prepare("INSERT OR IGNORE INTO ai_monitor_reviews(error_id,sha,event,state,created_at) VALUES(?,?,?,'pending',?) RETURNING error_id").bind(row.id,pull.sha,String(data.event),now()).first();
    if(!claimed)return json({error:'Esta revisão já foi solicitada. Confira seu resultado no GitHub.'},409);
    // No merge endpoint: GitHub branch rules and human publication remain mandatory.
    await github(env,`/pulls/${row.pr_number}/reviews`,'POST',{commit_id:pull.sha,event:data.event,body:`Revisão explícita via RB AI Monitor. ${data.event==='APPROVE'?'Proposta revisada.':'Alterações solicitadas; consulte o administrador.'} Publicação não autorizada por esta ação.`});
    await env.DB.prepare("UPDATE ai_monitor_reviews SET state='submitted' WHERE error_id=? AND sha=? AND event=?").bind(row.id,pull.sha,String(data.event)).run();
    await env.DB.prepare('UPDATE ai_monitor_errors SET review_state=? WHERE id=?').bind(`${data.event}:${pull.sha}`,row.id).run(); await activity(env,row.id,context.userId,data.event==='APPROVE'?'review.approved':'review.changes_requested'); return json({ok:true});
  }
  return json({error:'Rota não encontrada.'},404);
}
