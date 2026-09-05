# Estado atual do projeto

> Gerado durante a reorganização da documentação (2026-07-15). Curto e
> factual — não é um changelog. Revalidar sempre que a informação parecer
> desatualizada; nunca presumir sem checar `git status`/`git log` de novo.

## [ATUAL] Reposicionamento comercial EC Projetos + SIMUL8 nas mensagens da LinkedIn Profile Extension (2026-09-02)

Revisão integral dos 3 templates comerciais copiáveis (`src/lib/crm/mensagens.ts`,
fonte única — nunca duplicados na extensão, que só espelha o bloco
`MENSAGENS:GENERATED` via `npm run sync:extension-mensagens`): **Convite**
(nota de pedido de conexão do LinkedIn, botão "Copiar convite"), **Abordagem**
(pós-aceite, botão "Copiar abordagem") e **Convite Reunião** (mais completo,
botão "Copiar Convite Reunião"), nos 3 idiomas (PT/ES/EN), com e sem empresa
resolvida. Antes, os 3 templates usavam ângulos comerciais distintos entre si
(Convite mencionava "gargalos"/"testar cenários", uma proposta de otimização
de processo diferente do resto) — agora os 3 compartilham o mesmo eixo
(simulação operacional com SIMUL8 + EC Projetos + capacidade/implantação/
expansão/dimensionamento de recursos), variando só em profundidade/tamanho
conforme o momento da cadência. "Convite Reunião" em PT usa o texto
EXATO fornecido pelo produto (inclui referências de mercado — Cargill,
BAMIN, CBA, Arecelor Mittal — preservadas literalmente, mesmo com a grafia
"Arecelor Mittal"/"alguns player" tal como definidas; não é erro de
digitação a corrigir). `{NOME}`/`{EMPRESA}` continuam resolvidos pelo mesmo
mecanismo de sempre (`primeiroNome`/fallback sem empresa/sem nome), sem
segunda forma criada. Nenhuma regra de CRM (relacionamento LinkedIn, CAS,
follow-up, Supabase) foi tocada — escopo estritamente de conteúdo/templates.
Testes: `mensagens.test.ts`/`mensagensSync.test.ts` (CRM ↔ extensão,
incluindo o caso exato Diego/Aegea Saneamento) e suíte completa da extensão,
todos verdes.

**Correção pontual (2026-09-02, mesmo dia)**: PT de Abordagem e Convite
Reunião foram substituídos por decisão final de produto — Abordagem PT
voltou ao texto original ("Tenho acompanhado o contexto do setor...
agregar nossos conhecimentos ao longo do tempo... material breve sobre o
SIMUL8..."); Convite Reunião PT passou a "Boa tarde, {NOME}!" (sem a
pontuação sem separador da versão anterior) e NUNCA mais cita empresas de
referência (Cargill/BAMIN/CBA/Arecelor Mittal removidas do PT). EN/ES do
Convite Reunião NÃO foram tocados nesta correção — continuam com as
referências de mercado já existentes. Convite (pedido de conexão) inalterado.
Novo caso de referência Diego/Aegea Saneamento trava ambos os textos em
`mensagens.test.ts`/`mensagensSync.test.ts` (CRM ↔ extensão).

## [ATUAL] Histórico comercial efetivo — correção operacional não contamina mais métrica (2026-09-01)

Problema: `historico_transicoes_status` não distinguia "engano corrigido segundos
depois" de mudança comercial real — toda linha inserida por
`crm_transicao_status_contato` era tratada por conversão/tempo em
etapa/primeira-última passagem/reversão de etapa/coortes como evento
igualmente válido.

- **Motor central**: `resolverTransicoesEfetivas` (privada,
  `src/lib/crm/indicadores.ts`), chamada de dentro de
  `agruparHistoricoPorContato` — único ponto que interpreta
  `anula_transicao_id`. Todo consumidor de histórico (Dashboard, Indicadores
  Comerciais, `HistoricoEtapaView`, `useLeadsPipeline`,
  `identificarReversoesDeEtapa`) já passa por `agruparHistoricoPorContato`,
  então herda a correção automaticamente — nenhuma tela reimplementa a regra.
  Semântica: uma transição com `anula_transicao_id` aponta para uma anterior
  do mesmo contato que ela corrige — a anterior some do histórico efetivo, a
  corretiva assume o `status_anterior` efetivo da anulada (encadeável); se
  isso zera a diferença (desfazer puro), a corretiva também não gera evento.
  Nunca inventa data anterior; histórico BRUTO nunca é alterado/apagado.
- **Persistência — menor estrutura robusta**: 1 coluna nova,
  `historico_transicoes_status.anula_transicao_id` (nullable, self-FK), em vez
  de tabela auxiliar ou booleano "efetiva" materializado (2 fontes de
  verdade). Migration `20260901120000_correcao_transicao_status.sql`
  **criada, NÃO aplicada** — aguarda autorização. `crm_transicao_status_contato`
  ganhou `p_anula_transicao_id` opcional (validado: mesmo contato, ainda não
  corrigida, `status_novo` bate com o `status_anterior` da transição atual).
  Nova RPC `crm_marcar_transicao_como_corretiva` para correção retroativa de
  par contíguo já existente (bloqueia com erro claro quando ambíguo).
- **Flag** `CORRECAO_TRANSICAO_STATUS_DISPONIVEL` (`schemaFlags.ts`, `false`)
  — mesmo padrão de `VERIFICACOES_ACEITE_DISPONIVEL`. Enquanto `false`,
  nenhum SELECT lê `anula_transicao_id` e `atualizarContatoComTransicaoStatus`
  recusa (erro claro) qualquer `anulaTransicaoId` pedido — nunca falha em
  silêncio. Todo dado hoje em produção fica com a coluna implicitamente
  ausente = evento comercial normal (nunca reclassificado automaticamente).
- **UI** (`contatos/$id.tsx`, atrás da mesma flag): botão "Desfazer" na
  transição de status mais recente quando seguro (status atual ainda bate,
  ainda não corrigida); card Histórico mostra badges "Corrigido"/"Correção"
  sem esconder a linha bruta.
- Testes: 16 cenários de domínio novos em `indicadores.test.ts` (desfazer
  puro, correção para outro destino, reversão real preservada, encadeamento,
  fail-safe de referência ausente, integração com
  `identificarReversoesDeEtapa`) + testes de recusa/flag em `historico.test.ts`.
  `test:crm` 1715/1715, `tsc --noEmit` limpo, `vite build` OK.

## [ATUAL] Fechamento das pendências da auditoria Raio-X (2026-08-26)

Ciclo único fechando os P1/P2/P3 executáveis da auditoria técnica integral
anterior (mesma data). 3 migrations aplicadas e confirmadas
`local === remote`: `20260826100000_dashboard_agregacao_server_side.sql`,
`20260826110000_check_constraints_enums_criticos.sql`,
`20260826120000_remove_tarefas_contato_id.sql`.

- **Dashboard (P1 performance)**: agregação moveu para o servidor —
  `dashboard_valores_distintos()` + `dashboard_kpis_agregados(...)`, RPCs
  `SECURITY INVOKER`, zero regra de negócio em SQL (os parâmetros são
  computados em TS a partir das funções reais de classificação —
  `src/lib/crm/dashboardAgregacao.ts` — nunca reimplementados). Validado por
  script A/B temporário contra dado real: os 17 KPIs batem exatamente com o
  cálculo client-side antigo. Medido ao vivo: 9→7 requisições, contatos
  ~1,2MB→~297KB (select narrado para `id,status`), 4 tabelas inteiras
  (empresas/tarefas/oportunidades/negócios) deixaram de ser buscadas.
  "Convites enviados"/"Perdidos após agendamento" continuam client-side de
  propósito (dependem de sequência real de histórico, não de contagem
  simples). **Regressão real pega e corrigida na mesma tarefa**: a chave
  `["dashboard","contatos"]` era compartilhada de propósito com
  `empresas/index.tsx` (select largo) — estreitar o select do Dashboard sem
  trocar a chave teria feito as duas telas colidirem silenciosamente no
  cache do TanStack Query. Corrigido com chave própria
  (`["dashboard","contatos-status"]`), travado por teste dedicado.
- **Indicadores Comerciais (P1 falha silenciosa)**: `indicadores-historico`/
  `indicadores-execucoes-cadencia` engoliam qualquer erro de leitura num
  try/catch que devolvia `[]` — React Query nunca via `isError`, o funil de
  conversão mostrava 0%/"sem dados" como se tivesse funcionado. Removido o
  try/catch; abas "Funil & Conversão"/"Qualidade da Operação" mostram banner
  de erro explícito com retry quando a query real falha; "Qualidade dos
  Dados" continua independente (não usa esses dados).
- **CHECK constraints + DEFAULT (P2)**: 11 constraints (`NOT VALID` +
  `VALIDATE CONSTRAINT`, sem lock longo) nos enums de maior impacto
  (status/etapa/prioridade/moeda de Contato/Empresa/Oportunidade/Negócio/
  Tarefa), mesma régua já centralizada em TS. `oportunidades.etapa` tinha
  `DEFAULT 'Lead identificado'` (valor legado/removido) — corrigido para
  `'Apresentação inicial enviada'` (1ª etapa oficial) ANTES do CHECK entrar,
  para o próprio DEFAULT não violar o novo constraint.
- **`tarefas.contato_id` removida (P2, coluna/FK/índice mortos)**: 0 linhas
  reais dependiam dela (vínculo real é `tarefa_contatos`, N:N). Único
  consumidor real era o allowlist da RPC `crm_transicao_tarefa`, corrigido
  na mesma migration antes do `DROP COLUMN`. Homologado ao vivo: tarefa
  criada com contato via `tarefa_contatos`, toggle concluir/reabrir, tudo
  funcionando; dado de teste limpo depois.
- **Código morto removido (P2)**: `src/lib/crm/linkedinResolucao.ts` +
  espelho `resolverContatoExt`/`pontuarCandidatoExt` em `linkedin-utils.js`
  (motor de pontuação 0-100 sem nenhum chamador real, confirmado por
  `codigoObsoleto.test.ts`, removido junto) — `resolverContatoRobustoExt`
  continua o único resolvedor operacional. Hook órfão `useRegistrarInteracao`
  removido de `src/hooks/useRegistrarInteracao.ts` (só `useResponsavelAtual`,
  usado por `interacoes.tsx`, permaneceu).
- **`linkedin-worker` no CI (P2)**: `npm run test:linkedin-worker` (root,
  `npm test --prefix linkedin-worker`) + `npm run test:all`; CI
  (`.github/workflows/ci.yml`) roda os testes do worker e falha o pipeline
  se algum quebrar — nenhum teste ali abre navegador real, só fakes.
- **Formula injection no export TXT da Scr Extension (P2)**: valores
  começando com `=`/`+`/`-`/`@` (após trim) ganham prefixo de apóstrofo em
  `scrGerarTextoLeads`/`scrGerarTextoDescartes` — mesma técnica de
  exportadores de CSV (OWASP CSV Injection).
- **Paridade `MOTIVOS_PERDA` fortalecida (P2)**: teste antigo só conferia
  `length===11` + 3 amostras; agora compara os 11 valores + os 11 rótulos
  INTEIROS, extraídos do texto-fonte real de `situacao.ts` (nunca
  redigitados no teste).
- **`select("*")` desnecessário em `interacoes.tsx` (P2)**: trocado por
  projeção explícita das colunas realmente usadas.
- **Testes reais novos para `fetchAll.ts`/`importLotes.ts` (P2)**: nenhum
  dos dois tinha teste próprio antes, apesar de serem o caminho de leitura/
  escrita paginada compartilhado por Dashboard/Empresas/Oportunidades/
  Tarefas/Interações/Negócios/Importar. `supabase` mockado via
  `node:test`'s `mock.module` (`--experimental-test-module-mocks`, ligado em
  `test:crm`).
