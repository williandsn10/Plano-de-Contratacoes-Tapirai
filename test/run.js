'use strict';
/* Teste de ponta a ponta do servidor com a API falsa. Uso: npm test */
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), assert = require('assert');
const mock = require('./mock-api');
(async () => {
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pca-'));
  fs.mkdirSync(path.join(tmp, 'data')); fs.mkdirSync(path.join(tmp, 'public'));
  fs.copyFileSync(path.join(__dirname, '..', 'server.js'), path.join(tmp, 'server.js'));
  fs.copyFileSync(path.join(__dirname, '..', 'data', 'seed.json'), path.join(tmp, 'data', 'seed.json'));
  fs.writeFileSync(path.join(tmp, 'public', 'index.html'), 'ok');
  const m = await mock(4599);
  const srv = spawn('node', ['server.js'], { cwd: tmp, env: { ...process.env, PORT: '4598', CATALOGO_URL: 'http://localhost:4599' }, stdio: 'inherit' });
  await new Promise(r => setTimeout(r, 700));
  const B = 'http://localhost:4598', j = async (u, o) => { const r = await fetch(B + u, o); return [r.status, await r.json().catch(() => null)]; };
  const put = (id, b) => j('/api/items/' + id, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  try {
    let [s, st] = await j('/api/state'); assert.equal(s, 200); assert.equal(st.items.length, 197);
    const it = { ...st.items[20], valor: 123 };
    [s] = await put(it.id, it); assert.equal(s, 200);
    await put('nteste', { id: 'nteste', pid: null, tipo: 'custeio', unidade: 'X', acao: 'Novo', acod: '', nat: '3.3.90.30', natn: 'Material de consumo', cat: 'Material', valor: 10, fichas: '', q: '', sug: [], st: 'A definir', resp: '', lin: [] });
    [, st] = await j('/api/state'); assert.equal(st.items.length, 198); assert.equal(st.items.find(x => x.id === it.id).valor, 123);
    await j('/api/items/nteste', { method: 'DELETE' }); [, st] = await j('/api/state'); assert.equal(st.items.length, 197);
    const quinto = st.items[5]; await j('/api/items/' + quinto.id, { method: 'DELETE' });
    await j('/api/items/' + quinto.id + '?pos=5', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(quinto) });
    [, st] = await j('/api/state'); assert.equal(st.items.length, 197); assert.equal(st.items[5].id, quinto.id, 'desfazer volta à mesma posição');
    let r; [s, r] = await j('/api/catalogo/pdm?q=cadeira'); assert.equal(s, 200); assert.equal(r.total, 2, 'paginação do PDM');
    [s, r] = await j('/api/catalogo/pdm?q=cadeira%20escritorio'); assert.equal(r.resultado[0].codigoPdm, 313, 'nome do PDM com todas as palavras vem primeiro');
    [s, r] = await j('/api/catalogo/material?pdm=313&q=couro'); assert.equal(r.total, 1); assert.equal(r.resultado[0].codigoItem, 206504);
    [s, r] = await j('/api/catalogo/servico?q=limpeza'); assert.equal(r.resultado[0].codigoServico, 14672);
    [s, r] = await j('/api/catalogo/codigo?tipo=CATSER&codigo=14672'); assert.equal(r.grupo, 853); assert.equal(r.descricao, 'Limpeza urbana');
    [s, r] = await j('/api/catalogo/codigo?tipo=CATMAT&codigo=206504'); assert.equal(r.pdm, 313); assert.equal(r.classe, 7110);
    [s] = await j('/api/catalogo/codigo?tipo=CATSER&codigo=99999999'); assert.equal(s, 404);
    const raw = await fetch(B + '/..%2fserver.js'); assert.notEqual(raw.status, 200);
    assert(fs.existsSync(path.join(tmp, 'data', 'state.json')), 'state.json gravado');
    console.log('Todos os testes passaram.');
  } catch (e) { console.error('FALHOU:', e.message); process.exitCode = 1; }
  srv.kill(); m.close();
})();
