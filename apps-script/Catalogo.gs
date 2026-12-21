/* ARQUIVO GERADO por tools/build-apps-script.js a partir de lib/catalogo.js. Não edite aqui: edite lib/catalogo.js e rode "npm run build-apps-script". */
/*
 * Busca no catálogo do compras.gov.br: funções puras, usadas pelo servidor local (server.js)
 * e pelo Apps Script (copiado para apps-script/Catalogo.gs por tools/build-apps-script.js).
 * Quem baixa os dados da API é cada servidor; aqui só se filtra, ordena e monta as respostas.
 */
(function (root) {
  'use strict';
  const API = 'https://dadosabertos.compras.gov.br';
  const LIMITE = 50;
  const ROTAS = {
    pdm: { path: '/modulo-material/3_consultarPdmMaterial', params: { statusPdm: 'true' } },
    servico: { path: '/modulo-servico/6_consultarItemServico', params: { statusServico: 'true' } },
    material: { path: '/modulo-material/4_consultarItemMaterial' }
  };

  const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const tokens = q => norm(q).split(/\s+/).filter(Boolean);
  const matches = (hay, toks) => { const h = norm(hay); return toks.every(t => h.includes(t)); };
  // Ordena pelo nome: igual à busca > contém todas as palavras > começa pela primeira palavra > ordem alfabética.
  // Sem isso, "cadeira escritorio" trazia antes as cadeiras cuja CLASSE é "mobiliário para escritório".
  const rank = (name, toks) => { const n = norm(name); return (n === toks.join(' ') ? 4 : 0) + (toks.every(t => n.includes(t)) ? 2 : 0) + (n.startsWith(toks[0] || '~') ? 1 : 0); };
  const byRank = (toks, key) => (a, b) => rank(b[key], toks) - rank(a[key], toks) || String(a[key]).localeCompare(String(b[key]));

  /* Formas enxutas guardadas em cache. */
  const slimPdm = x => ({ codigoPdm: x.codigoPdm, nomePdm: x.nomePdm, codigoClasse: x.codigoClasse, nomeClasse: x.nomeClasse, codigoGrupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo });
  const slimServico = x => ({ codigoServico: x.codigoServico, nomeServico: x.nomeServico, codigoGrupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo, codigoClasse: x.codigoClasse, nomeClasse: x.nomeClasse });
  const slimMaterial = x => ({ codigoItem: x.codigoItem, descricaoItem: x.descricaoItem, codigoPdm: x.codigoPdm, nomePdm: x.nomePdm, codigoClasse: x.codigoClasse, nomeClasse: x.nomeClasse, codigoGrupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo });

  /* Endereço de uma página da API (sem depender de URLSearchParams, que o Apps Script não tem). */
  function pagina(rota, extra, p, tamanho) {
    const r = ROTAS[rota], params = Object.assign({ pagina: p, tamanhoPagina: tamanho || 500 }, r.params || {}, extra || {});
    return r.path + '?' + Object.keys(params).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
  }

  function buscarPdm(all, q) {
    const toks = tokens(q);
    const r = all.filter(x => matches(`${x.nomePdm} ${x.nomeClasse} ${x.nomeGrupo} ${x.codigoPdm} ${x.codigoClasse}`, toks)).sort(byRank(toks, 'nomePdm'));
    return { total: r.length, resultado: r.slice(0, LIMITE) };
  }
  function buscarServico(all, q) {
    const toks = tokens(q);
    const r = all.filter(x => matches(`${x.nomeServico} ${x.nomeGrupo} ${x.codigoServico} ${x.codigoGrupo}`, toks)).sort(byRank(toks, 'nomeServico'));
    return { total: r.length, resultado: r.slice(0, LIMITE) };
  }
  function filtrarMaterial(rows, q) {
    const toks = tokens(q);
    const r = rows.filter(x => matches(`${x.descricaoItem} ${x.codigoItem}`, toks));
    return { total: r.length, resultado: r.slice(0, LIMITE) };
  }
  /* Resposta da consulta por código (CATMAT/CATSER) a partir do primeiro resultado da API. */
  function porCodigo(tipo, x) {
    if (!x) return null;
    if (tipo === 'CATMAT') return { tipo, codigo: x.codigoItem, descricao: x.descricaoItem, ativo: x.statusItem !== false, pdm: x.codigoPdm, nomePdm: x.nomePdm, classe: x.codigoClasse, nomeClasse: x.nomeClasse, grupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo };
    return { tipo: 'CATSER', codigo: x.codigoServico, descricao: x.nomeServico, ativo: x.statusServico !== false, grupo: x.codigoGrupo, nomeGrupo: x.nomeGrupo };
  }
  const urlCodigo = (tipo, cod) => tipo === 'CATMAT'
    ? `/modulo-material/4_consultarItemMaterial?pagina=1&tamanhoPagina=10&codigoItem=${cod}`
    : `/modulo-servico/6_consultarItemServico?pagina=1&tamanhoPagina=10&codigoServico=${cod}`;

  const api = { API, LIMITE, ROTAS, norm, tokens, matches, rank, byRank, slimPdm, slimServico, slimMaterial, pagina, buscarPdm, buscarServico, filtrarMaterial, porCodigo, urlCodigo };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.Catalogo = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
