-- ============================================================================
-- CONSOLIDAÇÃO de `crm_transicao_status_contato` — UMA assinatura canônica
-- (auditoria de fechamento técnico integral, 2026-09-05).
--
-- ---------------------------------------------------------------------------
-- O PROBLEMA QUE ESTA MIGRATION RESOLVE
-- ---------------------------------------------------------------------------
-- Existiam DUAS gerações divergentes da mesma função, uma aplicada e uma não:
--
--   20260825220000 (aplicada)  -> 8 args. CAS + FOR UPDATE + allowlist.
--   20260904150000 (aplicada)  -> 8 args. Acrescenta IDEMPOTÊNCIA DE MARCO.
--   20260901120000 (NUNCA aplicada) -> 9 args (+ p_anula_transicao_id).
--                                 Acrescenta CORREÇÃO OPERACIONAL, mas foi
--                                 escrita ANTES da idempotência e portanto
--                                 NÃO a contém.
--
-- Estado do banco vivo confirmado nesta auditoria (pg_proc): 1 função, 8
-- args, COM idempotência (`v_etapas_com_marco_unico` presente no corpo);
-- coluna `anula_transicao_id` inexistente; `crm_marcar_transicao_como_corretiva`
-- inexistente.
--
-- A ARMADILHA: `create or replace function` NÃO substitui uma função com
-- número diferente de argumentos — cria uma SOBRECARGA. Se 20260901120000
-- fosse aplicada agora, o banco ficaria com as duas (8 e 9 args), ambas com
-- default em todo parâmetro a partir do 3º. Uma chamada nomeada do PostgREST
-- com 6-8 parâmetros passaria a casar com AS DUAS -> `PGRST203`/
-- "function is not unique". E, pior que o erro, o caminho silencioso: a
-- versão de 9 args sobrescreveria o comportamento idempotente, e todo
-- oscilação de status da extensão do LinkedIn voltaria a duplicar marco no
-- funil sem ninguém perceber.
--
-- ---------------------------------------------------------------------------
-- O QUE ESTA MIGRATION FAZ
-- ---------------------------------------------------------------------------
-- 1. DROPA explicitamente as duas assinaturas possíveis (8 e 9 args) — é a
--    única forma de garantir que não sobre sobrecarga nenhuma.
-- 2. Cria o suporte de esquema da correção operacional (coluna
--    `anula_transicao_id` + check + índice parcial), de forma idempotente.
-- 3. Cria UMA função canônica de 9 argumentos que reúne TODOS os
--    comportamentos válidos das três gerações:
--      - allowlist de colunas graváveis  (20260825220000)
--      - SELECT ... FOR UPDATE + CAS      (20260825220000)
--      - atomicidade UPDATE + histórico   (20260825220000)
--      - idempotência de marco da cadência (20260904150000)
--      - correção operacional explícita    (20260901120000)
-- 4. Cria `crm_marcar_transicao_como_corretiva` (correção retroativa de par
--    contíguo), idêntica à de 20260901120000.
-- 5. Reaplica grants e mantém SECURITY INVOKER + search_path=public.
--
-- NENHUM DADO REAL É ALTERADO. A coluna nova nasce NULL em toda linha
-- existente — nenhum histórico é reclassificado por esta migration.
--
-- ---------------------------------------------------------------------------
-- DECISÃO NOVA: IDEMPOTÊNCIA PASSA A RESPEITAR ANULAÇÃO
-- ---------------------------------------------------------------------------
-- 20260904150000 checava "existe QUALQUER linha com este status_novo?" e o
-- próprio cabeçalho dela registrava a limitação: "(qualquer uma — não há
-- `anula_transicao_id` ainda para distinguir 'efetivo' de 'anulado' nesta
-- versão)". Combinar as duas gerações sem tratar isso criaria um bug REAL e
-- permanente: corrigir um marco gravado por engano (ex.: "Conectado" marcado
-- pela extensão por oscilação de DOM) deixaria esse marco errado bloqueando
-- para sempre o registro do marco VERDADEIRO quando o contato conectasse de
-- fato — o funil subcontaria o contato para sempre, sem nenhuma forma de
-- corrigir.
--
-- Por isso o marco só conta como existente quando é EFETIVO:
--   (a) a própria linha não é uma correção (`anula_transicao_id is null`), e
--   (b) nenhuma outra linha a corrigiu (ninguém aponta para ela).
-- É a mesma noção de "efetivo" que `resolverTransicoesEfetivas`
-- (src/lib/crm/indicadores.ts) já usa para os indicadores — não é regra de
-- negócio nova nem duplicada: a interpretação rica (desfazer puro × correção
-- para outro destino × reversão comercial real) continua 100% em TypeScript.
-- O que vive aqui é só a checagem de existência que PRECISA ser atômica, pelo
-- mesmo motivo que 20260904150000 já argumentava: sob concorrência real
-- (CRM e extensão disputando o mesmo contato), verificar no cliente não
-- resolve — só dentro da transação que já segura o `FOR UPDATE` resolve.
--
-- SEGUNDA DECISÃO: uma linha de CORREÇÃO nunca é pulada pela idempotência.
-- Ela não é um marco (por definição não é passagem comercial real) — é o
-- registro da correção em si, e precisa existir para que a FK aponte para a
-- linha corrigida. Correção sempre insere; idempotência só se aplica a
-- transições normais.
--
-- ---------------------------------------------------------------------------
-- SOBRE 20260901120000
-- ---------------------------------------------------------------------------
-- Ela NÃO é aplicada — nem por esta migration, nem junto com ela. Todo o
-- conteúdo útil dela está reproduzido aqui, já combinado com a idempotência.
-- O arquivo original permanece preservado em
-- `supabase/migrations_archive/20260901120000_correcao_transicao_status.sql`
-- e o arquivo em `supabase/migrations/` foi reduzido a um marcador inerte
-- (sem DDL) para que um `supabase db push` futuro não possa reintroduzir a
-- sobrecarga de 9 args sem idempotência nem falhar no `add constraint`.
--
-- ---------------------------------------------------------------------------
-- ROLLBACK (no fim do arquivo).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Esquema da correção operacional (aditivo, idempotente)
-- ----------------------------------------------------------------------------
alter table public.historico_transicoes_status
  add column if not exists anula_transicao_id uuid null
    references public.historico_transicoes_status(id) on delete set null;

