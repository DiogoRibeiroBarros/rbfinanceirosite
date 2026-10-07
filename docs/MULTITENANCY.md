# Multi-tenant

Cada usuário pertence a um tenant. Repositórios devem receber o contexto autenticado e obrigatoriamente filtrar por `tenant_id`. O frontend não pode escolher o tenant. A primeira versão usa D1 compartilhado com isolamento lógico e mantém uma abstração preparada para banco dedicado por tenant.
