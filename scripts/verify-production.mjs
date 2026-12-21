// Read-only deployment smoke checks. Never runs the synthetic-account integration suite.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const origin = process.env.RB_VERIFY_ORIGIN || 'https://rbfinanceirosite-api.rbgestao.workers.dev';
const expectedEnvironment = process.env.RB_VERIFY_ENVIRONMENT || 'production';
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const releaseToken = `${version}-${Date.now()}`;
const results = [];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function get(path) {
  const response = await fetch(origin + path, { method: 'GET', headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(15000) });
  assert.equal(new URL(response.url).origin, origin, 'Unexpected redirect outside the production Worker.');
  return response;
}
async function asset(path, file) {
  const response = await get(path + '?rb_release=' + encodeURIComponent(releaseToken));
  assert.equal(response.status, 200, path);
  const expected = readFileSync(new URL('../public/' + file, import.meta.url));
  assert.equal(hash(Buffer.from(await response.arrayBuffer())), hash(expected), 'Published bytes differ: ' + path);
  results.push({ path, status: 200, bytesMatch: true });
}
async function json(path, status, inspect = () => {}) {
  const response = await get(path);
  assert.equal(response.status, status, path);
  assert.match(response.headers.get('content-type') || '', /application\/json/, path);
  inspect(await response.json()); results.push({ path, status });
}
async function dynamic(path, expected, contentType) {
  const response = await get(path);
  assert.equal(response.status, 200, path);
  assert.match(response.headers.get('content-type') || '', contentType, path);
  assert.match(await response.text(), expected, path);
  results.push({ path, status: 200 });
}

const files = [
  ['/gestao', 'gestao.html'], ['/admin', 'index.html'], ['/app-clone/index.html', 'app-clone/index.html'],
  ...['app.js', 'brand-theme.css', 'workspace.css', 'insights.css', 'insights.js', 'web-sync.js', 'web-pairing.js', 'mobile-client.js', 'web-adapter.js', 'services/storage-service.js'].map(name => ['/app-clone/' + name, 'app-clone/' + name]),
  ...['rb-licensing-logo.png', 'rb-symbol.png', 'rb-finance.ico', 'rb-brand.css', 'access.css', 'interface.svg', 'fonts/dm-sans.woff2', 'site.webmanifest'].map(name => ['/brand/' + name, 'brand/' + name])
];
await Promise.all(files.map(([path, file]) => asset(path, file)));
await Promise.all([
  json('/health', 200, data => { assert.equal(data.status, 'online'); assert.equal(data.environment, expectedEnvironment); }),
  json('/v2/mobile/identity', 200, data => { assert.equal(data.protocol, 2); assert.equal(data.installationId, 'rbfinanceirosite-cloud-v2'); }),
  ...['/api/v1/me', '/api/v1/account', '/api/v1/mobile-access', '/api/v1/mobile-access/store', '/v2/mobile/heartbeat', '/v2/sync/pull', '/mobile'].map(path => json(path, 401)),
  json('/v2/not-found', 404),
  dynamic('/v2/mobile/bootstrap', /bootstrap\.js/, /text\/html/),
  dynamic('/v2/mobile/bootstrap.js', /rbStartMobileSession/, /javascript/)
]);
console.log(JSON.stringify({ origin, version, readOnly: true, passed: results.length, checks: results.sort((a, b) => a.path.localeCompare(b.path)) }, null, 2));
