import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const source = readFileSync(new URL('../public/app-clone/app.js', import.meta.url), 'utf8');
const module = { exports: {} };
new Script(source, { filename: 'app.js' }).runInNewContext({ module, console });
const core = module.exports;
const summary = (state, month = '2026-02') => core.cardSummary(state, month);
const balance = state => core.accountFinancials(state, 'bank').balance;
function fixture({ amount = 1000, installments = 1, offset = 0, recurrence = 0 } = {}) {
  const state = core.defaultState();
  state.cards = [{ id: 'card', name: 'Cartão de teste', limit: 5000, active: true }];
  state.bankAccounts = [{ id: 'bank', name: 'Principal', initialBalanceCents: 200000, active: true }];
  state.cardTransactions = [{ id: 'purchase', cardId: 'card', title: 'Compra', amount, date: '10/02/2026', installments, billingMonthOffset: offset, recurrenceMonths: recurrence, consumeTotalLimit: false }];
  return state;
}
const finance = (state, input = {}, month = '2026-02') => core.applyInvoiceOperation(state, 'card', month, { mode: 'Parcelamento', amount: 1000, installments: 3, interestPercent: 10, date: '20/02/2026', ...input });
const pay = (state, amount, month = '2026-02') => core.applyInvoiceOperation(state, 'card', month, { mode: 'Integral', amount, bankAccountId: 'bank', date: '20/' + month.slice(5) + '/' + month.slice(0, 4) });

test('compra parcelada compromete o total desde a compra e não debita a conta', () => {
  const state = fixture({ installments: 10, offset: 1 });
  assert.equal(summary(state).committedLimit, 1000);
  assert.equal(summary(state).invoiceTotal, 0);
  assert.equal(summary(state, '2026-03').invoiceTotal, 100);
  assert.equal(summary(state, '2027-03').committedLimit, 1000, 'Mês novo não significa pagamento.');
  assert.equal(balance(state), 200000);
  assert.equal(state.bankTransactions.length, 0);
  const paid = pay(state, 100, '2026-03');
  assert.equal(balance(paid), 190000);
  assert.equal(summary(paid, '2026-03').committedLimit, 900);
  assert.equal(summary(paid, '2026-04').openTotal, 100);
});

test('arredondamento das parcelas conserva cada centavo da compra', () => {
  const state = fixture({ amount: 100.01, installments: 3 });
  assert.equal(summary(state).invoiceTotal, 33.33);
  assert.equal(summary(state, '2026-03').invoiceTotal, 33.33);
  assert.equal(summary(state, '2026-04').invoiceTotal, 33.35);
  assert.equal([summary(state), summary(state, '2026-03'), summary(state, '2026-04')].reduce((total, item) => total + Math.round(item.invoiceTotal * 100), 0), 10001);
});

test('parcelamento da fatura cria próximas faturas com juros, sem pagamento ou débito', () => {
  const original = fixture(), before = JSON.stringify(original);
  const state = finance(original);
  assert.equal(JSON.stringify(original), before, 'Operação não altera o estado fornecido.');
  assert.equal(state.cardTransactions.length, 2);
  assert.equal(state.invoicePayments[0].paidAmount, 0);
  assert.equal(state.invoicePayments[0].financedAmount, 1000);
  assert.equal(state.invoicePayments[0].financedTotal, 1100);
  assert.equal(balance(state), 200000);
  assert.equal(state.bankTransactions.length, 0);
  assert.equal(state.entries.length, 0);
  assert.equal(summary(state).invoiceTotal, 0);
  assert.equal(summary(state).paidTotal, 0);
  assert.equal(summary(state).committedLimit, 1100, 'Principal não pode ser contado duas vezes.');
  assert.equal(summary(state, '2026-03').openTotal, 366.66);
  assert.equal(summary(state, '2026-04').openTotal, 366.66);
  assert.equal(summary(state, '2026-05').openTotal, 366.68);
  const paid = pay(state, 366.66, '2026-03');
  assert.equal(balance(paid), 163334);
  assert.equal(paid.bankTransactions.length, 1);
  assert.equal(summary(paid, '2026-03').committedLimit, 733.34);
  assert.equal(summary(paid, '2026-03').openTotal, 0);
  assert.equal(summary(paid, '2026-04').openTotal, 366.66);
});

test('financiamento em uma parcela reserva o limite no mês de origem mesmo com data atual', () => {
  const state = finance(fixture(), { installments: 1, date: '08/10/2026' });
  assert.equal(summary(state).committedLimit, 1100);
  assert.equal(summary(state, '2026-03').openTotal, 1100);
  assert.equal(balance(state), 200000);
});

test('parcelar não exige conta bancária; pagar exige uma conta ativa', () => {
  const state = fixture(); state.bankAccounts = [];
  assert.equal(finance(state).bankTransactions.length, 0);
  assert.throws(() => pay(finance(state), 366.66, '2026-03'), /conta ativa/);
  const inactive = fixture(); inactive.bankAccounts[0].active = false;
  assert.throws(() => pay(inactive, 1000), /conta ativa/);
});

test('parcelar após pagamento parcial mantém somente o débito já efetuado', () => {
  const original = pay(fixture(), 200), state = finance(original, { amount: 800 });
  assert.equal(balance(state), 180000);
  assert.equal(state.bankTransactions.length, 1);
  assert.equal(state.bankTransactions[0].amountCents, 20000);
  assert.deepEqual(state.bankTransactions, original.bankTransactions, 'Parcelar preserva o lançamento bancário, inclusive seu ID e datas.');
  assert.equal(state.invoicePayments[0].paidAmount, 200);
  assert.equal(state.invoicePayments[0].financedTotal, 880);
  assert.equal(summary(state).openTotal, 0);
  assert.equal(summary(state).committedLimit, 880);
  assert.throws(() => finance(original, { amount: 800.01 }), /ultrapassar/);
});

