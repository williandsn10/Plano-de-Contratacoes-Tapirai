'use strict';
/*
 * Mesa do PCA 2027 - servidor local (Node 18+, sem dependências).
 *  - serve a pasta public/
 *  - guarda os lançamentos em data/state.json (todos que abrem o app veem os mesmos dados)
 *  - consulta a API do catálogo (dadosabertos.compras.gov.br) e guarda cache em data/
 * Variáveis: PORT (3000), CATALOGO_URL (troca a API, útil em testes).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const API = process.env.CATALOGO_URL || 'https://dadosabertos.compras.gov.br';
const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const PUB = path.join(ROOT, 'public');
const STATE_FILE = path.join(DATA, 'state.json');
const SEED_FILE = path.join(DATA, 'seed.json');
const TTL = 30 * 24 * 3600 * 1000;

/* ---------------- estado dos lançamentos ---------------- */
let state;
function loadState() {
  try { state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch (e) { state = { rev: 1, items: JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')) }; saveState(); }
}
function saveState() {
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, STATE_FILE);
}

/* ---------------- catálogo ---------------- */
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokens = q => norm(q).split(/\s+/).filter(Boolean);
const matches = (hay, toks) => { const h = norm(hay); return toks.every(t => h.includes(t)); };
// Ordena pelo nome: igual à busca > contém todas as palavras > começa pela primeira palavra > ordem alfabética.
// Sem isso, "cadeira escritorio" trazia antes as cadeiras cuja CLASSE é "mobiliário para escritório".
const rank = (name, toks) => { const n = norm(name); return (n === toks.join(' ') ? 4 : 0) + (toks.every(t => n.includes(t)) ? 2 : 0) + (n.startsWith(toks[0] || '~') ? 1 : 0); };
const byRank = (toks, key) => (a, b) => rank(b[key], toks) - rank(a[key], toks) || String(a[key]).localeCompare(String(b[key]));

async function cget(pathAndQuery) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 45000);
      const r = await fetch(API + pathAndQuery, { headers: { accept: 'application/json' }, signal: ctl.signal });
      clearTimeout(timer);
      if (!r.ok) throw new Error('API do catálogo respondeu ' + r.status);
      return await r.json();
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 600 * (i + 1))); }
  }
  throw last;
}
async function fetchAll(base, params, maxPages = 60) {
  const out = [];
  for (let p = 1; p <= maxPages; p++) {
    const qs = new URLSearchParams({ pagina: p, tamanhoPagina: 500, ...params });
    const j = await cget(`${base}?${qs}`);
    out.push(...(j.resultado || []));
    if (!j.paginasRestantes || !(j.resultado || []).length) break;
  }
  return out;
}

const caches = {
  pdm: { file: 'cache-pdm.json', items: null, building: null, at: 0, err: null,
    build: async () => (await fetchAll('/modulo-material/3_consultarPdmMaterial', { statusPdm: 'true' }))
      .map(x => ({ codigoPdm: x.codigoPdm, nomePdm: x.nomePdm, codigoClasse: x.codigoClasse, nomeClasse: x.nomeClasse, codigoGrupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo })) },
  servico: { file: 'cache-servicos.json', items: null, building: null, at: 0, err: null,
    build: async () => (await fetchAll('/modulo-servico/6_consultarItemServico', { statusServico: 'true' }))
      .map(x => ({ codigoServico: x.codigoServico, nomeServico: x.nomeServico, codigoGrupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo, codigoClasse: x.codigoClasse, nomeClasse: x.nomeClasse })) }
};
async function ensure(name) {
  const c = caches[name];
  if (c.items && Date.now() - c.at < TTL) return c.items;
  const f = path.join(DATA, c.file);
  if (!c.items) {
    try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); c.items = j.items; c.at = j.at; } catch (e) { /* sem cache */ }
    if (c.items && Date.now() - c.at < TTL) return c.items;
  }
  if (!c.building) {
    c.building = c.build().then(items => {
      if (!items.length) throw new Error('A API devolveu lista vazia');
      c.items = items; c.at = Date.now(); c.err = null;
      fs.writeFileSync(f, JSON.stringify({ at: c.at, items }));
      return items;
    }).catch(e => { c.err = e.message; if (c.items) return c.items; throw e; }).finally(() => { c.building = null; });
  }
  return c.building;
}
const itemCache = new Map(); // codigoPdm -> itens

async function materialItems(pdm) {
  if (itemCache.has(pdm)) return itemCache.get(pdm);
  const rows = (await fetchAll('/modulo-material/4_consultarItemMaterial', { codigoPdm: pdm, statusItem: 'true' }, 40))
    .map(x => ({ codigoItem: x.codigoItem, descricaoItem: x.descricaoItem, codigoPdm: x.codigoPdm, nomePdm: x.nomePdm, codigoClasse: x.codigoClasse, nomeClasse: x.nomeClasse, codigoGrupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo }));
  itemCache.set(pdm, rows);
  if (itemCache.size > 200) itemCache.delete(itemCache.keys().next().value);
  return rows;
}

