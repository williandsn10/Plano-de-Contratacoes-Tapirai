'use strict';
/*
 * Gera os arquivos do Google Apps Script (pasta apps-script/) a partir do código do app:
 *   lib/catalogo.js -> Catalogo.gs      lib/dados.js -> Dados.gs
 *   public/index.html -> Index.html     public/styles.css -> Styles.html
 *   public/pncp.js -> Pncp.html         public/app.js -> App.html      public/brasao.png -> Brasao.html
 * Code.gs e appsscript.json são escritos à mão e não são tocados.
 * Uso: npm run build-apps-script        (gera)
 *      node tools/build-apps-script.js --check   (só confere se estão atualizados; usado pelo npm test)
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'apps-script');
const ler = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const AVISO = f => `ARQUIVO GERADO por tools/build-apps-script.js a partir de ${f}. Não edite aqui: edite ${f} e rode "npm run build-apps-script".`;

function semFimDeScript(nome, js) {
  if (/<\/script/i.test(js)) throw new Error(`${nome} contém "</script", o que quebraria a página do Apps Script`);
  return js;
}
function trocar(html, de, para) {
  if (!html.includes(de)) throw new Error(`public/index.html mudou: não achei ${JSON.stringify(de)}`);
  return html.split(de).join(para);
}

function gerar() {
  const out = {};
  out['Catalogo.gs'] = `/* ${AVISO('lib/catalogo.js')} */\n` + ler('lib/catalogo.js');
  out['Dados.gs'] = `/* ${AVISO('lib/dados.js')} */\n` + ler('lib/dados.js');
  out['Styles.html'] = `<!-- ${AVISO('public/styles.css')} -->\n<style>\n${ler('public/styles.css')}</style>\n`;
  out['Pncp.html'] = `<!-- ${AVISO('public/pncp.js')} -->\n<script>\n${semFimDeScript('pncp.js', ler('public/pncp.js'))}</script>\n`;
  out['App.html'] = `<!-- ${AVISO('public/app.js')} -->\n<script>\n${semFimDeScript('app.js', ler('public/app.js'))}</script>\n`;
  out['Brasao.html'] = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'public', 'brasao.png')).toString('base64');
  let h = ler('public/index.html');
  h = trocar(h, '<meta name="viewport" content="width=device-width, initial-scale=1">\n', ''); // o Apps Script põe pelo addMetaTag
  h = trocar(h, '<title>Mesa do PCA</title>\n', ''); // idem, pelo setTitle
  h = trocar(h, '<link rel="stylesheet" href="styles.css">', "<?!= include('Styles') ?>");
  h = trocar(h, 'src="brasao.png"', "src=\"<?!= include('Brasao') ?>\"");
  h = trocar(h, '<script src="pncp.js"></script>', "<?!= include('Pncp') ?>");
  h = trocar(h, '<script src="app.js"></script>', "<?!= include('App') ?>");
  out['Index.html'] = `<!-- ${AVISO('public/index.html')} -->\n` + h;
  return out;
}

const arquivos = gerar();
if (process.argv.includes('--check')) {
  const velhos = Object.keys(arquivos).filter(f => !fs.existsSync(path.join(OUT, f)) || fs.readFileSync(path.join(OUT, f), 'utf8') !== arquivos[f]);
  if (velhos.length) { console.error(`apps-script/ desatualizado (${velhos.join(', ')}). Rode: npm run build-apps-script`); process.exit(1); }
  console.log('apps-script/ atualizado.');
} else {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [f, txt] of Object.entries(arquivos)) fs.writeFileSync(path.join(OUT, f), txt);
  console.log('Gerados em apps-script/: ' + Object.keys(arquivos).join(', '));
}
