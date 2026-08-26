-- ============================================================================
-- Remove tarefas.contato_id (coluna + FK + índice) — fecha o P2 "tarefas.
-- contato_id é coluna/FK/índice comprovadamente mortos" da auditoria Raio-X
-- do MineOps CRM (2026-08-26).
--
-- REVALIDAÇÃO FEITA NESTA MESMA TAREFA antes de aplicar: grep repo-wide
-- confirma zero uso real da coluna — as 3 ocorrências de "tarefas.contato_id"
-- em `src/` são comentários documentando o abandono (useAtividadesData.ts:142,
-- tarefas.tsx:69, contatos/$id.tsx:213), nenhum `.select()`/`.insert()`/
-- `.update()` a referencia, e nenhum `select("*")` sobre `tarefas` existe
-- (todo select é de colunas explícitas). O vínculo real é a tabela N:N
-- `tarefa_contatos`, migrada em 20260712150000_tarefa_contatos.sql.
--
-- ÚNICO consumidor real encontrado: a RPC `crm_transicao_tarefa`
-- (20260825240000_historico_transicoes_tarefa.sql, desta mesma sessão de
-- auditorias) incluía `contato_id` na allowlist/UPDATE por reflexo — nunca
-- efetivamente usada por nenhum call-site (TypeScript nunca envia essa
-- chave no patch), mas precisa ser corrigida ANTES do DROP COLUMN abaixo,
-- senão a função ficaria referenciando uma coluna inexistente.
-- ============================================================================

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
    'titulo','tipo','empresa_id','data_vencimento','prioridade',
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
    titulo = v_new.titulo, tipo = v_new.tipo,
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
  'Atômico: UPDATE de tarefas (patch arbitrário, restrito à allowlist de colunas graváveis) com CAS opcional independente em status e em data_vencimento + INSERT em historico_transicoes_tarefa (só quando status OU data_vencimento mudam de fato) na mesma transação. Cobre diálogo geral de edição, toggle concluir/reabrir e reagendar +1 dia. SECURITY INVOKER. `contato_id` removido do patch em 2026-08-26 (coluna dropada — vínculo real é tarefa_contatos, N:N).';

revoke all on function public.crm_transicao_tarefa from public;
grant execute on function public.crm_transicao_tarefa to authenticated;

-- ---------------------------------------------------------------------------
-- Agora sim, a coluna morta em si — FK e índice dropados junto (nenhum dos
-- dois sobrevive sem a coluna, mas explícitos aqui por clareza/auditoria).
-- ---------------------------------------------------------------------------
drop index if exists public.tarefas_contato_id_idx;
alter table public.tarefas drop constraint if exists tarefas_contato_id_fkey;
alter table public.tarefas drop column if exists contato_id;

-- ============================================================================
-- ROLLBACK (a coluna nunca teve dado real — 0 linhas em tarefas desde que a
-- tabela existe nesta auditoria; um rollback não perde histórico algum)
-- ============================================================================
-- alter table public.tarefas add column contato_id uuid references public.contatos(id) on delete set null;
-- create index tarefas_contato_id_idx on public.tarefas using btree (contato_id);
-- (crm_transicao_tarefa voltaria a incluir 'contato_id' na allowlist/UPDATE manualmente)
-- ============================================================================