test('parcelamento parcial e pagamento do restante preservam as parcelas futuras', () => {
  const financed = finance(fixture(), { amount: 500, installments: 2 }), state = pay(financed, 500);
  assert.equal(summary(financed).openTotal, 500);
  assert.equal(summary(financed).committedLimit, 1050);
  assert.equal(summary(state).openTotal, 0);
  assert.equal(summary(state).committedLimit, 550);
  assert.equal(summary(state, '2026-03').openTotal, 275);
  assert.equal(summary(state, '2026-04').openTotal, 275);
  assert.equal(state.invoicePayments[0].financedAmount, 500);
  assert.equal(balance(state), 150000);
});

test('editar antes de pagar substitui o plano sem duplicar parcelas nem debitar', () => {
  const first = finance(fixture()), edited = finance(first, { installments: 2, interestPercent: 5 });
  assert.equal(edited.cardTransactions.length, 2);
  assert.equal(edited.invoicePayments.length, 1);
  assert.equal(first.invoicePayments[0].financingTransactionId, edited.invoicePayments[0].financingTransactionId);
  assert.equal(summary(edited).committedLimit, 1050);
  assert.equal(summary(edited, '2026-03').openTotal, 525);
  assert.equal(summary(edited, '2026-05').openTotal, 0);
  assert.equal(balance(edited), 200000);
  const paid = pay(first, 366.66, '2026-03');
  assert.throws(() => finance(paid, { installments: 2 }), /faturas pagas/);
});

test('reparcelar uma fatura futura conserva o principal e impede edição retroativa da origem', () => {
  const first = finance(fixture());
  const next = finance(first, { amount: 366.66, installments: 2, interestPercent: 0 }, '2026-03');
  assert.equal(summary(next, '2026-03').committedLimit, 1100);
  assert.equal(summary(next, '2026-03').openTotal, 0);
  assert.equal(summary(next, '2026-04').openTotal, 549.99);
  assert.throws(() => finance(next), /reparceladas/);
});

test('pagamento salvo novamente não duplica o débito e libera só o efetivamente pago', () => {
  const first = pay(fixture(), 300), state = pay(first, 300);
  assert.equal(state.bankTransactions.length, 1);
  assert.equal(balance(state), 170000);
  assert.equal(summary(state).openTotal, 700);
  assert.equal(summary(state).committedLimit, 700);
  assert.throws(() => pay(state, 1000.01), /ultrapassar/);
});

test('compras recorrentes reservam somente cobranças incorridas, sem liberar dívidas no mês seguinte', () => {
  const state = fixture({ amount: 100, recurrence: 3 });
  assert.equal(summary(state).committedLimit, 100);
  assert.equal(summary(state, '2026-03').committedLimit, 200);
  assert.equal(summary(state, '2026-04').committedLimit, 300);
  assert.equal(summary(state, '2026-05').committedLimit, 300);
  assert.equal(summary(state, '2026-05').invoiceTotal, 0);
});

test('juros zero e contagem máxima são válidos e valores inválidos não alteram dados', () => {
  const state = fixture(), before = JSON.stringify(state);
  assert.equal(finance(state, { installments: 600, interestPercent: 0 }).invoicePayments[0].financedTotal, 1000);
  for (const input of [
    { amount: 0 }, { amount: -1 }, { amount: NaN }, { amount: Infinity }, { amount: 0.001 },
    { amount: 1000.01 }, { installments: 0 }, { installments: 1.5 }, { installments: 601 },
    { interestPercent: -1 }, { interestPercent: NaN }, { interestPercent: Infinity }, { interestPercent: Number.MAX_VALUE }
  ]) assert.throws(() => finance(state, input), /valor|parcelas|juros|ultrapassar|inválido/i);
  assert.throws(() => finance(state, {}, '2026-13'), /Competência inválida/);
  assert.equal(JSON.stringify(state), before);
});

test('histórico legado de pagamentos não é convertido nem apagado automaticamente', () => {
  const state = pay(fixture(), 1000);
  state.invoicePayments[0].mode = 'Parcelamento';
  const normalized = core.normalizeState(state);
  assert.equal(balance(normalized), 100000);
  assert.equal(normalized.bankTransactions.length, 1);
  assert.equal(summary(normalized).paidTotal, 1000);
});

test('juros aceitam vírgula decimal e rejeitam texto inválido em vez de virar zero', () => {
  assert.equal(core.invoiceInterestPercent('2,5'), 2.5);
  assert.equal(core.invoiceInterestPercent('2.5'), 2.5);
  assert.equal(core.invoiceInterestPercent(''), 0);
  for (const text of ['abc', '-1', '1,2,3', 'Infinity', '10%']) assert.throws(() => core.invoiceInterestPercent(text), /juros totais válidos/);
});

test('interface possui ação separada e proteção de compras vinculadas ao parcelamento', () => {
  assert.match(source, /data-action="finance-invoice"/);
  assert.match(source, /action === 'finance-invoice'\) return openInvoicePayment\(id,true\)/);
  assert.match(source, /Juros totais \(%\)/);
  assert.match(source, /accountInput\.disabled=financing/);
  assert.match(source, /if\(cardTransactionHasFinancing\(t\)\)return toast/);
  assert.match(source, /delete-card-transaction'[\s\S]*?if\(cardTransactionHasFinancing/);
  new Script(source);
});
