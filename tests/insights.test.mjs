import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, Script } from 'node:vm';

const scope = createContext({ console });
for (const name of ['insights.js', 'app.js']) {
  new Script(readFileSync(new URL('../public/app-clone/' + name, import.meta.url), 'utf8'), { filename: name }).runInContext(scope);
}
const { RBFinanceCore: core, RBInsights: insights } = scope;

function sample() {
  const data = core.defaultState();
  data.entries = [
    { id:'income', type:'Receita', amount:30.10, title:'Consultoria', category:'Serviços', status:'Pago', date:'01/02/2026' },
    { id:'expense', type:'Despesa', amount:10.20, title:'Almoço', category:'Alimentação', status:'Pago', date:'02/02/2026' }
  ];
  data.salaryRecords = [{ month:'2026-02', grossSalary:2000, items:[] }];
  data.loans = [{ id:'a', name:'Crédito', firstDueDate:'06/02/2026', installments:2, installmentAmount:100,
    direction:'Peguei emprestado', payments:[{ number:1, amount:40.45, paidDate:'06/02/2026' }] }];
  data.subscriptions = [{ id:'b', name:'Música', startDate:'31/01/2026', dueDay:31, amount:10.90, billingCycle:'Mensal' }];
  data.cards = [{ id:'cc', limit:900 }];
  data.cardTransactions = [{ cardId:'cc', date:'04/02/2026', amount:70 }];
  return data;
}
function project(state, options = {}, can = () => true) {
  return insights.build('2026-02', { months:1, ...options }, {
    movements: key => core.monthlyMovements(state, key), offset:core.addMonthsKey, can
  });
}

test('o fluxo coincide com o painel e desconta a baixa parcial só no saldo em aberto', () => {
  const state = sample();
  const { total, rows } = project(state);
  const dashboard = core.dashboard(state, '2026-02');
  assert.equal(total.count, 5);
  assert.equal(total.income, 203010);
  assert.equal(total.expense, 12110);
  assert.equal(total.net / 100, dashboard.expectedBalance);
  assert.equal(total.open, 7045);
  assert.equal(total.open, Math.round((dashboard.expectedExpense - dashboard.paidExpense) * 100));
  assert.equal(rows.find(row => row.source === 'subscriptions').date, '28/02/2026');
  assert.equal(rows.find(row => row.status === 'Parcial').remaining, 5955);
});

test('períodos atravessam a virada de ano e preservam meses sem movimentos', () => {
  const result = project(sample(), { months:3, type:'Despesa', status:'Previsto', category:'Assinaturas' });
  assert.equal(result.keys.join(','), '2025-12,2026-01,2026-02');
  assert.equal(result.total.count, 2);
  assert.equal(result.series.map(m => m.expense).join(','), '0,1090,1090');
  assert.equal(result.categories[0].name, 'Assinaturas');
  assert.equal(result.categories[0].net, -2180);
  assert.equal(project(sample(), { months:'12' }).keys.length, 12);
});

test('módulos privados ficam fora de filtros, somas, gráficos e arquivos', () => {
  const result = project(sample(), {}, id => id !== 'salary');
  assert.equal(result.total.income, 3010);
  assert.equal(result.choices.includes('Salário'), false);
  assert.doesNotMatch(insights.csv(result, 'records'), /Salário/);
  assert.doesNotMatch(insights.printSheet(result, { view:'records' }, 'Perfil'), /Salário líquido/);
  for (const restricted of ['reports', 'entries']) {
    const locked = project(sample(), {}, (id, op) => id !== restricted || op !== 'export');
    assert.equal(locked.exportable, false);
    assert.equal(insights.csv(locked, 'flow'), '');
    assert.equal(insights.printSheet(locked, { view:'records' }, 'Perfil'), '');
  }
});

test('CSV para Excel em pt-BR preserva centavos, aspas e delimitadores e neutraliza fórmulas', () => {
  const state = sample();
  state.entries[1].title = ' =1+1; "café"\n';
  state.entries[1].category = '__proto__';
  const result = project(state, { category:'__proto__' });
  const csv = insights.csv(result, 'records');
  assert.ok(csv.startsWith('\uFEFF'));
  assert.equal(csv.split('\r\n').length, 2);
  assert.ok(csv.includes("\"' =1+1; \"\"café\"\" \""));
  assert.ok(csv.endsWith(';-10,20'));
  assert.ok(insights.csv(result, 'category').endsWith(';0,00;10,20;-10,20'));
  assert.ok(insights.csv(result, 'flow').includes('Fev/2026'));
});

test('impressão e CSV cobrem todas as páginas sem interpretar HTML importado', () => {
  const state = sample();
  state.entries = Array.from({ length:34 }, (_,i) => ({ ...state.entries[1], id:String(i), title:'Item <b>' + i + '</b>' }));
  const result = project(state, { category:'Alimentação' });
  const opts = { view:'records', page:1, months:1, category:'Alimentação' };
  const screen = insights.report(result, opts, '');
  const sheet = insights.printSheet(result, opts, '<Perfil>');
  assert.match(screen, /Próxima/);
  assert.doesNotMatch(screen, /&lt;b&gt;33/);
  assert.match(sheet, /&lt;b&gt;33/);
  assert.match(sheet, /&lt;Perfil&gt;/);
  assert.doesNotMatch(sheet, /Item <b>|<Perfil>|Próxima/);
  assert.equal(insights.csv(result, 'records').split('\r\n').length, 35);
});

test('filtro sem resultados desativa os arquivos e mantém a opção de limpar', () => {
  const opts = { view:'flow', months:1, category:'Inexistente' };
  const result = project(sample(), opts);
  assert.equal(result.total.count, 0);
  assert.equal(insights.csv(result, 'flow'), '');
  assert.equal(insights.printSheet(result, opts, 'Perfil'), '');
  assert.match(insights.report(result, opts, ''), /insight-reset/);
});
