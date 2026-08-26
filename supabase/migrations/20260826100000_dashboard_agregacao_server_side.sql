-- ============================================================================
-- Agregação server-side dos KPIs do Dashboard — fecha o P1 "Dashboard carrega
-- tabelas inteiras e agrega no cliente" da auditoria Raio-X do MineOps CRM
-- (2026-08-26). Hoje o Dashboard faz 6 `fetchAllRows` (empresas, contatos
-- paginado em 4 blocos de 1000, tarefas, oportunidades, negocios,
-- historico_transicoes_status) só para somar/filtrar em JavaScript.
--
-- PRINCÍPIO DE DESENHO (nunca duplicar regra comercial em SQL): as duas
-- funções abaixo NUNCA decidem "quais status contam como X" — cada
-- classificação (ex.: "quais status contam como já abordado") continua
-- decidida 100% em TypeScript pelas funções reais de src/lib/crm/situacao.ts,
-- atividades.ts, altaPrioridade.ts, verificacoesAceite.ts. O cliente enumera o
-- domínio real de valores (via dashboard_valores_distintos, abaixo) e chama a
-- função central de negócio contra cada valor — o RESULTADO desse cálculo
-- (um array de strings) é o único parâmetro que a RPC recebe. A RPC só sabe
-- fazer `status = ANY($1)`; se a regra central mudar amanhã, o array mudará
-- sozinho e a RPC nunca precisa ser tocada. Ver
-- src/lib/crm/dashboardAgregacao.ts para onde os parâmetros são montados.
--
-- O QUE CONTINUA CLIENT-SIDE DE PROPÓSITO (não movido nesta migration):
-- "Convites enviados" e "Perdidos após agendamento" dependem de reconstruir a
-- SEQUÊNCIA de transições de cada contato a partir de
-- historico_transicoes_status (distinguindo "comprovado" de "inferido pela
-- posição no funil", ver agruparHistoricoPorContato/
-- filtrarContatosQueAlcancaramEtapa em indicadores.ts) — lógica posicional
-- real, não uma simples contagem por status. Portar isso para SQL duplicaria
-- uma regra genuinamente complexa com risco real de divergência silenciosa;
-- mantido client-side deliberadamente (mesma permissão explícita da tarefa:
-- "se não puder mover sem duplicar regra crítica, mantenha client-side").
-- Por isso `contatos` (só id,status) e `historico_transicoes_status`
-- continuam sendo buscados — mas nunca mais os OUTROS campos de contatos nem
-- as tabelas empresas/tarefas/oportunidades/negocios inteiras.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- RPC 1 — domínio real de valores distintos hoje em cada coluna de status/
-- etapa. Consulta desprezível (poucas dezenas de linhas no máximo — hoje: 9
-- valores distintos em contatos.status, 2 em empresas.status, 0 nas 3 tabelas
-- ainda vazias) — nunca a tabela inteira. Isso é o que permite ao cliente
-- classificar CADA VALOR REAL (inclusive legado, ex.: "Respondeu",
-- "Apresentação enviada", que já existem em produção fora da régua oficial)
-- sem precisar adivinhar uma lista fixa nem buscar as 3.945 linhas de
-- contatos só para descobrir quais status existem.
-- ----------------------------------------------------------------------------
create or replace function public.dashboard_valores_distintos()
returns jsonb
language sql
security invoker
set search_path = public
stable
as $$
  select jsonb_build_object(
    'status_contato', coalesce((select array_agg(distinct status) from contatos), '{}'::text[]),
    'status_tarefa', coalesce((select array_agg(distinct status) from tarefas), '{}'::text[]),
    'etapa_oportunidade', coalesce((select array_agg(distinct etapa) from oportunidades), '{}'::text[]),
    'status_negocio', coalesce((select array_agg(distinct status) from negocios), '{}'::text[]),
    'status_empresa', coalesce((select array_agg(distinct status) from empresas), '{}'::text[])
  );
$$;

comment on function public.dashboard_valores_distintos is
  'Valores distintos hoje em contatos.status/tarefas.status/oportunidades.etapa/negocios.status/empresas.status — consulta desprezível, nunca a tabela inteira. Usada pelo cliente para montar os parâmetros de dashboard_kpis_agregados sem hardcodar nem adivinhar régua de status (ver src/lib/crm/dashboardAgregacao.ts).';

revoke all on function public.dashboard_valores_distintos from public;
grant execute on function public.dashboard_valores_distintos to authenticated;

