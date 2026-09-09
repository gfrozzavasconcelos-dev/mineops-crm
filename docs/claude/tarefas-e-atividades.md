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
`futura`, `concluida`, `aberta`) + `tarefaPertenceView` — fonte única para as
views "aberto"/"atrasadas"/"hoje"/"futuras" de tarefas; nunca comparar data
manualmente em outro componente. **Visão padrão da página é "aberto"** (era
"hoje-atrasadas" até 2026-09-09 — bug real: escondia tarefa futura/sem
`data_vencimento` da entrada da página, a tela chegava a afirmar "nenhuma
tarefa pendente" com trabalho aberto existente). `aberta` é `!inativa`
(status não `isTarefaSemAtividade`), **independente de ter data** — nenhuma
combinação de `vencida`/`hoje`/`futura` sozinha cobre "aberta sem
`data_vencimento`" (tem as 3 `false`, mesmo bit-pattern de "Cancelada"). Os
cards da página (Abertas/Vencem hoje/Atrasadas/Futuras/Concluídas) são
populações mutuamente exclusivas — nunca somar "Abertas" com as demais.
Estado vazio da tabela é específico da aba ativa (nunca uma frase genérica
tipo "você está em dia").

Contatos sem Empresa (`empresa_id = null`) são contatos válidos — o diálogo
"Nova/Editar tarefa" oferece "Sem empresa" como agrupamento VIRTUAL de UI no
Select de Empresa (sentinel local do componente, nunca uma Empresa real no
banco) tanto para a Empresa da tarefa quanto para o filtro/busca de
"Contatos envolvidos" (`empresa_id IS NULL`).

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

**REGRA COMERCIAL DEFINITIVA da família CONVITE — 2 verificações, desde
2026-08-14** (pedido explícito do usuário cobrindo CRM + extensão de ponta a
ponta; supersede a rodada de 2026-08-11, que tinha introduzido uma 3ª
verificação só para esta família — revertida porque nunca foi propagada aos
comentários de `atividades.ts`/`useAtividadesData.ts`, que sempre continuaram
descrevendo "2ª e última — não existe 3ª": divergência interna real
encontrada e corrigida na mesma tarefa que voltou ao teto único):
`MAX_VERIFICACOES_ACEITE_CONVITE = 2` — 1ª verificação (+2 dias, agendada na
entrada do status "Convite enviado") sem aceite reagenda +7 dias (2ª e
ÚLTIMA), sem aceite de novo ENCERRA (nunca uma 3ª). A família AGENDAMENTO
sempre teve exatamente esta mesma forma (`MAX_VERIFICACOES_ACEITE_AGENDAMENTO
= 2`, sempre +7) — as duas famílias voltam a ter o MESMO teto, mas
continuam com constantes PRÓPRIAS (`getMaxVerificacoesAceite(status)`, nunca
um número fixo isolado) para poderem divergir de novo no futuro sem precisar
caçar todo lugar que hoje assume o mesmo valor. `getRotuloVerificacaoAceite(status)`
devolve o rótulo certo por família ("Ainda não aceitou" | "Ainda sem
confirmação" | "Ainda sem resposta"); `getRotuloVerificacaoAceiteComPrazo(status,
contagemAtual)` monta o texto completo com o prazo real da próxima
verificação, ou o encerramento na última — nunca promete um prazo que não
existe.

**Bug real corrigido na mesma tarefa** (`src/lib/crm/modeloComercial.ts` e
espelho `derivarModeloComercialExt`): a verificação de aceite NUNCA muda o
status do contato — no fluxo real, quem esgota as verificações continua
"Convite enviado" para sempre, nunca passa a "Não aceitou" (legado, só existe
em dado antigo pré-contador). `derivarModeloComercial`'s `conexao.estado` só
checava o teto quando `status === "Não aceitou"`, então um contato "Convite
enviado" que esgotasse as verificações ficava com `estado: "convite_enviado"`
para sempre — `acoesSugeridas` continuava sugerindo "Verificar aceite" para
um contato já em "Verificações sem aceite". Corrigido para checar o teto nas
duas grafias da família convite.

**Gap real corrigido na extensão** (`LinkedIn Profile Extension/content.js`):
o painel do LinkedIn só tinha o botão de reagendamento simples
(`REAGENDAR_FOLLOWUP`, nunca conta verificação) — `REGISTRAR_VERIFICACAO_ACEITE`
já existia em `background.js` desde 2026-08-11, mas o content script nunca o
chamava. Na prática, a extensão NUNCA usava o contador de verificações — todo
clique em "reagendar" no painel apenas empurrava `proximo_followup` de novo,
sem jamais mover o contato para "Verificações sem aceite". Corrigido: o
painel agora mostra o mesmo botão único e dinâmico do CRM (rótulo por
`getRotuloVerificacaoAceiteComPrazoExt`, mutuamente exclusivo com o
reagendamento simples, nenhum botão quando já em "Verificações sem aceite"),
e `registrarVerificacaoAceiteContatoAtual` (novo) chama
`REGISTRAR_VERIFICACAO_ACEITE`.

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
`npm run sync:extension-modelo`; `getIntervaloProximaVerificacaoAceiteExt`/
`estaNaCategoriaEspecialVerificacaoExt`/`getRotuloVerificacaoAceiteComPrazoExt`
hand-mirrored em `linkedin-utils.js`, chamadas por `handleRegistrarVerificacaoAceite`
em `background.js` e pelo painel em `content.js`).

## [DECIDIDO] Idempotência

Rotinas que recalculam follow-up/status a partir de dado existente
(backfills, sincronizações) devem ser seguras para rodar mais de uma vez
sem duplicar efeito — ver padrão de dry-run em
`docs/claude/supabase-e-migrations.md`.
