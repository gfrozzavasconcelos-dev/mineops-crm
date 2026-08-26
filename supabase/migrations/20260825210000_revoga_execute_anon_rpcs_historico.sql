-- ============================================================================
-- APLICADA EM PRODUÇÃO (2026-08-25, mesma sessão que aplicou a migration
-- anterior). Corrige um achado real da própria homologação: as 4 funções
-- criadas em 20260825200000_historico_operacional_atomico.sql receberam
-- EXECUTE automático para `anon` (e `authenticated`/`service_role`) no
-- momento da criação — este projeto Supabase tem `ALTER DEFAULT PRIVILEGES`
-- configurado no schema `public` concedendo EXECUTE em funções novas para os
-- 3 papéis da API automaticamente. O `revoke all on function ... from public`
-- da migration anterior revoga só o privilégio implícito do pseudo-papel
-- PUBLIC — nunca as concessões NOMEADAS já materializadas para `anon` por
-- esse default. Confirmado por introspecção ao vivo logo após aplicar a
-- migration anterior: `anon` tinha EXECUTE nas 4 funções.
--
-- IMPACTO REAL (nunca foi uma exposição de dado): toda função é
-- `SECURITY INVOKER` e as tabelas que ela escreve (`contatos`, `interacoes`,
-- `oportunidades`, `negocios`, `historico_transicoes_*`) têm RLS ativa
-- exigindo `auth.uid() is not null` — uma chamada com a chave anônima tem
-- `auth.uid()` nulo, então a RLS já bloqueava qualquer escrita real antes
-- desta correção (o UPDATE dentro da função afetaria 0 linhas -> CAS
-- "CONCORRENCIA"). Mesmo assim, o grant não deveria existir: esta migration
-- alinha o grant real ao design pretendido (só `authenticated`).
--
-- Aditiva/corretiva, idempotente (REVOKE de um privilégio já ausente não
-- falha), reversível (rollback = GRANT de volta, comentado no fim).
-- ============================================================================

revoke execute on function public.crm_reagendar_followup_contato(
  uuid, date, date, uuid, uuid, text, uuid
) from anon;

revoke execute on function public.crm_registrar_verificacao_aceite_contato(
  uuid, int, int, timestamptz, boolean, date, text, date, uuid, uuid, text, uuid
) from anon;

revoke execute on function public.crm_transicao_etapa_oportunidade(
  uuid, text, text, boolean, text, text[], uuid, uuid, uuid, text, text
) from anon;

revoke execute on function public.crm_transicao_status_negocio(
  uuid, text, text, boolean, text, text[], uuid, uuid, text, text
) from anon;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- grant execute on function public.crm_reagendar_followup_contato(uuid, date, date, uuid, uuid, text, uuid) to anon;
-- grant execute on function public.crm_registrar_verificacao_aceite_contato(uuid, int, int, timestamptz, boolean, date, text, date, uuid, uuid, text, uuid) to anon;
-- grant execute on function public.crm_transicao_etapa_oportunidade(uuid, text, text, boolean, text, text[], uuid, uuid, uuid, text, text) to anon;
-- grant execute on function public.crm_transicao_status_negocio(uuid, text, text, boolean, text, text[], uuid, uuid, text, text) to anon;
-- ============================================================================
