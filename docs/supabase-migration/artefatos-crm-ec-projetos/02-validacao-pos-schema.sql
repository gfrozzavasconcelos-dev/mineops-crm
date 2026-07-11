-- =====================================================================
-- VALIDAÇÃO PÓS-CRIAÇÃO DE SCHEMA — somente leitura, roda no destino
-- (biwzcyeziuggvnsvyyks) depois de aplicar 01-schema-completo.sql.
-- Confirma que as 10 tabelas, PKs, FKs, índices únicos, RLS e grants
-- ficaram exatamente como na origem, antes de importar dados.
-- =====================================================================
with tabelas_esperadas as (
  select unnest(array[
    'responsaveis','empresas','contatos','interacoes','tarefas',
    'oportunidades','modelos_mensagem','config_listas',
    'negocios','negocios_contatos'
  ]) as t
),
r01 as (
  select 1 as ordem, '01. tabela existe em public?' as secao,
    t || ': ' || case when to_regclass('public.' || t) is not null then 'SIM' else 'NAO' end as detalhe
  from tabelas_esperadas
),
r02 as (
  select 2, '02. RLS + policies', t || ': ' ||
    case when to_regclass('public.' || t) is null then 'TABELA NAO EXISTE' else (
      select case when c.relrowsecurity then 'RLS ON' else 'RLS OFF' end || ' | policies=' ||
        coalesce((select count(*)::text from pg_policy where polrelid = c.oid), '0')
      from pg_class c where c.oid = ('public.' || t)::regclass
    ) end
  from tabelas_esperadas
),
r03 as (
  select 3, '03. grants anon/authenticated', t || ': ' ||
    case when to_regclass('public.' || t) is null then 'TABELA NAO EXISTE' else format(
      'anon(s=%s,i=%s,u=%s,d=%s) auth(s=%s,i=%s,u=%s,d=%s)',
      has_table_privilege('anon','public.'||t,'SELECT'), has_table_privilege('anon','public.'||t,'INSERT'),
      has_table_privilege('anon','public.'||t,'UPDATE'), has_table_privilege('anon','public.'||t,'DELETE'),
      has_table_privilege('authenticated','public.'||t,'SELECT'), has_table_privilege('authenticated','public.'||t,'INSERT'),
      has_table_privilege('authenticated','public.'||t,'UPDATE'), has_table_privilege('authenticated','public.'||t,'DELETE')
    ) end
  from tabelas_esperadas
),
r04 as (
  select 4, '04. foreign keys', string_agg(
    conrelid::regclass::text || '.' || a.attname || ' -> ' || confrelid::regclass::text, ', '
  )
  from pg_constraint c
  join lateral unnest(c.conkey) as ck(attnum) on true
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = ck.attnum
  where c.contype = 'f' and c.connamespace = 'public'::regnamespace
),
r05 as (
  select 5, '05. indices unicos', string_agg(indexname, ', ')
  from pg_indexes
  where schemaname = 'public' and indexdef ilike '%unique%'
),
r06 as (
  select 6, '06. funcoes em public', string_agg(proname, ', ')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
),
r07 as (
  select 7, '07. triggers', string_agg(tgrelid::regclass::text || ':' || tgname, ', ')
  from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'public.%'
),
r08 as (
  select 8, '08. contagem por tabela (deve ser 0 antes de importar)', t || ': ' ||
    case when to_regclass('public.' || t) is null then 'TABELA NAO EXISTE'
      else (select reltuples::bigint::text from pg_class where oid = ('public.' || t)::regclass) end
  from tabelas_esperadas
),
r09 as (
  select 9, '09. seed ficticio (negocio piloto CBMM, se a condicao bateu)',
    coalesce((select 'presente: ' || string_agg(nome, ', ') from negocios where nome ilike '%ficticio%'), 'ausente (esperado se empresa CBMM nao existir ainda)')
)
select secao, detalhe from r01
union all select secao, detalhe from r02
union all select secao, detalhe from r03
union all select secao, detalhe from r04
union all select secao, detalhe from r05
union all select secao, detalhe from r06
union all select secao, detalhe from r07
union all select secao, detalhe from r08
union all select secao, detalhe from r09
order by 1;
