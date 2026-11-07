# Homologação do RB Gestão

## Endereços

- Produção: `https://rbfinanceirosite-api.rbgestao.workers.dev/gestao`
- Homologação: `https://rbfinanceirosite-api-staging.rbgestao.workers.dev/gestao`

Os dois endereços servem a mesma aplicação RB Gestão. Dentro de **Configurações → Homologação**, a tela identifica o ambiente atual e permite abrir o outro ambiente no mesmo contexto de navegação.

## Isolamento

| Recurso | Produção | Homologação |
| --- | --- | --- |
| Worker | `rbfinanceirosite-api` | `rbfinanceirosite-api-staging` |
| D1 | `rbfinanceiro-prod` | `rbfinanceiro-staging` |
| Dados financeiros e sessões | Contas reais | Contas de teste isoladas |
| Durable Object de sincronização | Produção | Instância própria do Worker de homologação |

Nunca importe a base de produção para homologação sem uma solicitação específica e um processo de anonimização. A homologação foi criada vazia e recebeu apenas as migrações estruturais.

## Publicações registradas

### 2026-11-07 — Etapa 1, autenticação única

- Migração `0013_tenant_identity_access.sql` aplicada exclusivamente ao D1 `rbfinanceiro-staging`.
- Homologação publicada na versão `0dd38d2f-a515-4458-acec-38940dbeae7e`.
- Os testes da Etapa 1 usaram somente tenants e usuários sintéticos, com validação de login, permissões, isolamento, bloqueio, expiração por inatividade e preservação da migração.
- Nenhum deploy, migração ou alteração de segredos ocorreu em produção nesta etapa.

### 2026-11-06 — Preparação do ambiente

- Backup de produção criado antes da mudança em `tmp/production-backups/rbfinanceirosite-before-staging-2026-11-06-225829/rbfinanceiro-prod.sql`.
- As migrações `0001` a `0012` foram aplicadas com sucesso somente no D1 de homologação.
- Homologação publicada na versão `700c963c-8855-4c9b-aeee-4630e857fdcc`.
- Produção publicada na versão `61c41594-2dac-415e-b3ee-b8df838df142`, preservando os secrets e as variáveis existentes.
- `npm run typecheck`, `npm test` e `npm run verify:production` passaram; a verificação remota executou 27 checagens de somente leitura.

## Limitação conhecida

As credenciais de Mercado Pago e do monitor não foram copiadas para homologação. Isso é intencional: pagamentos e integrações externas reais não devem ser acionados por uma versão de teste. O fluxo de acesso, tenants, sincronização e os módulos financeiros são validados com dados de teste.

## Rotina de homologação

1. Publique e valide primeiro com `npm run deploy:staging` e `npm run verify:staging`.
2. Faça os testes funcionais em `/gestao` com uma conta de homologação.
3. Na Etapa 1, pare após a homologação e aguarde autorização explícita antes de qualquer produção ou alteração no Android.
