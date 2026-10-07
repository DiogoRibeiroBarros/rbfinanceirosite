# Mapeamento de dados: desktop para SaaS

Este documento registra o mapeamento inicial observado no estado local do desktop. Ele não executa importação e não modifica o banco original.

## Armazenamento local observado

O desktop mantém um estado de perfil com listas financeiras e preferências no `localStorage`/serviços locais. As chaves de negócio identificadas em `app/app.js` são:

- `entries`
- `bankAccounts`
- `bankTransactions`
- `cards`
- `cardTransactions`
- `invoicePayments`
- `financialInstitutions`
- `savingsBoxes`
- `savingsMovements`
- `investments`
- `investmentMovements`
- `patrimonySnapshots`
- `loans`
- `subscriptions`
- `salaryRecords`
- `categories`
- `categoryColors`
- `investmentCategories`
- `homeExpenses`
- `auditLog`

## Destino inicial no SaaS

| Origem desktop | Destino SaaS | Observação |
|---|---|---|
| `profile.id` / perfil local | `users.id` + `tenant_members.user_id` | O usuário deve pertencer a um tenant obtido pela sessão. |
| `entries` | `transactions` | Preservar tipo, categoria, data, valor, status e recorrência. |
| `bankAccounts` | `accounts` | Saldo e limite especial permanecem campos da conta. |
| `bankTransactions` | `account_movements` ou `transactions` | Decidir após validar regras de transferência e saldo. |
| `cards` | `cards` | Preservar banco, limite, fechamento e vencimento. |
| `cardTransactions` | `card_transactions` | Compras não devem alterar saldo operacional diretamente. |
| `invoicePayments` | `invoice_payments` | Pagamento de fatura deve ser idempotente. |
| `financialInstitutions` | `institutions` | Logos e metadados não devem depender de Electron. |
| `savingsBoxes` | `savings_boxes` | Caixinha é reserva/movimentação interna, não receita externa. |
| `savingsMovements` | `savings_movements` | Associar à conta de origem e ao tenant. |
| `investments` | `investments` | Separar patrimônio investido do saldo disponível. |
| `investmentMovements` | `investment_movements` | Aportes, resgates, rendimentos e taxas. |
| `patrimonySnapshots` | `patrimony_snapshots` | Série temporal para relatórios. |
| `loans` | `loans` + `loan_installments` | Parcelas e quitação devem manter o sentido pagar/receber. |
| `subscriptions` | `recurrences` | Recorrência financeira distinta de assinatura comercial. |
| `salaryRecords` | `salary_records` | Módulo opcional, preservado para compatibilidade. |
| `categories` / `categoryColors` | `categories` | Cores e módulo devem ser tenant-scoped. |
| `homeExpenses` | `home_groups`, `home_residents`, `home_bills`, `home_debts` | Divisão percentual e divisão igualitária precisam de regras explícitas. |
| `auditLog` | `audit_events` | Registrar usuário, tenant, dispositivo e ação sem dados sensíveis. |

## Regras de importação

1. O export será um JSON versionado, nunca uma cópia direta do SQLite/localStorage.
2. O importador validará tipos, IDs, datas, valores em centavos e referências antes de gravar.
3. Todas as linhas receberão o `tenant_id` do tenant autenticado; um `tenant_id` vindo do arquivo não autoriza acesso.
4. IDs originais serão mantidos quando não houver colisão; caso exista colisão, será criado um mapa de IDs e um relatório.
5. A importação ocorrerá em lotes idempotentes com `operation_id`.
6. Nenhuma migração executará `DROP`, exclusão geral ou reset de dados.
