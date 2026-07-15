# Oportunidades e Negócios — MineOps CRM

> Referenciado por `CLAUDE.md`. **Oportunidades** e **Negócios** são duas
> entidades/tabelas distintas — não confundir.

## [ATUAL] Oportunidades vs. Negócios (diferença real no código)

- **Oportunidades** (tabela `oportunidades`, `src/lib/crm/oportunidades.ts`,
  rota `src/routes/oportunidades.tsx`) — avanço comercial **inicial**, Kanban
  por etapa do funil.
- **Negócios** (tabela `negocios`, `src/lib/crm/negocios.ts`, rotas
  `src/routes/negocios/`) — propostas comerciais mais avançadas
  (proposta enviada, negociação, ganho/perdido). Fonte única do indicador de
  "situação de negócios" usado em `/empresas`, na página individual da
  empresa e nos cards/filtros de `/negocios`.

Comentário do próprio código (`negocios.ts`): "não confundir com
Oportunidades (tabela `oportunidades`, avanço comercial inicial)".

## [ATUAL] Etapas do funil de Oportunidades

Fonte única: `ETAPAS_FUNIL` (`src/lib/crm/constants.ts`).
`normalizarEtapaOportunidade` (`oportunidades.ts`) nunca deixa uma
oportunidade "sem lar" no Kanban — valor desconhecido/antigo cai no
fallback "Interesse confirmado". "Lead identificado" e "Abordagem iniciada"
foram removidas da régua oficial de Oportunidades — pertencem à prospecção
de Contatos, não ao funil de Oportunidades.

`agruparPorEtapa` — agrupa oportunidades por etapa num único passe para o
Kanban; nunca refazer esse `.filter()` por coluna manualmente.

## [ATUAL] Situação de Negócios por empresa

`getSituacaoNegociosEmpresa` (`negocios.ts`) — prioridade EXATA (ordem
importa, a primeira que bater vence): 1) "Em negociação"/"Aguardando
retorno" → `em_negociacao`; 2) proposta enviada (não Ganha/Perdida) →
`proposta_enviada`; 3) alguma Ganha → `ganho`; 4) alguma Perdida →
`perdido`; 5) "Proposta em preparação" → `em_preparacao`; 6) nenhum negócio
→ `sem_proposta`.

## [ATUAL] Relacionamento com contatos e empresas

Oportunidade tem `empresa_id` e `contato_id` (contato principal). Campos:
nome, empresa, contato principal, etapa, valor estimado, probabilidade,
data de abertura, data prevista de fechamento, responsável, próxima ação,
observações — ver schema completo em
`docs/lista-tabelas-colunas-supabase.md`.

## [DECIDIDO] Regras de atualização

Sempre remover a decoração client-only `etapaFoiNormalizada`
(`removerFlagClienteOportunidade`) antes de montar o payload de
insert/update — nunca enviar essa chave ao Supabase (PostgREST rejeita
coluna inexistente no schema cache). Mesmo padrão de bug já corrigido em
`tarefas.tsx` (flag `_concluida`) — atenção ao criar decorações client-only
similares em outras entidades.
