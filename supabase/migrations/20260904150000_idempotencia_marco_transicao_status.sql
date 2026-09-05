-- ============================================================================
-- Idempotência de MARCOS na cadência de abordagem — auditoria de fechamento
-- integral (2026-09-04). APLICADA ao banco vivo (confirmado por
-- `supabase migration list`).
--
-- SUPERSEDIDA em 2026-09-05 por
-- `20260905120000_consolidar_crm_transicao_status_contato.sql`, que mantém
-- toda a idempotência descrita abaixo e acrescenta a correção operacional
-- (`p_anula_transicao_id`) numa ASSINATURA ÚNICA de 9 argumentos. Duas
-- diferenças de comportamento na versão consolidada, documentadas lá:
--   1. o marco só conta como existente quando é EFETIVO (não é uma correção
--      nem foi corrigido) — a limitação que o parágrafo "COMPORTAMENTO"
--      abaixo registrava por não existir `anula_transicao_id` ainda;
--   2. uma linha de correção nunca é pulada pela idempotência.
-- Este arquivo permanece como registro histórico da migration aplicada; a
-- função viva hoje é a da consolidação.
--
-- PROBLEMA REAL, quantificado contra o banco vivo nesta auditoria: de 951
-- combinações únicas (contato, etapa da cadência), 47 têm mais de uma linha
-- em `historico_transicoes_status` para a MESMA etapa — "Convite enviado"
-- (34 contatos), "Conectado" (8), "Em nutrição" (4), "Em agendamento" (1).
-- Causa raiz: `crm_transicao_status_contato` (20260825220000, versão
-- atualmente vigente no banco vivo) insere uma linha nova em
-- `historico_transicoes_status` toda vez que `p_status_anterior IS DISTINCT
-- FROM p_status_novo`, sem nenhuma checagem de "esse marco já existe" —
-- então um contato que sai de "Conectado", regride para "Convite enviado" (
-- engano, correção manual, oscilação da extensão do LinkedIn) e volta a
-- "Conectado" grava DOIS marcos de "Conectado", mesmo sendo a MESMA primeira
-- chegada comercial. Maior origem: `extensao_linkedin` (806 das 1004 linhas
-- de cadência hoje) — oscilação de detecção de DOM é a fonte mais comum,
-- documentada desde a auditoria de 2026-09-02 (ver comentário de
-- `identificarReversoesDeEtapa`, src/lib/crm/indicadores.ts).
--
-- REGRA DE NEGÓCIO CONFIRMADA: "IDEMPOTÊNCIA ≠ BLOQUEAR STATUS" — o status
-- ATUAL do contato continua livre para mudar (CAS normal, sem restrição
-- nova). O que muda é só o HISTÓRICO: no máximo UM marco efetivo de
-- "primeira chegada" por (contato, etapa), para as 6 etapas da cadência
-- ativa (Convite enviado, Conectado, Em nutrição, Em agendamento, Agendado,
-- Em proposta) — nunca para "Não conectado"/"Perdido"/"Ganho" (fora da
-- cadência sequencial, "Perdido" em especial é um encerramento que PODE
-- legitimamente se repetir após reativação, sem ambiguidade nenhuma quanto a
-- "já vi esse marco").
--
-- ONDE implementar (Critical Triple Review desta auditoria): CRM web e
-- Profile Extension já convergem 100% para esta MESMA função RPC para toda
-- transição de status de contato existente (auditado nesta sessão, sem
-- bypass em nenhum dos dois lados) — implementar a checagem AQUI, uma única
-- vez, no ponto canônico compartilhado, é a única forma de cobrir os dois
-- caminhos ao mesmo tempo sem duplicar a regra em TypeScript E em JavaScript
-- (que já divergiram sozinhas no passado — ver linkedin-utils.js, réguas
-- espelhadas à mão). Fazer isso só no cliente (CRM ou extensão) NÃO seria
-- suficiente sob concorrência real (dois processos verificando "já existe?"
-- ao mesmo tempo, antes de qualquer um gravar, ainda duplicaria) — só dentro
-- da MESMA transação atômica que já faz o SELECT ... FOR UPDATE resolve a
-- corrida de verdade.
--
-- DEPENDÊNCIA CONHECIDA: esta migration parte da versão ATUALMENTE VIGENTE
-- no banco vivo (20260825220000 — 8 parâmetros, SEM `p_anula_transicao_id`).
-- A migration `20260901120000_correcao_transicao_status.sql` (que adiciona
-- `anula_transicao_id`/`p_anula_transicao_id`) continua CRIADA MAS NÃO
-- APLICADA — e permanece fora do escopo desta tarefa. Se/quando ela for
-- autorizada, será necessária uma migration de FUSÃO (nova `create or
-- replace`, terceira geração da função) que combine idempotência de marco +
-- correção explícita por `anula_transicao_id` — esta migration aqui,
-- isoladamente, NÃO usa/depende de `anula_transicao_id` (a coluna não existe
-- no banco vivo hoje), então é aplicável sozinha, sem pré-requisito.
--
-- COMPORTAMENTO: quando `p_status_novo` está entre as 6 etapas da cadência E
-- já existe uma linha de histórico com esse `status_novo` para o mesmo
-- `contato_id` (qualquer uma — não há `anula_transicao_id` ainda para
-- distinguir "efetivo" de "anulado" nesta versão), a função pula o INSERT em
-- `historico_transicoes_status` (mas o UPDATE de `contatos.status` acontece
-- normalmente, como sempre) — `historico_id` volta `null` no retorno JSON
-- nesse caso (contrato já opcional no lado TypeScript, `historico.ts` já usa
-- `?? null`).
--
-- ADITIVA/REVERSÍVEL: mesma função, mesma assinatura, mesmas colunas — só a
-- condição do INSERT muda. Nenhuma tabela alterada, nenhum dado real
-- escrito por esta migration, nenhuma RLS tocada. Rollback = `create or
-- replace` de volta para a versão de 20260825220000 (corpo completo abaixo).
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
  v_marco_ja_existe boolean := false;
  v_allowed text[] := array[
    'nome','empresa_id','cargo','area','senioridade','linkedin','email','telefone',
    'pais','idioma','prioridade','status','canal_principal','data_primeira_abordagem',
    'data_ultima_interacao','proximo_followup','responsavel_id','observacoes','tags',
    'fonte','canais_conversa','linkedin_normalizado','motivo_perda','perda_motivos',
    'verificacoes_convite','verificacao_convite_em','servicos_produtos'
  ];
  -- As 6 etapas da cadência ativa sujeitas a idempotência de marco — mesma
  -- lista de CADENCIA_ATIVA (src/lib/crm/indicadores.ts) MENOS "Não
  -- conectado" (população-base, sempre readquirível) — "Perdido"/"Ganho"
  -- nunca entram aqui de propósito (ver cabeçalho desta migration).
  v_etapas_com_marco_unico text[] := array[
    'Convite enviado', 'Conectado', 'Em nutrição', 'Em agendamento', 'Agendado', 'Em proposta'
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
    if p_status_novo = any(v_etapas_com_marco_unico) then
      -- Ainda dentro da MESMA transação que travou a linha do contato
      -- (`for update` acima) — nenhuma corrida possível entre "checar" e
      -- "inserir" para este contato específico, mesmo com CRM e extensão
      -- disputando a mesma transição quase simultaneamente.
      select exists (
        select 1 from historico_transicoes_status h
        where h.contato_id = p_contato_id
          and h.status_novo = p_status_novo
      ) into v_marco_ja_existe;
    end if;

    if v_marco_ja_existe then
      v_historico_id := null; -- marco já registrado antes — status muda, histórico não duplica
    else
      insert into historico_transicoes_status (
        contato_id, empresa_id, status_anterior, status_novo, responsavel_id, origem_alteracao, observacao
      ) values (
        p_contato_id, coalesce(p_empresa_id, v_new.empresa_id), p_status_anterior, p_status_novo,
        p_responsavel_id, p_origem_alteracao, p_observacao
      ) returning id into v_historico_id;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'contato', to_jsonb(v_new), 'historico_id', v_historico_id);
