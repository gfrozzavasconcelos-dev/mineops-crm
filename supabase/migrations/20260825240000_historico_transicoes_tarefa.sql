-- ============================================================================
-- Histórico operacional de Tarefa — última peça pendente do fechamento de
-- 2026-08-25 (3ª auditoria desta mesma tarefa). Achado real (agente de
-- auditoria dedicado, confirmado por leitura de código): `tarefas` é
-- funcionalidade ATIVA de primeira classe (11 pontos de escrita, 2 rotas
-- próprias, linha de primeira classe em /atividades, alimenta 2 KPIs do
-- Dashboard) e nunca teve NENHUM mecanismo de histórico — toda troca de
-- status (conclusão/reabertura) e todo reagendamento de prazo eram um
-- .update() direto, sem CAS e sem rastro, exatamente a mesma classe de gap
-- já fechada para Contato/Oportunidade/Negócio nesta mesma tarefa.
--
-- `tarefas` confirmada com 0 linhas em produção nesta auditoria (2026-08-25)
-- — mesmo raciocínio de risco-zero das migrations anteriores desta tarefa.
--
-- DESIGN — tabela própria (nunca compartilhada com historico_transicoes_
-- status/oportunidade/negocio: Tarefa é uma 4ª entidade distinta, mesmo
-- princípio de "nunca um FK polimórfico" já aplicado às 3 anteriores.
--
-- Uma ÚNICA RPC (crm_transicao_tarefa) cobre todo writer real de tarefas.status
-- ou tarefas.data_vencimento (diálogo geral de edição, toggle concluir/
-- reabrir, reagendar +1 dia, edição inline de campo) — mesmo padrão
-- jsonb_populate_record + allowlist de crm_transicao_status_contato
-- (20260825220000): o patch por chamador é variável (toggle manda só
-- status+concluida_em; o diálogo geral pode mandar título/tipo/prioridade/
-- responsável junto), então uma função de patch fixo não cobre todos os
-- call-sites reais. CAS independente em status E em data_vencimento (cada
-- um só aplicado quando o chamador informa o valor "anterior" esperado —
-- mesma convenção de p_status_anterior nas RPCs já existentes: omitir o
-- parâmetro = não checar aquele campo) — cobre tanto uma transição de
-- status quanto um reagendamento de prazo, inclusive quando os dois
-- acontecem juntos (ex.: reabrir uma tarefa e adiar o vencimento no mesmo
-- salvamento do diálogo geral).
--
-- SECURITY INVOKER — mesma razão de todas as funções anteriores desta
-- tarefa (RLS já fechada em produção, sem RBAC no produto).
-- ============================================================================

create table if not exists public.historico_transicoes_tarefa (
  id uuid primary key default gen_random_uuid(),
  tarefa_id uuid not null references public.tarefas(id) on delete cascade,
  empresa_id uuid references public.empresas(id) on delete set null,
  status_anterior text,
  status_novo text,
  data_vencimento_anterior date,
  data_vencimento_nova date,
  responsavel_id uuid references public.responsaveis(id) on delete set null,
  origem_alteracao text not null default 'manual',
  observacao text,
  created_at timestamptz not null default now()
);

create index if not exists historico_transicoes_tarefa_tarefa_idx
  on public.historico_transicoes_tarefa(tarefa_id, created_at desc);
create index if not exists historico_transicoes_tarefa_empresa_idx
  on public.historico_transicoes_tarefa(empresa_id, created_at desc);
create index if not exists historico_transicoes_tarefa_data_idx
  on public.historico_transicoes_tarefa(created_at desc);

grant select, insert on public.historico_transicoes_tarefa to authenticated;
grant all on public.historico_transicoes_tarefa to service_role;
alter table public.historico_transicoes_tarefa enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'historico_transicoes_tarefa' and policyname = 'authenticated only historico_transicoes_tarefa'
  ) then
    create policy "authenticated only historico_transicoes_tarefa" on public.historico_transicoes_tarefa
      for all using (auth.uid() is not null) with check (auth.uid() is not null);
  end if;
end $$;

