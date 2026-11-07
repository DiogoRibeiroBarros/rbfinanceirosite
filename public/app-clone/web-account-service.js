/* Browser equivalent of app/services/account-service.cjs from rbcontrolefinanceiro.
   Keeps the desktop commercial.call contract and uses the authenticated site API. */
(function (root) {
  'use strict';
  var tokenKey = 'rb_gestao_auth_token';
  var installationKey = 'rb_gestao_web_installation_v1';
  var installationId = localStorage.getItem(installationKey) || crypto.randomUUID();
  localStorage.setItem(installationKey, installationId);
  var current = null, refreshing = null, dialog = null;
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function formatDate(value) { return value ? new Date(value).toLocaleString('pt-BR') : '—'; }
  async function request(path, data, method) {
    var response = await fetch(path, {
      method: method || (data === undefined ? 'GET' : 'POST'),
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (localStorage.getItem(tokenKey) || '') },
      body: data === undefined ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(12000)
    });
    var result = await response.json().catch(function () { return {}; });
    if (!response.ok) {
      var error = new Error(result.error || 'Não foi possível concluir a operação.');
      error.status = response.status;
      throw error;
    }
    return result;
  }
  function snapshot(account) {
    return {
      configured: true, onboarded: true, installationId: installationId,
      appVersion: document.querySelector('#app-version')?.textContent.replace(/^Versão\s*/, '') || '2.4.36',
      user: { id: account.id, name: account.name, email: account.email, verified: !!account.email_verified_at, canManageUsers: account.can_manage_users === true },
      subscription: { plan: account.plan, status: account.subscription_status || account.status },
      license: { plan: account.plan || 'FREE', offlineGraceUntil: account.plan_expires_at, perpetual: account.plan === 'VIP',
        entitlements: { features: account.plan_permissions || {}, limits: Object.assign({}, account.plan_limits || {}, { devices: account.device_count }) } },
      account: account, message: ''
    };
  }
  async function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async function () {
      if (!localStorage.getItem(tokenKey)) return { configured: true, onboarded: true, user: null };
      var account = await request('/api/v1/account');
      var tenant = new URLSearchParams(location.search).get('tenant');
      if (tenant && account.tenant_id && tenant !== account.tenant_id) {
        location.replace('/app-clone/?tenant=' + encodeURIComponent(account.tenant_id));
        throw new Error('Redirecionando para a base da conta autenticada.');
      }
      current = snapshot(account);
      return current;
    })().finally(function () { refreshing = null; });
    return refreshing;
  }
  function modal(title, html) {
    if (dialog) dialog.close();
    var previousFocus = document.activeElement;
    dialog = document.createElement('dialog');
    dialog.className = 'rb-account-dialog';
    dialog.innerHTML = '<header><h2>' + esc(title) + '</h2><button type="button" class="secondary-btn" data-close aria-label="Fechar">Fechar</button></header><div class="rb-account-dialog-body">' + html + '</div>';
    document.body.appendChild(dialog);
    var activeDialog = dialog;
    activeDialog.querySelector('[data-close]').onclick = function () { activeDialog.close(); };
    activeDialog.onclose = function () { activeDialog.remove(); if (dialog === activeDialog) dialog = null; if (previousFocus && previousFocus.isConnected) previousFocus.focus(); };
    activeDialog.showModal();
    return activeDialog;
  }
  function formError(target, error) {
    target.textContent = error.message || String(error);
    target.hidden = false;
  }
  async function devices() {
    var data = await request('/api/v1/account/devices');
    var rows = data.devices || [];
    var html = '<h3>Dispositivos autorizados</h3>' + (rows.length ? rows.map(function (d) {
      return '<div class="rb-account-device"><div><strong>' + esc(d.name) + '</strong><small>' + esc(d.platform) + ' · ' + formatDate(d.last_seen_at) + '</small></div>' +
        (d.revoked_at ? '<span>Desconectado</span>' : '<button type="button" class="secondary-btn" data-revoke="' + esc(d.id) + '">Encerrar acesso</button>') + '</div>';
    }).join('') : '<p>Nenhum dispositivo autorizado.</p>');
    html += '<h3>Sessões ativas</h3>' + (data.sessions || []).map(function (s) {
      return '<div class="rb-account-device"><div><strong>' + (s.current ? 'Esta sessão' : 'Outra sessão') + '</strong><small>Iniciada em ' + formatDate(s.created_at) + '</small></div>' +
        (s.current ? '<span class="pill green">Atual</span>' : '<button type="button" class="secondary-btn" data-session="' + esc(s.id) + '">Desconectar</button>') + '</div>';
    }).join('') + '<p role="alert" class="commercial-form-error" hidden></p>';
    var view = modal('Meus dispositivos', html);
    view.querySelectorAll('[data-revoke], [data-session]').forEach(function (button) {
      button.onclick = async function () {
        button.disabled = true;
        try {
          if (button.dataset.session) await request('/api/v1/account/sessions/' + encodeURIComponent(button.dataset.session), {});
          else await request('/api/v1/account/devices/' + encodeURIComponent(button.dataset.revoke), { action: 'revoke' });
          await refresh();
          await root.RBCommercial.refresh();
          await devices();
        } catch (error) { formError(view.querySelector('[role="alert"]'), error); button.disabled = false; }
      };
    });
    return rows;
  }
  async function profile() {
    var state = await refresh(), a = state.account;
    var view = modal('Meus dados', '<form data-profile class="rb-account-form"><label>Nome completo<input class="input" name="name" value="' + esc(a.name) + '" required minlength="2" maxlength="120" autocomplete="name"></label><label>Telefone<input class="input" name="phone" value="' + esc(a.phone || '') + '" maxlength="30" autocomplete="tel" inputmode="tel"></label><label>Avatar (URL)<input class="input" name="avatarUrl" value="' + esc(a.avatar_url || '') + '" type="url" maxlength="500"></label><label>E-mail<input class="input" value="' + esc(a.email) + '" readonly></label><small>Conta criada em ' + formatDate(a.created_at) + ' · ID ' + esc(a.id) + '</small><p role="status" hidden></p><button class="primary-btn" type="submit">Salvar dados</button></form><hr><h3>Alterar senha</h3><form data-password class="rb-account-form"><label>Senha atual<input class="input" name="currentPassword" type="password" autocomplete="current-password" required></label><label>Nova senha<input class="input" name="newPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><p role="status" hidden></p><button class="secondary-btn" type="submit">Alterar senha</button></form>');
    view.querySelectorAll('form').forEach(function (form) {
      form.onsubmit = async function (event) {
        event.preventDefault();
        var target = form.querySelector('[role="status"]'), button = form.querySelector('button');
        button.disabled = true;
        try {
          var password = form.hasAttribute('data-password');
          await request(password ? '/api/v1/account/password' : '/api/v1/account/profile', Object.fromEntries(new FormData(form)), password ? 'POST' : 'PUT');
          target.textContent = password ? 'Senha atualizada. Outras sessões foram encerradas.' : 'Dados atualizados.';
          target.hidden = false;
          if (password) form.reset();
          await refresh();
          await root.RBCommercial.refresh();
        } catch (error) { formError(target, error); }
        finally { button.disabled = false; }
      };
    });
  }
  var modulePermissions = [
    ['dashboard', 'Painel financeiro'], ['entries', 'Lançamentos'], ['accounts', 'Contas'],
    ['cards', 'Cartões'], ['boletos', 'Boletos'], ['users.administer', 'Administrar usuários']
  ];
  function permissionsForm(value) {
    value = value || {};
    return '<fieldset class="rb-account-permissions"><legend>Permissões por módulo</legend>' + modulePermissions.map(function (item) {
      return '<label><input type="checkbox" name="permission" value="' + item[0] + '"' + (value.all || value[item[0]] ? ' checked' : '') + '> ' + item[1] + '</label>';
    }).join('') + '</fieldset>';
  }
  function selectedPermissions(form) {
    var value = {};
    form.querySelectorAll('input[name="permission"]:checked').forEach(function (input) { value[input.value] = true; });
    return value;
  }
  async function manageUsers() {
    var responses = await Promise.all([request('/api/v1/account/users'), request('/api/v1/account/security')]);
    var users = responses[0].users || [], security = responses[1];
    var list = users.map(function (user) {
      return '<div class="rb-account-device"><div><strong>' + esc(user.name) + '</strong><small>' + esc(user.email) + ' · ' + esc(user.role) + ' · ' + (user.status === 'active' ? 'Ativo' : 'Bloqueado') + '</small></div>' +
        (user.isCurrent ? '<span class="pill green">Você</span>' : '<button type="button" class="secondary-btn" data-edit-user="' + esc(user.id) + '">Editar</button>') + '</div>';
    }).join('') || '<p>Nenhum usuário cadastrado.</p>';
    var html = '<p>Usuários entram somente com o próprio e-mail e senha. Perfis financeiros existentes não são alterados.</p><h3>Usuários da conta</h3><div class="rb-user-list">' + list + '</div>' +
      '<button type="button" class="primary-btn" data-new-user>Novo usuário</button><hr><h3>Segurança da sessão</h3>' +
      '<form data-tenant-security class="rb-account-form"><label>Encerrar sessão após inatividade<select class="input" name="idleTimeoutSeconds">' + [300, 900, 1800, 3600, 7200, 14400, 43200].map(function (seconds) { return '<option value="' + seconds + '"' + (Number(security.idleTimeoutSeconds) === seconds ? ' selected' : '') + '>' + (seconds < 3600 ? (seconds / 60) + ' minutos' : (seconds / 3600) + ' hora' + (seconds === 3600 ? '' : 's')) + '</option>'; }).join('') + '</select></label><p role="status" hidden></p><button class="secondary-btn" type="submit">Salvar prazo</button></form>';
    var view = modal('Gerenciar usuários', html);
    function userEditor(existing) {
      var isNew = !existing;
      var formHtml = '<form data-user-form class="rb-account-form"><label>Nome<input class="input" name="name" required minlength="2" maxlength="120" value="' + esc(existing ? existing.name : '') + '" autocomplete="name"></label>' +
        (isNew ? '<label>E-mail<input class="input" name="email" type="email" required autocomplete="email"></label><label>Senha temporária<input class="input" name="password" type="password" minlength="8" maxlength="128" required autocomplete="new-password"></label>' : '<p><strong>' + esc(existing.email) + '</strong></p>') +
        '<label>Função<select class="input" name="role"><option value="user"' + (!existing || existing.role === 'user' ? ' selected' : '') + '>Usuário</option><option value="admin"' + (existing && existing.role === 'admin' ? ' selected' : '') + '>Administrador da conta</option></select></label>' +
        (isNew ? '' : '<label>Status<select class="input" name="status"><option value="active"' + (existing.status === 'active' ? ' selected' : '') + '>Ativo</option><option value="blocked"' + (existing.status === 'blocked' ? ' selected' : '') + '>Bloqueado</option></select></label>') + permissionsForm(existing && existing.permissions) + '<p role="status" hidden></p><button class="primary-btn" type="submit">' + (isNew ? 'Criar usuário' : 'Salvar usuário') + '</button></form>';
      var edit = modal(isNew ? 'Novo usuário' : 'Editar usuário', formHtml);
      edit.querySelector('form').onsubmit = async function (event) {
        event.preventDefault(); var form = event.target, button = form.querySelector('button'), status = form.querySelector('[role="status"]'); button.disabled = true;
        try { var payload = Object.fromEntries(new FormData(form)); payload.permissions = selectedPermissions(form); await request(isNew ? '/api/v1/account/users' : '/api/v1/account/users/' + encodeURIComponent(existing.id), payload, isNew ? 'POST' : 'PUT'); edit.close(); view.close(); await manageUsers(); }
        catch (error) { formError(status, error); button.disabled = false; }
      };
    }
    view.querySelector('[data-new-user]').onclick = function () { userEditor(null); };
    view.querySelectorAll('[data-edit-user]').forEach(function (button) { button.onclick = function () { userEditor(users.find(function (user) { return user.id === button.dataset.editUser; })); }; });
    view.querySelector('[data-tenant-security]').onsubmit = async function (event) {
      event.preventDefault(); var form = event.target, status = form.querySelector('[role="status"]');
      try { await request('/api/v1/account/security', { idleTimeoutSeconds: Number(new FormData(form).get('idleTimeoutSeconds')) }, 'PUT'); status.textContent = 'Prazo de inatividade atualizado.'; status.hidden = false; }
      catch (error) { formError(status, error); }
    };
  }
  async function plan() {
    var responses = await Promise.all([request('/api/v1/account/subscription'), request('/api/v1/account/plans')]);
    var data = responses[0], catalog = responses[1].plans || [];
    var a = data.subscription || {}, payments = data.payments || [];
    var html = '<div class="commercial-account-summary"><div><small>Plano atual</small><strong>' + esc(a.plan) + '</strong></div><div><small>Situação</small><strong>' + esc(a.status) + '</strong></div><div><small>Vencimento</small><strong>' + (a.plan === 'VIP' ? 'Vitalícia' : formatDate(a.plan_expires_at)) + '</strong></div></div><h3>Pagamentos da assinatura</h3>';
    html += payments.length ? '<div class="rb-payment-history">' + payments.map(function (p) {
      var value = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: p.currency || 'BRL' }).format(p.amount_cents / 100);
      return '<div class="rb-account-device"><div><strong>' + esc(p.plan) + ' · ' + esc(value) + '</strong><small>' + esc(p.status) + ' · ' + formatDate(p.paid_at || p.due_at) + '</small></div></div>';
    }).join('') + '</div>' : '<p>Nenhum pagamento registrado para esta conta.</p>';
    var pendingVip = payments.some(function (p) { return p.plan === 'VIP' && p.status === 'paid_pending_approval'; });
    if (pendingVip) html += '<div class="commercial-form-error" role="status">Pagamento do plano vitalício confirmado. A ativação depende de autorização administrativa e pode levar até 24 horas.</div>';
    html += '<h3>Alterar plano</h3><p>Escolha qualquer plano pago e finalize com Pix ou cartão. Planos vitalícios só ficam ativos após autorização administrativa, em até 24 horas.</p>';
    var choices = catalog.filter(function (p) { return p.code !== a.plan && Number(p.amountCents || 0) > 0; });
    html += choices.length ? '<div class="row wrap">' + choices.map(function (p) { var label = p.perpetual ? 'Solicitar ' + esc(p.name) : 'Escolher ' + esc(p.name); return '<div class="rb-plan-choice"><strong>' + label + '</strong><small>' + new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(p.amountCents || 0) / 100) + (p.perpetual ? ' · vitalício' : ' · ' + (p.durationDays || 30) + ' dias') + '</small><div class="row wrap"><button type="button" class="primary-btn" data-checkout="pix" data-plan="' + esc(p.code) + '">Pix</button><button type="button" class="secondary-btn" data-checkout="card" data-plan="' + esc(p.code) + '">Cartão</button></div></div>'; }).join('') + '</div>' : '<p>Não há outros planos pagos disponíveis no momento.</p>';
    html += '<p class="commercial-form-error" role="alert" hidden></p>';
    var view = modal('Meu plano e pagamentos', html);
    view.querySelectorAll('[data-checkout]').forEach(function (button) { button.onclick = async function () {
      view.querySelectorAll('[data-checkout]').forEach(function (item) { item.disabled = true; });
      try {
        var method = button.getAttribute('data-checkout');
        var selectedPlan = button.getAttribute('data-plan');
        var result = await request('/api/v1/account/checkout', { plan: selectedPlan, paymentMethod: method });
        if (result.checkoutUrl) { root.open(result.checkoutUrl, '_blank', 'noopener,noreferrer'); view.querySelector('.commercial-form-error').textContent = selectedPlan === 'VIP' ? 'Checkout aberto. Após o pagamento, o plano vitalício ficará aguardando autorização administrativa por até 24 horas.' : 'Checkout de cartão aberto em uma nova aba. A licença será renovada após a confirmação.'; view.querySelector('.commercial-form-error').hidden = false; view.querySelectorAll('[data-checkout]').forEach(function (item) { item.disabled = false; }); return; }
        var qr = /^[A-Za-z0-9+/=\s]+$/.test(String(result.qrCodeBase64||'')) ? '<img class="rb-pix-qr" alt="QR Code Pix" src="data:image/png;base64,'+esc(result.qrCodeBase64)+'">' : '';
        var code=esc(result.qrCode||'');
        view.querySelector('.rb-account-dialog-body').innerHTML='<h3>Pix gerado</h3><p>Escaneie o QR Code ou copie o código Pix. '+(selectedPlan === 'VIP' ? 'Após a confirmação, o plano vitalício ficará aguardando autorização administrativa por até 24 horas.' : 'A licença será renovada automaticamente após a confirmação do Mercado Pago.')+'</p>'+qr+(code?'<label>Copia e cola<input class="input" readonly value="'+code+'"></label>':'')+'<p role="status" class="commercial-form-error">Aguardando confirmação do pagamento…</p><button type="button" class="secondary-btn" data-close>Fechar</button>';
        view.querySelector('[data-close]').onclick=function(){view.close();};
      } catch (error) { formError(view.querySelector('[role="alert"]'), error); view.querySelectorAll('[data-checkout]').forEach(function (item) { item.disabled = false; }); }
    }; });
  }
  function importData() {
    var view = modal('Importar dados locais', '<p>Selecione o arquivo JSON exportado pelo RB Gestão para Windows. Os dados serão importados para a conta autenticada.</p><form class="rb-account-form"><label>Arquivo do aplicativo desktop<input class="input" name="file" type="file" accept="application/json,.json" required></label><p class="commercial-form-error" role="status" hidden></p><button class="primary-btn" type="submit">Importar dados locais</button></form>');
    view.querySelector('form').onsubmit = async function (event) {
      event.preventDefault();
      var form = event.target, button = form.querySelector('button'), status = form.querySelector('[role="status"]');
      button.disabled = true;
      try {
        var file = form.elements.file.files[0];
        if (!file || file.size > 900000) throw new Error('Selecione um JSON de até 900 KB.');
        var raw = JSON.parse(await file.text());
        if (!raw.profileStore || !Array.isArray(raw.profileStore.profiles) || !raw.profileStore.sharedData) throw new Error('Selecione um arquivo exportado pelo aplicativo desktop.');
        var me = await request('/api/v1/me');
        var tenant = new URLSearchParams(location.search).get('tenant');
        if (tenant !== me.tenantId) throw new Error('Reabra o portal pela conta autenticada antes de importar.');
        await request('/api/v1/import/desktop', raw);
        var key = 'rb_gestao_financeira_profiles_v1_' + me.tenantId.replace(/[^a-zA-Z0-9_-]/g, '');
        var previous = localStorage.getItem(key);
        if (previous) localStorage.setItem(key + '_pre_import_' + Date.now(), previous);
        localStorage.setItem(key, JSON.stringify(raw.profileStore));
        sessionStorage.setItem('rb_desktop_import_checked_' + me.tenantId, '1');
        root.location.reload();
      } catch (error) { formError(status, error); button.disabled = false; }
    };
  }
  async function call(action, data) {
    data = data || {};
    if (action === 'status') return refresh();
    if (action === 'plans-data') { var catalog = await request('/api/v1/account/plans'); var subscription = await request('/api/v1/account/subscription'); return { plans: catalog.plans || [], payments: subscription.payments || [] }; }
    if (action === 'refresh') { var state = await refresh(); state.message = 'Licença atualizada'; return state; }
    if (action === 'logout') {
      try { await request('/api/v1/auth/logout', {}); }
      finally {
        localStorage.removeItem(tokenKey); current = null;
        root.top.location.href = '/gestao';
      }
      return {};
    }
    if (action === 'devices') return devices();
    if (action === 'profile') return profile();
    if (action === 'users') return manageUsers();
    if (action === 'checkout' || action === 'plans') return plan();
    if (action === 'verify') return request('/api/v1/account/verification', {});
    if (action === 'portal') {
      var links = await request('/api/v1/account/legal');
      var html = ['terms', 'privacy'].filter(function (key) { return links[key]; }).map(function (key) {
        var url = new URL(links[key]);
        return url.protocol === 'https:' ? '<p><a href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer">' + (key === 'terms' ? 'Termos de uso' : 'Política de privacidade') + '</a></p>' : '';
      }).join('');
      modal('Termos e privacidade', html);
      return {};
    }
    if (action === 'import-data') return importData();
    if (action === 'register' || action === 'login' || action === 'free') { root.top.location.href = '/gestao'; return {}; }
    throw new Error('Esta ação não está disponível na conta web.');
  }
  root.RBWebAccount = { call: call, isWeb: true };
  document.addEventListener('DOMContentLoaded', async function () {
    if (!localStorage.getItem(tokenKey)) return;
    try {
      await request('/api/v1/account/device', { installationId: installationId, appVersion: '2.4.36' });
      await refresh();
      await root.RBCommercial.refresh();
    } catch (error) {
      var target = document.querySelector('#rb-commercial-message');
      if (target) target.textContent = error.message;
    }
  });
  // Uma sessão só é renovada quando há uso real da tela. O login salvo no
  // navegador nunca envia o formulário por conta própria.
  var activityTimer = null;
  function reportActivity() {
    if (!localStorage.getItem(tokenKey) || document.hidden) return;
    request('/api/v1/auth/activity', {}, 'POST').catch(function () {});
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (eventName) {
    document.addEventListener(eventName, function () {
      if (activityTimer) return;
      activityTimer = setTimeout(function () { activityTimer = null; reportActivity(); }, 1500);
    }, { passive: true });
  });
  setInterval(reportActivity, 5 * 60 * 1000);
})(window);
