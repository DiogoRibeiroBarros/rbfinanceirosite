# RB AI Monitor — administração nativa

## Escopo e estado da entrega

Módulo integrado ao painel existente em `/admin`, usando o mesmo login, tema,
navegação e sessão. `/gestao` continua sendo a entrada do cliente financeiro.
Código preparado e validado localmente; esta entrega não publica o Worker nem
aplica migrations em produção. O documento de solicitação exige autorização
antes de modificar produção.

O menu **Inteligência Artificial → RB AI Monitor** contém visão geral, central de
erros, diagnósticos, correções/PRs, atividades e configurações. Alertas críticos
ficam no cabeçalho em todas as seções administrativas. Atualização do painel e
dos alertas: a cada 30 segundos enquanto a página estiver visível.

## Ativação

1. Revisar a migration aditiva `database/migrations/0012_ai_monitor.sql`. Ela cria
   apenas tabelas `ai_monitor_*`; não altera os dados financeiros existentes.
2. Antes da publicação autorizada, aplicar as migrations pendentes ao D1 correto
   (`rbfinanceiro-prod`). Em testes, usar exclusivamente o banco local/isolado.
3. Configurar `MONITOR_ADMIN_IDS` no Worker com os IDs de usuários globais
   autorizados, separados por vírgula. Os usuários também precisam ter o papel
   `admin`. A lista vazia bloqueia o módulo. IDs de tenant não concedem acesso.
   Consultar os IDs por um canal administrativo seguro; nunca promover clientes
   nem confiar em papel/ID enviados pelo navegador.
4. Para salvar o token GitHub pelo painel, configurar um segredo aleatório forte
   `MONITOR_CONFIG_KEY`. Na ausência dele, a chave `MP_CONFIG_KEY` existente é
   aceita com derivação separada (`rb-ai-monitor:`). Não trocar a chave sem
   recadastrar a credencial criptografada. Não colocar segredos no Git.
5. Alternativamente, configurar `MONITOR_GITHUB_TOKEN` como segredo do Worker.
   Uma credencial salva pelo painel tem precedência. Desabilitar a integração
   pelo painel suspende ambas as formas de credencial.
6. Após o deploy autorizado, abrir o monitor → Configurações da IA → Integrações.
   Cadastrar um fine-grained token restrito a
   `DiogoRibeiroBarros/rbfinanceirosite`, com **Issues: write**, **Pull requests:
   write**, **Contents: read**, **Commit statuses: read**, **Checks: read** e
   **Metadata: read**. `Testar conexão GitHub` comprova acesso ao repositório;
   cada operação específica ainda depende da permissão correspondente.
7. Ativar o monitoramento nas configurações. O padrão é pausado, severidade
   mínima erro, 1.000 registros/dia, 30 dias de retenção e alertas habilitados.
   Abertura automática de issues começa desativada.

Nenhuma chave OpenAI é utilizada. O token GitHub digitado é enviado por HTTPS e
armazenado com AES-GCM; o servidor não o retorna ao navegador. Não colar tokens
em issues, diagnóstico, chats ou documentação.

## Investigação, GitHub e aprovação

- Criar issue envia somente o contexto técnico sanitizado mostrado nos detalhes.
  Tentativas concorrentes são reservadas no D1. Se o resultado ficar incerto por
  falha de rede, o sistema não repete a escrita. Conferir o repositório e vincular
  a issue existente pelo número. Não há desbloqueio automático de tentativas.
- Investigar com Codex gera um contexto copiável e abre
  `https://chatgpt.com/codex`. O administrador escolhe o repositório e inicia a
  tarefa com sua conta. O painel registra o encaminhamento manual, não uma
  execução do Codex. Não simula causas, correções ou resultados de testes.
- A página de diagnósticos reúne ocorrências em investigação. Localizações de
  código vêm dos frames sanitizados; diagnóstico, causas e resumo da solução
  ficam no corpo do PR, produzido pelo investigador e exibido ao consultá-lo.
- Vincular um PR consulta sua descrição, arquivos, patches disponíveis, checks e
  commit statuses no GitHub. Resultados ausentes são apresentados como ausentes.
  Arquivos binários, diffs extensos ou listas parciais apontam para o GitHub.
- Aprovar ou solicitar alterações cria uma review real na identidade do token
  GitHub, vinculada ao SHA exibido. Se o SHA mudou, exige nova consulta. O GitHub
  pode recusar autoaprovação pelo autor ou permissões insuficientes. Tentativas
  repetidas da mesma revisão são bloqueadas; conferir o GitHub se houver falha.
  PRs com auto-merge habilitado não podem ser aprovados pelo painel.
