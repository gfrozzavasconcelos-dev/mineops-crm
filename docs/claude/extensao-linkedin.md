# Extensão Chrome (LinkedIn) — MineOps CRM

> Referenciado por `CLAUDE.md`. Documentação detalhada já existe no README da
> extensão — este arquivo só resume e evita duplicação.

## [ATUAL] Confirmação de aceite é MANUAL (2026-09-08)

Na Profile Extension, **nenhum caminho automático decide aceite**. Abrir um
perfil, voltar para ele, recarregar, navegar (SPA/back/forward), retomar o
foco da aba ou o LinkedIn mutar o DOM nunca registram verificação de aceite
nem transicionam status.

Continua automático o que é só leitura: detecção do perfil, resolução de
identidade (`GET_CONTACT_BY_LINKEDIN`, identity-first por slug), render do
painel e resposta à navegação SPA.

Os dois gatilhos de aceite são ações explícitas do usuário no painel — ambos
já existiam, nada novo foi criado:

- **"aceitou"** → controle de status do painel → `atualizarStatusContatoAtual`
  → `UPDATE_CONTACT_STATUS` → RPC `crm_transicao_status_contato` (validação e
  histórico no servidor, numa transação).
- **"não aceitou"** → botão "Ainda não aceitou"/"Ainda sem confirmação" →
  `registrarVerificacaoAceiteContatoAtual` → `REGISTRAR_VERIFICACAO_ACEITE` →
  RPC `crm_registrar_verificacao_aceite_contato` (CAS em
  `verificacoes_convite`).

O modelo de cadência (1ª/2ª verificação, teto por família) **não mudou**:
`src/lib/crm/verificacoesAceite.ts` continua a fonte única, espelhada em
`linkedin-utils.js` (`verificacaoAceiteDevida`) com paridade travada por
`src/lib/crm/modeloComercialSync.test.ts`. O que mudou foi só QUEM consome
uma etapa: o usuário, nunca a tela.

Dois endurecimentos entraram com a remoção:

- **Gate de data no caminho de escrita** (`registrarVerificacaoAceiteContatoAtual`):
  antes a régua de data existia só no render (o botão só é montado quando
  `verificacaoAceiteDevida` é true) e o background valida status + CAS, mas
  nunca a data — um painel desatualizado ainda podia consumir uma etapa antes
  da hora. Agora a mesma função central bloqueia a escrita, com mensagem
  explícita.
- **Guard de instância única na FRONTEIRA DE INJEÇÃO** (`EC_CRM_MARCA_INSTANCIA`
  em `content.js` + `instanciaJaAtivaNestaAba` em `background.js`): a injeção
  declarativa (`content_scripts`, `document_idle`) corre contra a programática
  de fallback (`ensureLinkedInContentScript`, disparada por
  `tabs.onUpdated`/`onActivated`/`onInstalled`/`onStartup` e pelo clique no
  ícone). A homologação de navegador real (2026-09-08) mostrou o efeito
  concreto de uma 2ª injeção: `SyntaxError: Identifier ... has already been
declared` **no console da página** — as duas injeções compartilham o escopo
  lexical global do mundo isolado, e o erro acontece na instanciação do script,
  antes de qualquer statement. Ou seja, um guard dentro do arquivo nunca chega
  a rodar numa 2ª cópia.

  Por isso o guard vive em dois lugares:
  1. `content.js` grava a marca `__ecCrmProfileInstanciaAtiva` na **primeira
     linha executável** do arquivo (travado por teste) — cedo o suficiente
     para valer mesmo se a inicialização falhar depois;
  2. `ensureLinkedInContentScript` lê essa marca (via `executeScript` com
     `func`) **antes de injetar**, quando o PING não responde. O PING sozinho
     não bastava: o listener de mensagem é registrado no FIM de `content.js`,
     então existe uma janela em que o arquivo já declarou tudo e ainda não
     responde. Falha na sonda é tratada como "não sei" e nunca bloqueia a 1ª
     injeção.

  O boot no fim de `content.js` continua como segunda linha de defesa (não
  registra listener, não instala popstate/visibilitychange, não cria um 2º
  poll de SPA), para o caso de o arquivo um dia deixar de depender de escopo
  lexical compartilhado.

Cobertura automatizada: `sem-deteccao-relacionamento.test.mjs` (fixtures de DOM
que antes decidiam, hoje provam que nada acontece), seção de ciclo de vida em
`content.test.mjs`, seção de ausência + guard de injeção em
`background.test.mjs` e `src/lib/crm/atividadesTransicoesLinkedinExt.test.ts`
(a extensão não pode voltar a ter tabela de transição própria). O único caminho
de escrita que o ciclo de vida ainda dispara sozinho é
`autoCorrigirLinkedinSeSeguro` (cura de identidade no Nível 2, grava só
`linkedin_normalizado`/`linkedin`) — a forma do patch está travada por teste,
justamente para nunca crescer para campo comercial.

Homologação de navegador real: `npm run homolog:profile-extension`
(`scripts/homologar-profile-extension.mjs`). Chromium real com a extensão
descompactada, perfil temporário descartado no fim, LinkedIn servido por
interceptação de rota e Supabase **com estado** — o contato é guardado e a RPC
de verificação é aplicada de verdade, então "contador inalterado" é medido no
registro, não inferido da ausência de request. 13 cenários automáticos (abrir,
permanecer, abrir painel, A→B, voltar, A→B→A, back, forward, refresh, troca de
aba, poll tardio, mutação visual de aceite, fallback de injeção) + controle
positivo com clique duplo. Nenhuma credencial: a sessão semeada é literal.

## [OBSOLETO] Detecção automática de relacionamento (convite/aceite) (2026-08-19 → removida em 2026-09-08)

Existia um detector (`detectarRelacionamentoLinkedin`, `content.js`) que lia
grau de conexão e botões ("Conectar"/"Pendente"/"Mensagem") na `<section>` do
cabeçalho, um MutationObserver + poll de segurança para reagir a mudanças ao
vivo, e um handler no service worker (`handleSyncRelationshipObservation`)
que transicionava status e, quando a verificação já estava devida por data,
chamava `handleRegistrarVerificacaoAceite` — a MESMA escrita do botão manual.

**Por que foi removida (bug real relatado):** abrir um perfil passou a ter
efeito comercial. Um contato com convite pendente cujo `proximo_followup` já
tinha chegado perdia uma verificação só por ser visitado; duas visitas em
janelas devidas esgotavam o teto e o contato caía em "Sem aceite após 2
verificações — fora da cadência" sem nenhuma ação do usuário. Além do bug,
a automação fazia regra de negócio depender de rótulos de interface e do DOM
instável do LinkedIn.

