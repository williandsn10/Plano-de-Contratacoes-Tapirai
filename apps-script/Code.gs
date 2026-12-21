/*
 * Mesa do PCA no Google Apps Script.
 *  - doGet() entrega a interface (Index.html + Styles, Pncp, App, Brasao).
 *  - rpc() recebe as chamadas da interface (google.script.run) e devolve {s, b} em texto JSON.
 *  - Os dados ficam numa planilha do Google: uma aba "PCA <ano>" por exercício, mais as abas
 *    Exercicios, Usuarios, Historico e _cache (catálogo do compras.gov.br, oculta).
 * As rotas de dados são as mesmas do servidor local (Dados.gs = lib/dados.js) e a busca no catálogo
 * também (Catalogo.gs = lib/catalogo.js). Só este arquivo é próprio do Apps Script.
 *
 * Instalação: veja apps-script/LEIA-ME.md. Em resumo: colar os arquivos, rodar configurar() uma vez,
 * publicar como "App da Web" (Executar como: eu; Quem pode acessar: qualquer pessoa do domínio).
 */

var ABA = { exercicios: 'Exercicios', usuarios: 'Usuarios', historico: 'Historico', cache: '_cache' };
var CAB = {
  pca: ['id', 'Unidade', 'Ação', 'Natureza', 'Valor (R$)', 'Status', 'Responsável', 'Itens', 'Alterado em', 'Alterado por', 'dados'],
  exercicios: ['Ano', 'Revisão', 'Criado em', 'Criado por'],
  usuarios: ['E-mail', 'Nome', 'Ativo (SIM/NÃO)'],
  historico: ['Quando', 'Quem', 'Ano', 'Ação', 'Lançamento', 'Resumo'],
  cache: ['Chave', 'Parte', 'Conteúdo', 'Atualizado (ms)', 'Total']
};
var COL_DADOS = CAB.pca.length;       // coluna (1 a N) onde começa o JSON do lançamento
var PEDACO = 40000;                    // uma célula aceita até 50.000 caracteres
var TTL_CATALOGO = 30 * 24 * 3600 * 1000;
var FUSO = 'America/Sao_Paulo';

/* ======================= entrada ======================= */

