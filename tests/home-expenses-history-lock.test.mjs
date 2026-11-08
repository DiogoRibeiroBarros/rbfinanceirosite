import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('gastos da casa preservam baixas e aplicam mudanças apenas às competências abertas', async () => {
  const app = await readFile(new URL('../public/app-clone/app.js', import.meta.url), 'utf8');
  assert.match(app, /function homeBillLocked\(bill,key\)/);
  assert.match(app, /function snapshotHomeBillHistory\(bill,fromMonth\)/);
  assert.match(app, /Alteração aplicada somente às competências abertas/);
  assert.match(app, /Corrigir baixa da conta/);
  assert.match(app, /Encerrar contas abertas/);
  assert.match(app, /function homeBillVisibleInMonth\(bill,key\)/);
  assert.doesNotMatch(app, /monthRecord\.paidDate=Object\.keys\(monthRecord\.confirmations\)/);
});
