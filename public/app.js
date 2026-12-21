'use strict';
/* Mesa do PCA - interface. Dados: /api/... (lib/dados.js). Catálogo: /api/catalogo/...
 * Roda de dois jeitos: no servidor local (server.js, via fetch) ou no Google Apps Script (via google.script.run). */
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const BRL0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const money = n => BRL.format(n || 0), money0 = n => BRL0.format(n || 0);
const short = n => n >= 1e6 ? (n / 1e6).toFixed(2).replace('.', ',') + ' mi' : n >= 1e3 ? (n / 1e3).toFixed(0) + ' mil' : String(Math.round(n));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STATUS = ['A definir', 'Em validação', 'Definido'];
const SC = { 'Definido': 's-def', 'Em validação': 's-val', 'A definir': 's-pen' };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const NAT = {
  '3.3.90.30': ['Material de consumo', 'Material'],
  '3.3.90.32': ['Material de distribuição gratuita', 'Material'],
  '3.3.90.39': ['Serviços de terceiros PJ', 'Serviço'],
  '3.3.90.33': ['Passagens e locomoção', 'Serviço'],
  '3.3.90.46': ['Auxílio-alimentação', 'A definir'],
  '4.4.90.51': ['Obras e instalações', 'Obra'],
  '4.4.90.52': ['Equipamentos e material permanente', 'Material'],
  '4.5.90.61': ['Aquisição de imóveis', 'A definir']
};
/* Atalhos locais (códigos já conferidos). A busca na API do catálogo cobre o resto. */
const CODES = [
  { t: 'CATSER', cod: 4170, cd: 'SERVICO FUNERARIO E CEMITERIAL', grp: 853, gn: 'SERVIÇOS DE LIMPEZA' },
  { t: 'CATSER', cod: 14672, cd: 'LIMPEZA URBANA', grp: 853, gn: 'SERVIÇOS DE LIMPEZA' },
  { t: 'CATSER', cod: 12610, cd: 'REALIZACAO DE SHOWS / CONCURSOS / ARTISTICOS / CULTURAIS', grp: 962, gn: 'SERVIÇOS DE PROMOÇÃO E APRESENTAÇÃO RELACIONADOS ÀS ARTES CÊNICAS E OUTROS ESPETÁCULOS AO VIVO' },
  { t: 'CATSER', cod: 14591, cd: 'PROMOCAO DE EVENTOS', grp: 962, gn: 'SERVIÇOS DE PROMOÇÃO E APRESENTAÇÃO RELACIONADOS ÀS ARTES CÊNICAS E OUTROS ESPETÁCULOS AO VIVO' },
  { t: 'CATSER', cod: 21172, cd: 'TREINAMENTO QUALIFICACAO PROFISSIONAL', grp: 929, gn: 'OUTROS SERVIÇOS DE EDUCAÇÃO E TREINAMENTO' },
  { t: 'CATSER', cod: 14729, cd: 'TREINAMENTO NA AREA DE ADMINISTRACAO PUBLICA', grp: 929, gn: 'OUTROS SERVIÇOS DE EDUCAÇÃO E TREINAMENTO' }
];
const codeOf = c => CODES.find(x => x.cod === Number(c));

let ITEMS = [], REV = 0, view = 'painel', sel = null;
let ANO = null, EXS = [], EU = {}; // exercício em uso, lista de exercícios, usuário conectado
const GAS = !!(window.google && google.script && google.script.run); // dentro do Google Apps Script
/* localStorage pode estar bloqueado dentro do Google (cookies de terceiros) */
const lembrar = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* segue sem lembrar */ } };
const comAno = (url, ano = ANO) => url + (url.includes('?') ? '&' : '?') + 'ano=' + ano;
let F = { q: '', nat: '', uni: '', st: '', sort: 'valor', dir: -1 };
let G = { grp: '', mes: -1 };
let onlyDef = true;
let PF = { sit: '', campo: '' }; // filtro do quadro "Pronto para o PNCP?"
const pending = new Set(), timers = {};
const checked = new Set(); // lançamentos marcados na lista para exclusão em lote

/* ---------------- dados ---------------- */
const find = id => ITEMS.find(i => i.id === id);
const soma = lin => lin.reduce((s, l) => s + (+l.q || 0) * (+l.vu || 0), 0);
const cobertura = it => it.valor ? soma(it.lin) / it.valor : 0;
async function api(url, opt = {}) {
  if (GAS) return new Promise((ok, no) => google.script.run
    .withSuccessHandler(r => (r = typeof r === 'string' ? JSON.parse(r) : r) && r.s >= 400 ? no(new Error((r.b && r.b.erro) || r.s)) : ok(r ? r.b : {}))
    .withFailureHandler(e => no(new Error(e && e.message ? e.message : String(e))))
    .rpc(opt.method || 'GET', url, opt.body || null));
  const r = await fetch(url, opt); const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || r.status);
  return j;
}
const jsonOpt = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
function save(it) {
  const ano = ANO; // o exercício de quando a edição foi feita, mesmo que o envio aconteça depois
  pending.add(it.id); clearTimeout(timers[it.id]); setSync('Salvando…', false);
  timers[it.id] = setTimeout(async () => {
    try { const j = await api(comAno('/api/items/' + it.id, ano), jsonOpt('PUT', it)); if (ano === ANO) REV = j.rev; pending.delete(it.id); if (!pending.size) setSync('Salvo no servidor', true); }
    catch (e) { setSync('Erro ao salvar: ' + e.message, false); }
  }, GAS ? 1200 : 500);
}
function setSync(t, on) { const s = $('#sync'); if (s) { s.className = 'sync' + (on ? ' on' : ''); s.textContent = t; } }
async function load(first) {
  const ano = ANO;
  if (!first) { const r = await api(comAno('/api/rev')); if (r.rev === REV || pending.size || ano !== ANO) return; }
  const j = await api(comAno('/api/state'));
  if (ano !== ANO || (!first && pending.size)) return;
  REV = j.rev; ITEMS = j.items; refreshAll(!first);
}
setInterval(() => { if (!drawer.classList.contains('open') || !drawer.contains(document.activeElement)) load(false).catch(() => {}); }, GAS ? 30000 : 15000);

/* ---------------- agregados ---------------- */
function totais() {
  const t = { tot: 0, 'Definido': 0, 'Em validação': 0, 'A definir': 0, nat: {}, uni: {}, grp: {}, meses: Array(12).fill(0), lin: 0 };
  ITEMS.forEach(it => {
    t.tot += it.valor; t[it.st] += it.valor;
    const k = it.st === 'Definido' ? 'd' : it.st === 'Em validação' ? 'v' : 'p';
    (t.nat[it.natn] ??= { d: 0, v: 0, p: 0 })[k] += it.valor;
    (t.uni[it.unidade] ??= { d: 0, v: 0, p: 0 })[k] += it.valor;
    it.lin.forEach(l => {
      t.lin++; const v = (+l.q || 0) * (+l.vu || 0);
      if (l.grp) { const g = (t.grp[l.grp + ' · ' + cap(l.gn || 'sem nome')] ??= { d: 0, v: 0, p: 0, n: 0 }); g[k] += v; g.n++; }
      if (l.dt) t.meses[+l.dt.slice(5, 7) - 1] += v;
    });
  });
  return t;
}
const cap = s => String(s).toLowerCase().replace(/^./, x => x.toUpperCase());