function doGet() {
  if (!PropertiesService.getScriptProperties().getProperty('PLANILHA_ID'))
    return aviso_('Mesa do PCA ainda não configurada', 'No editor do Apps Script, rode a função <b>configurar</b> uma vez e publique de novo.');
  var u = usuarioAtual_();
  if (!u.ok) return aviso_('Acesso não autorizado', 'O e-mail <b>' + esc_(u.email || '(não identificado)') + '</b> não está na aba <b>Usuarios</b> da planilha da Mesa do PCA. Peça a quem administra o sistema para incluí-lo.');
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Mesa do PCA')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(nome) { return HtmlService.createHtmlOutputFromFile(nome).getContent(); }

/* Chamada da interface: rpc('PUT', '/api/items/x?ano=2027', '{...}') -> '{"s":200,"b":{...}}' */
function rpc(metodo, url, corpoJson) {
  try {
    var u = usuarioAtual_();
    if (!u.ok) return JSON.stringify({ s: 403, b: { erro: 'Acesso não autorizado para ' + (u.email || 'este usuário') + '. Peça para incluir seu e-mail na aba Usuarios da planilha.' } });
    var corpo = corpoJson ? JSON.parse(corpoJson) : null;
    url = String(url || '');
    var r;
    if (url.indexOf('/api/catalogo/') === 0) {
      try { r = catalogo_(url); } catch (e) { r = { s: 502, b: { erro: 'Não foi possível consultar o catálogo: ' + e.message } }; }
    } else {
      r = comTrava_(metodo !== 'GET', function () {
        Q.memo = {}; Q.log = []; Q.quem = u.email;
        var res = Dados.rota(metodo, url, corpo, { store: Store, usuario: { email: u.email, nome: u.nome } });
        gravarLog_();
        return res;
      });
    }
    return JSON.stringify(r);
  } catch (e) {
    return JSON.stringify({ s: 500, b: { erro: e.message } });
  }
}

function comTrava_(escrita, fn) {
  if (!escrita) return fn();
  var trava = LockService.getScriptLock();
  try { trava.waitLock(30000); } catch (e) { return { s: 503, b: { erro: 'O sistema está ocupado com outra gravação. Tente de novo em alguns segundos.' } }; }
  try { return fn(); } finally { trava.releaseLock(); }
}

/* ======================= configuração (rodar no editor) ======================= */

/* Cria (ou completa) a planilha de dados e cadastra o dono como primeiro usuário. Pode rodar de novo sem perder nada. */
function configurar() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('PLANILHA_ID'), ss = null;
  if (id) ss = SpreadsheetApp.openById(id);
  if (!ss) { try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; } } // script criado dentro de uma planilha
  if (!ss) ss = SpreadsheetApp.create('Mesa do PCA - dados');
  props.setProperty('PLANILHA_ID', ss.getId());

  garantirAba_(ss, ABA.exercicios, CAB.exercicios, true);
  var us = garantirAba_(ss, ABA.usuarios, CAB.usuarios, false);
  garantirAba_(ss, ABA.historico, CAB.historico, true);
  var cache = garantirAba_(ss, ABA.cache, CAB.cache, true);
  cache.hideSheet();

  var dono = (Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (dono && !lerUsuarios_(ss).some(function (x) { return x.email === dono; })) anexar_(us, [[dono, 'Equipe de Licitações', 'SIM']]);
  // a planilha nova vem com uma aba vazia ("Página1"); some com ela
  ss.getSheets().forEach(function (sh) {
    if (ss.getSheets().length > 1 && /^(Página|Pagina|Sheet|Planilha)\s*1$/i.test(sh.getName()) && sh.getLastRow() === 0) ss.deleteSheet(sh);
  });
  CacheService.getScriptCache().remove('usuarios');
  Logger.log('Planilha de dados: ' + ss.getUrl());
  return ss.getUrl();
}

function garantirAba_(ss, nome, cab, protegida) {
  var sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (protegida) sh.protect().setDescription('Dados da Mesa do PCA: altere pelo aplicativo').setWarningOnly(true);
  }
  return sh;
}

function planilha_() {
  if (Q.ss) return Q.ss;
  var id = PropertiesService.getScriptProperties().getProperty('PLANILHA_ID');
  if (!id) throw new Error('A Mesa do PCA ainda não foi configurada: rode configurar() no editor do Apps Script.');
  Q.ss = SpreadsheetApp.openById(id);
  return Q.ss;
}

/* ======================= usuários ======================= */

function lerUsuarios_(ss) {
  var sh = (ss || planilha_()).getSheetByName(ABA.usuarios);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues().map(function (r) {
    return { email: String(r[0]).trim().toLowerCase(), nome: String(r[1]).trim(), ativo: !/^(n|não|nao|0|false)$/i.test(String(r[2]).trim()) };
  }).filter(function (x) { return x.email; });
}

/* Quem está usando: precisa estar ativo na aba Usuarios (o dono do script sempre entra). Lista guardada 2 min em cache. */
function usuarioAtual_() {
  var email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) return { ok: false, email: '' };
  var cache = CacheService.getScriptCache(), lista = null, txt = cache.get('usuarios');
  if (txt) lista = JSON.parse(txt);
  else { lista = lerUsuarios_(); cache.put('usuarios', JSON.stringify(lista), 120); }
  var u = lista.filter(function (x) { return x.email === email && x.ativo; })[0];
  if (u) return { ok: true, email: email, nome: u.nome || email };
  var dono = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (email === dono) return { ok: true, email: email, nome: 'Administrador' };
  return { ok: false, email: email };
}

/* ======================= armazém em planilha ======================= */
/* Estado da execução atual (cada chamada do Apps Script começa do zero). */
var Q = { ss: null, memo: {}, log: [], quem: '' };

var abaDe_ = function (ano) { return 'PCA ' + ano; };
var agora_ = function () { return Utilities.formatDate(new Date(), FUSO, 'dd/MM/yyyy HH:mm:ss'); };
/* Texto que a planilha não confunde com fórmula. */
var txt_ = function (s) { s = s == null ? '' : String(s); return /^[=+\-@]/.test(s) ? "'" + s : s; };

