-- ============================================================================
-- NAO APLICADA — preparada pela auditoria de seguranca (security/auditoria-
-- geral-crm). Requer autorizacao explicita do usuario antes de rodar
-- `supabase db push`. Ver docs/plano-rls-crm-simul8.md (Secao 9) para o
-- historico desta proposta — este arquivo e a versao atualizada para o
-- schema atual (13 tabelas, nao as 10 do plano original) e com o bloqueio
-- abaixo, que o plano original nao previa.
--
-- ============================================================================
-- BLOQUEIO CONHECIDO — LER ANTES DE APLICAR
-- ============================================================================
-- A extensao "LinkedIn Profile Extension" (Chrome) fala com este mesmo
-- Supabase usando SOMENTE a chave publicavel (anon), sem nenhum login/sessao
-- Supabase Auth propria (confirmado em
-- "LinkedIn Profile Extension/background.js" — usa
-- `supabaseAnonKey` diretamente, nunca chama `supabase.auth.signIn*`).
--
-- Aplicar esta migration tal como esta quebra a extensao imediatamente: toda
-- chamada dela (leitura/escrita em `contatos` para reconhecer/atualizar
-- contatos a partir do LinkedIn) passaria a ser negada pelo RLS, porque
-- `auth.uid()` sera sempre null para uma requisicao autenticada so com a
-- chave anon.
--
-- Antes de aplicar, uma destas duas decisoes precisa ser tomada:
-- (a) Implementar login/sessao Supabase Auth na propria extensao (a extensao
--     passaria a anexar um JWT de usuario real, igual ao app web faz hoje via
--     auth-attacher.ts) — mudanca de produto/engenharia real, fora do escopo
--     desta auditoria (nao mudar arquitetura sem pedido explicito).
-- (b) Manter uma policy separada, mais restrita (nao "authenticated only"),
--     especificamente para as poucas operacoes que a extensao precisa (ex.:
--     select/update pontual em `contatos` por `linkedin_normalizado`), com
--     row-level de escopo restrito — precisa ser desenhada com o usuario,
--     nao decidida sozinha aqui.
--
-- Ate essa decisao, este arquivo fica registrado e PRONTO, mas NAO deve ser
-- aplicado.
--
-- ============================================================================
-- Pre-requisito ja confirmado (diferente de quando o plano original foi
-- escrito): autenticacao Supabase Auth ja existe e ja e obrigatoria em toda
-- rota do app web (src/components/auth/RouteGuard.tsx redireciona para
-- /login sem sessao valida) — o pre-requisito da Fase 3 do plano
-- (docs/plano-rls-crm-simul8.md) esta satisfeito PARA O APP WEB. O unico
-- bloqueio remanescente e a extensao, acima.
--
-- Modelo de acesso: decisao de produto ja documentada em
-- src/lib/auth/AuthProvider.tsx — "empresa pequena, todo usuario autenticado
-- tem o mesmo acesso ao CRM" (sem RBAC). Esta migration reflete exatamente
-- essa decisao: qualquer usuario autenticado, qualquer operacao — nao
-- diferencia por papel.
-- ============================================================================

do $$
declare
  tabela text;
begin
  foreach tabela in array array[
    'empresas','contatos','interacoes','tarefas','oportunidades',
    'negocios','negocios_contatos','modelos_mensagem','config_listas',
    'responsaveis','tarefa_contatos','proxima_acao_empresa'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', 'open ' || tabela, tabela);
    execute format(
      'create policy %I on public.%I for all using (auth.uid() is not null) with check (auth.uid() is not null)',
      'authenticated only ' || tabela, tabela
    );
  end loop;
end $$;

-- historico_transicoes_status: a policy original já é "for all" (o escopo
-- real de só select/insert vem do GRANT da migration base, não da policy) —
-- preserva a mesma estrutura, só adiciona a exigência de autenticação.
drop policy if exists "open historico_transicoes_status select/insert" on public.historico_transicoes_status;
create policy "authenticated only historico_transicoes_status select/insert"
  on public.historico_transicoes_status for all using (auth.uid() is not null) with check (auth.uid() is not null);

-- ============================================================================
-- ROLLBACK — reverte para a policy aberta original (mesma lógica de loop)
-- ============================================================================
-- do $$
-- declare
--   tabela text;
-- begin
--   foreach tabela in array array[
--     'empresas','contatos','interacoes','tarefas','oportunidades',
--     'negocios','negocios_contatos','modelos_mensagem','config_listas',
--     'responsaveis','tarefa_contatos','proxima_acao_empresa'
--   ]
--   loop
--     execute format('drop policy if exists %I on public.%I', 'authenticated only ' || tabela, tabela);
--     execute format('create policy %I on public.%I for all using (true) with check (true)', 'open ' || tabela, tabela);
--   end loop;
-- end $$;
--
-- drop policy if exists "authenticated only historico_transicoes_status select/insert" on public.historico_transicoes_status;
-- create policy "open historico_transicoes_status select/insert" on public.historico_transicoes_status
--   for all using (true) with check (true);