- O módulo não possui endpoint de merge, deploy, push ou execução de shell.
  Aprovar uma review não significa autorizar publicação. As regras de branch e
  workflows do repositório continuam sob controle do GitHub/administrador.

Referências oficiais consultadas:
[Codex no GitHub](https://learn.chatgpt.com/docs/third-party/github),
[criação de issues](https://docs.github.com/en/rest/issues/issues#create-an-issue),
[reviews de PR](https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request).

## Coleta, segurança e limites

O backend exige sessão válida e papel `admin` **mais** ID explicitamente
autorizado para qualquer rota `/api/v1/admin/ai-monitor`. Clientes só podem
enviar eventos do catálogo fixo pela rota de telemetria autenticada; não podem
consultar ocorrências, alertas, configurações, PRs ou credenciais.

São coletadas exceções não tratadas no Worker, erros JS e rejeições não tratadas
nas páginas instrumentadas (admin e aplicação web). Não é uma auditoria de todas
as respostas HTTP nem um monitor externo de disponibilidade: interrupções do
próprio Worker/D1 e erros já tratados fora desses pontos podem não ser registrados.
O APK nativo/desktop não recebe instrumentação adicional nesta entrega.

O coletor descarta mensagens livres, URLs, query strings, funções, SQL, payloads,
contas, e-mails e valores financeiros. Guarda somente código e mensagem de um
catálogo estático, módulo enumerado, horário e até oito localizações de arquivo
de uma lista permitida. Isso limita o detalhe disponível para diagnóstico, de
forma deliberada. O hash desses campos agrupa ocorrências repetidas globalmente.
Nenhum tenant ou usuário financeiro é incluído nas issues.

Eventos de cliente têm limite de cinco por hora por remetente autenticado e
cinco por página; há também um teto global diário de 10 a 10.000 registros. São
telemetria do navegador, não prova de incidente no servidor. Apenas o servidor
pode gerar severidade crítica. A chave do orçamento de remetente é um hash do
ID, retido como metadado pseudonimizado. A atividade administrativa registra o ID
do administrador, ação fixa e horário, sem o conteúdo das credenciais.

A rotina horária (minuto 17, UTC) remove agregados, orçamentos e atividades
vencidos; remove incidentes resolvidos antigos; preserva incidentes ainda
abertos. Se habilitado, atualiza até dez vínculos GitHub por execução, priorizando
os menos recentemente consultados, e abre até três issues pendentes. Indicadores
GitHub refletem a última consulta, não uma garantia de estado em tempo real.
Dashboard lista até 200 incidentes recentes; detalhes preservam histórico dentro
da retenção. Uma notificação por incidente e administrador evita alertas repetidos.

## Validação local

- `npm run typecheck`
- `npm test` inclui `tests/ai-monitor.test.mjs`: runtime Workers e D1 efêmero,
  sem gravações remotas, autenticação/allowlist, agregação, limites, sanitização,
  notificações, concorrência de issues, criptografia e reviews por SHA. HTTP
  GitHub é interceptado com fixtures, não uma integração real certificada.
- `node tests/ai-monitor.browser.mjs`: navegação desktop/celular, detalhes,
  encaminhamento Codex, PR e salvamento. Requer Playwright e Chromium/Edge.
  `RB_PLAYWRIGHT_ROOT` permite usar o runtime do desktop;
  `RB_BROWSER_CHANNEL=msedge` permite usar Edge instalado. Usa API sintética e
  servidor estático local. Imagens de QA são gravadas em `dist/monitor-qa/`.
- Antes de publicar: executar `wrangler deploy --dry-run`, revisar migrations e
  configurar os IDs/segredos, respeitando a autorização de produção.
- Após publicação autorizada: verificar acesso do administrador designado,
  acesso negado a cliente e a admin não designado; testar a conexão GitHub e uma
  issue/PR de teste acordados. Não injetar erros ou dados de cliente em produção.

Sem credencial GitHub configurada, operações externas retornam configuração
pendente; testes locais não afirmam criação de issue ou aprovação real no GitHub.

### Resultado da validação desta entrega (13/10/2026)

TypeScript e empacotamento Wrangler em `--dry-run` aprovados. Suíte: 58 testes
aprovados e quatro testes preexistentes de integração desativados por ausência
do servidor local exigido por eles. Os 12 testes do novo monitor executaram,
incluindo o D1 efêmero e GitHub simulado. Interface verificada no Edge headless
em 1440×1000 e 390×844; não representa teste físico no APK.
Nenhuma migration ou publicação foi executada em produção, nem foi criada
issue/review real durante a validação.
