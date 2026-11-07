export const PROFILE_OPERATIONS = ['view','create','edit','delete','import','reconcile','export','administer'] as const;
export type ProfileOperation = typeof PROFILE_OPERATIONS[number];
type JsonRecord = Record<string, unknown>;
type ModulePolicy = { mode: 'none'|'individual'|'shared'; profileIds: string[]; operations: Record<ProfileOperation, boolean> };
type FinancialProfile = { id: string; name?: string; role?: string; kind?: string; active?: boolean; familyMember?: boolean; loginEnabled?: boolean; permissions?: JsonRecord; data?: JsonRecord };

export const PROFILE_MODULES: Record<string,string[]> = {
  dashboard:[],
  entries:['entries'], accounts:['bankAccounts','bankTransactions','savingsBoxes','savingsMovements'], investments:['investments','investmentMovements'],
  cards:['cards','cardTransactions'], invoices:['invoicePayments'], 'store-credit':['storeCredits'], bills:['bills'],
  salary:['salaryRecords'], loans:['loans'], subscriptions:['subscriptions'], 'home-expenses':['homeExpenses'], categories:['categories','categoryColors','investmentCategories'],
  institutions:['financialInstitutions'], reports:[],
  settings:[], account:[], plans:[], billing:[], help:[]
};

const record = (value: unknown): JsonRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
const profiles = (store: JsonRecord | null): FinancialProfile[] => Array.isArray(store?.profiles) ? store!.profiles.filter((item): item is FinancialProfile => !!item && typeof item === 'object' && typeof (item as FinancialProfile).id === 'string') : [];
const stable = (value: unknown) => JSON.stringify(value ?? null);
const unique = (value: unknown) => [...new Set((Array.isArray(value) ? value : []).map(String).filter(Boolean))];

export function normalizeServerPolicy(value: unknown): ModulePolicy {
  const source=record(value),operationsSource=record(source.operations),mode=source.mode;
  const normalizedMode: ModulePolicy['mode']=mode==='none'||mode==='shared'||mode==='individual'?mode:'individual';
  const operations={} as Record<ProfileOperation,boolean>;
  for(const operation of PROFILE_OPERATIONS)operations[operation]=normalizedMode!=='none'&&operationsSource[operation]===true;
  if(!operations.view)for(const operation of PROFILE_OPERATIONS)if(operation!=='view')operations[operation]=false;
  return {mode:normalizedMode,profileIds:normalizedMode==='shared'?unique(source.profileIds):[],operations};
}

export function serverCanAccess(actor: FinancialProfile, target: FinancialProfile, moduleId: string, operation: ProfileOperation): boolean {
  if(actor.active===false||target.active===false)return false;
  if(target.kind==='home'&&moduleId==='home-expenses'&&operation==='view'&&actor.kind!=='home'&&actor.familyMember!==false)return true;
  const policy=normalizeServerPolicy(record(actor.permissions)[moduleId]);
  if(policy.mode==='none'||!policy.operations[operation])return false;
  if(actor.id===target.id)return policy.mode==='individual'||policy.mode==='shared';
  return policy.mode==='shared'&&policy.profileIds.includes(target.id);
}

function changedOperation(before: unknown,after: unknown): ProfileOperation {
  const oldCount=Array.isArray(before)?before.length:-1,nextCount=Array.isArray(after)?after.length:-1;
  if(oldCount>=0&&nextCount>oldCount)return 'create';
  if(oldCount>=0&&nextCount<oldCount)return 'delete';
  return 'edit';
}

type PermissionAuditEvent = {action:string;targetProfileId:string;moduleId?:string;operation?:string};
export type PermissionValidation = { ok: true; audit: PermissionAuditEvent[] } | { ok:false; message:string };

