'use strict';
/*
 * Imitação dos serviços do Google Apps Script usados pelo apps-script/Code.gs, para testar sem a conta Google.
 * Imita também os limites que costumam derrubar scripts de verdade: intervalo fora da grade, célula com mais
 * de 50.000 caracteres, apagar todas as linhas livres de uma aba, valor acima de 100 KB no CacheService,
 * texto começando com "=" virando fórmula e número em texto virando número.
 * Cada chamada (doGet, rpc, configurar) roda num contexto novo, como uma execução do Apps Script.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const mockApi = require('./mock-api');
const DIR = path.join(__dirname, '..', 'apps-script');
const API = 'https://dadosabertos.compras.gov.br';

class Planilha {
  constructor(nome) { this.nome = nome; this.cel = []; this.maxR = 1000; this.maxC = 26; this.congeladas = 0; this.oculta = false; this.formatos = {}; }
  getName() { return this.nome; }
  getMaxRows() { return this.maxR; }
  getMaxColumns() { return this.maxC; }
  getLastRow() { for (let r = this.cel.length - 1; r >= 0; r--) if ((this.cel[r] || []).some(v => v !== '' && v != null)) return r + 1; return 0; }
  getLastColumn() { let m = 0; this.cel.forEach(l => (l || []).forEach((v, c) => { if (v !== '' && v != null) m = Math.max(m, c + 1); })); return m; }
  getRange(r, c, nr = 1, nc = 1) {
    if (r < 1 || c < 1 || nr < 1 || nc < 1 || r + nr - 1 > this.maxR || c + nc - 1 > this.maxC) throw new Error(`Os limites do intervalo estão fora da página (${r},${c},${nr},${nc} em ${this.maxR}x${this.maxC}).`);
    return new Intervalo(this, r, c, nr, nc);
  }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  insertRowBefore(r) { if (r < 1 || r > this.maxR) throw new Error('linha inválida'); this.cel.splice(r - 1, 0, []); this.maxR++; }
  insertRowsAfter(r, n) { this.cel.splice(r, 0, ...Array.from({ length: n }, () => [])); this.maxR += n; }
  insertColumnsAfter(c, n) { this.maxC += n; }
  deleteRow(r) { this.deleteRows(r, 1); }
  deleteRows(r, n) {
    if (r < 1 || r + n - 1 > this.maxR) throw new Error('linhas fora da página');
    if (this.maxR - n <= this.congeladas) throw new Error('Não é possível excluir todas as linhas não congeladas da página.');
    this.cel.splice(r - 1, n); this.maxR -= n;
  }
  setFrozenRows(n) { this.congeladas = n; }
  hideSheet() { this.oculta = true; return this; }
  protect() { const p = { setDescription: () => p, setWarningOnly: () => p }; return p; }
}
class Intervalo {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  _get(f) { const out = []; for (let i = 0; i < this.nr; i++) { const l = []; for (let j = 0; j < this.nc; j++) { const v = (this.sh.cel[this.r - 1 + i] || [])[this.c - 1 + j]; l.push(f(v == null ? '' : v)); } out.push(l); } return out; }
  getValues() { return this._get(v => v); }
  getDisplayValues() { return this._get(v => String(v)); }
  getValue() { return this.getValues()[0][0]; }
  setValue(v) { return this.setValues([[v]]); }
  setValues(m) {
    if (!Array.isArray(m) || m.length !== this.nr || m.some(l => !Array.isArray(l) || l.length !== this.nc)) throw new Error(`O número de linhas/colunas dos dados não corresponde ao intervalo (${this.nr}x${this.nc}).`);
    m.forEach((l, i) => l.forEach((v, j) => {
      const col = this.c + j, texto = this.sh.formatos[col] === '@';
      if (typeof v === 'string') {
        if (v.length > 50000) throw new Error('Sua entrada contém mais do que o máximo de 50.000 caracteres em uma única célula.');
        if (v.charAt(0) === "'") v = v.slice(1);
        else if (v.charAt(0) === '=') throw new Error('fórmula inesperada: ' + v.slice(0, 30));
        else if (!texto && /^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
      }
      const r = this.r - 1 + i; (this.sh.cel[r] ||= [])[col - 1] = v;
    }));
    return this;
  }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) { const l = this.sh.cel[this.r - 1 + i]; if (l) l[this.c - 1 + j] = ''; } return this; }
  setFontWeight() { return this; }
  setNumberFormat(f) { for (let j = 0; j < this.nc; j++) this.sh.formatos[this.c + j] = f; return this; }
}
class Pasta {
  constructor(id, nome) { this.id = id; this.nome = nome; this.abas = [new Planilha('Página1')]; }
  getId() { return this.id; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
  getSheets() { return this.abas.slice(); }
  getSheetByName(n) { return this.abas.find(a => a.nome === n) || null; }
  insertSheet(n) { if (this.getSheetByName(n)) throw new Error('Já existe uma página com o nome ' + n); const a = new Planilha(n); this.abas.push(a); return a; }
  deleteSheet(a) { if (this.abas.length < 2) throw new Error('não pode excluir a única página'); this.abas = this.abas.filter(x => x !== a); }
}
const bytes = buf => Array.from(buf, b => (b > 127 ? b - 256 : b)); // o Apps Script usa bytes com sinal
const blob = (dados, tipo) => {
  const buf = Buffer.isBuffer(dados) ? dados : Array.isArray(dados) ? Buffer.from(dados.map(b => b & 255)) : Buffer.from(String(dados), 'utf8');
  return { buf, tipo, getBytes: () => bytes(buf), getDataAsString: () => buf.toString('utf8'), setContentType(t) { this.tipo = t; return this; } };
};

function criar() {
  const G = { pastas: new Map(), props: new Map(), cache: new Map(), usuario: '', dono: 'licitacoes@tapirai.sp.gov.br', fetches: 0, log: [] };
  const servicos = {
    SpreadsheetApp: {
      create(nome) { const id = 'planilha' + (G.pastas.size + 1); const p = new Pasta(id, nome); G.pastas.set(id, p); return p; },
      openById(id) { const p = G.pastas.get(id); if (!p) throw new Error('Planilha não encontrada: ' + id); return p; },
      getActiveSpreadsheet: () => null
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (G.props.has(k) ? G.props.get(k) : null), setProperty(k, v) { G.props.set(k, String(v)); return this; }, deleteProperty(k) { G.props.delete(k); return this; } }) },
    CacheService: {
      getScriptCache: () => ({
        get: k => (G.cache.has(k) ? G.cache.get(k) : null),
        getAll: ks => Object.fromEntries(ks.filter(k => G.cache.has(k)).map(k => [k, G.cache.get(k)])),
        put(k, v) { if (Buffer.byteLength(String(v)) > 100 * 1024) throw new Error('Argumento grande demais: value'); G.cache.set(k, String(v)); },
        putAll(o) { Object.entries(o).forEach(([k, v]) => this.put(k, v)); },
        remove: k => G.cache.delete(k)
      })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => G.usuario }), getEffectiveUser: () => ({ getEmail: () => G.dono }) },
    UrlFetchApp: {
      fetch(url) {
        G.fetches++;
        if (!url.startsWith(API)) throw new Error('endereço inesperado: ' + url);
        const corpo = mockApi.respond(url.slice(API.length));
        return { getResponseCode: () => (corpo ? 200 : 404), getContentText: () => JSON.stringify(corpo || {}) };
      },
      fetchAll(reqs) { return reqs.map(r => this.fetch(r.url, r)); }
    },
    Utilities: {
      sleep() {},
      formatDate: (d, tz, f) => d.toISOString().replace('T', ' ').slice(0, 19),
      newBlob: (d, t) => blob(d, t),
      gzip: b => blob(zlib.gzipSync(b.buf), 'application/x-gzip'),
      ungzip: b => blob(zlib.gunzipSync(b.buf)),
      base64Encode: bs => Buffer.from(bs.map(b => b & 255)).toString('base64'),
      base64Decode: s => bytes(Buffer.from(s, 'base64'))
    },
    Logger: { log: m => G.log.push(String(m)) },
    HtmlService: {
      createHtmlOutput: html => saida(String(html)),
      createHtmlOutputFromFile: nome => saida(fs.readFileSync(path.join(DIR, nome + '.html'), 'utf8')),
      createTemplateFromFile: nome => ({ evaluate() { return saida(fs.readFileSync(path.join(DIR, nome + '.html'), 'utf8').replace(/<\?!=\s*include\('(\w+)'\)\s*\?>/g, (m, n) => G.ctx.include(n))); } })
    }
  };
  function saida(html) { const o = { titulo: '', metas: [], getContent: () => html, setTitle(t) { o.titulo = t; return o; }, getTitle: () => o.titulo, addMetaTag(n, c) { o.metas.push([n, c]); return o; } }; return o; }

  const codigo = ['Catalogo.gs', 'Dados.gs', 'Code.gs'].map(f => new vm.Script(fs.readFileSync(path.join(DIR, f), 'utf8'), { filename: f }));
  function execucao() { // contexto novo, como cada execução do Apps Script
    const ctx = vm.createContext({ ...servicos, console });
    codigo.forEach(s => s.runInContext(ctx));
    G.ctx = ctx; return ctx;
  }
  return {
    G,
    como(email) { G.usuario = email; return this; },
    chamar: (fn, ...args) => execucao()[fn](...args),
    rpc(metodo, url, corpo) { const r = JSON.parse(execucao().rpc(metodo, url, corpo === undefined ? null : JSON.stringify(corpo))); return [r.s, r.b]; },
    pasta: () => G.pastas.get(G.props.get('PLANILHA_ID'))
  };
}
module.exports = { criar, API };
