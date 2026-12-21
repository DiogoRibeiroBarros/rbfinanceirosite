/* One projection for the screen, CSV and printed view. No storage or network access. */
(function (root) {
  'use strict';
  const sources = ['entries','salary','loans','subscriptions'];
  const palette = ['#4876e6','#28b5a1','#ffbd4a','#9b81ec','#f38082','#8a9cb8'];
  const shortMonths = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const views = {flow:'Fluxo mensal', category:'Por categoria', records:'Movimentações'};
  const currency = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
  const money = cents => currency.format(cents / 100);
  const cents = amount => Math.round((Number(amount) + Number.EPSILON) * 100);
  const safe = text => String(text ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon = name => `<svg class="rb-icon" aria-hidden="true"><use href="/brand/interface.svg#${name}"/></svg>`;
  const label = key => shortMonths[Number(key.slice(5))-1] + '/' + key.slice(0,4);
  const range = keys => keys.length === 1 ? label(keys[0]) : label(keys[0]) + ' a ' + label(keys.at(-1));
  const select = (id,title,list,value) => `<label class="fi-field"><span>${title}</span><select class="select" id="${id}">${list.map(([k,v])=>`<option value="${safe(k)}" ${String(k)===String(value)?'selected':''}>${safe(v)}</option>`).join('')}</select></label>`;
  const empty = (title,sub) => `<div class="fi-empty">${icon('empty')}<strong>${title}</strong><span>${sub}</span></div>`;
  const zero = () => ({income:0,expense:0,net:0,open:0,count:0});
  function add(total,row) {
    const income = row.type === 'Receita';
    total[income?'income':'expense'] += row.cents;
    total.net += income ? row.cents : -row.cents;
    if (!income) total.open += row.remaining;
    total.count++;
    return total;
  }

  // A partial instalment counts once in the forecast. Only its balance is pending.
  function build(end, options, {movements, offset, can}) {
    const count = [1,3,6,12].includes(+options.months) ? +options.months : 6;
    const keys = Array.from({length:count},(_,i)=>offset(end,i-count+1));
    const visible = sources.filter(source=>can(source,'view'));
    const rows = [];
    for (const key of keys) {
      for (const item of movements(key)) {
        if (!visible.includes(item.source) || !['Receita','Despesa'].includes(item.type)) continue;
        const amount = cents(item.amount);
        if (!Number.isFinite(amount)) continue;
        const remaining = ['Pago','Calculado'].includes(item.status) ? 0 : Math.max(0,amount-cents(item.paidAmount||0));
        rows.push({...item,key,category:String(item.category||'Sem categoria'),cents:amount,remaining});
      }
    }
    const choices = [...new Set(rows.map(row=>row.category))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const filtered = rows.filter(row=>(!options.category || row.category===options.category) &&
      (!options.type || row.type===options.type) && (!options.status || row.status===options.status));
    const series = keys.map(key=>({key,...zero()})), groups = new Map(), total=zero();
    const lookup = new Map(series.map(point=>[point.key,point]));
    filtered.forEach(row=>{
      if (!groups.has(row.category)) groups.set(row.category,{name:row.category,...zero()});
      add(groups.get(row.category),row);
      add(lookup.get(row.key),row);
      add(total,row);
    });
    const categories = [...groups.values()].sort((a,b)=>b.expense-a.expense || b.income-a.income);
    const exportable = can('reports','view') && can('reports','export') && filtered.every(row=>can(row.source,'export'));
    return {keys,choices,rows:filtered,total,series,categories,visible,exportable};
  }

  function tableData(data, view) {
    if (view==='records') return {
      headers:['Data','Descrição','Categoria','Situação','Tipo','Valor (R$)'],
      entries:data.rows.map(r=>[r.date,r.title,r.category,r.status,r.type,r.type==='Despesa'?-r.cents:r.cents]),
      monetary:5
    };
    const byCategory = view==='category';
    const list = byCategory ? data.categories : data.series;
    return {
      headers:[byCategory?'Categoria':'Mês','Movimentos','Receitas (R$)','Despesas (R$)','Saldo (R$)'],
      entries:list.map(item=>[byCategory?item.name:label(item.key),item.count,item.income,item.expense,item.net]),
      monetary:2
    };
  }
  function csv(data,view) {
    if (!data.exportable || !data.rows.length) return '';
    const {headers,entries,monetary}=tableData(data,view);
    function field(value) {
      // Escape formulas even when preceded by whitespace in imported descriptions.
      let text=String(value??'').replace(/[\r\n\t]+/g,' ');
      if (/^[\s\uFEFF]*[+=@-]/.test(text)) text="'"+text;
      return '"'+text.replace(/"/g,'""')+'"';
    }
    return '\uFEFF'+[headers.map(field).join(';'),...entries.map(row=>row.map((value,i)=>
      i<monetary ? field(value) : (value/100).toFixed(2).replace('.',',')).join(';'))].join('\r\n');
  }
  function movementIcon(item) {
    const name = item.category.toLowerCase();
    if (item.source !== 'entries') return item.source;
    for (const [re,key] of [[/casa|moradia|aluguel/,'home-expenses'],[/mercado|compras/,'shopping'],[/comida|refei|alimenta/,'utensils'],[/carro|transporte|combust/,'car'],[/salário|venda|trabalho/,'briefcase'],[/saúde|farmácia/,'heart'],[/lazer/,'film'],[/celular/,'phone']]) {
      if (re.test(name)) return key;
    }
    return item.type==='Receita'?'income':'receipt';
  }
  function movement(row,pending=false) {
    const income = row.type==='Receita';
    const amount = pending ? row.remaining : row.cents;
    const status = row.status==='Pago'&&income ? 'Recebido' : row.status;
    return `<div class="fi-move">
      <span class="fi-mini ${income?'positive':''}">${icon(movementIcon(row))}</span>
      <div><strong>${safe(row.title)}</strong><small>${safe(row.category)} · ${safe(row.date)}</small></div>
      <div class="fi-amount"><strong class="${income?'green':''}">${income?'+ ':''}${money(income?amount:-amount)}</strong>
      <small>${safe(status)}</small></div></div>`;
  }
  function kpi(name,title,amount,extra,cls='') {
    return `<article class="fi-kpi ${cls}">
      <div><span class="fi-symbol">${icon(name)}</span>${title}</div>
      <strong class="${amount<0?'negative':''}">${money(amount)}</strong><small>${extra}</small></article>`;
  }
  function kpis(total, info={}) {
    return `<div class="fi-kpis">
      ${kpi('wallet','Saldo previsto',total.net,info.balance||'Receitas menos despesas','featured')}
      ${kpi('income','Receitas',total.income,info.income||'Entradas do período','positive')}
      ${kpi('expense','Despesas',total.expense,info.expense||'Saídas do período','negative')}
      ${kpi('clock','A pagar',total.open,info.pending||'Despesas em aberto','pending')}
    </div>`;
  }

  function graph(series) {
    if (!series.some(p=>p.count)) return empty('Sem movimentações','Escolha outro período ou inclua uma transação.');
    const values=series.flatMap(p=>[p.income,p.expense]);
    const span=Math.max(...values,100)-Math.min(...values,0);
    const magnitude=10**Math.floor(Math.log10(span/4));
    const step=[1,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*magnitude>=span/4)*magnitude;
    const low=Math.floor(Math.min(0,...values)/step)*step;
    const high=Math.max(4*step+low,Math.ceil(Math.max(...values)/step)*step);
    const x=i=>series.length===1 ? 300 : i*600/(series.length-1);
    const y=n=>180*(high-n)/(high-low);
    const compact=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2,notation:'compact'});
    const ticks=Array.from({length:Math.round((high-low)/step)+1},(_,i)=>high-i*step);
    const curves=['income','expense'].map(key=>{
      const points=series.map((p,i)=>[x(i),y(p[key])]);
      let line=`M${points[0]}`;
      for(let i=1;i<points.length;i++){
        const [a,b]=points[i-1], [c,d]=points[i], delta=(c-a)*.42;
        line+=` C${a+delta},${b} ${c-delta},${d} ${c},${d}`;
      }
      return `<g style="color:var(--plot-${key})">
        <defs><linearGradient id="area-${key}" x2="0" y2="1">
          <stop stop-color="currentColor" stop-opacity=".16"/><stop offset="100%" stop-color="currentColor" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="${line} L${points.at(-1)[0]},${y(0)} L${points[0][0]},${y(0)} Z" fill="url(#area-${key})"/>
        <path d="${line}" fill="none" stroke="currentColor" stroke-width="2.8" vector-effect="non-scaling-stroke"/>
      </g>`;
    }).join('');
    return `<div class="fi-legend"><span>Receitas</span><span>Despesas</span></div>
      <div class="fi-chart ${series.length>6?'dense':''}" role="group" aria-label="Receitas e despesas em reais">
        ${ticks.map(n=>`<div class="fi-tick" style="top:${y(n)/1.8}%"><span>${compact.format(n/100)}</span></div>`).join('')}
        <svg viewBox="0 0 600 180" aria-hidden="true" preserveAspectRatio="none">${curves}</svg>
        ${series.map((p,i)=>`<div tabindex="0" class="fi-point ${i<series.length/3?'first':i>=series.length*2/3?'last':''}" style="left:${x(i)/6}%;--x-space:${100/Math.max(series.length-1,1)}%" aria-label="${label(p.key)}, receitas ${money(p.income)}, despesas ${money(p.expense)}">
          <span>${shortMonths[Number(p.key.slice(5))-1]}</span>
          <i style="top:${y(p.income)/1.8}%"></i><i style="top:${y(p.expense)/1.8}%"></i>
          <div class="fi-tip" aria-hidden="true"><strong>${label(p.key)}</strong><div>Receitas <b>${money(p.income)}</b></div><div>Despesas <b>${money(p.expense)}</b></div></div>
        </div>`).join('')}
      </div>`;
  }

  function distribution(categories, key='expense') {
    const parts=categories.filter(c=>c[key]>0).map(c=>({name:c.name,value:c[key]})).sort((a,b)=>b.value-a.value);
    if (!parts.length) return empty('Sem '+(key==='expense'?'despesas':'receitas'),'As categorias aparecerão aqui.');
    if (parts.length>5) parts.push({name:'Demais categorias',value:parts.splice(4).reduce((t,c)=>t+c.value,0)});
    const total = parts.reduce((t,c)=>t+c.value,0);
    let start=0;
    const bands=parts.map((p,i)=>{
      const length=p.value*100/total, gap=parts.length===1 ? 0 : Math.min(.8,length*.1);
      const segment=`<circle cx="60" cy="60" r="50" pathLength="100" stroke="${palette[i]}" stroke-dasharray="${length-gap} ${100-length+gap}" stroke-dashoffset="-${start}"/>`;
      start+=length; return segment;
    }).join('');
    return `<div class="fi-distribution"><div class="fi-ring">
        <svg viewBox="0 0 120 120" fill="none" stroke-width="15" aria-hidden="true">${bands}</svg>
        <div><small>Total</small><strong>${money(total)}</strong></div>
      </div>
      <div class="fi-breakdown">${parts.map((p,i)=>`<div><i style="background:${palette[i]}"></i>
        <span title="${safe(p.name)}">${safe(p.name)}</span>
        <b title="${money(p.value)}">${(p.value*100/total).toLocaleString('pt-BR',{maximumFractionDigits:1})}%</b>
        <small>${money(p.value)}</small></div>`).join('')}</div>
    </div>`;
  }

  function monthSwitch(id,value,includeOne=false) {
    return select(id,'Período',[...(includeOne?[[1,'Mês selecionado']]:[]),[3,'3 meses'],[6,'6 meses'],[12,'12 meses']],value);
  }
  function reportLink(can,view,text) {
    return can('reports','view')?`<button class="fi-link" data-action="insight-view" data-view="${view}">${text}</button>`:'';
  }
  function overview(data,history,{can,info,filters,consolidated,patrimony,extras,more,hasFilters}) {
    const pending=data.rows.filter(r=>r.type==='Despesa' && r.remaining>0);
    const visible=can('entries','view');
    const right=can('reports','view');
    const list=more.length?more.map(row=>movement(row)).join(''):empty(hasFilters?'Nenhuma movimentação':'Sem movimentos realizados',hasFilters?'Revise os filtros selecionados.':'As receitas e despesas confirmadas aparecerão aqui.');
    return `<div class="fi-stack">
      ${kpis(data.total,{...info,pending:pending.length?pending.length+' '+(pending.length===1?'despesa em aberto':'despesas em aberto'):'Sem despesas pendentes'})}
      <div class="fi-columns">
        <section class="fi-panel fi-trend">
          <div class="fi-head"><h2>Fluxo financeiro</h2>${monthSwitch('dashboard-period',history.keys.length)}</div>
          ${graph(history.series)}
        </section>
        <section class="fi-panel fi-split">
          <div class="fi-head"><h2>Despesas por categoria</h2>${reportLink(can,'category','Detalhes')}</div>
          ${distribution(data.categories)}
        </section>
      </div>
      <div class="fi-columns">
        <section class="fi-panel">
          <div class="fi-head"><h2>${hasFilters?'Movimentações':'Últimos movimentos realizados'}</h2><button class="fi-link" data-action="insight-filters" aria-expanded="${hasFilters}">${icon('filter')} Filtros</button></div>
          ${hasFilters?filters:''}
          ${list}
          ${right?`<div class="fi-foot">${reportLink(can,'records','Ver movimentações do mês')}</div>`:''}
        </section>
        <section class="fi-panel">
          <div class="fi-head"><h2>Contas a pagar</h2><span class="fi-badge">${pending.length} em aberto</span></div>
          ${pending.length?pending.slice(0,5).map(r=>movement(r,true)).join(''):empty('Tudo em dia','Não há despesas em aberto neste mês.')}
          ${pending.length>5?`<details><summary>Mais ${pending.length-5} despesas</summary>${pending.slice(5).map(r=>movement(r,true)).join('')}</details>`:''}
        </section>
      </div>
      <div class="fi-shortcuts">
        ${visible?`<button class="secondary-btn" data-action="toggle-consolidated-view" aria-pressed="${!!consolidated}">${icon('layers')} ${consolidated?'Desativar visão consolidada':'Visão consolidada'}</button>`:''}
        ${can('salary','view')?`<button class="secondary-btn" data-screen="salary">${icon('salary')} Salário</button>`:''}
        ${can('loans','create')?`<button class="secondary-btn" data-action="new-loan">${icon('loans')} Novo empréstimo</button>`:''}
        ${can('subscriptions','create')?`<button class="secondary-btn" data-action="new-subscription">${icon('subscriptions')} Nova assinatura</button>`:''}
        ${can('dashboard','export')?`<button class="secondary-btn" data-action="open-module-report" data-report-module="dashboard">${icon('file')} Relatório do mês</button>`:''}
      </div>
      ${consolidated||''}${patrimony}${extras}
      <p class="fi-note">${scope(data)}</p>
    </div>`;
  }

  function scope(data) {
    const titles={entries:'Transações',salary:'Salário líquido',loans:'Parcelas de empréstimos',subscriptions:'Assinaturas'};
    const names=data.visible.map(s=>titles[s]).join(', ');
    return names ? 'Fontes do perfil atual — '+names+'. As faturas de cartão aparecem separadamente.' : 'Nenhuma fonte de movimentações disponível para este perfil.';
  }
  const pageSize=12;
  function table(data, view, page, printing=false) {
    if (!data.rows.length) return empty('Nenhum resultado','Altere o período ou limpe os filtros.');
    const {headers,entries,monetary}=tableData(data,view);
    const pages=Math.ceil(entries.length/pageSize);
    const current=Math.min(Math.max(Number(page)||1,1),pages);
    const rows=printing ? entries : entries.slice((current-1)*pageSize,current*pageSize);
    const controls=printing||pages<2?'':`<div class="fi-pages">
      <button class="secondary-btn" data-action="insight-page" data-page="${current-1}" ${current===1?'disabled':''}>Anterior</button>
      <span>${current} de ${pages}</span><button class="secondary-btn" data-action="insight-page" data-page="${current+1}" ${current===pages?'disabled':''}>Próxima</button></div>`;
    return `<div class="fi-tablewrap"><table class="fi-table">
      <thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(row=>`<tr>${row.map((v,i)=>`<td data-title="${headers[i]}" class="${i===row.length-1?(v<0?'red':'green'):''}">${i<monetary?safe(v):money(v)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>${controls}`;
  }
  function exportCaption(options) {
    return [options.type,options.category,options.status].filter(Boolean).map(safe).join(' · ') || 'Todas as movimentações';
  }
  function report(data,options,catalog) {
    const view = Object.hasOwn(views,options.view) ? options.view : 'flow';
    const period = range(data.keys);
    const canDownload = data.exportable && data.rows.length;
    const choices = data.choices.slice();
    if(options.category && !choices.includes(options.category)) choices.push(options.category);
    const type = options.type==='Receita'?'income':'expense';
    return `<div class="fi-stack">
      <div class="fi-report-nav" role="group" aria-label="Visão do relatório">
        ${Object.entries({...views,catalog:'PDFs por módulo'}).map(([id,title])=>`<button data-action="insight-view" data-view="${id}" aria-pressed="${id===options.view}">${title}</button>`).join('')}
      </div>
      ${options.view==='catalog'?catalog:`
      <section class="fi-report-tools fi-panel" aria-label="Filtros">
        ${monthSwitch('insight-months',options.months,true)}
        ${select('insight-type','Tipo',[['','Todos'],['Receita','Receitas'],['Despesa','Despesas']],options.type)}
        ${select('insight-category','Categoria',[['','Todas'],...choices.map(c=>[c,c])],options.category)}
        ${select('insight-status','Situação',[['','Todas'],['Pago','Pago ou recebido'],['Previsto','Previsto'],['Parcial','Parcial'],['Calculado','Calculado']],options.status)}
        <button class="fi-link" data-action="insight-reset">${icon('refresh')} Limpar</button>
      </section>
      <div class="fi-head fi-report-head"><div><h2>${period}</h2><p>${data.total.count} ${data.total.count===1?'movimentação':'movimentações'} · Perfil atual</p></div>
        <div class="fi-shortcuts">
          <button class="secondary-btn" data-action="export-insight" ${canDownload?'':'disabled'}>${icon('csv')} Baixar CSV</button>
          <button class="primary-btn" data-action="print-insight" ${canDownload?'':'disabled'}>${icon('pdf')} Imprimir / PDF</button>
        </div>
      </div>
      ${!data.exportable?'<p class="fi-note">Este perfil não pode exportar todos os dados selecionados.</p>':''}
      ${kpis(data.total)}
      <section id="fi-results" class="fi-panel">
        <div class="fi-head"><h2>${views[view]}</h2></div>
        ${data.rows.length && view==='flow'&& data.keys.length>1 ? `<div class="fi-trend report-graph">${graph(data.series)}</div>`:''}
        ${data.rows.length && view==='category'?`<div class="fi-split report-graph"><h3>${type==='income'?'Receitas':'Despesas'} por categoria</h3>${distribution(data.categories,type)}</div>`:''}
        ${table(data,view,options.page)}
      </section>
      <p class="fi-note">${scope(data)}</p>`}
    </div>`;
  }
  function printSheet(data,options,profile) {
    if (!data.exportable || !data.rows.length || !Object.hasOwn(views,options.view)) return '';
    return `<article class="fi-paper"><header><h1>RB Gestão Financeira</h1>
      <h2>${views[options.view]} · ${range(data.keys)}</h2>
      <p>${safe(profile)} · ${exportCaption(options)}</p></header>
      ${kpis(data.total)}${table(data,options.view,1,true)}<p>${scope(data)}</p></article>`;
  }
  root.RBInsights = {build,tableData,csv,icon,overview,report,printSheet,sources};
})(typeof window==='undefined' ? globalThis : window);