Símbolos removidos: `detectarRelacionamentoLinkedin`,
`coletarAcoesRelacionamento`, `encontrarGrauConexao`,
`perfilProntoParaRelacionamento`, `iniciarObservacaoRelacionamento`,
`pararObservacaoRelacionamento`, `sincronizarRelacionamentoObservado`,
`renderFeedbackRelacionamento` (content.js);
`handleSyncRelationshipObservation`, `handleTransicaoRelacionamento`,
`relRegistrarResultado`, `relAtualizarBadge` e o lote/badge (background.js);
`verificacaoAceiteDevidaExt`, `transicaoRelacionamentoValidaExt`,
`REL_ORIGEM_VALIDA_*` (linkedin-utils.js). `verificacaoAceiteDevida` (sem
`Ext`) FICOU — é a régua central compartilhada com o CRM web.

## [ATUAL] Worker local (Playwright) + Profile Extension identity-first (2026-08-18)

Primeira versão funcional da nova arquitetura desenhada na auditoria desta
mesma data (branch `feature/linkedin-extensions-worker-architecture`).
Detalhe completo, decisões e pesquisa de documentação oficial: histórico da
conversa do Claude Code. Resumo do que existe hoje:

- **Profile Extension — identity-first**: `background.js` (`handleGetContact`)
  ganhou `somenteSlug` — resolve pelos Níveis 1/2 (só o slug da URL, sem
  DOM). `content.js` ganhou `autoResolverIdentidade()`/
  `aplicarContatoEncontrado()`, chamada em TODA troca de perfil válida
  (`onLocationChange`), com ou sem o painel aberto — antes só consultava
  se `state.panelOpen`. Um contato já vinculado por LinkedIn aparece pronto
  sem esperar nome/cargo/empresa renderizarem e sem clique em "Atualizar
  verificação" (que continua existindo, só como fallback manual). DOM só
  entra como fallback (Níveis 3/4, formulário de cadastro) quando o slug
  sozinho não resolve — nunca declara `not_found` antes disso.
- **`linkedin-worker/`** (novo pacote Node/TypeScript + Playwright,
  **separado** do CRM web — Playwright nunca é dependência do build
  principal): fila persistente em JSON local (retry/backoff/idempotência/
  recuperação de job órfão após reinício), extrator próprio sobre
  Playwright (espera por condição, nunca sleep fixo — `src/extractor.ts`),
  sessão com **perfil dedicado** (`chromium.launchPersistentContext`,
  nunca o perfil principal do Chrome do usuário), protocolo de mensagens
  versionado (`src/protocol.ts`) trocado com a Scr Extension via **Chrome
  Native Messaging**. `README.md` do pacote tem instalação, primeiro login
  e troubleshooting.
- **Scr Extension**: ganhou permissão `nativeMessaging` + uma ponte de
  Native Messaging em `background.js` (`WORKER_*`, espelho manual do
  protocolo do worker — paridade travada por
  `linkedin-worker/src/protocol.test.ts`, que lê este `background.js`) e
  uma seção "Execução" no popup (worker disponível/indisponível, sessão do
  LinkedIn válida/necessária, botão "Abrir sessão para login"). **Modo
  legado (janela do navegador) continua sendo o padrão/fallback** sempre
  que o worker não estiver instalado ou sem sessão válida — nunca dois
  motores rodando ao mesmo tempo (guarda cruzada nos dois lados). CSV e
  fila legada preservados sem alteração de contrato.
- **Escrita direta do scraper no CRM/Supabase**: continua **não
  implementada nem decidida** — decisão de produto separada, explicitamente
  fora do escopo desta consolidação.

## [ATUAL] Native Messaging Host REGISTRADO de verdade (2026-08-19)

IDs reais confirmados (extensões carregadas em modo desenvolvedor):
`kkgkcfgapdaffeffjlfhenlajedebcja` (Profile Extension — não usa Native
Messaging, não precisa de ID em nenhum manifesto) e
`pihphmgdpjllofglkadkkjilbpiijojm` (Scr Extension — é o `allowed_origins`
real do host).

- `install-windows.ps1 -ExtensionId "pihphmgdpjllofglkadkkjilbpiijojm"`
  executado de verdade nesta máquina: manifesto gerado em
  `%LOCALAPPDATA%\mineops-linkedin-worker\com.ecprojetos.mineops_linkedin_worker.json`
  e chave `HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.ecprojetos.mineops_linkedin_worker`
  confirmados (conteúdo e valor lidos de volta, sem mojibake — o
  `Get-Content` do script precisa de `-Encoding UTF8` explícito no
  PowerShell 5.1, achado desta tarefa).
- Protocolo validado com o **processo real do host** (não só teste com
  fake): `run-worker.cmd` respondeu `WORKER_PONG` a `WORKER_PING` e
  `WORKER_STATUS` (com `sessionState` real, calculado abrindo um Chrome
  headless de verdade) a `WORKER_GET_STATUS`, usando o framing binário real
  de 32 bits.
- **Login real bloqueado pelo Google, não pela nossa arquitetura**: a conta
  de teste usa "Continuar com o Google" — o Google recusa o login com
  "este navegador pode não ser seguro" porque detecta a flag de automação
  que o Playwright sempre injeta, **independente de quem digita**. Não é
  contornável sem entrar em evasão anti-bot (proibido). Se a conta tiver
  login direto por e-mail/senha do LinkedIn, esse caminho não passa pela
  tela do Google. Detalhe e troubleshooting: `linkedin-worker/README.md`.
