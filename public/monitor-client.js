(() => {
  'use strict';
  let sent = 0;
  function report(code, error) {
    // Fixed event catalog only. No messages, state, URLs, user or financial data.
    if (sent >= 5) return;
    const admin = document.body.classList.contains('rb-admin');
    const token = localStorage.getItem(admin ? 'rb_admin_token' : 'rb_gestao_auth_token');
    if (!token) return;
    sent++;
    const frames = String(error?.stack || '').slice(0, 8000).match(/(?:app|admin-app|ai-monitor|web-sync|web-adapter|web-account-service|commercial-ui|storage-service)\.js:\d{1,7}:\d{1,7}(?=[)\s]|$)/g) || [];
    fetch('/api/v1/monitor/events', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ code, module: admin ? 'admin' : 'app', stack: frames.slice(0,8).join('\n') }), signal: AbortSignal.timeout(5000) }).catch(() => {});
  }
  window.addEventListener('error', event => report('CLIENT_EXCEPTION', event.error));
  window.addEventListener('unhandledrejection', event => report('CLIENT_REJECTION', event.reason));
})();
