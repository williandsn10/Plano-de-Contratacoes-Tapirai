'use strict';
/* Testes do apps-script/Code.gs com os serviços do Google imitados (test/gas-mock.js). Uso: npm test */
const assert = require('assert'), path = require('path');
const { criar } = require('./gas-mock');
const seed = require(path.join(__dirname, '..', 'data', 'seed.json'));
const DONO = 'licitacoes@tapirai.sp.gov.br', COLEGA = 'maria@tapirai.sp.gov.br';
const g = criar();
const ids = it => it.map(x => x.id).join();
const novo = (id, extra = {}) => Object.assign({ id, pid: null, tipo: 'custeio', unidade: 'Teste', acao: 'Novo ' + id, acod: '', nat: '3.3.90.30', natn: 'Material de consumo', cat: 'Material', valor: 10, fichas: '', q: '', sug: [], st: 'A definir', resp: '', lin: [] }, extra);

// antes de configurar
g.como(DONO);
assert.match(g.chamar('doGet').getContent(), /ainda não configurada/);

// configurar cria a planilha e as abas, e cadastra o dono
const url = g.chamar('configurar');
assert.match(url, /^https:\/\/docs\.google\.com\/spreadsheets\/d\//);
const ss = g.pasta();
assert.deepEqual(ss.getSheets().map(a => a.getName()), ['Exercicios', 'Usuarios', 'Historico', '_cache'], 'abas criadas e a "Página1" vazia removida');
assert.equal(ss.getSheetByName('_cache').oculta, true);
assert.deepEqual(ss.getSheetByName('Usuarios').getRange(2, 1, 1, 3).getValues()[0], [DONO, 'Equipe de Licitações', 'SIM']);
g.chamar('configurar'); // rodar de novo não duplica nada
assert.equal(ss.getSheetByName('Usuarios').getLastRow(), 2);
assert.equal(ss.getSheets().length, 4);

// página do app
const pag = g.chamar('doGet');
const html = pag.getContent();
assert.equal(pag.getTitle(), 'Mesa do PCA');
assert.deepEqual(pag.metas[0], ['viewport', 'width=device-width, initial-scale=1']);
assert.ok(!html.includes('<?'), 'nenhum include sobrando');
assert.ok(html.includes('<style>') && html.includes('const GAS =') && html.includes('PNCP') && html.includes('src="data:image/png;base64,'));

// acesso: só quem está na aba Usuarios
g.como(COLEGA);
assert.match(g.chamar('doGet').getContent(), /Acesso não autorizado[\s\S]*maria@tapirai/);
let [s, b] = g.rpc('GET', '/api/exercicios'); assert.equal(s, 403);
g.como(''); [s] = g.rpc('GET', '/api/exercicios'); assert.equal(s, 403, 'sem e-mail (fora do domínio)');
const us = ss.getSheetByName('Usuarios');
us.getRange(3, 1, 1, 3).setValues([[COLEGA, 'Maria', 'SIM']]);
g.como(COLEGA); [s] = g.rpc('GET', '/api/exercicios'); assert.equal(s, 403, 'lista de usuários fica 2 minutos em cache');
g.G.cache.delete('usuarios');
[s, b] = g.rpc('GET', '/api/eu'); assert.equal(s, 200); assert.equal(b.email, COLEGA); assert.equal(b.nome, 'Maria');
us.getRange(3, 3).setValue('NÃO'); g.G.cache.delete('usuarios');
[s] = g.rpc('GET', '/api/exercicios'); assert.equal(s, 403, 'usuário desativado');
us.getRange(3, 3).setValue('SIM'); g.G.cache.delete('usuarios');

// exercícios
[s, b] = g.rpc('GET', '/api/exercicios'); assert.deepEqual(b, { lista: [], padrao: null });
[s, b] = g.rpc('GET', '/api/state'); assert.equal(s, 404);
[s, b] = g.rpc('POST', '/api/exercicios', { ano: 2027 }); assert.equal(s, 200); assert.equal(b.importados, 0);
[s] = g.rpc('POST', '/api/exercicios', { ano: 2027 }); assert.equal(s, 409);
[s, b] = g.rpc('GET', '/api/state?ano=2027'); assert.deepEqual(b.items, []);

// restaurar backup (os 197 lançamentos do seed) e ler de volta igual
[s, b] = g.rpc('PUT', '/api/state?ano=2027', { items: seed }); assert.equal(s, 200);
[s, b] = g.rpc('GET', '/api/state?ano=2027');
assert.equal(b.items.length, 197); assert.deepEqual(b.items, seed, 'os dados voltam idênticos');
assert.equal(b.items.reduce((a, i) => a + i.valor, 0), 35240000);
const aba = ss.getSheetByName('PCA 2027');
assert.equal(aba.getLastRow(), 198); assert.equal(aba.getRange(2, 1).getValue(), seed[0].id);
assert.equal(aba.getRange(2, 10).getValue(), COLEGA, 'coluna "Alterado por"');
const rev0 = b.rev;

// salvar, inserir na posição, excluir e desfazer
const editado = { ...seed[20], valor: 123, acao: '=SOMA(A1) e +1' }; // texto que a planilha tomaria por fórmula
[s, b] = g.rpc('PUT', '/api/items/' + editado.id + '?ano=2027', editado); assert.equal(s, 200); assert.equal(b.rev, rev0 + 1);
[, b] = g.rpc('GET', '/api/rev?ano=2027'); assert.equal(b.rev, rev0 + 1);
[, b] = g.rpc('GET', '/api/state?ano=2027'); assert.deepEqual(b.items[20], editado);
g.rpc('PUT', '/api/items/n1?ano=2027&pos=3', novo('n1'));
[, b] = g.rpc('GET', '/api/state?ano=2027'); assert.equal(b.items[3].id, 'n1'); assert.equal(b.items.length, 198);
g.rpc('DELETE', '/api/items/n1?ano=2027');
let st = g.rpc('GET', '/api/state?ano=2027')[1].items;
const ordem = ids(st), alvo = [st[0], st[1], st[7], st[196]];
[s] = g.rpc('POST', '/api/items/excluir?ano=2027', { ids: alvo.map(x => x.id) }); assert.equal(s, 200);
st = g.rpc('GET', '/api/state?ano=2027')[1].items; assert.equal(st.length, 193);
assert.ok(!st.some(x => alvo.some(a => a.id === x.id)));
[s] = g.rpc('POST', '/api/items/restaurar?ano=2027', { itens: [{ it: alvo[3], pos: 196 }, { it: alvo[0], pos: 0 }, { it: alvo[2], pos: 7 }, { it: alvo[1], pos: 1 }] }); assert.equal(s, 200);
st = g.rpc('GET', '/api/state?ano=2027')[1].items; assert.equal(ids(st), ordem, 'desfazer devolve cada um à sua posição');

// lançamento grande: o JSON passa de uma célula (50.000 caracteres) e vai para colunas extras
const linhas = Array.from({ length: 400 }, (_, i) => ({ d: 'Item de teste com descrição bem longa para ocupar espaço na célula da planilha número ' + i, t: 'CATMAT', cod: '206504', cd: 'CADEIRA', grp: '71', gn: 'MOBILIÁRIOS', pdm: '313', pdmn: 'CADEIRA ESCRITÓRIO', un: 'UN', q: 1, vu: 10, dt: '2027-03-01', cp: '', ok: true, api: true }));
const grande = novo('g1', { lin: linhas, valor: 2600 });
assert.ok(JSON.stringify(grande).length > 80000);
g.rpc('PUT', '/api/items/g1?ano=2027', grande);
assert.ok(aba.getLastColumn() >= 13, 'abriu colunas de continuação');
assert.equal(aba.getRange(1, 12).getValue(), 'dados (cont.)');
st = g.rpc('GET', '/api/state?ano=2027')[1].items; assert.deepEqual(st[st.length - 1], grande);
assert.deepEqual(st[0], seed[0], 'os outros não mudam com as colunas novas');
g.rpc('PUT', '/api/items/g1?ano=2027', { ...grande, lin: linhas.slice(0, 2) }); // encolheu: as colunas extras ficam vazias
st = g.rpc('GET', '/api/state?ano=2027')[1].items; assert.equal(st[st.length - 1].lin.length, 2);
g.rpc('DELETE', '/api/items/g1?ano=2027');

// importar para outro exercício, e cada um com seus dados
[s, b] = g.rpc('POST', '/api/exercicios', { ano: 2028, copiarDe: 2027 }); assert.equal(s, 200); assert.equal(b.importados, 197);
[s] = g.rpc('POST', '/api/exercicios', { ano: 2029, copiarDe: 2031 }); assert.equal(s, 404);
[, b] = g.rpc('GET', '/api/exercicios'); assert.deepEqual(b.lista.map(e => e.ano), [2027, 2028]); assert.equal(b.padrao, 2028);
g.rpc('DELETE', '/api/items/' + seed[0].id + '?ano=2028');
assert.equal(g.rpc('GET', '/api/state?ano=2028')[1].items.length, 196);
assert.equal(g.rpc('GET', '/api/state?ano=2027')[1].items.length, 197);

// esvaziar uma aba inteira (o Google não deixa apagar todas as linhas livres)
const todos = g.rpc('GET', '/api/state?ano=2028')[1].items.map(x => x.id);
[s, b] = g.rpc('POST', '/api/items/excluir?ano=2028', { ids: todos }); assert.equal(s, 200, JSON.stringify(b));
assert.deepEqual(g.rpc('GET', '/api/state?ano=2028')[1].items, []);
g.rpc('PUT', '/api/items/n2?ano=2028', novo('n2'));
assert.equal(g.rpc('GET', '/api/state?ano=2028')[1].items[0].id, 'n2');

// backup inválido não estraga nada
[s] = g.rpc('PUT', '/api/state?ano=2027', { items: [{ id: 'com espaço' }] }); assert.equal(s, 400);
assert.equal(g.rpc('GET', '/api/state?ano=2027')[1].items.length, 197);

// histórico com quem fez
const hist = ss.getSheetByName('Historico').getDataRange().getValues().slice(1);
assert.ok(hist.length > 10);
assert.ok(hist.every(r => r[1] === COLEGA));
assert.ok(hist.some(r => r[3] === 'desfazer exclusão') && hist.some(r => r[3] === 'criar exercício' && /importou 197/.test(r[5])));

// catálogo: API -> CacheService -> aba _cache
g.G.props.set('CATALOGO_URL', 'https://dadosabertos.compras.gov.br');
[s, b] = g.rpc('GET', '/api/catalogo/status'); assert.equal(b.pdm.pronto, false);
const f0 = g.G.fetches;
[s, b] = g.rpc('GET', '/api/catalogo/pdm?q=cadeira'); assert.equal(s, 200); assert.equal(b.total, 2, 'todas as páginas'); assert.ok(g.G.fetches > f0);
[, b] = g.rpc('GET', '/api/catalogo/pdm?q=cadeira%20escritorio'); assert.equal(b.resultado[0].codigoPdm, 313);
const f1 = g.G.fetches;
g.G.cache.clear(); // o CacheService dura no máximo 6 horas
[, b] = g.rpc('GET', '/api/catalogo/pdm?q=arquivo'); assert.equal(b.resultado[0].codigoPdm, 310); assert.equal(g.G.fetches, f1, 'veio da aba _cache, sem chamar a API');
[, b] = g.rpc('GET', '/api/catalogo/status'); assert.equal(b.pdm.pronto, true); assert.equal(b.pdm.total, 3);
[, b] = g.rpc('GET', '/api/catalogo/material?pdm=313&q=couro'); assert.equal(b.total, 1); assert.equal(b.resultado[0].codigoItem, 206504);
const f2 = g.G.fetches; g.rpc('GET', '/api/catalogo/material?pdm=313'); assert.equal(g.G.fetches, f2, 'itens do PDM em cache');
[, b] = g.rpc('GET', '/api/catalogo/servico?q=limpeza'); assert.equal(b.resultado[0].codigoServico, 14672);
[, b] = g.rpc('GET', '/api/catalogo/codigo?tipo=CATSER&codigo=14672'); assert.equal(b.grupo, 853);
[, b] = g.rpc('GET', '/api/catalogo/codigo?tipo=CATMAT&codigo=206504'); assert.equal(b.pdm, 313);
[s] = g.rpc('GET', '/api/catalogo/codigo?tipo=CATSER&codigo=99999999'); assert.equal(s, 404);
[s] = g.rpc('GET', '/api/catalogo/material'); assert.equal(s, 400);
// catálogo grande (como o real, ~15 mil PDMs) cabe no CacheService e na aba, compactado e em pedaços
const enorme = Array.from({ length: 15000 }, (_, i) => ({ codigoPdm: i, nomePdm: 'PDM DE TESTE NÚMERO ' + i, codigoClasse: 7110, nomeClasse: 'MOBILIÁRIO PARA ESCRITÓRIO', codigoGrupo: 71, nomeGrupo: 'MOBILIÁRIOS' }));
const ctx = g.chamar('compactar_', enorme); assert.ok(ctx.length >= 1 && ctx.every(p => p.length <= 40000));
assert.deepEqual(g.chamar('descompactar_', ctx), enorme);

console.log('Apps Script: todos os testes passaram.');
