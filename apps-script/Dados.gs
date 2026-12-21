/* ARQUIVO GERADO por tools/build-apps-script.js a partir de lib/dados.js. Não edite aqui: edite lib/dados.js e rode "npm run build-apps-script". */
/*
 * Rotas de dados da Mesa do PCA, iguais no servidor local (server.js) e no Apps Script (Dados.gs).
 * Não sabem onde os dados ficam: recebem um "armazém" (store) com estas funções síncronas:
 *   exercicios() -> [{ano, rev}]                 estado(ano) -> {rev, items}
 *   rev(ano) -> número                           criarExercicio(ano, items, quem) -> rev
 *   salvar(ano, it, pos) -> rev                  excluir(ano, ids) -> rev
 *   restaurar(ano, [{it, pos}]) -> rev           substituir(ano, items) -> rev
 *   log(ano, acao, id, resumo, quem)             (histórico; pode não fazer nada)
 * Cada escrita aumenta a revisão do exercício (rev), que a interface usa para saber se algo mudou.
 */
(function (root) {
  'use strict';
  const ID = /^[\w-]{1,64}$/;
  const ok = b => ({ s: 200, b });
  const erro = (s, msg) => ({ s, b: { erro: msg } });
  const anoValido = a => Number.isInteger(a) && a >= 2000 && a <= 2100;
  const itemValido = it => it && typeof it === 'object' && !Array.isArray(it) && ID.test(String(it.id)) && Array.isArray(it.lin || []);
  const resumo = it => `${it.acao || '(sem nome)'} · R$ ${(+it.valor || 0).toFixed(2)}`;

  /* Lê "/api/x?a=1&b=2" sem depender de URL/URLSearchParams (o Apps Script não tem). */
  function parse(url) {
    const i = url.indexOf('?'), path = decodeURIComponent(i < 0 ? url : url.slice(0, i)), q = {};
    if (i >= 0) url.slice(i + 1).split('&').filter(Boolean).forEach(kv => { const j = kv.indexOf('='); q[decodeURIComponent(j < 0 ? kv : kv.slice(0, j))] = decodeURIComponent((j < 0 ? '' : kv.slice(j + 1)).replace(/\+/g, ' ')); });
    return { path, q };
  }

  /* metodo, url, corpo (objeto ou null), ctx {store, usuario:{email,nome}} -> {s, b} */
  function rota(metodo, url, corpo, ctx) {
    const { path, q } = parse(url), st = ctx.store, quem = (ctx.usuario && ctx.usuario.email) || '';
    if (path === '/api/eu' && metodo === 'GET') return ok(ctx.usuario || {});

    const lista = st.exercicios().sort((a, b) => a.ano - b.ano);
    if (path === '/api/exercicios') {
      if (metodo === 'GET') return ok({ lista, padrao: lista.length ? lista[lista.length - 1].ano : null });
      if (metodo === 'POST') {
        const ano = Number(corpo && corpo.ano), de = corpo && corpo.copiarDe ? Number(corpo.copiarDe) : null;
        if (!anoValido(ano)) return erro(400, 'Informe um ano entre 2000 e 2100.');
        if (lista.some(e => e.ano === ano)) return erro(409, `O exercício ${ano} já existe.`);
        if (de !== null && !lista.some(e => e.ano === de)) return erro(404, `Exercício ${de} não encontrado.`);
        const items = de !== null ? JSON.parse(JSON.stringify(st.estado(de).items)) : [];
        const rev = st.criarExercicio(ano, items, quem);
        st.log(ano, 'criar exercício', '', de !== null ? `importou ${items.length} lançamentos de ${de}` : 'vazio', quem);
        return ok({ ano, rev, importados: items.length });
      }
      return erro(405, 'Método não permitido');
    }

    if (!path.startsWith('/api/')) return erro(404, 'Rota inexistente');
    const ano = q.ano ? Number(q.ano) : (lista.length ? lista[lista.length - 1].ano : NaN);
    if (!lista.some(e => e.ano === ano)) return erro(404, lista.length ? `Exercício ${q.ano} não encontrado.` : 'Nenhum exercício criado ainda.');

    if (path === '/api/state' && metodo === 'GET') { const e = st.estado(ano); return ok({ ano, rev: e.rev, items: e.items }); }
    if (path === '/api/rev' && metodo === 'GET') return ok({ ano, rev: st.rev(ano) });
    if (path === '/api/state' && metodo === 'PUT') { // restaurar backup: substitui os lançamentos do exercício
      if (!corpo || !Array.isArray(corpo.items) || !corpo.items.every(itemValido)) return erro(400, 'Backup inválido');
      const rev = st.substituir(ano, corpo.items);
      st.log(ano, 'restaurar backup', '', `${corpo.items.length} lançamentos`, quem);
      return ok({ rev });
    }
    if (path === '/api/items/excluir' && metodo === 'POST') {
      const ids = corpo && corpo.ids;
      if (!Array.isArray(ids) || !ids.every(i => ID.test(String(i)))) return erro(400, 'Informe ids');
      const antes = st.estado(ano).items.filter(i => ids.includes(i.id));
      const rev = st.excluir(ano, ids);
      antes.forEach(it => st.log(ano, 'excluir', it.id, resumo(it), quem));
      return ok({ rev });
    }
    if (path === '/api/items/restaurar' && metodo === 'POST') { // desfazer exclusão: volta cada um à posição original
      const itens = corpo && corpo.itens;
      if (!Array.isArray(itens) || !itens.every(x => x && itemValido(x.it))) return erro(400, 'Informe itens');
      const rev = st.restaurar(ano, itens.slice().sort((a, b) => (+a.pos || 0) - (+b.pos || 0)));
      itens.forEach(x => st.log(ano, 'desfazer exclusão', x.it.id, resumo(x.it), quem));
      return ok({ rev });
    }
    const m = path.match(/^\/api\/items\/([\w-]+)$/);
    if (m && metodo === 'PUT') {
      if (!itemValido(corpo) || corpo.id !== m[1]) return erro(400, 'Corpo inválido');
      const pos = q.pos !== undefined && q.pos !== '' ? Number(q.pos) : null;
      const rev = st.salvar(ano, corpo, Number.isInteger(pos) && pos >= 0 ? pos : null);
      st.log(ano, 'salvar', corpo.id, resumo(corpo), quem);
      return ok({ rev });
    }
    if (m && metodo === 'DELETE') {
      const it = st.estado(ano).items.find(i => i.id === m[1]);
      const rev = st.excluir(ano, [m[1]]);
      if (it) st.log(ano, 'excluir', it.id, resumo(it), quem);
      return ok({ rev });
    }
    return erro(404, 'Rota inexistente');
  }

  const api = { rota, parse, anoValido };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.Dados = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