/* ---------------- navegação ---------------- */
function renderNav() {
  const t = totais(), pend = ITEMS.filter(i => i.st !== 'Definido').length;
  const tabs = [['painel', 'Painel', ''], ['itens', 'Lançamentos', ITEMS.length], ['pca', 'PCA consolidado', t.lin], ['catalogo', 'Catálogo', '']];
  $('#nav').innerHTML = tabs.map(([k, n, c]) => `<button data-v="${k}" ${view === k ? 'aria-current="page"' : ''}>${n}${c !== '' ? `<span class="pill-n">${c}</span>` : ''}</button>`).join('');
  const p = n => t.tot ? n / t.tot * 100 : 0;
  const was = $('#sync')?.textContent, on = $('#sync')?.classList.contains('on');
  $('#meter').innerHTML = `<div class="muted" style="font-size:12px">Definido</div><div class="num" style="font:700 20px var(--f-display)">${p(t.Definido).toFixed(1).replace('.', ',')}%</div>
   <div class="bar"><i class="i-def" style="width:${p(t.Definido)}%"></i><i class="i-val" style="width:${p(t['Em validação'])}%"></i></div>
   <div class="muted" style="font-size:12px">${money0(t.Definido)} de ${money0(t.tot)}</div><div class="sync${on ? ' on' : ''}" id="sync">${esc(was || 'Conectando…')}</div>`;
}
$('#nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); });
function go(v) { view = v; closeDrawer(); refreshAll(); $('#main').scrollTop = 0; }

/* ---------------- painel (interativo) ---------------- */
function bars(map, limit, kind, lw) {
  const arr = Object.entries(map).map(([k, v]) => ({ k, ...v, t: v.d + v.v + v.p })).sort((a, b) => b.t - a.t).slice(0, limit);
  const max = Math.max(1, ...arr.map(a => a.t));
  return arr.map(a => `<div class="hb click" data-flt="${kind}" data-val="${esc(a.k)}" title="Clique para filtrar: ${esc(a.k)}" ${lw ? `style="grid-template-columns:minmax(120px,${lw}px) 1fr auto"` : ''}><span class="l">${esc(a.k)}</span><span class="t" style="width:${a.t / max * 100}%;min-width:6px"><i class="i-def" style="width:${a.d / a.t * 100}%"></i><i class="i-val" style="width:${a.v / a.t * 100}%"></i><i class="i-pen" style="width:${a.p / a.t * 100}%"></i></span><span class="a">${short(a.t)}</span></div>`).join('');
}
function ringSvg(t) {
  const R = 54, C = 2 * Math.PI * R, parts = [['Definido', 'var(--good)'], ['Em validação', 'var(--accent)'], ['A definir', '#3A4A68']];
  let off = 0; const segs = parts.map(([k, c]) => { const len = (t.tot ? t[k] / t.tot : 0) * C; const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${c}" stroke-width="14" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`; off += len; return s; }).join('');
  return `<svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="Percentual definido">${segs}<text x="70" y="68" text-anchor="middle" fill="var(--text)" font-family="Chakra Petch" font-weight="700" font-size="24">${t.tot ? (t.Definido / t.tot * 100).toFixed(0) : 0}%</text><text x="70" y="88" text-anchor="middle" fill="var(--muted)" font-size="11">definido</text></svg>`;
}
function renderPainel() {
  const t = totais(), mx = Math.max(1, ...t.meses);
  const n = s => ITEMS.filter(i => i.st === s).length;
  $('#view').innerHTML = `
  <div class="top"><div><h1>Plano de Contratações Anual ${ANO}</h1><p>Tudo aqui acompanha os seus lançamentos. Clique em um número ou barra para filtrar.</p></div>
   <button class="btn p" data-go="itens">Abrir lançamentos</button></div>
  <div class="grid kpis">
    <div class="card kpi click" data-flt="st" data-val=""><h3>Total do PCA</h3><div class="v num">${money0(t.tot)}</div><small>${ITEMS.length} lançamentos</small></div>
    <div class="card kpi click" data-flt="st" data-val="Definido"><h3>Definido</h3><div class="v num" style="color:var(--good)">${money0(t.Definido)}</div><small>${n('Definido')} lançamentos</small></div>
    <div class="card kpi click" data-flt="st" data-val="Em validação"><h3>Em validação</h3><div class="v num" style="color:var(--accent)">${money0(t['Em validação'])}</div><small>${n('Em validação')} lançamentos</small></div>
    <div class="card kpi click" data-flt="st" data-val="A definir"><h3>A definir</h3><div class="v num" style="color:var(--warn)">${money0(t['A definir'])}</div><small>${n('A definir')} dependem do setor</small></div>
  </div>
  <div class="grid row2">
    <div class="card"><h3>Situação do valor</h3><div class="ring">${ringSvg(t)}
      <div style="flex:1;min-width:180px">${['Definido', 'Em validação', 'A definir'].map(s => `<div class="hb click" data-flt="st" data-val="${s}" style="grid-template-columns:1fr auto"><span>${s}</span><span class="a">${money0(t[s])}</span></div>`).join('')}</div></div></div>
    <div class="card"><h3>Valor por mês desejado</h3><div class="cols">${t.meses.map((v, i) => `<div class="click" data-flt="mes" data-val="${i}" title="${MESES[i]}: ${money(v)}"><em class="num">${v ? short(v) : ''}</em><i style="height:${v / mx * 100}%"></i><b>${MESES[i]}</b></div>`).join('')}</div>
      <div class="muted" style="font-size:12px;margin-top:8px">Só itens com data desejada. Clique em um mês para ver os itens.</div></div>
  </div>
  <div class="grid row2" style="grid-template-columns:repeat(2,minmax(0,1fr))">
    <div class="card"><h3>Por natureza da despesa</h3>${bars(t.nat, 8, 'nat')}<div class="seg"><span class="c-def">Definido</span><span class="c-val">Em validação</span><span class="c-pen">A definir</span></div></div>
    <div class="card"><h3>Maiores unidades</h3>${bars(t.uni, 8, 'uni')}</div>
  </div>
  <div class="card" style="margin-top:14px"><h3>Grupos do catálogo mais utilizados</h3>${Object.keys(t.grp).length ? bars(t.grp, 8, 'grp', 330) : '<div class="muted">Nenhum item com grupo informado ainda.</div>'}<div class="muted" style="font-size:12px;margin-top:8px">Soma o valor dos itens por grupo (serviços) ou classe (materiais), conforme você preenche. Clique para ver os itens.</div></div>`;
}
document.addEventListener('click', e => {
  const f = e.target.closest('[data-flt]'); if (!f || view !== 'painel') return;
  const k = f.dataset.flt, v = f.dataset.val;
  if (k === 'st') { F = { q: '', nat: '', uni: '', st: v, sort: 'valor', dir: -1 }; go('itens'); }
  else if (k === 'nat') { F = { q: '', nat: v, uni: '', st: '', sort: 'valor', dir: -1 }; go('itens'); }
  else if (k === 'uni') { F = { q: '', nat: '', uni: v, st: '', sort: 'valor', dir: -1 }; go('itens'); }
  else if (k === 'grp') { G = { grp: v.split(' · ')[0], mes: -1 }; go('pca'); }
  else if (k === 'mes') { G = { grp: '', mes: +v }; go('pca'); }
});

/* ---------------- lançamentos ---------------- */
function filtered() {
  const q = F.q.trim().toLowerCase();
  const a = ITEMS.filter(it => (!F.nat || it.natn === F.nat) && (!F.uni || it.unidade === F.uni) && (!F.st || it.st === F.st) &&
    (!q || (it.acao + ' ' + it.unidade + ' ' + it.acod + ' ' + it.fichas + ' ' + it.natn).toLowerCase().includes(q)));
  const k = F.sort;
  a.sort((x, y) => {
    let vx, vy;
    if (k === 'valor') { vx = x.valor; vy = y.valor; } else if (k === 'cob') { vx = cobertura(x); vy = cobertura(y); } else if (k === 'st') { vx = STATUS.indexOf(x.st); vy = STATUS.indexOf(y.st); }
    else return String(x[k] || '').localeCompare(String(y[k] || ''), 'pt-BR') * -F.dir;
    return (vx - vy) * F.dir;
  });
  return a;
}
const opts = (vals, c) => `<option value="">Todos</option>` + [...new Set(vals)].sort((a, b) => a.localeCompare(b, 'pt-BR')).map(v => `<option ${v === c ? 'selected' : ''}>${esc(v)}</option>`).join('');
function renderItens() {
  $('#view').innerHTML = `
  <div class="top"><div><h1>Lançamentos</h1><p>Edite, crie ou exclua lançamentos. Cada um pode ser desdobrado em itens com código do catálogo.</p></div>
   <button class="btn p" data-act="newitem">+ Novo lançamento</button></div>
  <div class="toolbar">
    <input type="search" id="fq" placeholder="Buscar ação, unidade ou ficha" value="${esc(F.q)}" aria-label="Buscar">
    <select id="fn" aria-label="Natureza">${opts(ITEMS.map(i => i.natn), F.nat)}</select>
    <select id="fu" aria-label="Unidade">${opts(ITEMS.map(i => i.unidade), F.uni)}</select>
    <select id="fs" aria-label="Status"><option value="">Todos</option>${STATUS.map(s => `<option ${s === F.st ? 'selected' : ''}>${s}</option>`).join('')}</select>
  </div>
  <div class="bulk" id="bulk"></div>
  <div class="tw"><table><thead><tr>
    <th class="ck"><input type="checkbox" id="ckall" aria-label="Selecionar todos os lançamentos da lista"></th><th data-s="pid">Id</th><th data-s="acao">Ação e unidade</th><th data-s="natn">Natureza</th><th class="r" data-s="valor">Valor ${F.sort === 'valor' ? (F.dir < 0 ? '↓' : '↑') : ''}</th><th data-s="cob">Itens</th><th data-s="st">Status</th><th class="r" aria-label="Ações"></th></tr></thead>
    <tbody id="tb"></tbody></table><div class="foot" id="tf"></div></div>`;
  fillRows();
}
function fillRows() {
  const a = filtered(), tb = $('#tb'); if (!tb) return;
  const vis = new Set(a.map(i => i.id)); for (const id of checked) if (!vis.has(id)) checked.delete(id); // só exclui o que está à vista
  tb.innerHTML = a.map(it => {
    const cov = cobertura(it), good = Math.abs(cov - 1) < .0005 && it.lin.length, nome = esc(it.acao || '(sem nome)');
    return `<tr data-id="${it.id}" class="${sel === it.id ? 'sel' : ''}"><td class="ck"><input type="checkbox" data-ck="${it.id}" ${checked.has(it.id) ? 'checked' : ''} aria-label="Selecionar ${nome}"></td><td class="mono muted">${it.pid ?? '—'}</td>
    <td><b>${esc(it.acao || '(sem nome)')}</b><div class="u">${esc(it.unidade)}${it.fichas ? ' · ficha ' + esc(it.fichas) : ''}</div></td>
    <td><span class="chip">${esc(it.nat)}</span><div class="u">${esc(it.natn)}</div></td>
    <td class="r num">${money(it.valor)}</td>
    <td><span class="num">${it.lin.length}</span><div class="cov ${good ? '' : 'bad'}"><i style="width:${Math.min(100, cov * 100)}%"></i></div></td>
    <td><span class="st ${SC[it.st]}">${it.st}</span></td>
    <td class="r"><button class="btn s d" data-del="${it.id}" aria-label="Excluir ${nome}">Excluir</button></td></tr>`;
  }).join('') || `<tr><td colspan="8" class="muted" style="padding:30px;text-align:center">Nenhum lançamento com esses filtros.</td></tr>`;
  $('#tf').innerHTML = `<span>${a.length} de ${ITEMS.length} lançamentos</span><b class="num">${money(a.reduce((s, i) => s + i.valor, 0))}</b>`;
  syncSel(a);
}
function syncSel(a = filtered()) {
  const all = $('#ckall'), bulk = $('#bulk'); if (!all || !bulk) return;
  const n = a.filter(i => checked.has(i.id)).length;
  all.checked = n > 0 && n === a.length; all.indeterminate = n > 0 && n < a.length;
  const tot = ITEMS.filter(i => checked.has(i.id)).reduce((s, i) => s + i.valor, 0);
  bulk.innerHTML = n ? `<span><b>${n}</b> ${n === 1 ? 'lançamento selecionado' : 'lançamentos selecionados'} · <b class="num">${money(tot)}</b></span>
    <button class="btn s d" data-act="delsel">Excluir selecionados</button><button class="btn s" data-act="clearsel">Limpar seleção</button>` : '';
}
async function delItems(ids) {
  const its = ids.map(find).filter(Boolean); if (!its.length) return;
  const tot = its.reduce((s, i) => s + i.valor, 0);
  const q = its.length === 1 ? `Excluir o lançamento "${its[0].acao || 'sem nome'}" (${money(its[0].valor)})?` : `Excluir ${its.length} lançamentos, somando ${money(tot)}?`;
  if (!confirm(q + '\n\nA exclusão vale para todos que usam o sistema. Logo depois aparece o botão Desfazer por alguns segundos.')) return;
  const pos = new Map(ITEMS.map((it, i) => [it.id, i])), gone = [], idsDel = its.map(i => i.id);
  let err = '';
  its.forEach(it => { clearTimeout(timers[it.id]); pending.delete(it.id); }); // um salvamento pendente recriaria o lançamento
  try {
    const j = await api(comAno("/api/items/excluir"), jsonOpt("POST", { ids: idsDel })); REV = j.rev;
    its.forEach(it => gone.push({ it, i: pos.get(it.id) })); ITEMS = ITEMS.filter(i => !idsDel.includes(i.id)); idsDel.forEach(id => checked.delete(id));
  } catch (e) { err = e.message; }
  if (sel && !find(sel)) closeDrawer();
  if (!pending.size) setSync('Salvo no servidor', true);
  refreshAll();
  const ok = gone.length, anoDel = ANO, undo = ok ? () => undelete(gone, anoDel) : null;
  toast(err ? `Não foi possível excluir: ${err}` : ok === 1 ? 'Lançamento excluído' : `${ok} lançamentos excluídos`, undo);
}
async function undelete(gone, ano = ANO) { // devolve na posição original (a ordem define a numeração do CSV)
  const lista = [...gone].sort((a, b) => a.i - b.i).filter(g => !find(g.it.id));
  try {
    const j = await api(comAno('/api/items/restaurar', ano), jsonOpt('POST', { itens: lista.map(g => ({ it: g.it, pos: g.i })) }));
    if (ano !== ANO) return toast('Lançamentos restaurados no exercício ' + ano);
    REV = j.rev; lista.forEach(({ it, i }) => ITEMS.splice(Math.min(i, ITEMS.length), 0, it));
    refreshAll(); toast(gone.length === 1 ? 'Lançamento restaurado' : `${gone.length} lançamentos restaurados`);
  } catch (e) { toast(`Não foi possível restaurar: ${e.message}. Use o backup, se tiver.`); }
}
function newItem() {
  const it = { id: 'n' + Date.now().toString(36), pid: null, tipo: 'custeio', unidade: '', acao: '', acod: '', nat: '3.3.90.30', natn: NAT['3.3.90.30'][0], cat: NAT['3.3.90.30'][1], valor: 0, fichas: '', q: '', sug: [], st: 'A definir', resp: '', lin: [] };
  ITEMS.unshift(it); save(it); renderNav(); renderItens(); openDrawer(it.id);
  setTimeout(() => $('#h-acao')?.focus(), 250);
}

/* ---------------- gaveta ---------------- */
const drawer = $('#drawer'), veil = $('#veil');
function openDrawer(id) { sel = id; drawer.classList.add('open'); veil.classList.add('open'); drawDrawer(); $$('#tb tr').forEach(r => r.classList.toggle('sel', r.dataset.id === id)); }
function closeDrawer() { sel = null; drawer.classList.remove('open'); veil.classList.remove('open'); $$('#tb tr.sel').forEach(r => r.classList.remove('sel')); }
veil.addEventListener('click', closeDrawer);
addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#dlg').classList.contains('open')) { if (EXS.length) $('#dlg').classList.remove('open'); } else if ($('#picker').classList.contains('open')) closePicker(); else closeDrawer(); } });
const emptyLine = it => ({ d: it.acao || '', t: it.cat === 'Material' ? 'CATMAT' : 'CATSER', cod: '', cd: '', grp: '', gn: '', pdm: '', pdmn: '', un: '', q: 1, vu: 0, dt: '', cp: '', ok: false, api: false });
function lineCard(l, i, it = find(sel)) {
  const mat = l.t === 'CATMAT';
  const badge = l.api ? '<span class="badge-api">conferido na API</span>' : l.cod && codeOf(l.cod) ? '<span class="badge-api">código conhecido</span>' : l.cod ? '<span class="badge-bad" data-vf>não conferido</span>' : '';
  return `<div class="lc" data-i="${i}"><div class="hd"><span>Item ${i + 1} ${badge}</span><span><button class="btn s" data-act="pick" data-i="${i}">Buscar no catálogo</button> <button class="btn s d" data-act="rmline" data-i="${i}">Remover</button></span></div>
  <div class="f">
   <div class="w6"><label>Descrição do que será contratado</label><input class="in" data-f="d" value="${esc(l.d)}"></div>
   <div><label>Catálogo</label><select class="in" data-f="t"><option ${!mat ? 'selected' : ''}>CATSER</option><option ${mat ? 'selected' : ''}>CATMAT</option></select></div>
   <div><label>Código do item</label><input class="in mono" data-f="cod" inputmode="numeric" value="${esc(l.cod)}" placeholder="ex.: 14672"></div>
   <div><label>Unid. fornecimento</label><input class="in" data-f="un" value="${esc(l.un)}" placeholder="un, kg, mês"></div>
   <div class="w6"><label>Descrição no catálogo</label><input class="in" data-f="cd" value="${esc(l.cd)}"></div>
   <div><label>${mat ? 'Cód. classe' : 'Cód. grupo'}</label><input class="in mono" data-f="grp" value="${esc(l.grp)}"></div>
   <div class="w4"><label>${mat ? 'Nome da classe' : 'Nome do grupo'}</label><input class="in" data-f="gn" value="${esc(l.gn)}"></div>
   ${mat ? `<div><label>Cód. PDM</label><input class="in mono" data-f="pdm" value="${esc(l.pdm)}"></div><div class="w4"><label>Nome do PDM</label><input class="in" data-f="pdmn" value="${esc(l.pdmn)}"></div>` : ''}
   <div><label>Quantidade</label><input class="in num" data-f="q" type="number" min="0" step="any" value="${l.q}"></div>
   <div><label>Valor unitário (R$)</label><input class="in num" data-f="vu" type="number" min="0" step="any" value="${l.vu}"></div>
   <div><label>Data desejada</label><input class="in" data-f="dt" type="date" value="${esc(l.dt)}"></div>
   <div class="w3"><label>Categoria PNCP</label><select class="in" data-f="cp">${catOpts(it, l)}</select></div>
   <div class="w3"><label>Total do item</label><b class="num" data-tot>${money((+l.q || 0) * (+l.vu || 0))}</b></div>
   <div class="w6"><label>Conferência manual</label><label style="text-transform:none;letter-spacing:0;font-size:13px;color:var(--text);display:flex;gap:8px;align-items:center;margin:0"><input type="checkbox" data-f="ok" ${l.ok ? 'checked' : ''}> Conferi o código no catálogo</label></div>
  </div><div class="pnh" data-pn>${pnHint(it, l)}</div></div>`;
}
function catOpts(it, l) {
  const auto = PNCP.categoriaAuto(it, l);
  return `<option value="">Automática: ${auto ? esc(PNCP.catNome(auto)) : 'escolha uma'}</option>` + PNCP.CATEGORIAS.map(c => `<option value="${c.id}" ${+l.cp === c.id ? 'selected' : ''}>${c.id} · ${esc(c.nome)}</option>`).join('');
}
function pnHint(it, l) {
  const r = PNCP.checkItem(it, l, ANO);
  const rev = r.alerta.length ? `<div class="muted">Revisar: ${esc(r.alerta.join('; '))}</div>` : '';
  return (r.falta.length ? `<div><b class="bad">Falta para o PNCP:</b> ${esc(r.falta.join(', '))}</div>` : '<div><b class="ok">Campos obrigatórios do PNCP preenchidos</b></div>') + rev;
}
function drawDrawer() {
  const it = find(sel); if (!it) return;
  const sugs = (it.sug || []).map(codeOf).filter(Boolean);
  drawer.innerHTML = `<div class="dh"><div><div class="muted mono" style="font-size:12px">${it.pid ? 'Id ' + it.pid + ' · ' : ''}${esc(it.acod || 'sem código de ação')}</div><h2>${esc(it.acao || 'Novo lançamento')}</h2></div>
    <button class="btn s" data-act="close">Fechar</button></div>
   <div class="db">
    <div class="box"><label style="margin-bottom:10px">Dados do lançamento</label><div class="f">
      <div class="w6"><label>Ação</label><input class="in" id="h-acao" data-h="acao" value="${esc(it.acao)}"></div>
      <div class="w4"><label>Unidade</label><input class="in" data-h="unidade" list="dl-uni" value="${esc(it.unidade)}"></div>
      <div><label>Valor orçado (R$)</label><input class="in num" data-h="valor" type="number" min="0" step="any" value="${it.valor}"></div>
      <div class="w3"><label>Natureza</label><select class="in" data-h="nat">${Object.entries(NAT).map(([k, v]) => `<option value="${k}" ${k === it.nat ? 'selected' : ''}>${k} · ${v[0]}</option>`).join('')}</select></div>
      <div><label>Ação orç.</label><input class="in mono" data-h="acod" value="${esc(it.acod)}"></div>
      <div><label>Fichas</label><input class="in" data-h="fichas" value="${esc(it.fichas)}"></div>
    </div><datalist id="dl-uni">${[...new Set(ITEMS.map(i => i.unidade))].map(u => `<option value="${esc(u)}">`).join('')}</datalist></div>
    ${it.q ? `<div class="box q"><label>O que o setor precisa definir</label><div>${esc(it.q)}</div>${sugs.length ? `<div class="sugs">${sugs.map(s => `<button class="btn s" data-act="usesug" data-cod="${s.cod}">Usar ${s.cod} · ${esc(s.cd.slice(0, 34))}</button>`).join('')}</div>` : ''}</div>` : ''}
    <div class="f"><div class="w4"><label>Resposta do setor</label><textarea class="in" id="resp" placeholder="Anote o que o setor informou">${esc(it.resp)}</textarea></div>
     <div><label>Status</label><select class="in" id="st">${STATUS.map(s => `<option ${s === it.st ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div>
    <div class="box"><div class="recon" id="recon"></div></div>
    <div id="lines" style="display:grid;gap:12px">${it.lin.map((l, i) => lineCard(l, i, it)).join('')}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn p" data-act="addline">+ Adicionar item</button><button class="btn" data-act="fill">Ajustar último item ao valor</button><button class="btn s d" data-act="delitem" style="margin-left:auto">Excluir lançamento</button></div>
   </div>`;
  recon();
}
function recon() {
  const it = find(sel); if (!it) return; const s = soma(it.lin), d = it.valor - s, ok = Math.abs(d) < .005 && it.lin.length;
  const r = $('#recon'); if (r) r.innerHTML = `<span>Soma dos itens <b>${money(s)}</b> de <b>${money(it.valor)}</b></span><span class="${ok ? 'ok' : 'bad'}">${ok ? 'Valor fechado' : (d > 0 ? 'Faltam ' : 'Excede em ') + money(Math.abs(d))}</span>`;
}
function changed(it, redrawAll) { save(it); renderNav(); if (view === 'itens') fillRows(); if (view === 'painel') renderPainel(); if (view === 'pca') renderPCA(); if (redrawAll) drawDrawer(); }
const actions = {
  close: closeDrawer, newitem: newItem,
  addline() { const it = find(sel); it.lin.push(emptyLine(it)); changed(it, true); },
  rmline(b) { const it = find(sel); it.lin.splice(+b.dataset.i, 1); changed(it, true); },
  fill() { const it = find(sel); if (!it.lin.length) return; const last = it.lin[it.lin.length - 1]; const rest = it.valor - soma(it.lin.slice(0, -1)); last.vu = +(rest / (+last.q || 1)).toFixed(4); changed(it, true); },
  usesug(b) {
    const it = find(sel), k = codeOf(b.dataset.cod); const l = { ...emptyLine(it), t: k.t, cod: k.cod, cd: k.cd, grp: k.grp, gn: k.gn };
    if (it.lin.length && !it.lin[0].cod) it.lin[0] = { ...it.lin[0], ...l, d: it.lin[0].d || it.acao }; else it.lin.push(l);
    const idx = it.lin.findIndex(x => x.cod == k.cod); changed(it, true); lookupCode(it, idx);
  },
  delitem() { return delItems([sel]); },
  delsel() { return delItems(filtered().filter(i => checked.has(i.id)).map(i => i.id)); },
  clearsel() { checked.clear(); fillRows(); },
  pick(b) { openPicker(+b.dataset.i); },
  copycsv() { copyText(csvText()); }, dlcsv() { download(`PCA_${ANO}_Tapirai_987171.csv`, '\ufeff' + csvText(), 'text/csv;charset=utf-8'); },
  backup() { download(`pca${ANO}-backup-` + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify({ items: ITEMS }, null, 1), 'application/json'); },
  restore() { $('#restore-file').click(); },
  clearflt() { G = { grp: '', mes: -1 }; renderPCA(); },
  copycod(b) { copyText(b.dataset.cod); }
};
drawer.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) actions[b.dataset.act]?.(b); });
drawer.addEventListener('input', e => {
  const it = find(sel); if (!it) return; const t = e.target;
  if (t.dataset.h) {
    const f = t.dataset.h; it[f] = f === 'valor' ? +t.value || 0 : t.value;
    if (f === 'nat') { it.natn = NAT[t.value][0]; it.cat = NAT[t.value][1]; recon(); return changed(it, true); }
    if (f === 'acao') $('.dh h2', drawer).textContent = t.value || 'Novo lançamento';
    recon(); changed(it, false); return;
  }
  if (t.id === 'resp') { it.resp = t.value; save(it); return; }
  if (t.id === 'st') { it.st = t.value; changed(it, false); return; }
  const card = t.closest('.lc'); if (!card || !t.dataset.f) return; const i = +card.dataset.i, f = t.dataset.f, l = it.lin[i];
  l[f] = t.type === 'checkbox' ? t.checked : f === 'cp' ? (t.value ? +t.value : '') : (['q', 'vu'].includes(f) ? (t.value === '' ? 0 : +t.value) : t.value);
  if (f === 'cod') { l.api = false; const k = codeOf(l.cod); if (k) { Object.assign(l, { t: k.t, cd: k.cd, grp: k.grp, gn: k.gn }); for (const ff of ['t', 'cd', 'grp', 'gn']) { const el = $(`[data-f="${ff}"]`, card); if (el) el.value = l[ff]; } } clearTimeout(lookupCode.t); lookupCode.t = setTimeout(() => lookupCode(it, i), 600); }
  if (['q', 'vu'].includes(f)) $('[data-tot]', card).textContent = money((+l.q || 0) * (+l.vu || 0));
  if (f === 't') { changed(it, true); return; }
  const h = $('[data-pn]', card); if (h) h.innerHTML = pnHint(it, l);
  recon(); changed(it, false);
});
async function lookupCode(it, i) {
  const l = it.lin[i]; if (!l || !String(l.cod).replace(/\D/g, '')) return; const cod = l.cod;
  try {
    const r = await api(`/api/catalogo/codigo?tipo=${l.t}&codigo=${encodeURIComponent(cod)}`);
    if (l.cod !== cod) return;
    applyCatalog(l, l.t === 'CATMAT'
      ? { cod: r.codigo, cd: r.descricao, grp: r.classe, gn: r.nomeClasse, pdm: r.pdm, pdmn: r.nomePdm }
      : { cod: r.codigo, cd: r.descricao, grp: r.grupo, gn: r.nomeGrupo });
    l.ok = r.ativo; l.api = true; changed(it, true); if (!r.ativo) toast('Atenção: este código está inativo no catálogo');
  } catch (e) { const el = $(`.lc[data-i="${i}"] .hd span`); if (el && !/conferido/.test(el.textContent)) el.insertAdjacentHTML('beforeend', ` <span class="badge-bad">${esc(/não encontrado/i.test(e.message) ? e.message : 'API indisponível')}</span>`); }
}
const applyCatalog = (l, o) => Object.assign(l, { cod: o.cod, cd: o.cd, grp: o.grp, gn: o.gn, pdm: o.pdm ?? '', pdmn: o.pdmn ?? '' });

/* ---------------- busca no catálogo (API) ---------------- */
const picker = $('#picker'); let P = null;
function openPicker(i) {
  const it = find(sel); P = { it, i, t: it.lin[i].t, step: 'q', q: '', pdm: null, res: [], total: 0, loading: false, err: '' };
  picker.classList.add('open'); drawPicker(); setTimeout(() => $('#pq')?.focus(), 50);
}
function closePicker() { picker.classList.remove('open'); P = null; }
async function runSearch() {
  if (!P) return; const my = P; my.loading = true; my.err = ''; drawPickerList();
  try {
    const q = encodeURIComponent(my.q);
    const j = my.t === 'CATSER' ? await api(`/api/catalogo/servico?q=${q}`) : my.pdm ? await api(`/api/catalogo/material?pdm=${my.pdm.codigoPdm}&q=${q}`) : await api(`/api/catalogo/pdm?q=${q}`);
    if (P !== my) return; my.res = j.resultado; my.total = j.total;
  } catch (e) { if (P !== my) return; my.err = e.message; my.res = []; }
  my.loading = false; drawPickerList();
}
function drawPicker() {
  const mat = P.t === 'CATMAT';
  picker.innerHTML = `<div class="pk"><header><div><b style="font:700 17px var(--f-display)">Buscar no catálogo do compras.gov.br</b><div class="muted" style="font-size:12px">Os dados vêm da API oficial. O primeiro uso monta uma cópia local e pode levar alguns minutos.</div></div><button class="btn s" data-pk="close">Fechar</button></header>
  <div class="body"><div class="tabs"><button data-pk="tab" data-t="CATSER" aria-pressed="${!mat}">Serviço (CATSER)</button><button data-pk="tab" data-t="CATMAT" aria-pressed="${mat}">Material (CATMAT)</button></div>
  ${mat && P.pdm ? `<div class="box q"><label>PDM escolhido</label><b>${P.pdm.codigoPdm} · ${esc(P.pdm.nomePdm)}</b><div class="muted" style="font-size:12px">Classe ${P.pdm.codigoClasse} · ${esc(P.pdm.nomeClasse)}</div><div class="sugs"><button class="btn s" data-pk="usepdm">Usar só o PDM e a classe (sem item)</button><button class="btn s" data-pk="backpdm">Trocar PDM</button></div></div>` : ''}
  <input class="in" id="pq" type="search" placeholder="${mat ? (P.pdm ? 'Filtrar itens do PDM por descrição' : 'Nome do PDM (ex.: cadeira, papel, medicamento)') : 'Nome do serviço (ex.: limpeza, transporte, iluminação)'}" value="${esc(P.q)}">
  <div id="pk-list" style="display:grid;gap:8px"></div></div></div>`;
  drawPickerList(); if (!P.res.length && !P.loading && !P.err) runSearch();
}
function drawPickerList() {
  const el = $('#pk-list'); if (!el || !P) return;
  if (P.loading) { el.innerHTML = '<div class="muted">Buscando…</div>'; return; }
  if (P.err) { el.innerHTML = `<div class="box" style="border-color:var(--warn)"><b class="bad">Não foi possível consultar o catálogo.</b><div class="muted">${esc(P.err)}</div><div class="muted">Confira a internet do computador do servidor. Você pode continuar digitando o código manualmente.</div></div>`; return; }
  const mat = P.t === 'CATMAT';
  el.innerHTML = (P.res.length ? `<div class="muted" style="font-size:12px">${P.total} resultado(s)${P.total > P.res.length ? ', mostrando os ' + P.res.length + ' primeiros. Refine a busca.' : ''}</div>` : '<div class="muted">Nenhum resultado.</div>') +
    P.res.map((x, n) => mat && !P.pdm
      ? `<div class="res"><b class="mono" style="color:var(--accent)">${x.codigoPdm}</b><div>${esc(x.nomePdm)}<small>Classe ${x.codigoClasse} · ${esc(x.nomeClasse)}</small></div><button class="btn s" data-pk="pdm" data-n="${n}">Ver itens</button></div>`
      : mat ? `<div class="res"><b class="mono" style="color:var(--accent)">${x.codigoItem}</b><div>${esc(x.descricaoItem)}</div><button class="btn s p" data-pk="item" data-n="${n}">Usar</button></div>`
        : `<div class="res"><b class="mono" style="color:var(--accent)">${x.codigoServico}</b><div>${esc(x.nomeServico)}<small>Grupo ${x.codigoGrupo} · ${esc(x.nomeGrupo)}</small></div><button class="btn s p" data-pk="serv" data-n="${n}">Usar</button></div>`).join('');
}
picker.addEventListener('input', e => { if (e.target.id === 'pq' && P) { P.q = e.target.value; clearTimeout(runSearch.t); runSearch.t = setTimeout(runSearch, GAS ? 600 : 350); } });
picker.addEventListener('click', e => {
  if (e.target === picker) return closePicker();
  const b = e.target.closest('[data-pk]'); if (!b || !P) return; const k = b.dataset.pk, n = +b.dataset.n;
  if (k === 'close') return closePicker();
  if (k === 'tab') { P.t = b.dataset.t; P.pdm = null; P.q = ''; P.res = []; return drawPicker(); }
  if (k === 'pdm') { P.pdm = P.res[n]; P.q = ''; P.res = []; return drawPicker(); }
  if (k === 'backpdm') { P.pdm = null; P.q = ''; P.res = []; return drawPicker(); }
  const l = P.it.lin[P.i];
  if (k === 'usepdm') applyCatalog(l, { cod: '', cd: P.pdm.nomePdm, grp: P.pdm.codigoClasse, gn: P.pdm.nomeClasse, pdm: P.pdm.codigoPdm, pdmn: P.pdm.nomePdm }), Object.assign(l, { t: 'CATMAT', ok: false, api: false });
  if (k === 'item') { const x = P.res[n]; applyCatalog(l, { cod: x.codigoItem, cd: x.descricaoItem, grp: x.codigoClasse, gn: x.nomeClasse, pdm: x.codigoPdm, pdmn: x.nomePdm }); Object.assign(l, { t: 'CATMAT', ok: true, api: true }); }
  if (k === 'serv') { const x = P.res[n]; applyCatalog(l, { cod: x.codigoServico, cd: x.nomeServico, grp: x.codigoGrupo, gn: x.nomeGrupo }); Object.assign(l, { t: 'CATSER', ok: true, api: true }); }
  const it = P.it; closePicker(); changed(it, true); toast('Código aplicado ao item');
});

/* ---------------- consolidado e exportação ---------------- */
const HEAD = ['Unidade Responsável', 'UASG', 'Id do item no PCA', 'Categoria do Item', 'Identificador da Futura Contratação', 'Nome da Futura Contratação', 'Catálogo Utilizado', 'Classificação do Catálogo', 'Código da Classificação Superior (Classe/Grupo)', 'Nome da Classificação Superior (Classe/Grupo)', 'Código do PDM do Item', 'Nome do PDM do Item', 'Código do Item', 'Descrição do Item', 'Unidade de Fornecimento', 'Quantidade Estimada', 'Valor Unitário Estimado (R$)', 'Valor Total Estimado (R$)', 'Valor orçamentário estimado para o exercício (R$)', 'Data Desejada'];
const f4 = n => (+n || 0).toFixed(4).replace('.', ',');
const brDate = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
function exportRows() {
  const rows = []; let n = 0;
  ITEMS.forEach(it => {
    if (onlyDef && it.st !== 'Definido') return;
    it.lin.forEach(l => {
      if (G.grp && String(l.grp) !== G.grp) return;
      if (G.mes >= 0 && (!l.dt || +l.dt.slice(5, 7) - 1 !== G.mes)) return;
      n++; rows.push({ n, it, l });
    });
  });
  return rows;
}
function csvText() {
  const q = s => { s = String(s ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const out = [HEAD.join(';')];
  exportRows().forEach(({ n, it, l }) => {
    const tot = (+l.q || 0) * (+l.vu || 0), mat = l.t === 'CATMAT';
    const cat = PNCP.catNome(PNCP.categoria(it, l));
    out.push([it.tipo === 'obra' ? 'PREFEITURA MUNICIPAL DE TAPIRAI' : String(it.unidade).toUpperCase(), 987171, n, cat, `987171-${it.pid ?? it.id}/${ANO}`, it.acao, 'Catálogo do Compras.gov.br', mat ? 'Material' : 'Serviço', l.grp, l.gn, l.pdm, l.pdmn, l.cod, l.cd || l.d, l.un || '-', f4(l.q), f4(l.vu), f4(tot), f4(tot), brDate(l.dt)].map(q).join(';'));
  });
  return out.join('\r\n');
}
function renderPCA() {
  const rows = exportRows(), all = ITEMS.flatMap(it => it.lin.map(l => ({ it, l })));
  const semCod = all.filter(x => !x.l.cod).length, semData = all.filter(x => !x.l.dt).length, naoVal = all.filter(x => x.l.cod && !x.l.ok).length;
  const desv = ITEMS.filter(it => it.lin.length && Math.abs(soma(it.lin) - it.valor) >= .005).length, semItens = ITEMS.filter(it => !it.lin.length).length;
  const al = (n, t) => `<div class="al ${n ? '' : 'z'}"><b>${n}</b><span>${t}</span></div>`;
  const tot = rows.reduce((s, r) => s + (+r.l.q || 0) * (+r.l.vu || 0), 0);
  const chips = [G.grp ? `Grupo/classe ${G.grp}` : '', G.mes >= 0 ? `Mês ${MESES[G.mes]}` : ''].filter(Boolean);
  $('#view').innerHTML = `
  <div class="top"><div><h1>PCA consolidado</h1><p>Itens no layout do TCE-SP, prontos para exportar.</p></div>
   <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="backup">Backup (JSON)</button><button class="btn" data-act="restore">Restaurar backup</button><button class="btn" data-act="copycsv">Copiar CSV</button><button class="btn p" data-act="dlcsv">Baixar CSV</button><input type="file" id="restore-file" accept=".json" hidden></div></div>
  <div class="alerts">
    ${al(semItens, 'lançamentos ainda sem nenhum item (não entram no CSV)')}
    ${al(desv, 'lançamentos em que a soma dos itens difere do valor orçado')}
    ${al(semCod, 'itens sem código do catálogo')}
    ${al(naoVal, 'itens com código ainda não conferido')}
    ${al(semData, 'itens sem data desejada')}
  </div>
  ${pncpCard()}
  ${chips.length ? `<div class="chips">${chips.map(c => `<span class="fchip">${esc(c)}</span>`).join('')}<button class="btn s" data-act="clearflt">Limpar filtro</button></div>` : ''}
  <div class="toolbar"><label style="display:flex;gap:8px;align-items:center;margin:0;text-transform:none;letter-spacing:0;font-size:13px;color:var(--text)"><input type="checkbox" id="onlydef" ${onlyDef ? 'checked' : ''}> Só lançamentos com status Definido</label>
   <span class="muted">${rows.length} linhas · <b class="num" style="color:var(--text)">${money(tot)}</b></span></div>
  <div class="tw"><table><thead><tr><th>Id</th><th>Contratação</th><th>Categoria</th><th>Código</th><th>Descrição do catálogo</th><th class="r">Qtd</th><th class="r">Total</th><th>Data</th></tr></thead><tbody>
  ${rows.map(({ n, it, l }) => `<tr style="cursor:default"><td class="mono muted">${n}</td><td>${esc(it.acao)}<div class="u">${esc(it.unidade)}</div></td><td>${esc(PNCP.catNome(PNCP.categoria(it, l)) || '—')}</td><td class="mono ${l.ok ? 'ok' : l.cod ? 'bad' : 'muted'}">${esc(l.cod || '—')}</td><td>${esc(l.cd || l.d)}</td><td class="r num">${l.q}</td><td class="r num">${money((+l.q || 0) * (+l.vu || 0))}</td><td class="num">${esc(brDate(l.dt) || '—')}</td></tr>`).join('') || '<tr><td colspan="8" class="muted" style="padding:30px;text-align:center">Nenhum item para mostrar.</td></tr>'}
  </tbody></table></div>
  <div class="card" style="margin-top:14px"><h3>Prévia do CSV</h3><pre class="csv" id="csvp"></pre></div>`;
  $('#csvp').textContent = csvText().split('\r\n').slice(0, 8).join('\n');
}
/* ---------------- quadro "Pronto para o PNCP?" ---------------- */
const PF_SIT = { pend: 'Pendente', alerta: 'Pronto, com alertas', decidir: 'Decidir se entra no PCA', sem: 'Sem itens', pronto: 'Pronto' };
const semParen = s => s.replace(/\s*\(.*\)/, '');
function pncpCard() {
  const c = PNCP.conferir(ITEMS, ANO), t = c.tot;
  const cnt = { pend: t.pend, alerta: t.comAlerta, decidir: t.decidir, sem: t.semItens, pronto: t.prontos - t.comAlerta };
  if (!PF.campo && !cnt[PF.sit]) PF.sit = Object.keys(cnt).find(k => cnt[k]) || 'pend';
  const k = (key, txt) => `<button class="pk-k ${key}" data-pf="${key}" aria-pressed="${!PF.campo && PF.sit === key}"><b class="num">${cnt[key]}</b><span>${txt}</span></button>`;
  const chips = (m, cls) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([nome, n]) => `<button class="pchip ${cls}" data-pc="${esc(nome)}" aria-pressed="${PF.campo === nome}">${n} · ${esc(nome)}</button>`).join('');
  const rows = c.rows.filter(r => PF.campo ? [...r.falta, ...r.alerta].some(x => semParen(x) === PF.campo) : r.sit === PF_SIT[PF.sit]);
  const LIM = 60, pct = t.valor ? (t.valorPronto / t.valor * 100).toFixed(1).replace('.', ',') : '0';
  return `<div class="card pncp"><div class="pn-top"><div><h3 style="margin:0">Pronto para o PNCP?</h3>
    <div class="muted" style="font-size:12px;margin-top:4px">${t.prontos} de ${t.linhas} itens têm os campos obrigatórios da API do PNCP (${pct}% do valor do plano). Confere todos os lançamentos, qualquer status.</div></div>
    <button class="btn s" data-act="dlpncp">Baixar pendências (CSV)</button></div>
   <div class="pn-k">${k('pend', 'itens faltando campo obrigatório')}${k('alerta', 'itens prontos, com alertas')}${k('pronto', 'itens prontos, sem alertas')}${k('decidir', 'lançamentos a decidir se entram')}${k('sem', 'lançamentos sem itens')}</div>
   ${Object.keys(c.porCampo).length || Object.keys(c.porAlerta).length ? `<div class="pn-chips">${chips(c.porCampo, 'falta')}${chips(c.porAlerta, 'alerta')}</div>` : ''}
   <div class="pn-list">${rows.slice(0, LIM).map(r => `<button class="pn-row" data-open="${esc(r.id)}" title="Abrir o lançamento para corrigir">
     <span class="mono muted">${r.pid !== '' ? esc(r.pid) : '—'}${r.n ? ' · item ' + r.n : ''}</span>
     <span><b>${esc(r.acao || '(sem nome)')}</b> <span class="muted">· ${esc(r.uni)}</span>
       ${r.sit === 'Sem itens' || r.sit === 'Decidir se entra no PCA' ? `<span class="pn-d">${esc(r.q || 'Lançamento sem itens: abra e adicione os itens.')}</span>` : ''}
       ${r.falta.length && r.n ? `<span class="pn-d bad">Falta: ${esc(r.falta.join(', '))}</span>` : ''}
       ${r.alerta.length ? `<span class="pn-d muted">Revisar: ${esc(r.alerta.join('; '))}</span>` : ''}</span>
     <span class="num">${money(r.valor)}</span></button>`).join('') || '<div class="muted" style="padding:12px">Nada nesta lista.</div>'}
   ${rows.length > LIM ? `<div class="muted" style="padding:8px 4px;font-size:12px">Mostrando ${LIM} de ${rows.length}, os de maior valor. A lista completa está no CSV.</div>` : ''}</div></div>`;
}
actions.dlpncp = () => download(`conferencia-pncp-${ANO}.csv`, '\ufeff' + PNCP.csv(PNCP.conferir(ITEMS, ANO).rows), 'text/csv;charset=utf-8');

function toast(t, undo) { // com undo, mostra o botão Desfazer por 12 s (pausa com o mouse em cima)
  const m = $('#msg'); m.textContent = t; toast.undo = undo || null; toast.ms = undo ? 12000 : 3200;
  if (undo) { const b = document.createElement('button'); b.className = 'btn s'; b.dataset.undo = ''; b.textContent = 'Desfazer'; m.append(' ', b); }
  m.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(hideToast, toast.ms);
}
function hideToast() { $('#msg').style.display = 'none'; toast.undo = null; }
$('#msg').addEventListener('mouseenter', () => { if (toast.undo) clearTimeout(toast.t); });
$('#msg').addEventListener('mouseleave', () => { if (toast.undo) { clearTimeout(toast.t); toast.t = setTimeout(hideToast, 4000); } });
$('#msg').addEventListener('click', e => { if (!e.target.closest('[data-undo]') || !toast.undo) return; const f = toast.undo; clearTimeout(toast.t); hideToast(); f(); });
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return toast('Copiado'); } catch (e) { /* no Apps Script a área de transferência pode estar bloqueada */ }
  const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.append(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove();
  toast(ok ? 'Copiado' : 'Não foi possível copiar');
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
document.addEventListener('change', async e => {
  if (e.target.id === 'onlydef') { onlyDef = e.target.checked; renderPCA(); }
  if (e.target.id === 'restore-file') {
    try { const j0 = JSON.parse(await e.target.files[0].text()), j = Array.isArray(j0) ? { items: j0 } : j0; if (!Array.isArray(j.items)) throw new Error('arquivo sem "items"'); if (!confirm(`Substituir os ${ITEMS.length} lançamentos do exercício ${ANO} por ${j.items.length} do backup?`)) return; const r = await api(comAno('/api/state'), jsonOpt('PUT', { items: j.items })); REV = r.rev; ITEMS = j.items; refreshAll(); toast('Backup restaurado'); } catch (err) { toast('Backup inválido: ' + err.message); }
  }
});

/* ---------------- catálogo (atalhos) ---------------- */
function renderCatalogo() {
  const gs = {}; CODES.forEach(c => (gs[c.grp] ??= { gn: c.gn, l: [] }).l.push(c));
  const use = {}; ITEMS.forEach(it => it.lin.forEach(l => { if (l.cod) use[l.cod] = (use[l.cod] || 0) + 1; }));
  $('#view').innerHTML = `<div class="top"><div><h1>Catálogo</h1><p>Para buscar um código, abra um lançamento e use "Buscar no catálogo" no item. Abaixo, atalhos já conferidos.</p></div>
   <a class="btn p" href="https://catalogo.compras.gov.br/cnbs-web/busca" target="_blank" rel="noopener" style="text-decoration:none">Abrir catálogo oficial</a></div>
   <div class="card" style="margin-bottom:14px"><h3>Situação da API</h3><div id="apistat" class="muted">Consultando…</div></div>
   ${Object.entries(gs).map(([g, o]) => `<div class="tw" style="margin-bottom:14px"><div class="foot" style="border-bottom:1px solid var(--line);background:var(--panel2);justify-content:flex-start;gap:12px;align-items:baseline"><span class="mono" style="color:var(--accent)">Grupo ${g}</span><b style="color:var(--text)">${esc(o.gn)}</b></div>
   ${o.l.map(c => `<div class="cat-row"><span class="mono" style="color:var(--accent)">${c.cod}</span><span>${esc(c.cd)}</span><span class="muted g" style="font-size:12px">${use[c.cod] ? use[c.cod] + ' item(ns)' : 'não usado ainda'}</span><button class="btn s" data-act="copycod" data-cod="${c.cod}">Copiar</button></div>`).join('')}</div>`).join('')}`;
  api('/api/catalogo/status').then(s => { const f = x => x.pronto ? `pronto (${x.total} registros)` : x.montando ? 'montando cópia local…' : x.erro ? 'erro: ' + esc(x.erro) : 'ainda não baixado (baixa na primeira busca)'; const el = $('#apistat'); if (el) el.innerHTML = `Fonte: ${esc(s.api)}<br>Serviços: ${f(s.servico)}<br>Materiais (PDM): ${f(s.pdm)}`; }).catch(() => { const el = $('#apistat'); if (el) el.textContent = 'Servidor indisponível'; });
}

/* ---------------- eventos gerais ---------------- */
$('#main').addEventListener('input', e => { if (e.target.id === 'fq') { F.q = e.target.value; fillRows(); } });
$('#main').addEventListener('change', e => {
  const t = e.target, m = { fn: 'nat', fu: 'uni', fs: 'st' }[t.id]; if (m) { F[m] = t.value; fillRows(); return; }
  if (t.dataset.ck) { t.checked ? checked.add(t.dataset.ck) : checked.delete(t.dataset.ck); syncSel(); return; }
  if (t.id === 'ckall') { filtered().forEach(i => t.checked ? checked.add(i.id) : checked.delete(i.id)); fillRows(); }
});
$('#main').addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
  const th = e.target.closest('th[data-s]'); if (th) { const k = th.dataset.s; if (F.sort === k) F.dir *= -1; else { F.sort = k; F.dir = k === 'valor' || k === 'cob' ? -1 : 1; } return renderItens(); }
  const b = e.target.closest('[data-act]'); if (b) return actions[b.dataset.act]?.(b);
  const del = e.target.closest('[data-del]'); if (del) return delItems([del.dataset.del]);
  const pf = e.target.closest('[data-pf]'); if (pf) { PF = { sit: pf.dataset.pf, campo: '' }; return renderPCA(); }
  const pc = e.target.closest('[data-pc]'); if (pc) { PF = { sit: PF.sit, campo: PF.campo === pc.dataset.pc ? '' : pc.dataset.pc }; return renderPCA(); }
  const op = e.target.closest('[data-open]'); if (op) return openDrawer(op.dataset.open);
  const ck = e.target.closest('.ck'); if (ck) { if (e.target.tagName !== 'INPUT') ck.querySelector('input')?.click(); return; } // clicar na célula marca, sem abrir a gaveta
  const tr = e.target.closest('tr[data-id]'); if (tr) openDrawer(tr.dataset.id);
});
function refreshAll(keepDrawer) {
  renderNav();
  if (view === 'painel') renderPainel(); else if (view === 'itens') renderItens(); else if (view === 'pca') renderPCA(); else renderCatalogo();
  if (sel && view === 'itens') { if (find(sel)) { if (!keepDrawer || !drawer.contains(document.activeElement)) drawDrawer(); } else closeDrawer(); }
}
/* ---------------- exercícios ---------------- */
function renderExer() {
  $('#exer').innerHTML = `<label for="exsel">Exercício</label><select id="exsel" class="in">${EXS.map(e => `<option value="${e.ano}" ${e.ano === ANO ? 'selected' : ''}>${e.ano}</option>`).join('')}<option value="novo">+ Novo exercício…</option></select>
    <div class="eu" title="${esc(EU.email || '')}">${EU.local ? 'Uso local, sem login' : 'Conectado: ' + esc(EU.email || '')}</div>`;
  $('#tag-ano').textContent = ANO ? 'PCA ' + ANO : 'PCA';
  document.title = 'Mesa do PCA' + (ANO ? ' ' + ANO : '');
}
async function loadExs() { const r = await api('/api/exercicios'); EXS = r.lista; return r; }
async function trocarAno(ano) {
  if (pending.size) { toast('Aguarde salvar as alterações antes de trocar de exercício'); return renderExer(); }
  ANO = ano; guardar('pca-ano', ano); REV = 0;
  closeDrawer(); closePicker(); checked.clear(); PF = { sit: '', campo: '' }; G = { grp: '', mes: -1 };
  renderExer(); $('#view').innerHTML = '<div class="muted">Carregando…</div>';
  await load(true); setSync('Salvo no servidor', true);
}
$('#exer').addEventListener('change', e => {
  if (e.target.id !== 'exsel') return;
  if (e.target.value === 'novo') { renderExer(); return abrirNovoExercicio(); }
  trocarAno(+e.target.value).catch(err => toast('Erro: ' + err.message));
});
const dlg = $('#dlg');
function abrirNovoExercicio() {
  const prox = EXS.length ? Math.max(...EXS.map(e => e.ano)) + 1 : new Date().getFullYear() + 1;
  dlg.innerHTML = `<div class="pk" style="width:min(460px,100%)"><header><b style="font:700 17px var(--f-display)">Novo exercício</b>${EXS.length ? '<button class="btn s" data-dg="close">Cancelar</button>' : ''}</header>
    <div class="body"><div><label for="dg-ano">Ano</label><input class="in" id="dg-ano" type="number" min="2000" max="2100" value="${prox}" style="width:140px"></div>
    <label class="opt"><input type="radio" name="dg-mod" value="" checked> Começar vazio</label>
    ${EXS.length ? `<label class="opt"><input type="radio" name="dg-mod" value="copia"> Importar os lançamentos de <select class="in" id="dg-de">${EXS.map(e => `<option ${e.ano === ANO ? 'selected' : ''}>${e.ano}</option>`).join('')}</select></label>
    <div class="muted" style="font-size:12px">A importação copia os lançamentos e itens como estão; depois é só ajustar. Também é possível trazer um arquivo em "Restaurar backup".</div>` : '<div class="muted" style="font-size:12px">Nenhum exercício ainda. Crie o primeiro; para trazer os dados atuais use depois "Restaurar backup" na tela PCA consolidado.</div>'}
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn p" data-dg="criar">Criar exercício</button></div></div></div>`;
  dlg.classList.add('open'); setTimeout(() => $('#dg-ano')?.focus(), 50);
}
dlg.addEventListener('click', async e => {
  const b = e.target.closest('[data-dg]'); if (!b) return;
  if (b.dataset.dg === 'close') return dlg.classList.remove('open');
  const ano = +$('#dg-ano').value, copia = $('input[name="dg-mod"]:checked')?.value === 'copia';
  b.disabled = true; b.textContent = 'Criando…';
  try {
    const r = await api('/api/exercicios', jsonOpt('POST', { ano, copiarDe: copia ? +$('#dg-de').value : null }));
    dlg.classList.remove('open'); await loadExs(); await trocarAno(ano);
    toast(`Exercício ${ano} criado` + (copia ? ` com ${r.importados} lançamentos importados` : ''));
  } catch (err) { b.disabled = false; b.textContent = 'Criar exercício'; toast('Erro: ' + err.message); }
});

async function iniciar() {
  EU = await api('/api/eu').catch(() => ({}));
  const r = await loadExs(), salvo = +lembrar('pca-ano');
  ANO = EXS.some(e => e.ano === salvo) ? salvo : r.padrao;
  renderExer();
  if (!ANO) { $('#view').innerHTML = '<div class="card"><b>Nenhum exercício criado.</b><p class="muted">Crie o primeiro exercício para começar.</p></div>'; return abrirNovoExercicio(); }
  await load(true); setSync('Salvo no servidor', true);
}
iniciar().catch(e => { $('#view').innerHTML = `<div class="card"><b>Não foi possível carregar os dados.</b><p class="muted">${GAS ? 'Recarregue a página. Se continuar, confira se o seu e-mail está na aba Usuários da planilha.' : 'Abra o aplicativo pelo servidor (npm start) e acesse http://localhost:3000.'} ${esc(e.message)}</p></div>`; });
