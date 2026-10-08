# Identidade visual — versão 0.1.3

Atualização visual publicada em produção em 08/10/2026, após autorização do usuário.

## Publicação

- Worker: `rbfinanceirosite-api`, na conta Cloudflare já configurada.
- Gestão Financeira: https://rbfinanceirosite-api.rbgestao.workers.dev/gestao
- Painel administrativo: https://rbfinanceirosite-api.rbgestao.workers.dev/admin
- Versão ativa (100%): `64320599-b290-44d0-bdaf-487375d217b8`.
- Publicação registrada em `2026-10-08T12:49:05Z` com identificação `v0.1.3`.
- Deploy com `--keep-vars --strict`, preservando variáveis remotas e recusando conflitos de configuração. Nenhuma migração de banco, alteração de credencial ou escrita em dados de clientes foi executada.
- Verificação pós-publicação: 11 páginas/assets com HTTP 200 e SHA-256 idêntico aos arquivos preparados; health JSON online; `/api/v1/me` e `/api/v1/account` retornam HTTP 401 JSON sem autenticação. Total: 14 verificações remotas somente leitura.

## Arquivos oficiais

- `public/brand/rb-licensing-logo.png`: logo horizontal enviada, utilizada no login e na navegação administrativa.
- `public/brand/rb-symbol.png`: símbolo enviado, utilizado dentro do acesso financeiro, nas telas de perfil, nos relatórios e como favicon do admin.
- `public/brand/rb-finance.ico`: cópia exata de `rb_gestao.ico`, solicitada posteriormente exclusivamente para a guia do Gestão Financeira. O admin não referencia esse arquivo.
- Nenhuma imagem foi redesenhada, recompactada ou substituída por uma geração. Os testes comparam SHA-256 com os arquivos originais.
- A apresentação usa `object-fit` para manter proporções. O manifesto continua utilizando o PNG de 1254 × 1254 para dispositivos que não aceitam ICO.

## Interface

- `public/brand/rb-brand.css`: paleta compartilhada dourada, azul-marinho e prata; login, menu, tabelas, formulários e botões dos portais.
- `public/app-clone/brand-theme.css`: camada visual do aplicativo financeiro, temas claro/escuro e ajustes responsivos. Corrige o deslocamento de -248 px herdado na página de configurações móvel sem modificar sua lógica.
- As páginas HTML carregam as imagens oficiais e a nova camada visual. Os scripts financeiros só receberam substituições de caminhos de imagens e cores da barra do navegador.
- `commercial-ui.js` usa a imagem oficial no lugar do monograma genérico. Os identificadores e ações existentes da conta permanecem presentes, inclusive Importar dados locais.
- Não houve alteração de cálculos, endpoints, permissões, autenticação ou migrações.

## Validação

- `npm run typecheck`: aprovado.
- `RB_ACCOUNT_TEST_URL=http://127.0.0.1:8787 npm test`: 15 testes aprovados, sem exclusões. Inclui integridade das imagens/ICO, separação do favicon financeiro e administrativo, manifesto, sintaxe dos scripts, contraste da paleta, entrega dos assets, sessão e isolamento de dados no D1 local.
- `npx wrangler deploy --dry-run`: empacotamento aprovado, sem publicação.
- Prévia visual examinada em desktop (1280 × 720) e celular (390 × 844): acesso administrativo, tabela de clientes, formulário administrativo, Minha conta, importação, menu móvel, menu recolhido e temas claro/escuro.
- Não foram alterados dados de clientes em produção. A inspeção dos formulários administrativos valida sua apresentação, não certifica CRUD remoto: a interface administrativa herdada ainda contém dados demonstrativos e ações em memória.
- O ICO financeiro foi validado por identidade de bytes, referências HTML e resposta HTTP local; a aparência da guia nativa do navegador não foi capturada.

As capturas da prévia ficam em `.wrangler/brand-*.png` e não entram no Git. Posteriormente, em 08/10/2026, o usuário autorizou futuras publicações e migrações aditivas no escopo deste projeto; os limites estão registrados em `AGENTS.md`.
