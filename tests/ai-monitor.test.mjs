import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { Miniflare, Response as MFResponse, convertV4MiniflareOptions } from 'miniflare';
import ts from 'typescript';

const source=await readFile(new URL('../src/monitor.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {safeFrames,safeTelemetry,monitorAllowed}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
test('monitor descarta mensagens, segredos, URLs e dados financeiros',()=>{
  const stack='Error: cliente@example.com saldo R$ 10.000 token=secret\n at account (https://host/app.js:123:45)\n at segredo (https://host/app.js?token=abc:2:3)\n at confidential (src/index.ts:50:4)';
  assert.equal(safeFrames(stack),'app.js:123:45\nindex.ts:50:4');
  const value=safeTelemetry({code:'CLIENT_EXCEPTION',module:'bills',message:'CPF 12345678900',stack,financial:{balance:1000},token:'password'});
  assert.equal(value.message,'Falha de execução no navegador.');
  assert.doesNotMatch(JSON.stringify(value),/12345678900|password|cliente@example|10.000|secret|https/);
  assert.equal(safeTelemetry({code:'SERVER_EXCEPTION'}),null);
  assert.equal(safeTelemetry({code:'arbitrary'}),null);
});
test('papel admin sozinho não concede acesso global ao monitor',()=>{
  assert.equal(monitorAllowed({role:'admin',userId:'a'},{}),false);
  assert.equal(monitorAllowed({role:'owner',userId:'a'},{MONITOR_ADMIN_IDS:'a'}),false);
  assert.equal(monitorAllowed({role:'admin',userId:'a'},{MONITOR_ADMIN_IDS:'b'}),false);
  assert.equal(monitorAllowed({role:'admin',userId:'a'},{MONITOR_ADMIN_IDS:'a,b'}),true);
});

test('monitor integrado: D1 isolado, autorização, eventos, GitHub e revisões',async t=>{
  const built=await build({stdin:{contents:`import app from './src/index';import {recordMonitorError,monitorMaintenance} from './src/monitor';export default {async fetch(request,env,ctx){const p=new URL(request.url).pathname;if(p==='/test/critical'){await recordMonitorError(env,{code:'SERVER_EXCEPTION',module:'payments',stack:'Error: segredo financeiro\\n at fn (src/index.ts:10:2)'},true);return Response.json({ok:true});}if(p==='/test/maintenance'){await monitorMaintenance(env);return Response.json({ok:true});}return app.fetch(request,env,ctx);}};`,resolveDir:new URL('../',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')},bundle:true,write:false,format:'esm',platform:'browser'});
  let issuePosts=0,reviewPosts=0,sha='a'.repeat(40),failIssue=false,autoMerge=false,expectedToken='test-token-only';const outbound=[];
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:built.outputFiles[0].text,compatibilityDate:'2026-10-07',d1Databases:['DB'],bindings:{MONITOR_ADMIN_IDS:'global',MONITOR_GITHUB_TOKEN:'test-token-only',MONITOR_CONFIG_KEY:'synthetic-test-encryption-key'},outboundService:async request=>{
    assert.equal(request.headers.get('authorization'),'Bearer '+expectedToken);
    const url=new URL(request.url);assert.equal(url.hostname,'api.github.com');const path=url.pathname.replace('/repos/DiogoRibeiroBarros/rbfinanceirosite','');
    const body=request.method==='POST'?await request.json():null;outbound.push({path,method:request.method,body});
    if(path==='/issues'&&request.method==='POST'){issuePosts++;assert.doesNotMatch(JSON.stringify(body),/segredo financeiro|tenant-|@example|password/);return MFResponse.json(failIssue?{message:'unavailable'}:{number:123},{status:failIssue?503:201});}
    if(path==='/issues/123')return MFResponse.json({number:123,state:'open'});
    if(path==='/pulls/7')return MFResponse.json({number:7,title:'Corrigir exceção',body:'Causa identificada e solução proposta.',state:'open',merged:false,auto_merge:autoMerge?{}:null,head:{sha},changed_files:1});
    if(path==='/pulls/7/files')return MFResponse.json([{filename:'src/index.ts',additions:1,deletions:1,patch:'-before\n+after'}]);
    if(path.endsWith('/check-runs'))return MFResponse.json({total_count:1,check_runs:[{name:'tests',status:'completed',conclusion:'success'}]});
    if(path.endsWith('/status'))return MFResponse.json({state:'success',statuses:[]});
    if(path==='/pulls/7/reviews'&&request.method==='POST'){reviewPosts++;assert.equal(body.commit_id,sha);return MFResponse.json({id:15});}
    if(path==='/pulls/7/reviews')return MFResponse.json([]);
    if(path==='')return MFResponse.json({full_name:'DiogoRibeiroBarros/rbfinanceirosite'});
    assert.fail('Unexpected outbound request: '+path);
  }}));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  for(const name of ['0001_core.sql','0012_ai_monitor.sql']){
    const sql=(await readFile(new URL('../database/migrations/'+name,import.meta.url),'utf8')).replace(/^--.*$/gm,'');
    for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
  }
  for(const [user,role] of [['global','admin'],['otheradmin','admin'],['owner','owner']]){
    await db.prepare("INSERT INTO tenants VALUES(?,?,'active',?)").bind('tenant-'+user,'Synthetic',new Date().toISOString()).run();
    await db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?,'active',?)").bind(user,'tenant-'+user,'Synthetic',user+'@example.test','not-used',role,new Date().toISOString()).run();
    await db.prepare('INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)').bind('session-'+user,user,createHash('sha256').update(user).digest('hex'),'2099-01-01',new Date().toISOString()).run();
  }
  const base='/api/v1/admin/ai-monitor';
  async function api(path,token='global',data,method){const res=await mf.dispatchFetch('http://localhost'+path,{method:method||(data===undefined?'GET':'POST'),headers:{...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});return {status:res.status,data:await res.json()};}
  await t.test('todas as rotas bloqueiam anônimos, donos e admins fora da lista',async()=>{
    for(const [token,status] of [[null,401],['owner',403],['otheradmin',403]])for(const path of ['/config','/overview','/activities','/notifications','/errors/'+'a'.repeat(64)])assert.equal((await api(base+path,token)).status,status);
    for(const [token,status] of [[null,401],['owner',403],['otheradmin',403]])for(const path of ['/errors/'+'a'.repeat(64)+'/review','/errors/'+'a'.repeat(64)+'/issue','/github-test'])assert.equal((await api(base+path,token,{})).status,status);
    assert.equal((await api(base+'/github-config','owner',{enabled:true,token:'anything'},'PUT')).status,403);
  });
  await t.test('monitor inicia pausado e configuração é validada',async()=>{
    assert.equal((await api(base+'/config')).data.config.enabled,0);
    assert.equal((await api('/api/v1/monitor/events','owner',{code:'CLIENT_EXCEPTION'})).status,202);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ai_monitor_errors').first()).n,0);
    assert.equal((await api(base+'/config','global',{enabled:true,daily_limit:-1},'PUT')).status,400);
    assert.equal((await api(base+'/config','global',{enabled:true,min_severity:'warning',auto_issues:false,daily_limit:100,retention_days:7,notifications:true},'PUT')).status,200);
  });
  let id;
  await t.test('erros são agregados no D1 e limite por remetente funciona',async()=>{
    for(let i=0;i<5;i++)assert.equal((await api('/api/v1/monitor/events','owner',{code:'CLIENT_EXCEPTION',module:'bills',message:'sensitive',stack:'at fn (app.js:1:2)'})).status,202);
    assert.equal((await api('/api/v1/monitor/events','owner',{code:'CLIENT_EXCEPTION'})).status,429);
    const overview=(await api(base+'/overview')).data;assert.equal(overview.stats.detected,1);assert.equal(overview.errors[0].occurrences,5);assert.equal(overview.days[0].total,5);id=overview.errors[0].id;
    assert.equal((await api('/api/v1/monitor/events','global',{code:'SERVER_EXCEPTION'})).status,400);
  });
  await t.test('alertas críticos são globais e reconhecidos sem duplicação',async()=>{
    await api('/test/critical');await api('/test/critical');const notifications=(await api(base+'/notifications')).data.notifications;assert.equal(notifications.length,1);
    assert.equal((await api(base+'/errors/'+notifications[0].id+'/read','global',{})).status,200);
    assert.equal((await api(base+'/notifications')).data.notifications.length,0);
  });
  await t.test('criação concorrente de issue produz apenas uma escrita externa',async()=>{
    const results=await Promise.all([api(base+'/errors/'+id+'/issue','global',{}),api(base+'/errors/'+id+'/issue','global',{})]);assert.ok(results.some(r=>r.status===200),JSON.stringify({results,outbound}));assert.equal(issuePosts,1);
    assert.equal((await api(base+'/errors/'+id+'/issue','global',{})).status,200);assert.equal(issuePosts,1);
    const investigation=await api(base+'/errors/'+id+'/investigate','global',{});assert.equal(investigation.data.url,'https://chatgpt.com/codex');assert.match(investigation.data.message,/não iniciou/);
  });
  await t.test('PR mostra arquivos e CI reais da resposta e rejeita aprovação desatualizada',async()=>{
    const linked=await api(base+'/errors/'+id+'/pull','global',{number:7});assert.equal(linked.status,200);assert.equal(linked.data.pull.files[0].filename,'src/index.ts');assert.equal(linked.data.pull.checks[0].conclusion,'success');
    assert.equal((await api(base+'/errors/'+id+'/review','global',{event:'APPROVE',sha:'b'.repeat(40)})).status,409);assert.equal(reviewPosts,0);
    autoMerge=true;assert.equal((await api(base+'/errors/'+id+'/review','global',{event:'APPROVE',sha})).status,409);assert.equal(reviewPosts,0);autoMerge=false;
    assert.equal((await api(base+'/errors/'+id+'/review','global',{event:'APPROVE',sha})).status,200);
    assert.equal((await api(base+'/errors/'+id+'/review','global',{event:'APPROVE',sha})).status,409);assert.equal(reviewPosts,1);
    assert.ok(!outbound.some(x=>/merge|deploy/.test(x.path)));
  });
  await t.test('falha externa não dispara outra issue automaticamente',async()=>{
    const row=(await db.prepare("SELECT * FROM ai_monitor_errors WHERE severity='critical'").first());failIssue=true;
    assert.equal((await api(base+'/errors/'+row.id+'/issue','global',{})).status,502);
    const count=issuePosts;assert.equal((await api(base+'/errors/'+row.id+'/issue','global',{})).status,409);assert.equal(issuePosts,count);failIssue=false;
  });
  await t.test('credencial fica criptografada no D1, ausente no JSON e pode ser desabilitada',async()=>{
    expectedToken='synthetic-private-token-123456';
    assert.equal((await api(base+'/github-config','global',{enabled:true,token:expectedToken},'PUT')).status,200);
    const stored=await db.prepare('SELECT github_token_enc FROM ai_monitor_config').first();assert.ok(stored.github_token_enc);assert.ok(!stored.github_token_enc.includes(expectedToken));
    const visible=await api(base+'/config');assert.doesNotMatch(JSON.stringify(visible.data),/github_token_enc|synthetic-private/);assert.equal(visible.data.githubConfigured,true);
    assert.equal((await api(base+'/github-test','global',{})).status,200);
    assert.equal((await api(base+'/github-config','global',{enabled:false},'PUT')).status,200);
    assert.equal((await api(base+'/github-test','global',{})).status,503);
    assert.equal((await api(base+'/github-config','global',{enabled:true},'PUT')).status,200);
  });
  await t.test('retenção limpa logs vencidos e preserva incidente aberto e dados financeiros',async()=>{
    await db.prepare("INSERT INTO financial_records VALUES('financial','tenant-owner','test','{\"preserved\":true}','2000','2000')").run();
    await db.prepare("UPDATE ai_monitor_errors SET first_seen='2000-01-01',last_seen='2000-01-01'").run();
    await db.prepare("INSERT INTO ai_monitor_activity VALUES('expired',NULL,NULL,'test','2000-01-01')").run();
    assert.equal((await api('/test/maintenance')).status,200);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM ai_monitor_activity WHERE id='expired'").first()).n,0);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM ai_monitor_errors').first()).n,2);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM financial_records').first()).n,1);
  });
});
