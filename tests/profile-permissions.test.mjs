import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const permissionSource=readFileSync(new URL('../public/app-clone/services/permission-service.js',import.meta.url),'utf8');
const permissionModule={exports:{}};
new Script(permissionSource,{filename:'permission-service.js'}).runInNewContext({module:permissionModule,console});
const permissions=permissionModule.exports;
const operations=(overrides={})=>({...permissions.operationDefaults(true),...overrides});
const policy=(mode='individual',profileIds=[],overrides={})=>({mode,profileIds,operations:operations(overrides)});
const profile=(id,extra={})=>({id,name:id,active:true,familyMember:true,permissions:{entries:policy(),cards:policy(),reports:policy(),accounts:policy(),imports:policy(),reconcile:policy(),'home-expenses':policy()},...extra});

test('sem acesso bloqueia módulo e todas as operações',()=>{
  const actor=profile('a');actor.permissions.entries=policy('none');
  assert.equal(permissions.canAccess({actor,target:actor,moduleId:'entries',operation:'view'}),false);
  assert.equal(permissions.canAccess({actor,target:actor,moduleId:'entries',operation:'create'}),false);
});

test('modo individual mantém dados e saldos de outros perfis isolados',()=>{
  const actor=profile('a'),other=profile('b');
  assert.equal(permissions.canAccess({actor,target:actor,moduleId:'accounts',operation:'view'}),true);
  assert.equal(permissions.canAccess({actor,target:other,moduleId:'accounts',operation:'view'}),false);
});

test('modo compartilhado libera somente perfis selecionados e não concede edição implícita',()=>{
  const actor=profile('a'),allowed=profile('b'),blocked=profile('c');
  actor.permissions.cards=policy('shared',['b'],{edit:false,delete:false});
  assert.equal(permissions.canAccess({actor,target:allowed,moduleId:'cards',operation:'view'}),true);
  assert.equal(permissions.canAccess({actor,target:blocked,moduleId:'cards',operation:'view'}),false);
  assert.equal(permissions.canAccess({actor,target:allowed,moduleId:'cards',operation:'edit'}),false);
});

test('revogação remove imediatamente o acesso compartilhado',()=>{
  const actor=profile('a'),other=profile('b');
  actor.permissions.reports=policy('shared',['b']);
  assert.equal(permissions.canAccess({actor,target:other,moduleId:'reports',operation:'export'}),true);
  actor.permissions.reports=policy('shared',[]);
  assert.equal(permissions.canAccess({actor,target:other,moduleId:'reports',operation:'export'}),false);
});

test('importação e conciliação em outro perfil exigem autorização própria',()=>{
  const actor=profile('a'),other=profile('b');
  actor.permissions.accounts=policy('shared',['b'],{import:false,reconcile:false});
  assert.equal(permissions.canAccess({actor,target:other,moduleId:'accounts',operation:'import'}),false);
  assert.equal(permissions.canAccess({actor,target:other,moduleId:'accounts',operation:'reconcile'}),false);
  actor.permissions.accounts=policy('shared',['b'],{import:true,reconcile:true});
  assert.equal(permissions.canAccess({actor,target:other,moduleId:'accounts',operation:'import'}),true);
  assert.equal(permissions.canAccess({actor,target:other,moduleId:'accounts',operation:'reconcile'}),true);
});

test('resumo efetivo inclui somente os perfis explicitamente autorizados',()=>{
  const actor=profile('a'),allowed=profile('b'),blocked=profile('c');
  actor.permissions.entries=policy('shared',['b']);
  const summary=permissions.effectiveSummary(actor,[{id:'entries',title:'Transações'}],[actor,allowed,blocked])[0];
  assert.deepEqual(Array.from(summary.sharedWith),['b']);
  assert.equal(summary.sharedWith.includes('c'),false);
});

test('consolidação não inclui perfil bloqueado nem conta o mesmo registro duas vezes',()=>{
  const actor=profile('a',{data:{entries:[{id:'1',amount:10},{id:'1',amount:10}]}}),allowed=profile('b',{data:{entries:[{id:'1',amount:20}]}}),blocked=profile('c',{data:{entries:[{id:'9',amount:999}]}});
  actor.permissions.entries=policy('shared',['b']);
  const result=permissions.consolidateRecords({actor,profiles:[actor,allowed,blocked],moduleId:'entries',getRecords:item=>item.data.entries});
  assert.equal(result.length,2);
  assert.equal(result.reduce((total,item)=>total+item.amount,0),30);
  assert.deepEqual(Array.from(new Set(result.map(item=>item.ownerProfileId))).sort(),['a','b']);
});

test('perfil Casa mantém visualização obrigatória para membro ativo sem liberar alteração',()=>{
  const actor=profile('a'),house=profile('house',{kind:'home',familyMember:false,loginEnabled:false});
  actor.permissions['home-expenses']=policy('none',[],{view:false,edit:false});
  assert.equal(permissions.canAccess({actor,target:house,moduleId:'home-expenses',operation:'view'}),true);
  assert.equal(permissions.canAccess({actor,target:house,moduleId:'home-expenses',operation:'edit'}),false);
  actor.active=false;
  assert.equal(permissions.canAccess({actor,target:house,moduleId:'home-expenses',operation:'view'}),false);
});

test('migração conserva a base no administrador, isola o segundo usuário e cria Casa',()=>{
  const appSource=readFileSync(new URL('../public/app-clone/app.js',import.meta.url),'utf8');
  const module={exports:{}};
  new Script(appSource,{filename:'app.js'}).runInNewContext({module,console,RBPermissionService:permissions});
  const core=module.exports,legacy=core.defaultState();
  legacy.entries.push({id:'private-admin',title:'Privado',amount:100,type:'Despesa',date:'01/01/2026'});
  legacy.homeExpenses.bills.push({id:'house-bill',title:'Energia',amount:100,dueDate:'10/01/2026'});
  const store=core.normalizeProfileStore({version:'2.0-users',activeProfileId:'admin',profiles:[{id:'admin',name:'Admin',role:'administrator',data:legacy},{id:'child',name:'Filho',role:'user',data:legacy}],sharedData:legacy});
  const admin=store.profiles.find(item=>item.id==='admin'),child=store.profiles.find(item=>item.id==='child'),house=store.profiles.find(item=>item.kind==='home');
  assert.equal(store.version,'3.0-profile-permissions');
  assert.equal(admin.data.entries.length,1);
  assert.equal(child.data.entries.length,0);
  assert.equal(house.loginEnabled,false);
  assert.equal(house.data.homeExpenses.bills.length,1);
  assert.equal(admin.data.homeExpenses.bills.length,0);
});

test('backend possui autorização central, proteção da Casa e auditoria de mudanças',()=>{
  const source=readFileSync(new URL('../src/profile-permissions.ts',import.meta.url),'utf8');
  const mobile=readFileSync(new URL('../src/mobile.ts',import.meta.url),'utf8');
  assert.match(source,/serverCanAccess/);
  assert.match(source,/visualização obrigatória das despesas da Casa/);
  assert.match(source,/Somente o administrador pode alterar permissões/);
  assert.match(mobile,/validateProfileStoreMutation/);
  assert.match(mobile,/profile\.store\.authorized/);
});
