import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('gastos da casa bloqueiam competências pagas ou encerradas sem remover o histórico', async () => {
  const app = await readFile(new URL('../public/app-clone/app.js', import.meta.url), 'utf8');
  assert.match(app, /function homeBillLocked\(bill,key\)/);
  assert.match(app, /homeBillHasLockedHistory/);
  assert.match(app, /Histórico bloqueado/);
  assert.match(app, /Esta conta possui histórico encerrado e não pode ser excluída/);
  assert.doesNotMatch(app, /monthRecord\.paidDate=Object\.keys\(monthRecord\.confirmations\)/);
});
