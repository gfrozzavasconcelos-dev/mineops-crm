-- Índice sobre `empresas.segmento`, usado no filtro por segmento em /empresas
-- (hoje sem índice dedicado — confirmado em 20260706225833_*.sql e
-- 20260709120000_indices_performance.sql, que cobre responsavel_id mas não
-- segmento). Somente leitura de schema, nenhum dado é alterado. Idempotente
-- (IF NOT EXISTS). Não altera RLS, não altera colunas, não faz drop.
--
-- Rollback: `drop index if exists public.empresas_segmento_idx;`
--
-- NÃO APLICADA — só criada. Aplicar somente após autorização explícita.

CREATE INDEX IF NOT EXISTS empresas_segmento_idx ON public.empresas(segmento);
