import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';

const read = (name) => readFileSync(new URL('../public/app-clone/' + name, import.meta.url), 'utf8');
const store = (name) => ({ profiles: [{ id: 'profile', name }], activeProfileId: 'profile', sharedData: { entries: [] } });
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
function runtime() {
  class Storage { constructor() { this.values = new Map(); } getItem(k) { return this.values.get(k) || null; } setItem(k, v) { this.values.set(k, String(v)); } removeItem(k) { this.values.delete(k); } }
  const events = {}, nodes = {}, scripts = [], native = [], incoming = [], timers = [];
  const element = (tag) => ({ tag, isConnected: true, children: {}, querySelector(selector) { return this.children[selector] ||= { hidden: false, textContent: '', disabled: false }; }, remove() { delete nodes[this.id]; } });
  const document = {
    hidden: false, readyState: 'complete',
    getElementById: id => nodes[id] || null,
    querySelector: () => ({ prepend(node) { nodes[node.id] = node; } }),
    createElement: element,
    body: { appendChild(node) { if (node.tag === 'script') scripts.push(node); } },
    addEventListener(name, fn) { (events[name] ||= []).push(fn); }
  };
  const root = { console, Storage, localStorage: new Storage(), document, URLSearchParams, AbortSignal, crypto: { randomUUID: () => 'unique-operation-id' }, location: { search: '?tenant=account-a', reload() {} }, history: { replaceState() {} }, confirm: () => true,
    setInterval(fn) { timers.push(fn); return timers.length; }, clearInterval() {},
    addEventListener(name, fn) { (events[name] ||= []).push(fn); },
    dispatchEvent(event) { incoming.push(event); (events[event.type] || []).forEach(fn => fn(event)); },
    setTimeout, clearTimeout,
    CustomEvent: class { constructor(type, data) { this.type = type; this.detail = data?.detail; } },
    ReactNativeWebView: { postMessage(raw) { native.push(JSON.parse(raw)); } }
  };
  root.window = root; root.top = root;
  const context = createContext(root);
  new Script(read('services/storage-service.js')).runInContext(context);
  return { root, context, nodes, scripts, native, incoming, timers, events, Storage };
}

test('adaptador web carrega a nuvem antes do desktop e aplica alterações do celular', async () => {
  const r = runtime(), key = 'rb_gestao_financeira_profiles_v1_account-a';
  let version = 2, payload = store('Servidor'), requests = [];
  r.root.fetch = async (path, options) => { requests.push({ path, options }); if (options.method === 'PUT') { const data = JSON.parse(options.body); assert.equal(data.tenantId, 'account-a'); assert.equal(data.baseVersion, version); version++; payload = data.profileStore; return { ok: true, json: async () => ({ status: 'SUCCESS', version }) }; } return { ok: true, json: async () => ({ tenantId: 'account-a', version, profileStore: payload }) }; };
  new Script(read('web-sync.js')).runInContext(r.context); await tick();
  assert.equal(r.scripts[0].src, 'app.js');
  assert.equal(JSON.parse(r.root.localStorage.getItem(key)).profiles[0].name, 'Servidor');
  assert.equal(r.root.RBTenantStorage, true);
  r.scripts[0].onload();
  new r.root.RBStorageService(r.root.localStorage).save(store('Navegador')); await tick();
  assert.equal(version, 3); assert.equal(payload.profiles[0].name, 'Navegador');
  assert.equal(r.root.localStorage.getItem(key + '_cloud_draft'), null);
  payload = store('Celular'); version = 4;
  await r.timers[0](); await tick();
  assert.equal(JSON.parse(r.root.localStorage.getItem(key)).profiles[0].name, 'Celular');
  assert.equal(r.incoming.at(-1).type, 'rb-profile-store-updated');
  assert.ok(requests.every(x => x.path.includes('tenantId=account-a')));
});

test('falha inicial de rede abre a base local sem bloquear a tela', async () => {
  const r = runtime(), key = 'rb_gestao_financeira_profiles_v1_account-a';
  r.root.localStorage.setItem(key, JSON.stringify(store('Cópia local')));
  r.root.fetch = async () => { throw new Error('Rede indisponível'); };
  new Script(read('web-sync.js')).runInContext(r.context); await tick();
  assert.equal(r.scripts[0].src, 'app.js');
  assert.equal(JSON.parse(r.root.localStorage.getItem(key)).profiles[0].name, 'Cópia local');
  r.scripts[0].onload();
  assert.match(r.nodes['rb-cloud-sync-note'].querySelector('p').textContent, /dados locais foram preservados/i);
});

