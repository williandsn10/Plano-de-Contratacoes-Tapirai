'use strict';
/* Teste de ponta a ponta do servidor local com a API falsa. Uso: npm test */
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), assert = require('assert');
const mock = require('./mock-api');
const ROOT = path.join(__dirname, '..');
function pasta(legado) { // cópia do app numa pasta temporária
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pca-'));
  for (const d of ['data', 'public', 'lib']) fs.mkdirSync(path.join(tmp, d));
  fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(tmp, 'server.js'));
  for (const f of fs.readdirSync(path.join(ROOT, 'lib'))) fs.copyFileSync(path.join(ROOT, 'lib', f), path.join(tmp, 'lib', f));
  fs.copyFileSync(path.join(ROOT, 'data', 'seed.json'), path.join(tmp, 'data', 'seed.json'));
  if (legado) fs.writeFileSync(path.join(tmp, 'data', 'state.json'), JSON.stringify(legado));
  fs.writeFileSync(path.join(tmp, 'public', 'index.html'), 'ok');
  return tmp;
}
const subir = (tmp, port) => new Promise(ok => {
  const srv = spawn('node', ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), CATALOGO_URL: 'http://localhost:4599' }, stdio: ['ignore', 'pipe', 'inherit'] });
  srv.stdout.once('data', () => ok(srv));
});
(async () => {
  const m = await mock(4599);
  const tmp = pasta(), srv = await subir(tmp, 4598);
  const B = 'http://localhost:4598', j = async (u, o) => { const r = await fetch(B + u, o); return [r.status, await r.json().catch(() => null)]; };
  const json = (method, b) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const put = (id, b, qs = '') => j('/api/items/' + id + qs, json('PUT', b));
  let srv2;
  try {
    let [s, st] = await j('/api/state'); assert.equal(s, 200); assert.equal(st.items.length, 197); assert.equal(st.ano, 2027);
    const it = { ...st.items[20], valor: 123 };
    [s] = await put(it.id, it); assert.equal(s, 200);
    await put('nteste', { id: 'nteste', pid: null, tipo: 'custeio', unidade: 'X', acao: 'Novo', acod: '', nat: '3.3.90.30', natn: 'Material de consumo', cat: 'Material', valor: 10, fichas: '', q: '', sug: [], st: 'A definir', resp: '', lin: [] });
    [, st] = await j('/api/state'); assert.equal(st.items.length, 198); assert.equal(st.items.find(x => x.id === it.id).valor, 123);
    await j('/api/items/nteste', { method: 'DELETE' }); [, st] = await j('/api/state'); assert.equal(st.items.length, 197);
    const quinto = st.items[5]; await j('/api/items/' + quinto.id, { method: 'DELETE' });
    await put(quinto.id, quinto, '?pos=5');
    [, st] = await j('/api/state'); assert.equal(st.items.length, 197); assert.equal(st.items[5].id, quinto.id, 'desfazer volta à mesma posição');
    // exclusão e restauração em lote
    const ordem = st.items.map(x => x.id).join(), alvo = [st.items[0], st.items[7], st.items[30]];
    [s] = await j('/api/items/excluir', json('POST', { ids: alvo.map(x => x.id) })); assert.equal(s, 200);
    [, st] = await j('/api/state'); assert.equal(st.items.length, 194);
    await j('/api/items/restaurar', json('POST', { itens: [{ it: alvo[2], pos: 30 }, { it: alvo[0], pos: 0 }, { it: alvo[1], pos: 7 }] }));
    [, st] = await j('/api/state'); assert.equal(st.items.map(x => x.id).join(), ordem, 'lote volta na ordem original');
    let r; [, r] = await j('/api/rev'); assert.equal(r.rev, st.rev);
    // exercícios
    [s, r] = await j('/api/exercicios'); assert.deepEqual(r.lista.map(e => e.ano), [2027]); assert.equal(r.padrao, 2027);
    [s, r] = await j('/api/exercicios', json('POST', { ano: 2028 })); assert.equal(s, 200); assert.equal(r.importados, 0);
    [s] = await j('/api/exercicios', json('POST', { ano: 2028 })); assert.equal(s, 409, 'exercício repetido');
    [s] = await j('/api/exercicios', json('POST', { ano: 1999 })); assert.equal(s, 400);
    [s, r] = await j('/api/exercicios', json('POST', { ano: 2029, copiarDe: 2027 })); assert.equal(r.importados, 197);
    [, r] = await j('/api/exercicios'); assert.equal(r.padrao, 2029);
    [, st] = await j('/api/state?ano=2028'); assert.equal(st.items.length, 0);
    await put('n28', { id: 'n28', acao: 'Só em 2028', valor: 5, lin: [] }, '?ano=2028');
    [, st] = await j('/api/state?ano=2028'); assert.equal(st.items.length, 1);
    [, st] = await j('/api/state?ano=2027'); assert.equal(st.items.length, 197, 'exercícios separados');
    [s] = await j('/api/state?ano=2031'); assert.equal(s, 404);
    [s] = await j('/api/state?ano=2028', json('PUT', { items: [{ id: 'a b' }] })); assert.equal(s, 400, 'backup com id inválido');
    // catálogo
    [s, r] = await j('/api/catalogo/pdm?q=cadeira'); assert.equal(s, 200); assert.equal(r.total, 2, 'paginação do PDM');
    [s, r] = await j('/api/catalogo/pdm?q=cadeira%20escritorio'); assert.equal(r.resultado[0].codigoPdm, 313, 'nome do PDM com todas as palavras vem primeiro');
    [s, r] = await j('/api/catalogo/material?pdm=313&q=couro'); assert.equal(r.total, 1); assert.equal(r.resultado[0].codigoItem, 206504);
    [s, r] = await j('/api/catalogo/servico?q=limpeza'); assert.equal(r.resultado[0].codigoServico, 14672);
    [s, r] = await j('/api/catalogo/codigo?tipo=CATSER&codigo=14672'); assert.equal(r.grupo, 853); assert.equal(r.descricao, 'Limpeza urbana');
    [s, r] = await j('/api/catalogo/codigo?tipo=CATMAT&codigo=206504'); assert.equal(r.pdm, 313); assert.equal(r.classe, 7110);
    [s] = await j('/api/catalogo/codigo?tipo=CATSER&codigo=99999999'); assert.equal(s, 404);
    const raw = await fetch(B + '/..%2fserver.js'); assert.notEqual(raw.status, 200);
    assert(fs.existsSync(path.join(tmp, 'data', 'pca-2027.json')) && fs.existsSync(path.join(tmp, 'data', 'pca-2028.json')), 'um arquivo por exercício');
    assert(fs.readFileSync(path.join(tmp, 'data', 'historico.jsonl'), 'utf8').includes('"acao":"excluir"'), 'histórico gravado');
    // migração do state.json antigo (uso anterior no Mac)
    const tmp2 = pasta({ rev: 9, items: [{ id: 'x1', acao: 'Dado antigo', valor: 1, lin: [] }] }); srv2 = await subir(tmp2, 4597);
    const r2 = await (await fetch('http://localhost:4597/api/state')).json();
    assert.equal(r2.ano, 2027); assert.equal(r2.items[0].acao, 'Dado antigo', 'state.json vira o exercício 2027');
    assert(fs.existsSync(path.join(tmp2, 'data', 'state.json.migrado')));
    console.log('Todos os testes passaram.');
  } catch (e) { console.error('FALHOU:', e.message); process.exitCode = 1; }
  srv.kill(); if (srv2) srv2.kill(); m.close();
})();
