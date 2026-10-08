/* Cloud snapshot adapter. Desktop calculations and profile permissions stay in app.js. */
(function (root) {
  'use strict';
  var tenant = new URLSearchParams(location.search).get('tenant') || 'local';
  root.RBTenantStorage = true;
  var key = 'rb_gestao_financeira_profiles_v1_' + tenant.replace(/[^a-zA-Z0-9_-]/g, '');
  var draftKey = key + '_cloud_draft', version = 0, pending = null, busy = false, conflict = false, timer = null, stopped = false;
  var save = root.RBStorageService.prototype.save;
  function api(data) {
    return fetch('/api/v1/mobile-access/store?tenantId=' + encodeURIComponent(tenant), { method: data ? 'PUT' : 'GET', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (localStorage.getItem('rb_gestao_auth_token') || '') }, body: data ? JSON.stringify(Object.assign({}, data, { tenantId: tenant })) : undefined, signal: AbortSignal.timeout(12000) }).then(async function (response) {
      var result = await response.json();
      if (!response.ok) { var error = new Error(result.message || result.error || 'Falha na sincronização.'); error.status = response.status; error.reason = result.reason; if (result.reason === 'tenant_mismatch' || response.status === 401) root.top.location.href = '/gestao'; throw error; }
      return result;
    });
  }
  function note(message, showRestore) {
    var card = document.getElementById('rb-cloud-sync-note');
    if (!card) { card = document.createElement('aside'); card.id = 'rb-cloud-sync-note'; card.className = 'card rb-cloud-sync-note'; card.innerHTML = '<p role="status"></p><button type="button" class="secondary-btn" hidden>Reabrir a base do servidor</button>'; document.querySelector('.main').prepend(card); }
    card.querySelector('p').textContent = message;
    var button = card.querySelector('button'); button.hidden = !showRestore;
    button.onclick = async function () {
      if (!confirm('Uma cópia das alterações locais ficará preservada neste navegador. Deseja carregar a base mais recente do servidor?')) return;
      button.disabled = true;
      try { var data = await api(); if (!data.profileStore) throw new Error('Não há uma base no servidor.'); localStorage.setItem(key + '_conflict_' + Date.now(), localStorage.getItem(key) || ''); localStorage.setItem(key, JSON.stringify(data.profileStore)); localStorage.removeItem(draftKey); location.reload(); } catch (error) { note(error.message, true); button.disabled = false; }
    };
  }
  function draft(value) {
    pending = { operationId: crypto.randomUUID(), profileStore: JSON.parse(JSON.stringify(value)), baseVersion: version };
    localStorage.setItem(draftKey, JSON.stringify(pending));
  }
  async function flush() {
    if (busy || conflict || !pending) return;
    busy = true; var sent = pending;
    try {
      var result = await api(sent); version = Number(result.version);
      if (pending === sent) { pending = null; localStorage.removeItem(draftKey); }
      else { pending.baseVersion = version; localStorage.setItem(draftKey, JSON.stringify(pending)); }
      document.getElementById('rb-cloud-sync-note')?.remove();
    } catch (error) {
      conflict = error.status === 409;
      note(conflict ? 'A base mudou em outro aparelho. Suas alterações locais estão preservadas; escolha reabrir a base do servidor para continuar.' : 'Não foi possível sincronizar: ' + error.message + ' As alterações locais foram preservadas.', conflict);
    } finally { busy = false; }
    if (pending && !conflict && pending !== sent) void flush();
  }
  root.RBStorageService.prototype.save = function (value) {
    var result = save.call(this, value); draft(value); void flush(); return result;
  };
  async function poll() {
    if (stopped || document.hidden || busy || conflict) return;
    if (pending) { await flush(); return; }
    busy = true;
    try {
      var data = await api();
      // Local edits created during this fetch must never be discarded.
      if (!pending && data.profileStore && Number(data.version) > version) {
        version = Number(data.version); localStorage.setItem(key, JSON.stringify(data.profileStore));
        root.dispatchEvent(new CustomEvent('rb-profile-store-updated', { detail: data.profileStore }));
      }
    } catch (error) { note('A conexão com o site está indisponível. Os dados locais estão preservados.', false); }
    finally { busy = false; }
    if (pending) void flush();
  }
  async function start() {
    try { pending = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { /* Keep any unreadable draft untouched. */ }
    try {
      var data = await api(); version = Number(data.version || 0);
      // Retry the original operation ID before declaring a conflict. The prior
      // request may have succeeded even if the browser never received its reply.
      if (!pending && data.profileStore) localStorage.setItem(key, JSON.stringify(data.profileStore));
    } catch (error) {
      if (error.reason === 'tenant_mismatch' || error.status === 401) { root.top.location.href = '/gestao'; return; }
      // Load last local base without inventing a server version.
    }
    var script = document.createElement('script'); script.src = 'app.js';
    script.onload = function () {
      if (conflict) note('Há alterações locais pendentes e uma versão diferente no servidor. A cópia local foi preservada.', true);
      void flush(); timer = setInterval(poll, 5000);
    };
    script.onerror = function () { note('Não foi possível carregar o aplicativo. Recarregue a página.', false); };
    document.body.appendChild(script);
  }
  root.addEventListener('focus', poll);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) void poll(); });
  root.addEventListener('beforeunload', function () { stopped = true; clearInterval(timer); });
  void start();
})(window);
