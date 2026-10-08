/* Adapter for the already released native APK: HTTP cookie, financial store and native cache. */
(function (root) {
  'use strict';
  var state = JSON.parse(document.getElementById('rb-mobile-state').textContent);
  root.RBTenantStorage = true;
  history.replaceState(null, '', '/mobile?tenant=' + encodeURIComponent(state.tenantId));
  var key = 'rb_gestao_financeira_profiles_v1_' + state.tenantId.replace(/[^a-zA-Z0-9_-]/g, '');
  var memory = state.profileStore;
  // The native APK persists financial data in its encrypted cache/SQLite, not WebView storage.
  var get = Storage.prototype.getItem, set = Storage.prototype.setItem;
  Storage.prototype.getItem = function (name) { if (this === localStorage && name === key) return memory ? JSON.stringify(memory) : null; return get.call(this, name); };
  Storage.prototype.setItem = function (name, value) { if (this === localStorage && name === key) { memory = JSON.parse(value); return; } if(this===localStorage && name.indexOf(key+'_pre_migration_')===0)return; return set.call(this, name, value); };
  function send(type, store) {
    // A legacy APK has one native queue. Bind new drafts to this account and link
    // so an old desktop/account queue cannot be replayed after pairing elsewhere.
    var scoped = Object.assign({}, store, { cloudTenantId: state.tenantId, cloudDeviceId: state.deviceId });
    root.ReactNativeWebView?.postMessage(JSON.stringify({ type: type, payload: { format: 'rb-gestao-profiles-v1', profileStore: scoped, version: state.version } }));
  }
  var save = root.RBStorageService.prototype.save;
  root.RBStorageService.prototype.save = function (value) { var result = save.call(this, value); send('profile-store-changed', value); return result; };
  root.addEventListener('message', function (event) {
    if (event.source && event.source !== root) return;
    try { var value = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (value?.type === 'apply-profile-store' && value.profileStore) { memory = value.profileStore; root.dispatchEvent(new CustomEvent('rb-profile-store-updated', { detail: memory })); }
    } catch { /* Ignore messages outside the native bridge protocol. */ }
  });
  root.rbConfirmCacheMigration = function () {};
  // The existing APK's snapshot callback assigns version 1. Later versions must
  // come only from v2 sync, which persists their actual server version in SQLite.
  document.addEventListener('DOMContentLoaded', function () { if (state.profileStore && (root.rbMobileCacheProtocol===2 || state.version === 1)) send('profile-store-snapshot', state.profileStore); });
  root.RBCommercial = { can: function () { return true; }, check: function () { return true; }, status: function () { return { onboarded: true }; }, render: function () { return '<section class="card"><h2>Celular autorizado</h2><p>Este aparelho está vinculado à sua base no site. Para gerenciar a conta, a licença e os aparelhos, acesse o site RB Gestão.</p><button class="secondary-btn" type="button" id="rb-mobile-configure">Configurar conexão</button></section>'; } };
  document.addEventListener('click', function (event) { if (event.target.closest('#rb-mobile-configure')) root.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'configure-connection' })); });
})(window);
