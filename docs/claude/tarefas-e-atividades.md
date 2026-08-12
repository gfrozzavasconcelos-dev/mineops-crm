# Tarefas e atividades — MineOps CRM

> Referenciado por `CLAUDE.md`. Lógica centralizada em `src/lib/crm/atividades.ts`
> — nunca reimplementar em componente/página.

## [ATUAL] Tarefas

Rota: `src/routes/tarefas.tsx` (listagem) e `src/routes/tarefas/$id.tsx`
(detalhe). Status: `Aberta`, `Em andamento`, `Concluída`, `Cancelada`,
`Vencida`. `STATUS_TAREFA_SEM_ATIVIDADE = ["Concluída", "Cancelada"]` —
`isTarefaSemAtividade` usado para excluir tarefas encerradas de contadores
"em aberto".

`classificarTarefaPorData` + `TarefaView`/`FlagsTarefa` (`vencida`, `hoje`,
`futura`, `concluida`) + `tarefaPertenceView` — fonte única para as views
"hoje"/"atrasadas"/"futuras" de tarefas; nunca comparar data manualmente em
outro componente.

## [ATUAL] Atividades (derivadas de contatos)

"Atividade" aqui é um conceito derivado do status/follow-up do contato, não
uma tabela própria de log de interações. `getTipoAtividadeContato` +
`DESCRICAO_ATIVIDADE` decidem o tipo (`TipoAtividade`) a partir do status
atual do contato; `getAtividadesDoDia`/`getAtividadesVencidas` filtram por
`isFollowupHoje`/`isFollowupVencido` (comparação de `proximo_followup` com
`hojeISO()`).

Rotas: `src/routes/atividades.tsx`, `src/routes/atividades-hoje.tsx`,
`src/routes/atividades-atrasadas.tsx`.

`NaturezaAtividade = "abordagem" | "tarefa" | "oportunidade"` +
`AtividadeComData`/`isAtividadeHoje`/`isAtividadeAtrasada`/`isAtividadeFutura`
— usados para unificar atividade de contato, tarefa e oportunidade numa
mesma visão de agenda, quando aplicável.

## [ATUAL] Follow-up e cadência

`calcularProximoFollowupPorStatus` + `STATUS_COM_CADENCIA_AUTOMATICA` +
`aplicarRegraFollowupPorStatus` — só 3 status têm follow-up automático por
dias fixos (ver `docs/claude/contatos-e-cadencia.md`); os demais não tocam
`proximo_followup`, exceto ao sair da cadência automática (campo é limpo,
nunca recalculado por suposição). `FOLLOWUP_PRESETS`/
`getIntervaloFollowupPreset` cobrem os atalhos de reagendamento manual.
`getTransicoesValidasStatus` restringe quais mudanças de status são válidas
a partir do status atual — usar sempre essa função antes de qualquer
mudança de status programática.

## [ATUAL] Próxima ação sugerida

`getProximaAcaoContato` — texto de próxima ação recomendada por contato,
mesma fonte usada pela página da Empresa (`getProximaAcaoEmpresa`,
`situacao.ts`) para o refinamento "Conectado" vs "Convite enviado". Ver o
conflito de status "Conectado" registrado em
`docs/claude/contatos-e-cadencia.md` antes de alterar esse texto.

## [ATUAL] Impacto no Dashboard

Contadores de follow-up vencido/hoje e tarefas vencidas/hoje no Dashboard
devem sempre reutilizar as funções acima (`getAtividadesVencidas`,
`getAtividadesDoDia`, `tarefaPertenceView`) — nunca duplicar a comparação de
data.

## [ATUAL] Regra de "Verificações sem aceite" — ativa em produção

