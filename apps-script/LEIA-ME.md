# Mesa do PCA no Google Workspace (Apps Script)

O app roda como **App da Web** do Google Apps Script, com login da conta da prefeitura. Os dados ficam numa
**planilha do Google** no Drive de `licitacoes@tapirai.sp.gov.br`. Ninguém precisa instalar nada: basta abrir o link.

- Só entra quem está **ativo na aba Usuarios** da planilha (a conta dona sempre entra).
- Cada exercício (2027, 2028…) é uma aba `PCA <ano>` da planilha. Um exercício novo começa vazio ou importa os lançamentos de outro.
- A aba **Historico** registra quem salvou, excluiu, desfez ou restaurou, e quando.
- A busca no catálogo usa a mesma API do compras.gov.br. A cópia do catálogo fica na aba oculta `_cache` (vale 30 dias).

Nesta pasta, `Code.gs` e `appsscript.json` são escritos à mão. Os outros arquivos são **gerados** a partir de
`public/` e `lib/` por `npm run build-apps-script`: não edite esses aqui.

## Instalação (uma vez, uns 15 minutos)

Faça tudo **logado como `licitacoes@tapirai.sp.gov.br`**. A conta que publica é a dona dos dados: se fosse uma
conta pessoal e a pessoa saísse da prefeitura, o sistema pararia.

1. Abra <https://script.google.com>, clique em **Novo projeto** e renomeie para **Mesa do PCA**.
2. Clique na engrenagem (**Configurações do projeto**) e marque **Mostrar o arquivo de manifesto "appsscript.json" no editor**.
3. Volte ao **Editor** (`< >`) e crie os arquivos abaixo, colando em cada um o conteúdo do arquivo com o mesmo
   nome desta pasta (no GitHub: abra o arquivo e use o botão de copiar). O editor acrescenta a extensão sozinho.
   - **Script** (botão `+` → Script): `Code` (substitui o conteúdo do `Código.gs` que vem pronto, e pode renomeá-lo), `Catalogo`, `Dados`.
   - **HTML** (botão `+` → HTML): `Index`, `Styles`, `Pncp`, `App`, `Brasao`.
   - Substitua também o conteúdo de `appsscript.json`.
4. Salve (Ctrl+S ou ⌘+S). Na barra de cima, escolha a função **configurar** e clique em **Executar**.
   O Google pede autorização: **Revisar permissões** → conta licitacoes@ → **Permitir**.
   (Se aparecer "O Google não verificou este app", clique em **Avançado** → **Acessar Mesa do PCA**. É normal para scripts próprios.)
   No **Registro de execução** aparece o link da planilha **Mesa do PCA - dados**, criada no Drive da conta.
5. Clique em **Implantar** → **Nova implantação** → engrenagem → **App da Web**:
   - **Executar como**: Eu (licitacoes@tapirai.sp.gov.br)
   - **Quem pode acessar**: Qualquer pessoa em tapirai.sp.gov.br (o nome exato depende do domínio)
   - **Implantar**. Copie o **URL do app da Web** (termina em `/exec`). Esse é o endereço do sistema.
6. Na planilha, aba **Usuarios**, inclua o e-mail de cada pessoa da equipe de licitações, com **SIM** na coluna Ativo.
   Para tirar o acesso, troque para **NÃO** (vale em até 2 minutos).
7. Abra o endereço do app. Na primeira vez ele pede para criar o exercício: crie **2027** (vazio).
8. Traga os dados atuais: no Mac, no app local, tela **PCA consolidado** → **Backup (JSON)**. No app da web, mesma tela →
   **Restaurar backup** e escolha esse arquivo. (Se nunca editou nada no Mac, pode usar o `data/seed.json` do projeto.)

## Atualizar depois de uma mudança no código

1. Cole nos arquivos do editor o novo conteúdo dos que mudaram nesta pasta e salve.
2. **Implantar** → **Gerenciar implantações** → lápis da implantação → **Versão: Nova versão** → **Implantar**.
   O endereço continua o mesmo.

(Opcional, para quem usa Terminal: a ferramenta `clasp` do Google envia a pasta inteira de uma vez,
`npx @google/clasp login` e `npx @google/clasp push` dentro de `apps-script/`, depois de `clasp clone <id do script>`.)

## Cuidados

- **Não edite as abas `PCA <ano>` à mão.** A coluna `dados` guarda o lançamento completo e é ela que o app lê; as outras
  colunas são só para consulta. A planilha avisa antes de qualquer edição nessas abas. Olhar, filtrar e copiar pode.
- **Cópias de segurança**: o Google guarda versões da planilha (Arquivo → Histórico de versões), e o botão **Backup (JSON)** continua no app.
- **Limites do Google** (conta Workspace): cada chamada pode durar até 6 minutos e há 100 mil consultas externas por dia.
  Para uma equipe pequena, sobra muito. Duas pessoas salvando ao mesmo tempo é seguro: as gravações entram em fila.
- O app confere a lista de mudanças a cada 30 segundos; o que outra pessoa salvou aparece sozinho.
- A primeira busca no catálogo depois da instalação monta a cópia e pode levar uns 20 segundos.

## O que ainda precisa ser conferido no Google

Testado aqui com uma simulação dos serviços do Google (`npm test` e `node test/gas-servidor.js`), não numa conta real:
- **Baixar CSV, Backup e pendências do PNCP**: o app roda dentro de um quadro do Google; se o arquivo não baixar, avise.
- **Copiar CSV**: a área de transferência pode ser bloqueada no quadro; o app tenta um segundo jeito.
- Se o administrador do Workspace restringir a publicação de apps da Web ou o acesso a serviços externos, o passo 5 ou a busca no catálogo podem ser bloqueados: aí é com a TI.