- **Proteção estrutural contra regressão de CAS em RPC (P2)**: novo teste
  (`rpcTransicaoCas-integridade.test.ts`) varre o repositório, encontra
  todo call-site de `crm_transicao_*` (contagem fechada, 12 no total) e
  garante que os pares CAS "anterior"/"novo" aparecem JUNTOS ou nenhum dos
  dois — nunca só metade (a classe real de regressão: um parâmetro CAS
  esquecido, silenciosamente aceito pela RPC porque é opcional por
  design). Extensão: `handleSaveConfig`/`pareceChaveSensivel` (bloqueio de
  chave `service_role`/`secret`) ganhou cobertura comportamental real —
  antes só o DEFAULT_CONFIG era testado, nunca o bloqueio em si.
- **UX**: cards "Valor em aberto/ganho/perdido" (Indicadores Comerciais)
  ganharam o mesmo aviso "Não muda com o período" já usado pelos cards de
  perdidos — a soma nunca foi filtrada por período, só não estava dito.
- **Documentação**: `extensao-linkedin.md` corrigido — ainda dizia "RLS hoje
  está aberta" (falso desde 2026-08-03); `supabase-e-migrations.md` tinha a
  mesma afirmação stale em 2 lugares, corrigido. Plano de remoção do motor
  antigo de resolução marcado como executado. `testes.md` atualizado com o
  comando/CI novo do worker.
- **Deliberadamente NÃO feito nesta tarefa** (adiado com justificativa
  técnica, não esquecido): conectar as 3 tabelas de histórico novas
  (`historico_transicoes_tarefa` e as 2 de negócio/oportunidade) a nenhum
  consumidor de BI; backfill dos 11 contatos "Perdido" sem motivo e das 32
  linhas de histórico com vocabulário legado; lock de `fila.json` do worker
  (sem evidência real de hosts concorrentes); limpeza dos ~110 exports
  nunca importados; mexer em `prioridade`/`canal` só por baixa adoção.
- Testes: `test:crm` 1518/1518 (era 1489 no início do ciclo), `test:linkedin-extension`
  463/463, `test:scr-extension` 116/116, `test:linkedin-worker` 43/43 (agora
  também no CI), `typecheck`/`build`/`npm audit --omit=dev` (root e
  `linkedin-worker`) limpos.

## [ATUAL] Detecção automática de relacionamento LinkedIn (convite/aceite) na Profile Extension (2026-08-19)

Detalhe completo em `docs/claude/extensao-linkedin.md`. Resumo: a extensão
passa a observar o cabeçalho do perfil (nunca clica/envia nada) e sincroniza
sozinha "Não conectado→Convite enviado" e "Convite enviado/Não
aceitou→Conectado" quando a confiança é suficiente, e registra "ainda sem
retorno" só quando a verificação de cadência já está devida — sempre pelas
mesmas regras/CAS já existentes (`verificacoesAceite.ts`, `atividades.ts`,
`historico.ts`), nunca uma terceira régua. Funciona em abas em background
(MutationObserver, nunca `tabs.onActivated`/foco). Botão manual "Atualizar
verificação"/"Ainda não aceitou" preservado como fallback. Nenhuma
permissão nova, nenhuma migration. **Homologação visual real contra o
LinkedIn autenticado não foi executada nesta tarefa** (heurísticas escritas
a partir da estrutura conhecida do cabeçalho, cobertas por fixtures
sintéticas — 391 testes na extensão, incluindo 17 de detecção pura contra
mini-DOM e 10 do handler real do background — mas nunca verificadas contra
o DOM real ao vivo). Testes: `test:linkedin-extension` 391/391 (era 355),
`test:crm` 1342/1343 (mesma falha pré-existente isolada, +4 testes novos de
paridade de transição), `test:scr-extension` 115/115 (inalterado),
`typecheck`/`build` limpos.

## [ATUAL] Worker local (Playwright) para a LinkedIn Scr Extension + Profile Extension identity-first (2026-08-18)

Primeira versão funcional (branch `feature/linkedin-extensions-worker-architecture`,
ainda não mesclada em `main`). Detalhe completo em
`docs/claude/extensao-linkedin.md` (seção do mesmo nome/data). Resumo:
Profile Extension passou a reconhecer contato já vinculado por LinkedIn só
pelo slug da URL, automaticamente, sem esperar o painel abrir nem o DOM
renderizar (DOM virou fallback). Novo pacote `linkedin-worker/` (Node/TS +
Playwright, separado do CRM web) executa a extração da Scr Extension fora
da janela do navegador do usuário (headless, perfil dedicado — nunca o
perfil principal), com fila persistente e protocolo versionado trocado via
Chrome Native Messaging. Modo legado (janela do navegador) preservado como
padrão/fallback. **Atualização 2026-08-19 (mesmo dia, ciclo seguinte)**: Native Messaging
Host **registrado de verdade** (HKCU) com o ID real da Scr Extension
(`pihphmgdpjllofglkadkkjilbpiijojm`) — protocolo confirmado com o processo
real do host (`WORKER_PING`/`WORKER_GET_STATUS`, sem mock). `channel`
trocado de `"chromium"` para `"chrome"` (Chrome real já instalado,
confirmado headed e headless com perfil dedicado — inclusive
`document.visibilityState: "visible"` em headless, a prova central da
arquitetura). **Login real no LinkedIn ainda não concluído**: bloqueado
pelo próprio Google ("este navegador pode não ser seguro" — detecta a
automação do Playwright, não contornável sem evasão anti-bot, proibida);
segue como ação humana pendente, com caminho alternativo documentado
(login direto por e-mail/senha, se a conta tiver) em
`linkedin-worker/README.md`. Bug real corrigido: `getLinkedinHref`
(`src/lib/crm/format.ts`) não reconhecia subdomínio regional do LinkedIn
(`br.linkedin.com`) — corrigido reaproveitando o mesmo teste de host da
identidade canônica (`ehHostLinkedin`, novo export de `linkedinIdentity.ts`).
Scraping real via worker **continua não executado** — depende do login
acima. Testes: `test:linkedin-extension` 355/355, `test:scr-extension`
115/115, `linkedin-worker` 40/40, `test:crm` 1338/1339 (1 falha pré-existente
e não relacionada, reconfirmada — ver seção própria), `typecheck`/`build`
limpos.

## [ATUAL] Serviço/Produto habilitado + backfill global SIMUL8/Guilherme (2026-08-12)

Migration `20260717090000_contatos_servicos_produtos.sql` **estava aplicada
em produção** (documentação anterior dizia "Não" — confirmado ao vivo via
`GET /rest/v1/contatos?select=servicos_produtos`, 200 OK). Único código
necessário: `SERVICOS_PRODUTOS_DISPONIVEL` (`schemaFlags.ts`) virada para
`true` — os pares `protegerPatch*`/`comSelect*` já existentes destravam
leitura/escrita/filtro em todos os call-sites (`contatos/index.tsx`,
`contatos/$id.tsx`, `empresas/$id.tsx`, `importar.tsx`,
`ImportarContatosEmpresaDialog.tsx`) sem precisar tocar nenhum deles; o toast
"migration pendente" para esse campo deixa de aparecer pela mesma flag.
Mesma auditoria encontrou `20260719100000_contatos_linkedin_chave_nome_
normalizado.sql` também já aplicada (colunas geradas, sem flag — nenhuma
funcionalidade depende delas hoje, otimização futura fora de escopo). Nenhuma
outra migration pendente encontrada cumpria os critérios (bloquear
funcionalidade hoje existente em Contatos) para ser aplicada nesta tarefa.

**Backfill executado com autorização explícita do usuário**
(`scripts/backfill-simul8-responsavel-guilherme.ts --apply`) sobre os 3285
contatos reais: todos passaram a ter `"SIMUL8"` em `servicos_produtos`
(preservando qualquer outro valor existente — nenhum contato tinha, na
prática) e `responsavel_id` = Guilherme (único match por nome em
`responsaveis`, nunca hardcoded). Validação pós-backfill: 0 sem SIMUL8, 0
sem responsável, 0 com responsável diferente, total inalterado (3285).
Snapshot de rollback salvo em `imports/notion/logs/` (gitignored, contém
dado real — nunca commitado).

**Import (`/importar`, `import-contatos.ts`, `importMinimo.ts`)**: auditado,
nenhum default automático de SIMUL8/Guilherme para contato novo foi
adicionado — o cadastro/importação continuam com seleção manual desses dois
campos (nenhuma política comercial existente já os pré-selecionava, então
centralizar um default agora seria decisão de produto nova, fora do
autorizado nesta tarefa).

Testes: `test:crm` 1149/1149 (8 novos em `schemaFlags.test.ts`, cobertura
que não existia para nenhuma das 4 flags), `test:linkedin-extension`
339/339, `typecheck` e `build` limpos. Validação manual no navegador **não
executada**: exigiria digitar a senha real da conta CRM como parâmetro de
tool call, o que exporia a credencial na transcrição — vedado pela Seção 4
do `CLAUDE.md`; roteiro escrito entregue no relatório da tarefa em vez disso.

## [ATUAL] LinkedIn Scr: filtro comercial SIMUL8 removido por completo (2026-08-11)

Decisão explícita do usuário: **todo contato raspado com sucesso vai para o
CSV** — a extensão de scraping (`LinkedIn Scr Extension/`, **não confundir**
com `LinkedIn Profile Extension/`, o conector do CRM) não decide mais
inclusão/exclusão comercial. Detalhe completo em
`docs/claude/extensao-linkedin.md`.

- **Deletados** (sem outro uso): `simul8-filtro.js` (veredito Incluído/
  Revisar/Excluído + modos de exportação) e `semantica.js` (expansão
  semântica dos termos do filtro), com os respectivos arquivos de teste.
- **UI removida** de `popup.html`: select "O que vai para o CSV" (4 opções),
  termos de inclusão/exclusão, métricas Incluídos/Revisar/Excluídos —
  achado da tarefa: essa UI já era **decorativa**, sem wiring em `popup.js`
  (o modo de exportação sempre usava o default do service worker,
  independente do que o usuário selecionasse no painel).
- **`background.js`**: `fecharEmpresa`/`SCR_RESULTADO_EMPRESA` não filtram
  mais — `leads` é sempre `crmEnriquecerLote(brutos)` (só área/senioridade,
  nunca gating) ordenado por nome, sempre igual ao total coletado.
- **Nenhuma mudança no CRM**: `SCR_CSV_CABECALHO`/`scrGerarCsvLeads` (CSV
  real de importação) nunca tiveram coluna de classificação nem filtro
  interno — já eram um `.map` 1:1 desde 2026-08-05; o gating vivia só em
  `background.js`, antes de chamar essas funções. Contrato de importação
  preservado sem qualquer alteração.
- **Preservado**: filtro por keyword do próprio LinkedIn (controle técnico
  de scraping), rejeição técnica de card inválido, dedupe por slug
  canônico, CSV de descartes (falhas técnicas, nunca exclusão comercial).
- Testes: `test:scr-extension` 108/108 (era 112 — 2 arquivos de teste
  exclusivos do filtro/semântica deletados, testes novos de comportamento
  cobrindo a regra "todo contato raspado vai para o CSV" compensam a queda).
  `test:crm`/`test:linkedin-extension`/`typecheck`/`build` não rodados
  nesta tarefa por não terem nenhum arquivo alterado (confirmado por grep —
  mudança isolada em `LinkedIn Scr Extension/` + `eslint.config.js`).

## [ATUAL] Execução consolidada: regra de execução, Dashboard, status, cadência de verificação (2026-08-11)

SEM migration, SEM backfill, SEM UPDATE em dado real. Pedido único do
usuário cobrindo 6 frentes independentes, todas concluídas no mesmo ciclo
(nenhuma ficou de "próximo passo" por já ser executável).

- **Regra permanente de execução**: `CLAUDE.md` Seção 6.1 (nova) formaliza
  "maximizar o que é concluído por ciclo" — fluxo diagnóstico → implementação
  → testes → validação → limpeza → relatório, sem fragmentar um mesmo
  objetivo em vários prompts. Seção 8 (relatório final) ajustada: "próximo
  passo" só pode ser bloqueio real. `CHATGPT.md` (arquivo do usuário, fora de
  `docs/claude/`) ganhou uma linha equivalente na Seção 7.