function linhaDe_(it, largura) {
  var json = JSON.stringify(it), partes = [];
  for (var i = 0; i < json.length; i += PEDACO) partes.push('~' + json.slice(i, i + PEDACO)); // "~" evita número, data ou fórmula
  var lin = [txt_(it.id), txt_(it.unidade), txt_(it.acao), txt_([it.nat, it.natn].filter(Boolean).join(' · ')), +it.valor || 0, txt_(it.st), txt_(it.resp),
    (it.lin || []).length, agora_(), Q.quem].concat(partes);
  while (lin.length < largura) lin.push('');
  return lin;
}
function itemDe_(linha) { // linha = só as colunas de dados
  var s = linha.map(String).filter(function (x) { return x.charAt(0) === '~'; }).map(function (x) { return x.slice(1); }).join('');
  return JSON.parse(s);
}
function garantirLinhas_(sh, ultima) { var m = sh.getMaxRows(); if (m < ultima) sh.insertRowsAfter(m, ultima - m); }
function garantirColunas_(sh, n) {
  var m = sh.getMaxColumns(); if (m < n) sh.insertColumnsAfter(m, n - m);
  var atual = Math.max(sh.getLastColumn(), COL_DADOS);
  if (n > atual) { var cab = []; for (var c = atual + 1; c <= n; c++) cab.push('dados (cont.)'); sh.getRange(1, atual + 1, 1, cab.length).setValues([cab]); }
}
function anexar_(sh, linhas) {
  if (!linhas.length) return;
  var ini = sh.getLastRow() + 1; garantirLinhas_(sh, ini + linhas.length - 1);
  sh.getRange(ini, 1, linhas.length, linhas[0].length).setValues(linhas);
}
/* Monta as linhas de vários lançamentos com a mesma largura, alargando a aba se algum JSON precisar de mais colunas. */
function linhas_(sh, items) {
  var maior = items.reduce(function (m, it) { return Math.max(m, Math.ceil(JSON.stringify(it).length / PEDACO)); }, 1);
  var largura = Math.max(COL_DADOS - 1 + maior, sh.getLastColumn(), COL_DADOS);
  garantirColunas_(sh, largura);
  return items.map(function (it) { return linhaDe_(it, largura); });
}
function abaPca_(ano) {
  var sh = planilha_().getSheetByName(abaDe_(ano));
  if (!sh) throw new Error('Aba "' + abaDe_(ano) + '" não encontrada na planilha.');
  return sh;
}
function idsDa_(sh) {
  var n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, 1).getDisplayValues().map(function (r) { return String(r[0]).replace(/^'/, ''); }) : [];
}
function linhaExercicio_(ano) {
  var sh = planilha_().getSheetByName(ABA.exercicios), n = sh.getLastRow() - 1;
  var anos = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(function (r) { return Number(r[0]); }) : [];
  var i = anos.indexOf(Number(ano));
  return i < 0 ? 0 : i + 2;
}
function subirRev_(ano) {
  var sh = planilha_().getSheetByName(ABA.exercicios), l = linhaExercicio_(ano), c = sh.getRange(l, 2);
  var rev = (Number(c.getValue()) || 0) + 1; c.setValue(rev);
  delete Q.memo[ano];
  return rev;
}

var Store = {
  exercicios: function () {
    var sh = planilha_().getSheetByName(ABA.exercicios), n = sh.getLastRow() - 1;
    if (n < 1) return [];
    return sh.getRange(2, 1, n, 2).getValues().filter(function (r) { return r[0] !== ''; })
      .map(function (r) { return { ano: Number(r[0]), rev: Number(r[1]) || 0 }; });
  },
  rev: function (ano) { var l = linhaExercicio_(ano); return l ? Number(planilha_().getSheetByName(ABA.exercicios).getRange(l, 2).getValue()) || 0 : 0; },
  estado: function (ano) {
    if (Q.memo[ano]) return Q.memo[ano];
    var sh = abaPca_(ano), n = sh.getLastRow() - 1, larg = sh.getLastColumn() - COL_DADOS + 1, items = [];
    if (n > 0 && larg > 0) items = sh.getRange(2, COL_DADOS, n, larg).getValues().map(itemDe_);
    Q.memo[ano] = { rev: Store.rev(ano), items: items };
    return Q.memo[ano];
  },
  criarExercicio: function (ano, items, quem) {
    var ss = planilha_(), sh = ss.getSheetByName(abaDe_(ano));
    if (!sh) {
      sh = ss.insertSheet(abaDe_(ano));
      sh.getRange(1, 1, 1, CAB.pca.length).setValues([CAB.pca]).setFontWeight('bold');
      sh.setFrozenRows(1);
      sh.getRange(1, 5, sh.getMaxRows(), 1).setNumberFormat('#,##0.00');
      sh.protect().setDescription('Dados da Mesa do PCA: altere pelo aplicativo').setWarningOnly(true);
    }
    if (items.length) { var l = linhas_(sh, items); garantirLinhas_(sh, l.length + 1); sh.getRange(2, 1, l.length, l[0].length).setValues(l); }
    anexar_(ss.getSheetByName(ABA.exercicios), [[Number(ano), 1, agora_(), quem || Q.quem]]);
    return 1;
  },
  salvar: function (ano, it, pos) {
    var sh = abaPca_(ano), ids = idsDa_(sh), i = ids.indexOf(String(it.id)), lin = linhas_(sh, [it])[0];
    if (i >= 0) sh.getRange(i + 2, 1, 1, lin.length).setValues([lin]);
    else if (pos !== null && pos < ids.length) { sh.insertRowBefore(pos + 2); sh.getRange(pos + 2, 1, 1, lin.length).setValues([lin]); }
    else anexar_(sh, [lin]);
    return subirRev_(ano);
  },
  excluir: function (ano, ids) {
    var sh = abaPca_(ano), todas = idsDa_(sh), alvo = ids.map(String);
    var linhas = todas.map(function (id, i) { return alvo.indexOf(id) >= 0 ? i + 2 : 0; }).filter(Boolean).sort(function (a, b) { return b - a; });
    // apaga de baixo para cima, juntando linhas vizinhas
    for (var k = 0; k < linhas.length;) {
      var fim = linhas[k], ini = fim; k++;
      while (k < linhas.length && linhas[k] === ini - 1) { ini--; k++; }
      if (sh.getMaxRows() - (fim - ini + 1) < 2) sh.insertRowsAfter(sh.getMaxRows(), 1); // a aba não pode ficar sem linhas livres
      sh.deleteRows(ini, fim - ini + 1);
    }
    return subirRev_(ano);
  },
  restaurar: function (ano, lista) { // lista em ordem crescente de posição
    var sh = abaPca_(ano), ids = idsDa_(sh);
    lista.forEach(function (x) {
      if (ids.indexOf(String(x.it.id)) >= 0) return;
      var lin = linhas_(sh, [x.it])[0], pos = Number(x.pos);
      if (Number.isInteger(pos) && pos >= 0 && pos < ids.length) { sh.insertRowBefore(pos + 2); sh.getRange(pos + 2, 1, 1, lin.length).setValues([lin]); ids.splice(pos, 0, String(x.it.id)); }
      else { anexar_(sh, [lin]); ids.push(String(x.it.id)); }
    });
    return subirRev_(ano);
  },
  substituir: function (ano, items) {
    var sh = abaPca_(ano), n = sh.getLastRow() - 1;
    if (n > 0) sh.getRange(2, 1, n, sh.getLastColumn()).clearContent();
    if (items.length) { var l = linhas_(sh, items); garantirLinhas_(sh, l.length + 1); sh.getRange(2, 1, l.length, l[0].length).setValues(l); }
    return subirRev_(ano);
  },
  log: function (ano, acao, id, resumo, quem) { Q.log.push([agora_(), quem || Q.quem, Number(ano), acao, txt_(id), txt_(resumo)]); }
};
function gravarLog_() { if (Q.log.length) { anexar_(planilha_().getSheetByName(ABA.historico), Q.log); Q.log = []; } }

/* ======================= catálogo do compras.gov.br ======================= */

function apiCatalogo_() { return PropertiesService.getScriptProperties().getProperty('CATALOGO_URL') || Catalogo.API; }
var OPC_GET = { muteHttpExceptions: true, headers: { accept: 'application/json' } };

function cget_(caminho) {
  var ult = null;
  for (var i = 0; i < 3; i++) {
    try {
      var r = UrlFetchApp.fetch(apiCatalogo_() + caminho, OPC_GET);
      if (r.getResponseCode() === 200) return JSON.parse(r.getContentText());
      ult = new Error('API do catálogo respondeu ' + r.getResponseCode());
    } catch (e) { ult = e; }
    Utilities.sleep(600 * (i + 1));
  }
  throw ult;
}
/* Todas as páginas de uma consulta; a partir da 2ª, várias de uma vez (UrlFetchApp.fetchAll). */
function fetchAll_(rota, extra, maxPaginas) {
  var pri = cget_(Catalogo.pagina(rota, extra, 1)), out = (pri.resultado || []).slice();
  var total = Math.min(maxPaginas, pri.totalPaginas || (1 + (pri.paginasRestantes || 0)));
  var caminhos = [];
  for (var p = 2; p <= total; p++) caminhos.push(Catalogo.pagina(rota, extra, p));
  for (var i = 0; i < caminhos.length; i += 8) {
    var lote = caminhos.slice(i, i + 8);
    var resp = UrlFetchApp.fetchAll(lote.map(function (c) { return Object.assign({ url: apiCatalogo_() + c }, OPC_GET); }));
    resp.forEach(function (r, k) {
      var j = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : cget_(lote[k]); // falhou: tenta de novo sozinha
      out.push.apply(out, j.resultado || []);
    });
  }
  return out;
}

/* Texto grande compactado (gzip + base64) e dividido em pedaços: cabe no CacheService e nas células. */
function compactar_(obj) {
  var b64 = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(obj), 'application/json')).getBytes()), partes = [];
  for (var i = 0; i < b64.length; i += PEDACO) partes.push(b64.slice(i, i + PEDACO));
  return partes;
}
function descompactar_(partes) {
  return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(partes.join('')), 'application/x-gzip')).getDataAsString());
}
function cacheGet_(chave) {
  var c = CacheService.getScriptCache(), meta = c.get(chave + ':meta');
  if (!meta) return null;
  meta = JSON.parse(meta);
  var nomes = []; for (var i = 0; i < meta.n; i++) nomes.push(chave + ':' + i);
  var got = c.getAll(nomes), partes = nomes.map(function (k) { return got[k]; });
  if (partes.some(function (x) { return !x; })) return null;
  return { at: meta.at, total: meta.total, dados: descompactar_(partes) };
}
function cachePut_(chave, at, dados, partes) {
  try {
    var obj = {}; partes.forEach(function (p, i) { obj[chave + ':' + i] = p; });
    var c = CacheService.getScriptCache();
    c.putAll(obj, 21600); c.put(chave + ':meta', JSON.stringify({ n: partes.length, at: at, total: dados.length }), 21600);
  } catch (e) { /* cache cheio: segue sem */ }
}
/* Catálogo completo (pdm ou servico): CacheService (6 h) -> aba _cache (30 dias) -> API. */
function lerAbaCache_(nome) {
  var sh = planilha_().getSheetByName(ABA.cache), n = sh ? sh.getLastRow() - 1 : 0;
  if (n < 1) return null;
  var linhas = sh.getRange(2, 1, n, 5).getValues().filter(function (r) { return r[0] === nome; }).sort(function (a, b) { return a[1] - b[1]; });
  if (!linhas.length) return null;
  return { at: Number(linhas[0][3]), total: Number(linhas[0][4]), partes: linhas.map(function (r) { return String(r[2]); }) };
}
function gravarAbaCache_(nome, at, total, partes) {
  var sh = planilha_().getSheetByName(ABA.cache), n = sh.getLastRow() - 1;
  if (n > 0) { // tira as linhas antigas desta chave
    var vals = sh.getRange(2, 1, n, 1).getValues();
    for (var i = vals.length - 1; i >= 0; i--) if (vals[i][0] === nome) sh.deleteRow(i + 2);
  }
  anexar_(sh, partes.map(function (p, i) { return [nome, i, p, i ? '' : at, i ? '' : total]; }));
}
var CONSTRUIR = {
  pdm: function () { return fetchAll_('pdm', null, 60).map(Catalogo.slimPdm); },
  servico: function () { return fetchAll_('servico', null, 60).map(Catalogo.slimServico); }
};
function catalogoCompleto_(nome) {
  var c = cacheGet_('cat:' + nome);
  if (c && Date.now() - c.at < TTL_CATALOGO) return c.dados;
  var aba = lerAbaCache_(nome), velho = null;
  if (aba) {
    velho = descompactar_(aba.partes);
    if (Date.now() - aba.at < TTL_CATALOGO) { cachePut_('cat:' + nome, aba.at, velho, aba.partes); return velho; }
  }
  try {
    var itens = CONSTRUIR[nome]();
    if (!itens.length) throw new Error('A API devolveu lista vazia');
    var at = Date.now(), partes = compactar_(itens);
    comTrava_(true, function () { gravarAbaCache_(nome, at, itens.length, partes); });
    cachePut_('cat:' + nome, at, itens, partes);
    return itens;
  } catch (e) {
    if (velho) return velho; // API fora do ar: usa a cópia vencida
    throw e;
  }
}
function itensMaterial_(pdm) {
  var chave = 'mat:' + pdm, c = cacheGet_(chave);
  if (c) return c.dados;
  var rows = fetchAll_('material', { codigoPdm: pdm, statusItem: 'true' }, 40).map(Catalogo.slimMaterial);
  cachePut_(chave, Date.now(), rows, compactar_(rows));
  return rows;
}
function statusCatalogo_(nome) {
  var c = cacheGet_('cat:' + nome);
  if (c) return { pronto: true, total: c.total, montando: false, erro: null };
  var aba = lerAbaCache_(nome);
  return { pronto: !!aba, total: aba ? aba.total : 0, montando: false, erro: null };
}