test('conflitos e perda de conexão conservam o rascunho, inclusive após recarregar', async () => {
  const r = runtime(), key = 'rb_gestao_financeira_profiles_v1_account-a';
  r.root.fetch = async (_path, options) => options.method === 'PUT' ? { ok: false, status: 409, json: async () => ({ status: 'CONFLICT', message: 'Conflito' }) } : { ok: true, json: async () => ({ version: 1, profileStore: store('Servidor') }) };
  new Script(read('web-sync.js')).runInContext(r.context); await tick(); r.scripts[0].onload();
  new r.root.RBStorageService(r.root.localStorage).save(store('Meu rascunho')); await tick();
  assert.equal(JSON.parse(r.root.localStorage.getItem(key)).profiles[0].name, 'Meu rascunho');
  assert.ok(r.root.localStorage.getItem(key + '_cloud_draft'));
  assert.equal(r.nodes['rb-cloud-sync-note'].querySelector('button').hidden, false);
  const reloaded = runtime(); reloaded.root.localStorage.values = new Map(r.root.localStorage.values);
  reloaded.root.fetch = async (_path, options) => options.method === 'PUT' ? { ok: false, status: 409, json: async () => ({ status: 'CONFLICT' }) } : { ok: true, json: async () => ({ version: 2, profileStore: store('Outro aparelho') }) };
  new Script(read('web-sync.js')).runInContext(reloaded.context); await tick(); reloaded.scripts[0].onload(); await tick();
  assert.equal(JSON.parse(reloaded.root.localStorage.getItem(key)).profiles[0].name, 'Meu rascunho');
  assert.ok(reloaded.root.localStorage.getItem(key + '_cloud_draft'));
  assert.equal(reloaded.nodes['rb-cloud-sync-note'].querySelector('button').hidden, false);
});

test('reabrir após resposta perdida reenvia o mesmo ID antes de declarar conflito', async () => {
  const r = runtime(), key = 'rb_gestao_financeira_profiles_v1_account-a', payload = store('Salvo, resposta perdida');
  r.root.localStorage.setItem(key, JSON.stringify(payload));
  r.root.localStorage.setItem(key + '_cloud_draft', JSON.stringify({ operationId: 'previous-operation-id', baseVersion: 1, profileStore: payload }));
  let retried = false;
  r.root.fetch = async (_path, options) => {
    if (options.method === 'PUT') { const body = JSON.parse(options.body); assert.equal(body.operationId, 'previous-operation-id'); assert.equal(body.baseVersion, 1); retried = true; return { ok: true, json: async () => ({ status: 'ALREADY_PROCESSED', version: 2 }) }; }
    return { ok: true, json: async () => ({ version: 2, profileStore: payload }) };
  };
  new Script(read('web-sync.js')).runInContext(r.context); await tick(); r.scripts[0].onload(); await tick();
  assert.equal(retried, true);
  assert.equal(r.root.localStorage.getItem(key + '_cloud_draft'), null);
  assert.equal(r.nodes['rb-cloud-sync-note'], undefined);
});

test('troca de conta não inicia o aplicativo nem envia a base da sessão anterior', async () => {
  const r = runtime();
  r.root.fetch = async () => ({ ok: false, status: 409, json: async () => ({ reason: 'tenant_mismatch', message: 'Conta alterada' }) });
  new Script(read('web-sync.js')).runInContext(r.context); await tick();
  assert.equal(r.scripts.length, 0); assert.equal(r.root.location.href, '/gestao');
});

test('ponte nativa mantém dados fora do disco WebView e respeita a versão real do APK', () => {
  const r = runtime(), key = 'rb_gestao_financeira_profiles_v1_account-a';
  r.nodes['rb-mobile-state'] = { textContent: JSON.stringify({ tenantId: 'account-a', profileStore: store('Nuvem'), version: 7 }) };
  new Script(read('mobile-client.js')).runInContext(r.context);
  assert.equal(JSON.parse(r.root.localStorage.getItem(key)).profiles[0].name, 'Nuvem');
  assert.equal(r.root.localStorage.values.has(key), false);
  r.events.DOMContentLoaded.forEach(fn => fn());
  assert.equal(r.native.length, 0, 'Não substituir versão 7 do SQLite por snapshot versão 1.');
  new r.root.RBStorageService(r.root.localStorage).save(store('Editado')); assert.equal(r.native[0].type, 'profile-store-changed');
  assert.equal(r.native[0].payload.profileStore.profiles[0].name, 'Editado');
  r.events.message[0]({ source: new Script('window').runInContext(r.context), data: JSON.stringify({ type: 'apply-profile-store', profileStore: store('Recebido') }) });
  assert.equal(JSON.parse(r.root.localStorage.getItem(key)).profiles[0].name, 'Recebido');
  assert.equal(r.incoming.at(-1).type, 'rb-profile-store-updated');
  assert.equal(r.root.localStorage.values.has(key), false);
});