- **Dashboard — card "Retornar depois"**: removido em ciclo anterior deste
  mesmo dia (`RetornarDepoisWidget.tsx` deletado, import/uso em
  `routes/index.tsx` removido, queries `["dashboard","retornar-depois"]`/
  `["dashboard","retornar-depois-total"]` eliminadas). Confirmado sem sobra
  nesta rodada. Motivo `retornar_depois` (`MOTIVOS_PERDA`) e a seção
  equivalente em `/perdidos` continuam intactos — conceito comercial
  preservado fora do Dashboard.
- **"Apresentação enviada" removida como status oficial/selecionável**:
  `STATUS_ABORDAGEM_OFICIAIS` (situacao.ts) cai de 10 para **9**. Funde para
  "Em agendamento" em `STATUS_ABORDAGEM_ALIASES` (sempre compartilharam a
  cadência 7+7 e o teto de verificação da família agendamento — fundir não
  perde regra ativa). Removida como DESTINO em `getTransicoesValidasStatus`
  (de "Em nutrição" e dos legados "Abordado"/"1º/2º MENSAGEM ENVIADA");
  continua como chave própria (`"Apresentação enviada": ["Em agendamento"]`)
  para um contato legado nesse literal nunca ver o Select em branco.
  Continua reconhecida em toda função de classificação por status atual
  (`isConversaAtiva`, `STATUS_MENSAGEM_OU_ALEM`, `isComunicacaoAtivaEnviada`,
  `getTipoAtividadeContato`, `getProximaAcaoContato`,
  `calcularProximoFollowupPorStatus`, `getRotuloReagendarCadencia`,
  `STATUS_ELEGIVEIS_VERIFICACAO_ACEITE`, `getRotuloVerificacaoAceite`) —
  tratamento de dado legado, nunca opção nova. **12 pontos do código**
  precisaram de compatibilidade (contados por grep, sem consultar dado real):
  situacao.ts (5 arrays/constantes + 1 alias), atividades.ts
  (`getTransicoesValidasStatus`), verificacoesAceite.ts (1 comentário/família),
  `views.ts`/`contatos/index.tsx` (filtro `apresentacao-enviada`, preservado
  nesta tarefa — utilidade para localizar o backlog legado), `indicadores-
  comerciais.tsx` (KPI `apresentacoesEnviadas` e `MARCOS_HISTORICO`,
  preservados sem alteração nesta tarefa), extensão (`linkedin-utils.js`,
  regenerado via sync).
  > **Atualização (2026-08-27, limpeza de legado):** os 2 pontos acima já não
  > existem. `apresentacoesEnviadas`/`MARCOS_HISTORICO` foram removidos de
  > `indicadores-comerciais.tsx` em tarefa intermediária não documentada
  > aqui na época. O filtro `apresentacao-enviada` (`views.ts`/`contatos/
  > index.tsx`) foi removido nesta tarefa — só servia para navegar o
  > backlog legado; contato com esse literal continua acessível em
  > "Abordados"/busca. Nenhum dado real foi alterado por essa remoção.
- **Cadência de verificação de aceite — REGRA COMERCIAL DEFINITIVA da
  família CONVITE redefinida** (decisão explícita do usuário nesta tarefa,
  supersede o teto único de 2, fixado em 2026-08-04):
  `MAX_VERIFICACOES_ACEITE_CONVITE = 3` (1ª +2 dias, 2ª +7 dias, 3ª ENCERRA,
  nunca uma 4ª). A família AGENDAMENTO ficou fora do escopo do pedido e
  mantém `MAX_VERIFICACOES_ACEITE_AGENDAMENTO = 2` (+7, encerra, sem
  mudança) — as duas famílias têm tetos PRÓPRIOS agora, decididos por
  `getMaxVerificacoesAceite(status)`, nunca um número fixo isolado. **Bug
  real corrigido** na mesma tarefa: o reagendamento da verificação usava
  `calcularProximoFollowupPorStatus(status)` sozinho (status-only) — como o
  status nunca muda durante o fluxo de verificação, a 2ª verificação de
  convite sempre reagendava +2 de novo, nunca o +7 documentado; corrigido com
  `getIntervaloProximaVerificacaoAceite(status, contagemAtual)`, que decide
  pelo status **e** pela contagem. `getRotuloVerificacaoAceiteComPrazo` (novo)
  monta o texto completo exibido — nunca promete "+2"/"+7" na última
  verificação de cada família. **Lacuna de persistência corrigida**: a
  central completa de Atividades (`atividades.tsx`) não tinha o botão de
  verificação — só reagendava sem nunca incrementar `verificacoes_convite`,
  o que impedia a cadência de terminar para quem usava só essa tela; ganhou
  o mesmo botão de `AtividadesJanelaFixaView.tsx`. `VerificacoesSemAceiteSection.tsx`
  passou a filtrar por família em memória (`estaNaCategoriaEspecialVerificacao`)
  em vez de um `.gte` fixo. Sem migration — mesma coluna
  `verificacoes_convite`/`verificacao_convite_em` reaproveitada (a estrutura
  atual já permitia distinguir a etapa; nenhuma impossibilidade estrutural
  encontrada).
- **Extensão LinkedIn sincronizada** via `npm run sync:extension-status`
  (status/aliases), `sync:extension-cadencia` (sem mudança de valor — só
  reconfirmado), `sync:extension-modelo` (`MC_MAX_VERIFICACOES_ACEITE_CONVITE`/
  `MC_MAX_VERIFICACOES_ACEITE_AGENDAMENTO` substituem o antigo
  `MC_MAX_VERIFICACOES_ACEITE` único) — `shared/*.json` e o bloco gerado de
  `linkedin-utils.js` regenerados pelos scripts, nunca editados à mão. Fluxo
  de controle hand-mirrored atualizado em `linkedin-utils.js`
  (`getMaxVerificacoesAceiteExt`, `getIntervaloProximaVerificacaoAceiteExt`,
  `registrarVerificacaoAceiteExt` — agora recebe `status` em vez de uma data
  já calculada, mesmo bug corrigido do lado CRM), `background.js`
  (`handleRegistrarVerificacaoAceite`) e `content.js` (painel de jornada,
  contagem/teto exibidos por família via `c.status`).
- Testes: `test:crm` 1119/1119 (verificacoesAceite.test.ts reescrito para
  as duas famílias com tetos divergentes; reestruturacaoReguaComercial.test.ts,
  modeloComercial.test.ts, situacao.test.ts, dashboard-contatos-parity.test.ts
  e modeloComercialSync.test.ts ajustados para a nova régua/assinatura),
  `test:linkedin-extension` 339/339 (2 testes novos cobrindo os dois tetos em
  `background.test.mjs`; `linkedin-utils.test.mjs` ajustado para 9 status
  oficiais), `typecheck` e `build` limpos.

## [ATUAL] Reestruturação de ponta a ponta da régua comercial de Contatos (2026-08-08)

SEM migration, SEM backfill, SEM UPDATE em dado real — `contatos.status` é
TEXT livre. Substitui a régua linear de 8 status (rodada anterior) por uma
régua de 10 status com DOIS CAMINHOS a partir de "Conectado" (nunca
obrigatoriamente sequenciais): "Em nutrição" (comunicação passiva) e "Em
agendamento" (abordagem direta) → "Agendado" → "Em proposta" → "Ganho"/
"Perdido". "Apresentação enviada" continua oficial, ponte entre os dois
caminhos, agora com a MESMA cadência (7+7 dias) de "Em agendamento".
> **Superado em 2026-08-11** (ver entrada acima, mais recente): "Apresentação
> enviada" removida de `STATUS_ABORDAGEM_OFICIAIS` — a régua caiu de 10 para
> **9** status. Diagrama e texto aqui preservados como histórico da decisão
> original de 2026-08-08, não como estado atual.

- **Status**: `STATUS_ABORDAGEM_OFICIAIS` (situacao.ts) = Não conectado,
  Convite enviado, Conectado, Em nutrição, Apresentação enviada, Em
  agendamento, Agendado, Em proposta, Perdido, Ganho. "Convite enviado"
  MANTIDO (divergência deliberada da lista de 9 pedida) — arquitetura de
  Verificações sem aceite depende dele; volumetria real: 469 contatos
  (14,8% da base). "Abordado"→"Em nutrição" e os 7 status já removidos em
  2026-08-07 continuam como aliases de leitura (`STATUS_ABORDAGEM_ALIASES`).
  "Respondeu"/"Em conversa" (status oficiais da rodada anterior, 8 e 0
  contatos reais) ficaram AMBÍGUOS — sem alias de normalização, mas
  continuam reconhecidos literalmente nas listas de classificação em
  runtime (conversa ativa, comunicação enviada).
- **Cadência centralizada**: `DIAS_CADENCIA_AGENDAMENTO = 7`
  (atividades.ts, renomeada de `DIAS_CADENCIA_APRESENTACAO`) — única fonte
  para "Em agendamento" e "Apresentação enviada". "Em nutrição"/"Agendado"/
  "Em proposta"/"Ganho" nunca geram cadência automática.
- **Verificação/confirmação generalizada**: `verificacoesAceite.ts`
  (`STATUS_ELEGIVEIS_VERIFICACAO_ACEITE`, novo `getRotuloVerificacaoAceite`)
  passou a cobrir 2 famílias (convite; agendamento), reaproveitando o MESMO
  contador `verificacoes_convite`/`verificacao_convite_em` — nenhuma coluna
  nova. Espelhado na extensão (`VA_STATUS_ELEGIVEIS`,
  `getRotuloVerificacaoAceiteExt`, hand-mirrored).
- **Retornar depois**: novo motivo estruturado de "Perdido"
  (`MOTIVOS_PERDA`, nunca status), exige data de follow-up
  (`motivoExigeFollowup`) — reaproveita `proximo_followup` já existente.
  `MotivoPerdaDialog` (compartilhado por contato/oportunidade/negócio)
  ganhou o campo de data condicional.
- **Ganho**: novo status oficial de fechamento positivo — antes fundido em
  "Abordado" por falta de destino melhor (corrigido). Conta como
  comunicação ativa enviada, não gera atividade automática (mesmo
  tratamento do legado "Cliente"), sincronizado com a extensão. Nenhuma
  automação de renovação anual (sem definição comercial de gatilho/data).
- **Rota nova `/perdidos`**: evolução da visão `/contatos?view=perdidos` —
  paginação/filtros server-side (motivo, "Retornar depois", follow-up,
  empresa, responsável, prioridade), "data da perda" derivada de
  `historico_transicoes_status`. Card "Contatos perdidos" do Dashboard
  passou a apontar para lá. Novo widget `RetornarDepoisWidget` no Dashboard
  (top 5 mais urgentes + "Ver todos").
- **Log unificado no contato**: card "Histórico" (`contatos/$id.tsx`)
  mescla `interacoes` + `historico_transicoes_status` numa timeline única,
  funciona para qualquer status; botão "Registrar" reaproveita
  `AcoesRapidasContato`/`RegistrarInteracaoDialog` já existentes.
- **Extensão LinkedIn**: sincronizada via `sync:extension-status`,
  `sync:extension-cadencia`, `sync:extension-modelo` + edição manual
  espelhada das partes de fluxo de controle (normalização, `derivarModeloComercialExt`,
  verificação generalizada) em `linkedin-utils.js`/`background.js`.
- Testes: `test:crm` 1108/1108 (18 novos, arquivo dedicado
  `reestruturacaoReguaComercial.test.ts`), `test:linkedin-extension`
  337/337, typecheck e build limpos.
- **Pendências de saneamento de dado** (nenhuma ação automática): "Abordado"
  (116 contatos reais) e "Respondeu" (8 contatos reais) continuam com o
  literal antigo gravado — funcionam corretamente via alias/classificação,
  mas um backfill futuro (dry-run, com autorização) poderia normalizar o
  campo em si. "Respondeu" especificamente precisa de decisão humana (não
  há mapeamento automático seguro).

## [ATUAL] Remoção de status obsoletos, Atribuição Assistida e coluna Jornada Comercial (2026-08-07)

Rodada seguinte à reestruturação abaixo, na mesma data. SEM migration, SEM
backfill, SEM UPDATE em dado real — só remoção operacional (o que é
oferecido como opção nova) e leitura de compatibilidade para dado legado.

