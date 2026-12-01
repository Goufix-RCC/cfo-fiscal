# CFO Fiscal

Frontend de fiscalização de aulas e atividades com os pontos de [`fiscal.txt`](../fiscal.txt) e as verificações de elegibilidade e intervalos.

```sh
cd cfo-fiscal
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

Preencha `BOLETIM_MACRO_URL` em [`issue-config.js`](issue-config.js) com a URL `/exec` antes de gerar o build. O formulário **Encontrei um erro** é usado dentro do fórum com uma sessão autenticada. Ele grava o boletim, registra a advertência e solicita o envio da MP, nessa ordem. Acompanhe o resultado de cada etapa no modal.

- Consulta `classAttendances` no projeto `cfo-rcc`, da meia-noite da data selecionada até a meia-noite do dia seguinte, no UTC−03:00 usado pela importação. O histórico usa o mesmo índice `studentKey` + `classDate` descendente da consulta do CFO System.
- Busca aprovações estritamente anteriores na sequência Administração → Ciências Militares → Carreira Militar → Práticas Militares e Legislação. A partir de Ciências Militares, exige aprovação tanto na aula quanto na atividade de Administração. Para a própria atividade, verifica a aprovação anterior na aula de Administração. Histórico incompleto é sinalizado para conferência.
- Para cada registro fiscalizado, o último resultado da **aula** de Administração nos 30 dias anteriores determina o ciclo. Uma reprovação encerra o ciclo anterior e deixa as etapas seguintes pendentes até nova aprovação. A nova aprovação é o marco a partir do qual contam as etapas, reaplicações e intervalos; resultados da atividade não reiniciam o ciclo. O prazo é contado em relação à data do registro fiscalizado.
- Se a aula de Administração já estava aprovada e foi reaplicada com a atividade pendente, o fiscal confere se a reaplicação era devida. Se a nova aula consta como reprovada e o histórico segue com a atividade sem nova aprovação na aula, o checklist identifica a aplicação que gerou a dúvida e deixa o ciclo para conferência manual.
- A listagem é interpretada no navegador pelo parser do `cfo-conselho`. A comparação usa os nicks normalizados e confere se a patente/cargo atende ao mínimo de Aspirante a Oficial ou Analista. A Especialização Básica é conferida manualmente no RCC System, exceto para Aspirante a Oficial e Tenente.
- A partir da segunda aula, o checklist calcula se houve pelo menos 1h desde a aprovação na aula anterior e, se foi com o mesmo professor, pelo menos 12h. Uma reaplicação da mesma aula após reprovação fica isenta dos dois intervalos. O cálculo usa `date`, com fallback para `classDate`.
- O horário registrado pode ser o início ou, na falta dele, o carimbo da postagem. A duração precisa de revisão manual. Na reaplicação da atividade de Administração, o checklist verifica se houve uma nova aula entre as tentativas e, se só a atividade foi refeita, se a tentativa anterior consta como reprovada.

## Build e testes

`npm run build` copia o CSS de `../frontend/` e o parser, o utilitário de texto e a lista de patentes de `../../cfo-conselho/src/`. Mantenha os projetos nessas posições ao gerar o build. Publique apenas `dist/` em uma hospedagem estática. `npm test` gera o build e verifica as regras do checklist.

Para atualizar [cfo-fiscal.goufix.dev](https://cfo-fiscal.goufix.dev), execute `npm test && npx wrangler deploy` nesta pasta, com uma sessão autenticada na conta Cloudflare da zona `goufix.dev`.
