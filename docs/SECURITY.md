# Segurança

- Tokens são armazenados somente como hash SHA-256 no D1.
- Segredos serão configurados com `wrangler secret`, nunca no Git.
- Toda operação financeira deve usar contexto autenticado e tenant.
- Auditoria, revogação de dispositivos e expiração de sessão são obrigatórias.