-- `ADD CONSTRAINT` não tem `IF NOT EXISTS` no Postgres 17 — guarda explícita
-- para a migration ser re-executável sem erro.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'historico_transicoes_status_anula_nao_autorreferente'
      and conrelid = 'public.historico_transicoes_status'::regclass
  ) then
    alter table public.historico_transicoes_status
      add constraint historico_transicoes_status_anula_nao_autorreferente
        check (anula_transicao_id is null or anula_transicao_id <> id);
  end if;
end
$$;

create index if not exists idx_historico_transicoes_status_anula_transicao_id
  on public.historico_transicoes_status(anula_transicao_id)
  where anula_transicao_id is not null;

comment on column public.historico_transicoes_status.anula_transicao_id is
  'Quando presente: esta linha é uma CORREÇÃO OPERACIONAL EXPLÍCITA da linha referenciada (sempre anterior, mesmo contato) — não uma passagem comercial real. NULL (default/legado) = evento comercial normal. Interpretação em src/lib/crm/indicadores.ts (resolverTransicoesEfetivas), nunca em SQL.';

-- ----------------------------------------------------------------------------
-- 2) Elimina TODA sobrecarga anterior antes de criar a canônica.
--    Sem estes drops, `create or replace` de 9 args deixaria a de 8 args viva
--    ao lado — exatamente a ambiguidade que esta migration existe para matar.
-- ----------------------------------------------------------------------------
drop function if exists public.crm_transicao_status_contato(uuid, jsonb, text, text, uuid, text, uuid, text);
drop function if exists public.crm_transicao_status_contato(uuid, jsonb, text, text, uuid, text, uuid, text, uuid);