async function catalogo(pathname, q, res) {
  const lim = 50;
  if (pathname === '/api/catalogo/status') {
    return send(res, 200, { api: API, pdm: { pronto: !!caches.pdm.items, total: caches.pdm.items?.length ?? 0, montando: !!caches.pdm.building, erro: caches.pdm.err },
      servico: { pronto: !!caches.servico.items, total: caches.servico.items?.length ?? 0, montando: !!caches.servico.building, erro: caches.servico.err } });
  }
  if (pathname === '/api/catalogo/pdm') {
    const toks = tokens(q.get('q'));
    const all = await ensure('pdm');
    const r = all.filter(x => matches(`${x.nomePdm} ${x.nomeClasse} ${x.nomeGrupo} ${x.codigoPdm} ${x.codigoClasse}`, toks));
    r.sort(byRank(toks, 'nomePdm'));
    return send(res, 200, { total: r.length, resultado: r.slice(0, lim) });
  }
  if (pathname === '/api/catalogo/material') {
    const pdm = q.get('pdm'); if (!pdm) return send(res, 400, { erro: 'Informe pdm' });
    const toks = tokens(q.get('q'));
    const r = (await materialItems(pdm)).filter(x => matches(`${x.descricaoItem} ${x.codigoItem}`, toks));
    return send(res, 200, { total: r.length, resultado: r.slice(0, lim) });
  }
  if (pathname === '/api/catalogo/servico') {
    const toks = tokens(q.get('q'));
    const all = await ensure('servico');
    const r = all.filter(x => matches(`${x.nomeServico} ${x.nomeGrupo} ${x.codigoServico} ${x.codigoGrupo}`, toks));
    r.sort(byRank(toks, 'nomeServico'));
    return send(res, 200, { total: r.length, resultado: r.slice(0, lim) });
  }
  if (pathname === '/api/catalogo/codigo') {
    const tipo = q.get('tipo'), cod = String(q.get('codigo') || '').replace(/\D/g, '');
    if (!cod) return send(res, 400, { erro: 'Informe codigo' });
    if (tipo === 'CATMAT') {
      const j = await cget(`/modulo-material/4_consultarItemMaterial?pagina=1&tamanhoPagina=10&codigoItem=${cod}`);
      const x = (j.resultado || [])[0];
      if (!x) return send(res, 404, { erro: 'Código não encontrado no CATMAT' });
      return send(res, 200, { tipo, codigo: x.codigoItem, descricao: x.descricaoItem, ativo: x.statusItem !== false, pdm: x.codigoPdm, nomePdm: x.nomePdm, classe: x.codigoClasse, nomeClasse: x.nomeClasse, grupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo });
    }
    const j = await cget(`/modulo-servico/6_consultarItemServico?pagina=1&tamanhoPagina=10&codigoServico=${cod}`);
    const x = (j.resultado || [])[0];
    if (!x) return send(res, 404, { erro: 'Código não encontrado no CATSER' });
    return send(res, 200, { tipo: 'CATSER', codigo: x.codigoServico, descricao: x.nomeServico, ativo: x.statusServico !== false, grupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo });
  }
  return send(res, 404, { erro: 'Rota inexistente' });
}

/* ---------------- http ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };
function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((ok, no) => {
    let b = ''; req.on('data', c => { b += c; if (b.length > 2e6) { no(new Error('corpo grande demais')); req.destroy(); } });
    req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { no(e); } });
  });
}
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'); const p = decodeURIComponent(u.pathname);
    if (p === '/api/state' && req.method === 'GET') return send(res, 200, state);
    let m = p.match(/^\/api\/items\/([\w-]+)$/);
    if (m && req.method === 'PUT') {
      const it = await readBody(req);
      if (!it || typeof it !== 'object' || it.id !== m[1]) return send(res, 400, { erro: 'Corpo inválido' });
      const i = state.items.findIndex(x => x.id === it.id);
      const pos = Number(u.searchParams.get('pos')); // ?pos=N recoloca um lançamento excluído no lugar original (Desfazer)
      if (i >= 0) state.items[i] = it; else if (Number.isInteger(pos) && pos >= 0 && pos < state.items.length) state.items.splice(pos, 0, it); else state.items.push(it);
      state.rev++; saveState(); return send(res, 200, { rev: state.rev });
    }
    if (m && req.method === 'DELETE') {
      state.items = state.items.filter(x => x.id !== m[1]); state.rev++; saveState(); return send(res, 200, { rev: state.rev });
    }
    if (p === '/api/state' && req.method === 'PUT') { // restaurar backup
      const b = await readBody(req);
      if (!Array.isArray(b.items)) return send(res, 400, { erro: 'Backup inválido' });
      state = { rev: state.rev + 1, items: b.items }; saveState(); return send(res, 200, { rev: state.rev });
    }
    if (p.startsWith('/api/catalogo/')) {
      try { return await catalogo(p, u.searchParams, res); }
      catch (e) { return send(res, 502, { erro: 'Não foi possível consultar o catálogo: ' + e.message }); }
    }
    if (p.startsWith('/api/')) return send(res, 404, { erro: 'Rota inexistente' });
    const rel = p === '/' ? 'index.html' : p.slice(1);
    const f = path.normalize(path.join(PUB, rel));
    if (!f.startsWith(PUB + path.sep) && f !== PUB) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('Não encontrado'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(buf);
    });
  } catch (e) { send(res, 500, { erro: e.message }); }
});
loadState();
server.listen(PORT, () => console.log(`Mesa do PCA em http://localhost:${PORT}  (dados em data/state.json)`));