- **7 status removidos** de `STATUS_ABORDAGEM_OFICIAIS` (situacao.ts, 15→8
  entradas): `"Não aceitou"`, `"E-mail enviado"`, `"Follow-up necessário"`,
  `"Reunião agendada"`, `"Reunião realizada"`, `"Oportunidade criada"`,
  `"Cliente"`. Volumetria na remoção: 0 contatos reais em todos, exceto
  "E-mail enviado" (1). Cada um funde para "Convite enviado" ("Não
  aceitou", sem evidência) ou "Abordado" (os outros 6, implicavam
  evidência de comunicação) em `STATUS_ABORDAGEM_ALIASES` — leitura de dado
  legado, nunca oferecidos como opção nova. Funcionalidade preservada nos
  módulos próprios (follow-up/atividades, reunião/interações, oportunidade/
  módulo Oportunidades, verificação de aceite/`verificacoes_convite`,
  e-mail/`isComunicacaoAtivaEnviada`). Detalhe completo em
  `docs/claude/contatos-e-cadencia.md`.
- **"Atribuição assistida" removida por completo**: menu, rota
  `/atribuicao-assistida`, `src/lib/crm/atribuicaoAssistida.ts` + 2 arquivos
  de teste exclusivos deletados (nenhum outro consumidor, confirmado por
  grep antes da remoção). Atribuição de `responsavel_id` (normal, direta em
  Contatos/Empresas/Interações/Tarefas) **preservada e intacta**.
- **Coluna "Jornada comercial" removida** da listagem de Contatos
  (`contatos/index.tsx`) — header, ícone de raio (`AcoesRapidasContato`) e
  chips (`JornadaComercial`) retirados dessa tela; `colSpanTabela` ajustado.
  Ambos os componentes **continuam existindo e em uso** na página de
  Empresa (`empresas/$id.tsx`) — nada foi deletado do domínio comercial, só
  a apresentação nesta listagem específica.
- **3 views de Contatos removidas** (`views.ts`, `ContatoView`):
  `oportunidade-criada`, `reuniao-agendada`, `followup-necessario` — cada
  uma filtrava por um dos 7 status removidos; sem outro consumidor
  (confirmado por grep). Switch cases correspondentes removidas de
  `contatos/index.tsx`.