- **Correção de um achado anterior (2026-08-19, mesmo dia): existe sim um
  mecanismo oficial para o agente usar o Chrome padrão já aberto/logado do
  usuário para HOMOLOGAÇÃO/DEBUG** — `chrome-devtools-mcp@latest
--autoConnect` (Chrome ≥144; confirmado nesta máquina, Chrome 151).
  Diferente do `--remote-debugging-port`/`--remote-debugging-pipe`
  (bloqueados no diretório padrão desde o Chrome 136 — essa parte do
  achado anterior continua correta) — o auto-connect é iniciado de DENTRO
  do Chrome já rodando (`chrome://inspect/#remote-debugging`), com um
  diálogo nativo de consentimento por sessão ("chrome-devtools-mcp wants
  to start a remote debugging session"), então não tromba com a proteção
  do perfil padrão. Configurado em `.mcp.json` da raiz. Implica acesso a
  cookies/local storage/abas abertas do perfil real — usar só para
  homologação/debug, nunca como o ambiente de execução autônoma final do
  worker (esse continua sendo o perfil dedicado headless, por não depender
  de o usuário manter o Chrome aberto/focado).
- Detecção de authwall/login validada contra o LinkedIn real (headless, sem
  sessão): `https://www.linkedin.com/company/vale/people/` redireciona de
  verdade para `/login/?session_redirect=...`, e `extractor.ts` classifica
  corretamente como `"login"` — confirma que a heurística bate com o
  comportamento atual real do site, não só com um mock.
- **Bug real corrigido nesta tarefa**: `src/lib/crm/format.ts`
  (`getLinkedinHref`, usado por todo link "Abrir LinkedIn" do CRM) só
  aceitava host `linkedin.com`/`www.linkedin.com` — um contato salvo com
  subdomínio regional (`br.linkedin.com`, que a extensão já reconhece
  normalmente) ficava sem o botão. Corrigido reaproveitando o mesmo teste
  de host da identidade canônica (`ehHostLinkedin`, novo, exportado de
  `linkedinIdentity.ts`) — nenhuma segunda regra, `getLinkedinHref`
  continua sem reescrever o caminho da URL (contrato de segurança
  preservado, só o host ficou mais permissivo e correto).

## [DECIDIDO] DUAS extensões ativas e SEPARADAS (2026-08-03)

Decisão explícita do usuário: **não** unificar as duas numa só. Cada uma tem um
papel distinto e as duas são mantidas e melhoradas em paralelo.

| Pasta                         | Papel                                                | Fala com o CRM?                |
| ----------------------------- | ---------------------------------------------------- | ------------------------------ |
| `LinkedIn Profile Extension/` | conector individual LinkedIn ↔ CRM, 1 perfil por vez | **sim** (Supabase Auth + REST) |
| `LinkedIn Scr Extension/`     | scraping da aba "Pessoas" de empresas, em fila       | **não** (CSV)                  |

Histórico: entre 2026-07-29 e 2026-08-03 houve um plano de **fundir** as duas
numa extensão única de prospecção (colher → triar → comprometer). Esse plano foi
**revertido pelo usuário em 2026-08-03** antes de qualquer fusão acontecer — só
a fundação havia sido escrita (`src/lib/crm/triagemProspeccao.ts`), e ela foi
**removida na auditoria técnica de 2026-09-10**: nunca teve consumidor de
aplicação (só o próprio teste), referenciava um diretório
`extensions/archive/` que já não existe, e a necessidade real que a motivava
— sinalizar baixo fit comercial na importação — passou a ser atendida por
`revisaoImportacao.ts` + `explicarClassificacaoCargo.ts`. Recuperável pelo
histórico do git se a fusão for retomada. Não retomar a fusão sem instrução
explícita.

`LinkedIn Profile Extension/` README completo:
`LinkedIn Profile Extension/README.md`.

## [ATUAL] `LinkedIn Scr Extension/` v4.0.0 — reescrita em 2026-08-03

A pasta continha a variante mais fraca das três arquivadas (v2.0.0: sem fila,
resultado só em memória do popup, `content.js` inerte). Reescrita absorvendo o
que prestava da `extension-v3` e da `eexxx`, com os bugs conhecidos corrigidos.

**Arquitetura** (script clássico sem bundler):

- `scraper-core.js` — regras PURAS (sem `chrome.*`, sem DOM global): canonização
  de URL, rejeição de lixo, fronteira de card, escolha de cargo, dedupe,
  validação de página, CSV. Testável em node (`npm run test:scr-extension`).
- `regra-crm.js` — **[ATUAL, 2026-08-03]** mesma inteligência do CRM para
  deduzir **área e senioridade** pelo cargo. Bloco de dados GERADO da fonte
  única TypeScript por `npm run sync:extension-simul8` (marcadores
  `CRM_REGRA:GENERATED:START/END`, nunca editar dentro); funções espelham
  `classify.ts`/`areaClassifier.ts`. A equivalência é **provada** em
  `src/lib/crm/simul8ScrSync.test.ts`, que roda dezenas de cargos pelos dois
  lados e exige área/senioridade/prioridade idênticas. O gerador formata a saída
  com prettier, então o lint fica limpo logo depois do sync.
- `content.js` — driver de DOM: rolagem, "Exibir mais", filtro por keyword,
  watchdog, kill switch. Antes era **inerte**.
- `background.js` — service worker: fila persistida em `chrome.storage.local`.
- `popup.html`/`popup.js` — painel de controle. O popup é descartável: fechar
  não afeta a coleta (antes o resultado vivia em `lastResult`, uma variável do
  popup — fechar durante a extração perdia tudo).

**Precisão:**

- **Fronteira de card auto-calibrada** (`scrEncontrarCartao`): sobe no DOM
  enquanto o ancestral contiver apenas aquele perfil e para antes de englobar um
  segundo link `/in/`. Substitui o "sobe 4 `parentElement` fixos" das três
  versões antigas — número mágico que quebrava a cada mudança de wrapper e que,
  quando subia demais, misturava nome de uma pessoa com cargo de outra.
- Rejeição explícita de lixo, com motivo: `URL_INVALIDA`, `SLUG_OPACO`,
  `SEM_NOME`, `NOME_PLACEHOLDER`, `NOME_NAO_PESSOA`. Cobre o `{nome:'—'}` que a
  v2 empurrava de propósito para todo link não casado, texto de UI capturado
  como nome ("Pessoas que você talvez conheça", "Seguir") e `LinkedIn Member`.
- `SLUG_OPACO`: perfil servido com URN interno (`/in/ACwAAA...`) é pessoa real,
  mas identidade instável — usá-la como chave geraria duplicata garantida.
- Escolha de cargo ignora grau de conexão, botões, contadores e **localização**
  (as antigas pegavam "a primeira linha não-lixo" ou "a mais longa", e erravam
  quando o card traz "Cidade, UF" antes do cargo).
- Dedupe por **slug canônico**, não pela URL crua: `/in/joao`, `/in/joao/`,
  `?trk=x` e `JOAO` eram 4 pessoas diferentes para as versões antigas.
- Botão "Exibir mais" com fallback por TEXTO — antes dependia só da classe
  interna `scaffold-finite-scroll__load-button`, cuja renomeação parava a coleta
  em silêncio.

**Automação:**

- Fila multiempresa persistida em storage, com heartbeat via `chrome.alarms`:
  sobrevive ao encerramento do service worker (MV3), que era o modo de falha
  mais comum das antigas ("fila para em silêncio, UI diz em andamento").
- Filtro por cargo delegado ao próprio LinkedIn, **configurável** — a `eexxx`
  tinha `'gerente'` hardcoded, o que descartava diretor e superintendente.
  Quando o campo de busca não é encontrado, isso é reportado como AVISO na UI;
  a `eexxx` só fazia `console.warn` e coletava a empresa inteira, dando a
  impressão de que o filtro pegou.
- Watchdog de conteúdo: espera a contagem de perfis ESTABILIZAR em vez de dormir
  um tempo fixo — evita extrair no meio da montagem do React.
- `abaAtiva: true` por padrão: aba em segundo plano sofre throttling de timers
  do Chrome e sub-coleta em silêncio (a v3 usava `active:false`).

**Bugs corrigidos (os 10 catalogados em `extensions/archive/README.md`):**

- **Race condition da v3**: `TIMEOUT_EMPRESA = 90s` era menor que o tempo real
  de coleta → timeout e conclusão tardia avançavam o índice os DOIS. Corrigido
  com `passoId` (avanço idempotente) e prazo **derivado do ritmo configurado**
  (~550s no padrão vs. 90s fixo).
- **Deadlock da eexxx**: não existe mais flag "aguardando" em memória; o avanço
  é transição de estado em storage.
- **Kill switch real**: `parar` chega ao content script e é checado dentro de
  todos os loops. A `eexxx` só marcava `isRunning=false` e a coleta seguia.
- `normalizarUrl` descarta querystring (a v3 gerava `.../?trk=x/people/`).
- CSV: **uma tabela só** com BOM (a v3 punha duas tabelas no mesmo arquivo com
  separadores `=== ... ===`, impedindo importar direto) + CSV separado de
  descartes/falhas.
- Teto de cliques sempre aplicado (a `eexxx` usava `while (true)` sem teto).

**Nunca esconder limite atingido**: teto de cliques alcançado e filtro não
aplicado aparecem como aviso destacado na UI, não só no log — do contrário o
usuário acha que a empresa foi coberta inteira.

**CSV por empresa** — ordem e nomes de coluna EXATOS exigidos pelo CRM:
`index, Nome, Empresa, Cargo, LinkedIn, Email, Telefone, Status abordagem,
Prioridade, Canal, Canais de conversa, Fonte, Serviço/Produto`. Sem
`Observações`; SEM `Área`/`Senioridade` (decisão de 2026-08-05 — quem
classifica é o CRM, na importação, sempre com a régua viva); `Prioridade` =
`Média`; `Serviço/Produto` = `SIMUL8`; `Status abordagem` = `Não abordado`;
UTF-8 com BOM. Nenhuma coluna de classificação/decisão comercial entra aqui —
o texto de conferência (TAB) e a tabela do painel ("👁 Ver") traziam
área/senioridade só como informação visual (`regra-crm.js`), nunca decisão de
quem entra ou sai do CSV. **[OBSOLETO desde 2026-08-20]** — ver seção abaixo:
o CSV/`regra-crm.js` foram substituídos por TXT sem nenhuma classificação.

## [ATUAL] Filtro comercial SIMUL8 removido por completo (2026-08-11)

Decisão explícita do usuário: **todo contato raspado com sucesso vai para o
CSV**. Não existe mais filtro de inclusão/exclusão comercial na LinkedIn Scr —
quem classifica, prioriza e decide relevância é o CRM, depois da importação.

- **Deletados** (motor de classificação sem outro uso, nunca mantido "por
  precaução"): `simul8-filtro.js` (veredito Incluído/Revisar/Excluído, listas
  de termos de inclusão/exclusão, modos de exportação) e `semantica.js`
  (expansão semântica dos termos do filtro — existia só para apoiar o
  primeiro). Junto: `simul8-filtro.test.mjs`, `semantica.test.mjs`.
- **UI removida** de `popup.html`: seção "Filtros de cargos para SIMUL8"
  (select "O que vai para o CSV" com as 4 opções — Incluídos + Revisar,
  Somente Incluídos, Lista completa, Somente Excluídos —, textareas de
  termos de inclusão/exclusão, botão "Restaurar listas padrão") e as
  métricas "Incluídos/Revisar/Excluídos". Nenhuma delas tinha wiring em
  `popup.js` antes da remoção (achado desta tarefa: a UI já era decorativa —
  `lerConfigDaUI()`/`hidratarCampos()` nunca liam nem escreviam esses campos;
  o modo de exportação sempre usava o default do service worker).
- **`background.js`** (`fecharEmpresa`, `SCR_RESULTADO_EMPRESA`): não chama
  mais `simul8ClassificarLote`/`simul8OrdenarPorVeredito`/
  `simul8FiltrarParaExportacao`. `leads` passa a ser
  `crmEnriquecerLote(brutos)` (só enriquecimento de área/senioridade, nunca
  filtro) ordenado por nome — sempre igual ao total coletado da empresa.
  `CONFIG_PADRAO` perdeu `termosInclusao`/`termosExclusao`/`modoExportacao`;
  um storage antigo que ainda tenha essas chaves é ignorado (nunca lido por
  nenhum código), sem quebrar a inicialização.
- **`scraper-core.js`** (`SCR_COPIAR_CABECALHO`/`scrGerarTextoParaCopiar`,
  texto de conferência — NUNCA o CSV do CRM, que já não tinha essas colunas):
  perdeu "Cargo normalizado", "Filtro SIMUL8", "Termos" e "Motivo".
  `SCR_CSV_CABECALHO`/`scrGerarCsvLeads` (CSV real) não mudaram — nunca
  tiveram filtro dentro, sempre foram `.map` 1:1 sobre o que recebem; o
  gating vivia inteiramente em `background.js`, antes de chamar essas
  funções.
- **Preservado** (controle TÉCNICO de scraping/deduplicação, não filtro
  comercial): filtro por keyword delegado ao LinkedIn (`content.js`,
  `aplicarFiltroKeyword`), rejeição técnica de card inválido (`SEM_NOME`,
  `URL_INVALIDA`, `NOME_PLACEHOLDER`, `NOME_NAO_PESSOA`, `FORA_DA_LISTA`),
  dedupe por slug canônico (`scrDedupePorSlug`), CSV de descartes (falhas
  técnicas de extração, nunca contato comercialmente excluído).
- Testes: `test:scr-extension` 108/108 (era 112 antes da remoção — queda de
  4 vem da exclusão dos 2 arquivos de teste exclusivos do filtro/semântica;
  ganho de testes novos de comportamento cobre a diferença). Nenhuma
  alteração no CRM — `SCR_CSV_CABECALHO` já não carregava classificação
  desde 2026-08-05, então o contrato de importação nunca precisou mudar.

**Três pontos de carregamento** de script clássico (manifest `content_scripts`,
`importScripts` do service worker, lista de `chrome.scripting.executeScript`)
precisam da MESMA lista, na mesma ordem. Esquecer um só faz a função "não
existir" naquele contexto, sem erro visível — travado em
`carregamento.test.mjs`.

**Testes**: 112 (`npm run test:scr-extension`). Verificado em Chrome real:
extensão carrega, avanço idempotente comprovado, kill switch limpa o alarme,
injeção + PING funcionam, e o validador detectou o **authwall/login real** e
recusou coletar — em vez de raspar a tela de login e gerar lixo.

**Limite de verificação**: a coleta de uma página real de "Pessoas" exige sessão
autenticada do LinkedIn e não pôde ser exercitada automaticamente. Todo o resto
foi verificado ao vivo.

## [ATUAL] Extração pura de dados — CSV/classificação removidos por completo (2026-08-20)

Decisão explícita do usuário: a LinkedIn Scr Extension virou **apenas uma
extensão de scraping de dados** — nome, cargo, empresa e link do LinkedIn de
TODOS os funcionários da aba Pessoas, sem nenhum filtro nem classificação
embutida. "Esqueça qualquer coisa relacionada a SIMUL8" (cotação literal do
pedido) — nenhuma referência comercial a SIMUL8 sobrevive no código/UI da
extensão.

- **Filtro por keyword de cargo continua** (campo "Keywords de cargo",
  popup.html — decisão explícita do usuário, revertendo uma remoção
  intermediária desta mesma tarefa): a extensão delega o filtro ao próprio
  campo de busca do LinkedIn (`content.js`, `aplicarFiltroKeyword`) — controle
  TÉCNICO de escopo da coleta, nunca um filtro comercial. O que É garantido
  sem exceção: **tudo que a extensão raspa da aba Pessoas para aquela(s)
  keyword(s) vai para o TXT/"Copiar tudo", sem nenhum filtro adicional
  depois** — `scrGerarTextoLeads`/`scrGerarTextoDescartes` continuam sendo um
  `.map` 1:1, nunca um `.filter`.
- **Sem mais CSV**: `scrGerarCsvLeads`/`scrGerarCsvDescartes`/
  `SCR_CSV_CABECALHO`/`SCR_PRIORIDADE_PADRAO`/`SCR_SERVICO_PRODUTO_PADRAO`/
  `SCR_STATUS_INICIAL`/`scrCampoCsv` foram deletados de `scraper-core.js`.
  No lugar: `scrGerarTextoLeads`/`scrGerarTextoDescartes` — TXT sem BOM, sem
  nenhuma coluna de CRM (Status/Prioridade/Canal/Fonte/Serviço-Produto
  desapareceram — a extensão não alimenta mais o importador do CRM
  diretamente). Downloads/botões do painel viraram `.txt` (`text/plain`),
  não mais `.csv`.
  `scrGerarTextoLeads` foi reescrita no mesmo dia (2ª vez): o formato inicial
  era uma linha por contato com colunas separadas por TAB (pensado para colar
  em Excel/Sheets), mas ficava ilegível num editor de texto comum sempre que
  o Cargo era longo — a linha quebrava visualmente e o LinkedIn de um contato
  se misturava com o Nome do contato seguinte. Formato atual: **blocos
  legíveis**, um contato por bloco, campos na ordem de
  `SCR_LEADS_CABECALHO = ["Nome","Cargo","Empresa","LinkedIn"]`, cada um em
  sua própria linha rotulada (`Nome: ...`, `Cargo: ...`), blocos separados por
  linha em branco. Não cola mais como colunas prontas numa planilha — decisão
  explícita do usuário, priorizando legibilidade em texto puro.
- **`regra-crm.js` deletado** — espelho gerado de área/senioridade/
  prioridade do CRM (`crmEnriquecerLote` e afins). Removido junto:
  `scripts/sync-extension-simul8.ts` (gerador) e
  `src/lib/crm/simul8ScrSync.test.ts` (teste de paridade). Nenhum consumidor
  restante — `fecharEmpresa` (`background.js`) agora só ordena `brutos` por
  nome, sem enriquecer nada.
- **Manifest/`importScripts`/`chrome.scripting.executeScript`**: os três
  pontos de carregamento voltaram a ter só `scraper-core.js` + `content.js`
  (era `scraper-core.js` + `regra-crm.js` + `content.js`).
- **Branding**: `manifest.json` (`description`) e `popup.html` (cabeçalho)
  não mencionam mais SIMUL8.
- **CRM (`src/lib/crm/importacao-empresas-integracao.test.ts`)**: os testes
  que travavam o contrato do CSV/`regra-crm.js` com o CRM foram removidos —
  esse contrato não existe mais (a extensão não é mais uma fonte de CSV para
  importação). `classify.ts`/`areaClassifier.ts` (classificação real do CRM
  na importação) não mudaram — continuam sendo a única fonte de
  área/senioridade, agora só para o CRM mesmo, nunca espelhada na extensão.
- Testes: `test:scr-extension` 107/107.

## [ATUAL] Inventário real de extensões (corrigido em 2026-07-29)

Antes desta data este documento afirmava que o extrator multiempresa estava
"descontinuado, sem substituto". **Isso era falso** — existiam três variantes
vivas numa pasta do Desktop, fora do Git. Inventário verificado:

| Extensão                                 | Onde           | Git | Testes | Fala com o CRM?                |
| ---------------------------------------- | -------------- | --- | ------ | ------------------------------ |
| `LinkedIn Profile Extension/`            | repo (raiz)    | sim | 274    | **sim** (Supabase Auth + REST) |
| `extensions/archive/extension-v3/`       | repo (arquivo) | sim | 0      | não                            |
| `extensions/archive/linkedin-scr-v2/`    | repo (arquivo) | sim | 0      | não                            |
| `extensions/archive/eexxx-experimental/` | repo (arquivo) | sim | 0      | não                            |

As três de `extensions/archive/` foram trazidas para o Git em 2026-07-29 (Fase
0 da unificação) — antes viviam só em
`Desktop\Desenvolvimento EC Projetos\2. Extensão Prospecção Google Chrome\`,
sem backup. Linhagem, o que vale salvar de cada e os 10 bugs conhecidos:
`extensions/archive/README.md`. **Nenhuma das três tem qualquer integração com
Supabase/CRM** (verificado por grep: zero `fetch(`/`supabase`/`Bearer`) — a
ponte é CSV importado à mão.

## [ATUAL] Cópia externa DIVERGENTE da Profile Extension — não usar

Existe uma segunda cópia de `LinkedIn Profile Extension` em
`Desktop\...\2. Extensão Prospecção Google Chrome\LinkedIn Profile Extension\`.
Ela é **anterior à autenticação** (2026-07-17) e está desatualizada.
Confirmado por hash SHA256 em 2026-07-29:

- `background.js`, `content.js`, `options.html`, `options.js` — **diferentes**
- `manifest.json`, `linkedin-utils.js`, `panel.css`, `README.md` — idênticos
- `AUTH_SIGN_IN` presente na cópia do repo, **ausente** na externa

Consequência prática: carregar a pasta externa no Chrome roda a extensão **sem
Supabase Auth** (usaria a chave anônima direto) e ela vai **parar de
funcionar** quando a migration de RLS `20260724100000_rls_exige_autenticacao.sql`
for aplicada. **A cópia canônica é sempre a do repo.** A externa não foi
apagada (fica fora do repo, decisão do usuário) — recomendação registrada:
remover para eliminar o risco de instalar a errada.

## [ATUAL] Autenticação própria via Supabase Auth (não mais `anon key`)

A extensão faz login/logout com a mesma conta do CRM web (Supabase Auth) —
sessão guardada em `chrome.storage.local` (nunca a senha), token renovado
automaticamente por `getValidAccessToken()` e usado como `Authorization` em
toda chamada de dados (`background.js`, `supabaseRequest()`). Sem sessão
válida, a extensão nunca cai num fallback anônimo — retorna `AUTH_REQUIRED`
localmente. Isso foi o pré-requisito que desbloqueou a migration de RLS
`20260724100000_rls_exige_autenticacao.sql` (ver
`docs/claude/supabase-e-migrations.md` — migration escrita, ainda **não
aplicada** ao banco).

## [OBSOLETO] Extensões descontinuadas (removidas do repositório)

- **`chrome-extension/`** — conector individual anterior. Substituído por
  `LinkedIn Profile Extension/` (cópia da versão anterior à correção de
  reconhecimento por nome+empresa, com essa correção já portada de volta —
  ver `docs/claude/current-state.md`). Removido definitivamente do
  repositório (arquivos, testes, scripts, referências) nesta tarefa.
- **`chrome-extension-extrator/`** — extrator multiempresa + classificador
  comercial SIMUL8 (pesquisa por palavra-chave, consolidação, ranking).
  Removido do repositório nesta linhagem. **Correção (2026-07-29):** a
  afirmação anterior de que a funcionalidade multiempresa estava
  "descontinuada, sem substituto" era **falsa** — ela foi reescrita fora do
  repo em três variantes (hoje em `extensions/archive/`, ver inventário
  acima). A unificação em curso absorve essa funcionalidade; não é projeto
  novo nem restauração deste código antigo.

## [ATUAL] Arquitetura (`LinkedIn Profile Extension/`)

`content.js` (detecção de perfil + botão flutuante + painel) → mensagens →
`background.js` (service worker, única camada que fala com o Supabase REST,
com fallback de injeção resiliente via `chrome.scripting.executeScript`) →
Supabase REST (chave anônima/publicável, nunca `service_role`).

A extensão **funciona sem o CRM aberto** — é uma aba do navegador
independente, consultando o Supabase diretamente.

## [ATUAL] Segurança

Nunca usar `service_role` no frontend/extensão — só a chave anônima/
publicável, com RLS. **Correção (2026-08-26): esta seção estava desatualizada
— dizia "RLS hoje está aberta", mas a RLS foi fechada em produção em
2026-08-03** (`20260724100000_rls_exige_autenticacao.sql` aplicada — ver
`docs/claude/current-state.md`, seção "[ATUAL] RLS ESTÁ APLICADA em produção").
A extensão depende de login (Supabase Auth) desde então; sem sessão válida,
nenhuma leitura funciona. `options.html` bloqueia heuristicamente colar uma
chave que pareça `service_role`/`secret` (`pareceChaveSensivel`,
`handleSaveConfig` — comportamento coberto por teste dedicado em
`background.test.mjs`). Credenciais nunca hardcoded no código — configuradas
via `chrome.storage.local` pelo usuário.

## [ATUAL] Identidade de perfil e resolução de contatos (2026-07-19)

Reconstrução completa da detecção de contatos entre LinkedIn e CRM, motivada
por um caso real: um perfil com acento (`adilson-júnior-5941b2231`) não era
reconhecido porque (1) `linkedin_normalizado` nunca tinha sido preenchido
para esse contato e (2) o fallback por `linkedin` bruto construía o filtro
`ILIKE` a partir do slug já DECODIFICADO, enquanto o valor gravado no banco
ainda tinha o acento percent-encoded como texto literal — `ILIKE` compara
texto/bytes, nunca decodifica, então as duas representações da mesma URL
nunca batiam.

**Fonte única de normalização** — `src/lib/crm/linkedinIdentity.ts`
(`normalizarUrlLinkedin`, `safeDecodeURIComponent`, `extrairAncoraAsciiSlug`),
`identidadeNome.ts` (tokens, títulos acadêmicos, similaridade — nunca remove
Júnior/Filho/Neto, sufixos genealógicos ambíguos que também são sobrenome
real) e `identidadeEmpresa.ts` (chave estrita/solta, aliases confirmados
vazios por padrão). `dedupe.ts` (`extrairSlugLinkedin`/`normalizeLinkedinUrl`)
e `backfillLinkedin.ts` delegam a esses módulos — nunca duplicam a regra.
Espelhados à mão (mesma convenção de `normalizeNomeChaveExt` etc., já que a
extensão é script clássico sem bundler) em `linkedin-utils.js` — equivalência
testada bit a bit em `linkedinIdentity.test.ts`/`linkedin-utils.test.mjs`.

**Quem decide "este perfil é este contato"** `[ATUAL]` —
`src/lib/crm/resolverContato.ts`, espelhado como `resolverContatoRobustoExt`
em `linkedin-utils.js`. É o resolvedor do caminho operacional: `background.js`
(`handleGetContact`) continua orquestrando QUAIS consultas rodar (níveis 1–4),
mas QUEM é o contato sai do resolvedor, em todos os níveis, via
`decidirComResolvedor`. Score 0–1 com evidências e conflitos legíveis; limiares
0.95 (confirmado), 0.7 (provável), empate < 0.05 (ambíguo).

Duas regras que só existem por causa de casos reais:

- **Desempate por nome exato.** `linkedin_normalizado` não tem índice único e
  já colide entre pessoas diferentes na base. Dois candidatos com o mesmo slug
  empatam em 1.0; quando exatamente UM tem o nome igual ao do perfil, é ele.
  Dois com nome igual, ou nenhum, continua ambíguo.
- **Troca de emprego não bloqueia** (`vinculoAutomaticoPermitido`). Mesmo
  LinkedIn com empresa/e-mail diferentes é mudança de emprego, não outra
  pessoa: o vínculo acontece e o conflito vai para a tela. Nome completamente
  diferente barra sempre — slug reciclado sobrescreveria a pessoa errada.

A equivalência CRM ↔ extensão (incluindo a política de vínculo automático) é
travada caso a caso em `src/lib/crm/resolverContato-paridade.test.ts`, que roda
`linkedin-utils.js` num sandbox `vm`.

**[REMOVIDO em 2026-08-26]** Motor antigo de pontuação —
`src/lib/crm/linkedinResolucao.ts` (`pontuarCandidato`/`resolverContato`,
escala 0–100) e o espelho `pontuarCandidatoExt`/`resolverContatoExt` em
`linkedin-utils.js`. Esta seção descrevia o plano de remoção (órfão
confirmado por `src/lib/crm/codigoObsoleto.test.ts` varrendo o repositório);
a remoção foi autorizada e executada na auditoria de 2026-08-26 —
`linkedinResolucao.ts`, `linkedinResolucao.test.ts` e
`codigoObsoleto.test.ts` foram deletados, o bloco `[OBSOLETO]` saiu de
`linkedin-utils.js` (mantendo `removerTitulosAcademicosExt`/
`normalizarEmpresaChaveComparacaoExt`, reaproveitados pelo resolvedor
robusto — não fazem parte do motor antigo), e os 4 testes de
`resolverContatoExt`/`nomesIguaisExt` saíram de `linkedin-utils.test.mjs`.
`resolverContatoRobustoExt` (o operacional) segue como o único motor,
travado por `src/lib/crm/resolverContato-paridade.test.ts`. Verificado sem
regressão: `test:crm`, `test:linkedin-extension`, `typecheck`, `build`.

**Funções que NÃO saem** (usadas pelo motor novo e por outros fluxos):
`normalizeNomeChaveExt`, `nomesIguaisExt`, `similaridadeNomesExt`,
`tokensSignificativosNomeExt`, `removerTitulosAcademicosExt`,
`normalizarEmpresaChaveComparacaoExt`, `normalizeEmpresaChaveExt`,
`ALIASES_EMPRESA_CONFIRMADOS_EXT`, `resolverAliasEmpresaConfirmadoExt`.

**Correção do bug** (`background.js`):

- `buscarContatoPorLinkedinBruto` usa `extrairAncoraAsciiSlug` (maior trecho
  puramente ASCII do slug) como âncora do `ILIKE`, em vez do slug decodificado
  inteiro — percent-encoding nunca altera caracteres ASCII, só os não-ASCII,
  então a âncora aparece igual nas duas formas (decodificada ou ainda
  codificada) do valor armazenado. A comparação EXATA continua sendo feita no
  cliente depois (`extrairSlugLinkedin`), nunca só o `ILIKE`.
- **Correção automática segura** (`autoCorrigirLinkedinSeSeguro`): quando o
  nível 2 encontra exatamente 1 candidato, `linkedin_normalizado` é
  preenchido automaticamente (e `linkedin` corrigido para a forma canônica,
  se necessário) — SEM exigir clique manual em "Sincronizar LinkedIn". Seguro
  porque o nível 1 (rodado antes) já confirmou que nenhum outro contato tem
  esse slug. `SYNC_LINKEDIN_AND_OPEN` continua existindo para o caso manual
  (usuário confirma explicitamente uma correspondência que a extensão não
  encontrou sozinha).

**Pendente de schema** — `contatos.linkedin_chave` (chave agressiva) e
`contatos.nome_normalizado`, colunas GERADAS que permitiriam um lookup exato
indexado em vez do fallback por `ILIKE`: migration criada, **não aplicada**
(`supabase/migrations/20260719100000_contatos_linkedin_chave_nome_normalizado.sql`).
Auditoria de colisões (slug e chave) estendida em `backfillLinkedin.ts`/
`scripts/backfill-linkedin-normalizado.ts` — continua só leitura por padrão.

## [ATUAL] Cache e deduplicação

Deduplicação por LinkedIn normalizado (`linkedin_normalizado`, coluna
confirmada aplicada no schema remoto — ver
`docs/claude/supabase-e-migrations.md`). Corrida de criação concorrente
serializada em memória por slug (`operacoesCriacaoEmAndamento`). Duplicidade
encontrada no banco nunca é resolvida automaticamente — bloqueia edição até
resolução manual.

## [ATUAL] Status, área e cadência compartilhados

A extensão usa a **mesma régua oficial** de `src/lib/crm/situacao.ts`/
`constants.ts`/`areaClassifier.ts`/`atividades.ts`, sincronizada via
`npm run sync:extension-status`, `npm run sync:extension-area` e
`npm run sync:extension-cadencia` (cada um gera o seu bloco marcado em
`LinkedIn Profile Extension/linkedin-utils.js`) — nunca um vocabulário próprio
da extensão. Testes garantem que os dois nunca divergem
(`src/lib/crm/statusSync.test.ts`, `areaSync.test.ts`, `cadenciaSync.test.ts`,
parte de `npm run test:crm`; e `LinkedIn Profile Extension/linkedin-utils.test.mjs`,
parte de `npm run test:linkedin-extension`).

**Cadência** `[ATUAL]` — `CADENCIA_CONTATO:GENERATED` traz
`STATUS_COM_CADENCIA_AUTOMATICA`, os dias por status e os rótulos de
reagendamento. Os prazos não são redigitados no gerador: saem de
`calcularProximoFollowupPorStatus` executada contra uma data-base fixa, então
mudar a régua muda o bloco sozinho.

Existia por escrito à mão nos dois lados e **já tinha divergido**: `"Não
aceitou"` fazia parte da cadência do CRM (+7 dias) e faltava na da extensão.
Mudar o status por lá não agendava follow-up nenhum e, quando o status anterior
estava na cadência, ainda LIMPAVA o campo — o contato sumia de Atividades. Além
do bloco gerado, o teste compara as N×N transições (N = status oficiais —
9 desde a remoção de "Apresentação enviada" como opção nova em 2026-08-11;
era 10 desde a reestruturação de ponta a ponta de 2026-08-08; 8 desde a
remoção de status obsoletos de 2026-08-07; antes 15, desde a fusão de
"1º/2º MENSAGEM ENVIADA" em "Abordado") de `aplicarRegraFollowupPorStatus`
entre CRM e extensão, distinguindo os três resultados possíveis (data,
`null` = limpar, `undefined` = não mexer).

**Verificação/confirmação generalizada (2026-08-08), teto único de 2
verificações nas duas famílias desde 2026-08-14** (a família convite passou
por 2 (2026-08-04) → 3 (2026-08-11) → 2 de novo (2026-08-14, pedido explícito
do usuário) — ver `contatos-e-cadencia.md` para o histórico completo) — a
regra "ainda sem retorno" (`verificacoesAceite.ts`, mesmo contador
`verificacoes_convite`/`verificacao_convite_em`) cobre DUAS famílias: aceite
de convite ("Convite enviado"/"Não aceitou") e cadência de agendamento ("Em
agendamento"/legado "Apresentação enviada"). Hoje as duas têm o MESMO teto
— convite `MAX_VERIFICACOES_ACEITE_CONVITE = 2` (+2 auto na entrada do
status, +7 na única confirmação, encerra), agendamento
`MAX_VERIFICACOES_ACEITE_AGENDAMENTO = 2` (+7, encerra) — mas continuam
constantes PRÓPRIAS, decididas por `getMaxVerificacoesAceite(status)`/
`getIntervaloProximaVerificacaoAceite(status, contagemAtual)`, nunca um
número fixo isolado. `npm run sync:extension-modelo` gera
`MC_MAX_VERIFICACOES_ACEITE_CONVITE`/`MC_MAX_VERIFICACOES_ACEITE_AGENDAMENTO`.
O espelho na extensão (`VA_STATUS_ELEGIVEIS`, `VA_FAMILIA_AGENDAMENTO`,
`getRotuloVerificacaoAceiteExt`, `getMaxVerificacoesAceiteExt`,
`getIntervaloProximaVerificacaoAceiteExt`, e os novos
`estaNaCategoriaEspecialVerificacaoExt`/`getRotuloVerificacaoAceiteComPrazoExt`
em `linkedin-utils.js`, fluxo de controle escrito à mão — não é gerado)
mudou junto, mesmo padrão de risco de divergência do parágrafo acima: se
alguém editar só um lado, o teste `linkedin-utils.test.mjs` não pega
automaticamente por si só (é fluxo de controle, comparado caso a caso em
`modeloComercialSync.test.ts`, não 100% coberto por geração) — revisar
manualmente sempre que `STATUS_ELEGIVEIS_VERIFICACAO_ACEITE`/tetos/intervalos
mudarem no CRM. `background.js` (`handleRegistrarVerificacaoAceite`) usa
`registrarVerificacaoAceiteExt(contagemAtual, status, agoraISO)`, que decide
o intervalo certo internamente a partir de status + contagem.

**Gap real corrigido em 2026-08-14: o painel do LinkedIn nunca usava o
contador de verificações.** `content.js` só tinha o botão de reagendamento
simples (`data-action="reagendar"` → `REAGENDAR_FOLLOWUP`, nunca conta
verificação) — `REGISTRAR_VERIFICACAO_ACEITE` já existia em `background.js`
desde 2026-08-11, mas o content script nunca enviava essa mensagem. Na
prática, todo clique em "reagendar" no painel só empurrava
`proximo_followup` de novo, sem jamais mover o contato para "Verificações
sem aceite" — a extensão e o CRM podiam ficar em etapas divergentes da
mesma cadência indefinidamente. Corrigido: o painel agora calcula
`podeVerificarAceite` (via `podeRegistrarVerificacaoAceiteExt` +
`estaNaCategoriaEspecialVerificacaoExt`, nunca inferido do texto do botão) e
mostra um único botão dinâmico (`data-action="verificar-aceite"`, rótulo de
`getRotuloVerificacaoAceiteComPrazoExt`) mutuamente exclusivo com o
reagendamento simples — nenhum botão quando o contato já está em
"Verificações sem aceite". `registrarVerificacaoAceiteContatoAtual` (novo em
`content.js`) envia `REGISTRAR_VERIFICACAO_ACEITE` e recarrega a jornada
(`carregarJornada()`) para o painel informativo nunca ficar desatualizado.

**Bug real corrigido em 2026-08-14, espelhado dos dois lados**
(`derivarModeloComercial`/`derivarModeloComercialExt`): a verificação de
aceite nunca muda o status do contato, então `conexao.estado` só reconhecia
"sem_aceite_encerrado" quando `status === "Não aceitou"` (legado) — um
contato "Convite enviado" que esgotasse as verificações (o caso real, já que
o status nunca muda) ficava com `estado: "convite_enviado"` para sempre, e
`acoesSugeridas`/o painel da extensão continuavam sugerindo "Verificar
aceite" para um contato já encerrado.

## [DECIDIDO] Limites de automação no LinkedIn (revisado em 2026-07-29)

**Convite e mensagem continuam sempre manuais** — a extensão nunca automatiza
ação de contato. Toda mensagem/convite exige clique explícito do usuário.
Essa parte da decisão original **permanece integralmente**.

**Navegação em massa: liberada.** A restrição anterior ("a extensão não
automatiza [...] navegação em massa") foi **revertida por decisão explícita do
usuário em 2026-07-29**, para viabilizar a unificação com o extrator
multiempresa (fila de N empresas, scroll sintético e cliques em "Exibir mais"
na página `/company/*/people/`).

Contexto da decisão, registrado para não se perder:

- O risco foi apresentado com números (delays fixos sem jitter, até 200 cliques
  por empresa, ~5.000 perfis em ~5 min contínuos, nenhuma pausa entre empresas,
  nenhuma detecção de CAPTCHA/checkpoint) e a recomendação técnica era
  **colheita orçada com ritmo humano**.
- O usuário optou por **priorizar volume**, aceitando explicitamente o risco de
  restrição/suspensão da conta do LinkedIn.
- Ajuste de engenharia acordado: na extensão unificada os parâmetros de ritmo
  (delays, teto de cliques, pausa entre empresas) passam a ser
  **configuráveis**, com os defaults agressivos escolhidos pelo usuário. Hoje
  esses valores estão hardcoded no `content.js` da `eexxx-experimental` — isso
  é dívida técnica, não decisão de produto.
- Scraping automatizado viola o User Agreement do LinkedIn. O custo relevante
  não é técnico: é a conta usada na prospecção.

Não reverter esta liberação sem confirmar com o usuário — e não voltar a
tratá-la como proibida só porque o texto antigo dizia isso.

## [DECIDIDO] Necessidade de paridade entre CRM e extensão

Qualquer regra de negócio replicada na extensão (status, área, prioridade)
deve continuar batendo com a fonte única em `src/lib/crm/` — nunca deixar
divergir silenciosamente. Sincronizar via os scripts `sync:extension-*`
sempre que a régua oficial mudar no CRM.