-- ----------------------------------------------------------------------------
-- 3) A ÚNICA assinatura canônica
-- ----------------------------------------------------------------------------
create function public.crm_transicao_status_contato(
  p_contato_id uuid,
  p_patch jsonb,
  p_status_anterior text default null,
  p_status_novo text default null,
  p_empresa_id uuid default null,
  p_origem_alteracao text default 'manual',
  p_responsavel_id uuid default null,
  p_observacao text default null,
  p_anula_transicao_id uuid default null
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
  v_anulada historico_transicoes_status;
  v_marco_ja_existe boolean := false;
  -- Allowlist IDÊNTICA às três gerações anteriores: as colunas de `contatos`
  -- já graváveis por qualquer patch hoje. Exclui id/created_at/updated_at e as
  -- 2 colunas GERADAS (linkedin_chave/nome_normalizado). Não é superfície de
  -- escrita nova — só torna atômica a MESMA escrita que já era possível.
  v_allowed text[] := array[
    'nome','empresa_id','cargo','area','senioridade','linkedin','email','telefone',
    'pais','idioma','prioridade','status','canal_principal','data_primeira_abordagem',
    'data_ultima_interacao','proximo_followup','responsavel_id','observacoes','tags',
    'fonte','canais_conversa','linkedin_normalizado','motivo_perda','perda_motivos',
    'verificacoes_convite','verificacao_convite_em','servicos_produtos'
  ];
  -- As 6 etapas da cadência ativa sujeitas a marco único — mesma lista de
  -- ETAPAS_COM_MARCO_UNICO (src/lib/crm/historico.ts, oráculo de teste) e de
  -- CADENCIA_ATIVA (indicadores.ts) MENOS "Não conectado" (população-base,
  -- sempre readquirível). "Perdido"/"Ganho" nunca entram: são encerramentos
  -- que PODEM legitimamente se repetir após reativação.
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

  -- Validação da correção operacional (20260901120000, preservada integralmente):
  -- a transição referenciada precisa (a) existir, (b) ser do MESMO contato,
  -- (c) ainda não ter sido corrigida por outra linha, e (d) seu `status_novo`
  -- precisa bater com o `p_status_anterior` desta transição — só se pode
  -- corrigir a transição que efetivamente produziu o estado do qual estamos
  -- saindo agora, nunca um vínculo arbitrário a um histórico não relacionado.
  if p_anula_transicao_id is not null then
    select * into v_anulada from historico_transicoes_status where id = p_anula_transicao_id for update;
    if not found then
      raise exception 'CORRECAO_INVALIDA: transição % não encontrada', p_anula_transicao_id;
    end if;
    if v_anulada.contato_id is distinct from p_contato_id then
      raise exception 'CORRECAO_INVALIDA: transição % não pertence ao contato %', p_anula_transicao_id, p_contato_id;
    end if;
    if exists (select 1 from historico_transicoes_status where anula_transicao_id = p_anula_transicao_id) then
      raise exception 'CORRECAO_INVALIDA: transição % já foi corrigida por outra linha', p_anula_transicao_id;
    end if;
    if v_anulada.status_novo is distinct from p_status_anterior then
      raise exception 'CORRECAO_INVALIDA: transição % não corresponde ao estado atual do contato', p_anula_transicao_id;
    end if;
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
    -- Uma linha de CORREÇÃO nunca é pulada pela idempotência: ela não é um
    -- marco (não é passagem comercial real), é o registro da própria correção
    -- — e é ela que carrega a FK para a linha corrigida.
    if p_anula_transicao_id is null and p_status_novo = any(v_etapas_com_marco_unico) then
      -- Ainda dentro da MESMA transação que travou a linha do contato
      -- (`for update` acima) — nenhuma corrida possível entre "checar" e
      -- "inserir" para este contato, mesmo com CRM e extensão disputando a
      -- mesma transição quase simultaneamente.
      --
      -- Só marco EFETIVO conta (ver cabeçalho): a linha não pode ser ela
      -- própria uma correção, nem ter sido corrigida por outra.
      select exists (
        select 1 from historico_transicoes_status h
        where h.contato_id = p_contato_id
          and h.status_novo = p_status_novo
          and h.anula_transicao_id is null
          and not exists (
            select 1 from historico_transicoes_status c
            where c.anula_transicao_id = h.id
          )
      ) into v_marco_ja_existe;
    end if;

    if v_marco_ja_existe then
      v_historico_id := null; -- marco efetivo já registrado — status muda, histórico não duplica
    else
      insert into historico_transicoes_status (
        contato_id, empresa_id, status_anterior, status_novo,
        responsavel_id, origem_alteracao, observacao, anula_transicao_id
      ) values (
        p_contato_id, coalesce(p_empresa_id, v_new.empresa_id), p_status_anterior, p_status_novo,
        p_responsavel_id, p_origem_alteracao, p_observacao, p_anula_transicao_id
      ) returning id into v_historico_id;
    end if;
  elsif p_anula_transicao_id is not null then
    raise exception 'CORRECAO_INVALIDA: correção exige uma transição de status real (p_status_novo distinto de p_status_anterior)';
  end if;

  return jsonb_build_object('ok', true, 'contato', to_jsonb(v_new), 'historico_id', v_historico_id);
end;
$$;

comment on function public.crm_transicao_status_contato(uuid, jsonb, text, text, uuid, text, uuid, text, uuid) is
  'CANÔNICA (consolidação 2026-09-05, assinatura única). Atômico: UPDATE de contatos (patch restrito à allowlist) com CAS opcional em status + INSERT em historico_transicoes_status na mesma transação. IDEMPOTENTE por marco EFETIVO: para as 6 etapas da cadência ativa grava no máximo UMA linha por (contato, etapa), desconsiderando marcos que sejam correção ou que tenham sido corrigidos. p_anula_transicao_id (opcional): marca a linha inserida como CORREÇÃO OPERACIONAL explícita de uma transição anterior do mesmo contato — validada contra vínculo inválido e dupla correção, e nunca pulada pela idempotência. SECURITY INVOKER.';

revoke all on function public.crm_transicao_status_contato(uuid, jsonb, text, text, uuid, text, uuid, text, uuid) from public;
grant execute on function public.crm_transicao_status_contato(uuid, jsonb, text, text, uuid, text, uuid, text, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4) Correção RETROATIVA de par contíguo já existente (idêntica a 20260901120000)
-- ----------------------------------------------------------------------------
create or replace function public.crm_marcar_transicao_como_corretiva(
  p_contato_id uuid,
  p_transicao_corretiva_id uuid,
  p_transicao_corrigida_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_corrigida historico_transicoes_status;
  v_corretiva historico_transicoes_status;
begin
  if p_transicao_corretiva_id = p_transicao_corrigida_id then
    raise exception 'CORRECAO_INVALIDA: uma transição não pode corrigir a si mesma';
  end if;

  select * into v_corrigida from historico_transicoes_status where id = p_transicao_corrigida_id for update;
  if not found or v_corrigida.contato_id is distinct from p_contato_id then
    raise exception 'CORRECAO_INVALIDA: transição corrigida % não encontrada para o contato %', p_transicao_corrigida_id, p_contato_id;
  end if;

  select * into v_corretiva from historico_transicoes_status where id = p_transicao_corretiva_id for update;
  if not found or v_corretiva.contato_id is distinct from p_contato_id then
    raise exception 'CORRECAO_INVALIDA: transição corretiva % não encontrada para o contato %', p_transicao_corretiva_id, p_contato_id;
  end if;

  if v_corretiva.data_transicao <= v_corrigida.data_transicao then
    raise exception 'CORRECAO_INVALIDA: a correção precisa ser posterior à transição corrigida';
  end if;

  if v_corrigida.anula_transicao_id is not null or exists (
    select 1 from historico_transicoes_status where anula_transicao_id = p_transicao_corrigida_id
  ) then
    raise exception 'CORRECAO_INVALIDA: transição % já foi corrigida antes', p_transicao_corrigida_id;
  end if;

  if v_corretiva.anula_transicao_id is not null then
    raise exception 'CORRECAO_INVALIDA: transição % já corrige outra transição', p_transicao_corretiva_id;
  end if;

  if exists (
    select 1 from historico_transicoes_status
    where contato_id = p_contato_id
      and data_transicao > v_corrigida.data_transicao
      and data_transicao < v_corretiva.data_transicao
  ) then
    raise exception 'AMBIGUO: existem transições reais entre as duas — não é um par contíguo, correção retroativa bloqueada';
  end if;

  update historico_transicoes_status
    set anula_transicao_id = p_transicao_corrigida_id
    where id = p_transicao_corretiva_id;

  return jsonb_build_object('ok', true, 'transicao_corretiva_id', p_transicao_corretiva_id, 'transicao_corrigida_id', p_transicao_corrigida_id);
end;
$$;

comment on function public.crm_marcar_transicao_como_corretiva is
  'Marca retroativamente um par CONTÍGUO de transições já existentes (mesmo contato, sem transição real intermediária) como correção operacional — não altera contatos.status nem insere histórico novo. Bloqueia (AMBIGUO) quando há transições reais no meio, em vez de inferir. SECURITY INVOKER.';

revoke all on function public.crm_marcar_transicao_como_corretiva from public;
grant execute on function public.crm_marcar_transicao_como_corretiva to authenticated;

-- ============================================================================
-- ROLLBACK
-- ----------------------------------------------------------------------------
-- Volta ao estado imediatamente anterior (8 args, com idempotência simples de
-- 20260904150000) e remove o esquema/funções da correção operacional. Nenhum
-- dado é perdido além dos vínculos de correção eventualmente já registrados —
-- por isso o `drop column` fica por último e é a única linha destrutiva:
--
-- drop function if exists public.crm_marcar_transicao_como_corretiva(uuid, uuid, uuid);
-- drop function if exists public.crm_transicao_status_contato(uuid, jsonb, text, text, uuid, text, uuid, text, uuid);
-- -- recriar a versão de 8 args: copiar o corpo de
-- --   supabase/migrations/20260904150000_idempotencia_marco_transicao_status.sql
-- drop index if exists public.idx_historico_transicoes_status_anula_transicao_id;
-- alter table public.historico_transicoes_status
--   drop constraint if exists historico_transicoes_status_anula_nao_autorreferente;
-- alter table public.historico_transicoes_status drop column if exists anula_transicao_id;
--
-- E reverter `CORRECAO_TRANSICAO_STATUS_DISPONIVEL` para `false` em
-- src/lib/crm/schemaFlags.ts (senão o app manda p_anula_transicao_id para uma
-- função que não o aceita mais).
-- ============================================================================