- **Cadência (`atividades.ts`, `getTransicoesValidasStatus`)**: mapa de
  avanço reescrito para nunca oferecer os 7 status removidos como destino
  (ex.: "Convite enviado" não avança mais para "Não aceitou"; "Apresentação
  enviada" não avança mais para "Reunião agendada"/"Oportunidade
  criada"/etc.) — `calcularProximoFollowupPorStatus`/
  `STATUS_COM_CADENCIA_AUTOMATICA`/`getTipoAtividadeContato` mantidos
  intactos (cadência de "Convite enviado"/"Apresentação enviada" e leitura
  legado de "Não aceitou"/"Follow-up necessário" continuam funcionando).
- **`indicadores-comerciais.tsx`**: card "Oportunidade criada" corrigido
  para contar a tabela real `oportunidades` (antes lia
  `contatos.status === "Oportunidade criada"`, que ia congelar em 0 a
  partir desta remoção — bug pego durante a própria tarefa, não
  pré-existente). Card "Reunião realizada" continua lendo só o literal
  legado (interações não são buscadas nesta tela, fora de escopo).
- **Extensão LinkedIn**: ressincronizada via `sync:extension-status`/
  `sync:extension-cadencia`/`sync:extension-modelo` a partir de
  `situacao.ts`/`atividades.ts`/`modeloComercial.ts` — `linkedin-utils.js`
  e `shared/*.json` regenerados, nenhuma edição manual de fluxo necessária
  (o binário/modelo comercial da extensão não mudou de forma, só de dados).
- Testes: `test:crm` 1090/1090 (era 1120/1120 antes desta rodada — queda
  de 30 vem da exclusão dos 2 arquivos de teste exclusivos de Atribuição
  Assistida), `test:linkedin-extension` 337/337, typecheck e build limpos.
  `test:scr-extension` não roda (extrator de empresa não referencia status
  de contato, confirmado por grep — fora de escopo desta rodada).

## [ATUAL] Reestruturação de status/abordagem/cadência (2026-08-07)

SEM migration — `contatos.status` é TEXT livre. Backfill **executado** (ver
abaixo), com autorização explícita do usuário.

- **Status**: `"1º MENSAGEM ENVIADA"` renomeado para `"Abordado"`;
  `"2º MENSAGEM ENVIADA"` removido da régua oficial, fundido em `"Abordado"`.
  Os dois nomes antigos continuam reconhecidos na leitura
  (`STATUS_ABORDAGEM_ALIASES`, situacao.ts) para qualquer CSV/import futuro
  com a grafia antiga, mas **não há mais dado real** nesses dois status:
  backfill `npx tsx scripts/normalize-status-abordagem.ts -- --apply`
  executado em 2026-08-07 (autorização explícita do usuário) — 116 contatos
  em "1º MENSAGEM ENVIADA" migrados para "Abordado" (0 erros); "2º MENSAGEM
  ENVIADA" já tinha 0 contatos. Confirmado por leitura fresca pós-execução.
- **Abordagem binária**: `isComunicacaoAtivaEnviada`/`STATUS_COMUNICACAO_ATIVA_ENVIADA`
  (situacao.ts) substituem a régua ternária D9 (confirmada/indeterminada/sem).
  Detalhe completo em `docs/claude/contatos-e-cadencia.md`.
- **Cadência**: gatilho automático (+7 dias) transferido de "1º/2º MENSAGEM
  ENVIADA" para `"Apresentação enviada"` — mesmo intervalo, nunca um número
  novo. `"Abordado"` nunca carrega cadência.
- **Dashboard**: seção "Abordagem comercial (D9)" renomeada para "Controle de
  contatos"; cards "Abordagem confirmada"/"Abordagem indeterminada" removidos;
  card "Conectados sem mensagem" removido (mesma população de "Sem abordagem
  comercial" — rota `/conectados-sem-mensagem` agora redireciona).
- **Rotas removidas**: `/abordagem-confirmada`, `/abordagem-indeterminada`.
- **Extensão LinkedIn**: sincronizada via `npm run sync:extension-status`,
  `sync:extension-cadencia`, `sync:extension-modelo` (dados) + edição manual
  espelhada em `derivarModeloComercialExt`/jornada de `linkedin-utils.js` e
  `content.js` (fluxo de controle, nunca gerado).
- **Reorganização adicional do Dashboard (mesma data, rodada seguinte)**:
  card "Em conversa ativa" (contatos) saiu de "Oportunidades e conversão" e
  entrou em "Controle de contatos" (mesmo contador/regra/lista, só mudou de
  seção); card empresa "Comunicação em andamento" **removido** (a função
  `isEmpresaComAbordagemEmAndamento` continua existindo — ainda usada pela
  coluna "Situação" de Empresas e pela página individual da Empresa, só o
  card do Dashboard saiu); "Sem abordagem em andamento" (empresas) renomeado
  para "Sem abordagem" com **régua nova**: `isEmpresaSemAbordagem` (binário
  canônico, exige `length > 0` — empresa sem contato nunca entra, diferente
  da régua ternária antiga). Detalhe em `docs/claude/empresas.md`.
- Testes: `test:crm` 1120/1120, `test:linkedin-extension` 337/337,
  `test:scr-extension` 150/150 (não afetado), typecheck e build limpos.

## [ATUAL] Modelo comercial novo, SEM tocar no Supabase (2026-08-05)

Restrição confirmada pelo usuário: o CRM está **em produção** em
`crm.ecprojetos.com.br` sobre este Supabase, e **nenhuma alteração de schema,
RLS ou dado** pode ser feita. Todo o modelo novo foi construído dentro dessa
restrição.

**Por que foi possível sem migration:** `interacoes` já existe com
`tipo/data/canal/responsavel_id/resultado/resumo/proxima_acao/proximo_followup`,
e `interacoes.tipo` é `text` LIVRE. Acrescentar vocabulário semântico não altera
o banco.

- `TIPOS_EVENTO_COMERCIAL` (constants.ts): Convite enviado · Conexão aceita ·
  Mensagem de apresentação enviada · Follow-up da apresentação enviado ·
  Abordagem comercial enviada · Follow-up da abordagem enviado ·
  Resposta recebida. Os tipos genéricos antigos continuam válidos para leitura.
- `src/lib/crm/modeloComercial.ts` — `derivarModeloComercial(contato, interacoes)`
  responde conexão/apresentação/abordagem/resposta com **quem** e **quando**.
  Hierarquia de confiança: `evento` > `status` > `ausente`, e a origem viaja
  junto com cada resposta. Do status legado, o FATO é derivado, mas nunca data
  nem responsável — inventar seria pior que não saber.
- `acoesSugeridas()` implementa os dois caminhos aprovados (padrão e direto): o
  CRM nunca obriga passar pela apresentação.
- `contatoPertenceVisao()` cobre as visões dentro dos conectados.

**Áreas cumulativas, também sem coluna nova** (`areaClassifier.ts`):
`inferirAreaContato` já calculava todas as áreas (`alternatives`) e a informação
era descartada. Agora `areasEfetivasContato({area, cargo})` = área ARMAZENADA
(principal, pode ser manual) ∪ áreas inferidas do cargo. Como a armazenada entra
sempre, **ajuste manual nunca é sobrescrito** (D4) sem precisar de
`areas_manuais`. `distribuicaoPorArea()` devolve contagem por área E total
distinto — a soma por área é maior que o total por definição, e a UI precisa
dizer isso.

**Limite honesto:** filtrar por área SECUNDÁRIA no servidor (com paginação real)
exigiria uma coluna `areas text[]` + índice GIN. Sem ela, o filtro cumulativo
funciona sobre o conjunto já carregado. Continua **pendente de autorização**.

**Sincronização da extensão** (nenhuma mudança no Supabase, sem Realtime — D7):
refresh forçado ao abrir painel/seletor, coalescência de requisições em voo
(N abas → 1 consulta), e broadcast `LISTAS_ATUALIZADAS` só quando o conteúdo
mudou de fato. Cache expirado nunca é servido a quem está esperando.

## [OBSOLETO] CRM e extensão com a MESMA régua de área/senioridade (2026-08-03, desfeito em 2026-08-20)

Esta seção descrevia a extensão de scraping espelhando a régua de área/
senioridade do CRM (`regra-crm.js`, gerado por `npm run sync:extension-simul8`,
provado por `src/lib/crm/simul8ScrSync.test.ts`). **Tudo isso foi deletado em
2026-08-20** (a pedido explícito do usuário — a extensão virou extração pura
de dados, sem classificação nenhuma; ver `docs/claude/extensao-linkedin.md`,
seção "Extração pura de dados — CSV/classificação removidos por completo").

O que continua válido e ATUAL, só no lado do CRM: `prepararContatoImportacao.ts`
→ `classificarAreaContatoDetalhado`/`classificarSenioridadeContato`
(`classify.ts`) deduzem área e senioridade SEMPRE a partir do Cargo — desde
2026-08-20 isso vale também para Senioridade (antes, um valor vindo do CSV
"vencia" a inferência; agora nenhum dos dois campos é lido do CSV, mesma
regra que Área já seguia). O modelo de importação (`/importar`, "Baixar
modelo CSV") não oferece mais colunas "Área"/"Senioridade" — nunca fizeram
sentido como entrada do usuário, já que o CRM sempre recalcula os dois.

Correção que veio junto: baixar de novo o CSV de uma empresa pelo painel
ignorava o modo de exportação e gerava um arquivo **diferente** do que a
extensão havia baixado sozinha ao concluir a empresa (exportava `item.leads`,
que guarda até os Excluídos, de propósito, para permitir trocar de modo).

## [ATUAL] `crm.ecprojetos.com.br` no ar e verificado (2026-08-03)

O domínio oficial do CRM está **funcionando**. O registro DNS que faltava foi
criado na zona da HostGator (pelo usuário) e propagou:

```
crm.ecprojetos.com.br  CNAME  931e23da65d7596c.vercel-dns-017.com.  (TTL 300)
                       -> 216.198.79.65 / 64.29.17.65   (IPs da Vercel)
```

Confirmado com resposta autoritativa de `nspro62.hostgator.com.br` e **sem
registro A conflitante** (o A antigo, `34.111.179.208`, não existe mais).

- `vercel domains verify crm.ecprojetos.com.br` → `status: ok`,
  `reason: configured_correctly`, `misconfigured: false`.
- `https://crm.ecprojetos.com.br` → HTTP 200, SSL válido.
- Validado no navegador: carrega, `RouteGuard` redireciona para
  `/login?redirect=%2F`, tela de login renderiza.
- **Nameservers NÃO foram alterados** (seguem `nspro62/63.hostgator.com.br`) —
  e-mail (MX) e os outros subdomínios intactos.
- Site institucional (`ecprojetos.com.br` / `www.`, projeto `lp-ec`) **não foi
  tocado**. O apex continua servindo o site público, nunca o CRM — repontá-lo
  derrubaria o site da empresa. Pedido nesse sentido em 2026-08-03 foi
  deliberadamente NÃO executado, por falta de confirmação explícita de que o
  site poderia sair do ar.
- Alias temporário `ecprojetoscrm.vercel.app` (criado em 2026-07-29 como
  contorno enquanto o DNS estava quebrado) **removido** — estava fixado num
  deployment específico e passaria a servir código velho.

Consequência: o `DEFAULT_CONFIG.crmUrl` da extensão
(`https://crm.ecprojetos.com.br`, definido em 2026-07-29) agora está correto e
funcional — "Abrir no CRM" funciona sem override em `options.html`.

## [ATUAL] RLS ESTÁ APLICADA em produção — documentação anterior estava errada (2026-08-03)

Diagnóstico de um erro real relatado pelo usuário na extensão ("Erro de
permissão no Supabase. Verifique RLS/chave.").

**Achado principal, confirmado ao vivo via REST** (a sessão desta data TEVE
acesso de rede ao Supabase, diferente da limitação registrada em 2026-07-27):

```
GET /rest/v1/contatos?select=id&limit=1   (apenas chave publicável/anon)
  -> HTTP 200, corpo []          # idem empresas, responsaveis
```

`contatos` tem ~2945 linhas. Com a RLS ainda aberta (`FOR ALL USING (true)`)
essa chamada devolveria **uma linha**; devolveu `[]`. O status 200 (não 403)
mostra que os GRANTs de `anon` seguem intactos — ou seja, é a **RLS filtrando
linhas**. Conclusão: a migration `20260724100000_rls_exige_autenticacao.sql`
**foi aplicada** ao banco de produção.

**Consequências práticas:**
- Todo trecho da documentação que diz "a camada de RLS no banco ainda não foi
  fechada" / "RLS hoje está aberta" está **obsoleto**. O cabeçalho do próprio
  arquivo da migration ainda diz "NAO APLICADA ainda" — é enganoso, não
  confiar nele (arquivo não editado nesta tarefa por precaução).
- A extensão agora **depende de login**: sem sessão Supabase Auth válida ela
  não lê nada. `anon` não tem mais acesso a dado nenhum.
- Comportamento observado por status: JWT inválido/expirado → **401**
  (`PGRST301 "JWT cryptographic operation failed"`) → mapeado para
  `AUTH_REQUIRED`; anon sem `Authorization` → **200 `[]`**. Nenhum dos dois
  produz o 403 da mensagem relatada.

**Ainda em aberto (não foi possível fechar sem acesso à máquina do usuário):**
a causa exata do 403 relatado. Os 4 códigos que produzem aquela mensagem eram
`SUPABASE_UNAUTHORIZED`, `SUPABASE_FORBIDDEN_RLS`, `SUPABASE_KEY_MISSING` e
`SUPABASE_NOT_CONFIGURED` — todos com a MESMA frase, o que impedia distinguir
"config ausente" de "acesso negado". Corrigido nesta tarefa (abaixo). O passo
que falta é o usuário expandir "Detalhe técnico" no painel e informar o código.
Suspeita registrada: a **cópia externa antiga** da extensão (Desktop, pré-auth)
mapeia `401 -> SUPABASE_UNAUTHORIZED`, que cai exatamente nessa frase — a
versão do repo não emite mais esse código.

**Correções aplicadas nesta tarefa:**
- `content.js`: mensagem de 403 reescrita para apontar a causa real e provável
  ("faça login com a mesma conta do CRM") em vez de mandar investigar
  RLS/chave. Nova mensagem dedicada `naoConfigurado` para
  `SUPABASE_KEY_MISSING`/`SUPABASE_NOT_CONFIGURED`, checada ANTES de
  `CODES_PERMISSAO` — antes as duas situações, com ações opostas (configurar
  vs. logar), compartilhavam a mesma frase.
- `background.js` (`getConfig`), **bug real**: a URL salva de um projeto
  Supabase proibido era descartada, mas a **chave salva ao lado dela não** —
  URL e chave são gravadas em par por `handleSaveConfig`, então sobrava a
  combinação "URL nova + chave velha", que o Supabase responde com 401/403.
  Agora a chave é descartada junto. O teste que já existia salvava
  `"chave-do-projeto-antigo"` mas só verificava a URL — lacuna coberta.

**Validação de schema contra o banco real** (o que teste com mock não pega): as
8 formas de query que a extensão monta foram executadas contra produção e todas
responderam **HTTP 200** — nível 1 (`linkedin_normalizado=eq.`), nível 2
(`linkedin=ilike.*` + `limit`), nível 3 (embed `empresas!inner(id,nome)`),
nível 4 (`nome=ilike.*` + `limit`), `LIST_EMPRESAS`, `LIST_RESPONSAVEIS`,
lookup por `empresas.nome_normalizado` e `TEST_SUPABASE_CONNECTION`. Confirma
que os 17 campos de `CONTATOS_SELECT` existem, que os embeds resolvem e que o
`limit=200` novo é aceito — **zero drift entre extensão e schema**. Um 400 aqui
indicaria coluna renomeada/removida; nenhum apareceu.

**O que NÃO foi possível verificar** (e por que): o caminho de dados
autenticado ponta a ponta. Exige uma sessão Supabase Auth de um usuário real, e
a senha do usuário nunca deve ser pedida nem armazenada. Criar um usuário de
teste seria escrita em `auth.users` de produção, o que exige autorização
explícita. Portanto: tudo que não depende de credencial está verificado ao
vivo; o SELECT autenticado retornando linhas depende de o usuário logar na
extensão (obrigatório desde que a RLS foi aplicada).

## Unificação das extensões — Fases 0 e 1 concluídas (2026-07-29)

Início do projeto de fundir a extensão conectora do CRM com o extrator
multiempresa numa única extensão de prospecção. Plano completo e decisões:
`docs/claude/extensao-linkedin.md`.

**Fase 0 — inventário e preservação:**
- As três extensões de scraping viviam **só** em
  `Desktop\...\2. Extensão Prospecção Google Chrome\`, fora do Git. Copiadas
  para `extensions/archive/` (`linkedin-scr-v2`, `extension-v3`,
  `eexxx-experimental`) e versionadas. `extensions/archive/README.md` registra
  linhagem, o que vale salvar de cada e 10 bugs conhecidos (para não serem
  reintroduzidos). Pasta ignorada pelo ESLint — código congelado.
- **Correção de documentação**: `extensao-linkedin.md` afirmava que o extrator
  multiempresa estava "descontinuado, sem substituto" — era falso.
- **Cópia externa divergente identificada**: a `LinkedIn Profile Extension` que
  está no Desktop é de 2026-07-17, **anterior à autenticação** (confirmado por
  SHA256 e pela ausência de `AUTH_SIGN_IN`). A canônica é a do repo. A externa
  **não foi apagada** (fora do repo) — recomendado remover.
- **[DECIDIDO] revisado**: navegação em massa no LinkedIn foi **liberada** por
  decisão explícita do usuário (antes proibida). Convite/mensagem continuam
  sempre manuais. Contexto e risco aceito registrados em `extensao-linkedin.md`.

**Fase 1 — correções na extensão ativa** (`LinkedIn Profile Extension/`):
- `DEFAULT_CONFIG.crmUrl`: `http://localhost:8080` → `https://crm.ecprojetos.com.br`.
  Em instalação nova o botão "Abrir no CRM" apontava para um servidor de dev.
  Teste correspondente atualizado (`background.test.mjs`).
- `DIAGNOSTICO` virado para `false` em `background.js` e `content.js` (estava
  `true`, despejando ~50 `console.log` em toda página do linkedin.com).
  **Pendência**: deveria ser flag de build, não constante editada à mão —
  resolver junto com o passo de build da Fase 2.
- `fetchComRetry` agora respeita o header `Retry-After` (novo `retryAfterMs`,
  aceita segundos e data HTTP, teto de 30s). Antes o 429 era retentado 3× com
  backoff cego de 500/1000/2000ms, reincidindo dentro da janela de rate limit.
- Novo `invalidarCacheEmpresas()` chamado após criar empresa em
  `resolverEmpresaId` — antes o `LIST_EMPRESAS` seguinte devolvia a lista em
  cache, sem a empresa recém-criada, por até 90s.
- Níveis 2 e 4 de busca ganharam `limit=200` (`LIMITE_LINHAS_BUSCA_ILIKE`) —
  eram as únicas consultas sem teto. Novo `buscaSaturada()` avisa quando o
  conjunto candidato é truncado, em vez de degradar em silêncio.
- `CLAUDE.md` Seção 7 corrigida: mandava rodar `test:extension` e
  `test:extension-extrator`, que **não existem**. O real é
  `test:linkedin-extension`; `npx tsc --noEmit` trocado por `npm run typecheck`.

**Descartado após verificação**: adicionar a permission `tabs` (levantada na
auditoria como "dependência implícita"). Existe teste deliberado exigindo que
`tabs` fique FORA — `chrome.tabs.query({url})` e ler `tab.url` já funcionam via
`host_permissions`; a permission só é necessária para abas sem host permission.
Adicionar ampliaria privilégio sem ganho.

**Adiado para a Fase 2 (bundler), deliberadamente**: remover as ~205 linhas de
código morto de `linkedin-utils.js` (o motor `resolverContatoExt`/
`pontuarCandidatoExt` nunca é chamado em runtime — há **dois modelos de
confiança concorrentes**, e o comentário do arquivo afirma falsamente que o
motor é usado). Apagar agora quebraria os testes de equivalência com o lado TS;
com o bundler o espelhamento deixa de existir e o problema se resolve na raiz.
Mesmo raciocínio para os ~192KB de `*.test.mjs` embarcados na pasta da extensão.

**Validação:** `test:crm` 632/632, `test:linkedin-extension` 274/274,
`typecheck` sem erros, `build` sucesso. Lint dos arquivos alterados: 44
violações de formatação **pré-existentes** (baseline em `HEAD` era 45),
**zero introduzidas** — confirmado por diff de mensagens contra `HEAD`. Nenhuma
migration aplicada, nenhum dado real alterado, nenhum RLS alterado, sem push.

## Fluxo ativo de desenvolvimento (2026-07-27)

- Desenvolvimento direto no VS Code, com o Claude Code como executor local
  (leitura/edição de código, testes, build, git local) — não há mais fluxo
  ativo via Lovable.
- **Lovable saiu do projeto por completo (2026-09-04)**: não é ambiente de
  desenvolvimento, não publica, não é dependência de build e não existe mais
  em runtime. `@lovable.dev/vite-tanstack-config` (e com ele `lovable-tagger`
  e `@tanstack/devtools-vite`, que vinham como dependências transitivas dele)
  foi REMOVIDO; `vite.config.ts` passou a montar a lista de plugins de forma
  explícita, com apenas o que o projeto usa de fato (tailwindcss, alias `@`,
  tanstackStart, nitro só na build, plugin-react). Também saíram do runtime
  `reportLovableError` (enviava todo erro de boundary para
  `window.__lovableEvents`) e o `suppressHydrationWarning` do shell SSR, que
  só existia por causa do `data-tsd-source` carimbado por aquele plugin.
  Guardas contra reintrodução: `scripts/verificar-bundle-limpo.mjs`
  (`postbuild`, falha a build) e testes em `src/lib/crm/rootShell.test.ts`.
- **Vercel é o ambiente de produção** (deploy manual, autorizado
  separadamente — nunca automático a partir de uma sessão do Claude Code).
- Controle de versão: Git, branch de trabalho atual (verificar
  `git branch --show-current`), commits locais primeiro, push só com
  autorização explícita.
- RLS do Supabase: **camada de aplicação** autenticada de ponta a ponta —
  `RouteGuard.tsx` exige sessão Supabase Auth em toda rota web, a extensão
  LinkedIn agora também autentica com a mesma conta (login/logout via
  Supabase Auth, token renovado, nunca a `anon key` — ver
  `docs/claude/extensao-linkedin.md`), e `service_role` nunca é usado no
  frontend/extensão. **A camada de RLS no banco em si ainda não foi
  fechada**: a migration `20260724100000_rls_exige_autenticacao.sql` (troca
  as policies abertas `USING (true)` por `auth.uid() IS NOT NULL`) está
  escrita e com rollback pronto, mas seu próprio cabeçalho declara "NAO
  APLICADA ainda" — aplicar é decisão do usuário (ver
  `docs/claude/supabase-e-migrations.md`), não presumir aplicada só porque o
  arquivo existe.
- Extensão LinkedIn: autenticada (Supabase Auth própria, não mais `anon
  key`), ações manuais (nunca automáticas).
- RBAC: **não implementado** — decisão atual, não pendência esquecida.
- Backfill `servicos_produtos`/SIMUL8: **executado em 2026-08-12** — ver
  seção "[ATUAL] Serviço/Produto habilitado + backfill global SIMUL8/
  Guilherme" no topo deste documento.
- CSP: **duas políticas** definidas em `vite.config.ts` e aplicadas via
  `nitro.routeRules` (confirmadas em `.output/public/_headers` após
  `npm run build`): `Content-Security-Policy` ENFORCING com as diretivas que
  não dependem de script (connect/style/img/font/object/base-uri/
  frame-ancestors/form-action) e `Content-Security-Policy-Report-Only` com a
  política estrita completa. `script-src`/`default-src` ficam de fora do
  enforcing porque o TanStack Start injeta um `<script>` inline de hidratação
  em toda página SSR. **Fontes 100% self-hospedadas** (`@fontsource/inter` no
  app, `@fontsource/montserrat` no /login) — a Montserrat vinha do Google
  Fonts e teria sido bloqueada por `font-src 'self' data:` no primeiro deploy
  desta branch; foi internalizada em 2026-09-04 em vez de afrouxar a política.
  Verificado ao vivo: zero requisição para fonts.googleapis.com/gstatic.com.
- `overrides` no `package.json` (2026-09-04): `browserslist` fixado em
  `4.28.8`. Motivo: o passo "Audit (production dependencies)" da CI
  (`npm audit --omit=dev`) já falhava em `HEAD` por 2 advisories high em
  `browserslist <= 4.28.6` (chega ao runtime por
  `@tanstack/react-start` -> `@tanstack/start-plugin-core` -> `@babel/core`).
  `4.28.8` corrige as duas, está dentro do range `^4.24.0` que o Babel exige e
  tem ~1 mês de idade — a versão mais nova (`4.28.9`) tinha 11h de publicação,
  dentro da janela de 24h da política de supply chain do `bunfig.toml`.
  Revisitar quando a cadeia do Babel subir sozinha.
- CI local versionada em `.github/workflows/ci.yml` (`pull_request`/`push`
  para `main`): `npm ci`, typecheck, `test:crm`, `test:linkedin-extension`,
  `build`, `npm audit --omit=dev`. Sem secrets, sem acesso ao Supabase, sem
  deploy.
- Testes atuais (`npm run test:all`, 2026-09-04): `test:crm` 1.852,
  `test:linkedin-extension` 522, `test:scr-extension` 116,
  `test:linkedin-worker` 44 — **2.534 no total, 0 falhas**. Ver
  `docs/claude/testes.md`.
- Scripts de desenvolvimento (2026-09-04): **`npm run dev` É o modo rápido** —
  não existe mais `dev:fast` (virou redundante quando a instrumentação saiu do
  `vite dev`) nem `build:dev` (gerava bundle "de produção" com React em modo
  dev; removido para que não haja caminho fácil de publicar uma build
  contaminada). Invalidação de cache tem fonte única em
  `src/lib/crm/cacheKeys.ts`, com teste de contrato por entidade e uma guarda
  mecânica (`cacheKeys-cobertura.test.ts`) que lê o código-fonte e falha se
  alguma `queryKey` nova ficar sem invalidador.
- **Limitação de ambiente registrada nesta data**: a sessão local do Claude
  Code (sandbox) não teve acesso de rede ao projeto Supabase
  (`biwzcyeziuggvnsvyyks.supabase.co`) — TCP para as duas IPs resolvidas
  expirou por timeout (confirmado via `curl` direto, fora do navegador).
  Validação visual autenticada (login real, telas com dados ao vivo,
  mutations interceptadas) não pôde ser executada nesta sessão por esse
  motivo — não é falha de código, é limitação de conectividade do ambiente
  de execução. Rotas públicas (`/login`, `/esqueci-senha`,
  `/redefinir-senha`, 404) não dependem do Supabase para renderizar e
  continuam validadas.

## Achado da preparação de publicação: `origin/main` com `types.ts` desatualizado (2026-07-23)

Ao auditar a branch `feature/extrator-multiempresa-simul8` para publicação,
`origin/main` tinha 2 commits (`60cd27d`, `23a1816` — mensagens genéricas,
aparentam ser auto-sync do Lovable) que **removem o tipo da tabela
`negocios`** de `src/integrations/supabase/types.ts` (138 linhas). Verificado
ao vivo via REST (`GET /rest/v1/negocios`, chave anônima) — a tabela **ainda
existe** no projeto Supabase ativo (`biwzcyeziuggvnsvyyks`, produção). Ou
seja, o `types.ts` de `origin/main` está desatualizado/incorreto, não o
nosso. **Não basear nenhum merge/PR em `origin/main` sem antes confirmar com
quem gerou esses 2 commits** (provavelmente uma sincronização do Lovable
contra um snapshot antigo do schema) — do contrário um merge ingênuo poderia
reintroduzir um `types.ts` sem `negocios`, quebrando a tipagem do módulo
Negócios sem nenhuma mudança real no banco.

## Criação automática de empresas na importação de contatos (2026-07-19)

**Causa raiz corrigida**: `prepararLinhaContatoCSV` invalidava a linha
inteira ("Empresa não encontrada") sempre que o nome da empresa do CSV não
batia (via lookup de string bruta, lower+trim) contra as empresas já
cadastradas — mesmo quando o nome era claramente uma empresa nova e legítima
(ex.: "Fogas", "Foundever", "Brasil Port"). Ver
`docs/claude/importacao-exportacao.md` para o detalhamento completo.

**Corrigido nesta tarefa:**
- `resolverEmpresasDaImportacao` (`src/lib/crm/dedupe.ts`, reutiliza
  `identidadeEmpresa.ts`) — resolução em memória, sem query por linha:
  existing/new/ambiguous/invalid. Empresa ausente do CRM nunca invalida o
  contato.
- `identidadeEmpresa.ts`: `normalizarEmpresaChaveComparacao` ganhou remoção
  de acento (lacuna real — antes "Fresenius Kabi" e "FRESÉNIUS KABI" não
  batiam na chave solta).
- `prepararLinhaContatoCSV` ganhou `resolverEmpresaPorNome` — empresa nova
  produz `empresaNovaPendente` (payload preenchido, `empresa_id` só
  resolvido na confirmação); empresa ambígua/inválida continua invalidando a
  linha.
- `importar.tsx`: preview com contadores de empresas novas/existentes/
  ambíguas e seção "Empresas que serão criadas" (nome + contagem de
  contatos). Confirmação revalida empresas contra o estado fresco do banco
  (evita corrida entre preview e confirmação), cria em lote com retorno de
  IDs (`inserirEmLotes(..., { retornarLinhas: true })`, novo parâmetro
  opcional, não quebra os demais chamadores), reaproveita empresa criada por
  outra sessão em caso de conflito de unicidade, só cria contatos depois de
  todos os `empresa_id` resolvidos, invalidação de cache consolidada ao
  final.
- Índice único `empresas_nome_normalizado_uniq` (`lower(trim(nome))`) **já
  existia** desde a migration base — nenhuma migration nova necessária para
  a proteção de concorrência/duplicidade (Seção 12 do pedido).
- Preservado sem alteração: importação de contatos pela página da empresa
  (`ImportarContatosEmpresaDialog.tsx`) — empresa sempre fixa, nunca cria
  empresa nova.

Nenhuma migration aplicada, nenhum dado real alterado, nenhum RLS alterado.

## Reconstrução da detecção de contatos LinkedIn ↔ CRM (2026-07-19)

**Causa raiz do caso real** ("adilson-júnior-5941b2231" não reconhecido):
`linkedin_normalizado` nunca preenchido para o contato + o fallback por
`linkedin` bruto (`buscarContatoPorLinkedinBruto`, background.js) construía
o filtro `ILIKE` a partir do slug já DECODIFICADO, enquanto o valor gravado
no banco ainda tinha o acento percent-encoded como texto literal — `ILIKE`
nunca decodifica, as duas representações da mesma URL nunca batiam. Ver
`docs/claude/extensao-linkedin.md` para o detalhamento completo.

**Corrigido nesta tarefa:**
- Normalizador canônico único (`src/lib/crm/linkedinIdentity.ts`) —
  substitui as duas implementações divergentes que existiam em `dedupe.ts`.
  Decode repetido (cobre encoding duplicado), NFKC, hífen Unicode, slug
  isolado, chave agressiva de comparação. Espelhado (mesma convenção
  hand-mirrored já usada para status/área) em `linkedin-utils.js`.
- `buscarContatoPorLinkedinBruto` corrigido: âncora ASCII do slug em vez do
  slug decodificado inteiro no `ILIKE` — imune a diferença de encoding entre
  o valor buscado e o valor armazenado.
- Correção automática segura de `linkedin_normalizado`/`linkedin` quando o
  nível 2 encontra 1 candidato exato — não exige mais clique manual em
  "Sincronizar LinkedIn" para o caso evidente.
- Motor de pontuação de confiança (`src/lib/crm/linkedinResolucao.ts`,
  espelhado em `linkedin-utils.js`) — score explícito e explicável, 4 faixas
  de confiança. Nunca confirma automaticamente por nome quando há homônimos.
- `identidadeNome.ts`/`identidadeEmpresa.ts` — normalização de nome (nunca
  remove Júnior/Filho/Neto) e empresa (aliases confirmados vazios por
  padrão — "EroBrasil"/"Ero Brasil S.A." nunca são tratadas como iguais
  automaticamente).
- Edição manual de LinkedIn em `contatos/$id.tsx` agora também grava
  `linkedin_normalizado` (antes só gravava `linkedin`, deixando o contato
  invisível para a extensão até um backfill manual).
- Migration `20260719100000_contatos_linkedin_chave_nome_normalizado.sql`
  (colunas geradas `linkedin_chave`/`nome_normalizado` + índices) criada,
  **não aplicada**. `backfillLinkedin.ts` estendido com auditoria de colisão
  por chave agressiva (além de por slug) e diagnóstico de correções — só
  leitura, nenhuma escrita realizada.
- 82 testes novos/atualizados (`linkedinIdentity.test.ts`,
  `identidadeNome.test.ts`, `identidadeEmpresa.test.ts`,
  `linkedinResolucao.test.ts`, ampliação de `dedupe.test.ts`,
  `backfillLinkedin.test.ts`, `linkedin-utils.test.mjs`,
  `background.test.mjs`) — inclui o caso real anonimizado ponta a ponta.

Nenhuma migration aplicada, nenhum dado real alterado, nenhum RLS alterado.

## Consolidação para publicação no GitHub (2026-07-17/18)

Tarefa de fechamento técnico antes de abrir o repositório para consolidação.
Resumo do que mudou além do já registrado na seção seguinte (Serviço/Produto):

- **Extensões antigas removidas definitivamente**: `chrome-extension/` e
  `chrome-extension-extrator/` — `git rm` formal (não só deleção pendente),
  toda referência em scripts/testes/eslint/docs atualizada.
  `LinkedIn Profile Extension/` é a única extensão ativa.
- **Gerenciador de pacotes unificado em npm**: `bun.lock` removido
  (`git rm`) — `package-lock.json` é a única fonte de lock.
- **Negócio↔Contato**: `src/lib/crm/negocioContatos.ts` (novo) unifica a
  query key `negocio-contatos` (antes `negocios/index.tsx` e
  `negocios/$id.tsx` usavam prefixos diferentes e nunca se invalidavam) e
  corrige o delete-sem-verificação-de-erro em `negocios_contatos`
  (`substituirVinculosNegocioContato` — sempre verifica o erro do delete
  antes de seguir para o insert).
- **Importação**: `importar.tsx` trocou `select("*")` por listas explícitas
  de colunas (empresas/contatos); invalidação de cache pós-importação
  (geral e por empresa) unificada em `src/lib/crm/cacheKeys.ts`
  (`invalidarCacheContatos`).
- **Salvamento por linha**: `src/hooks/usePendingKeys.ts` (novo) substitui o
  `isPending` de uma mutation única (que desabilitava a mesma célula em
  TODAS as linhas enquanto qualquer uma salvava) por um `Set<contatoId:campo>`
  — aplicado em `contatos/index.tsx`, `contatos/$id.tsx`, `empresas/$id.tsx`,
  `AtividadesJanelaFixaView.tsx`. Modais dedicados de motivo de perda
  (`MotivoPerdaDialog`, só uma instância pode estar aberta por vez)
  mantiveram o `isPending` da mutation inteira, deliberadamente.
- **Concorrência na troca de status**: `src/lib/crm/historico.ts` ganhou
  `atualizarContatoComTransicaoStatus` — condiciona o UPDATE de status ao
  valor ainda ser o mesmo lido na tela (`compare-and-swap` via
  `.eq("status", statusAnterior)`, mesmo padrão já usado por
  `registrarVerificacaoAceiteMut`) e lança erro claro (0 linhas afetadas) em
  vez de sobrescrever silenciosamente uma transição mais nova ou duplicar
  histórico. Substituiu 4 implementações quase idênticas (duplicadas) em
  `contatos/index.tsx`, `contatos/$id.tsx`, `empresas/$id.tsx`,
  `useAtividadesData.ts`. Testado em `historico.test.ts`.
- **Migrations de índice criadas, NÃO aplicadas**:
  `20260718100000_empresas_segmento_idx.sql` (índice simples em
  `empresas.segmento`) e `20260718100500_busca_textual_pg_trgm.sql`
  (`pg_trgm` + GIN trigram em `contatos.nome/cargo/email` e `empresas.nome`,
  acelera ILIKE sem mudar comportamento da busca).
- **Filtro "Não definido" de Serviço/Produto** (`eq("servicos_produtos","{}")`):
  revisado — já correto (`construirClausulaFiltroServicosProdutos`,
  testado). Array vazio nunca é `null` (coluna `NOT NULL DEFAULT '{}'`); após
  o backfill de SIMUL8 esse filtro pode retornar 0 linhas para os contatos
  existentes, mas continua tecnicamente correto para contatos futuros criados
  sem seleção. Nenhum índice dedicado criado para esse caso raro (GIN não
  acelera igualdade de array vazio; sem medição que justifique o custo).
- **Atividades — medição antes de decidir sobre paginação**: `contatos`
  (~2945 linhas) e `empresas` (~50 linhas) confirmados via REST; `tarefas`/
  `oportunidades`/`negocios` não puderam ser medidos nesta passada (RLS
  bloqueia leitura por chave anônima nessas tabelas, e a Management API não
  está disponível neste ambiente). Dado o volume confirmado (milhares, não
  milhões) e que `useAtividadesData.ts` já usa `fetchAllRows` (paginação em
  lotes paralelos de 1000, não um dump ingênuo), **decisão: não reescrever
  para paginação server-side agora** — registrar como tarefa futura separada
  se o volume real crescer a ponto de justificar.
- **Dependências não utilizadas removidas** (confirmado: nenhum import fora
  do próprio wrapper `src/components/ui/*.tsx`, nenhum import dinâmico, nada
  em `docs`/`scripts`): `embla-carousel-react`, `vaul`, `recharts`,
  `react-resizable-panels`, `@radix-ui/react-menubar`,
  `@radix-ui/react-navigation-menu`, `@radix-ui/react-context-menu`,
  `input-otp` — removidas do `package.json` e os 8 wrappers shadcn órfãos
  (`carousel.tsx`, `chart.tsx`, `context-menu.tsx`, `drawer.tsx`,
  `input-otp.tsx`, `menubar.tsx`, `navigation-menu.tsx`, `resizable.tsx`)
  deletados de `src/components/ui/`.
- **`src/routes/contatos/index.tsx` (1601 linhas) — avaliação de split
  registrada, NÃO implementada**: o arquivo mistura filtros, tabela,
  diálogos de cadastro/edição e mutations num só componente. Dividir
  reduziria risco de regressão e facilitaria teste isolado de cada parte,
  mas a reescrita em si é uma mudança de superfície grande demais para
  entrar nesta consolidação sem sua própria revisão dedicada — registrado
  aqui como **tarefa futura**, não decidida sozinho.
- `npm run typecheck` (novo — `tsc --noEmit` + `typecheck:scripts`) e
  `typecheck:scripts` (`tsc -p scripts/tsconfig.json --noEmit`) adicionados
  ao `package.json`.
- RLS **não foi alterada** em nenhum momento desta tarefa (pendência
  registrada, deferida por decisão explícita do usuário — ver
  `docs/claude/supabase-e-migrations.md`).

## Revisão ponta a ponta: Serviço/Produto multivalorado (2026-07-17)

**Causa raiz do bug relatado** ("coluna Serviço/Produto não funciona"): a
migration `20260716120000_contatos_servico_produto.sql` (campo singular
`servico_produto`, tarefa anterior) nunca foi aplicada no banco real, e a
flag `SERVICO_PRODUTO_DISPONIVEL` já estava `false` — todo `.update()` que
tentasse gravar esse campo tinha o campo removido em silêncio pelo
`protegerPatchServicoProduto` correspondente ANTES de chegar ao Supabase.
Como o patch resultante ficava vazio mas o `.update({})` mesmo assim
retornava sucesso, o toast "Salvo" aparecia sempre, mesmo sem nenhuma
gravação real — e o `select` também nunca pedia a coluna de volta, então o
valor exibido revertia para "Não definido" após qualquer refresh.

**Corrigido nesta tarefa:**
- Campo redesenhado como multivalorado: `servicos_produtos text[]`
  (substitui `servico_produto` — nunca aplicado, nunca funcional). Nova
  migration `20260717090000_contatos_servicos_produtos.sql` (criada, **não
  aplicada**) e flag `SERVICOS_PRODUTOS_DISPONIVEL` (`schemaFlags.ts`, ainda
  `false`).
- Nova salvaguarda genérica `garantirPatchNaoVazio` (`schemaFlags.ts`):
  qualquer mutation de campo único que fique vazia depois de um
  `protegerPatch*` agora lança erro explícito em vez de deixar o Supabase
  responder sucesso a um `.update({})` sem efeito — corrige a causa raiz de
  forma reutilizável para qualquer flag futura no mesmo padrão.
  Mutations multi-campo (cadastro/edição completa) continuam salvando os
  demais campos normalmente, com aviso complementar (`toast.warning`)
  quando Serviço/Produto especificamente não pôde ser persistido.
  Distribuído em: `contatos/index.tsx` (`fieldMut`, `saveMut`),
  `contatos/$id.tsx` (`fieldMut`), `empresas/$id.tsx` (`fieldMutContato`).
- Célula/perfil/cadastro passam a usar `InlineMultiSelect`/checkboxes reais
  (nenhum/SIMUL8/Consultoria/ambos), sempre enviando o array completo
  normalizado (`normalizarArrayServicosProduto`, ordem oficial, sem
  duplicata) — nunca só a opção clicada.
- Filtro da coluna (já era `MultiSelectFilterList`, cumulativo) passou a usar
  `overlaps`/`eq "{}"` (`construirClausulaFiltroServicosProdutos`,
  `constants.ts`) em vez de `.in()`/`.is(null)` (incompatível com array).
- Importação/exportação (geral e por empresa) aceitam múltiplos valores
  separados por `;`/`,` (`normalizarServicosProduto`, `dedupe.ts`) e
  exportam com o mesmo separador (`formatarServicosProdutoCSV`) — round-trip
  preservado.
- Backfill de SIMUL8 para todos os contatos existentes (preservando
  Consultoria) preparado em `supabase/backfills/20260717_backfill_simul8_contatos.sql`
  — SQL set-based, com prévia/auditoria/rollback, **não executado**.
- Commodity removida de todo o sistema (código/tipos/filtros/cadastro/
  importação/exportação) — migration de remoção
  `20260717091000_remove_commodity_empresas.sql` criada, **não aplicada**.
- "Indústria Farmacêutica" adicionada a `SEGMENTOS` (tipo de empresa) — sem
  migration (coluna `segmento` já é TEXT livre); importação reconhece
  variações sem acento/caixa via `normalizarSegmentoEmpresa`.

Nenhuma migration foi aplicada, nenhum backfill foi executado, nenhum dado
real foi alterado. Ver `docs/claude/contatos-e-cadencia.md` e
`docs/claude/empresas.md` para o estado detalhado de cada campo.

## Branch canônica

Branch em uso no momento desta reorganização: `feature/extrator-multiempresa-simul8`
(confirmado via `git branch --show-current`). Não há uma branch "canônica"
fixa documentada além de `main` — cada tarefa relevante deve rodar em sua
própria branch de trabalho, e a sessão deve continuar na branch atual
salvo instrução explícita em contrário.

## Git

`git status --short` limpo antes desta reorganização (só os arquivos novos
de `docs/claude/` e a reescrita de `CLAUDE.md` foram adicionados por esta
tarefa). Commits mais recentes antes desta tarefa: importação mínima de
contatos (`feat`/`test`), documentação e testes do extrator multiempresa
LinkedIn (`chore`/`feat`/`test`).

## Testes conhecidos

Confirmado em 2026-07-19 (criação automática de empresas na importação de
contatos) — revalidar se algum código em `src/lib/crm/` ou nas extensões
mudar depois desta data:

- `npm run test:crm` — **609 testes, 609 passando** (0 falhas). Inclui os
  18 testes novos desta tarefa (`resolverEmpresasDaImportacao.test.ts`,
  ampliação de `prepararContatoImportacao.test.ts` e
  `identidadeEmpresa.test.ts`), além dos ~46 da tarefa anterior
  (`linkedinIdentity.test.ts`, `identidadeNome.test.ts`,
  `linkedinResolucao.test.ts`, ampliação de `dedupe.test.ts` e
  `backfillLinkedin.test.ts`).
- `npm run test:linkedin-extension` — **258 testes, 258 passando** (0
  falhas). Inclui 8 testes novos de equivalência com o lado TS
  (`linkedin-utils.test.mjs`) e a ampliação do teste de nível 2 em
  `background.test.mjs` (auto-correção de `linkedin_normalizado`).
- `npm run typecheck` (`tsc --noEmit` + `typecheck:scripts`) — sem erros.
- `npm run build` — sucesso.
- Scripts obsoletos (`test:extension`, `test:extension-extrator`) removidos
  do `package.json` — nenhuma suite roda mais contra as pastas antigas.

## Ativação em produção: verificações sem aceite (2026-07-15)

Migration `20260715130000_verificacoes_aceite_convite.sql` **aplicada** no
projeto Supabase ativo (`biwzcyeziuggvnsvyyks`, via Management API) e
`VERIFICACOES_ACEITE_DISPONIVEL` **virada para `true`** em `schemaFlags.ts`
— a funcionalidade completa está em produção. Confirmado por leitura direta
das colunas novas (`verificacoes_convite`/`verificacao_convite_em`, DEFAULT
aplicado a todas as linhas existentes) e por validação manual ponta a ponta
contra o banco real (contato sintético criado e apagado ao final — 1ª
verificação reagenda e mantém no fluxo normal, reagendamento simples nunca
incrementa, clique duplo concorrente nunca duplica, 2ª verificação move para
a categoria especial e é excluída de `abordagensRows`/Dashboard). Nenhum
dado real alterado, nenhum RLS alterado, nenhum backfill executado.

> **Atualização (2026-08-04, commit `a19df34`):** a régua passou de 3 para
> **2** verificações (+2 dias, depois +7 — não existe 3ª) e a categoria foi
> renomeada de "3 verificações sem aceite" para **"Verificações sem aceite"**.
> Ver `src/lib/crm/verificacoesAceite.ts` e `docs/claude/tarefas-e-atividades.md`.
> Nenhuma migration nova, nenhum backfill — mudança só de código/constante.

## Conclusão: gatilho "Ainda não aceitou" da verificação de aceite (2026-07-15)

O pacote de verificação de aceite (então com 3 verificações; reduzido a 2 em
2026-08-04, ver nota acima) ficou **funcionalmente completo no código**
(histórico desta tarefa antes da ativação abaixo):

- `src/lib/crm/verificacoesAceite.ts`: `podeRegistrarVerificacaoAceite` +
  `STATUS_ELEGIVEIS_VERIFICACAO_ACEITE` (só "Convite enviado"/"Não aceitou").
- `useAtividadesData.ts`: `registrarVerificacaoAceiteMut` — 1ª
  verificação reagenda +2 dias e mantém no fluxo normal; a 2ª (e última) não
  reagenda e move para a categoria especial. Proteção contra concorrência/retry via
  compare-and-swap (`UPDATE ... WHERE verificacoes_convite = <valor lido>`).
  `abordagensRows` agora exclui a categoria especial (nunca conta como
  atraso).
- `AtividadesJanelaFixaView.tsx`: botão "Ainda não aceitou" (ícone `UserX`)
  substitui o reagendar simples SÓ nas linhas Convite enviado/Não aceitou, e
  só quando `VERIFICACOES_ACEITE_DISPONIVEL` for `true`.
- `routes/index.tsx` (Dashboard): mesma exclusão aplicada à consulta
  independente de resumo de atividades — categoria especial nunca conta ali
  também.
- A flag já está `true` (ver seção acima) — as três telas agora usam o
  fluxo completo.

## Pacote de funcionalidades: empresa/contato/atividades/oportunidades (2026-07-15)

Implementado nesta tarefa (ver commits — `git log --oneline` a partir de
`fix: extensao reconhece contatos importados...`):

- **Oportunidades**: `ETAPAS_FUNIL` reordenado (1ª etapa agora
  "Apresentação inicial enviada", antes "Apresentação realizada") — normalizado
  na leitura via `ETAPA_ALIASES`, nenhum dado real alterado, sem migration
  (coluna `etapa` é TEXT livre, sem CHECK/enum).
- **Empresas**: Commodity removida só da listagem (`/empresas`) — campo
  continua no banco/formulário/detalhe. Novo botão "Exportar contatos desta
  empresa" (`empresas/$id.tsx`). Filtros de Área/Status/busca (lógica AND)
  + contador "X de Y" + "Exibir mais" por seção de contato — lógica pura em
  `src/lib/crm/filtrosContatoEmpresa.ts`.
- **Exclusão de contatos**: mutation centralizada
  (`src/hooks/useExcluirContato.ts`) usada no perfil, na listagem e nos
  cards da empresa — nenhuma FK de `contatos(id)` é RESTRICT (confirmado nas
  migrations: `interacoes`/`negocios_contatos` CASCADE,
  `oportunidades`/tarefas SET NULL).
- **Mensagens sugeridas**: seletor manual de idioma
  (Português/Espanhol/Inglês) com proteção contra sobrescrever texto editado
  (confirmação antes de trocar).
- **Observações**: ícone de olho na listagem de contatos e nos cards da
  empresa (`IconeObservacao`), navega até `#observacoes` no perfil do
  contato.
- **Verificação de aceite do convite** (nome atual: "Verificações sem
  aceite" — era "3 verificações sem aceite" antes de 2026-08-04): lógica
  pura e testada (`src/lib/crm/verificacoesAceite.ts`), categoria dedicada
  (`VerificacoesSemAceiteSection.tsx`) e gatilho explícito ("Ainda não
  aceitou", `AtividadesJanelaFixaView.tsx`). Migration e feature flag
  **já ativadas em produção** numa tarefa seguinte — ver "Ativação em
  produção" no topo deste documento.
- **Extensão Chrome**: nenhuma mudança nesta tarefa (já corrigida em sessão
  anterior — ver commits `fix: extensao reconhece contatos...`).

## Correção: reconhecimento de contatos importados/manuais pela extensão (2026-07-15)

**Causa raiz diagnosticada:** `scripts/import-contatos.ts` (fluxo completo de
importação CSV) nunca gravava `contatos.linkedin_normalizado` no INSERT — só
o script de backfill manual (`scripts/backfill-linkedin-normalizado.ts`)
preenchia essa coluna, retroativamente. A extensão Chrome só reconhece um
contato já cadastrado através dessa coluna (nunca de `linkedin`, a URL crua)
— todo contato importado por CSV (ou cadastrado manualmente sem LinkedIn)
ficava invisível para a extensão até alguém rodar o backfill à mão.

**Corrigido:**
- `src/lib/crm/dedupe.ts` ganhou `extrairSlugLinkedin` (mesma regra de
  `chrome-extension/linkedin-utils.js`, mesmo slug) — fonte TS compartilhada.
- `scripts/import-contatos.ts` agora grava `linkedin_normalizado` no INSERT e
  usa o slug (além da URL crua) na deduplicação por LinkedIn.
- `chrome-extension/background.js`: novo fallback de reconhecimento por
  nome+empresa (`FIND_POSSIBLE_DUPLICATE_BY_NOME_EMPRESA` +
  `buscarContatosPorNomeEmpresa`) para contatos já cadastrados SEM LinkedIn —
  nunca confirma automaticamente por nome sozinho, só avisa (painel) e bloqueia
  o cadastro automático (`handleCreateContactPayload`) quando há empresa como
  segundo sinal. Sem sinal de empresa, nunca busca só por nome (evita falso
  positivo entre homônimos).
- `chrome-extension/background.js` (`handleGetContact`): validação cumulativa
  por nome sobre um match por `linkedin_normalizado` — slug não é único no
  banco (colisão real já documentada em
  `supabase/migrations/20260710150000_*.sql`); nome totalmente divergente
  reaproveita a mesma UI de "duplicidade" já existente, em vez de editar o
  contato errado.
- `chrome-extension/content.js`: painel avisa (`state.possibleMatch(es)`)
  quando há candidato plausível na fase "não encontrado", sem nunca decidir
  sozinho.
- Cache revisado: nenhuma consulta de contato é cacheada (só as listas de
  empresas/responsáveis, TTL 90s, não afetadas) — a extensão continua
  consultando o Supabase ao vivo, funciona com o CRM fechado.
- Migration `20260710150000_contatos_linkedin_normalizado.sql` **revisada, não
  aplicada** — ver `docs/claude/supabase-e-migrations.md` (conflito
  `[PENDENTE DE VALIDAÇÃO]` sobre se já está aplicada no banco real continua
  em aberto; este código assume que a coluna já existe, mesma suposição que
  `chrome-extension/background.js` já fazia antes desta tarefa).

## Migrations e feature flags

Ver `docs/claude/supabase-e-migrations.md` (fonte única, sempre atualizada
por último) — não duplicar a contagem/lista aqui para evitar as duas
divergirem de novo como já aconteceu antes desta tarefa.

## Nova extensão: "LinkedIn Profile Extension" substitui `chrome-extension/`

Em algum momento após a reorganização acima, `chrome-extension/` e
`chrome-extension-extrator/` foram **removidas do disco** (permanecem só
como deleção pendente no `git status`, nunca commitada) e uma nova pasta,
`LinkedIn Profile Extension/`, passou a ser o único conector individual
LinkedIn ↔ CRM (o extrator multiempresa não foi recriado). Esta pasta era
uma cópia da versão de `chrome-extension/` anterior à correção de
reconhecimento por nome+empresa (faltavam `buscarContatosPorNomeEmpresa`,
`handleFindPossibleDuplicate`, a checagem de divergência de nome e os
helpers `normalizeNomeChaveExt`/`normalizeEmpresaChaveExt`/
`nomesMuitoDiferentesExt` em `linkedin-utils.js`) — todos portados de volta
nesta tarefa, mais uma correção definitiva do caso real que motivou a
tarefa: contato com `linkedin_normalizado` vazio (importado antes do
backfill, ou cadastrado/editado manualmente antes desta coluna existir)
não era encontrado mesmo com `linkedin` (URL original) correto.

**Corrigido/adicionado em `LinkedIn Profile Extension/`:**
- Busca em 4 níveis (`background.js`, `handleGetContact`): (1)
  `linkedin_normalizado` exato; (2) campo `linkedin` original normalizado
  (novo — `buscarContatoPorLinkedinBruto`, filtro `ilike` barato + exato no
  cliente); (3) nome+empresa exigindo os dois; (4) nome sozinho, nunca
  confirma automaticamente (`possible_match`/`ambiguous`).
- Resultado tipado: `exact_linkedin | linkedin_original_match |
  linkedin_and_name | exact_name_and_company | possible_match | ambiguous |
  not_found`, sempre com `contact`/`candidates`, `criterio`, `confianca`,
  `conflitos` e `verificadoEm`. Erro de rede/permissão nunca vira
  `not_found` (`ok:false` intacto).
- Desambiguação de colisão de slug (2+ contatos com o mesmo
  `linkedin_normalizado`/`linkedin`) exige igualdade EXATA de nome
  normalizado (ou de empresa) — nunca a heurística frouxa
  `nomesMuitoDiferentesExt` (essa continua reservada para rejeitar um match
  único claramente errado, não para escolher entre 2+ candidatos reais).
- `SYNC_LINKEDIN_AND_OPEN` (novo): preenche só `linkedin`/`linkedin_normalizado`
  ausentes, nunca sobrescreve um LinkedIn diferente já cadastrado
  (`LINKEDIN_CONFLICT`), nunca mescla contatos nem toca outros campos.
- `content.js`: novas fases `found_by_name_company`/`possible_match`/
  `ambiguous` (renomeada de `duplicate`); botão renomeado para "Atualizar
  verificação"; reverificação automática ao retomar o foco da aba
  (`visibilitychange`, só se a última consulta tiver mais de 60s); nome/
  empresa extraídos e enviados em toda consulta (ativa a checagem de
  divergência de nome mesmo no nível 1/2); diagnóstico técnico removido da
  UI normal (vai só para `console` via `logDiag`, nunca para o painel).
- `saveMut`/edição inline de LinkedIn no CRM **não foram alteradas nesta
  tarefa** (ficaram de fora do escopo: só a extensão + helpers
  compartilhados + importador, ver pedido original) — `linkedin_normalizado`
  continua sendo gravado apenas por `scripts/import-contatos.ts` e pelo
  backfill manual no lado do CRM.
- `package.json`: novo script `test:linkedin-extension` (aponta para
  `"LinkedIn Profile Extension/*.test.mjs"`, entre aspas por causa do
  espaço no nome da pasta). 250 testes passando.

**Pendência RESOLVIDA em 2026-07-17** (consolidação técnica, ver seção no
topo deste documento): `chrome-extension/` e `chrome-extension-extrator/`
foram removidas definitivamente (`git rm` formal, não só deleção pendente),
`src/lib/crm/areaSync.test.ts`/`statusSync.test.ts` passaram a ler
`LinkedIn Profile Extension/linkedin-utils.js`, e toda referência às duas
pastas antigas (scripts, `package.json`, `eslint.config.js`, comentários,
documentação) foi removida ou atualizada.

## Trabalho em andamento

No momento desta reorganização, o `git status` mostrava apenas os arquivos
desta própria tarefa de documentação. Nenhum outro trabalho em andamento
visível.

## Restrições desta tarefa

- Sem push.
- Sem merge.
- Sem deploy.
- Sem migration aplicada.
- Sem alteração de código funcional do CRM, extensão ou banco.
