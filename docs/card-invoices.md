# Cartões e parcelamento de fatura — versão 0.1.4

Alterações em `public/app-clone/app.js`, com ajustes responsivos limitados às ações de fatura em `brand-theme.css`. Publicadas em produção na versão 0.1.4 em 08/10/2026, após autorização do usuário. Não foram alterados os arquivos do aplicativo Windows nem gerado outro APK. Detalhes em `release-0.1.4.md`.

## Como usar

1. Abra **Faturas** e escolha a competência desejada.
2. Clique em **Parcelar fatura**.
3. Informe o valor a parcelar, a quantidade de parcelas e os **juros totais (%)**.
4. Confira a prévia e confirme o parcelamento.
5. Consulte as parcelas nas competências seguintes. Elas permanecem em aberto até registrar um pagamento.

Os juros são aplicados uma única vez ao principal: `total = principal × (1 + juros / 100)`. Não são juros mensais, taxa efetiva bancária ou cálculo de juros compostos. A interface informa essa regra explicitamente. A primeira parcela entra no mês seguinte à fatura de origem; o mês selecionado define a competência, não a data do computador.

Exemplo: R$ 1.000,00 com 10% de juros totais, em três parcelas, gera R$ 366,66, R$ 366,66 e R$ 366,68 nas três próximas faturas. O saldo da conta não muda ao parcelar. O limite comprometido passa a R$ 1.100,00, sem somar novamente os R$ 1.000,00 originais.

## Regras de contabilização

- Compra parcelada compromete o limite pelo valor total desde a compra, inclusive quando a primeira cobrança é posterior. O antigo seletor de consumo de apenas uma parcela foi removido.
- Mudar a competência não libera limite de uma compra não paga. Só pagamentos efetivamente registrados liberam o valor correspondente.
- Compra recorrente sem parcelamento acumula apenas cobranças incorridas, não todas as cobranças futuras.
- Parcelar transfere o principal para as próximas faturas e inclui os juros no compromisso do cartão. Não cria lançamento de despesa nem débito bancário.
- Pagamentos parciais anteriores são preservados, inclusive IDs e datas dos lançamentos bancários. O parcelamento pode usar apenas o saldo restante.
- É possível parcelar somente parte da fatura. O restante continua em aberto na origem; pagar esse restante não apaga as parcelas futuras.
- **Pagar** continua sendo uma operação explícita, exige conta bancária ativa e debita somente o pagamento registrado. O formulário mantém o modelo existente de um registro de pagamento por cartão/competência: ao editar, o valor informado substitui o total pago daquele registro, não é um segundo pagamento cumulativo.
- Centavos que não podem ser divididos igualmente são ajustados na última parcela, conservando o total nos cards e relatórios.
- Um plano sem parcelas pagas pode ser editado sem duplicação. Edição retroativa é bloqueada quando parcelas futuras já foram pagas ou reparceladas.
- Compras vinculadas e lançamentos gerados pelo parcelamento não podem ser excluídos/editados pelo formulário comum de compras; isso evita apagar a dívida sem desfazer o vínculo.
- Pagamentos antigos com o modo legado `Parcelamento` não são convertidos nem têm seus débitos apagados automaticamente.

## Validação

`tests/card-invoices.test.mjs` verifica limite, parcelas, centavos, juros, saldo, pagamentos parciais, edição, reparcelamento, erros e preservação do histórico. A integração local também envia o parcelamento do site ao celular e um pagamento do celular ao site, verificando a base da outra conta intacta.

Suíte completa: 47 testes aprovados com D1 local, sem exclusões. TypeScript e empacotamento do Worker também foram verificados. Após a publicação, 26 verificações remotas somente leitura passaram, incluindo comparação de SHA-256 dos arquivos. Não houve teste físico em Android nem nova inspeção visual em navegador nesta alteração; esses testes não devem ser apresentados como realizados.