-- ----------------------------------------------------------------------------
-- RPC 2 — todos os KPIs "de contagem" do Dashboard numa única chamada.
-- Todo parâmetro *_status_*/*_etapa_* já vem PRONTO do cliente (resultado de
-- chamar a função central de negócio contra o domínio real de valores) — a
-- função abaixo nunca decide o que é "abordado"/"conectado"/"em
-- agendamento"/"aberta"/"ativa"/"alta prioridade"/"tem atividade", só conta.
-- ----------------------------------------------------------------------------
-- Assinatura anterior (mesma migration, ainda não usada por nenhum
-- call-site) usava p_status_familia_agendamento + 2 constantes — trocado por
-- um mapa status->teto (p_max_verificacoes_por_status) direto de
-- getMaxVerificacoesAceite(status), mais genérico e sem depender dos dois
-- valores hoje coincidirem (MAX_VERIFICACOES_ACEITE_AGENDAMENTO ==
-- MAX_VERIFICACOES_ACEITE_CONVITE == 2 hoje, mas nunca uma premissa segura).
drop function if exists public.dashboard_kpis_agregados(text[],text[],text[],text[],text[],text[],text[],int,int,text,text[],text[],text[],text[],text[],text[],text[],date);

create or replace function public.dashboard_kpis_agregados(
  p_status_ja_abordado text[],
  p_status_conectado_ou_abordado text[],
  p_status_em_agendamento text[],
  p_status_mensagem_ou_alem text[],
  p_status_contato_nao_encerrado text[],
  p_status_contato_com_atividade text[],
  p_max_verificacoes_por_status jsonb,
  p_fonte_prm text,
  p_etapas_oportunidade_fechadas text[],
  p_etapas_oportunidade_atividade text[],
  p_status_negocio_abertos text[],
  p_status_negocio_atividade text[],
  p_status_tarefa_nao_encerrado text[],
  p_status_tarefa_com_atividade text[],
  p_status_empresa_nao_encerrado text[],
  p_hoje date
) returns jsonb
language sql
security invoker
set search_path = public
stable
as $$
  with agg_contatos as (
    select
      count(*) as total_contatos,
      count(*) filter (where status = any(p_status_mensagem_ou_alem)) as mensagens_enviadas,
      count(*) filter (where status = any(p_status_em_agendamento)) as contatos_em_agendamento,
      count(*) filter (where fonte = p_fonte_prm) as leads_prm,
      count(*) filter (where prioridade = 'Alta' and status = any(p_status_contato_nao_encerrado)) as alta_prioridade_contatos,
      count(*) filter (
        where status = any(p_status_contato_com_atividade)
          and coalesce(verificacoes_convite, 0) < coalesce((p_max_verificacoes_por_status->>status)::int, 0)
          and proximo_followup = p_hoje
      ) as contatos_atividade_hoje,
      count(*) filter (
        where status = any(p_status_contato_com_atividade)
          and coalesce(verificacoes_convite, 0) < coalesce((p_max_verificacoes_por_status->>status)::int, 0)
          and proximo_followup < p_hoje
      ) as contatos_atividade_atrasadas,
      -- "Verificações sem aceite" (KpiSection "Cobertura e origem") — mesma
      -- régua de estaNaCategoriaEspecialVerificacao (verificacoesAceite.ts):
      -- contagem atual >= teto do status, MESMO mapa p_max_verificacoes_por_status.
      count(*) filter (
        where coalesce(verificacoes_convite, 0) >= coalesce((p_max_verificacoes_por_status->>status)::int, 2147483647)
      ) as verificacoes_sem_aceite
    from contatos
  ),
  agg_empresas as (
    select
      count(*) as total_empresas,
      count(*) filter (where mapeada is distinct from true) as empresas_nao_mapeadas,
      count(*) filter (where prioridade = 'Alta' and status = any(p_status_empresa_nao_encerrado)) as alta_prioridade_empresas
    from empresas
  ),
  agg_empresa_contato as (
    select
      count(*) filter (where total_contatos > 0 and qtd_abordado = 0) as empresas_sem_abordagem,
      count(*) filter (where total_contatos > 0 and qtd_conectado = 0) as empresas_sem_conexao,
      count(*) filter (where total_contatos > 0 and qtd_agendamento = 0) as empresas_sem_agendamento
    from (
      select
        e.id,
        count(c.id) as total_contatos,
        count(*) filter (where c.status = any(p_status_ja_abordado)) as qtd_abordado,
        count(*) filter (where c.status = any(p_status_conectado_ou_abordado)) as qtd_conectado,
        count(*) filter (where c.status = any(p_status_em_agendamento)) as qtd_agendamento
      from empresas e
      left join contatos c on c.empresa_id = e.id
      group by e.id
    ) por_empresa
  ),
  agg_tarefas as (
    select
      count(*) filter (where prioridade = 'Alta' and status = any(p_status_tarefa_nao_encerrado)) as alta_prioridade_tarefas,
      count(*) filter (where status = any(p_status_tarefa_com_atividade) and data_vencimento = p_hoje) as tarefas_atividade_hoje,
      count(*) filter (where status = any(p_status_tarefa_com_atividade) and data_vencimento < p_hoje) as tarefas_atividade_atrasadas
    from tarefas
  ),
  agg_oportunidades as (
    select
      count(*) filter (where etapa <> all(p_etapas_oportunidade_fechadas)) as oportunidades_abertas,
      count(*) filter (where etapa = any(p_etapas_oportunidade_atividade) and proximo_followup = p_hoje) as oportunidades_atividade_hoje,
      count(*) filter (where etapa = any(p_etapas_oportunidade_atividade) and proximo_followup < p_hoje) as oportunidades_atividade_atrasadas
    from oportunidades
  ),
  agg_negocios as (
    select
      count(*) filter (where status = any(p_status_negocio_abertos)) as negocios_ativos,
      count(*) filter (where status = any(p_status_negocio_atividade) and proximo_followup = p_hoje) as negocios_atividade_hoje,
      count(*) filter (where status = any(p_status_negocio_atividade) and proximo_followup < p_hoje) as negocios_atividade_atrasadas
    from negocios
  )
  select jsonb_build_object(
    'total_empresas', ae.total_empresas,
    'total_contatos', ac.total_contatos,
    'oportunidades_abertas', ao.oportunidades_abertas,
    'negocios_ativos', an.negocios_ativos,
    'mensagens_enviadas', ac.mensagens_enviadas,
    'contatos_em_agendamento', ac.contatos_em_agendamento,
    'leads_prm', ac.leads_prm,
    'verificacoes_sem_aceite', ac.verificacoes_sem_aceite,
    'empresas_sem_abordagem', aec.empresas_sem_abordagem,
    'empresas_sem_conexao', aec.empresas_sem_conexao,
    'empresas_sem_agendamento', aec.empresas_sem_agendamento,
    'empresas_nao_mapeadas', ae.empresas_nao_mapeadas,
    'alta_prioridade_contatos', ac.alta_prioridade_contatos,
    'alta_prioridade_empresas', ae.alta_prioridade_empresas,
    'alta_prioridade_tarefas', at.alta_prioridade_tarefas,
    'atividades_hoje', ac.contatos_atividade_hoje + at.tarefas_atividade_hoje + ao.oportunidades_atividade_hoje + an.negocios_atividade_hoje,
    'atividades_atrasadas', ac.contatos_atividade_atrasadas + at.tarefas_atividade_atrasadas + ao.oportunidades_atividade_atrasadas + an.negocios_atividade_atrasadas
  )
  from agg_contatos ac, agg_empresas ae, agg_empresa_contato aec, agg_tarefas at, agg_oportunidades ao, agg_negocios an;
$$;

comment on function public.dashboard_kpis_agregados is
  'Agregação server-side de todo KPI "de contagem" do Dashboard — substitui 5 fetchAllRows (empresas, tarefas, oportunidades, negocios + a maior parte do uso de contatos) por 1 chamada. Todo parâmetro *_status_*/*_etapa_* é o RESULTADO de já ter chamado a função central de negócio real (situacao.ts/atividades.ts/altaPrioridade.ts/verificacoesAceite.ts) contra o domínio real de valores — a função nunca decide nenhuma regra comercial, só conta. "Convites enviados" e "Perdidos após agendamento" ficam de fora de propósito (precisam da sequência real do histórico, não uma contagem por status) — continuam client-side.';

revoke all on function public.dashboard_kpis_agregados from public;
grant execute on function public.dashboard_kpis_agregados to authenticated;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- drop function if exists public.dashboard_kpis_agregados(text[],text[],text[],text[],text[],text[],text[],int,int,text,text[],text[],text[],text[],text[],text[],text[],date);
-- drop function if exists public.dashboard_valores_distintos();
-- ============================================================================
