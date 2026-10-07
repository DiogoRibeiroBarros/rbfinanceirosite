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
  }
  new MutationObserver(hideDesktopOnlyControls).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', markWebMode);
  setTimeout(markWebMode, 250);
})();
