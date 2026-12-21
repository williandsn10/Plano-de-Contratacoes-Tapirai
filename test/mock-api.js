'use strict';
/* API falsa do catálogo, com o mesmo formato da real, para testar sem internet. */
const http = require('http');
const PDM = [
  { codigoGrupo: 71, nomeGrupo: 'MOBILIÁRIOS', codigoClasse: 7110, nomeClasse: 'MOBILIÁRIO PARA ESCRITÓRIO', codigoPdm: 313, nomePdm: 'CADEIRA ESCRITÓRIO', statusPdm: true },
  { codigoGrupo: 71, nomeGrupo: 'MOBILIÁRIOS', codigoClasse: 7110, nomeClasse: 'MOBILIÁRIO PARA ESCRITÓRIO', codigoPdm: 314, nomePdm: 'CADEIRA DESENHISTA', statusPdm: true },
  { codigoGrupo: 71, nomeGrupo: 'MOBILIÁRIOS', codigoClasse: 7110, nomeClasse: 'MOBILIÁRIO PARA ESCRITÓRIO', codigoPdm: 310, nomePdm: 'ARQUIVO ESCRITÓRIO', statusPdm: true }
];
const ITEMS = [
  { codigoItem: 206504, codigoGrupo: 71, nomeGrupo: 'MOBILIÁRIOS', codigoClasse: 7110, nomeClasse: 'MOBILIÁRIO PARA ESCRITÓRIO', codigoPdm: 313, nomePdm: 'CADEIRA ESCRITÓRIO', descricaoItem: 'CADEIRA ESCRITÓRIO, ESTRUTURA TUBO AÇO, ASSENTO COURO, GIRATÓRIA', statusItem: true },
  { codigoItem: 243756, codigoGrupo: 71, nomeGrupo: 'MOBILIÁRIOS', codigoClasse: 7110, nomeClasse: 'MOBILIÁRIO PARA ESCRITÓRIO', codigoPdm: 313, nomePdm: 'CADEIRA ESCRITÓRIO', descricaoItem: 'CADEIRA ESCRITÓRIO, ASSENTO LÃ, BASE FIXA', statusItem: true }
];
const SERV = [
  { codigoSecao: 8, codigoDivisao: 85, codigoGrupo: 853, nomeGrupo: 'Serviços de limpeza', codigoClasse: null, nomeClasse: null, codigoServico: 14672, nomeServico: 'Limpeza urbana', statusServico: true },
  { codigoSecao: 8, codigoDivisao: 85, codigoGrupo: 853, nomeGrupo: 'Serviços de limpeza', codigoClasse: null, nomeClasse: null, codigoServico: 4170, nomeServico: 'Serviço funerário e cemiterial', statusServico: true }
];
function page(list, u) { // 2 por página, para exercitar a paginação
  const size = 2, p = Number(u.searchParams.get('pagina') || 1), total = list.length, pages = Math.max(1, Math.ceil(total / size));
  return { resultado: list.slice((p - 1) * size, p * size), totalRegistros: total, totalPaginas: pages, paginasRestantes: pages - p };
}
/* Resposta para um caminho da API (usada pelo servidor HTTP e pelo UrlFetchApp falso dos testes do Apps Script). */
function respond(url) {
  const u = new URL(url, 'http://x');
  if (u.pathname.endsWith('3_consultarPdmMaterial')) return page(PDM, u);
  if (u.pathname.endsWith('4_consultarItemMaterial')) {
    const pdm = u.searchParams.get('codigoPdm'), it = u.searchParams.get('codigoItem');
    return page(ITEMS.filter(x => (!pdm || String(x.codigoPdm) === pdm) && (!it || String(x.codigoItem) === it)), u);
  }
  if (u.pathname.endsWith('6_consultarItemServico')) {
    const c = u.searchParams.get('codigoServico'); return page(SERV.filter(x => !c || String(x.codigoServico) === c), u);
  }
  return null;
}
module.exports = function start(port) {
  return new Promise(ok => {
    const s = http.createServer((req, res) => {
      const body = respond(req.url);
      if (!body) { res.writeHead(404); return res.end('{}'); }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body));
    }).listen(port, () => ok(s));
  });
};
module.exports.respond = respond;
