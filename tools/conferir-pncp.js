'use strict';
/*
 * Conferência dos campos obrigatórios do PNCP contra os lançamentos do PCA.
 * Uso: npm run conferir-pncp [-- caminho/do/arquivo.json] [ano]
 *   Sem arquivo, lê o exercício mais recente do servidor local (data/pca-<ano>.json) ou data/seed.json.
 *   Na versão web (Google), baixe o backup na tela PCA consolidado e informe o arquivo.
 *   Também aceita um backup exportado pelo app ({items:[...]}).
 *   Gera data/conferencia-pncp.csv (abre no Excel/Numbers/LibreOffice) e mostra um resumo.
 * As regras ficam em public/pncp.js, as mesmas que a tela "PCA consolidado" usa.
 */
const fs = require('fs');
const path = require('path');
const PNCP = require('../public/pncp.js');

const ROOT = path.join(__dirname, '..');
const arg = process.argv[2];
const locais = fs.readdirSync(path.join(ROOT, 'data')).filter(f => /^pca-\d{4}\.json$/.test(f)).sort();
const src = arg ? path.resolve(arg) : path.join(ROOT, 'data', locais.length ? locais[locais.length - 1] : 'seed.json');
const ANO = Number(process.argv[3]) || Number((path.basename(src).match(/(\d{4})/) || [])[1]) || PNCP.ANO;
const raw = JSON.parse(fs.readFileSync(src, 'utf8'));
const ITEMS = Array.isArray(raw) ? raw : raw.items;
if (!Array.isArray(ITEMS)) { console.error('Arquivo sem lista de lançamentos: ' + src); process.exit(1); }

const { rows, tot, porCampo, porAlerta } = PNCP.conferir(ITEMS, ANO);
const out = path.join(ROOT, 'data', 'conferencia-pncp.csv');
fs.writeFileSync(out, '\ufeff' + PNCP.csv(rows));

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
const lista = (t, m) => { if (!Object.keys(m).length) return; console.log(`\n${t} (nº de itens):`); Object.entries(m).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`)); };
lista('Campos obrigatórios faltando', porCampo);
lista('Alertas', porAlerta);
console.log(`\nPlanilha detalhada: ${path.relative(process.cwd(), out)}`);
