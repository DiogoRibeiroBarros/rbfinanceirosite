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
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]; }); }
  function date(value) { if (!value) return 'Não definida'; var parsed = new Date(value); return isNaN(parsed.getTime()) ? esc(value) : parsed.toLocaleDateString('pt-BR'); }
  function renderAccountPortal(commercial, account, authToken) {
    var expiry = account.plan === 'VIP' ? 'Vitalícia' : date(account.plan_expires_at);
    commercial.innerHTML = '<section class="rb-account-reference"><div class="commercial-card-top"><div><span class="commercial-eyebrow">LICENÇA E SINCRONIZAÇÃO</span><h2>Conta RB Gestão</h2><p>Use a mesma conta no desktop e nos seus dispositivos autorizados.</p></div><span class="commercial-status-dot online">Serviço online</span></div><div class="commercial-account-head"><div class="commercial-avatar">' + esc(String(account.name || 'R').charAt(0).toUpperCase()) + '</div><div><span class="commercial-eyebrow">CONTA CONECTADA</span><h2>' + esc(account.name) + '</h2><p>' + esc(account.email) + (account.email_verified_at ? '' : ' · verificação pendente') + '</p></div><span class="commercial-plan">' + esc(account.plan || 'FREE') + '</span></div><div class="commercial-account-summary"><div><small>Status</small><strong>' + esc(account.status || 'active') + '</strong></div><div><small>Licença offline até</small><strong>' + expiry + '</strong></div><div><small>Dispositivos</small><strong id="rb-account-device-count">…</strong></div></div><div class="row wrap commercial-account-actions"><button class="primary-btn" type="button" data-account-action="refresh">Atualizar licença</button><button class="secondary-btn" type="button" data-account-action="devices">Meus dispositivos</button><button class="secondary-btn" type="button" data-account-action="verify">Reenviar verificação</button><button class="secondary-btn" type="button" data-account-action="logout">Sair da conta</button></div><div class="row wrap"><button class="primary-btn" type="button" data-account-action="pro">Conhecer PRO</button><button class="secondary-btn" type="button" data-account-action="terms">Termos e privacidade</button><button class="secondary-btn" type="button" data-account-action="import">Importar dados locais</button></div><p class="rb-account-version">Conta criada em ' + date(account.created_at) + ' · ID ' + esc(account.id) + '</p><input id="rb-account-import-file" type="file" accept="application/json,.json" hidden><p id="rb-account-message" class="commercial-message" role="status"></p><div id="rb-account-details" class="rb-account-details" hidden></div></section>';
    var message = commercial.querySelector('#rb-account-message');
    var details = commercial.querySelector('#rb-account-details');
    function showMessage(text) { message.textContent = text; }
    async function loadDevices() { var response = await fetch('/api/v1/account/devices', { headers: { authorization: 'Bearer ' + authToken } }); var data = await response.json().catch(function () { return {}; }); var devices = data.devices || []; commercial.querySelector('#rb-account-device-count').textContent = String(devices.filter(function (item) { return !item.revoked_at; }).length); details.hidden = false; details.innerHTML = devices.length ? devices.map(function (item) { return '<div class="list-row"><div><strong>' + esc(item.name) + '</strong><span>' + esc(item.platform) + ' · último acesso ' + date(item.last_seen_at) + '</span></div><span>' + (item.revoked_at ? 'Encerrado' : 'Ativo') + '</span></div>'; }).join('') : '<p>Nenhum dispositivo conectado.</p>'; }
    loadDevices().catch(function () { commercial.querySelector('#rb-account-device-count').textContent = '0'; });
    commercial.querySelectorAll('[data-account-action]').forEach(function (button) { button.onclick = async function () { var action = button.dataset.accountAction; if (action === 'devices') { await loadDevices(); showMessage('Dispositivos autorizados carregados.'); } else if (action === 'refresh') { showMessage('Licença consultada no servidor.'); await loadDevices(); } else if (action === 'verify') showMessage(account.email_verified_at ? 'E-mail já verificado.' : 'A verificação de e-mail será disponibilizada pelo servidor.'); else if (action === 'terms') showMessage('Termos e privacidade do RB Gestão Financeira.'); else if (action === 'pro') showMessage('Consulte os planos disponíveis no painel administrativo.'); else if (action === 'logout') { await fetch('/api/v1/auth/logout', { method: 'POST', headers: { authorization: 'Bearer ' + authToken } }).catch(function () {}); window.localStorage.removeItem('rb_gestao_auth_token'); window.top.location.href = '/gestao'; } else if (action === 'import') commercial.querySelector('#rb-account-import-file').click(); }; });
    commercial.querySelector('#rb-account-import-file').onchange = async function (event) { var file = event.target.files[0]; if (!file) return; try { var raw = JSON.parse(await file.text()); if (!raw.profileStore || !raw.profileStore.sharedData) throw new Error('Selecione um JSON exportado pelo aplicativo desktop.'); var response = await fetch('/api/v1/import/desktop', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + authToken }, body: JSON.stringify(raw) }); var result = await response.json().catch(function () { return {}; }); if (!response.ok) throw new Error(result.error || 'Não foi possível importar os dados.'); showMessage('Dados locais importados com sucesso.'); } catch (error) { showMessage(error.message || 'Arquivo inválido.'); } event.target.value = ''; };
    return;
    var expiry = account.plan === 'VIP' ? 'Vitalícia' : date(account.plan_expires_at);
    commercial.innerHTML = '<div class="rb-account-portal"><div class="settings-heading"><div><span class="settings-kicker">CONTA RB GESTÃO</span><h2 class="card-title">Minha conta</h2><p class="card-subtitle">Gerencie seus dados, assinatura e segurança pelo portal web.</p></div><span class="pill green">' + esc(account.plan || 'FREE') + '</span></div>' +
      '<div class="rb-account-tabs" role="tablist"><button class="secondary-btn active" data-account-tab="overview">Visão geral</button><button class="secondary-btn" data-account-tab="data">Meus dados</button><button class="secondary-btn" data-account-tab="plan">Meu plano</button><button class="secondary-btn" data-account-tab="payments">Pagamentos</button><button class="secondary-btn" data-account-tab="security">Dispositivos e segurança</button></div>' +
      '<div class="rb-account-panel" data-account-panel="overview"><div class="commercial-account-head"><div class="commercial-avatar">' + esc(String(account.name || 'R').charAt(0).toUpperCase()) + '</div><div><span class="commercial-eyebrow">CONTA CONECTADA</span><h2>' + esc(account.name) + '</h2><p>' + esc(account.email) + '</p></div><span class="commercial-plan">' + esc(account.plan || 'FREE') + '</span></div><div class="grid grid-3"><div><small>Status</small><strong>' + esc(account.status || 'active') + '</strong></div><div><small>Plano</small><strong>' + esc(account.plan || 'FREE') + '</strong></div><div><small>Próximo vencimento</small><strong>' + expiry + '</strong></div></div><div class="rb-account-import"><div><strong>Dados locais</strong><span>Traga para esta conta os dados exportados do aplicativo desktop.</span></div><input id="rb-account-import-file" type="file" accept="application/json,.json" hidden><button type="button" class="primary-btn" id="rb-account-import-button">Importar dados locais</button><small id="rb-account-import-status"></small></div></div>' +
      '<div class="rb-account-panel" data-account-panel="data" hidden><form id="rb-profile-form" class="form-grid"><label>Nome<input name="name" value="' + esc(account.name) + '" required maxlength="120"></label><label>Telefone<input name="phone" value="' + esc(account.phone || '') + '" maxlength="30" inputmode="tel"></label><label class="form-full">Avatar (URL)<input name="avatarUrl" value="' + esc(account.avatar_url || '') + '" maxlength="500" placeholder="https://..."></label><label class="form-full">E-mail<input value="' + esc(account.email) + '" disabled><small>Para alterar o e-mail é necessária uma nova verificação de titularidade.</small></label><button class="primary-btn" type="submit">Salvar dados</button><span id="rb-profile-status" class="form-note"></span></form><hr><form id="rb-password-form" class="form-grid"><label>Senha atual<input name="currentPassword" type="password" required autocomplete="current-password"></label><label>Nova senha<input name="newPassword" type="password" minlength="8" required autocomplete="new-password"></label><button class="secondary-btn" type="submit">Alterar senha</button><span id="rb-password-status" class="form-note"></span></form></div>' +
      '<div class="rb-account-panel" data-account-panel="plan" hidden><div class="grid grid-3"><div><small>Plano contratado</small><strong>' + esc(account.plan || 'FREE') + '</strong></div><div><small>Situação</small><strong>' + esc(account.status || 'active') + '</strong></div><div><small>Vencimento</small><strong>' + expiry + '</strong></div></div><p class="card-subtitle">Os recursos, valores e limites são definidos pelo painel administrativo. Alterações de plano e cancelamentos só são confirmados pelo servidor.</p></div>' +
      '<div class="rb-account-panel" data-account-panel="payments" hidden><div id="rb-payments-list" class="list"><p class="card-subtitle">Carregando histórico financeiro…</p></div></div>' +
      '<div class="rb-account-panel" data-account-panel="security" hidden><div id="rb-devices-list" class="list"><p class="card-subtitle">Carregando dispositivos e sessões…</p></div></div>' +
      '<div class="settings-actions"><button type="button" class="secondary-btn" id="rb-web-account-logout">Sair da conta</button></div></div>';
    commercial.querySelectorAll('[data-account-tab]').forEach(function (button) { button.onclick = function () { commercial.querySelectorAll('[data-account-tab]').forEach(function (item) { item.classList.toggle('active', item === button); }); commercial.querySelectorAll('[data-account-panel]').forEach(function (panel) { panel.hidden = panel.dataset.accountPanel !== button.dataset.accountTab; }); if (button.dataset.accountTab === 'payments') loadPayments(); if (button.dataset.accountTab === 'security') loadDevices(); }; });
    commercial.querySelector('#rb-web-account-logout').onclick = async function () { await fetch('/api/v1/auth/logout', { method: 'POST', headers: { authorization: 'Bearer ' + authToken } }).catch(function () {}); window.localStorage.removeItem('rb_gestao_auth_token'); window.top.location.href = '/gestao'; };
    commercial.querySelector('#rb-account-import-button').onclick = function () { commercial.querySelector('#rb-account-import-file').click(); };
    commercial.querySelector('#rb-account-import-file').onchange = async function (event) { var file = event.target.files[0]; if (!file) return; var status = commercial.querySelector('#rb-account-import-status'); status.textContent = 'Importando…'; try { var raw = JSON.parse(await file.text()); if (!raw.profileStore || !raw.profileStore.sharedData) throw new Error('Selecione um JSON exportado pelo aplicativo desktop.'); var response = await fetch('/api/v1/import/desktop', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + authToken }, body: JSON.stringify(raw) }); var result = await response.json().catch(function () { return {}; }); if (!response.ok) throw new Error(result.error || 'Não foi possível importar os dados.'); status.textContent = 'Dados importados. Atualizando…'; window.setTimeout(function () { window.location.reload(); }, 500); } catch (error) { status.textContent = error.message || 'Arquivo inválido.'; } event.target.value = ''; };
    commercial.querySelector('#rb-profile-form').onsubmit = async function (event) { event.preventDefault(); var status = commercial.querySelector('#rb-profile-status'); status.textContent = 'Salvando…'; var data = Object.fromEntries(new FormData(event.target)); var response = await fetch('/api/v1/account/profile', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + authToken }, body: JSON.stringify(data) }); var result = await response.json().catch(function () { return {}; }); status.textContent = response.ok ? 'Dados atualizados.' : (result.error || 'Não foi possível salvar.'); };
    commercial.querySelector('#rb-password-form').onsubmit = async function (event) { event.preventDefault(); var status = commercial.querySelector('#rb-password-status'); status.textContent = 'Atualizando…'; var data = Object.fromEntries(new FormData(event.target)); var response = await fetch('/api/v1/account/password', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + authToken }, body: JSON.stringify(data) }); var result = await response.json().catch(function () { return {}; }); status.textContent = response.ok ? 'Senha atualizada. Outras sessões foram encerradas.' : (result.error || 'Não foi possível alterar a senha.'); if (response.ok) event.target.reset(); };
    async function loadPayments() { var target = commercial.querySelector('#rb-payments-list'); var response = await fetch('/api/v1/account/subscription', { headers: { authorization: 'Bearer ' + authToken } }); var data = await response.json().catch(function () { return {}; }); var rows = data.payments || []; target.innerHTML = rows.length ? rows.map(function (item) { return '<div class="list-row"><strong>' + esc(item.plan) + '</strong><span>' + esc(item.status) + ' · ' + date(item.paid_at || item.due_at || item.created_at) + '</span></div>'; }).join('') : '<p class="card-subtitle">Nenhum pagamento registrado pelo provedor.</p>'; }
    async function loadDevices() { var target = commercial.querySelector('#rb-devices-list'); var response = await fetch('/api/v1/account/devices', { headers: { authorization: 'Bearer ' + authToken } }); var data = await response.json().catch(function () { return {}; }); var rows = data.devices || []; target.innerHTML = rows.length ? rows.map(function (item) { return '<div class="list-row"><div><strong>' + esc(item.name) + '</strong><span>' + esc(item.platform) + ' · último acesso ' + date(item.last_seen_at) + '</span></div>' + (item.revoked_at ? '<span>Encerrado</span>' : '<button class="secondary-btn" data-revoke-device="' + esc(item.id) + '">Desconectar</button>') + '</div>'; }).join('') : '<p class="card-subtitle">Nenhum dispositivo registrado.</p>'; target.querySelectorAll('[data-revoke-device]').forEach(function (button) { button.onclick = async function () { await fetch('/api/v1/account/devices/' + encodeURIComponent(button.dataset.revokeDevice), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + authToken }, body: JSON.stringify({ action: 'revoke' }) }); loadDevices(); }; }); }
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
          fetch('/api/v1/account', { headers: { authorization: 'Bearer ' + authToken } }).then(function (response) { return response.ok ? response.json() : null; }).then(function (account) { if (account) renderAccountPortal(commercial, account, authToken); }).catch(function () {});
        }
      }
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