Renomeada de "3 verificações sem aceite" em 2026-08-04 (o nome antigo gerava
volume excessivo de atividades atrasadas para convites que, na prática, não
seriam aceitos). Migration `20260715130000_verificacoes_aceite_convite.sql`
aplicada, `VERIFICACOES_ACEITE_DISPONIVEL = true` em
`src/lib/crm/schemaFlags.ts`. Lógica pura em
`src/lib/crm/verificacoesAceite.ts` (`podeRegistrarVerificacaoAceite`,
`STATUS_ELEGIVEIS_VERIFICACAO_ACEITE`). **Generalizada em 2026-08-08**
(reestruturação de ponta a ponta) para cobrir DUAS famílias, reaproveitando o
MESMO contador `verificacoes_convite`/`verificacao_convite_em`: aceite de
convite ("Convite enviado"/"Não aceitou") e cadência de agendamento ("Em
agendamento"/"Apresentação enviada" — esta última removida como status
oficial/selecionável em 2026-08-11, mantida só como leitura de compatibilidade
— ver `contatos-e-cadencia.md`).

**REGRA COMERCIAL DEFINITIVA da família CONVITE, redefinida em 2026-08-11**
(execução consolidada da frente de cadência de verificação de aceite —
supersede o teto único de 2, fixado em 2026-08-04, que valia para as duas
famílias): `MAX_VERIFICACOES_ACEITE_CONVITE = 3` — 1ª verificação sem aceite
reagenda +2 dias, 2ª reagenda +7 dias, 3ª ENCERRA (nunca uma 4ª). A família
AGENDAMENTO ficou FORA do escopo dessa redefinição e continua com
`MAX_VERIFICACOES_ACEITE_AGENDAMENTO = 2` (sempre +7, nos dois ciclos) — as
duas famílias têm tetos PRÓPRIOS desde então, decididos por
`getMaxVerificacoesAceite(status)` (nunca mais um número fixo isolado). O
intervalo da PRÓXIMA verificação também passou a depender de QUANTAS já
foram feitas (`getIntervaloProximaVerificacaoAceite(status, contagemAtual)`),
corrigindo um bug real: antes, o reagendamento usava
`calcularProximoFollowupPorStatus(status)` sozinho (status-only), que sempre
devolvia +2 para "Convite enviado" mesmo na 2ª verificação — o +7 documentado
nunca era de fato aplicado no fluxo de clique. `getRotuloVerificacaoAceite(status)`
devolve o rótulo certo por família ("Ainda não aceitou" | "Ainda sem
confirmação" | "Ainda sem resposta"); `getRotuloVerificacaoAceiteComPrazo(status,
contagemAtual)` (novo) monta o texto completo com o prazo real da próxima
verificação, ou o encerramento na última — nunca promete um prazo que não
existe.

Gatilho em `AtividadesJanelaFixaView.tsx` E em `atividades.tsx` (central
completa — ganhou o mesmo botão nesta tarefa; antes só reagendava sem nunca
incrementar o contador, o que impedia a cadência de chegar a "Verificações
sem aceite" para quem usava só essa tela) — ícone `UserX`, rótulo dinâmico —
e em `useAtividadesData.ts` (`registrarVerificacaoAceiteMut`). Contato move
para a categoria dedicada "Verificações sem aceite"
(`VerificacoesSemAceiteSection.tsx`, aba de `/atividades-atrasadas`, query
agora busca por família e filtra em memória com
`estaNaCategoriaEspecialVerificacao`), sempre excluída de
`abordagensRows`/Dashboard. Proteção contra concorrência via compare-and-swap
(`.eq("verificacoes_convite", contagem_lida)`). Mesma régua espelhada na
extensão Chrome (`MC_MAX_VERIFICACOES_ACEITE_CONVITE`/
`MC_MAX_VERIFICACOES_ACEITE_AGENDAMENTO`, gerados a partir de
`MAX_VERIFICACOES_ACEITE_CONVITE`/`MAX_VERIFICACOES_ACEITE_AGENDAMENTO` por
`npm run sync:extension-modelo`; `getIntervaloProximaVerificacaoAceiteExt`
hand-mirrored em `linkedin-utils.js`, chamado por
`handleRegistrarVerificacaoAceite` em `background.js`).

## [DECIDIDO] Idempotência

Rotinas que recalculam follow-up/status a partir de dado existente
(backfills, sincronizações) devem ser seguras para rodar mais de uma vez
sem duplicar efeito — ver padrão de dry-run em
`docs/claude/supabase-e-migrations.md`.
