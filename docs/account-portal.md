# Central Minha Conta

## Origem e fidelidade visual

O cartão foi reconstruído usando `app/commercial-ui.js` e as regras `commercial-*` de `app/styles.css` do repositório desktop `DiogoRibeiroBarros/rbcontrolefinanceiro`, referência `c54d5dd24c0c733efaf748af9a6ddaf01354c277` (2.4.36). Não há mais um segundo cartão sobreposto nem uma central de abas substituindo a referência.

O navegador usa `web-account-service.js` no lugar do bridge Electron. Ele mantém o contrato `commercial.call` e consulta a conta autenticada na API. Nome, e-mail, plano, vencimento e quantidade de dispositivos não são dados fixos da imagem.

O botão adicional **Importar dados locais**, solicitado anteriormente, fica na segunda linha de ações. Perfil, dispositivos, assinatura e importação abrem janelas sem modificar o layout principal.

## Implementado

- Perfil autenticado isolado por `tenant_id`/`user_id`.
- Edição de nome, telefone e URL de avatar.
- Alteração de senha com encerramento das outras sessões.
- Consulta de plano, status e vencimento resolvidos pelo backend.
- Consulta e desconexão de dispositivos autorizados.
- Consulta de sessões ativas.
- Histórico de pagamentos, sem inventar cobranças quando o provedor não retornou registros.
- Auditoria de alterações de perfil e senha.
- Registro do navegador atual como dispositivo, associado à sessão autenticada.
- Importação de JSON exportado pelo desktop para a base autenticada, com cópia recuperável do armazenamento local anterior.
- Correção do login web após a remoção do cabeçalho antigo.

## Endpoints

- `GET /api/v1/account`
- `PUT /api/v1/account/profile`
- `POST /api/v1/account/password`
- `GET /api/v1/account/subscription`
- `GET /api/v1/account/devices`
- `POST /api/v1/account/devices/:id`
- `POST /api/v1/account/sessions/:id`
- `POST /api/v1/account/device`
- `POST /api/v1/import/desktop`

## Validação local

- `npm run typecheck` e verificação sintática dos três scripts de conta/adaptação.
- `wrangler deploy --dry-run`: compilação de prévia aprovada, sem publicação.
- `RB_ACCOUNT_TEST_URL=http://127.0.0.1:8787 npm test`: sete testes aprovados, incluindo perfil, importação e revogação entre duas contas isoladas.
- Navegador: atualização de licença, consulta de dispositivos/sessões, edição de perfil, saída/novo login e importação de `tests/fixtures/desktop-import.json`.
- Ações com integração ausente exibem erro explícito. Não confirmam envio de e-mail nem pagamento fictício.
- Testes visuais em desktop e celular; dados usados são sintéticos, no D1 local.
- Desktop 1440 × 900: um cartão de 980 px, sem transbordamento horizontal. Celular 390 × 844: cartão e janela de perfil dentro da largura disponível.
- Versão do site: 0.1.1. A versão 2.4.36 exibida no componente identifica a interface desktop de referência, não um APK novo.

## Migração

`database/migrations/0005_account_portal.sql` cria `user_profiles` e `subscription_payments`. Foi validada no D1 local e aplicada ao `rbfinanceiro-prod` após a autorização explícita de publicação. Não remove dados existentes.

## Publicação

- Código enviado à branch `main` de `DiogoRibeiroBarros/rbfinanceirosite`.
- Worker de produção: `rbfinanceirosite-api`.
- Acesso: `https://rbfinanceirosite-api.rbgestao.workers.dev/gestao`.
- A conferência de produção identificou e corrigiu o encaminhamento de `/health`, que estava retornando o HTML da SPA.
- A correção de publicação é a versão 0.1.2; o componente visual permanece o mesmo da versão 0.1.1 validada acima.

## Pendências para produção

- Configurar envio de verificação de e-mail. A implementação desktop de referência também não envia mensagens nesse endpoint.
- Configurar `TERMS_URL` e `PRIVACY_URL` com documentos públicos reais.
- Configurar o provedor de pagamentos e seus segredos no Worker.
- Criar webhook com assinatura, idempotência e atualização de `subscription_payments`/`users`.
- Modelar organizações Business, convites e permissões por membro antes de habilitar a aba de equipe.
