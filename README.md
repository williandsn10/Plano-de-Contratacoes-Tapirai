# Mesa do PCA – Prefeitura Municipal de Tapiraí (UASG 987171)

Aplicativo para elaborar o Plano de Contratações Anual (2027 e os exercícios seguintes) no layout do TCE-SP,
com busca de códigos CATMAT/CATSER na API de dados abertos do compras.gov.br.

Roda de dois jeitos, com a mesma interface:
- **Na web, pelo Google Workspace** (uso normal da equipe): Google Apps Script com login da conta da prefeitura e os dados numa planilha do Google. Instalação e atualização: [`apps-script/LEIA-ME.md`](apps-script/LEIA-ME.md).
- **No computador** (testes e desenvolvimento): servidor Node, dados em `data/`.

## Como rodar no computador
```
npm start          # Node 18 ou mais novo, sem dependências
```
Abra http://localhost:3000 (mude com `PORT=4000 npm start`). Para outras pessoas da rede usarem,
acesse pelo IP do computador que roda o servidor.

## O que faz
- **Exercícios**: o seletor na barra lateral troca o exercício (2027, 2028…). "+ Novo exercício…" cria um vazio ou importa os lançamentos de outro. Cada exercício tem seus próprios dados.
- **Login e histórico** (só na versão Google): entra quem está ativo na aba Usuarios da planilha; a aba Historico registra quem fez cada alteração.
- **Lançamentos**: criar, editar e excluir. Na lista, cada linha tem o botão Excluir, e as caixas de seleção permitem excluir vários de uma vez (só os que estão visíveis com os filtros atuais); sempre pede confirmação, e logo depois o aviso mostra o botão Desfazer por 12 s, que devolve os lançamentos na posição original. Cada lançamento se desdobra em itens com código, grupo/classe, PDM, quantidade, valor unitário e data.
- **Buscar no catálogo**: no item, o botão abre a busca (CATSER por nome do serviço; CATMAT por PDM e depois item). Digitar um código também consulta a API e preenche o resto.
- **Painel interativo**: calculado sempre a partir dos lançamentos. Clicar em KPI, natureza, unidade, mês ou grupo filtra a tela seguinte.
- **PCA consolidado**: alertas de pendência, prévia e download do CSV no layout do TCE-SP (20 colunas, `;`, UTF-8 com BOM). Respeita os filtros do painel.
- **Backup**: exportar/restaurar JSON na tela PCA consolidado (do exercício aberto). Restaurar aceita também o `data/seed.json`.
- **Categoria PNCP**: cada item tem as 8 categorias do PNCP (Material, Serviço, Obra, Serviços de Engenharia, Soluções de TIC, Locação de Imóveis, Alienação/Concessão/Permissão, Obras e Serviços de Engenharia). Vazio = automática (obra → 8, CATMAT → 1, CATSER → 2); auxílio-alimentação e aquisição de imóveis não têm automática. A coluna "Categoria do Item" do CSV usa essa categoria.
- **Pronto para o PNCP?** (tela PCA consolidado): mostra quantos itens têm os campos obrigatórios do PNCP, o que falta, os lançamentos sem itens e os a decidir; clicar abre o lançamento. Cada item mostra na gaveta o que falta. Botão para baixar as pendências em CSV.
- **Conferência PNCP pelo Terminal**: `npm run conferir-pncp` confere os campos obrigatórios do PNCP (API de Plano de Contratações) em cada item e gera `data/conferencia-pncp.csv` com o que falta por lançamento. Lê o exercício mais recente em `data/pca-<ano>.json` (ou o seed); aceita também um backup: `npm run conferir-pncp -- backup.json`.

## Estrutura
- `public/` – interface (`index.html`, `app.js`, `styles.css`), a mesma nas duas versões. No Google ela fala com o servidor por `google.script.run`; no computador, por `fetch`.
- `lib/dados.js` – rotas de dados (exercícios, lançamentos, exclusão e desfazer); `lib/catalogo.js` – busca no catálogo. Usadas pelo `server.js` e pelo Apps Script.
- `server.js` – servidor local: guarda cada exercício em `data/pca-<ano>.json` e o histórico em `data/historico.jsonl`. Na primeira execução, cria o 2027 a partir do `data/state.json` antigo (se houver) ou do seed.
- `apps-script/` – versão Google: `Code.gs` (planilha como banco, login, catálogo) e `appsscript.json`; o resto é gerado por `npm run build-apps-script`.
- `data/seed.json` – dados iniciais (197 lançamentos, R$ 35.240.000).
- `data/cache-*.json` – cópia local do catálogo (validade 30 dias).
- `test/` – `npm test` confere se `apps-script/` está atualizado, roda o servidor contra uma API falsa do catálogo e testa o `Code.gs` com os serviços do Google imitados (`test/gas-mock.js`). `node test/gas-servidor.js` abre a versão Google no navegador, sem conta Google.
- `public/pncp.js` – regras do PNCP (categorias e campos obrigatórios), usadas pela interface e pelo script.
- `tools/conferir-pncp.js` – conferência dos campos obrigatórios do PNCP pelo Terminal.

## Como o catálogo funciona
O servidor consulta `https://dadosabertos.compras.gov.br` (variável `CATALOGO_URL` muda a origem). Ele existe
como proxy porque a chamada direta do navegador pode ser bloqueada por CORS (não foi testado).
A API não filtrou texto de forma confiável (`descricaoItem=cadeira` retornou 0), então o servidor baixa uma vez
a lista de serviços e a de PDMs de material, guarda em cache e filtra localmente. Itens de material são buscados por PDM.
A primeira busca pode demorar (no teste, de 11 a 14 s por catálogo; numa conexão lenta, mais).

## Pontos a verificar
- **API real testada de ponta a ponta em 19/12/2026**: busca de serviços (3.029 ativos) e de PDMs de material (15.020 ativos), itens por PDM, consulta por código e código inexistente (404), pelo servidor e pela janela de busca no navegador. A primeira busca de cada catálogo levou de 11 a 14 s para montar a cópia local; as seguintes são imediatas. Se algo falhar, veja a mensagem na janela de busca e os endpoints em `server.js`.
- Os 8 códigos CATSER usados em `data/seed.json` e os 6 atalhos da tela Catálogo foram conferidos na API na mesma data: todos existem, estão ativos e o grupo bate.
- Convenção do TCE (do CSV de exemplo): material usa a **classe** como classificação superior; serviço usa o **grupo**.
- Datas desejadas das obras são sugestões. Códigos CATSER de transporte escolar/universitário e iluminação pública ainda não foram escolhidos: a busca por "transporte escolar" e por "iluminação" traz candidatos, mas "transporte universitário" e "iluminação pública" não retornam nada, e a escolha depende do setor. Nenhum código CATMAT está confirmado (o seed não usa CATMAT).
