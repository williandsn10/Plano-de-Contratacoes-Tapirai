# Contexto para agentes (Codex)

Projeto: PCA (2027 e exercícios seguintes) da Prefeitura de Tapiraí-SP (UASG 987171), Lei 14.133/2021, layout CSV do TCE-SP.

## Regras
- Nunca invente código CATMAT/CATSER, PDM, grupo ou classe. A fonte é a API do compras.gov.br.
- Não altere valores de `data/seed.json` sem pedido; o total deve continuar R$ 35.240.000 (197 lançamentos).
- Sem dependências npm; JavaScript puro no front-end. Textos da interface em português do Brasil.

## Mapa
- Duas versões com a mesma interface: Google Apps Script (uso real, `apps-script/`, dados numa planilha) e servidor local (`server.js`, dados em `data/pca-<ano>.json`).
- `lib/dados.js`: rotas de dados (`/api/exercicios`, `/api/state?ano=`, `/api/items/:id?ano=&pos=`, `/api/items/excluir`, `/api/items/restaurar`, `/api/rev`, `/api/eu`) sobre um "store" síncrono; `lib/catalogo.js`: busca no catálogo. Usadas pelo `server.js` e pelo `apps-script/Code.gs`.
- `apps-script/`: só `Code.gs` e `appsscript.json` são editados à mão; o resto é gerado de `public/` e `lib/` por `npm run build-apps-script` (o `npm test` falha se estiver desatualizado).
- `public/app.js`: toda a interface. Painel e CSV derivam de `ITEMS` do exercício `ANO`; `save()` envia cada item com debounce. `api()` usa `google.script.run.rpc` quando roda no Google, senão `fetch`.
- Modelo do lançamento: `{id,pid,tipo,unidade,acao,acod,nat,natn,cat,valor,fichas,q,sug,st,resp,lin:[{d,t,cod,cd,grp,gn,pdm,pdmn,un,q,vu,dt,cp,ok,api}]}`. `cp` = categoria do item no PNCP (1 a 8; vazio = automática).
- `public/pncp.js`: regras do PNCP (8 categorias, campos obrigatórios, conferência). Usado pela interface e por `tools/conferir-pncp.js`; mantenha as regras só ali.

## Testes
`npm test` (build conferido, servidor + API falsa em `test/mock-api.js`, Apps Script com serviços imitados em `test/gas-mock.js`). Ao mexer na interface, teste também no navegador, nas duas versões (`npm start` e `node test/gas-servidor.js`).

## Ideias de evolução
Importar planilha dos setores; tela de histórico e de usuários no app; cálculo de totais por unidade requisitante; conferir CATMAT em lote.
