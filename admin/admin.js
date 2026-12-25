// Painel da equipe. Sem bibliotecas de terceiros: fala direto com a API do Supabase.
// A segurança está no banco (admin_overview): só admin com verificação em duas etapas recebe dados.
// Os tokens ficam só na memória desta aba (nada em localStorage/cookies).
'use strict';
(() => {
  const URL_BASE = 'https://pqiustlomkfjwhdruaqz.supabase.co';
  const KEY = 'sb_publishable_dDTRdi7HphTW5OUhcaLa3Q_Lz6czhAx'; // chave pública (publishable), a mesma do app
  const IDLE_MS = 15 * 60 * 1000;
  let token = null, refresh = null, factorId = null, idle = null;

  const $ = (id) => document.getElementById(id);
  const show = (...ids) => ['entrar', 'cadastrar-2fa', 'verificar-2fa', 'painel'].forEach((s) => { $(s).hidden = !ids.includes(s); });
  const fail = (msg) => { $('erro').textContent = msg; $('erro').hidden = !msg; };

  async function api(path, { method = 'GET', body, auth = true } = {}) {
    const headers = { apikey: KEY, 'content-type': 'application/json' };
    if (auth && token) headers.authorization = 'Bearer ' + token;
    const res = await fetch(URL_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', credentials: 'omit' });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const err = new Error((data && (data.msg || data.message || data.error_description || data.error)) || 'Erro ' + res.status);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function setSession(d) { token = d.access_token; refresh = d.refresh_token; }

  function logout() {
    if (token) api('/auth/v1/logout', { method: 'POST' }).catch(() => {});
    token = refresh = factorId = null;
    $('senha').value = ''; $('codigo').value = ''; $('codigo-novo').value = '';
    $('sair').hidden = true;
    show('entrar');
  }

  function touch() {
    clearTimeout(idle);
    idle = setTimeout(() => { logout(); fail('Sessão encerrada por inatividade.'); }, IDLE_MS);
  }
  ['click', 'keydown', 'pointermove'].forEach((e) => document.addEventListener(e, touch, { passive: true }));

  let widget;
  if (window.foxTurnstileKey) {
    window.startAdminChallenge = () => {
      widget = window.turnstile.render('#challenge', {sitekey: window.foxTurnstileKey, language: 'pt-br'});
    };
    const loader = document.createElement('script');
    loader.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=startAdminChallenge&render=explicit';
    loader.onerror = () => fail('Não foi possível carregar a verificação. Recarregue a página.');
    document.head.appendChild(loader);
  }

  async function signIn() {
    fail('');
    const email = $('email').value.trim(), password = $('senha').value;
    if (!email || !password) return fail('Preencha e-mail e senha.');
    const proof = widget != null ? window.turnstile.getResponse(widget) : '';
    if (window.foxTurnstileKey && !proof) return fail('Conclua a verificação de segurança.');
    try {
      setSession(await api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password, gotrue_meta_security: { captcha_token: proof || undefined } }, auth: false }));
    } catch (e) {
      return fail(e.status === 400 ? 'E-mail ou senha incorretos.' : 'Não foi possível entrar: ' + e.message);
    } finally { if (widget != null) window.turnstile.reset(widget); }
    $('senha').value = '';
    $('sair').hidden = false;
    touch();
    const user = await api('/auth/v1/user');
    const totp = (user.factors || []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
    if (totp) {
      factorId = totp.id;
      show('verificar-2fa');
      $('codigo').focus();
      return;
    }
    // Ainda sem 2 etapas: cadastra agora (fatores pendentes antigos são descartados).
    for (const f of user.factors || []) if (f.status !== 'verified') await api('/auth/v1/factors/' + f.id, { method: 'DELETE' }).catch(() => {});
    const f = await api('/auth/v1/factors', { method: 'POST', body: { factor_type: 'totp', friendly_name: 'Painel ' + new Date().toISOString().slice(0, 10) } });
    factorId = f.id;
    $('qr').src = qrSrc(f.totp.qr_code);
    $('segredo').textContent = f.totp.secret.replace(/(.{4})(?=.)/g, '$1 ');
    show('cadastrar-2fa');
  }

  // O Supabase devolve o SVG cru dentro do data URI; caracteres como # quebram a imagem. Recodifica.
  function qrSrc(qr) {
    const i = qr.indexOf(',');
    if (!qr.startsWith('data:image/svg+xml') || qr.includes(';base64,') || !qr.slice(i + 1).trimStart().startsWith('<')) return qr;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr.slice(i + 1));
  }

  async function verify(code) {
    fail('');
    code = (code || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(code)) return fail('O código tem 6 dígitos.');
    try {
      const ch = await api('/auth/v1/factors/' + factorId + '/challenge', { method: 'POST', body: {} });
      setSession(await api('/auth/v1/factors/' + factorId + '/verify', { method: 'POST', body: { challenge_id: ch.id, code } }));
    } catch (e) {
      return fail('Código não aceito (' + e.message + '). Confira se o horário do celular está automático e use o próximo código.');
    }
    $('segredo').textContent = '';
    $('qr').removeAttribute('src');
    await load();
  }

  const fmtDate = (s) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  const fmtDay = (s) => (s ? new Date(s).toLocaleDateString('pt-BR') : '—');
  const brl = (c) => (c == null ? '—' : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
  const td = (text, cls) => { const c = document.createElement('td'); c.textContent = text == null || text === '' ? '—' : String(text); if (cls) c.className = cls; return c; };
  const PLACE = { home: 'Casa', gym: 'Academia', both: 'Casa e academia' };
  const SUB = { active: 'Ativa', trial: 'Teste grátis', grace: 'Pagamento pendente', canceled: 'Cancelada', expired: 'Vencida' };
  const subLabel = (s) => (s || '').replace(/^(\w+)/, (m) => SUB[m] || m).replace('(encerrada)', '(encerrada)');

  const kpiBox = (id, items) => {
    const box = $(id); box.replaceChildren();
    for (const [label, value, hint] of items) {
      const d = document.createElement('div'); d.className = 'kpi';
      const v = document.createElement('b'); v.textContent = String(value ?? '—');
      const l = document.createElement('span'); l.textContent = label;
      d.append(v, l);
      if (hint) { const h = document.createElement('small'); h.textContent = hint; d.append(h); }
      box.append(d);
    }
  };
  const tag = (text, cor) => { const s = document.createElement('span'); s.className = 'etiqueta' + (cor ? ' ' + cor : ''); s.textContent = text; return s; };
  const tdNode = (...nodes) => { const c = document.createElement('td'); c.append(...nodes); return c; };

  // Abas: a escolhida fica no endereço (#cortesia) para voltar nela ao atualizar.
  const TABS = [...document.querySelectorAll('.abas button')];
  function openTab(name) {
    if (!TABS.some((b) => b.dataset.aba === name)) name = 'geral';
    for (const b of TABS) b.setAttribute('aria-selected', String(b.dataset.aba === name));
    for (const p of document.querySelectorAll('.aba')) p.hidden = p.dataset.aba !== name;
    const b = TABS.find((x) => x.dataset.aba === name);
    $('titulo-aba').textContent = b.firstChild.textContent;
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
  }
  for (const b of TABS) b.addEventListener('click', () => openTab(b.dataset.aba));
  window.addEventListener('hashchange', () => { if (!$('painel').hidden) openTab(location.hash.slice(1)); });
  const countTab = (name, n) => {
    const b = TABS.find((x) => x.dataset.aba === name);
    let c = b.querySelector('.conta');
    if (!n) { if (c) c.remove(); return; }
    if (!c) { c = document.createElement('span'); c.className = 'conta'; b.append(c); }
    c.textContent = String(n);
  };

  let users = [];
  function renderUsers() {
    const q = $('busca-usuarios').value.trim().toLowerCase();
    const body = $('usuarios'); body.replaceChildren();
    for (const u of users) {
      if (q && !((u.name || '') + ' ' + (u.email || '')).toLowerCase().includes(q)) continue;
      const tr = document.createElement('tr');
      tr.append(td(fmtDate(u.created_at)), td(u.name), td(u.email), td(u.provider === 'google' ? 'Google' : 'E-mail'),
        td(u.onboarding ? 'Sim' : 'Não'), td(PLACE[u.location] || u.location), td(fmtDate(u.last_seen)), td(fmtDate(u.last_activity)),
        td(u.subscription === 'cortesia' ? 'Cortesia' : subLabel(u.subscription), ['active', 'trial', 'cortesia'].includes(u.subscription) ? 'ok' : ''));
      body.append(tr);
    }
  }
  $('busca-usuarios').addEventListener('input', renderUsers);

  async function load() {
    fail('');
    let o;
    try {
      o = await api('/rest/v1/rpc/admin_overview', { method: 'POST', body: {} });
    } catch (e) {
      if (/mfa_required/.test(e.message)) return fail('Falta a verificação em duas etapas.');
      if (/forbidden/.test(e.message)) { logout(); return fail('Esta conta não tem acesso ao painel.'); }
      if (e.status === 401) { logout(); return fail('Sessão expirada. Entre de novo.'); }
      return fail('Não foi possível carregar: ' + e.message);
    }
    const t = o.totals;
    kpiBox('kpis-pessoas', [
      ['Usuários', t.users], ['Novos hoje', t.new_today], ['Novos em 7 dias', t.new_7d], ['Novos em 30 dias', t.new_30d],
      ['Entraram em 7 dias', t.opened_7d], ['Treinaram em 7 dias', t.active_7d],
      ['Cadastrou e não treinou', t.no_workout_30d, 'últimos 30 dias'], ['Fizeram o questionário', t.onboarding_done],
    ]);
    kpiBox('kpis-premium', [
      ['Assinantes ativos', t.subscribers], ['Teste grátis na Play', t.trials], ['Receita mensal estimada', brl(t.mrr_cents), 'bruta, antes da taxa do Google'],
      ['Vagas do lançamento', t.launch_remaining ?? 'encerrada'], ['No Premium grátis', t.free_active, '7 dias desde o cadastro'],
      ['Com cortesia', t.courtesy_active, 'sem mensalidade'],
    ]);
    kpiBox('kpis-assinaturas', [
      ['Assinantes ativos', t.subscribers], ['Teste grátis na Play', t.trials], ['Teste acaba em até 2 dias', t.trials_ending_2d],
      ['Receita mensal estimada', brl(t.mrr_cents)], ['Vagas do lançamento', t.launch_remaining ?? 'encerrada'], ['Cancelados ou vencidos', t.canceled_or_expired],
    ]);
    kpiBox('kpis-gratis', [
      ['No Premium grátis', t.free_active], ['Acaba em até 2 dias', t.free_ending_2d], ['Ganham 3 dias ao atualizar', t.free_pending], ['Terminou, sem assinar', t.free_ended],
    ]);
    const bars = $('barras'); bars.replaceChildren();
    const max = Math.max(1, ...o.signups_by_day.map((d) => d.count));
    for (const d of o.signups_by_day) {
      const b = document.createElement('div'); b.className = 'bar';
      b.style.setProperty('--h', (d.count / max * 100).toFixed(1) + '%');
      b.title = new Date(d.day + 'T12:00').toLocaleDateString('pt-BR') + ': ' + d.count;
      const n = document.createElement('span'); n.textContent = d.count ? String(d.count) : '';
      b.append(n); bars.append(b);
    }
    const subs = $('assinaturas'); subs.replaceChildren();
    for (const x of o.subscriptions || []) {
      const tr = document.createElement('tr');
      const trial = x.live && x.status === 'trial';
      const situacao = (x.live ? SUB[x.status] || x.status : 'Encerrada (' + (SUB[x.status] || x.status).toLowerCase() + ')') + (x.test ? ' · cartão de teste' : '');
      const plano = (x.plan === 'anual' ? 'Anual' : x.plan === 'mensal' ? 'Mensal' : '—') + (x.offer === 'lancamento' ? ' · lançamento' : '');
      const dia = x.day == null ? '—' : trial ? 'Dia ' + Math.min(x.day, 7) + ' de 7' : 'Dia ' + x.day;
      const quando = trial && x.trial_days_left != null
        ? fmtDay(x.trial_ends_at) + ' (' + (x.trial_days_left === 0 ? 'hoje' : 'em ' + x.trial_days_left + (x.trial_days_left === 1 ? ' dia' : ' dias')) + ')'
        : x.live ? fmtDay(x.expires_at) : '—';
      tr.append(td(x.name), td(x.email), td(situacao, x.live && !x.test ? 'ok' : ''), td(plano), td(dia), td(quando),
        td(x.live ? (x.auto_renewing ? 'Ligada' : 'Desligada (cancelou)') : '—', x.live && !x.auto_renewing ? 'alerta' : ''),
        td(fmtDate(x.last_activity)));
      subs.append(tr);
    }
    $('sem-assinaturas').hidden = (o.subscriptions || []).length > 0;
    countTab('assinaturas', t.subscribers + t.trials);
    const gratis = $('gratis'); gratis.replaceChildren();
    for (const x of o.free_period || []) {
      const tr = document.createElement('tr');
      const falta = x.pending ? 'Ganha 3 dias ao abrir a versão nova'
        : x.days_left === 0 ? 'Último dia' : x.days_left === 1 ? '1 dia' : x.days_left + ' dias';
      tr.append(td(fmtDate(x.created_at)), td(x.name), td(x.email), td(falta, !x.pending && x.days_left <= 2 ? 'alerta' : ''),
        td(x.pending ? '—' : fmtDay(x.ends_at)), td(fmtDate(x.last_seen)), td(fmtDate(x.last_activity)));
      gratis.append(tr);
    }
    $('sem-gratis').hidden = (o.free_period || []).length > 0;
    countTab('gratis', t.free_active);
    const parados = $('parados'); parados.replaceChildren();
    for (const u of o.no_workout || []) {
      const tr = document.createElement('tr');
      const dias = u.days_since === 0 ? 'Hoje' : u.days_since === 1 ? 'Há 1 dia' : 'Há ' + u.days_since + ' dias';
      tr.append(td(fmtDate(u.created_at)), td(u.name), td(u.email), td(dias, u.days_since >= 2 ? 'alerta' : ''),
        td(u.onboarding ? 'Sim' : 'Não'), td(PLACE[u.location] || u.location), td(fmtDate(u.last_seen)));
      parados.append(tr);
    }
    $('sem-parados').hidden = (o.no_workout || []).length > 0;
    users = o.recent_users || [];
    renderUsers();
    $('atualizado').textContent = 'Atualizado em ' + fmtDate(o.generated_at);
    show('painel');
    openTab(location.hash.slice(1));
    await Promise.all([loadEmails(), loadCourtesy(), loadHistory(), loadChallenges(), loadRaces(), loadInvites(), loadFunnel()]);
  }

  // Somente totais por conta. Uma falha nesta consulta não bloqueia as demais abas.
  let funnelRequest = 0;
  async function loadFunnel() {
    const request = ++funnelRequest;
    const session = token;
    const status = $('funil-status');
    $('funil-dados').hidden = true;
    status.textContent = 'Carregando indicadores…';
    try {
      const f = await api('/rest/v1/rpc/admin_funnel', { method: 'POST', body: {} });
      if (request !== funnelRequest || session !== token) return;
      const count = (key) => {
        if (!Number.isSafeInteger(f[key]) || f[key] < 0) throw new Error('Indicador inválido');
        return f[key];
      };
      if (typeof f.paywall !== 'boolean') throw new Error('Configuração indisponível');
      const accounts = count('accounts');
      const paid = count('paid');
      const rate = (n, total) => total ? (n / total).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 }) : '—';
      kpiBox('funil-contas', [
        ['Contas confirmadas', accounts],
        ['Fim do grátis sem assinatura ativa', count('free_ended'), 'Já considera prorrogações'],
        ['Assinaturas Play vigentes', paid, 'Ativas ou em tolerância, sem teste ou cortesia'],
        ['Parcela com assinatura vigente', rate(paid, accounts), 'Sobre todas as contas do período'],
      ]);
      kpiBox('funil-uso', [
        ['Abriram o app', count('app_opened')],
        ['Iniciaram treino', count('session_started')],
        ['Concluíram treino', count('session_completed')],
        ['Viram a tela Premium', count('paywall_view')],
        ['Carregaram planos', count('plans_loaded')],
        ['Tocaram em assinar', count('subscribe_tap')],
        ['Abriram o pagamento', count('checkout_opened')],
      ]);
      kpiBox('funil-falhas', [
        ['Sem plano disponível', count('plans_unavailable')],
        ['Erro ao buscar planos', count('plans_error')],
        ['Oferta não confirmada', count('offer_error')],
        ['Erro ao abrir pagamento', count('billing_launch_error')],
        ['Pagamento pendente', count('payment_pending')],
        ['Cancelaram a compra', count('payment_canceled')],
        ['Erro de pagamento', count('payment_error')],
        ['Erro de validação da compra', count('verification_error')],
        ['Erro de restauração', count('restore_error')],
      ]);
      kpiBox('funil-retorno', [1, 3, 7].map((d) => {
        const opened = count('d' + d), eligible = count('eligible' + d);
        if (opened > eligible || eligible > accounts) throw new Error('Retorno inválido');
        return ['Retorno no dia ' + d, rate(opened, eligible), eligible ? opened + ' de ' + eligible + ' contas' : 'Sem contas elegíveis'];
      }));
      status.replaceChildren(tag(f.paywall ? 'Cobrança habilitada' : 'Cobrança desabilitada', f.paywall ? 'verde' : 'vermelha'),
        f.paywall ? ' A disponibilidade dos planos também depende do Google Play.' : ' O app libera o Premium e desativa o botão de assinatura.');
      $('funil-dados').hidden = false;
    } catch (err) {
      if (request !== funnelRequest || session !== token) return;
      status.textContent = err.status === 404
        ? 'O relatório de conversão ainda não está disponível no servidor.'
        : 'Não foi possível consultar a conversão. Tente novamente em Atualizar.';
    }
  }

  // E-mails do período grátis: fila do próximo envio, pular um e-mail, bloquear ou desbloquear a pessoa.
  const STEP = { 'boas-vindas': 'Boas-vindas', 'primeiro-treino': 'Primeiro treino', 'faltam-2': 'Faltam 2 dias', terminou: 'Grátis terminou' };
  const btn = (label, onClick, cls, after = loadEmails) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mini' + (cls ? ' ' + cls : ''); b.textContent = label;
    b.addEventListener('click', async () => {
      b.disabled = true;
      try { await onClick(); await after(); } catch (e) { fail('Não deu certo: ' + e.message); b.disabled = false; }
    });
    return b;
  };
  // Botão que pede um segundo clique antes de agir (sem janela de confirmação do navegador).
  const confirmBtn = (label, confirmLabel, onClick, after) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mini perigo'; b.textContent = label;
    let armed = false, timer;
    b.addEventListener('click', async () => {
      if (!armed) { armed = true; b.textContent = confirmLabel; timer = setTimeout(() => { armed = false; b.textContent = label; }, 4000); return; }
      clearTimeout(timer); b.disabled = true;
      try { await onClick(); await after(); } catch (e) { fail('Não deu certo: ' + e.message); b.disabled = false; }
    });
    return b;
  };
  const act = (id, action, step) => api('/rest/v1/rpc/admin_email_action', { method: 'POST', body: { p_user: id, p_action: action, p_step: step || null } });

  async function loadEmails() {
    let e;
    try { e = await api('/rest/v1/rpc/admin_emails', { method: 'POST', body: {} }); } catch (err) { $('emails-erro').textContent = 'Não foi possível carregar os e-mails: ' + err.message; $('emails-erro').hidden = false; return; }
    $('emails-erro').hidden = true;
    const counts = {};
    for (const q of e.queue) counts[q.step] = (counts[q.step] || 0) + 1;
    kpiBox('emails-kpis', [['No próximo envio', e.queue.length], ['Enviados em 7 dias', Object.values(e.sent_7d).reduce((a, b) => a + b, 0)], ['Enviados no total', e.sent_total], ['Não recebem', e.blocked.length]]);
    countTab('emails', e.queue.length);
    $('emails-resumo').textContent = Object.keys(STEP).filter((k) => counts[k]).map((k) => STEP[k] + ': ' + counts[k]).join(' · ') || 'Ninguém na fila agora.';
    const fila = $('emails-fila'); fila.replaceChildren();
    for (const q of e.queue) {
      const tr = document.createElement('tr');
      const acoes = document.createElement('td');
      acoes.append(btn('Pular este e-mail', () => act(q.id, 'skip', q.step)), btn('Não enviar nenhum', () => act(q.id, 'block'), 'perigo'));
      tr.append(td(q.name), td(q.email), td(STEP[q.step] || q.step), td(q.ends_at ? fmtDay(q.ends_at) : '—'), acoes);
      fila.append(tr);
    }
    const bloq = $('emails-bloqueados'); bloq.replaceChildren();
    for (const b of e.blocked) {
      const tr = document.createElement('tr');
      const acoes = document.createElement('td');
      if (b.source === 'painel') acoes.append(btn('Voltar a enviar', () => act(b.id, 'unblock')));
      else acoes.textContent = 'Saiu pelo link (só volta se pedir)';
      tr.append(td(b.name), td(b.email), td(b.source === 'painel' ? 'Bloqueado no painel' : 'Pediu para sair'), td(fmtDate(b.at)), acoes);
      bloq.append(tr);
    }
    $('sem-bloqueados').hidden = e.blocked.length > 0;
  }

  // Cortesia: e-mails com Premium sem mensalidade.
  async function loadCourtesy() {
    let c;
    try { c = await api('/rest/v1/rpc/admin_courtesy', { method: 'POST', body: {} }); } catch (err) { $('cortesia-resultado').textContent = 'Não foi possível carregar a cortesia: ' + err.message; return; }
    const items = c.items || [];
    const active = items.filter((x) => x.active).length;
    kpiBox('kpis-cortesia', [['E-mails liberados', items.length], ['Já usando no app', active], ['Aguardando cadastro', items.filter((x) => !x.account).length]]);
    countTab('cortesia', items.length);
    const body = $('cortesia-lista'); body.replaceChildren();
    for (const x of items) {
      const tr = document.createElement('tr');
      const situacao = !x.account ? tag('Aguardando cadastro', 'laranja')
        : x.paid ? tag('Assinatura paga ativa', 'vermelha')
        : x.active ? tag('Premium liberado', 'verde') : tag('Liberando…');
      const acoes = tdNode(confirmBtn('Remover', 'Confirmar remoção', () => api('/rest/v1/rpc/admin_courtesy_remove', { method: 'POST', body: { p_id: x.id } }), () => Promise.all([loadCourtesy(), loadHistory()])));
      tr.append(td(x.email), td(x.name), tdNode(situacao), td(x.note), td(fmtDate(x.added_at)), td(fmtDate(x.last_sign_in)), acoes);
      body.append(tr);
    }
    $('sem-cortesia').hidden = items.length > 0;
  }

  async function addCourtesy() {
    const emails = $('cortesia-emails').value.trim();
    const out = $('cortesia-resultado');
    if (!emails) { out.textContent = 'Cole pelo menos um e-mail.'; return; }
    $('btn-cortesia').disabled = true;
    try {
      const r = await api('/rest/v1/rpc/admin_courtesy_add', { method: 'POST', body: { p_emails: emails, p_note: $('cortesia-nota').value } });
      const parts = [r.added === 1 ? '1 e-mail liberado' : r.added + ' e-mails liberados'];
      if (r.already) parts.push(r.already === 1 ? '1 já estava na lista' : r.already + ' já estavam na lista');
      if (r.invalid.length) parts.push('não reconhecidos: ' + r.invalid.join(', '));
      out.textContent = parts.join(' · ') + '.';
      $('cortesia-emails').value = r.invalid.join('\n');
      await Promise.all([loadCourtesy(), loadHistory()]);
    } catch (e) {
      out.textContent = 'Não deu certo: ' + e.message;
    } finally { $('btn-cortesia').disabled = false; }
  }
  $('btn-cortesia').addEventListener('click', addCourtesy);

  // Convites de amigos: totais e os últimos usados (e-mails mascarados no servidor).
  async function loadInvites() {
    let r;
    try { r = await api('/rest/v1/rpc/admin_invites', { method: 'POST', body: {} }); } catch { return; }
    kpiBox('kpis-convites', [['Convites usados', r.total], ['Premiaram quem convidou', r.rewarded], ['Pessoas com código', r.codes]]);
    const body = $('convites-lista'); body.replaceChildren();
    for (const c of r.recent) {
      const tr = document.createElement('tr');
      tr.append(td(fmtDate(c.at)), td(c.inviter), td(c.invitee), td(c.rewarded ? '+7 dias' : 'limite de 5 atingido', c.rewarded ? 'ok' : ''));
      body.append(tr);
    }
    $('sem-convites').hidden = r.recent.length > 0;
  }

  // Desafios do mês: lista com participantes e formulário para criar ou alterar.
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const monthLabel = (iso) => { const [y, m] = iso.split('-').map(Number); return MONTHS[m - 1] + ' de ' + y; };
  async function loadChallenges() {
    let l;
    try { l = await api('/rest/v1/rpc/admin_challenges', { method: 'POST', body: {} }); } catch (err) { $('desafio-resultado').textContent = 'Não foi possível carregar os desafios: ' + err.message; return; }
    const now = new Date(), cur = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const body = $('desafios-lista'); body.replaceChildren();
    for (const c of l) {
      const ym = c.month.slice(0, 7);
      const tr = document.createElement('tr');
      const acoes = document.createElement('td');
      if (ym >= cur) {
        const e = document.createElement('button'); e.type = 'button'; e.className = 'mini'; e.textContent = 'Editar';
        e.addEventListener('click', () => {
          $('desafio-mes').value = ym; $('desafio-meta').value = c.goal_minutes; $('desafio-titulo').value = c.title; $('desafio-desc').value = c.description || '';
          $('desafio-titulo').focus();
        });
        acoes.append(e);
      }
      tr.append(tdNode(document.createTextNode(monthLabel(c.month) + ' '), ym === cur ? tag('Agora', 'verde') : ym > cur ? tag('Próximo', 'laranja') : tag('Encerrado')),
        td(c.title), td(c.goal_minutes + ' min'), td(c.participants), td(c.completed, c.completed ? 'ok' : ''), acoes);
      body.append(tr);
    }
    $('sem-desafios').hidden = l.length > 0;
    if (!$('desafio-mes').value) {
      const next = l.some((c) => c.month.slice(0, 7) === cur) ? new Date(now.getFullYear(), now.getMonth() + 1, 1) : now;
      $('desafio-mes').value = next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0');
    }
  }
  async function saveChallenge() {
    const out = $('desafio-resultado');
    const month = $('desafio-mes').value, goal = parseInt($('desafio-meta').value, 10), title = $('desafio-titulo').value.trim();
    if (!month) { out.textContent = 'Escolha o mês.'; return; }
    if (title.length < 3) { out.textContent = 'Escreva um título.'; return; }
    if (!(goal >= 30 && goal <= 6000)) { out.textContent = 'A meta vai de 30 a 6000 minutos.'; return; }
    $('btn-desafio').disabled = true;
    try {
      await api('/rest/v1/rpc/admin_challenge_save', { method: 'POST', body: { p_month: month + '-01', p_title: title, p_description: $('desafio-desc').value, p_goal: goal } });
      out.textContent = 'Desafio de ' + monthLabel(month + '-01') + ' salvo.';
      await Promise.all([loadChallenges(), loadHistory()]);
    } catch (e) {
      out.textContent = /passou/.test(e.message) ? 'Esse mês já passou.' : 'Não deu certo: ' + e.message;
    } finally { $('btn-desafio').disabled = false; }
  }
  $('btn-desafio').addEventListener('click', saveChallenge);

  // Corridas: provas da comunidade e denúncias de nomes. O texto vem do banco e entra sempre como texto, nunca como HTML.
  const RACE_STATUS = { draft: ['Rascunho', ''], published: ['No app', 'verde'], cancelled: ['Cancelada', 'vermelha'] };
  const REASON = { offensive: 'Nome ofensivo', impersonation: 'Se passando por outra pessoa', other: 'Outro' };
  const RACE_FIELDS = { nome: 'name', org: 'organizer', data: 'race_date', hora: 'start_time', cidade: 'city', uf: 'uf', link: 'signup_url', parceiro: 'partner_code', aviso: 'notice' };
  const kmLabel = (d) => (d === 'walk' ? 'caminhada' : d.replace('.', ',') + ' km');
  const isoToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const brDay = (iso) => iso.split('-').reverse().join('/');
  const rpc = (name, body) => api('/rest/v1/rpc/' + name, { method: 'POST', body: body || {} });
  let raceId = null, raceTwice = '';

  // "5 10 21,1 caminhada" vira ['5', '10', '21.1', 'walk']; null se algo não for distância.
  function parseDistances(text) {
    const items = text.toLowerCase().replace(/km/g, ' ').split(/;|,\s+|\s+/).filter(Boolean)
      .map((d) => (d.startsWith('caminhada') ? 'walk' : d.replace(',', '.').replace(/\.0$/, '')));
    return items.length && items.every((d) => /^([1-9]\d{0,2}(\.\d)?|walk)$/.test(d)) ? [...new Set(items)] : null;
  }
  function editRace(r) {
    raceId = r ? r.id : null; raceTwice = '';
    for (const [id, key] of Object.entries(RACE_FIELDS)) $('prova-' + id).value = (r && r[key]) || '';
    $('prova-dist').value = r ? r.distances.map((d) => (d === 'walk' ? 'caminhada' : d.replace('.', ','))).join(' ') : '';
    $('prova-form-titulo').textContent = r ? 'Editar: ' + r.name : 'Nova prova';
    $('btn-prova-nova').hidden = !r;
    $('btn-prova').textContent = 'Salvar prova';
  }
  async function loadRaces() {
    let races, reports;
    try { [races, reports] = await Promise.all([rpc('admin_races'), rpc('admin_race_reports')]); } catch (err) {
      $('prova-resultado').textContent = err.status === 404 ? 'As corridas ainda não estão disponíveis no servidor.' : 'Não foi possível carregar as provas: ' + err.message;
      return;
    }
    const reload = () => Promise.all([loadRaces(), loadHistory()]);
    const body = $('provas-lista'); body.replaceChildren();
    for (const r of races) {
      const past = r.race_date < isoToday();
      const acoes = document.createElement('td');
      const status = (label, confirmLabel, next) => acoes.append(confirmBtn(label, confirmLabel, () => rpc('admin_race_status', { p_id: r.id, p_status: next }), reload));
      if (!past) {
        const e = document.createElement('button'); e.type = 'button'; e.className = 'mini'; e.textContent = 'Editar';
        e.addEventListener('click', () => { editRace(r); $('prova-resultado').textContent = ''; $('prova-nome').focus(); });
        acoes.append(e);
        if (r.status === 'draft') status('Publicar', 'Confirmar: mostrar no app', 'published');
        if (r.status === 'published' && !r.going) status('Esconder', 'Confirmar: tirar do app', 'draft');
        if (r.status === 'published') status('Cancelar prova', 'Confirmar: prova cancelada', 'cancelled');
        if (r.status === 'cancelled') status('Desfazer', 'Confirmar: não foi cancelada', 'published');
      }
      const nome = document.createElement(/^https:/.test(r.signup_url) ? 'a' : 'span');
      nome.textContent = r.name;
      if (nome.tagName === 'A') { nome.href = r.signup_url; nome.target = '_blank'; nome.rel = 'noopener noreferrer'; }
      const tr = document.createElement('tr');
      tr.append(td(brDay(r.race_date) + (r.start_time ? ' ' + r.start_time : '')), tdNode(nome), td(r.city + '/' + r.uf), td(r.distances.map(kmLabel).join(', ')),
        tdNode(past ? tag('Já passou') : tag(...RACE_STATUS[r.status])), td(r.going), td(r.with_name), td(r.partner_code), acoes);
      body.append(tr);
    }
    $('sem-provas').hidden = races.length > 0;
    const den = $('provas-denuncias'); den.replaceChildren();
    for (const p of reports) {
      const solve = (label, action) => confirmBtn(label, 'Confirmar', () => rpc('admin_race_report_resolve', { p_id: p.id, p_action: action }), reload);
      const tr = document.createElement('tr');
      tr.append(td(fmtDate(p.at)), td(p.name), td(p.race || 'Ranking'), td(REASON[p.reason] || p.reason), tdNode(solve('Nada errado', 'ok'), solve('Tirar o nome', 'hide'), solve('Impedir', 'ban')));
      den.append(tr);
    }
    $('sem-denuncias').hidden = reports.length > 0;
    countTab('corridas', reports.length);
  }
  async function saveRace() {
    const out = $('prova-resultado');
    const data = {};
    for (const [id, key] of Object.entries(RACE_FIELDS)) data[key] = $('prova-' + id).value.trim();
    data.distances = parseDistances($('prova-dist').value);
    const missing = data.name.length < 3 ? 'Escreva o nome da prova.' : data.organizer.length < 2 ? 'Escreva quem organiza.' : !data.race_date ? 'Escolha a data.'
      : data.race_date < isoToday() ? 'Essa data já passou.' : data.city.length < 2 ? 'Escreva a cidade.' : !data.uf ? 'Escolha o estado.'
      : !data.distances ? 'Confira as distâncias. Exemplo: 5 10 21,1 caminhada' : !/^https:\/\/\S+$/.test(data.signup_url) ? 'O site de inscrição precisa começar com https://' : '';
    if (missing) { out.textContent = missing; return; }
    // Prova repetida: o segundo clique, com o mesmo nome e data, salva assim mesmo.
    const key = data.name + data.race_date;
    $('btn-prova').disabled = true;
    try {
      await rpc('admin_race_save', { p_id: raceId, p_data: data, p_force: raceTwice === key });
      out.textContent = data.name + (raceId ? ': alterações salvas.' : ': salva como rascunho. Confira na lista e publique.');
      editRace(null);
      await Promise.all([loadRaces(), loadHistory()]);
    } catch (e) {
      if (/duplicada/.test(e.message)) { raceTwice = key; $('btn-prova').textContent = 'Salvar mesmo assim'; }
      out.textContent = /duplicada/.test(e.message) ? 'Já existe uma prova com esse nome nessa data. Confira a lista antes de salvar de novo.' : 'Não deu certo: ' + e.message;
    } finally { $('btn-prova').disabled = false; }
  }
  $('btn-prova').addEventListener('click', saveRace);
  $('btn-prova-nova').addEventListener('click', () => { editRace(null); $('prova-resultado').textContent = ''; });

  // Histórico: decisões anotadas, resumo por dia, acontecimentos no app e ações no painel.
  const ACTION = {
    cortesia_add: 'Liberou cortesia', desafio_save: 'Salvou desafio do mês', prova_save: 'Salvou prova', prova_status: 'Mudou situação de prova', prova_denuncia: 'Resolveu denúncia de nome', cortesia_remove: 'Removeu cortesia', nota_add: 'Registrou decisão', nota_delete: 'Apagou decisão',
    email_skip: 'Pulou um e-mail', email_block: 'Bloqueou e-mails de alguém', email_unblock: 'Voltou a enviar e-mails',
  };
  const EVENT = {
    cadastro: ['Cadastro', ''], teste_play: ['Começou teste na Play', 'laranja'], assinatura: ['Assinou', 'verde'],
    assinatura_fim: ['Assinatura encerrada', 'vermelha'], cortesia: ['Cortesia ativada', 'verde'], email_saiu: ['Saiu dos e-mails', ''],
  };
  const noteItem = (n, withDelete) => {
    const li = document.createElement('li');
    const p = document.createElement('p'); p.textContent = n.body;
    const meta = document.createElement('div'); meta.className = 'meta';
    const when = document.createElement('span'); when.textContent = fmtDate(n.at) + (n.by ? ' · ' + n.by : '');
    meta.append(when);
    if (withDelete) meta.append(confirmBtn('Apagar', 'Confirmar', () => api('/rest/v1/rpc/admin_note_delete', { method: 'POST', body: { p_id: n.id } }), loadHistory));
    li.append(p, meta);
    return li;
  };

  async function loadHistory() {
    let h;
    try { h = await api('/rest/v1/rpc/admin_history', { method: 'POST', body: {} }); } catch (err) { fail('Não foi possível carregar o histórico: ' + err.message); return; }
    $('notas').replaceChildren(...h.notes.map((n) => noteItem(n, true)));
    $('geral-notas').replaceChildren(...h.notes.slice(0, 5).map((n) => noteItem(n, false)));
    const dias = $('dias'); dias.replaceChildren();
    for (const d of h.days) {
      const tr = document.createElement('tr');
      tr.append(td(new Date(d.day + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })),
        td(d.signups), td(d.people_active), td(d.workouts), td(d.activities), td(d.emails), td(d.subscriptions, d.subscriptions ? 'ok' : ''), td(d.courtesy));
      dias.append(tr);
    }
    const ev = $('eventos'); ev.replaceChildren();
    for (const e of h.events) {
      const [label, cor] = EVENT[e.kind] || [e.kind, ''];
      const tr = document.createElement('tr');
      tr.append(td(fmtDate(e.at)), tdNode(tag(label, cor)), td(e.email), td(e.detail));
      ev.append(tr);
    }
    $('sem-eventos').hidden = h.events.length > 0;
    const ac = $('acoes'); ac.replaceChildren();
    for (const a of h.actions) {
      const tr = document.createElement('tr');
      tr.append(td(fmtDate(a.at)), td(a.by), td(ACTION[a.action] || a.action), td(a.detail));
      ac.append(tr);
    }
    $('sem-acoes').hidden = h.actions.length > 0;
  }

  async function addNote() {
    const body = $('nota-texto').value.trim();
    if (!body) return;
    $('btn-nota').disabled = true;
    try { await api('/rest/v1/rpc/admin_note_add', { method: 'POST', body: { p_body: body } }); $('nota-texto').value = ''; await loadHistory(); }
    catch (e) { fail('Não deu certo: ' + e.message); }
    finally { $('btn-nota').disabled = false; }
  }
  $('btn-nota').addEventListener('click', addNote);

  $('btn-entrar').addEventListener('click', signIn);
  $('senha').addEventListener('keydown', (e) => { if (e.key === 'Enter') signIn(); });
  $('btn-ativar').addEventListener('click', () => verify($('codigo-novo').value.trim()));
  $('btn-verificar').addEventListener('click', () => verify($('codigo').value.trim()));
  $('codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') verify($('codigo').value.trim()); });
  $('btn-atualizar').addEventListener('click', load);
  $('sair').addEventListener('click', logout);
  show('entrar');
})();
