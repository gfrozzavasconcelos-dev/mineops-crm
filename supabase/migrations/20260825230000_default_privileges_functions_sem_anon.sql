-- ============================================================================
-- Causa raiz do achado corrigido em 20260825210000 (anon com EXECUTE nas
-- funções crm_*): este projeto tem `ALTER DEFAULT PRIVILEGES` configurado no
-- schema `public` concedendo EXECUTE em toda função NOVA para
-- anon/authenticated/service_role automaticamente (confirmado via
-- pg_default_acl — configuração de template do próprio Supabase, anterior a
-- qualquer migration deste repositório, não algo introduzido aqui).
--
-- `ALTER DEFAULT PRIVILEGES` NUNCA é retroativo — só afeta objetos criados
-- DEPOIS dele. Esta migration não altera o grant de nenhuma função já
-- existente (confirmado: as únicas funções hoje em `public` além das 5
-- crm_* são internas das extensões pg_trgm/unaccent + o trigger
-- update_updated_at_column, nenhuma delas depende de acesso anônimo via
-- RPC). Efeito: toda função criada a partir de agora em `public` pelo papel
-- `postgres` já nasce sem EXECUTE para `anon` — mínimo privilégio por
-- padrão, sem precisar de um REVOKE manual por função daqui em diante.
--
-- Idempotente (ALTER DEFAULT PRIVILEGES aceita ser executado mais de uma vez
-- sem erro), reversível (rollback = GRANT de volta ao default, comentado).
-- ============================================================================

alter default privileges for role postgres in schema public
  revoke execute on functions from anon;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- alter default privileges for role postgres in schema public
--   grant execute on functions to anon;
-- ============================================================================
