# Arquitetura inicial

O novo sistema é independente do projeto desktop existente. Workers serve o site e a API; D1 armazena identidade, sessões e dados financeiros com `tenant_id`; Durable Objects coordenam sincronização por tenant; R2 será usado para backups e exportações.

Nenhuma rota financeira aceita `tenant_id` vindo do navegador. O tenant é obtido pela sessão autenticada no servidor.
