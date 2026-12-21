'use strict';
/*
 * Conferência dos campos obrigatórios do PNCP contra os lançamentos do PCA.
 * Uso: npm run conferir-pncp [-- caminho/do/arquivo.json]
 *   Lê data/state.json (dados atuais do app) ou, se não existir, data/seed.json.
 *   Também aceita um backup exportado pelo app ({items:[...]}).
 *   Gera data/conferencia-pncp.csv (abre no Excel/LibreOffice) e mostra um resumo.
 *
 * Campos obrigatórios por item, conforme a especificação da API do PNCP
 * (https://pncp.gov.br/api/pncp/v3/api-docs, schema IncluirPlanoContratacaoItemDTO, consultada em 21/12/2026):
 *   numeroItem, categoriaItemPca, catalogo, classificacaoCatalogo, classificacaoSuperiorCodigo,
 *   classificacaoSuperiorNome, dataDesejada, quantidade, unidadeFornecimento,
 *   valorUnitario, valorTotal, valorOrcamentoExercicio.
 * Tabelas de domínio do PNCP (GET /v1/categoriaItemPcas e /v1/catalogos):
 *   categoria 1 Material, 2 Serviço, 3 Obra, 4 Serviços de Engenharia, 5 Soluções de TIC,
 *   6 Locação de Imóveis, 7 Alienação/Concessão/Permissão, 8 Obras e Serviços de Engenharia;
 *   catálogo 1 = Catálogo do Compras.gov.br, 2 = Outros.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ANO = 2027;
const arg = process.argv[2];
const src = arg ? path.resolve(arg) : ['state.json', 'seed.json'].map(f => path.join(ROOT, 'data', f)).find(f => fs.existsSync(f));
const raw = JSON.parse(fs.readFileSync(src, 'utf8'));
const ITEMS = Array.isArray(raw) ? raw : raw.items;
if (!Array.isArray(ITEMS)) { console.error('Arquivo sem lista de lançamentos: ' + src); process.exit(1); }

const CATEG = { 1: 'Material', 2: 'Serviço', 8: 'Obras e Serviços de Engenharia' };
const SEM_CATEGORIA = { '3.3.90.46': 'auxílio-alimentação', '4.5.90.61': 'aquisição de imóveis' }; // nenhuma das 8 categorias se aplica de forma evidente
const soma = lin => lin.reduce((s, l) => s + (+l.q || 0) * (+l.vu || 0), 0);
const vazio = v => v === undefined || v === null || String(v).trim() === '';
const dataOk = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s));

function categoria(it, l) {
  if (SEM_CATEGORIA[it.nat]) return null;
  if (it.tipo === 'obra') return 8;
  return l.t === 'CATMAT' ? 1 : l.t === 'CATSER' ? 2 : null;
}

const rows = [];
let numero = 0;
const tot = { lanc: ITEMS.length, linhas: 0, prontos: 0, comAlerta: 0, pend: 0, semItens: 0, decidir: 0, valor: 0, valorPronto: 0, valorItensPend: 0, valorSemItens: 0 };
const porCampo = {}; const porAlerta = {};
const conta = (m, k) => { m[k] = (m[k] || 0) + 1; };

for (const it of ITEMS) {
  tot.valor += +it.valor || 0;
  const base = { pid: it.pid ?? '', acao: it.acao || '', uni: it.unidade || '', nat: `${it.nat || ''} ${it.natn || ''}`.trim(), st: it.st || '', valor: +it.valor || 0, q: it.q || '' };
  const decidir = it.tipo === 'verificar';
  if (!it.lin || !it.lin.length) {
    const sit = decidir ? 'Decidir se entra no PCA' : 'Sem itens';
    decidir ? tot.decidir++ : tot.semItens++; tot.valorSemItens += base.valor;
    rows.push({ ...base, n: '', cod: '', sit, falta: 'todos (lançamento sem itens não entra no PCA)', alertas: SEM_CATEGORIA[it.nat] ? `natureza de ${SEM_CATEGORIA[it.nat]}: sem categoria PNCP evidente` : '' });
    continue;
  }
  const dif = Math.abs(soma(it.lin) - base.valor);
  it.lin.forEach(l => {
    tot.linhas++; numero++;
    const falta = [], alerta = [];
    const qv = +l.q || 0, vu = +l.vu || 0, total = qv * vu;
    const cat = categoria(it, l);
    if (!cat) falta.push(SEM_CATEGORIA[it.nat] ? `categoriaItemPca (natureza de ${SEM_CATEGORIA[it.nat]})` : 'categoriaItemPca');
    if (l.t !== 'CATMAT' && l.t !== 'CATSER') falta.push('classificacaoCatalogo (material ou serviço)');
    if (vazio(l.grp)) falta.push(l.t === 'CATMAT' ? 'classificacaoSuperiorCodigo (classe)' : 'classificacaoSuperiorCodigo (grupo)');
    if (vazio(l.gn)) falta.push('classificacaoSuperiorNome');
    if (!dataOk(l.dt)) falta.push('dataDesejada');
    else if (+l.dt.slice(0, 4) !== ANO) alerta.push(`data desejada fora de ${ANO} (${l.dt})`);
    if (vazio(l.un)) falta.push('unidadeFornecimento');
    else if (String(l.un).trim() === '-') alerta.push('unidade de fornecimento é "-": informar a real (ex.: unidade, mês, serviço)');
    if (!(qv > 0)) falta.push('quantidade');
    if (!(vu > 0)) falta.push('valorUnitario');
    if (!(total > 0)) falta.push('valorTotal / valorOrcamentoExercicio');
    // opcionais no PNCP, mas que o app costuma ter
    if (vazio(l.cod)) alerta.push(l.t === 'CATMAT' && !vazio(l.pdm) ? 'sem código do item (só PDM)' : 'sem código do item');
    if (l.t === 'CATMAT' && vazio(l.pdm)) alerta.push('material sem PDM');
    if (!vazio(l.cod) && !l.ok) alerta.push('código não conferido no catálogo');
    if (String(l.cd || l.d || '').length > 2048) alerta.push('descrição acima de 2048 caracteres');
    if (base.uni.length > 255) alerta.push('unidade requisitante acima de 255 caracteres');
    if (base.acao.length > 255) alerta.push('nome da contratação acima de 255 caracteres');
    if (dif >= 0.005) alerta.push('soma dos itens difere do valor orçado');
    if (base.st !== 'Definido') alerta.push(`status "${base.st}" (o CSV do app só leva Definido)`);
    if (decidir) alerta.push('lançamento marcado para verificar se entra no PCA');

    falta.forEach(f => conta(porCampo, f.split(' (')[0]));
    alerta.forEach(a => conta(porAlerta, a.replace(/\s*\(.*\)/, '')));
    const sit = falta.length ? 'Pendente' : alerta.length ? 'Pronto, com alertas' : 'Pronto';
    if (falta.length) { tot.pend++; tot.valorItensPend += total; } else { tot.prontos++; tot.valorPronto += total; if (alerta.length) tot.comAlerta++; }
    rows.push({ ...base, n: numero, cod: `${l.t || ''} ${l.cod || ''}`.trim(), cat: cat ? `${cat} ${CATEG[cat]}` : '', sit, falta: falta.join('; '), alertas: alerta.join('; ') });
  });
}

/* ---------- planilha ---------- */
const HEAD = ['Id PCA', 'Lançamento', 'Unidade requisitante', 'Natureza', 'Status', 'Valor orçado (R$)', 'Nº do item no PNCP', 'Catálogo e código', 'Categoria PNCP', 'Situação', 'Campos obrigatórios faltando', 'Alertas', 'O que o setor precisa definir'];
const q = s => { s = String(s ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const brl = n => (+n || 0).toFixed(2).replace('.', ',');
const ordem = { 'Pendente': 0, 'Pronto, com alertas': 1, 'Decidir se entra no PCA': 2, 'Sem itens': 3, 'Pronto': 4 };
rows.sort((a, b) => ordem[a.sit] - ordem[b.sit] || b.valor - a.valor);
const csv = [HEAD.join(';'), ...rows.map(r => [r.pid, r.acao, r.uni, r.nat, r.st, brl(r.valor), r.n, r.cod, r.cat || '', r.sit, r.falta, r.alertas, r.q].map(q).join(';'))].join('\r\n');
const out = path.join(ROOT, 'data', 'conferencia-pncp.csv');
fs.writeFileSync(out, '\ufeff' + csv);

/* ---------- resumo ---------- */
const money = n => (+n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = n => tot.valor ? (n / tot.valor * 100).toFixed(1).replace('.', ',') + '%' : '0%';
console.log(`Conferência PNCP – PCA ${ANO}`);
console.log(`Fonte: ${path.relative(process.cwd(), src) || src}`);
console.log(`\n${tot.lanc} lançamentos, ${money(tot.valor)}; ${tot.linhas} itens.`);
console.log(`  Itens com os campos obrigatórios: ${tot.prontos}  (${money(tot.valorPronto)}, ${pct(tot.valorPronto)} do plano); ${tot.comAlerta} deles com alertas`);
console.log(`  Itens com campo obrigatório faltando: ${tot.pend}  (${money(tot.valorItensPend)})`);
console.log(`  Lançamentos sem itens:          ${tot.semItens}`);
console.log(`  Lançamentos a decidir se entram: ${tot.decidir}`);
console.log(`  Valor fora do PCA por falta de itens: ${money(tot.valorSemItens)} (${pct(tot.valorSemItens)}), incluindo os a decidir`);
if (Object.keys(porCampo).length) { console.log('\nCampos obrigatórios faltando (nº de itens):'); Object.entries(porCampo).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`)); }
if (Object.keys(porAlerta).length) { console.log('\nAlertas (nº de itens):'); Object.entries(porAlerta).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`)); }
console.log(`\nPlanilha detalhada: ${path.relative(process.cwd(), out)}`);
