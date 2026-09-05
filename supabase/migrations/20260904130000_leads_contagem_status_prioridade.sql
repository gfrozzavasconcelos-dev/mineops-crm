-- ============================================================================
-- Agregação server-side de contagem por status×prioridade para o board de
-- /leads — auditoria de performance transversal (2026-09-04). Substitui, no
-- caso elegível, as ~45 chamadas HEAD (`count:"exact"`) que
-- `fetchColunaPorPrioridade` fazia — 5 buckets de prioridade × 9 colunas do
-- board (`useLeadsPipeline.ts`) — por uma única chamada agregada.
--
-- PRINCÍPIO DE DESENHO (mesmo de dashboard_kpis_agregados, ver
-- 20260826100000_dashboard_agregacao_server_side.sql): esta function NUNCA
-- decide regra comercial — só aplica filtros já resolvidos em TypeScript
-- (`aplicarFiltrosLeads`, useLeadsPipeline.ts) e agrupa. Dois filtros reais
-- de /leads ficam DELIBERADAMENTE fora desta RPC, porque duplicá-los em SQL
-- arriscaria divergência de uma regra comercial não-trivial:
--   - `servicos_produtos` (3 formas de cláusula em
--     `construirClausulaFiltroServicosProdutos`, constants.ts);
--   - categoria de "Atenção necessária" (thresholds de data/verificações que
--     variam por status, via `filtroCategoriaAtencaoParaStatus`,
--     leadsPipeline.ts).
-- Quando qualquer um dos dois está ativo, o frontend
-- (`elegivelAgregacaoPrioridade`, useLeadsPipeline.ts) usa o caminho antigo
-- (45 HEAD counts) — sem risco de divergência, mesmo padrão já usado pelo
-- fast-path de Contatos (`elegivelParaFastPath`, contatos/index.tsx).
--
-- SEGURANÇA: `security invoker` (não `definer`) — a RPC roda com os
-- privilégios do usuário autenticado que a chama, então continua sujeita à
-- MESMA RLS de `contatos` que qualquer SELECT direto já respeita hoje
-- (`auth.uid() IS NOT NULL`, fechada desde 2026-08-03). Nenhum grant a
-- `anon`. Mesmo padrão de todas as RPCs de leitura já existentes
-- (`dashboard_valores_distintos`, `dashboard_kpis_agregados`).
--
-- ADITIVA: não altera nenhuma tabela, não escreve dado nenhum, não toca RLS.
-- ============================================================================

create or replace function public.leads_contagem_por_status_prioridade(
  p_status_list text[],
  p_busca_pattern text,
  p_empresa_ids_busca uuid[],
  p_responsavel_ids uuid[],
  p_empresa_ids uuid[],
  p_areas text[],
  p_senioridades text[]
) returns jsonb
language sql
security invoker
set search_path = public
stable
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('status', status, 'prioridade', prioridade, 'total', total)),
    '[]'::jsonb
  )
  from (
    select
      c.status,
      c.prioridade,
      count(*) as total
    from contatos c
    where c.status = any(p_status_list)
      and (
        p_busca_pattern is null
        or c.nome ilike p_busca_pattern
        or c.cargo ilike p_busca_pattern
        or (
          p_empresa_ids_busca is not null
          and array_length(p_empresa_ids_busca, 1) is not null
          and c.empresa_id = any(p_empresa_ids_busca)
        )
      )
      and (
        p_responsavel_ids is null or array_length(p_responsavel_ids, 1) is null
        or c.responsavel_id = any(p_responsavel_ids)
      )
      and (
        p_empresa_ids is null or array_length(p_empresa_ids, 1) is null
        or c.empresa_id = any(p_empresa_ids)
      )
      and (
        p_areas is null or array_length(p_areas, 1) is null
        or c.area = any(p_areas)
      )
      and (
        p_senioridades is null or array_length(p_senioridades, 1) is null
        or c.senioridade = any(p_senioridades)
      )
    group by c.status, c.prioridade
  ) contagens;
$$;

comment on function public.leads_contagem_por_status_prioridade is
  'Agregação server-side de contagem por status×prioridade para o board de /leads — substitui, quando elegível (sem categoria de Atenção necessária, sem filtro de servicos_produtos), as ~45 chamadas HEAD count:"exact" de fetchColunaPorPrioridade (useLeadsPipeline.ts) por 1 única chamada. Nunca decide regra comercial: todo filtro aqui é uma condição simples já resolvida em TypeScript. SECURITY INVOKER — respeita RLS de contatos como o usuário autenticado que chama.';

revoke all on function public.leads_contagem_por_status_prioridade from public;
grant execute on function public.leads_contagem_por_status_prioridade to authenticated;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- drop function if exists public.leads_contagem_por_status_prioridade(text[], text, uuid[], uuid[], uuid[], text[], text[]);
-- ============================================================================
