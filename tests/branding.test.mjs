import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const assets = {
  'rb-licensing-logo.png': '64e9a8e5bf80b8b4912a7d60ac5f069cf7d13aacd42094fd555a3fb3f96aa3dc',
  'rb-symbol.png': 'e8edda5af481ea13100898b4cc33d2999054d30e3b9fadc88dd151d164caa082',
  'rb-finance.ico': 'fbea8051e6fe22458f90873a47362ed1068159902050d52e645e11c349ff9232'
};
const pages = ['public/index.html', 'public/gestao.html', 'public/financeiro.html', 'public/app-clone/index.html'];

test('os arquivos oficiais mantêm os bytes das imagens e do ícone enviados', () => {
  for (const [name, expected] of Object.entries(assets)) {
    const bytes = readFileSync(new URL('../public/brand/' + name, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected);
  }
});

test('o ícone ICO fica apenas no Gestão e o painel administrativo mantém seu símbolo', () => {
  for (const path of pages) {
    const html = read(path);
    if (path === 'public/index.html') {
      assert.match(html, /rel="icon"[^>]*href="\/brand\/rb-symbol\.png"/);
      assert.doesNotMatch(html, /rb-finance\.ico/);
    } else {
      assert.match(html, /rel="icon"[^>]*type="image\/x-icon"[^>]*href="\/brand\/rb-finance\.ico\?v=0\.1\.3"/);
    }
    assert.match(html, /rel="apple-touch-icon"[^>]*href="\/brand\/rb-symbol\.png"/);
    assert.match(html, /href="\/brand\/rb-brand\.css"/);
    assert.doesNotMatch(html, /(?:src|href)="[^"]*(?:rb-logo-horizontal|rb-app-icon|rb-logo-full|favicon\.ico)/);
  }
  assert.match(read('public/index.html'), /src="\/brand\/rb-licensing-logo\.png"/);
  assert.match(read('public/gestao.html'), /src="\/brand\/rb-symbol\.png"/);
});

test('o manifesto aponta para o arquivo real e declara suas dimensões sem distorção', () => {
  const manifest = JSON.parse(read('public/brand/site.webmanifest'));
  const png = readFileSync(new URL('../public/brand/rb-symbol.png', import.meta.url));
  assert.equal(manifest.icons[0].sizes, `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
  assert.equal(manifest.icons[0].src, '/brand/rb-symbol.png');
  assert.equal(manifest.start_url, '/gestao');
  assert.equal(manifest.theme_color, '#060d18');
});

test('a camada visual tem os dois temas e preserva ações da conta', () => {
  const css = read('public/app-clone/brand-theme.css');
  assert.match(css, /body\.rb-finance\[data-theme="light"\]/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /\.settings-page\s*\{\s*left:0!important/);
  assert.match(css, /\.rb-finance \.sidebar-collapsed \.sidebar-toggle \{ top:52px; right:12px; \}/);
  const ui = read('public/app-clone/commercial-ui.js');
  for (const action of ['profile', 'refresh', 'devices', 'verify', 'logout', 'checkout', 'portal', 'import-data']) {
    assert.ok(ui.includes(`data-commercial="${action}"`), action);
  }
});

test('backup manual oferece download local sem depender do Windows', () => {
  const app = read('public/app-clone/app.js');
  assert.match(app, /data-action="save-local-backup"/);
  assert.match(app, /action === 'export-backup' \|\| action === 'save-local-backup'/);
  assert.match(app, /a\.download = 'rb-gestao-financeira-perfis-backup-/);
});

test('os scripts das páginas continuam sintaticamente válidos', () => {
  for (const path of pages) {
    for (const [, attrs, code] of read(path).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (!/\bsrc=/.test(attrs) && code.trim()) new Script(code, { filename: path });
    }
  }
  for (const path of ['public/app-clone/app.js', 'public/app-clone/commercial-ui.js']) new Script(read(path), { filename: path });
});

test('a paleta oferece contraste legível para textos e botões principais', () => {
  const luminance = (hex) => {
    const linear = hex.match(/[a-f0-9]{2}/gi).map((part) => parseInt(part, 16) / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
  };
  const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + .05) / (Math.min(luminance(a), luminance(b)) + .05);
  for (const [text, background] of [['a3b1c6', '14253b'], ['151307', 'f4c651'], ['51647d', 'f5f7fb'], ['946812', 'ffffff']]) {
    assert.ok(contrast(text, background) >= 4.5, `${text}/${background}`);
  }
});

const base = process.env.RB_ACCOUNT_TEST_URL;
if (base && !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Validação da prévia permitida apenas no Worker local.');
test('o Worker local entrega a identidade oficial nos dois portais', { skip: !base }, async () => {
  for (const [file, expected] of Object.entries(assets)) {
    const response = await fetch(base + '/brand/' + file);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), file.endsWith('.ico') ? /image\/(?:x-icon|vnd\.microsoft\.icon)/ : /image\/png/);
    assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'), expected);
  }
  for (const path of ['/admin', '/gestao', '/app-clone/']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /\/brand\/rb-symbol\.png/);
  }
});
