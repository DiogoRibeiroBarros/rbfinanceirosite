(function(root){
 'use strict';
 // Resolve when app.js creates the instance, after native bootstrap selects its tenant.
 function StorageService(storage,bridge){var tenant=(typeof location!=='undefined'&&location.search)?(new URLSearchParams(location.search).get('tenant')||'local'):'local';tenant=tenant.replace(/[^a-zA-Z0-9_-]/g,'');this.tenant=tenant;this.key='rb_gestao_financeira_profiles_v1_'+tenant;this.legacy='rb_gestao_financeira_windows_v120_'+tenant;this.storage=storage;this.bridge=bridge;this.failed=false;this.recovered=false;this.recoveredFrom='';}
 function parse(raw){if(typeof raw!=='string'||!raw.trim())return null;try{return JSON.parse(raw);}catch(_){return null;}}
 function extract(value){if(value&&typeof value==='object'&&value.profileStore&&typeof value.profileStore==='object')return value.profileStore;return value;}
 function usable(value){return !!(value&&typeof value==='object'&&!Array.isArray(value)&&((Array.isArray(value.profiles)&&value.profiles.length>0)||value.sharedData||Array.isArray(value.entries)||Array.isArray(value.bankAccounts)||Array.isArray(value.cards)||value.homeExpenses));}
 function suffixTime(key){var match=String(key||'').match(/_(\d{10,})$/);return match?Number(match[1]):0;}
 StorageService.prototype.archive=function(label,raw){if(!raw)return;try{this.storage.setItem(this.key+'_'+label+'_'+Date.now(),raw);}catch(_){/* Never make a recovery fail because the browser is out of space. */}};
 StorageService.prototype.backupKeys=function(){
  var result=[],storage=this.storage;
  if(!storage||typeof storage.length!=='number'||typeof storage.key!=='function')return result;
  for(var index=0;index<storage.length;index++){
   var key=storage.key(index);
   if(key&&(/^(?:.+)_(?:pre_migration|pre_recovery|conflict|corrupt|cloud_draft_preserved)_\d+$/.test(key))&&(key.indexOf(this.key+'_')===0))result.push(key);
  }
  return result.sort(function(a,b){return suffixTime(b)-suffixTime(a);});
 };
 StorageService.prototype.checkpoint=function(){var raw=this.storage.getItem(this.key)||this.storage.getItem(this.legacy);if(raw)this.archive('pre_migration',raw);};
 StorageService.prototype.load=function(){
  var existing=this.storage.getItem(this.key),old=this.storage.getItem(this.legacy),self=this;
  try{
   if(this.bridge){
    var result=this.bridge.load();
    if(!result.ok)throw new Error(result.error);
    if(result.value){var nativeValue=typeof result.value==='string'?parse(result.value):result.value;if(!usable(nativeValue))throw new Error('A base nativa retornou dados inválidos.');return nativeValue;}
   }
   var current=extract(parse(existing));
   if(usable(current)){if(existing||old)this.checkpoint();return current;}
   // A malformed primary value is never discarded. Keep its exact bytes before
   // looking for a previous checkpoint or a preserved cloud conflict.
   if(existing)this.archive('corrupt',existing);
   var candidates=[];
   if(old)candidates.push({key:this.legacy,raw:old});
   // Before tenant scoping was introduced the local desktop used unscoped keys.
   // Only the local tenant may read those keys; never cross-load another account.
   if(this.tenant==='local'){
    var unscoped=[ 'rb_gestao_financeira_profiles_v1','rb_gestao_financeira_windows_v120' ];
    unscoped.forEach(function(key){var raw=self.storage.getItem(key);if(raw)candidates.push({key:key,raw:raw});});
   }
   this.backupKeys().forEach(function(key){var raw=self.storage.getItem(key);if(raw)candidates.push({key:key,raw:raw});});
   for(var index=0;index<candidates.length;index++){
    var candidate=extract(parse(candidates[index].raw));
    if(!usable(candidate))continue;
    this.recovered=true;this.recoveredFrom=candidates[index].key;this.failed=false;
    // The corrupt primary remains recoverable under *_corrupt_*; the active key
    // is replaced only with a parsed backup so the next reload is stable.
    try{this.storage.setItem(this.key,JSON.stringify(candidate));}catch(_){/* Keep the in-memory recovery even if storage is full. */}
    return candidate;
   }
   if(existing)throw new Error('A base local está corrompida e nenhum backup válido foi encontrado.');
   if(old){var legacyValue=extract(parse(old));if(usable(legacyValue)){this.checkpoint();return legacyValue;}}
   return null;
  }catch(e){this.failed=true;throw e;}
 };
 StorageService.prototype.save=function(value){if(this.failed)throw new Error('Base preservada: restaure um backup para continuar.');if(this.bridge){var r=this.bridge.save(value);if(!r.ok)throw new Error(r.error);}this.storage.setItem(this.key,JSON.stringify(value));};
 StorageService.prototype.export=function(){return this.load();};
 StorageService.prototype.import=function(value){if(!value||!Array.isArray(value.profiles)||!value.sharedData)throw new Error('Backup inválido');this.checkpoint();if(this.bridge){var r=this.bridge.restore(value);if(!r.ok)throw new Error(r.error);}this.failed=false;this.storage.setItem(this.key,JSON.stringify(value));return value;};
 root.RBStorageService=StorageService;if(typeof module!=='undefined')module.exports=StorageService;
})(typeof window!=='undefined'?window:globalThis);