function catalogo_(url) {
  var pq = Dados.parse(url), path = pq.path, q = pq.q, ok = function (b) { return { s: 200, b: b }; };
  if (path === '/api/catalogo/status') return ok({ api: apiCatalogo_(), pdm: statusCatalogo_('pdm'), servico: statusCatalogo_('servico') });
  if (path === '/api/catalogo/pdm') return ok(Catalogo.buscarPdm(catalogoCompleto_('pdm'), q.q));
  if (path === '/api/catalogo/servico') return ok(Catalogo.buscarServico(catalogoCompleto_('servico'), q.q));
  if (path === '/api/catalogo/material') {
    if (!q.pdm) return { s: 400, b: { erro: 'Informe pdm' } };
    return ok(Catalogo.filtrarMaterial(itensMaterial_(q.pdm), q.q));
  }
  if (path === '/api/catalogo/codigo') {
    var tipo = q.tipo === 'CATMAT' ? 'CATMAT' : 'CATSER', cod = String(q.codigo || '').replace(/\D/g, '');
    if (!cod) return { s: 400, b: { erro: 'Informe codigo' } };
    var x = Catalogo.porCodigo(tipo, (cget_(Catalogo.urlCodigo(tipo, cod)).resultado || [])[0]);
    return x ? ok(x) : { s: 404, b: { erro: 'Código não encontrado no ' + tipo } };
  }
  return { s: 404, b: { erro: 'Rota inexistente' } };
}

/* ======================= páginas de aviso ======================= */

function esc_(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function aviso_(titulo, texto) {
  return HtmlService.createHtmlOutput('<div style="font-family:system-ui,sans-serif;max-width:560px;margin:60px auto;padding:24px;border:1px solid #ddd;border-radius:10px">' +
    '<h2 style="margin-top:0">' + esc_(titulo) + '</h2><p style="line-height:1.5">' + texto + '</p></div>')
    .setTitle('Mesa do PCA').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
