-- ============================================================================
-- APLICADA EM PRODUCAO. Este cabecalho dizia "NAO APLICADA ainda neste
-- arquivo" e estava DESATUALIZADO — corrigido em 2026-08-04 (somente
-- comentario; nenhuma alteracao de SQL, de banco ou de RLS nesta correcao).
--
-- Confirmacao registrada em docs/claude/current-state.md (secao "RLS ESTA
-- APLICADA em producao", 2026-08-03), verificada ao vivo via REST: uma consulta
-- com apenas a chave publicavel/anon responde HTTP 200 com corpo vazio (`[]`)
-- em contatos/empresas/responsaveis — ou seja, a policy esta filtrando as
-- linhas, que e o comportamento esperado de RLS ativa.
--
-- Ler so este arquivo levava a concluir exatamente o contrario do real, com
-- risco de alguem tentar "aplicar" de novo ou assumir que o banco esta aberto.
-- Ver docs/plano-rls-crm-simul8.md (Secao 9) para o historico da proposta —
-- este arquivo e a versao atualizada para o schema atual (13 tabelas, nao as
-- 10 do plano original).
--
-- ============================================================================
-- BLOQUEIO ORIGINAL — RESOLVIDO
-- ============================================================================
-- A extensao "LinkedIn Profile Extension" (Chrome) falava com este mesmo
-- Supabase usando SOMENTE a chave publicavel (anon), sem nenhum login/sessao
-- Supabase Auth propria — aplicar esta migration quebraria a extensao
-- imediatamente. Resolvido nesta mesma correcao: a extensao agora implementa
-- login/logout via Supabase Auth (mesma conta do CRM web), guarda a sessao
-- em chrome.storage.local (nunca a senha), renova o access_token
-- automaticamente e usa esse token — nunca mais a anon key — como
-- Authorization em toda chamada de dados (ver
-- "LinkedIn Profile Extension/background.js": getValidAccessToken(),
-- supabaseRequest()). Sem sessao valida, a extensao nao tenta nenhuma
-- chamada (AUTH_REQUIRED local, nunca fallback anonimo).
--
-- ============================================================================
-- Pre-requisitos confirmados
-- ============================================================================
-- - App web: autenticacao Supabase Auth obrigatoria em toda rota
--   (src/components/auth/RouteGuard.tsx redireciona para /login sem sessao
--   valida).
-- - Extensao: autenticacao Supabase Auth propria implementada (acima) —
--   testada com typecheck, test:crm, test:linkedin-extension (todos verdes)
--   antes desta migration ser aplicada.
--
-- Modelo de acesso: decisao de produto ja documentada em
-- src/lib/auth/AuthProvider.tsx — "empresa pequena, todo usuario autenticado
-- tem o mesmo acesso ao CRM" (sem RBAC). Esta migration reflete exatamente
-- essa decisao: qualquer usuario autenticado, qualquer operacao (SELECT/
-- INSERT/UPDATE/DELETE, via FOR ALL) — nao diferencia por papel. `anon` fica
-- sem nenhum acesso; `authenticated` mantem o acesso atual da equipe;
-- `service_role` continua fora do frontend/extensao (nao alterado aqui).
-- ============================================================================

-- Mapa tabela -> nome REAL da policy aberta original (revisão desta etapa:
-- `'open ' || tabela` não bate para `modelos_mensagem` e `config_listas` —
-- as duas foram criadas com o nome curto "open modelos"/"open config" em
-- 20260706225833_*.sql, não "open modelos_mensagem"/"open config_listas".
-- Um `drop policy if exists` com o nome errado não falha (é `if exists`),
-- só não dropa nada — a policy antiga `using (true)` sobreviveria e, como
-- toda policy é PERMISSIVE por padrão (combinadas por OR), continuaria
-- liberando acesso anônimo a essas duas tabelas mesmo com a policy nova
-- criada ao lado. Conferido contra o nome real de cada `CREATE POLICY` em
-- todas as migrations (nenhuma tabela tem mais de uma policy hoje).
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
    execute format(
      'create policy %I on public.%I for all using (auth.uid() is not null) with check (auth.uid() is not null)',
      'authenticated only ' || rec.tabela, rec.tabela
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
--   rec record;
-- begin
--   for rec in
--     select * from (values
--       ('empresas', 'open empresas'),
--       ('contatos', 'open contatos'),
--       ('interacoes', 'open interacoes'),
--       ('tarefas', 'open tarefas'),
--       ('oportunidades', 'open oportunidades'),
--       ('negocios', 'open negocios'),
--       ('negocios_contatos', 'open negocios_contatos'),
--       ('modelos_mensagem', 'open modelos'),
--       ('config_listas', 'open config'),
--       ('responsaveis', 'open responsaveis'),
--       ('tarefa_contatos', 'open tarefa_contatos'),
--       ('proxima_acao_empresa', 'open proxima_acao_empresa')
--     ) as t(tabela, policy_antiga)
--   loop
--     execute format('drop policy if exists %I on public.%I', 'authenticated only ' || rec.tabela, rec.tabela);
--     execute format('create policy %I on public.%I for all using (true) with check (true)', rec.policy_antiga, rec.tabela);
--   end loop;
-- end $$;
--
-- drop policy if exists "authenticated only historico_transicoes_status select/insert" on public.historico_transicoes_status;
-- create policy "open historico_transicoes_status select/insert" on public.historico_transicoes_status
--   for all using (true) with check (true);
