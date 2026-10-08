import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('health e API não devem retornar o HTML de fallback da SPA', () => {
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const routes = JSON.parse(config.match(/"run_worker_first"\s*:\s*(\[[^\]]*\])/)[1]);
  assert.ok(routes.includes('/health'), 'A rota de status precisa executar o Worker antes dos assets.');
  assert.ok(routes.includes('/api/*'), 'A autenticação e a API precisam executar o Worker.');
  assert.ok(routes.includes('/v2/*'), 'O APK exige JSON real no protocolo v2.');
  assert.ok(routes.includes('/mobile'), 'A interface do APK deve verificar o cookie no Worker.');
});
