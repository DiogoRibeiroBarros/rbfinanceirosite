(function (root) {
  'use strict';
  var card = null, state = null, inflight = false, timer = null, stopped = false;
  var tenant = new URLSearchParams(location.search).get('tenant') || '';
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function requestSignal(timeout) {
    if (window.AbortSignal && typeof window.AbortSignal.timeout === 'function') return window.AbortSignal.timeout(timeout);
    if (!window.AbortController) return undefined;
    var controller = new window.AbortController(); window.setTimeout(function () { controller.abort(); }, timeout); return controller.signal;
  }
  async function request(path, data) {
    var response = await fetch('/api/v1/mobile-access' + (path || '') + '?tenantId=' + encodeURIComponent(tenant), { method: data === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (localStorage.getItem('rb_gestao_auth_token') || '') }, body: data === undefined ? undefined : JSON.stringify(data), signal: requestSignal(12000) });
    var result = await response.json(); if (!response.ok) throw new Error(result.message || result.error || 'Não foi possível concluir.'); return result;
  }
  function message(text) { if (card?.isConnected) card.querySelector('[role="status"]').textContent = text; }
  function render() {
    if (!card?.isConnected || !state) return;
    var signature = JSON.stringify(state); if (card.dataset.signature === signature) return; card.dataset.signature = signature;
    var code = state.pairingCode || '', pending = state.pendingRequests || [], devices = state.devices || [];
    card.querySelector('[data-fields]').innerHTML = '<div class="remote-access-grid"><div class="remote-access-block"><h3>Código de acesso</h3><output class="pairing-code">' + esc(code || '— — — — — —') + '</output><div class="row wrap"><button class="lime-btn" type="button" data-mobile-action="copy-code" ' + (!code ? 'disabled' : '') + '>Copiar código</button><button class="secondary-btn" type="button" data-mobile-action="code">' + (code ? 'Gerar novo código' : 'Gerar código') + '</button></div><p class="remote-service-note">' + (code ? 'Válido até ' + esc(new Date(state.codeExpiresAt).toLocaleTimeString('pt-BR')) + '. ' : '') + 'O código envia um pedido; não libera acesso sem sua aprovação.</p></div><div class="remote-access-block"><h3>Link para o aplicativo do celular</h3><input class="input" readonly aria-label="Link de acesso do celular" value="' + esc(state.publicUrl) + '"><button class="secondary-btn" type="button" data-mobile-action="copy-link">Copiar link</button><p class="remote-service-note">No APK, escolha Conectar ao desktop, informe este link, o código e o nome do celular. Depois aprove abaixo.</p></div></div>';
    card.querySelector('[data-requests]').innerHTML = '<h3>Dispositivos aguardando aprovação</h3>' + (pending.length ? pending.map(function (p) { return '<div class="remote-device-row"><div><strong>' + esc(p.name) + '</strong><small>Pedido válido até ' + esc(new Date(p.expires_at).toLocaleTimeString('pt-BR')) + '</small></div><div class="row wrap"><button class="lime-btn compact-btn" type="button" data-mobile-action="approve" data-id="' + esc(p.id) + '">Aprovar</button><button class="danger-btn compact-btn" type="button" data-mobile-action="deny" data-id="' + esc(p.id) + '">Negar</button></div></div>'; }).join('') : '<p class="remote-service-note">Nenhuma solicitação pendente.</p>');
    card.querySelector('[data-devices]').innerHTML = '<h3>Celulares vinculados</h3>' + (devices.length ? devices.map(function (d) { var active = d.status === 'active'; return '<div class="remote-device-row"><div><strong>' + esc(d.name) + '</strong><small>' + (active ? 'Autorizado' : d.status === 'blocked' ? 'Bloqueado' : 'Inativo') + ' · último contato ' + esc(new Date(d.last_seen_at).toLocaleString('pt-BR')) + '</small></div><div class="row wrap">' + (active ? '<button class="secondary-btn compact-btn" type="button" data-mobile-action="inactive" data-id="' + esc(d.id) + '">Inativar</button><button class="danger-btn compact-btn" type="button" data-mobile-action="blocked" data-id="' + esc(d.id) + '">Bloquear</button>' : '<button class="lime-btn compact-btn" type="button" data-mobile-action="active" data-id="' + esc(d.id) + '">Reativar</button>') + '</div></div>'; }).join('') : '<p class="remote-service-note">Nenhum celular vinculado a esta conta.</p>');
  }
  async function refresh() {
    if (inflight || stopped || document.hidden || !card?.isConnected) return;
    inflight = true;
    try { state = await request(); render(); } catch (error) { message(error.message); }
    finally { inflight = false; }
  }
  function mount() {
    var container = document.querySelector('#settings-panel[aria-labelledby="settings-tab-system"]');
    if (!container || document.getElementById('rb-web-mobile-card')) return;
    card = document.createElement('section'); card.id = 'rb-web-mobile-card'; card.className = 'card settings-section rb-web-mobile-card';
    card.innerHTML = '<div class="settings-heading"><div><span class="settings-kicker">APLICATIVO DO CELULAR</span><h2 class="card-title">Conecte seus dispositivos ao site</h2><p class="card-subtitle">Sincronize a base desta conta pela Cloudflare, sem manter o computador ligado.</p></div><button type="button" class="secondary-btn" data-mobile-action="refresh">Atualizar lista</button></div><div data-fields></div><div class="remote-devices-manager"><div class="remote-devices-section" data-requests></div><div class="remote-devices-section" data-devices></div></div><p class="form-note" role="status" aria-live="polite"></p>';
    container.appendChild(card); render(); void refresh();
    card.onclick = async function (event) {
      var button = event.target.closest('[data-mobile-action]'); if (!button || button.disabled) return;
      var action = button.dataset.mobileAction;
      button.disabled = true;
      try {
        if (action === 'copy-code' || action === 'copy-link') { await navigator.clipboard.writeText(action === 'copy-code' ? state.pairingCode : state.publicUrl); message('Copiado.'); return; }
        if (action === 'refresh') { await refresh(); message('Lista atualizada.'); return; }
        if (action === 'code') { if(!root.RBCloudSync)throw new Error('Aguarde o carregamento da base.');await root.RBCloudSync.preparePairing();state = await request('/code', {}); }
        else if (action === 'approve' || action === 'deny') state = await request('/requests/' + encodeURIComponent(button.dataset.id), { approved: action === 'approve' });
        else { if (!confirm('Deseja ' + (action === 'active' ? 'reativar' : action === 'blocked' ? 'bloquear' : 'inativar') + ' o acesso deste aparelho?')) return; state = await request('/devices/' + encodeURIComponent(button.dataset.id), { status: action }); }
        render(); message(action === 'approve' ? 'Aprovado. O APK concluirá a conexão automaticamente.' : 'Operação concluída.');
      } catch (error) { message(error.message); }
      finally { if (button.isConnected) button.disabled = false; }
    };
  }
  root.RBWebPairing = { mount: mount };
  document.addEventListener('DOMContentLoaded', function () { mount(); timer = setInterval(refresh, 4000); });
  root.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) void refresh(); });
  root.addEventListener('beforeunload', function () { stopped = true; clearInterval(timer); });
})(window);
