-- ============================================================================
-- Corrige a classificação "atividade de hoje"/"atividade atrasada" da RPC
-- dashboard_kpis_agregados para respeitar o calendário comercial (auditoria
-- de 2026-08-30) — BUG REAL: na manhã de segunda-feira, o Dashboard mostrava
-- "Atividades atrasadas" que na verdade venceram/avançaram durante sábado ou
-- domingo. A RPC comparava `proximo_followup`/`data_vencimento` direto contra
-- `p_hoje` (`= p_hoje` para "hoje", `< p_hoje` para "atrasada") — uma
-- comparação NAIVE de calendário que nunca existiu na fonte central
-- (classificarDataPrevista, src/lib/crm/atividades.ts), onde sábado/domingo
-- NUNCA contam como atraso desde 2026-08-21 (decisão já vigente e testada em
-- todo o resto do CRM — Central de Atividades, /contatos, /leads).
--
-- PRINCÍPIO DE DESENHO (igual à migration anterior, nunca duplicar regra em
-- SQL): esta função continua sem decidir NENHUMA regra comercial sozinha. O
-- ÚNICO acréscimo é `p_vencido_ate date` — o limite "dia útil anterior a
-- hoje" já calculado em TypeScript por `diaUtilAnterior(hoje)`
-- (atividades.ts, a MESMA função que getIntervaloFollowupPreset("vencido")
-- usa para /contatos/leads) e passado pronto, exatamente como todo outro
-- parâmetro *_status_*/*_etapa_*. A RPC não sabe o que é "dia útil" — só
-- compara contra o limite que já veio calculado; se a régua de fim de semana
-- mudar amanhã, só diaUtilAnterior precisa mudar.
--
-- Nova semântica das 4 comparações (contatos/tarefas/oportunidades/negocios,
-- mesma fórmula nas 4): "hoje" = `data > p_vencido_ate AND data <= p_hoje`
-- (cobre sábado/domingo/segunda quando p_hoje é segunda); "atrasada" =
-- `data <= p_vencido_ate` (nunca conta sábado/domingo como atraso extra).
-- Equivalência provada em src/lib/crm/dashboardAgregacao.test.ts
-- (cross-check linha a linha contra classificarDataPrevista).
--
-- NÃO APLICADA — preparada para revisão/autorização explícita (gate de
-- migration/schema de CLAUDE.md). Ver relatório da tarefa de 2026-08-30 para
-- o pedido de autorização.
-- ============================================================================

drop function if exists public.dashboard_kpis_agregados(text[],text[],text[],text[],text[],text[],jsonb,text,text[],text[],text[],text[],text[],text[],text[],date);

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
  p_hoje date,
  -- diaUtilAnterior(p_hoje) — ver atividades.ts. Nunca calculado aqui.
  p_vencido_ate date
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
          and proximo_followup > p_vencido_ate and proximo_followup <= p_hoje
      ) as contatos_atividade_hoje,
      count(*) filter (
        where status = any(p_status_contato_com_atividade)
          and coalesce(verificacoes_convite, 0) < coalesce((p_max_verificacoes_por_status->>status)::int, 0)
          and proximo_followup <= p_vencido_ate
      ) as contatos_atividade_atrasadas,
      -- "Verificações sem aceite" (KpiSection "Cobertura e origem") — mesma
      -- régua de estaNaCategoriaEspecialVerificacao (verificacoesAceite.ts):
      -- contagem atual >= teto do status, MESMO mapa p_max_verificacoes_por_status.
      -- Nunca dependeu de data — não é afetada por esta correção.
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
      count(*) filter (where status = any(p_status_tarefa_com_atividade) and data_vencimento > p_vencido_ate and data_vencimento <= p_hoje) as tarefas_atividade_hoje,
      count(*) filter (where status = any(p_status_tarefa_com_atividade) and data_vencimento <= p_vencido_ate) as tarefas_atividade_atrasadas
    from tarefas
  ),
  agg_oportunidades as (
    select
      count(*) filter (where etapa <> all(p_etapas_oportunidade_fechadas)) as oportunidades_abertas,
      count(*) filter (where etapa = any(p_etapas_oportunidade_atividade) and proximo_followup > p_vencido_ate and proximo_followup <= p_hoje) as oportunidades_atividade_hoje,
      count(*) filter (where etapa = any(p_etapas_oportunidade_atividade) and proximo_followup <= p_vencido_ate) as oportunidades_atividade_atrasadas
    from oportunidades
  ),
  agg_negocios as (
    select
      count(*) filter (where status = any(p_status_negocio_abertos)) as negocios_ativos,
      count(*) filter (where status = any(p_status_negocio_atividade) and proximo_followup > p_vencido_ate and proximo_followup <= p_hoje) as negocios_atividade_hoje,
      count(*) filter (where status = any(p_status_negocio_atividade) and proximo_followup <= p_vencido_ate) as negocios_atividade_atrasadas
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
  'Agregação server-side de todo KPI "de contagem" do Dashboard. "Hoje"/"atrasada" respeitam o calendário comercial (sábado/domingo pausam a cadência, ver diaUtilAnterior em atividades.ts) via o parâmetro p_vencido_ate, calculado em TypeScript — a função nunca decide essa regra sozinha, só filtra pelo limite que já veio pronto (mesmo princípio de todo outro parâmetro *_status_*/*_etapa_*). "Convites enviados" e "Perdidos após agendamento" ficam de fora de propósito (precisam da sequência real do histórico) — continuam client-side.';

revoke all on function public.dashboard_kpis_agregados from public;
grant execute on function public.dashboard_kpis_agregados to authenticated;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- drop function if exists public.dashboard_kpis_agregados(text[],text[],text[],text[],text[],text[],jsonb,text,text[],text[],text[],text[],text[],text[],text[],date,date);
-- (reaplicar a assinatura anterior, sem p_vencido_ate, executando de novo o
-- create or replace de supabase/migrations/20260826100000_dashboard_agregacao_server_side.sql)
-- ============================================================================
