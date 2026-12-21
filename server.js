'use strict';
/*
 * Mesa do PCA - servidor local (Node 18+, sem dependências). A versão para a web roda no Google Apps Script
 * (pasta apps-script/); este servidor serve para uso local e para testar tudo sem a conta Google.
 *  - serve a pasta public/
 *  - guarda cada exercício em data/pca-<ano>.json (todos que abrem o app veem os mesmos dados)
 *  - consulta a API do catálogo (dadosabertos.compras.gov.br) e guarda cache em data/
 * Variáveis: PORT (3000), CATALOGO_URL (troca a API, útil em testes).
 * As rotas de dados ficam em lib/dados.js e a busca no catálogo em lib/catalogo.js (as mesmas do Apps Script).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const Dados = require('./lib/dados');
const Cat = require('./lib/catalogo');

const PORT = Number(process.env.PORT) || 3000;
const API = process.env.CATALOGO_URL || Cat.API;
const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const PUB = path.join(ROOT, 'public');
const SEED_FILE = path.join(DATA, 'seed.json');
const LEGADO = path.join(DATA, 'state.json'); // formato antigo, de um exercício só
const TTL = 30 * 24 * 3600 * 1000;
const fileOf = ano => path.join(DATA, `pca-${ano}.json`);

/* ---------------- armazém em arquivos (um por exercício) ---------------- */
const mem = new Map(); // ano -> {rev, items}
function gravar(ano) {
  const tmp = fileOf(ano) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(mem.get(ano)));
  fs.renameSync(tmp, fileOf(ano));
}
function carregar() {
  for (const f of fs.readdirSync(DATA)) {
    const m = f.match(/^pca-(\d{4})\.json$/);
    if (m) mem.set(+m[1], JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')));
  }
  if (mem.size) return;
  // primeira execução: migra o state.json antigo (era o PCA 2027) ou começa pelo seed
  const legado = fs.existsSync(LEGADO) ? JSON.parse(fs.readFileSync(LEGADO, 'utf8')) : null;
  mem.set(2027, legado && Array.isArray(legado.items) ? { rev: legado.rev || 1, items: legado.items } : { rev: 1, items: JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')) });
  gravar(2027);
  if (legado) fs.renameSync(LEGADO, LEGADO + '.migrado');
}
const bump = ano => { const e = mem.get(ano); e.rev++; gravar(ano); return e.rev; };
const store = {
  exercicios: () => [...mem.entries()].map(([ano, e]) => ({ ano, rev: e.rev })),
  estado: ano => mem.get(ano),
  rev: ano => mem.get(ano).rev,
  criarExercicio(ano, items) { mem.set(ano, { rev: 1, items }); gravar(ano); return 1; },
  salvar(ano, it, pos) {
    const a = mem.get(ano).items, i = a.findIndex(x => x.id === it.id);
    if (i >= 0) a[i] = it; else if (pos !== null && pos < a.length) a.splice(pos, 0, it); else a.push(it);
    return bump(ano);
  },
  excluir(ano, ids) { const e = mem.get(ano); e.items = e.items.filter(x => !ids.includes(x.id)); return bump(ano); },
  restaurar(ano, lista) {
    const a = mem.get(ano).items;
    for (const { it, pos } of lista) if (!a.some(x => x.id === it.id)) { if (Number.isInteger(pos) && pos >= 0 && pos < a.length) a.splice(pos, 0, it); else a.push(it); }
    return bump(ano);
  },
  substituir(ano, items) { mem.get(ano).items = items; return bump(ano); },
  log(ano, acao, id, resumo, quem) {
    fs.appendFileSync(path.join(DATA, 'historico.jsonl'), JSON.stringify({ em: new Date().toISOString(), quem, ano, acao, id, resumo }) + '\n');
  }
};
const USUARIO = { email: 'uso local', nome: 'Uso local (sem login)', local: true };

/* ---------------- catálogo ---------------- */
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
async function fetchAll(rota, extra, maxPages = 60) {
  const out = [];
  for (let p = 1; p <= maxPages; p++) {
    const j = await cget(Cat.pagina(rota, extra, p));
    out.push(...(j.resultado || []));
    if (!j.paginasRestantes || !(j.resultado || []).length) break;
  }
  return out;
}

const caches = {
  pdm: { file: 'cache-pdm.json', items: null, building: null, at: 0, err: null, build: async () => (await fetchAll('pdm')).map(Cat.slimPdm) },
  servico: { file: 'cache-servicos.json', items: null, building: null, at: 0, err: null, build: async () => (await fetchAll('servico')).map(Cat.slimServico) }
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
  const rows = (await fetchAll('material', { codigoPdm: pdm, statusItem: 'true' }, 40)).map(Cat.slimMaterial);
  itemCache.set(pdm, rows);
  if (itemCache.size > 200) itemCache.delete(itemCache.keys().next().value);
  return rows;
}

async function catalogo(pathname, q, res) {
  const st = c => ({ pronto: !!c.items, total: c.items ? c.items.length : 0, montando: !!c.building, erro: c.err });
  if (pathname === '/api/catalogo/status') return send(res, 200, { api: API, pdm: st(caches.pdm), servico: st(caches.servico) });
  if (pathname === '/api/catalogo/pdm') return send(res, 200, Cat.buscarPdm(await ensure('pdm'), q.get('q')));
  if (pathname === '/api/catalogo/servico') return send(res, 200, Cat.buscarServico(await ensure('servico'), q.get('q')));
  if (pathname === '/api/catalogo/material') {
    const pdm = q.get('pdm'); if (!pdm) return send(res, 400, { erro: 'Informe pdm' });
    return send(res, 200, Cat.filtrarMaterial(await materialItems(pdm), q.get('q')));
  }
  if (pathname === '/api/catalogo/codigo') {
    const tipo = q.get('tipo') === 'CATMAT' ? 'CATMAT' : 'CATSER', cod = String(q.get('codigo') || '').replace(/\D/g, '');
    if (!cod) return send(res, 400, { erro: 'Informe codigo' });
    const x = Cat.porCodigo(tipo, ((await cget(Cat.urlCodigo(tipo, cod))).resultado || [])[0]);
    return x ? send(res, 200, x) : send(res, 404, { erro: `Código não encontrado no ${tipo}` });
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
    let b = ''; req.on('data', c => { b += c; if (b.length > 5e6) { no(new Error('corpo grande demais')); req.destroy(); } });
    req.on('end', () => { try { ok(b ? JSON.parse(b) : null); } catch (e) { no(e); } });
  });
}
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'); const p = decodeURIComponent(u.pathname);
    if (p.startsWith('/api/catalogo/')) {
      try { return await catalogo(p, u.searchParams, res); }
      catch (e) { return send(res, 502, { erro: 'Não foi possível consultar o catálogo: ' + e.message }); }
    }
    if (p.startsWith('/api/')) {
      const corpo = ['PUT', 'POST'].includes(req.method) ? await readBody(req) : null;
      const r = Dados.rota(req.method, req.url, corpo, { store, usuario: USUARIO });
      return send(res, r.s, r.b);
    }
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
carregar();
server.listen(PORT, () => console.log(`Mesa do PCA em http://localhost:${PORT}  (dados em data/pca-<ano>.json)`));
