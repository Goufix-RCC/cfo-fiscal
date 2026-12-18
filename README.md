# CFO Fiscal

Frontend de fiscalização de aulas e atividades com verificações de elegibilidade e intervalos.

## Desenvolvimento

O build usa o CSS da Consulta de Aulas e os módulos do Conselho. Clone os três repositórios nesta estrutura, a partir de um diretório de trabalho:

```sh
git clone https://github.com/Goufix-RCC/cfo-conselho.git
mkdir -p cfo-system
git clone https://github.com/Goufix-RCC/cfo-consulta-aulas.git cfo-system/frontend
git clone https://github.com/Goufix-RCC/cfo-fiscal.git cfo-system/cfo-fiscal
cd cfo-system/cfo-fiscal
npm ci
npm run dev
```

Acesse `http://127.0.0.1:4173`. Selecione a data, cole a listagem de gratificações do RCC System no campo indicado e clique em **Fiscalizar**. As pendências aparecem primeiro; os itens confirmados na base já vêm marcados no fim de cada checklist e contam no progresso. Itens que não se aplicam ficam ocultos.

A tela inicial carrega a escala quinzenal do CFO. Em **Aulas**, a ordem da escala fica em memória e sua data é preenchida automaticamente; **Registrar conclusão** é habilitado após a conferência de todos os itens aplicáveis. Use **Justificar** na linha para informar o motivo e confirmar. Em **Avaliações**, abra o formulário próprio da escala para registrar uma fiscalização feita no sistema de avaliações. Os registros são enviados ao mesmo macro usado pela escala original. **Consulta avulsa de aulas** permite consultar outras datas sem vincular uma ordem.

Quando o fórum identifica um nick pela sessão em `/forum`, a escala destaca as ordens desse fiscal. Use `?testUser=Nick` para escolher quais ordens destacar, inclusive fora do fórum. Qualquer usuário pode fiscalizar ou registrar uma ordem de outro fiscal.

Em cada registro, **Ver histórico do aluno** abre as aulas e atividades por matéria ou em ordem cronológica, com os registros mais recentes primeiro. A visualização destaca o registro fiscalizado e, quando houver, a aula que iniciou ou colocou em dúvida o ciclo. Registros posteriores também aparecem, identificados como posteriores à fiscalização.

## Dados e verificações

### Macro do boletim

Na planilha do boletim, abra **Extensões → Apps Script** e cole o conteúdo de [`boletim.gs`](boletim.gs). Em **Configurações do projeto → Propriedades do script**, defina `BOLETIM_SPREADSHEET_ID` com o ID entre `/spreadsheets/d/` e `/edit` na URL da planilha e `BOLETIM_SHEET_NAME` com o nome exato da aba. Implante como **Aplicativo da Web** com uma conta que possa editar a planilha.

A linha 1 da aba precisa ter estes cabeçalhos, em qualquer ordem: `Carimbo de data/hora`, `Nickname`, `Infrator`, `Cargo`, `Data`, `Infração`, `Descrição`, `Comprovação`, `Punição` e `Reincidência`.

O `POST` para a URL `/exec` recebe um objeto JSON. Envie a data do registro do boletim (hoje), no formato `AAAA-MM-DD`:

```json
{
  "nickname": "Fiscal",
  "infrator": "Professor",
  "cargo": "Professor",
  "data": "2026-11-23",
  "infracao": "Aplicação Errônea",
  "descricao": "Descrição da ocorrência",
  "comprovacao": "https://example.com/print.png",
  "punicao": "Advertência Verbal",
  "reincidencia": "Não"
}
```

O retorno é `{ "success": true, "rowNumber": 2 }` ou `{ "success": false, "message": "..." }`. A macro acrescenta a linha diretamente na aba e preenche o carimbo de data/hora na hora da gravação.

Configure `BOLETIM_MACRO_URL` em [`src/issue-config.js`](src/issue-config.js) com a URL `/exec` da implantação. O formulário **Encontrei um erro** só habilita o envio após identificar uma sessão autenticada no fórum. Ele usa o nick dessa sessão (`?testUser=` só afeta o destaque na escala), grava o boletim, registra a advertência e solicita o envio da MP, nessa ordem. Acompanhe o resultado de cada etapa no modal. A solicitação de MP não confirma a entrega: confira a caixa de saída, principalmente se o resultado for incerto.

- Consulta `classAttendances` no projeto `cfo-rcc`, da meia-noite da data selecionada até a meia-noite do dia seguinte, no UTC−03:00 usado pela importação. O histórico usa o mesmo índice `studentKey` + `classDate` descendente da consulta do CFO System.
- Busca aprovações estritamente anteriores na sequência Administração → Ciências Militares → Carreira Militar → Práticas Militares e Legislação. A partir de Ciências Militares, exige aprovação tanto na aula quanto na atividade de Administração. Para a própria atividade, verifica a aprovação anterior na aula de Administração. Histórico incompleto é sinalizado para conferência.
- Para cada registro fiscalizado, o último resultado da **aula** de Administração nos 30 dias anteriores determina o ciclo. Uma reprovação encerra o ciclo anterior e deixa as etapas seguintes pendentes até nova aprovação. A nova aprovação é o marco a partir do qual contam as etapas, reaplicações e intervalos; resultados da atividade não reiniciam o ciclo. O prazo é contado em relação à data do registro fiscalizado.
- Se a aula de Administração já estava aprovada e foi reaplicada com a atividade pendente, o fiscal confere se a reaplicação era devida. Se a nova aula consta como reprovada e o histórico segue com a atividade sem nova aprovação na aula, o checklist identifica a aplicação que gerou a dúvida e deixa o ciclo para conferência manual.
- A listagem é interpretada no navegador pelo parser do `cfo-conselho`. A comparação usa os nicks normalizados e confere se a patente/cargo atende ao mínimo de Aspirante a Oficial ou Analista. A Especialização Básica é conferida manualmente no RCC System, exceto para Aspirante a Oficial e Tenente.
- A partir da segunda aula, o checklist calcula se houve pelo menos 1h desde a aprovação na aula anterior e, se foi com o mesmo professor, pelo menos 12h. Uma reaplicação da mesma aula após reprovação fica isenta dos dois intervalos. O cálculo usa `date`, com fallback para `classDate`.
- O horário registrado pode ser o início ou, na falta dele, o carimbo da postagem. A duração precisa de revisão manual. Na reaplicação da atividade de Administração, o checklist verifica se houve uma nova aula entre as tentativas e, se só a atividade foi refeita, se a tentativa anterior consta como reprovada.

## Build, testes e instalação no fórum

`npm run build` gera `public/assets/app.js` e `public/assets/styles.css` com esbuild. O build usa o CSS de `../frontend/` e módulos de `../../cfo-conselho/src/`; mantenha os projetos nessas posições. `npm test` gera os bundles e verifica os carregadores, o checklist, a escala e a integração com o fórum por respostas simuladas. Para conferir o empacotamento sem publicar, execute `npm run build && npx wrangler deploy --dry-run`.

Para publicar `public/` em [cfo-fiscal.alifer.workers.dev](https://cfo-fiscal.alifer.workers.dev), execute `npm run deploy` com uma sessão autenticada na conta Cloudflare do Worker. Em seguida, cole [`forum/index.html`](forum/index.html) em uma página HTML personalizada do Forumeiros, sem usar o cabeçalho e o rodapé padrão do fórum.

O endereço do Cloudflare e o servidor local servem para conferir a interface. Para validar a identificação e o envio, abra a página personalizada com uma conta autenticada e use um destinatário e registros de teste: o fluxo também grava o boletim e a advertência.
