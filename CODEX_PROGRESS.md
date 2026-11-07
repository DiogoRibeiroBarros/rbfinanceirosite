# Etapa 1 — autenticação do site e homologação

## Regras desta etapa

- Branch: `codex/stage1-site-homologation`.
- Escopo: site, API e backend de autenticação.
- Não alterar o aplicativo Android.
- Não publicar em produção.

## Estado inicial confirmado

- O site `/gestao` já possui uma primeira tela de e-mail e senha, porém o aplicativo web ainda exibe uma segunda autenticação por perfil/PIN.
- A API atual associa um único usuário a cada `tenant_id`; ainda não há associação segura de vários usuários ao mesmo tenant.
- A homologação já possui Worker, D1 e Durable Object próprios: `rbfinanceirosite-api-staging` e `rbfinanceiro-staging`.
- A base de produção foi exportada antes das alterações anteriores; a homologação não recebeu dados reais.

## Concluído nesta retomada

- Migração aditiva `0013_tenant_identity_access.sql`: associações explícitas de usuários ao tenant, permissões por usuário, política de inatividade e atividade de sessão. Perfis financeiros antigos foram preservados e não foram vinculados automaticamente.
- Login do site permanece somente com e-mail e senha; o preenchimento automático do navegador não envia o formulário. A antiga tela por perfil/PIN não é mais acionada pelo fluxo web.
- O titular passou a administrar usuários, bloqueios, permissões por módulo e o prazo de inatividade pela tela **Minha conta**.
- Licença e assinatura do titular são exibidas também aos membros do mesmo tenant, sem misturar tenants.
- Migração aplicada apenas em `rbfinanceiro-staging`; deploy somente no Worker `rbfinanceirosite-api-staging`.
- Versão de homologação: `0dd38d2f-a515-4458-acec-38940dbeae7e`.
- Validações concluídas: `npm run typecheck`, `npm test` (76 aprovados, 4 integrações externas ignoradas), `npm run verify:staging` (27 verificações), e testes remotos com contas sintéticas para login do titular/membro, permissões, isolamento entre tenants, bloqueio com revogação de sessão, inatividade e migração.

## Próximos passos

1. Registrar os commits da Etapa 1 no branch de homologação.
2. Entregar a URL e os resultados para revisão do usuário.
3. Aguardar autorização explícita antes de iniciar a Etapa 2 (Android).

## Pendências conhecidas

- Credenciais de Mercado Pago e de monitor não serão copiadas para homologação, para evitar cobranças e integrações reais durante testes.
- Nenhum deploy de produção foi feito nesta etapa. O aplicativo Android não foi modificado.
