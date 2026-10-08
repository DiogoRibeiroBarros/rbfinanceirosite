/* Web edition: keeps the desktop interface and local data model, while removing
   only desktop-only backup, update and remote-connection controls. */
(function () {
  'use strict';
  var hiddenLabels = ['backup', 'atualização', 'atualizacao', 'conexão', 'conexao', 'conectar ao desktop', 'pareamento'];
  function hideDesktopOnlyControls() {
    document.querySelectorAll('button, a, .settings-tab, .settings-card, .setting-row, section, article').forEach(function (node) {
      var text = String(node.textContent || '').trim().toLowerCase();
      if (!text || text.length > 180) return;
      if (hiddenLabels.some(function (label) { return text === label || text.indexOf(label) === 0 || text.indexOf(' ' + label) >= 0; })) {
        node.hidden = true;
      }
    });
  }
  function markWebMode() {
    document.documentElement.dataset.platform = 'web';
    hideDesktopOnlyControls();
    var accountTitle = document.querySelector('#screen-title');
    if (accountTitle && accountTitle.textContent.trim() === 'Minha conta') {
      var commercial = document.querySelector('.rb-commercial-card');
      var authToken = window.localStorage.getItem('rb_gestao_auth_token');
      if (commercial && commercial.dataset.webAccount !== '1') {
        commercial.dataset.webAccount = '1';
        if (!authToken) {
          commercial.innerHTML = '<div class="settings-heading"><div><span class="settings-kicker">CONTA RB GESTÃO</span><h2 class="card-title">Acesse sua conta online</h2><p class="card-subtitle">Entre pelo portal web para consultar usuário, plano, vencimento e dispositivos autorizados.</p></div></div><a class="lime-btn" href="/gestao" target="_top">Entrar no RB Gestão</a>';
        } else {
          fetch('/api/v1/account', { headers: { authorization: 'Bearer ' + authToken } }).then(function (response) { return response.ok ? response.json() : null; }).then(function (account) {
            if (!account) return;
            var expiry = account.plan === 'VIP' ? 'Vitalícia' : (account.plan_expires_at ? new Date(account.plan_expires_at).toLocaleDateString('pt-BR') : 'Não definida');
            commercial.innerHTML = '<div class="settings-heading"><div><span class="settings-kicker">CONTA LOGADA</span><h2 class="card-title">' + String(account.name || '') + '</h2><p class="card-subtitle">' + String(account.email || '') + '</p></div><span class="pill green">' + String(account.plan || 'FREE') + '</span></div><div class="grid grid-3"><div><small>Status</small><strong>' + String(account.status || 'active') + '</strong></div><div><small>Plano</small><strong>' + String(account.plan || 'FREE') + '</strong></div><div><small>Vencimento</small><strong>' + expiry + '</strong></div></div><div class="settings-actions"><button type="button" class="secondary-btn" id="rb-web-account-logout">Sair da conta</button></div>';
            var logout = commercial.querySelector('#rb-web-account-logout');
            if (logout) logout.onclick = async function () {
              await fetch('/api/v1/auth/logout', { method: 'POST', headers: { authorization: 'Bearer ' + authToken } }).catch(function () {});
              window.localStorage.removeItem('rb_gestao_auth_token');
              window.top.location.href = '/gestao';
            };
          }).catch(function () {});
        }
      }
    }
    var screenTitle = document.querySelector('#screen-title');
    if (screenTitle && screenTitle.textContent.trim() === 'Minha conta' && !document.querySelector('#rb-web-account-plan')) {
      fetch('/api/v1/account', { headers: { authorization: 'Bearer ' + window.localStorage.getItem('rb_gestao_auth_token') } }).then(function (response) { return response.ok ? response.json() : null; }).then(function (account) {
        if (!account || !screenTitle) return;
        var content = document.querySelector('#content'); if (!content) return;
        var card = document.createElement('section'); card.id = 'rb-web-account-plan'; card.className = 'card';
        var expiry = account.plan === 'VIP' ? 'Vitalícia' : (account.plan_expires_at ? new Date(account.plan_expires_at).toLocaleDateString('pt-BR') : 'Não definida');
        card.innerHTML = '<div class="settings-heading"><div><span class="settings-kicker">CONTA LOGADA</span><div class="card-title">' + String(account.name || '') + '</div><p class="card-subtitle">' + String(account.email || '') + '</p></div><span class="pill green">' + String(account.plan || 'FREE') + '</span></div><div class="grid grid-3"><div><small>Status</small><strong>' + String(account.status || 'active') + '</strong></div><div><small>Plano</small><strong>' + String(account.plan || 'FREE') + '</strong></div><div><small>Vencimento</small><strong>' + expiry + '</strong></div></div>';
        content.prepend(card);
      }).catch(function () {});
    }
    var settingsPage = document.querySelector('#settings-page .settings-container');
    if (settingsPage && !document.querySelector('#rb-web-import-card')) {
      var card = document.createElement('section'); card.id = 'rb-web-import-card'; card.className = 'card settings-section';
      card.innerHTML = '<div class="settings-heading"><div><span class="settings-kicker">DADOS</span><div class="card-title">Importar base do aplicativo Windows</div><p class="card-subtitle">Carregue o JSON exportado no desktop para esta conta.</p></div><span class="settings-icon">⇧</span></div><input id="rb-web-import-file" type="file" accept="application/json,.json" hidden><button type="button" class="lime-btn" id="rb-web-import-button">Importar base desktop</button><span id="rb-web-import-status" class="form-note"></span>';
      settingsPage.appendChild(card);
      card.querySelector('#rb-web-import-button').onclick = function () { card.querySelector('#rb-web-import-file').click(); };
      card.querySelector('#rb-web-import-file').onchange = async function (event) {
        var file = event.target.files[0]; if (!file) return;
        var status = card.querySelector('#rb-web-import-status'); status.textContent = 'Importando…';
        try {
          var raw = JSON.parse(await file.text()); if (!raw.profileStore || !raw.profileStore.sharedData) throw new Error('Selecione um JSON exportado pelo aplicativo Windows.');
          var token = window.localStorage.getItem('rb_gestao_auth_token'); var response = await fetch('/api/v1/import/desktop', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(raw) }); var result = await response.json();
          if (!response.ok) throw new Error(result.error || 'Falha na importação.');
          window.sessionStorage.removeItem('rb_desktop_import_checked_' + tenant); status.textContent = 'Base importada. Recarregando…'; window.setTimeout(function () { window.location.reload(); }, 400);
        } catch (error) { status.textContent = error.message || 'Não foi possível importar a base.'; }
        event.target.value = '';
      };
    }
    if (window.RBStorageService && !window.RBStorageService.prototype.__rbApiSync) {
      var save = window.RBStorageService.prototype.save;
      window.RBStorageService.prototype.save = function (value) {
        var result = save.call(this, value);
        var token = window.localStorage.getItem('rb_gestao_auth_token');
        if (token) fetch('/api/v1/records', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ kind: 'profile_store', payload: value }) }).catch(function () {});
        return result;
      };
      window.RBStorageService.prototype.__rbApiSync = true;
    }
    var token = window.localStorage.getItem('rb_gestao_auth_token');
    var tenant = new URLSearchParams(window.location.search).get('tenant') || 'local';
    var checkKey = 'rb_desktop_import_checked_' + tenant;
    var profileKey = 'rb_gestao_financeira_profiles_v1_' + tenant.replace(/[^a-zA-Z0-9_-]/g, '');
    if (token && !window.sessionStorage.getItem(checkKey)) {
      window.sessionStorage.setItem(checkKey, '1');
      fetch('/api/v1/records?kind=desktop_backup', { headers: { authorization: 'Bearer ' + token } }).then(function (response) { return response.ok ? response.json() : null; }).then(function (data) {
        var row = data && data.records && data.records[0];
        if (!row || !row.payload_json) return;
        try { var imported = JSON.parse(row.payload_json); if (imported && imported.profiles && imported.sharedData) { window.localStorage.setItem(profileKey, JSON.stringify(imported)); window.location.reload(); } } catch (_) {}
      }).catch(function () {});
    }
  }
  new MutationObserver(hideDesktopOnlyControls).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', markWebMode);
  setTimeout(markWebMode, 250);
})();
