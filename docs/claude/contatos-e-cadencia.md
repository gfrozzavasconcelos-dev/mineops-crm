# Contatos e cadência — MineOps CRM

> Referenciado por `CLAUDE.md`. Fonte de verdade para regras de status/
> cadência é sempre o código (`src/lib/crm/situacao.ts`) — este documento
> descreve o que o código faz hoje, não decide regra de negócio nova.

## [ATUAL] Status oficiais de abordagem

Fonte única: `STATUS_ABORDAGEM_OFICIAIS` em `src/lib/crm/situacao.ts`:

Não abordado, Convite enviado, Conectado, Não aceitou, 1º MENSAGEM ENVIADA,
2º MENSAGEM ENVIADA, Respondeu, Em conversa, E-mail enviado, Apresentação
enviada, Follow-up necessário, Reunião agendada, Reunião realizada,
Oportunidade criada, Perdido, Cliente.

"Sem interesse"/"Sem fit" deixaram de ser status — hoje são **motivos
estruturados** de "Perdido" (`MOTIVOS_PERDA`), não status próprios.

## [ATUAL] Normalização de status legado

`normalizarStatusAbordagem`/`STATUS_ABORDAGEM_ALIASES` (mesmo arquivo)
normalizam grafias antigas/variações (Notion, CSV, dado legado) para os
status oficiais acima. Nunca lança erro; valor desconhecido cai em
"Não abordado". "1º/2º MENSAGEM ENVIADA" tem como alias de leitura as
grafias antigas "Mensagem enviada"/"Segunda mensagem enviada".

## [PENDENTE DE VALIDAÇÃO] Conflito sobre o status "Conectado"

O `CLAUDE.md` antigo (versão anterior a esta reorganização) afirmava que os
status "Conexão aceita" e "Conectado" haviam sido **descontinuados** e que
qualquer ocorrência deveria normalizar automaticamente para "Convite
enviado".

O código vigente **contradiz isso**: `situacao.ts` trata `"Conectado"` como
status oficial **próprio e distinto** (não um alias de "Convite enviado"),
e a interface o exibe explicitamente como sua própria seção — ver
`src/routes/empresas/$id.tsx:885` (`titulo="Contato conectado"`,
listando contatos que "aceitaram a conexão ainda sem mensagem enviada").
Há também `isContatoConectado` em `situacao.ts` como dimensão independente
de contagem.

**Não decidido nesta reorganização qual regra é a correta.** Até uma decisão
comercial explícita, **o código vigente (`situacao.ts` + a tela da Empresa)
deve ser tratado como fonte principal** — ou seja, hoje, "Conectado" É um
status ativo e válido, não deve ser normalizado para "Convite enviado" por
padrão. Nenhum código ou dado foi alterado para resolver este conflito.

## [ATUAL] Conversa ativa vs. abordado

`STATUS_CONVERSA_ATIVA` (situacao.ts): Respondeu, Em conversa, E-mail
enviado, Apresentação enviada, Follow-up necessário, Reunião agendada,
Reunião realizada, Oportunidade criada. "Convite enviado"/"Conectado"/"Não
aceitou" contam como abordado, mas **não** como conversa ativa. Fonte única
usada por Dashboard, `/em-conversa`, indicadores de empresa e
`agruparContatosEmpresa` — nunca duplicar essa lista em outro lugar.

`STATUS_ENCERRADO`: Perdido (+ "Sem interesse"/"Sem fit" como rede de
segurança transitória para dado legado ainda não migrado pelo backfill —
ver `docs/claude/supabase-e-migrations.md`).

## [ATUAL] Campos de contato

Ver schema real em `docs/lista-tabelas-colunas-supabase.md` (fonte
confiável, sem credenciais). Campos principais: nome, empresa_id, cargo,
area, senioridade, linkedin, email, telefone, pais, idioma, prioridade,
status, canal_principal, data_primeira_abordagem, data_ultima_interacao,
proximo_followup, responsavel_id, observacoes, tags, fonte,
canais_conversa, linkedin_normalizado.

## [PENDENTE DE VALIDAÇÃO] Serviço/Produto (`servicos_produtos`)

Campo multivalorado (`text[]`) — nenhum, SIMUL8, Consultoria, ou os dois
simultaneamente. Fonte única: `SERVICOS_PRODUTOS_CONTATO` em
`src/lib/crm/constants.ts` (ordem oficial: SIMUL8, depois Consultoria), com
helpers de normalização/toggle/formatação no mesmo arquivo e a análise de
importação em `src/lib/crm/dedupe.ts` (`normalizarServicosProduto`).

Migration `supabase/migrations/20260717090000_contatos_servicos_produtos.sql`
criada, **não aplicada** — a coluna ainda não existe no banco real, e a flag
`SERVICOS_PRODUTOS_DISPONIVEL` (`schemaFlags.ts`) está `false`. Até a
migration ser aplicada, qualquer tentativa de editar o campo é bloqueada
com um erro explícito (nunca finge sucesso) — ver diagnóstico da tarefa que
corrigiu este campo (2026-07-17): a versão anterior (campo singular
`servico_produto`) mostrava "Salvo" mesmo sem gravar nada, porque a
migration correspondente nunca chegou a ser aplicada.