comment on table public.historico_transicoes_tarefa is
  'Trilha de auditoria só-acréscimo de tarefas.status e tarefas.data_vencimento (mesma semântica de historico_transicoes_status/oportunidade/negocio, escopada a Tarefa). Uma linha é gravada quando status OU data_vencimento mudam de fato (nunca em edição de campo que não afeta nenhum dos dois).';

create or replace function public.crm_transicao_tarefa(
  p_tarefa_id uuid,
  p_patch jsonb,
  p_status_anterior text default null,
  p_status_novo text default null,
  p_data_vencimento_anterior date default null,
  p_data_vencimento_nova date default null,
  p_empresa_id uuid default null,
  p_responsavel_id uuid default null,
  p_origem_alteracao text default 'manual',
  p_observacao text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_old tarefas;
  v_new tarefas;
  v_key text;
  v_historico_id uuid;
  v_allowed text[] := array[
    'titulo','tipo','contato_id','empresa_id','data_vencimento','prioridade',
    'status','responsavel_id','observacoes','concluida_em'
  ];
begin
  if p_patch is not null then
    for v_key in select jsonb_object_keys(p_patch) loop
      if not (v_key = any(v_allowed)) then
        raise exception 'Campo "%" não é permitido em crm_transicao_tarefa (id/created_at/updated_at nunca são graváveis por aqui)', v_key;
      end if;
    end loop;
  end if;

  select * into v_old from tarefas where id = p_tarefa_id for update;
  if not found then
    raise exception 'Tarefa % não encontrada', p_tarefa_id;
  end if;

  if p_status_anterior is not null and v_old.status is distinct from p_status_anterior then
    raise exception 'CONCORRENCIA: tarefa % já foi atualizada por outra ação — atualize a tela antes de tentar de novo.', p_tarefa_id;
  end if;
  if p_data_vencimento_anterior is not null and v_old.data_vencimento is distinct from p_data_vencimento_anterior then
    raise exception 'CONCORRENCIA: tarefa % já foi atualizada por outra ação — atualize a tela antes de tentar de novo.', p_tarefa_id;
  end if;

  v_new := jsonb_populate_record(v_old, coalesce(p_patch, '{}'::jsonb));

  update tarefas set
    titulo = v_new.titulo, tipo = v_new.tipo, contato_id = v_new.contato_id,
    empresa_id = v_new.empresa_id, data_vencimento = v_new.data_vencimento,
    prioridade = v_new.prioridade, status = v_new.status, responsavel_id = v_new.responsavel_id,
    observacoes = v_new.observacoes, concluida_em = v_new.concluida_em
  where id = p_tarefa_id
  returning * into v_new;

  if (p_status_novo is not null and p_status_anterior is distinct from p_status_novo)
     or (p_data_vencimento_nova is not null and p_data_vencimento_anterior is distinct from p_data_vencimento_nova) then
    insert into historico_transicoes_tarefa (
      tarefa_id, empresa_id, status_anterior, status_novo,
      data_vencimento_anterior, data_vencimento_nova,
      responsavel_id, origem_alteracao, observacao
    ) values (
      p_tarefa_id, coalesce(p_empresa_id, v_new.empresa_id), p_status_anterior, p_status_novo,
      p_data_vencimento_anterior, p_data_vencimento_nova,
      p_responsavel_id, p_origem_alteracao, p_observacao
    ) returning id into v_historico_id;
  end if;

  return jsonb_build_object('ok', true, 'tarefa', to_jsonb(v_new), 'historico_id', v_historico_id);
end;
$$;

comment on function public.crm_transicao_tarefa is
  'Atômico: UPDATE de tarefas (patch arbitrário, restrito à allowlist de colunas graváveis) com CAS opcional independente em status e em data_vencimento + INSERT em historico_transicoes_tarefa (só quando status OU data_vencimento mudam de fato) na mesma transação. Cobre diálogo geral de edição, toggle concluir/reabrir e reagendar +1 dia. SECURITY INVOKER.';

revoke all on function public.crm_transicao_tarefa from public;
grant execute on function public.crm_transicao_tarefa to authenticated;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- drop function if exists public.crm_transicao_tarefa(uuid, jsonb, text, text, date, date, uuid, uuid, text, text);
-- drop table if exists public.historico_transicoes_tarefa;
-- ============================================================================
