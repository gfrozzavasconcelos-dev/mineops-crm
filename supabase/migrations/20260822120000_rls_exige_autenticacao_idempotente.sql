-- ============================================================================
-- NAO APLICADA — preparada durante auditoria tecnica (2026-08-22), NAO
-- executada contra o banco vivo. Requer autorizacao explicita do usuario
-- antes de aplicar (Secao 4.2 do CLAUDE.md).
--
-- O QUE ESTE ARQUIVO CORRIGE: `20260724100000_rls_exige_autenticacao.sql`
-- (ja APLICADA em producao, ver docs/claude/current-state.md) faz
-- `drop policy if exists` (idempotente) mas `create policy` SEM nenhuma
-- guarda de existencia — Postgres nao tem `CREATE POLICY IF NOT EXISTS`.
-- Se aquele arquivo for reexecutado manualmente (fora do fluxo normal de
-- migrations, que nunca reaplica um arquivo ja registrado) contra um banco
-- que ja tem as policies "authenticated only X", a 1a tabela do loop falha
-- com "policy already exists" e aborta a transacao inteira.
--
-- Esta migration reescreve a MESMA logica com o padrao defensivo ja usado em
-- outras migrations do proprio repositorio (ver
-- 20260712150000_tarefa_contatos.sql, 20260712160000_historico_transicoes_
-- status.sql, 20260712170000_proxima_acao_empresa.sql: `if not exists
-- (select 1 from pg_policies where ...)` antes de cada `create policy`).
--
-- RESULTADO ESPERADO SE APLICADA:
--   - Contra o banco de producao ATUAL (onde as policies "authenticated
--     only X" ja existem): NENHUMA policy e recriada, NENHUM acesso muda —
--     todo `if not exists` encontra a policy ja presente e pula a criacao.
--     Efeito pratico: no-op idempotente, seguro para rodar quantas vezes for.
--   - Contra um banco NOVO (rebuild do zero a partir do historico completo de
--     migrations): comportamento identico ao arquivo original — dropa a
--     policy aberta old (se existir) e cria a policy autenticada.
--
-- NUNCA aplicar sem antes confirmar (via introspecao read-only) que as 13
-- policies abaixo realmente ja existem em producao com o nome esperado —
-- este arquivo NAO foi testado contra o banco vivo (sem acesso de rede ao
-- Supabase nesta sessao).
-- ============================================================================

do $$
declare
  rec record;
begin
  for rec in
    select * from (values
      ('empresas', 'open empresas'),
      ('contatos', 'open contatos'),
      ('interacoes', 'open interacoes'),
      ('tarefas', 'open tarefas'),
      ('oportunidades', 'open oportunidades'),
      ('negocios', 'open negocios'),
      ('negocios_contatos', 'open negocios_contatos'),
      ('modelos_mensagem', 'open modelos'),
      ('config_listas', 'open config'),
      ('responsaveis', 'open responsaveis'),
      ('tarefa_contatos', 'open tarefa_contatos'),
      ('proxima_acao_empresa', 'open proxima_acao_empresa')
    ) as t(tabela, policy_antiga)
  loop
    execute format('drop policy if exists %I on public.%I', rec.policy_antiga, rec.tabela);

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = rec.tabela and policyname = 'authenticated only ' || rec.tabela
    ) then
      execute format(
        'create policy %I on public.%I for all using (auth.uid() is not null) with check (auth.uid() is not null)',
        'authenticated only ' || rec.tabela, rec.tabela
      );
    end if;
  end loop;
end $$;

drop policy if exists "open historico_transicoes_status select/insert" on public.historico_transicoes_status;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'historico_transicoes_status'
      and policyname = 'authenticated only historico_transicoes_status select/insert'
  ) then
    create policy "authenticated only historico_transicoes_status select/insert"
      on public.historico_transicoes_status for all using (auth.uid() is not null) with check (auth.uid() is not null);
  end if;
end $$;
