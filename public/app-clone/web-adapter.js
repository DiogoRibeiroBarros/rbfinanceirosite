/* Browser adaptations for desktop-only controls and tenant storage. */
(function () {
  'use strict';
  var hiddenLabels = ['backup', 'atualização', 'atualizacao', 'conexão', 'conexao', 'conectar ao desktop', 'pareamento'];
  function hideDesktopOnlyControls() {
    document.querySelectorAll('button, a, .settings-tab, .settings-card, .setting-row, section, article').forEach(function (node) {
      if (node.closest('.rb-commercial-card, .rb-account-dialog, #rb-web-mobile-card')) return;
      var text = String(node.textContent || '').trim().toLowerCase();
      if (!text || text.length > 180) return;
      if (hiddenLabels.some(function (label) { return text === label || text.indexOf(label) === 0 || text.indexOf(' ' + label) >= 0; })) node.hidden = true;
    });
  }
  function markWebMode() {
    document.documentElement.dataset.platform = 'web';
    hideDesktopOnlyControls();
    document.querySelectorAll('.remote-access-card').forEach(function (node) { node.hidden = true; });
    if (window.RBWebPairing) window.RBWebPairing.mount();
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
