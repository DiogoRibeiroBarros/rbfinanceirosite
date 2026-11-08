import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../public/admin-app.js', import.meta.url), 'utf8');
const gestao = readFileSync(new URL('../public/gestao.html', import.meta.url), 'utf8');

test('painel carrega o controlador persistente e mantém o legado inativo', () => {
  assert.match(html, /type="application\/json" id="legacy-admin-script"/);
  assert.match(html, /<script src="\/admin-app\.js" defer><\/script>/);
  assert.match(script, /api\/v1\/admin\/clients/);
  assert.match(script, /data-action="delete-client"/);
  assert.match(script, /method: 'DELETE'/);
  assert.match(script, /Cliente cadastrado e pronto para login/);
  assert.doesNotMatch(script, /state\.clients\.push/);
});

test('site financeiro mantém a área de backup visível', () => {
  const adapter = readFileSync(new URL('../public/app-clone/web-adapter.js', import.meta.url), 'utf8');
  assert.doesNotMatch(adapter, /hiddenLabels = \['backup'/);
  assert.match(readFileSync(new URL('../public/app-clone/app.js', import.meta.url), 'utf8'), /data-action="save-local-backup"/);
});

test('boletos geram código escaneável e permitem copiar a linha digitável', () => {
  const app = readFileSync(new URL('../public/app-clone/app.js', import.meta.url), 'utf8');
  assert.match(app, /ITF_PATTERNS/);
  assert.match(app, /shape-rendering="crispEdges"/);
  assert.match(app, /boletoLineFromBarcode/);
  assert.match(app, /data-action="copy-bill-line"/);
  assert.match(app, /show-bill-barcode/);
  assert.match(app, /Código para leitura no celular/);
});

test('integrações bancárias e DDA não aparecem mais na interface', () => {
  const app = readFileSync(new URL('../public/app-clone/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /\{ id: 'dda', title: 'DDA — Boletos Bancários'/);
  assert.doesNotMatch(app, /dda:'DDA — Boletos'/);
  assert.doesNotMatch(app, /Open Finance|RBBanking|rb-banking-render/);
  assert.match(app, /Cadastre um boleto para acompanhar vencimentos/);
});

test('novo boleto é inserido na lista antes da persistência', () => {
  const app = readFileSync(new URL('../public/app-clone/app.js', import.meta.url), 'utf8');
  assert.match(app, /if\(!existing\.id\)state\.bills\.push\(item\);saveState\(\)/);
  assert.doesNotMatch(app, /ddaStatus:String|ddaStatus:'manual'/);
});

test('erros de cadastro são exibidos dentro do modal', () => {
  assert.match(script, /data-modal-error/);
  assert.match(script, /error\.textContent = failure\.message/);
  assert.match(script, /error\.style\.display = 'block'/);
});

test('login financeiro exibe o novo slogan', () => {
  assert.match(gestao, /Crie seu espaço financeiro\.<br><span>Organize\. Alcance\. Conquiste\.<\/span>/);
  assert.match(gestao, /Cadastre-se gratuitamente, tenha seus dados protegidos/);
});

test('login começa sem credenciais próprias e permite o preenchimento pelo navegador', () => {
  assert.match(gestao, /name="email"[^>]*autocomplete="username"[^>]*value=""/);
  assert.match(gestao, /name="password"[^>]*autocomplete="current-password"[^>]*value=""/);
  assert.match(gestao, /form\.onsubmit=async/);
  assert.match(gestao, /function resetLoginFields\(\)\{form\.reset\(\);message\(''\)/);
  assert.match(gestao, /if\(!\$\('#email'\)\.value\)\$\('#password'\)\.value=''/);
  assert.doesNotMatch(gestao, /localStorage\.setItem\([^)]*(?:email|password)/i);
});
