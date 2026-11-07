(function (root) {
  'use strict';

  var MODES = ['none', 'individual', 'shared'];
  var OPERATIONS = ['view', 'create', 'edit', 'delete', 'import', 'reconcile', 'export', 'administer'];

  function uniqueStrings(value) {
    var seen = {};
    return (Array.isArray(value) ? value : []).map(function (item) { return String(item || '').trim(); }).filter(function (item) {
      if (!item || seen[item]) return false;
      seen[item] = true;
      return true;
    });
  }

  function operationDefaults(enabled) {
    return OPERATIONS.reduce(function (result, operation) { result[operation] = enabled !== false; return result; }, {});
  }

  function normalizeModulePolicy(value, fallbackMode) {
    var source = value && typeof value === 'object' ? value : {};
    var legacy = Object.prototype.hasOwnProperty.call(source, 'view') || Object.prototype.hasOwnProperty.call(source, 'create') || Object.prototype.hasOwnProperty.call(source, 'edit');
    var mode = MODES.indexOf(source.mode) >= 0 ? source.mode : (source.view === false ? 'none' : (fallbackMode || 'individual'));
    var operations = operationDefaults(mode !== 'none');
    var supplied = source.operations && typeof source.operations === 'object' ? source.operations : source;
    OPERATIONS.forEach(function (operation) {
      if (Object.prototype.hasOwnProperty.call(supplied, operation)) operations[operation] = supplied[operation] === true;
    });
    if (legacy && !Object.prototype.hasOwnProperty.call(supplied, 'delete')) operations.delete = source.edit !== false;
    if (mode === 'none') OPERATIONS.forEach(function (operation) { operations[operation] = false; });
    if (!operations.view) {
      operations.create = false;
      operations.edit = false;
      operations.delete = false;
      operations.import = false;
      operations.reconcile = false;
      operations.export = false;
      operations.administer = false;
    }
    return { mode: mode, profileIds: mode === 'shared' ? uniqueStrings(source.profileIds) : [], operations: operations };
  }

  function normalizePermissions(value, modules) {
    var source = value && typeof value === 'object' ? value : {};
    return (modules || []).reduce(function (result, module) {
      result[module.id] = normalizeModulePolicy(source[module.id], 'individual');
      return result;
    }, {});
  }

  function permissionFor(profile, moduleId) {
    return normalizeModulePolicy(profile && profile.permissions && profile.permissions[moduleId], 'individual');
  }

  function canAccess(input) {
    var actor = input && input.actor;
    var target = input && input.target;
    var operation = input && input.operation;
    var moduleId = input && input.moduleId;
    if (!actor || !target || OPERATIONS.indexOf(operation) < 0 || !moduleId || actor.active === false || target.active === false) return false;
    if (target.kind === 'home' && moduleId === 'home-expenses' && operation === 'view' && actor.kind !== 'home' && actor.familyMember !== false) return true;
    var policy = permissionFor(actor, moduleId);
    if (!policy.operations[operation] || policy.mode === 'none') return false;
    if (actor.id === target.id) return policy.mode === 'individual' || policy.mode === 'shared';
    return policy.mode === 'shared' && policy.profileIds.indexOf(target.id) >= 0;
  }

  function effectiveSummary(profile, modules, profiles) {
    return (modules || []).map(function (module) {
      var policy = permissionFor(profile, module.id);
      var names = (profiles || []).filter(function (candidate) { return policy.profileIds.indexOf(candidate.id) >= 0; }).map(function (candidate) { return candidate.name; });
      return {
        moduleId: module.id,
        moduleTitle: module.title,
        mode: policy.mode,
        sharedWith: names,
        operations: OPERATIONS.filter(function (operation) { return policy.operations[operation]; })
      };
    });
  }

  function consolidateRecords(input) {
    var actor=input&&input.actor,moduleId=input&&input.moduleId,operation=input&&input.operation||'view',getRecords=input&&input.getRecords,seen={};
    if(!actor||typeof getRecords!=='function')return [];
    return (input.profiles||[]).filter(function(target){return canAccess({actor:actor,target:target,moduleId:moduleId,operation:operation});}).reduce(function(result,target){
      (getRecords(target)||[]).forEach(function(record,index){var key=target.id+':'+String(record&&record.id||index);if(seen[key])return;seen[key]=true;var copy=record&&typeof record==='object'?Object.assign({},record):record;if(copy&&typeof copy==='object'){copy.ownerProfileId=target.id;copy.ownerProfileName=target.name;}result.push(copy);});return result;
    },[]);
  }

  var api = {
    MODES: MODES.slice(),
    OPERATIONS: OPERATIONS.slice(),
    operationDefaults: operationDefaults,
    normalizeModulePolicy: normalizeModulePolicy,
    normalizePermissions: normalizePermissions,
    permissionFor: permissionFor,
    canAccess: canAccess,
    effectiveSummary: effectiveSummary,
    consolidateRecords: consolidateRecords
  };

  root.RBPermissionService = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
