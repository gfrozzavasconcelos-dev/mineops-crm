-- Busca textual (ILIKE/similaridade) em campos usados na busca livre de
-- /contatos e /empresas — hoje sem suporte de índice, cada busca faz table
-- scan sequencial. `pg_trgm` habilita índices GIN por trigrama, que aceleram
-- ILIKE '%termo%' sem mudar o comportamento da busca (mesmo resultado, só
-- mais rápido à medida que a tabela cresce).
--
-- Cobre: contatos.nome, contatos.cargo, contatos.email, empresas.nome.
-- contatos.email já tem um índice btree simples (contatos_email_idx, ver
-- 20260709120000_indices_performance.sql) — o GIN trigram aqui é
-- complementar (acelera busca por substring/ILIKE, não igualdade exata) e
-- não substitui o btree existente.
--
-- Nenhum dado é alterado, nenhuma coluna é criada/removida, nenhuma regra de
-- busca muda — só o custo de execução. Todos os comandos são idempotentes
-- (IF NOT EXISTS).
--
-- Rollback:
-- drop index if exists public.contatos_nome_trgm_idx;
-- drop index if exists public.contatos_cargo_trgm_idx;
-- drop index if exists public.contatos_email_trgm_idx;
-- drop index if exists public.empresas_nome_trgm_idx;
-- -- a extensão pg_trgm não é removida no rollback por padrão (pode ser usada
-- -- por outros índices futuros); remover manualmente só se confirmado que
-- -- nenhum outro índice/consulta depende dela:
-- -- drop extension if exists pg_trgm;
--
-- NÃO APLICADA — só criada. Aplicar somente após autorização explícita e,
-- de preferência, após confirmar o tamanho atual das tabelas (o benefício de
-- um índice GIN trigram cresce com o volume; em tabelas pequenas o ganho pode
-- ser marginal frente ao custo de manutenção do índice).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS contatos_nome_trgm_idx ON public.contatos USING gin (nome gin_trgm_ops);
CREATE INDEX IF NOT EXISTS contatos_cargo_trgm_idx ON public.contatos USING gin (cargo gin_trgm_ops);
CREATE INDEX IF NOT EXISTS contatos_email_trgm_idx ON public.contatos USING gin (email gin_trgm_ops);
CREATE INDEX IF NOT EXISTS empresas_nome_trgm_idx ON public.empresas USING gin (nome gin_trgm_ops);
