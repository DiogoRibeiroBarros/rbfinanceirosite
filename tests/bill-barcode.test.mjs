import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const module = { exports: {} };
const source = readFileSync(new URL('../public/app-clone/app.js', import.meta.url), 'utf8');
new Script(source, { filename: 'app.js' }).runInNewContext({ module, console });
const core = module.exports;

const line = '00190500954014481606906809350314337370000000100';
const barcode = '00193373700000001000500940144816060680935031';

test('converte linha digitável bancária no código de barras de 44 dígitos', () => {
  assert.equal(core.boletoBarcodeFromLine(line), barcode);
  assert.equal(core.boletoLineFromBarcode(barcode), line);
  assert.equal(core.boletoBarcodeFromLine('123'), '');
});

test('gera Interleaved 2 de 5 com módulos inteiros e área silenciosa', () => {
  const svg = core.barcodeSvg(line, false);
  assert.match(svg, /width="858"/);
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.match(svg, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(svg, new RegExp(barcode));
  assert.doesNotMatch(svg, /preserveAspectRatio="none"/);
  assert.equal((svg.match(/<rect /g) || []).length, 115);
});

test('interface mostra o código completo sem rolagem horizontal', () => {
  const css = readFileSync(new URL('../public/app-clone/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.modal\.bill-barcode-modal \{ width:min\(1050px,100%\); \}/);
  assert.match(css, /\.bill-barcode-svg \{[^}]*width:100%;[^}]*max-width:858px;/);
  assert.match(css, /\.bill-barcode-preview \{[^}]*overflow:hidden;/);
  assert.doesNotMatch(css, /bill-barcode-svg \{ width:100%; min-width:/);
});
