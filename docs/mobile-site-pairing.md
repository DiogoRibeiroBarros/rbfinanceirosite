# Conexão do APK ao site — versão 0.1.4

O site implementa o protocolo v2 utilizado pelo APK existente em `mobile-rebuild` do repositório desktop. O vínculo, a aprovação e a base financeira passam pelo Worker e pelo D1 já configurados. Não foi acrescentado outro provedor, servidor local permanente ou dependência de Tailscale.

**Status:** publicado em produção na versão 0.1.4 em 08/10/2026, após autorização explícita do usuário. A migração 0006 foi aplicada ao D1 de produção. Versão ativa e validações registradas em `release-0.1.4.md`. A autorização para futuras publicações no escopo deste projeto está registrada em `AGENTS.md`.

## Acesso

- Site: https://rbfinanceirosite-api.rbgestao.workers.dev/gestao
- Link a informar no APK: https://rbfinanceirosite-api.rbgestao.workers.dev
- No site, abra **Configurações → Sistema → Conecte seus dispositivos ao site**.
- Gere e copie o código de seis números. Ele vale por 15 minutos e não é uma autorização de acesso por si só.
- No APK, a tela ainda se chama **Conectar ao desktop**: informe o link acima, o código e o nome do celular.
- Aprove a solicitação no site em até cinco minutos. O APK consulta a aprovação e conclui o vínculo automaticamente.
- O computador não precisa permanecer ligado. O responsável pode inativar, bloquear, reativar ou revogar o celular pelo site.

Não publique um código fixo em documentação ou chat: cada conta gera seu próprio código temporário.

## Arquivos e dados

- `src/mobile.ts`: aprovação, autenticação de aparelho, bootstrap WebView e sincronização v2.
- `database/migrations/0006_mobile_pairing.sql`: seis tabelas novas e um índice. A migração é aditiva, não apaga tabelas ou bases existentes.
- `src/index.ts`: roteamento v2 e importação desktop integrada ao snapshot canônico.
- `wrangler.jsonc`: roteia `/v2/*` e `/mobile` pelo Worker antes do fallback HTML.
- `public/app-clone/web-pairing.js`: link, código, pedidos e celulares no painel de configurações.
- `web-sync.js`: carrega a base da conta antes do aplicativo, envia alterações e consulta atualizações.
- `mobile-client.js`: adapta a interface do site ao WebView e à fila/cache nativos já existentes.
- `app.js`, `index.html`, `web-adapter.js` e `brand-theme.css`: integração de inicialização, armazenamento por conta e apresentação.
- `package.json`: corrige o nome do D1 no comando de migração local; não muda dependências.
- `tsconfig.json`: inclui o novo módulo no typecheck.

Os clientes permanecem isolados por `tenant_id` resolvido da sessão ou da credencial, nunca por um identificador fornecido pelo cliente. O token do aparelho é distinto da sessão do dono; não administra clientes nem a conta. Códigos possuem expiração e limite de tentativas; segredos e tokens são armazenados como hashes. A sessão WebView usa cookie HttpOnly e Secure em HTTPS.

Base financeira: snapshot por conta, com versão, recibo de operação e atualização atômica no D1. Atualizações simultâneas produzem conflito, em vez de sobrescrever silenciosamente uma versão mais nova. Uma resposta perdida pode ser reenviada com o mesmo ID sem duplicação. Rascunhos conflitantes do navegador são preservados; há opção de reabrir a base do servidor mantendo uma cópia local. Não há mesclagem automática de campos em conflito.

O limite existente de importação fica padronizado em **900 KB de JSON UTF-8** também para sincronização. Uma base maior é rejeitada claramente antes de substituir a existente.

Alterações criadas pelo WebView recebem marcadores da conta e do vínculo. Uma fila antiga de outro desktop, conta ou vínculo é recusada, mesmo se sua versão coincidir. O snapshot compartilhado não armazena o marcador privado do aparelho.

## Limitações e validação

- Nenhum arquivo do APK/desktop foi editado, compilado ou republicado. A compatibilidade foi conferida com o protocolo do fonte existente, não em um telefone físico.
- O APK legado mantém um cache nativo global e uma fila única. **Não é um cliente multissessão**: não use a mesma instalação para alternar dados de clientes sem uma atualização nativa que segregue/limpe o cache de forma segura. A proteção no servidor impede envio de filas antigas para outra base, mas não transforma o cache offline legado em armazenamento por conta.
- Bloquear um aparelho impede novas requisições ao servidor; não apaga remotamente dados offline já salvos nele.
- Conflitos são preservados na fila do APK, conforme seu comportamento existente. A resolução visual de conflitos e a atualização do texto “PC/desktop” exigem uma futura versão nativa.
- A interface administrativa demonstrativa herdada não foi reestruturada neste trabalho. Não confundir o vínculo real de celulares em Configurações com certificação de todo o CRUD administrativo.
- `tests/mobile-pairing.integration.test.mjs`: autorização, expiração, limites, sessão, bloqueio, isolamento, importação, CAS, idempotência, filas antigas e sincronização de faturas.
- `tests/mobile-adapters.test.mjs`: inicialização, rascunhos, perda de resposta, mudança de conta e ponte nativa em VM.
- Suíte completa: 47 testes aprovados no D1 local. Nenhuma escrita em contas reais de produção.
- Typecheck, sintaxe e empacotamento `wrangler deploy --dry-run` aprovados. Nova validação em navegador e no aparelho físico permanecem pendentes.
- Pós-publicação: 26 verificações remotas somente leitura aprovadas; novos arquivos conferidos por SHA-256, APIs protegidas sem autenticação respondendo 401 e endpoints v2 sem fallback HTML.

Migração remota, publicação com `--keep-vars --strict` e verificações de leitura concluídas. Próximo teste manual: realizar um pareamento real pelo usuário usando o link e o código gerado no site. Não expor tokens ou segredos nos logs. Futuras publicações dentro do escopo autorizado não precisam de nova confirmação, mas continuam exigindo validação.
