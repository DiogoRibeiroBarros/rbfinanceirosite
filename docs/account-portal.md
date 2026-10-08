# Central Minha Conta

## Implementado

- Perfil autenticado isolado por `tenant_id`/`user_id`.
- Edição de nome, telefone e URL de avatar.
- Alteração de senha com encerramento das outras sessões.
- Consulta de plano, status e vencimento resolvidos pelo backend.
- Consulta e desconexão de dispositivos autorizados.
- Consulta de sessões ativas.
- Histórico de pagamentos, sem inventar cobranças quando o provedor não retornou registros.
- Auditoria de alterações de perfil e senha.

## Endpoints

- `GET /api/v1/account`
- `PUT /api/v1/account/profile`
- `POST /api/v1/account/password`
- `GET /api/v1/account/subscription`
- `GET /api/v1/account/devices`
- `POST /api/v1/account/devices/:id`
- `POST /api/v1/account/sessions/:id`

## Migração

`database/migrations/0005_account_portal.sql` cria `user_profiles` e `subscription_payments`. A migração foi validada apenas no D1 local; não foi executada no banco remoto.

## Pendências para produção

- Configurar o provedor de pagamentos e seus segredos no Worker.
- Criar webhook com assinatura, idempotência e atualização de `subscription_payments`/`users`.
- Modelar organizações Business, convites e permissões por membro antes de habilitar a aba de equipe.
- Publicar a migração e o Worker somente após autorização explícita.
