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
  assert.match(script, /Cliente cadastrado e pronto para login/);
  assert.doesNotMatch(script, /state\.clients\.push/);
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