end;
$$;

comment on function public.crm_transicao_status_contato is
  'Atômico: UPDATE de contatos (patch restrito à allowlist) com CAS opcional em status + INSERT em historico_transicoes_status na mesma transação. IDEMPOTENTE por marco (2026-09-04): para as 6 etapas da cadência ativa, só grava UMA linha de histórico por (contato, etapa) — regressão/reentrada muda o status normalmente mas não duplica o marco de primeira chegada. SECURITY INVOKER.';

revoke all on function public.crm_transicao_status_contato from public;
grant execute on function public.crm_transicao_status_contato to authenticated;

-- ============================================================================
-- ROLLBACK — restaura exatamente a versão vigente antes desta migration
-- (20260825220000, sem idempotência de marco):
-- ============================================================================
-- create or replace function public.crm_transicao_status_contato(
--   p_contato_id uuid, p_patch jsonb, p_status_anterior text default null,
--   p_status_novo text default null, p_empresa_id uuid default null,
--   p_origem_alteracao text default 'manual', p_responsavel_id uuid default null,
--   p_observacao text default null
-- ) returns jsonb language plpgsql security invoker set search_path = public as $$
-- declare
--   v_old contatos; v_new contatos; v_key text; v_historico_id uuid;
--   v_allowed text[] := array[
--     'nome','empresa_id','cargo','area','senioridade','linkedin','email','telefone',
--     'pais','idioma','prioridade','status','canal_principal','data_primeira_abordagem',
--     'data_ultima_interacao','proximo_followup','responsavel_id','observacoes','tags',
--     'fonte','canais_conversa','linkedin_normalizado','motivo_perda','perda_motivos',
--     'verificacoes_convite','verificacao_convite_em','servicos_produtos'
--   ];
-- begin
--   if p_patch is not null then
--     for v_key in select jsonb_object_keys(p_patch) loop
--       if not (v_key = any(v_allowed)) then
--         raise exception 'Campo "%" não é permitido em crm_transicao_status_contato', v_key;
--       end if;
--     end loop;
--   end if;
--   select * into v_old from contatos where id = p_contato_id for update;
--   if not found then raise exception 'Contato % não encontrado', p_contato_id; end if;
--   if p_status_anterior is not null and v_old.status is distinct from p_status_anterior then
--     raise exception 'CONCORRENCIA: contato % já foi atualizado por outra ação — atualize a tela antes de tentar de novo.', p_contato_id;
--   end if;
--   v_new := jsonb_populate_record(v_old, coalesce(p_patch, '{}'::jsonb));
--   update contatos set
--     nome = v_new.nome, empresa_id = v_new.empresa_id, cargo = v_new.cargo, area = v_new.area,
--     senioridade = v_new.senioridade, linkedin = v_new.linkedin, email = v_new.email,
--     telefone = v_new.telefone, pais = v_new.pais, idioma = v_new.idioma,
--     prioridade = v_new.prioridade, status = v_new.status, canal_principal = v_new.canal_principal,
--     data_primeira_abordagem = v_new.data_primeira_abordagem, data_ultima_interacao = v_new.data_ultima_interacao,
--     proximo_followup = v_new.proximo_followup, responsavel_id = v_new.responsavel_id,
--     observacoes = v_new.observacoes, tags = v_new.tags, fonte = v_new.fonte,
--     canais_conversa = v_new.canais_conversa, linkedin_normalizado = v_new.linkedin_normalizado,
--     motivo_perda = v_new.motivo_perda, perda_motivos = v_new.perda_motivos,
--     verificacoes_convite = v_new.verificacoes_convite, verificacao_convite_em = v_new.verificacao_convite_em,
--     servicos_produtos = v_new.servicos_produtos
--   where id = p_contato_id returning * into v_new;
--   if p_status_novo is not null and p_status_anterior is distinct from p_status_novo then
--     insert into historico_transicoes_status (
--       contato_id, empresa_id, status_anterior, status_novo, responsavel_id, origem_alteracao, observacao
--     ) values (
--       p_contato_id, coalesce(p_empresa_id, v_new.empresa_id), p_status_anterior, p_status_novo,
--       p_responsavel_id, p_origem_alteracao, p_observacao
--     ) returning id into v_historico_id;
--   end if;
--   return jsonb_build_object('ok', true, 'contato', to_jsonb(v_new), 'historico_id', v_historico_id);
-- end; $$;
-- ============================================================================
