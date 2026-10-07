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
  }
  new MutationObserver(hideDesktopOnlyControls).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', markWebMode);
  setTimeout(markWebMode, 250);
})();
