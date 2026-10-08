/* Browser adaptations for desktop-only controls and tenant storage. */
(function () {
  'use strict';
  var tenant = new URLSearchParams(window.location.search).get('tenant') || 'local';
  var checkKey = 'rb_desktop_import_checked_' + tenant;
  var profileKey = 'rb_gestao_financeira_profiles_v1_' + tenant.replace(/[^a-zA-Z0-9_-]/g, '');
  var hiddenLabels = ['backup', 'atualização', 'atualizacao', 'conexão', 'conexao', 'conectar ao desktop', 'pareamento'];
  function hideDesktopOnlyControls() {
    document.querySelectorAll('button, a, .settings-tab, .settings-card, .setting-row, section, article').forEach(function (node) {
      if (node.closest('.rb-commercial-card, .rb-account-dialog')) return;
      var text = String(node.textContent || '').trim().toLowerCase();
      if (!text || text.length > 180) return;
      if (hiddenLabels.some(function (label) { return text === label || text.indexOf(label) === 0 || text.indexOf(' ' + label) >= 0; })) node.hidden = true;
    });
  }
  function markWebMode() {
    document.documentElement.dataset.platform = 'web';
    hideDesktopOnlyControls();
    var settingsPage = document.querySelector('#settings-page .settings-container');
    if (settingsPage && !document.querySelector('#rb-web-import-card')) {
      var card = document.createElement('section');
      card.id = 'rb-web-import-card'; card.className = 'card settings-section';
      card.innerHTML = '<div class="settings-heading"><div><span class="settings-kicker">DADOS</span><div class="card-title">Importar base do aplicativo Windows</div><p class="card-subtitle">Carregue o JSON exportado no desktop para esta conta.</p></div></div><button type="button" class="lime-btn" id="rb-web-import-button">Importar dados locais</button><span class="form-note" role="status"></span>';
      settingsPage.appendChild(card);
      card.querySelector('button').onclick = function () {
        window.RBWebAccount.call('import-data').catch(function (error) { card.querySelector('[role="status"]').textContent = error.message; });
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
    if (token && !window.sessionStorage.getItem(checkKey)) {
      window.sessionStorage.setItem(checkKey, '1');
      fetch('/api/v1/records?kind=desktop_backup', { headers: { authorization: 'Bearer ' + token } }).then(function (response) {
        if (!response.ok) throw new Error('Não foi possível consultar os dados importados.');
        return response.json();
      }).then(function (data) {
        var row = data.records && data.records[0];
        if (!row || !row.payload_json) return;
        var imported = JSON.parse(row.payload_json);
        if (imported && Array.isArray(imported.profiles) && imported.sharedData) {
          window.localStorage.setItem(profileKey, JSON.stringify(imported));
          window.location.reload();
        }
      }).catch(function () { window.sessionStorage.removeItem(checkKey); });
    }
  }
  var scheduled = false;
  new MutationObserver(function () {
    hideDesktopOnlyControls();
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(function () { scheduled = false; markWebMode(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', markWebMode);
})();
