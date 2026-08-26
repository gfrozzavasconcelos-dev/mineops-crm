-- ============================================================================
-- RPC atômica para transição de status de Contato — peça deliberadamente
-- deixada de fora de 20260825200000_historico_operacional_atomico.sql: o
-- patch associado a uma transição de status é VARIÁVEL por chamador
-- (motivo_perda/perda_motivos, reset de verificacoes_convite, todo o
-- formulário de edição geral em contatos/index.tsx:saveMut, que envia
-- praticamente qualquer campo do contato junto com `status`), diferente das
-- 4 funções anteriores (patch fixo e conhecido). Confirmado por auditoria
-- global de TODOS os call-sites reais de atualizarContatoComTransicaoStatus
-- (historico.ts) nesta sessão, com acesso de leitura ao banco vivo.
--
-- DESIGN — por que jsonb_populate_record em vez de UPDATE dinâmico via
-- EXECUTE/format(): evita concatenação de SQL a partir de entrada do
-- cliente (mesmo com allowlist, `EXECUTE format(...)` é uma superfície maior
-- que precisa ser auditada toda vez que uma coluna nova for adicionada).
-- `jsonb_populate_record(linha_atual, patch)` já resolve corretamente:
--   - coerção de tipo por coluna (int, date, timestamptz, text[] a partir de
--     array JSON) — o mesmo comportamento que o PostgREST já faz hoje num
--     UPDATE comum, então não muda o contrato que o frontend já depende;
--   - chaves AUSENTES no patch preservam o valor atual da coluna (nunca
--     zera um campo que o chamador não mencionou);
--   - chaves com valor `null` explícito realmente limpam a coluna (mesma
--     semântica de um `.update({campo: null})` via PostgREST hoje).
-- A allowlist de chaves aceitas (v_allowed) é a MESMA lista de colunas já
-- graváveis por qualquer patch de contato hoje (exclui só id/created_at/
-- updated_at [trigger trg_contatos_updated] e as 2 colunas GERADAS
-- linkedin_chave/nome_normalizado, confirmadas via information_schema.columns
-- nesta auditoria) — não é uma nova superfície de escrita, só torna atômica
-- a MESMA escrita que já era possível via UPDATE direto.
--
-- CAS + HISTÓRICO: quando p_status_anterior/p_status_novo são informados
-- (mesmo sinal que `transicao` presente/ausente no lado TypeScript), o
-- SELECT ... FOR UPDATE trava a linha, valida o status esperado, e só então
-- a mesma transação aplica o UPDATE e insere em historico_transicoes_status
-- — falha em qualquer etapa desfaz tudo (nenhuma exceção é capturada aqui,
-- ao contrário das 4 funções anteriores, que tratam unique_violation de
-- idempotency_key; este fluxo não tem idempotency_key porque
-- historico_transicoes_status nunca teve essa proteção e o call-site typescript
-- já usa `disabled={salvandoCampo.has(...)}` como guarda de UI — mesma
-- superfície de proteção que o código já tinha).
--
-- SECURITY INVOKER — mesma razão das 4 funções anteriores (RLS já fechada,
-- sem RBAC no produto).
-- ============================================================================

create or replace function public.crm_transicao_status_contato(
  p_contato_id uuid,
  p_patch jsonb,
  p_status_anterior text default null,
  p_status_novo text default null,
  p_empresa_id uuid default null,
  p_origem_alteracao text default 'manual',
  p_responsavel_id uuid default null,
  p_observacao text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_old contatos;
  v_new contatos;
  v_key text;
  v_historico_id uuid;
  v_allowed text[] := array[
    'nome','empresa_id','cargo','area','senioridade','linkedin','email','telefone',
    'pais','idioma','prioridade','status','canal_principal','data_primeira_abordagem',
    'data_ultima_interacao','proximo_followup','responsavel_id','observacoes','tags',
    'fonte','canais_conversa','linkedin_normalizado','motivo_perda','perda_motivos',
    'verificacoes_convite','verificacao_convite_em','servicos_produtos'
  ];
begin
  if p_patch is not null then
    for v_key in select jsonb_object_keys(p_patch) loop
      if not (v_key = any(v_allowed)) then
        raise exception 'Campo "%" não é permitido em crm_transicao_status_contato (id/created_at/updated_at/colunas geradas nunca são graváveis por aqui)', v_key;
      end if;
    end loop;
  end if;

  select * into v_old from contatos where id = p_contato_id for update;
  if not found then
    raise exception 'Contato % não encontrado', p_contato_id;
  end if;

  if p_status_anterior is not null and v_old.status is distinct from p_status_anterior then
    raise exception 'CONCORRENCIA: contato % já foi atualizado por outra ação — atualize a tela antes de tentar de novo.', p_contato_id;
  end if;

  v_new := jsonb_populate_record(v_old, coalesce(p_patch, '{}'::jsonb));

  update contatos set
    nome = v_new.nome, empresa_id = v_new.empresa_id, cargo = v_new.cargo, area = v_new.area,
    senioridade = v_new.senioridade, linkedin = v_new.linkedin, email = v_new.email,
    telefone = v_new.telefone, pais = v_new.pais, idioma = v_new.idioma,
    prioridade = v_new.prioridade, status = v_new.status, canal_principal = v_new.canal_principal,
    data_primeira_abordagem = v_new.data_primeira_abordagem, data_ultima_interacao = v_new.data_ultima_interacao,
    proximo_followup = v_new.proximo_followup, responsavel_id = v_new.responsavel_id,
    observacoes = v_new.observacoes, tags = v_new.tags, fonte = v_new.fonte,
    canais_conversa = v_new.canais_conversa, linkedin_normalizado = v_new.linkedin_normalizado,
    motivo_perda = v_new.motivo_perda, perda_motivos = v_new.perda_motivos,
    verificacoes_convite = v_new.verificacoes_convite, verificacao_convite_em = v_new.verificacao_convite_em,
    servicos_produtos = v_new.servicos_produtos
  where id = p_contato_id
  returning * into v_new;

  if p_status_novo is not null and p_status_anterior is distinct from p_status_novo then
    insert into historico_transicoes_status (
      contato_id, empresa_id, status_anterior, status_novo, responsavel_id, origem_alteracao, observacao
    ) values (
      p_contato_id, coalesce(p_empresa_id, v_new.empresa_id), p_status_anterior, p_status_novo,
      p_responsavel_id, p_origem_alteracao, p_observacao
    ) returning id into v_historico_id;
  end if;

  return jsonb_build_object('ok', true, 'contato', to_jsonb(v_new), 'historico_id', v_historico_id);
end;
$$;

comment on function public.crm_transicao_status_contato is
  'Atômico: UPDATE de contatos (patch arbitrário, mas restrito à allowlist de colunas já graváveis hoje) com CAS opcional em status + INSERT em historico_transicoes_status na mesma transação. Substitui atualizarContatoComTransicaoStatus (historico.ts) nos call-sites migrados. SECURITY INVOKER.';

revoke all on function public.crm_transicao_status_contato from public;
grant execute on function public.crm_transicao_status_contato to authenticated;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- drop function if exists public.crm_transicao_status_contato(uuid, jsonb, text, text, uuid, text, uuid, text);
-- ============================================================================
