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

## [PENDENTE DE VALIDAÇÃO] Regra de "3 verificações sem aceite"

Não encontrada no código lido nesta reorganização (`atividades.ts`,
`situacao.ts`). Se já foi aprovada em outra conversa, tratar como
`[FUTURO]` — não presumir que está ativa nem implementá-la nesta tarefa.

## [DECIDIDO] Idempotência

Rotinas que recalculam follow-up/status a partir de dado existente
(backfills, sincronizações) devem ser seguras para rodar mais de uma vez
sem duplicar efeito — ver padrão de dry-run em
`docs/claude/supabase-e-migrations.md`.
