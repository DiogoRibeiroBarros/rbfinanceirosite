# Publicação 0.1.4 — 08/10/2026

Publicação autorizada pelo usuário: “Publique tudo que fez até agora e daqui para frente pode fazer tudo em produção”. O escopo operacional dessa autorização fica em `AGENTS.md`: alterações solicitadas neste repositório/Worker, sem destruição de bases nem extensão automática a outros aplicativos ou serviços.

## Produção

- Gestão: https://rbfinanceirosite-api.rbgestao.workers.dev/gestao
- Admin: https://rbfinanceirosite-api.rbgestao.workers.dev/admin
- Origem a informar no APK: https://rbfinanceirosite-api.rbgestao.workers.dev
- Worker: `rbfinanceirosite-api`.
- Conta Cloudflare: `4b149e2e214adfdd55f180d1b1b5d944`.
- D1: `rbfinanceiro-prod`, `34f15c8c-f3c6-44e2-9200-34f7686b29e5`.
- Worker version: `b9fb04c9-58fb-449c-ad89-2ab42a69a147`, ativa em 100% do tráfego.
- Deployment: `29968530-2649-4a5c-a9a3-77821028eb48`, `2026-10-08T17:05:12.768415Z`.
- Tag do Worker: `v0.1.4`.
- Última versão anterior: `64320599-b290-44d0-bdaf-487375d217b8` (0.1.3).

Comando aplicado: `npm run deploy -- --keep-vars --strict --tag v0.1.4 --message "Release 0.1.4 - pareamento mobile aprovado no site e parcelamento de faturas com juros"`.

As variáveis remotas foram preservadas e o modo estrito foi utilizado para detectar conflitos, conforme a [referência oficial do deploy](https://developers.cloudflare.com/workers/wrangler/commands/workers/). Credenciais e segredos não foram alterados.

## Migração e preservação

`npm run db:migrate:remote` aplicou somente `0006_mobile_pairing.sql`: seis tabelas novas e um índice, sem `DROP`, limpeza ou substituição de bases. A consulta posterior confirmou todas as tabelas e nenhuma migração pendente.

Contagens das tabelas existentes antes/depois da migração: cinco usuários, cinco tenants, 38 registros financeiros e dois dispositivos. Nenhuma conta ou movimentação real foi criada/alterada para testes de produção.

Bookmark D1 Time Travel obtido antes da migração: `0000001a-00000002-000050fe-2d4540eaeddba8585535bf41524c458a`. Nenhuma restauração foi executada. Reverter o código do Worker não reverte automaticamente as alterações do banco.

## Entregas

- Link e código temporário na aba Configurações → Sistema para solicitar aprovação do APK existente.
- Aprovação/negação e gestão real do acesso dos celulares vinculados.
- Protocolo v2, sessão HttpOnly no WebView e sincronização bidirecional por conta com proteção de versão, recibos idempotentes e preservação de rascunhos.
- Proteção contra envio de filas antigas de outro vínculo/conta ao servidor.
- Compra parcelada compromete o limite pelo total; fatura pode ser parcelada com juros totais e cobranças nas competências seguintes, sem débito bancário automático.
- Pagamento efetivo continua separado, com preservação de pagamentos anteriores e fechamento dos centavos na última parcela.
- Logos, ícones, temas e bases existentes preservados.

Os principais arquivos alterados são o núcleo `app.js`, os adaptadores web/móvel, `src/mobile.ts`, `src/index.ts`, a migração 0006, o roteamento Wrangler e os testes. Os guias `card-invoices.md` e `mobile-site-pairing.md` descrevem as regras e as limitações.

## Validação

- Typecheck: aprovado.
- Empacotamento `wrangler deploy --dry-run`: aprovado.
- Suíte completa no D1 local: 47 testes aprovados, sem exclusões.
- `npm run verify:production`: 26 verificações remotas somente leitura aprovadas; 14 páginas/assets comparados por SHA-256, health e identidade v2 online, bootstrap correto, sete rotas protegidas com HTTP 401 sem credenciais e rota v2 inexistente com JSON 404.
- Deploy confirmado em 100% do tráfego e migração remota sem pendências.
- `git diff --check`: aprovado; apenas avisos de conversão LF/CRLF do ambiente Windows.

O script `scripts/verify-production.mjs` pode ser repetido sem criar clientes, vínculos, sessões ou lançamentos. A suíte de integração que cria contas sintéticas continua restrita ao Worker local.

## Limitações explícitas

Não houve compilação/republicação do APK, teste em aparelho físico ou nova inspeção visual em navegador. O pareamento real no telefone permanece como validação manual. O APK legado ainda usa cache/fila nativos únicos; não foi transformado em cliente multissessão. O CRUD demonstrativo do painel administrativo não foi refeito nesta versão.
