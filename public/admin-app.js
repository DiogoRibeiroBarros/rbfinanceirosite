(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const content = $('#content');
  const state = {
    page: sessionStorage.getItem('rb_admin_page') || 'overview',
    clients: [],
    devices: [],
    plans: [],
    planRequests: [],
    mercadopago: null,
    search: '',
    plan: 'ALL'
  };
  const esc = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
  const token = () => localStorage.getItem('rb_admin_token') || '';
  const statusLabel = (status) => status === 'active' ? 'Ativo' : 'Bloqueado';
  const dateLabel = (value, plan) => plan === 'VIP' ? 'Vitalícia' : value ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(new Date(value)) : 'Sem vencimento';
  const dateValue = (value) => value ? String(value).slice(0, 10) : '';
  const head = (key, title, description, action = '') => `<div class="page-head"><div><div class="eyebrow">${key}</div><h1>${title}</h1><p>${description}</p></div>${action}</div>`;

  async function api(path, options = {}) {
    const response = await fetch(path, {
      method: options.method || 'GET',
      headers: { ...(options.data === undefined ? {} : { 'content-type': 'application/json' }), ...(token() ? { authorization: `Bearer ${token()}` } : {}) },
      body: options.data === undefined ? undefined : JSON.stringify(options.data)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) localStorage.removeItem('rb_admin_token');
      throw new Error(data.error || 'Não foi possível concluir a operação.');
    }
    return data;
  }

  async function refreshAdminData() {
    const [clients, devices, plans, mercadopago, planRequests] = await Promise.all([api('/api/v1/admin/clients'), api('/api/v1/admin/devices'), api('/api/v1/admin/plans'), api('/api/v1/admin/mercadopago'), api('/api/v1/admin/plan-requests')]);
    state.clients = clients.clients || [];
    state.devices = devices.devices || [];
    state.plans = plans.plans || [];
    state.mercadopago = mercadopago;
    state.planRequests = planRequests.requests || [];
    window.RBMonitor?.start({ api, esc, toast, navigate: () => { state.page = 'monitor'; render(); }, isVisible: () => state.page === 'monitor' && !$('#app').classList.contains('hidden') });
  }

  function filteredClients() {
    const query = state.search.trim().toLowerCase();
    return state.clients.filter((client) => (!query || client.name.toLowerCase().includes(query) || client.email.toLowerCase().includes(query)) && (state.plan === 'ALL' || client.plan === state.plan));
  }

  function overview() {
    const active = state.clients.filter((client) => client.status === 'active').length;
    const onlineDevices = state.devices.filter((device) => !device.revokedAt).length;
    return head('PAINEL ADMINISTRATIVO', 'Visão geral', 'Acompanhe sua operação em tempo real.', '<button class="btn btn-primary" data-action="new-client">+ Novo cliente</button>') +
      `<div class="grid stats"><div class="card"><div class="stat-label">Clientes cadastrados</div><div class="stat-value">${state.clients.length}</div></div><div class="card"><div class="stat-label">Licenças ativas</div><div class="stat-value good">${active}</div></div><div class="card"><div class="stat-label">Dispositivos vinculados</div><div class="stat-value good">${onlineDevices}</div></div><div class="card"><div class="stat-label">Contas bloqueadas</div><div class="stat-value warn">${state.clients.length - active}</div></div></div>`;
  }

  function clients() {
    const rows = filteredClients().map((client) => `<tr data-client-id="${esc(client.id)}"><td><strong>${esc(client.name)}</strong><br><small class="muted">${esc(client.email)}</small></td><td>${esc(client.plan)}</td><td><span class="status ${client.status === 'active' ? 'ok' : 'off'}">${statusLabel(client.status)}</span></td><td>${Number(client.devices || 0)}</td><td><div class="actions"><button class="btn" data-action="edit-client" data-id="${esc(client.id)}">Editar</button>${client.role === 'admin' ? '' : `<button class="btn btn-danger" data-action="toggle-client" data-id="${esc(client.id)}">${client.status === 'active' ? 'Bloquear' : 'Ativar'}</button><button class="btn btn-danger" data-action="delete-client" data-id="${esc(client.id)}">Excluir</button>`}</div></td></tr>`).join('');
    return head('CLIENTES', 'Contas cadastradas', 'Cadastros persistidos no banco de produção.', '<button class="btn btn-primary" data-action="new-client">Cadastrar cliente</button>') +
      `<div class="card table-card"><div class="toolbar"><input id="client-search" placeholder="Buscar nome ou e-mail" value="${esc(state.search)}"><select id="client-plan"><option value="ALL">Todos os planos</option>${['FREE', 'PRO', 'BUSINESS', 'VIP'].map((plan) => `<option value="${plan}" ${state.plan === plan ? 'selected' : ''}>${plan}</option>`).join('')}</select><button class="btn" data-action="refresh">Atualizar</button></div><table class="table"><thead><tr><th>Cliente</th><th>Plano</th><th>Status</th><th>Dispositivos</th><th>Ações</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">Nenhum cliente encontrado.</td></tr>'}</tbody></table></div>`;
  }

  function licenses() {
    const rows = state.clients.map((client) => `<tr><td>${esc(client.name)}<br><small class="muted">${esc(client.email)}</small></td><td><span class="status ${client.status === 'active' ? 'ok' : 'off'}">${esc(client.plan)}</span></td><td>${esc(dateLabel(client.planExpiresAt, client.plan))}</td><td>${statusLabel(client.status)}</td><td><button class="btn" data-action="edit-client" data-id="${esc(client.id)}">Editar</button></td></tr>`).join('');
    const pending = state.planRequests.map((item) => `<div class="list-row"><span><strong>${esc(item.name)}</strong><br><small class="muted">${esc(item.email)} · ${esc(item.plan)} · ${(Number(item.amountCents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: item.currency || 'BRL' })}<br>Pago em ${esc(item.paidAt ? new Date(item.paidAt).toLocaleString('pt-BR') : '—')}</small></span><button class="btn btn-primary" data-action="approve-plan-request" data-id="${esc(item.id)}">Autorizar vitalício</button></div>`).join('');
    const requestCard = `<div class="card" style="margin-bottom:18px"><div class="eyebrow">AUTORIZAÇÃO ADMINISTRATIVA</div><h2>Planos vitalícios aguardando aprovação</h2><p class="muted">Após autorizar, a conta muda para vitalícia imediatamente. O cliente é avisado de que a ativação pode levar até 24 horas.</p>${pending || '<p class="muted">Nenhuma solicitação vitalícia pendente.</p>'}</div>`;
    return head('LICENCIAMENTO', 'Planos e licenças', 'Defina plano, validade e situação de cada conta.') + requestCard + `<div class="card table-card"><table class="table"><thead><tr><th>Cliente</th><th>Plano</th><th>Validade</th><th>Status</th><th>Ações</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">Nenhuma licença cadastrada.</td></tr>'}</tbody></table></div>`;
  }

  function devices() {
    const rows = state.devices.map((device) => `<tr><td><strong>${esc(device.name)}</strong><br><small class="muted">${esc(device.clientName)} · ${esc(device.clientEmail)}</small></td><td>${esc(device.platform)}</td><td>${esc(device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString('pt-BR') : '—')}</td><td><span class="status ${device.revokedAt ? 'off' : 'ok'}">${device.revokedAt ? 'Bloqueado' : 'Ativo'}</span></td></tr>`).join('');
    return head('DISPOSITIVOS', 'Aparelhos conectados', 'Navegadores, celulares e desktops associados às contas.', '<button class="btn" data-action="refresh">Atualizar lista</button>') + `<div class="card table-card"><table class="table"><thead><tr><th>Dispositivo</th><th>Plataforma</th><th>Última atividade</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="muted">Nenhum dispositivo vinculado.</td></tr>'}</tbody></table></div>`;
  }

  function requests() { return head('SOLICITAÇÕES', 'Aprovações pendentes', 'As solicitações de dispositivos permanecem isoladas na conta de cada cliente.') + '<div class="card"><p class="muted">A aprovação é feita pelo titular dentro de Minha conta.</p></div>'; }
  function audit() { return head('SEGURANÇA', 'Auditoria', 'Cadastros e alterações administrativas são registrados no banco.') + '<div class="card"><p class="muted">Os eventos administrativos são preservados no histórico de auditoria.</p></div>'; }
  function settings() { const planRows=state.plans.map((plan)=>`<div class="list-row"><span><strong>${esc(plan.name)}</strong><br><small class="muted">${esc(plan.code)} · ${plan.perpetual?'Vitalício':`${plan.durationDays||30} dias`} · ${(Number(plan.amountCents||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</small></span><span class="actions"><span class="status ${plan.active?'ok':'off'}">${plan.active?'Ativo':'Inativo'}</span><button class="btn" data-action="edit-plan" data-id="${esc(plan.code)}">Editar</button>${['FREE', 'PRO', 'BUSINESS', 'VIP'].includes(plan.code)?'':`<button class="btn btn-danger" data-action="delete-plan" data-id="${esc(plan.code)}">Excluir</button>`}</span></div>`).join(''); const mp=state.mercadopago||{}; const mpStatus=mp.configured?"Ativa":"Pendente", pixStatus=mp.pixEnabled?"Aceito":"Desativado", cardStatus=mp.cardEnabled?"Aceito":"Desativado"; return head('CONFIGURAÇÕES', 'Preferências do portal', 'Configure segurança, pagamentos e os planos oferecidos no aplicativo.', '<button class="btn btn-primary" data-action="new-plan">+ Novo plano</button>') + `<div class="grid two"><div class="card"><div class="eyebrow">Planos e permissões</div><h2>Catálogo de planos</h2><p class="muted">Altere valores, validade, limites e permissões. Clientes existentes preservam seus dados.</p><div class="list">${planRows||'<p class="muted">Nenhum plano cadastrado.</p>'}</div></div><div class="card"><div class="eyebrow">Mercado Pago</div><h2>Recebimentos</h2><p class="muted">As credenciais são armazenadas criptografadas no servidor e nunca são exibidas novamente.</p><div class="list"><div class="list-row"><span>API configurada</span><span class="status ${mp.configured?'ok':'off'}">${mpStatus}</span></div><div class="list-row"><span>Pix</span><span class="status ${mp.pixEnabled?'ok':'off'}">${pixStatus}</span></div><div class="list-row"><span>Cartão de crédito</span><span class="status ${mp.cardEnabled?'ok':'off'}">${cardStatus}</span></div></div><button class="btn btn-primary" data-action="edit-mercadopago" style="margin-top:16px">Configurar Mercado Pago</button><div class="eyebrow" style="margin-top:24px">Segurança</div><div class="list"><div class="list-row"><span>HTTPS obrigatório</span><span class="status ok">Ativo</span></div><div class="list-row"><span>Isolamento por tenant</span><span class="status ok">Ativo</span></div><div class="list-row"><span>Senhas PBKDF2</span><span class="status ok">Ativo</span></div></div></div></div>`; }

  function render() {
    const pages = { overview, clients, licenses, devices, requests, audit, settings, monitor: () => window.RBMonitor?.render() || '' };
    if (!pages[state.page]) state.page = 'overview';
    content.innerHTML = pages[state.page]();
    sessionStorage.setItem('rb_admin_page', state.page);
    const active = document.querySelector(`[data-page="${state.page}"]`);
    $('#top-title').textContent = active?.querySelector('.nav-label')?.textContent || 'Visão geral';
    document.querySelectorAll('[data-page]').forEach((button) => button.classList.toggle('active', button.dataset.page === state.page));
    if (state.page === 'monitor') window.RBMonitor?.mounted();
  }

  function toast(message, danger = false) {
    const element = document.createElement('div');
    element.className = 'rb-brand-toast';
    element.textContent = message;
    element.style.cssText = `position:fixed;right:22px;bottom:22px;z-index:30;padding:13px 18px;border-radius:11px;font-weight:800;box-shadow:0 12px 30px #0008;${danger ? 'background:#6a3036;color:#ffe0e0' : ''}`;
    document.body.appendChild(element);
    setTimeout(() => element.remove(), 3000);
  }

  function modal(title, body, submit) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div style="position:fixed;inset:0;background:#0009;z-index:15;display:grid;place-items:center;padding:20px;backdrop-filter:blur(7px)"><div class="rb-admin-dialog" role="dialog" aria-modal="true" style="width:min(620px,100%);max-height:calc(100vh - 40px);overflow:auto;background:#151a18;border:1px solid #2b3530;border-radius:18px;padding:24px;box-shadow:0 24px 80px #000"><div style="display:flex;justify-content:space-between;align-items:center;gap:16px"><h2 style="margin:0">${title}</h2><button type="button" class="btn btn-ghost" data-close>Fechar</button></div><div data-modal-error style="display:none;margin:16px 0 0;padding:11px 13px;border-radius:10px;background:#51272b;color:#ffd6d6;font-weight:700"></div><form id="modal-form">${body}<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:22px"><button type="button" class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" type="submit">Salvar alterações</button></div></form></div></div>`;
    document.body.appendChild(wrap);
    wrap.querySelectorAll('[data-close]').forEach((button) => { button.onclick = () => wrap.remove(); });
    const form = wrap.querySelector('form');
    form.onsubmit = async (event) => {
      event.preventDefault();
      const error = wrap.querySelector('[data-modal-error]'); const save = form.querySelector('[type="submit"]');
      error.style.display = 'none'; save.disabled = true; save.textContent = 'Salvando...';
      try { await submit(new FormData(form)); wrap.remove(); } catch (failure) { error.textContent = failure.message; error.style.display = 'block'; save.disabled = false; save.textContent = 'Salvar alterações'; }
    };
    form.querySelector('input,select')?.focus();
  }

  function openClient(client) {
    const editing = Boolean(client);
    const plan = client?.plan || 'FREE'; const status = client?.status || 'active';
    const planOptions = state.plans.length ? state.plans : [{ code: 'FREE' }, { code: 'PRO' }, { code: 'BUSINESS' }, { code: 'VIP' }];
    modal(editing ? 'Editar cliente' : 'Cadastrar cliente', `<div class="form-grid"><div><label>Nome</label><input name="name" required minlength="2" maxlength="120" value="${esc(client?.name || '')}"></div><div><label>E-mail</label><input name="email" type="email" required maxlength="254" value="${esc(client?.email || '')}"></div><div><label>${editing ? 'Nova senha' : 'Senha inicial'}</label><input name="password" type="password" minlength="8" maxlength="128" ${editing ? 'placeholder="Deixe em branco para manter a atual"' : 'required'} autocomplete="new-password"></div><div><label>Plano</label><select name="plan">${planOptions.map((item) => `<option value="${esc(item.code)}" ${plan === item.code ? 'selected' : ''}>${esc(item.code)}</option>`).join('')}</select></div><div><label>Status</label><select name="status"><option value="active" ${status === 'active' ? 'selected' : ''}>Ativo</option><option value="blocked" ${status === 'blocked' ? 'selected' : ''}>Bloqueado</option></select></div><div><label>Data de vencimento</label><input name="planExpiresAt" type="date" value="${esc(dateValue(client?.planExpiresAt))}"><small class="muted">Planos vitalícios não vencem. Nos demais, a validade definida no catálogo será aplicada quando a data ficar vazia.</small></div></div>`, async (formData) => {
      const data = Object.fromEntries(formData);
      await api(editing ? `/api/v1/admin/clients/${encodeURIComponent(client.id)}` : '/api/v1/admin/clients', { method: editing ? 'PUT' : 'POST', data });
      await refreshAdminData(); render(); toast(editing ? 'Cliente atualizado.' : 'Cliente cadastrado e pronto para login.');
    });
  }

  function openPlan(plan) {
    const editing = Boolean(plan), current = plan || { code: '', name: '', amountCents: 0, durationDays: 30, perpetual: false, active: true, permissions: {}, limits: {} };
    const permissionFields = [['dashboard', 'Painel inicial'], ['entries', 'Lançamentos'], ['accounts', 'Contas bancárias'], ['cards', 'Cartões'], ['investments', 'Investimentos'], ['loans', 'Empréstimos'], ['subscriptions', 'Assinaturas'], ['savings', 'Caixinhas'], ['residents', 'Gastos da casa'], ['reports', 'Relatórios']];
    const limitFields = [['entries', 'Lançamentos'], ['accounts', 'Contas bancárias'], ['cards', 'Cartões'], ['devices', 'Dispositivos'], ['investments', 'Investimentos'], ['loans', 'Empréstimos']];
    const permissions = current.permissions || {}, limits = current.limits || {};
    const permissionControls = permissionFields.map(([key, label]) => `<label class="permission-option"><input name="perm_${key}" type="checkbox" ${permissions.all === true || permissions[key] === true ? 'checked' : ''}><span>${label}</span></label>`).join('');
    const limitControls = limitFields.map(([key, label]) => `<label>${label}<input name="limit_${key}" type="number" min="-1" step="1" value="${esc(limits[key] === undefined ? -1 : limits[key])}"><small class="muted">-1 = ilimitado</small></label>`).join('');
    modal(editing ? 'Editar plano' : 'Novo plano', `<div class="form-grid"><div><label>Código único</label><input name="code" required maxlength="32" pattern="[A-Za-z0-9_-]+" value="${esc(current.code || '')}" ${editing ? 'readonly' : ''}></div><div><label>Nome exibido</label><input name="name" required maxlength="80" value="${esc(current.name || '')}"></div><div><label>Valor mensal (R$)</label><input name="amount" type="number" min="0" step="0.01" value="${(Number(current.amountCents || 0) / 100).toFixed(2)}"></div><div><label>Validade em dias</label><input name="durationDays" type="number" min="1" max="3650" value="${esc(current.durationDays || 30)}"></div><label><input name="perpetual" type="checkbox" ${current.perpetual ? 'checked' : ''}> Licença vitalícia</label><label><input name="active" type="checkbox" ${current.active !== false ? 'checked' : ''}> Plano ativo</label><div class="wide"><div class="eyebrow">Recursos liberados</div><p class="muted">Marque o que os clientes deste plano poderão usar.</p><div class="permission-grid">${permissionControls}</div><label class="permission-option"><input name="perm_all" type="checkbox" ${permissions.all === true ? 'checked' : ''}><span>Acesso total</span></label></div><div class="wide"><div class="eyebrow">Limites de uso</div><p class="muted">Informe a quantidade máxima. Use -1 para ilimitado.</p><div class="form-grid">${limitControls}</div></div></div>`, async (formData) => {
      const nextPermissions = { ...permissions }; permissionFields.forEach(([key]) => { nextPermissions[key] = formData.get(`perm_${key}`) === 'on'; }); if (formData.get('perm_all') === 'on') nextPermissions.all = true; else delete nextPermissions.all;
      const nextLimits = { ...limits }; limitFields.forEach(([key]) => { const value = Number(formData.get(`limit_${key}`)); nextLimits[key] = Number.isFinite(value) ? Math.max(-1, Math.floor(value)) : -1; });
      const data = { code: String(formData.get('code') || '').trim().toUpperCase(), name: String(formData.get('name') || '').trim(), amountCents: Math.round(Number(formData.get('amount') || 0) * 100), durationDays: Number(formData.get('durationDays') || 30), perpetual: formData.get('perpetual') === 'on', active: formData.get('active') === 'on', permissions: nextPermissions, limits: nextLimits };
      await api(editing ? `/api/v1/admin/plans/${encodeURIComponent(current.code)}` : '/api/v1/admin/plans', { method: editing ? 'PUT' : 'POST', data }); await refreshAdminData(); render(); toast(editing ? 'Plano atualizado.' : 'Plano criado.');
    });
  }

  function openMercadoPago() {
    const current = state.mercadopago || {};
    modal('Configurar Mercado Pago', `<div class="form-grid"><div class="wide"><label>Access Token de produção</label><input name="accessToken" type="password" autocomplete="new-password" placeholder="Cole um novo token para substituir o atual"><small class="muted">Deixe vazio para manter o token já salvo.</small></div><div class="wide"><label>Segredo de assinatura do webhook</label><input name="webhookSecret" type="password" autocomplete="new-password" placeholder="Cole um novo segredo para substituir o atual"><small class="muted">Obrigatório para confirmar pagamentos automaticamente.</small></div><div class="wide"><label>URL de notificações</label><input name="notificationUrl" type="url" value="${esc(current.notificationUrl || '')}" required></div><label><input name="pixEnabled" type="checkbox" ${current.pixEnabled !== false ? 'checked' : ''}> Aceitar Pix</label><label><input name="cardEnabled" type="checkbox" ${current.cardEnabled !== false ? 'checked' : ''}> Aceitar cartão de crédito</label></div>`, async (formData) => {
      await api('/api/v1/admin/mercadopago', { method: 'PUT', data: { accessToken: String(formData.get('accessToken') || ''), webhookSecret: String(formData.get('webhookSecret') || ''), notificationUrl: String(formData.get('notificationUrl') || ''), pixEnabled: formData.get('pixEnabled') === 'on', cardEnabled: formData.get('cardEnabled') === 'on' } });
      await refreshAdminData(); render(); toast('Configuração do Mercado Pago atualizada.');
    });
  }

  document.addEventListener('click', async (event) => {
    const page = event.target.closest('[data-page]');
    if (page) { state.page = page.dataset.page; render(); $('#sidebar').classList.remove('open'); return; }
    const button = event.target.closest('[data-action]'); if (!button) return;
    const action = button.dataset.action;
    if (action === 'new-client') return openClient(null);
    if (action === 'new-plan') return openPlan(null);
    if (action === 'edit-mercadopago') return openMercadoPago();
    if (action === 'edit-plan') return openPlan(state.plans.find((plan)=>plan.code===button.dataset.id));
    if (action === 'approve-plan-request') {
      const request = state.planRequests.find((item) => item.id === button.dataset.id); if (!request || !window.confirm(`Autorizar o plano vitalício de ${request.name}?`)) return;
      button.disabled = true;
      try { await api(`/api/v1/admin/plan-requests/${encodeURIComponent(request.id)}/approve`, { method: 'POST', data: {} }); await refreshAdminData(); render(); toast('Plano vitalício autorizado.'); } catch (error) { button.disabled = false; toast(error.message, true); }
      return;
    }
    if (action === 'delete-plan') { const plan=state.plans.find((item)=>item.code===button.dataset.id); if(!plan||!window.confirm(`Excluir o plano ${plan.name}?`))return; button.disabled=true; try { await api(`/api/v1/admin/plans/${encodeURIComponent(plan.code)}`,{method:'DELETE'}); await refreshAdminData(); render(); toast('Plano excluído.'); } catch(error){button.disabled=false;toast(error.message,true);} return; }
    if (action === 'edit-client') return openClient(state.clients.find((client) => client.id === button.dataset.id));
    if (action === 'toggle-client') {
      const client = state.clients.find((item) => item.id === button.dataset.id); if (!client) return;
      button.disabled = true;
      try { await api(`/api/v1/admin/clients/${encodeURIComponent(client.id)}`, { method: 'PUT', data: { ...client, password: '', status: client.status === 'active' ? 'blocked' : 'active' } }); await refreshAdminData(); render(); toast(client.status === 'active' ? 'Cliente bloqueado.' : 'Cliente ativado.'); } catch (error) { button.disabled = false; toast(error.message, true); }
      return;
    }
    if (action === 'delete-client') {
      const client = state.clients.find((item) => item.id === button.dataset.id); if (!client) return;
      if (!window.confirm(`Remover o acesso de ${client.name} (${client.email})? A conta sairá da lista e os dispositivos serão revogados, mas os dados financeiros serão preservados.`)) return;
      button.disabled = true;
      try { await api(`/api/v1/admin/clients/${encodeURIComponent(client.id)}`, { method: 'DELETE' }); await refreshAdminData(); render(); toast('Acesso do usuário removido; dados preservados.'); } catch (error) { button.disabled = false; toast(error.message, true); }
      return;
    }
    if (action === 'refresh') { button.disabled = true; try { await refreshAdminData(); render(); toast('Dados atualizados.'); } catch (error) { button.disabled = false; toast(error.message, true); } }
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'client-search') { state.search = event.target.value; const rows = filteredClients(); document.querySelectorAll('tbody tr[data-client-id]').forEach((row) => { row.hidden = !rows.some((client) => client.id === row.dataset.clientId); }); }
  });
  document.addEventListener('change', (event) => { if (event.target.id === 'client-plan') { state.plan = event.target.value; render(); } });

  $('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const message = $('#login-message'); message.textContent = 'Validando acesso...'; message.style.color = '';
    try {
      const data = await api('/api/v1/auth/login', { method: 'POST', data: { email: $('#email').value, password: $('#password').value } });
      if (data.user.role !== 'admin') throw new Error('Esta conta não possui acesso administrativo.');
      localStorage.setItem('rb_admin_token', data.token); await refreshAdminData();
      $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); render(); message.textContent = 'Acesso autorizado.';
    } catch (error) { localStorage.removeItem('rb_admin_token'); message.textContent = error.message; message.style.color = '#ffaaaa'; }
  });
  $('#logout').addEventListener('click', async () => { window.RBMonitor?.stop(); try { if (token()) await api('/api/v1/auth/logout', { method: 'POST', data: {} }); } catch {} localStorage.removeItem('rb_admin_token'); $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); });
  $('#menu-toggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

  (async () => {
    if (!token()) return;
    try {
      const me = await api('/api/v1/me'); if (me.role !== 'admin') throw new Error('Acesso administrativo necessário.');
      await refreshAdminData(); $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); render();
    } catch { localStorage.removeItem('rb_admin_token'); $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
  })();
})();
