# Mapa funcional do RB Controle Financeiro

Fonte auditada somente para referência: `D:\Projetos\RB_Gestao_Financeira_Windows_portable`. Nenhum arquivo do projeto original foi alterado.

| Módulo | Desktop atual | Mobile atual | Backend atual | Novo Web | Novo API | Migração |
|---|---|---|---|---|---|---|
| Dashboard | `dashboard` com resumo mensal, saldos, receitas, despesas e movimentações | Tela inicial via WebView/controller | Estado local; API comercial separada | Interface já iniciada; substituir valores locais por consulta real | `/api/v1/dashboard` | Mapear agregados de `financial_records` |
| Transações | Receitas, despesas, filtros, recorrências e status | Consulta/sincronização de dados | Estado local e fila de sync | Criar lista/formulário responsivo | `/api/v1/transactions` | `entries` → `transactions` |
| Contas | Contas bancárias, saldo, limite especial, transferências e inativação | WebView + cache SQLite no rebuild | Não há CRUD financeiro no Worker novo | Criar página de contas | `/api/v1/accounts` | `bankAccounts` → `accounts` |
| Cartões | Cartões, compras, limites, fechamento, vencimento e faturas | WebView + cache local | Não há CRUD financeiro no Worker novo | Criar páginas de cartões/faturas | `/api/v1/cards`, `/api/v1/invoices` | `cards`, `cardTransactions`, `invoicePayments` |
| Investimentos | Carteira, aportes, resgates, rentabilidade e patrimônio | Domínio e sincronização no rebuild | Não há CRUD financeiro no Worker novo | Criar página de investimentos | `/api/v1/investments` | `investments`, `investmentMovements`, `patrimonySnapshots` |
| Salário | Proventos, descontos e líquido | Não é módulo principal do mobile | Estado local | Avaliar necessidade no SaaS | `/api/v1/salary` | `salaryRecords` |
| Empréstimos | Parcelas a pagar/receber, juros e quitação | Domínio local parcial | Não há CRUD financeiro no Worker novo | Criar página de empréstimos | `/api/v1/loans` | `loans` e parcelas derivadas |
| Assinaturas | Recorrências mensais e próximas cobranças | Dados via cache/sync | Licenciamento comercial separado | Criar página de recorrências | `/api/v1/recurrences` | `subscriptions` |
| Gastos da casa | Moradores, divisão, percentuais, dívidas e aprovação | Não identificado como tela principal | Estado local | Criar módulo compartilhado | `/api/v1/home-expenses` | `homeExpenses` |
| Categorias | Categorias por módulo e cores | Consumidas pelo WebView | Estado local | Criar CRUD de categorias | `/api/v1/categories` | `categories`, `categoryColors` |
| Instituições | Bancos, cores, logos e identificação automática | Reutiliza logos do app | Estado local | Criar catálogo protegido | `/api/v1/institutions` | `financialInstitutions` |
| Relatórios | Relatórios por módulo e exportação PDF | Impressão/compartilhamento | Local | Criar consultas e exportações | `/api/v1/reports` | Consultas agregadas por tenant |
| Configurações | Tema, backup, preferências e segurança de perfil | Armazenamento seguro e diagnóstico | Não há rota equivalente no Worker novo | Criar configurações do tenant | `/api/v1/settings` | `appSettings`, perfil e preferências |
| Perfis | Perfis locais, PIN/biometria e permissões por módulo | Conta comercial e perfil local | Usuários/sessões/licenciamento | Login e perfil online | `/api/v1/auth/*`, `/api/v1/profile` | `profiles` → `users` + `tenant_members` |
| Licenciamento | PRO/BUSINESS/VIP, ativação e limites | `CommercialPanel`, licença offline e atualização | Worker comercial original possui auth/licenças/admin | Tela de assinatura separada do financeiro | `/api/v1/licenses`, `/api/v1/subscription` | `commercial-config.json` + schema comercial |
| Dispositivos | Conta RB, sessões e pareamento | Android/desktop, instalação, offline | Worker comercial original possui installations/licenses | Lista e revogação | `/api/v1/devices` | `devices` + instalações comerciais |
| Sincronização | Fila local/ponte remota | `mobile-rebuild/src/sync` com SQLite, cursor e conflitos | Worker novo ainda não possui push/pull | Indicador de sync e conflitos | `/api/v1/sync/push`, `/api/v1/sync/pull` | Entidades locais → operações versionadas |
| Atualizações | Electron updater e GitHub Releases | Verificação `vMB.*` e instalador APK | Endpoints/releases no projeto original | Apenas página de versão/estado | `/api/v1/releases` | Preservar mecanismos atuais |

## Decisões da auditoria

- `mobile-rebuild` é a base mobile tecnicamente mais completa: usa SQLite, fila de sincronização, versão comercial, SecureStore e testes de domínio; `mobile/` é a versão anterior e deve ser tratada como legado até a migração.
- O desktop possui a maior parte das regras financeiras no `app/app.js`, mas os dados são locais e o código depende de Electron/preload; não deve ser publicado diretamente no navegador.
- O backend comercial original (`server/cloudflare/src/index.js`) tem autenticação, administração, licenças, dispositivos e assinaturas, mas não é o backend financeiro multi-tenant do novo Worker.
- O novo projeto deve extrair regras puras do desktop antes de copiar telas ou chamadas Electron.
