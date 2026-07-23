-- ---------------------------------------------------------------------------
-- ██  NÃO APLICAR SEM AUTORIZAÇÃO EXPLÍCITA — LEIA ANTES DE RODAR  ██
-- ---------------------------------------------------------------------------
-- Fase 3 do plano de RLS (docs/plano-rls-crm-simul8.md, seção 8/9). Troca a
-- policy aberta ("FOR ALL USING (true)") de TODAS as 10 tabelas do schema por
-- uma que exige usuário autenticado (`auth.uid() IS NOT NULL`), em vez de
-- acesso anônimo irrestrito.
--
-- RISCO ALTO SE APLICADA CEDO DEMAIS: esta migration quebra o CRM inteiro
-- (todas as consultas do frontend e da extensão Chrome passam a retornar
-- vazio/erro de permissão) para qualquer sessão que não esteja autenticada.
-- Só aplicar depois de confirmar, um por um:
--   [ ] Todo colaborador que usa o CRM já tem login funcionando (Fase 1/3
--       de autenticação implementada e testada nesta mesma tarefa).
--   [ ] A extensão Chrome foi migrada para autenticação própria (ver
--       chrome-extension/README.md e o relatório desta tarefa, seção
--       "Extensão autenticada") — ou aceita-se que ela pare de funcionar
--       até ser migrada.
--   [ ] Backup fresco do banco tirado imediatamente antes (`npm run
--       backup:supabase` ou equivalente).
--   [ ] Checklist completo da seção 11 de docs/plano-rls-crm-simul8.md.
--
-- Esta migration é aditiva do ponto de vista de schema (não apaga tabela,
-- coluna nem dado), mas é COMPORTAMENTALMENTE destrutiva em termos de acesso
-- — por isso o alerta forte. O rollback (reverter para a policy aberta) está
-- no final deste arquivo.
-- ---------------------------------------------------------------------------

do $$
declare
  tabela text;
begin
  foreach tabela in array array[
    'empresas', 'contatos', 'interacoes', 'tarefas', 'oportunidades',
    'negocios', 'negocios_contatos', 'modelos_mensagem', 'config_listas', 'responsaveis'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', 'open ' || tabela, tabela);
    execute format(
      'create policy %I on public.%I for all using (auth.uid() is not null) with check (auth.uid() is not null)',
      'authenticated only ' || tabela, tabela
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Rollback — reverte para a policy aberta original (mesmo comportamento de
-- antes desta migration). Rodar manualmente se algo quebrar inesperadamente:
--
-- do $$
-- declare
--   tabela text;
-- begin
--   foreach tabela in array array[
--     'empresas','contatos','interacoes','tarefas','oportunidades',
--     'negocios','negocios_contatos','modelos_mensagem','config_listas','responsaveis'
--   ]
--   loop
--     execute format('drop policy if exists %I on public.%I', 'authenticated only ' || tabela, tabela);
--     execute format('create policy %I on public.%I for all using (true) with check (true)', 'open ' || tabela, tabela);
--   end loop;
-- end $$;
-- ---------------------------------------------------------------------------