Backfill de SIMUL8 para todos os contatos existentes preparado em
`supabase/backfills/20260717_backfill_simul8_contatos.sql` (SQL set-based,
com prévia/auditoria/rollback) — **não executado**, depende de autorização
explícita e da migration de schema já aplicada antes.

## [ATUAL] Normalizações

- LinkedIn: fonte única `src/lib/crm/linkedinIdentity.ts`
  (`normalizarUrlLinkedin`) — decode repetido (cobre encoding duplicado),
  NFKC, hífen Unicode, chave agressiva de comparação. `dedupe.ts`
  (`extrairSlugLinkedin`/`normalizeLinkedinUrl`) delega a esse módulo, nunca
  duplica a regra. `linkedin_normalizado` guarda só o slug; índice hoje NÃO é
  único (colisão real conhecida — ver `docs/claude/supabase-e-migrations.md`).
  Ver `docs/claude/extensao-linkedin.md` para a reconstrução completa da
  detecção de contatos (2026-07-19).
- E-mail: `normalizeEmailChave` (trim + lowercase).
- Nome: `normalizeNomeChave` (NFD, remove acento, lowercase, colapsa espaço)
  — usado só para comparação/dedup, nunca para exibição. Variantes mais
  ricas (tokens, títulos acadêmicos, similaridade) em
  `src/lib/crm/identidadeNome.ts` — nunca remove Júnior/Filho/Neto (sufixos
  genealógicos ambíguos que também são sobrenome real).
- Empresa: chave estrita/solta + aliases confirmados (vazio por padrão) em
  `src/lib/crm/identidadeEmpresa.ts` — nunca trata nomes parecidos como a
  mesma empresa sem confirmação explícita.

## [ATUAL] Próxima ação e follow-up

Prazos automáticos de follow-up: `calcularProximoFollowupPorStatus` +
`STATUS_COM_CADENCIA_AUTOMATICA` + `aplicarRegraFollowupPorStatus`
(`src/lib/crm/atividades.ts`). Só 3 status têm follow-up automático por dias
fixos; os demais não tocam o campo, exceto ao **saltar para fora** da
cadência automática (nesse caso o campo é limpo, nunca recalculado
silenciosamente). Mesma régua replicada na extensão Chrome (ver
`docs/claude/extensao-linkedin.md`) — nunca duas réguas divergentes.

## [DECIDIDO] Regra de verificação de convite (se aplicável)

Não há, no código lido nesta reorganização, uma rotina automática de
"3 verificações sem aceite" para convites do LinkedIn. Se essa regra já foi
aprovada em outra conversa mas ainda não implementada, tratar como
`[FUTURO]` e confirmar com o usuário antes de assumir que já está ativa.

## [ATUAL] Integração com a extensão

A extensão Chrome (`chrome-extension/`) lê/grava a **mesma** tabela
`contatos`, usando a mesma régua de status (`STATUS_ABORDAGEM_OFICIAIS`,
sincronizada via `npm run sync:extension-status` a partir de `situacao.ts`
para `chrome-extension/linkedin-utils.js`) — nunca um vocabulário próprio.
Ver `docs/claude/extensao-linkedin.md`.

## [ATUAL] Interações

Rota: `src/routes/interacoes.tsx` (tabela `interacoes`, entidade própria,
não confundir com "atividade" derivada — ver
`docs/claude/tarefas-e-atividades.md`). Campos: `contato_id`, `empresa_id`,
`data`, `canal`, `tipo`, `resumo`, `resultado`, `proxima_acao`,
`proximo_followup`, `responsavel_id`. Cada interação pode gerar/atualizar o
`proximo_followup` do contato vinculado — registrar interação é o fluxo
manual equivalente ao que o backfill de cadência faz automaticamente para
os 3 status com cadência fixa (ver Seção "Próxima ação e follow-up" acima).

## [DECIDIDO] Regras de qualidade de dados (validações)

Herdadas do `CLAUDE.md` antigo — continuam válidas como objetivo de
produto, ainda que não fique confirmado nesta reorganização se cada uma já
tem validação de UI implementada (não presumir sem checar o formulário
correspondente):

- Contato sem empresa, contato sem cargo — permitido no banco (campos
  opcionais/`cargo` pode ficar `"—"`), mas deve ser sinalizado ao usuário
  como pendência, não impedir silenciosamente o cadastro.
- LinkedIn duplicado — impedido no banco por índice único
  (`contatos_linkedin_uniq`, sobre `lower(linkedin)`); nome duplicado dentro
  da mesma empresa também tem índice único (`contatos_nome_empresa_uniq`).
- Empresa sem contatos — indicador de visão `sem-contatos`
  (`docs/claude/empresas.md`), não um bloqueio.
- Follow-up vencido, contato sem próxima ação após resposta — ver
  `isFollowupVencido`/`getAtividadesVencidas`
  (`docs/claude/tarefas-e-atividades.md`).
- Oportunidade sem contato principal, tarefa vencida sem responsável —
  tratar como alerta de qualidade de dado a exibir na UI, não como
  impedimento automático de salvar, salvo decisão explícita em contrário.
