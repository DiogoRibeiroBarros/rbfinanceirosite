/* Cloud snapshot adapter. Desktop calculations and profile permissions stay in app.js. */
(function (root) {
  'use strict';
  var tenant = new URLSearchParams(location.search).get('tenant') || 'local';
  root.RBTenantStorage = true;
  var key = 'rb_gestao_financeira_profiles_v1_' + tenant.replace(/[^a-zA-Z0-9_-]/g, '');
  var draftKey = key + '_cloud_draft', version = 0, pending = null, busy = false, conflict = false, timer = null, stopped = false, recovered = false, started = false, transientFailures = 0;
  function requestSignal(timeout) {
    if (root.AbortSignal && typeof root.AbortSignal.timeout === 'function') return root.AbortSignal.timeout(timeout);
    if (!root.AbortController) return undefined;
    var controller = new root.AbortController(); root.setTimeout(function () { controller.abort(); }, timeout); return controller.signal;
  }
  function connectionScreen(mode, detail) {
    var overlay = document.getElementById('rb-connection-screen');
    if (!overlay) { overlay = document.createElement('section'); overlay.id = 'rb-connection-screen'; overlay.className = 'rb-connection-screen'; overlay.role = 'status'; document.body.appendChild(overlay); }
    var loading = mode === 'loading';
    overlay.innerHTML = '<div class="rb-connection-card"><div class="rb-connection-mark" aria-hidden="true">' + (loading ? '<span></span><span></span><span></span>' : '↗') + '</div><span class="settings-kicker">RB GESTÃO</span><h1>' + (loading ? 'Carregando o aplicativo' : 'Falha na comunicação') + '</h1><p>' + (detail || (loading ? 'Conectando sua conta com segurança.' : 'Não foi possível comunicar com o servidor agora. Seus dados locais continuam preservados.')) + '</p>' + (loading ? '<div class="rb-connection-progress" aria-hidden="true"><i></i></div>' : '<button type="button" class="primary-btn" data-connection-retry>Tentar novamente</button>') + '</div>';
    // Explicitly restore the overlay when it is needed.  Some WebViews keep
    // the computed style from a previous hidden state, so relying on the
    // boolean attribute alone can leave an invisible layer intercepting taps.
    overlay.hidden = false;
    if (overlay.style) {
      overlay.style.display = 'grid';
      overlay.style.visibility = 'visible';
      overlay.style.pointerEvents = 'auto';
    }
    var retry = overlay.querySelector('[data-connection-retry]'); if (retry) retry.onclick = function () { root.location.reload(); };
  }
  function hideConnectionScreen() {
    var overlay = document.getElementById('rb-connection-screen');
    if (!overlay) return;
    // The connection screen is only a bootstrap surface. Remove it after the
    // application has started so it can never sit above a settings control.
    overlay.hidden = true;
    if (overlay.style) {
      overlay.style.display = 'none';
      overlay.style.visibility = 'hidden';
      overlay.style.pointerEvents = 'none';
    }
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }
  function financialCount(store){var shared=store?.sharedData||{},home=shared.homeExpenses||{};return ['entries','bankAccounts','bankTransactions','cards','cardTransactions','invoicePayments','loans','subscriptions','investments','investmentMovements','savingsBoxes','savingsMovements','salaryRecords'].reduce(function(total,key){return total+(Array.isArray(shared[key])?shared[key].length:0);},0)+['residents','bills','residentDebts'].reduce(function(total,key){return total+(Array.isArray(home[key])?home[key].length:0);},0);}
  var save = root.RBStorageService.prototype.save;
  function api(data) {
    return fetch('/api/v1/mobile-access/store?tenantId=' + encodeURIComponent(tenant), { method: data ? 'PUT' : 'GET', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (localStorage.getItem('rb_gestao_auth_token') || '') }, body: data ? JSON.stringify(Object.assign({}, data, { tenantId: tenant })) : undefined, signal: requestSignal(12000) }).then(async function (response) {
      var raw = typeof response.text === 'function' ? await response.text() : '', result = {};
      if (raw) { try { result = JSON.parse(raw); } catch (_) { result = {}; } }
      else if (typeof response.json === 'function') { try { result = await response.json(); } catch (_) { result = {}; } }
      if (!response.ok) { var error = new Error(result.message || result.error || 'Falha na sincronização.'); error.status = response.status; error.reason = result.reason; if (result.reason === 'tenant_mismatch' || response.status === 401) root.top.location.href = '/gestao'; throw error; }
      return result;
    });
  }
  function note(message, showRestore, kind) {
    var card = document.getElementById('rb-cloud-sync-note');
    if (!card) { card = document.createElement('aside'); card.id = 'rb-cloud-sync-note'; card.className = 'card rb-cloud-sync-note'; card.innerHTML = '<p role="status"></p><button type="button" class="secondary-btn" hidden>Reabrir a base do servidor</button>'; document.querySelector('.main').prepend(card); }
    // DOMStringMap exists in browsers, but the lightweight test/WebView
    // shims may expose only setAttribute.  Avoid replacing `dataset` (it is a
    // read-only property in real browsers) while keeping both environments
    // safe.
    if (card.dataset) card.dataset.syncState = kind || 'info';
    else if (card.setAttribute) card.setAttribute('data-sync-state', kind || 'info');
    card.querySelector('p').textContent = message;
    var button = card.querySelector('button'); button.hidden = !showRestore;
    button.onclick = async function () {
      if (!confirm('Uma cópia das alterações locais ficará preservada neste navegador. Deseja carregar a base mais recente do servidor?')) return;
      button.disabled = true;
      try { var data = await api(); if (!data.profileStore) throw new Error('Não há uma base no servidor.'); localStorage.setItem(key + '_conflict_' + Date.now(), localStorage.getItem(key) || ''); localStorage.setItem(key, JSON.stringify(data.profileStore)); localStorage.removeItem(draftKey); location.reload(); } catch (error) { note(error.message, true); button.disabled = false; }
    };
  }
  function clearTransientNote() {
    var card = document.getElementById('rb-cloud-sync-note');
    var state = card && card.dataset ? card.dataset.syncState : card && card.getAttribute ? card.getAttribute('data-sync-state') : '';
    if (card && state === 'transient') card.remove();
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
      document.getElementById('rb-cloud-sync-note')?.remove(); hideConnectionScreen();
    } catch (error) {
      conflict = error.status === 409;
      if (conflict) note('A base mudou em outro aparelho. Suas alterações locais estão preservadas; escolha reabrir a base do servidor para continuar.', true);
      else if (started) note('Comunicação temporariamente indisponível. As alterações locais continuam preservadas; tentaremos novamente automaticamente.', false, 'transient');
      else connectionScreen('error', 'Não foi possível sincronizar com o servidor. As alterações locais continuam preservadas.');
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
      transientFailures = 0;
      clearTransientNote();
      // Local edits created during this fetch must never be discarded.
      if (!pending && data.profileStore && Number(data.version) > version) {
        version = Number(data.version); localStorage.setItem(key, JSON.stringify(data.profileStore));
        root.dispatchEvent(new CustomEvent('rb-profile-store-updated', { detail: data.profileStore }));
      }
    } catch (error) { if (started) { transientFailures += 1; if (transientFailures >= 3) note('Comunicação temporariamente indisponível. Os dados locais continuam disponíveis; tentando novamente.', false, 'transient'); } else connectionScreen('error'); }
    finally { busy = false; }
    if (pending) void flush();
  }
  async function start() {
    connectionScreen('loading');
    try { pending = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { /* Keep any unreadable draft untouched. */ }
    try {
      var data = await api(); version = Number(data.version || 0);
      if(pending && financialCount(pending.profileStore)===0 && data.profileStore && financialCount(data.profileStore)>0){
        // Archive first. Only the empty auto-created draft is retired; meaningful
        // local edits still require an explicit conflict decision from the user.
        localStorage.setItem(draftKey+'_preserved_'+Date.now(),JSON.stringify(pending));
        localStorage.setItem(key+'_pre_recovery_'+Date.now(),localStorage.getItem(key)||'');
        localStorage.setItem(key,JSON.stringify(data.profileStore));
        localStorage.removeItem(draftKey);pending=null;recovered=true;
      }
      // Retry the original operation ID before declaring a conflict. The prior
      // request may have succeeded even if the browser never received its reply.
      if (!pending && data.profileStore) localStorage.setItem(key, JSON.stringify(data.profileStore));
    } catch (error) {
      if (error.reason === 'tenant_mismatch' || error.status === 401) { root.top.location.href = '/gestao'; return; }
      // A rede pode oscilar enquanto a página abre. Não bloqueie a pessoa em
      // uma tela de erro: inicialize com a cópia local (sem apagá-la) e deixe
      // a sincronização tentar novamente em segundo plano.
      recovered = 'offline';
    }
    var script = document.createElement('script'); script.src = 'app.js';
    script.onload = function () {
      started = true;
      hideConnectionScreen();
      if(recovered===true)note('A base do servidor foi recuperada. A cópia local anterior ficou preservada neste navegador.',false);
      if(recovered==='offline')note('Sem comunicação momentânea. Seus dados locais foram preservados e tentaremos sincronizar novamente automaticamente.',false,'transient');
      if (conflict) note('Há alterações locais pendentes e uma versão diferente no servidor. A cópia local foi preservada.', true);
      void flush(); timer = setInterval(poll, 5000);
    };
    script.onerror = function () { connectionScreen('error', 'Não foi possível carregar o aplicativo. Tente novamente.'); };
    document.body.appendChild(script);
  }
  root.RBCloudSync = { preparePairing: async function () {
    // Never generate a code while the visible base is still an unsaved draft.
    for(var i=0;busy&&i<240;i++)await new Promise(function(resolve){setTimeout(resolve,50);});
    if(busy||conflict)throw new Error('A base precisa ser sincronizada antes de gerar o código. Reabra a base do servidor se houver conflito.');
    await flush();
    for(var j=0;busy&&j<240;j++)await new Promise(function(resolve){setTimeout(resolve,50);});
    if(busy||pending||conflict)throw new Error('Os dados ainda não foram salvos no site. Aguarde a sincronização antes de gerar o código.');
    var current=await api();
    if(current.tenantId!==tenant||!current.profileStore)throw new Error('Não foi possível confirmar a base desta conta.');
    return {tenantId:tenant,version:current.version};
  }};
  root.addEventListener('focus', poll);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) void poll(); });
  root.addEventListener('beforeunload', function () { stopped = true; clearInterval(timer); });
  void start();
})(window);
