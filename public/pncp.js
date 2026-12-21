/*
 * Regras do PNCP para o Plano de Contratações Anual, usadas pela interface (window.PNCP)
 * e por tools/conferir-pncp.js (require). Só leem os dados; nada é alterado.
 *
 * Campos obrigatórios por item: especificação da API do PNCP
 * (https://pncp.gov.br/api/pncp/v3/api-docs, schema IncluirPlanoContratacaoItemDTO, consultada em 21/12/2026).
 * Categorias: tabela de domínio GET https://pncp.gov.br/api/pncp/v1/categoriaItemPcas (21/12/2026).
 * Catálogo 1 = "Catálogo do Compras.gov.br" (GET /v1/catalogos).
 */
(function (root) {
  'use strict';
  const ANO = 2027; // exercício padrão; a interface e o script informam o exercício em uso
  const CATEGORIAS = [
    { id: 1, nome: 'Material' },
    { id: 2, nome: 'Serviço' },
    { id: 3, nome: 'Obra' },
    { id: 4, nome: 'Serviços de Engenharia' },
    { id: 5, nome: 'Soluções de TIC' },
    { id: 6, nome: 'Locação de Imóveis' },
    { id: 7, nome: 'Alienação/Concessão/Permissão' },
    { id: 8, nome: 'Obras e Serviços de Engenharia' }
  ];
  const catNome = id => (CATEGORIAS.find(c => c.id === +id) || {}).nome || '';
  // naturezas em que nenhuma categoria se aplica de forma evidente: a escolha fica com quem preenche
  const SEM_CATEGORIA = { '3.3.90.46': 'auxílio-alimentação', '4.5.90.61': 'aquisição de imóveis' };

  /* Categoria sugerida pelo que o app já sabe: obra -> 8, CATMAT -> 1, CATSER -> 2. */
  function categoriaAuto(it, l) {
    if (SEM_CATEGORIA[it.nat]) return null;
    if (it.tipo === 'obra') return 8;
    return l.t === 'CATMAT' ? 1 : l.t === 'CATSER' ? 2 : null;
  }
  /* Categoria escolhida no item (l.cp) ou, se vazia, a automática. */
  const categoria = (it, l) => (+l.cp >= 1 && +l.cp <= 8 ? +l.cp : categoriaAuto(it, l));

  const vazio = v => v === undefined || v === null || String(v).trim() === '';
  const dataOk = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s));
  const soma = lin => lin.reduce((s, l) => s + (+l.q || 0) * (+l.vu || 0), 0);

  /* Confere um item. falta = campos obrigatórios do PNCP ausentes; alerta = o que convém revisar. */
  function checkItem(it, l, ano = ANO) {
    const falta = [], alerta = [];
    const qv = +l.q || 0, vu = +l.vu || 0, total = qv * vu, cat = categoria(it, l);
    if (!cat) falta.push(SEM_CATEGORIA[it.nat] ? `categoria PNCP (natureza de ${SEM_CATEGORIA[it.nat]}: escolha no item)` : 'categoria PNCP');
    if (l.t !== 'CATMAT' && l.t !== 'CATSER') falta.push('catálogo (material ou serviço)');
    if (vazio(l.grp)) falta.push(l.t === 'CATMAT' ? 'código da classe' : 'código do grupo');
    if (vazio(l.gn)) falta.push(l.t === 'CATMAT' ? 'nome da classe' : 'nome do grupo');
    if (!dataOk(l.dt)) falta.push('data desejada');
    else if (+l.dt.slice(0, 4) !== +ano) alerta.push(`data desejada fora de ${ano}`);
    if (vazio(l.un)) falta.push('unidade de fornecimento');
    else if (String(l.un).trim() === '-') alerta.push('unidade de fornecimento é "-" (informar a real: unidade, mês, serviço…)');
    if (!(qv > 0)) falta.push('quantidade');
    if (!(vu > 0)) falta.push('valor unitário');
    else if (!(total > 0)) falta.push('valor total');
    // opcionais no PNCP, mas que o plano costuma ter
    if (vazio(l.cod)) alerta.push(l.t === 'CATMAT' && !vazio(l.pdm) ? 'sem código do item (só PDM)' : 'sem código do item');
    if (l.t === 'CATMAT' && vazio(l.pdm)) alerta.push('material sem PDM');
    if (!vazio(l.cod) && !l.ok) alerta.push('código não conferido no catálogo');
    if (String(l.cd || l.d || '').length > 2048) alerta.push('descrição acima de 2048 caracteres');
    return { cat, total, falta, alerta };
  }

  /* Confere todos os lançamentos. Uma linha por item; lançamento sem itens vira uma linha. */
  function conferir(items, ano = ANO) {
    const rows = [], porCampo = {}, porAlerta = {};
    const tot = { lanc: items.length, linhas: 0, prontos: 0, comAlerta: 0, pend: 0, semItens: 0, decidir: 0, valor: 0, valorPronto: 0, valorItensPend: 0, valorSemItens: 0 };
    const conta = (m, k) => { m[k] = (m[k] || 0) + 1; };
    let n = 0;
    for (const it of items) {
      const valor = +it.valor || 0; tot.valor += valor;
      const base = { id: it.id, pid: it.pid ?? '', acao: it.acao || '', uni: it.unidade || '', nat: `${it.nat || ''} ${it.natn || ''}`.trim(), st: it.st || '', valor, q: it.q || '' };
      const decidir = it.tipo === 'verificar';
      if (!it.lin || !it.lin.length) {
        decidir ? tot.decidir++ : tot.semItens++; tot.valorSemItens += valor;
        rows.push({ ...base, n: '', cod: '', cat: '', sit: decidir ? 'Decidir se entra no PCA' : 'Sem itens', falta: ['todos (lançamento sem itens não entra no PCA)'],
          alerta: SEM_CATEGORIA[it.nat] ? [`natureza de ${SEM_CATEGORIA[it.nat]}: sem categoria PNCP evidente`] : [] });
        continue;
      }
      const dif = Math.abs(soma(it.lin) - valor) >= 0.005;
      it.lin.forEach((l, i) => {
        tot.linhas++; n++;
        const r = checkItem(it, l, ano), alerta = [...r.alerta];
        if (base.acao.length > 255) alerta.push('nome da contratação acima de 255 caracteres');
        if (base.uni.length > 255) alerta.push('unidade requisitante acima de 255 caracteres');
        if (dif) alerta.push('soma dos itens difere do valor orçado');
        if (base.st !== 'Definido') alerta.push(`status "${base.st}" (o CSV do app só leva Definido)`);
        if (decidir) alerta.push('lançamento marcado para verificar se entra no PCA');
        r.falta.forEach(f => conta(porCampo, f.replace(/\s*\(.*\)/, '')));
        alerta.forEach(a => conta(porAlerta, a.replace(/\s*\(.*\)/, '')));
        if (r.falta.length) { tot.pend++; tot.valorItensPend += r.total; } else { tot.prontos++; tot.valorPronto += r.total; if (alerta.length) tot.comAlerta++; }
        rows.push({ ...base, n, i, cod: `${l.t || ''} ${l.cod || ''}`.trim(), cat: r.cat ? `${r.cat} ${catNome(r.cat)}` : '',
          sit: r.falta.length ? 'Pendente' : alerta.length ? 'Pronto, com alertas' : 'Pronto', falta: r.falta, alerta });
      });
    }
    const ordem = { 'Pendente': 0, 'Pronto, com alertas': 1, 'Decidir se entra no PCA': 2, 'Sem itens': 3, 'Pronto': 4 };
    rows.sort((a, b) => ordem[a.sit] - ordem[b.sit] || b.valor - a.valor);
    return { rows, tot, porCampo, porAlerta };
  }

  /* Planilha de pendências (CSV ; com BOM fica a cargo de quem grava). */
  function csv(rows) {
    const HEAD = ['Id PCA', 'Lançamento', 'Unidade requisitante', 'Natureza', 'Status', 'Valor orçado (R$)', 'Nº do item no PNCP', 'Catálogo e código', 'Categoria PNCP', 'Situação', 'Campos obrigatórios faltando', 'Alertas', 'O que o setor precisa definir'];
    const q = s => { s = String(s ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const brl = n => (+n || 0).toFixed(2).replace('.', ',');
    return [HEAD.join(';'), ...rows.map(r => [r.pid, r.acao, r.uni, r.nat, r.st, brl(r.valor), r.n, r.cod, r.cat, r.sit, r.falta.join('; '), r.alerta.join('; '), r.q].map(q).join(';'))].join('\r\n');
  }

  const api = { ANO, CATEGORIAS, catNome, categoriaAuto, categoria, checkItem, conferir, csv };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PNCP = api;
})(this);
