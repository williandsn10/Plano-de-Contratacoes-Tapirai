# Contexto para agentes (Codex)

Projeto: PCA 2027 da Prefeitura de Tapiraí-SP (UASG 987171), Lei 14.133/2021, layout CSV do TCE-SP.

## Regras
- Nunca invente código CATMAT/CATSER, PDM, grupo ou classe. A fonte é a API do compras.gov.br.
- Não altere valores de `data/seed.json` sem pedido; o total deve continuar R$ 35.240.000 (197 lançamentos).
- Sem dependências npm; JavaScript puro no front-end. Textos da interface em português do Brasil.

## Mapa
- `server.js`: estado em `data/state.json` (`{rev, items}`), rotas `/api/state`, `/api/items/:id`, `/api/catalogo/*`.
- `public/app.js`: toda a interface. Painel e CSV derivam de `ITEMS`; `save()` envia cada item com debounce.
- Modelo do lançamento: `{id,pid,tipo,unidade,acao,acod,nat,natn,cat,valor,fichas,q,sug,st,resp,lin:[{d,t,cod,cd,grp,gn,pdm,pdmn,un,q,vu,dt,cp,ok,api}]}`. `cp` = categoria do item no PNCP (1 a 8; vazio = automática).
- `public/pncp.js`: regras do PNCP (8 categorias, campos obrigatórios, conferência). Usado pela interface e por `tools/conferir-pncp.js`; mantenha as regras só ali.

## Testes
`npm test` (servidor + API falsa em `test/mock-api.js`). Ao mexer na interface, teste também no navegador.

## Ideias de evolução
Importar planilha dos setores; histórico de alterações; login; cálculo de totais por unidade requisitante; conferir CATMAT em lote.
