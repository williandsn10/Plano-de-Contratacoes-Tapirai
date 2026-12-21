'use strict';
/*
 * Roda a versão do Apps Script no computador, sem conta Google: entrega a página do doGet() com um
 * google.script.run de mentira que chama o Code.gs (serviços do Google imitados em test/gas-mock.js).
 * Serve para testar a interface no modo Google. Os dados ficam só na memória.
 * Uso: node test/gas-servidor.js [porta]   (ATRASO=ms simula a demora do Google; padrão 400)
 */
const http = require('http');
const { criar } = require('./gas-mock');
const PORTA = Number(process.argv[2]) || 3100, ATRASO = process.env.ATRASO ? Number(process.env.ATRASO) : 400;
const g = criar();
g.como(g.G.dono); g.chamar('configurar');
g.G.props.set('CATALOGO_URL', 'https://dadosabertos.compras.gov.br');

const SHIM = `<script>
(function () {
  function runner(ok, no) {
    return new Proxy({}, { get: function (_, k) {
      if (k === 'withSuccessHandler') return function (f) { return runner(f, no); };
      if (k === 'withFailureHandler') return function (f) { return runner(ok, f); };
      return function () {
        fetch('/rpc', { method: 'POST', body: JSON.stringify({ fn: k, args: [].slice.call(arguments) }) }).then(function (r) { return r.json(); })
          .then(function (j) { if (j.erro) { if (no) no(new Error(j.erro)); } else if (ok) ok(j.r); })
          .catch(function (e) { if (no) no(e); });
      };
    } });
  }
  window.google = { script: { get run() { return runner(); } } };
})();
</script>`;

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/rpc') {
    let b = ''; req.on('data', c => (b += c)).on('end', () => setTimeout(() => {
      let out;
      try { const { fn, args } = JSON.parse(b); if (fn !== 'rpc') throw new Error('função não exposta: ' + fn); out = { r: g.chamar('rpc', ...args) }; }
      catch (e) { out = { erro: e.message }; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out));
    }, ATRASO));
    return;
  }
  if (req.url.startsWith('/como?')) { g.como(decodeURIComponent(req.url.slice(6))); res.end('ok'); return; } // troca o usuário (testes)
  const p = g.chamar('doGet');
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(p.getContent().replace('<head>', `<head>\n<meta name="viewport" content="width=device-width, initial-scale=1"><title>${p.getTitle()}</title>${SHIM}`));
}).listen(PORTA, () => console.log(`Mesa do PCA (simulação do Apps Script) em http://localhost:${PORTA}  usuário: ${g.G.dono}`));