test('bootstrap sem tenant na URL carrega a base real; nunca cria nem envia base vazia', () => {
  const r=runtime();r.root.location.search='';
  // Reload the service exactly as /mobile does: before the authenticated bootstrap.
  new Script(read('services/storage-service.js')).runInContext(r.context);
  r.root.history.replaceState=(_a,_b,url)=>{r.root.location.search=new URL(url,'https://example.test').search;};
  r.root.rbMobileCacheProtocol=2;
  r.nodes['rb-mobile-state']={textContent:JSON.stringify({tenantId:'account-a',deviceId:'phone-a',version:7,profileStore:store('Dados reais')})};
  new Script(read('mobile-client.js')).runInContext(r.context);
  const storage=new r.root.RBStorageService(r.root.localStorage);
  assert.equal(storage.load().profiles[0].name,'Dados reais');
  assert.equal(r.root.localStorage.values.size,0,'Checkpoint nativo não grava dados financeiros no WebView.');
  r.events.DOMContentLoaded.forEach(fn=>fn());
  assert.equal(r.native[0].payload.version,7);
  assert.equal(r.native[0].payload.profileStore.cloudTenantId,'account-a');
  assert.equal(r.native[0].payload.profileStore.cloudDeviceId,'phone-a');
  assert.equal(r.native.filter(x=>x.type==='profile-store-changed').length,0);
});

test('código só fica disponível depois da base ser confirmada na nuvem', async()=>{
  const r=runtime();let failWrite=false;
  r.root.fetch=async(_path,options)=>options.method==='PUT'?(failWrite?{ok:false,status:503,json:async()=>({message:'Offline'})}:{ok:true,json:async()=>({version:2})}):{ok:true,json:async()=>({tenantId:'account-a',version:1,profileStore:store('Servidor')})};
  new Script(read('web-sync.js')).runInContext(r.context);await tick();r.scripts[0].onload();
  assert.equal((await r.root.RBCloudSync.preparePairing()).tenantId,'account-a');
  failWrite=true;new r.root.RBStorageService(r.root.localStorage).save(store('Pendente'));await tick();
  await assert.rejects(r.root.RBCloudSync.preparePairing(),/ainda não foram salvos/);
  assert.ok(r.root.localStorage.getItem('rb_gestao_financeira_profiles_v1_account-a_cloud_draft'));
});

test('base recuperada arquiva o rascunho vazio sem apagar nenhuma cópia local',async()=>{
  const r=runtime(),key='rb_gestao_financeira_profiles_v1_account-a';
  const blank=store('Rascunho vazio'),remote=store('Recuperado');remote.sharedData.entries=[{id:'original'}];
  r.root.localStorage.setItem(key,JSON.stringify(blank));
  r.root.localStorage.setItem(key+'_cloud_draft',JSON.stringify({operationId:'blank-operation-id',baseVersion:6,profileStore:blank}));
  let writes=0;r.root.fetch=async(_path,options)=>{if(options.method==='PUT')writes++;return {ok:true,json:async()=>({tenantId:'account-a',version:7,profileStore:remote})};};
  new Script(read('web-sync.js')).runInContext(r.context);await tick();r.scripts[0].onload();await tick();
  assert.equal(JSON.parse(r.root.localStorage.getItem(key)).sharedData.entries[0].id,'original');
  assert.equal(writes,0);assert.equal(r.root.localStorage.getItem(key+'_cloud_draft'),null);
  assert.ok([...r.root.localStorage.values.keys()].some(k=>k.startsWith(key+'_cloud_draft_preserved_')));
  assert.ok([...r.root.localStorage.values.keys()].some(k=>k.startsWith(key+'_pre_recovery_')));
});

test('scripts, inicialização tardia e painel de pareamento preservam os contratos', () => {
  for (const file of ['web-sync.js', 'web-pairing.js', 'mobile-client.js', 'web-adapter.js']) new Script(read(file));
  const app = read('app.js');
  assert.match(app, /document\.readyState === 'loading'/);
  assert.match(app, /!root\.RBTenantStorage/);
  assert.match(read('web-adapter.js'), /#rb-web-mobile-card/);
  assert.match(read('web-sync.js'), /pointerEvents = 'none'/, 'a tela de conexão não pode continuar capturando cliques depois do bootstrap');
  assert.doesNotMatch(read('web-adapter.js'), /, section, article\)/, 'o adaptador web não deve ocultar módulos inteiros por causa do texto');
  const panel = read('web-pairing.js');
  for (const action of ['copy-code', 'copy-link', 'code', 'refresh', 'approve', 'deny', 'inactive', 'blocked', 'active']) assert.ok(panel.includes('"' + action + '"') || panel.includes("'" + action + "'"));
  assert.match(panel, /encodeURIComponent\(button\.dataset\.id\)/);
});