export function validateProfileStoreMutation(before: JsonRecord | null, after: JsonRecord, actorProfileId?: string): PermissionValidation {
  const nextProfiles=profiles(after);
  if(!nextProfiles.length)return {ok:false,message:'A base precisa possuir pelo menos um perfil financeiro.'};
  const ids=new Set<string>();
  for(const profile of nextProfiles){
    if(!profile.id||ids.has(profile.id)||!profile.data||typeof profile.data!=='object')return {ok:false,message:'Perfis financeiros inválidos ou duplicados.'};
    ids.add(profile.id);
  }
  const houses=nextProfiles.filter(profile=>profile.kind==='home');
  if(String(after.version||'').startsWith('3.')&&(houses.length!==1||houses[0].loginEnabled!==false))return {ok:false,message:'A base deve manter exatamente um perfil Casa não autenticável.'};
  if(before&&!String(before.version||'').startsWith('3.')&&String(after.version||'').startsWith('3.'))return {ok:true,audit:[{action:'profile.store.migrated',targetProfileId:String(after.activeProfileId||'')}]};
  const oldProfiles=profiles(before),actor=oldProfiles.find(profile=>profile.id===actorProfileId)||nextProfiles.find(profile=>profile.id===actorProfileId);
  if(before&&String(before.version||'').startsWith('3.')&&!actor)return {ok:false,message:'O perfil responsável pela alteração não foi reconhecido.'};
  const audit: PermissionAuditEvent[]=[];
  if(!before)return {ok:true,audit};
  const actorIsAdmin=actor?.role==='administrator';
  const oldById=new Map(oldProfiles.map(profile=>[profile.id,profile]));
  if(stable(oldProfiles.map(profile=>profile.id).sort())!==stable(nextProfiles.map(profile=>profile.id).sort())&&!actorIsAdmin)return {ok:false,message:'Somente o administrador pode incluir ou excluir perfis.'};
  for(const target of nextProfiles){
    const previous=oldById.get(target.id);
    if(!previous)continue;
    if(stable(previous.permissions)!==stable(target.permissions)){
      if(!actorIsAdmin)return {ok:false,message:'Somente o administrador pode alterar permissões.'};
      audit.push({action:'profile.permissions.updated',targetProfileId:target.id});
    }
    if(target.kind==='home')continue;
    const home=houses[0],homePolicy=normalizeServerPolicy(record(target.permissions)['home-expenses']);
    if(target.active!==false&&target.familyMember!==false&&home&&(!homePolicy.operations.view||homePolicy.mode!=='shared'||!homePolicy.profileIds.includes(home.id)))return {ok:false,message:'A visualização obrigatória das despesas da Casa não pode ser removida de um membro ativo.'};
  }
  if(!actor)return {ok:true,audit}; // Legacy v2 -> v3 migration; authenticated tenant checks still apply.
  for(const target of nextProfiles){
    const previous=oldById.get(target.id);if(!previous)continue;
    const beforeData=record(previous.data),afterData=record(target.data);
    for(const [moduleId,keys] of Object.entries(PROFILE_MODULES)){
      for(const key of keys){
        if(stable(beforeData[key])===stable(afterData[key]))continue;
        const operation=changedOperation(beforeData[key],afterData[key]);
        if(!serverCanAccess(actor,target,moduleId,operation))return {ok:false,message:`O perfil atual não pode ${operation} dados do módulo ${moduleId} no perfil ${target.name||target.id}.`};
        audit.push({action:'profile.data.changed',targetProfileId:target.id,moduleId,operation});
        break;
      }
    }
  }
  return {ok:true,audit};
}

export function profileFinancialCount(store: JsonRecord): number {
  const list=profiles(store),sources=String(store.version||'').startsWith('3.')?list.map(profile=>record(profile.data)):[record(store.sharedData)];
  const keys=['entries','bankAccounts','bankTransactions','savingsBoxes','savingsMovements','cards','cardTransactions','invoicePayments','storeCredits','bills','investments','investmentMovements','loans','subscriptions','salaryRecords','homeExpenses'];
  return sources.reduce((total,data)=>total+keys.reduce((sum,key)=>{
    const value=data[key];if(Array.isArray(value))return sum+value.length;
    if(key==='homeExpenses'){const home=record(value);return sum+['residents','bills','residentDebts'].reduce((count,homeKey)=>count+(Array.isArray(home[homeKey])?(home[homeKey] as unknown[]).length:0),0);}
    return sum;
  },0),0);
}
