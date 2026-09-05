-- ============================================================================
-- Correção operacional de transição de status de Contato — histórico
-- comercial EFETIVO × histórico BRUTO (2026-09-01).
--
-- PROBLEMA: hoje, `historico_transicoes_status` não tem nenhuma forma de
-- distinguir "engano corrigido segundos depois" de "mudança comercial real"
-- — toda linha inserida por `crm_transicao_status_contato` é tratada por
-- TODAS as métricas (conversão, tempo em etapa, primeira/última passagem,
-- reversão de etapa, coortes) como um evento comercial igualmente válido.
-- Um erro operacional (ex.: "Em nutrição" -> "Conectado" por engano,
-- desfeito na sequência) hoje contamina indicadores exatamente como uma
-- mudança real.
--
-- DECISÃO ARQUITETURAL — menor estrutura robusta: reaproveita
-- `historico_transicoes_status` (nenhuma tabela nova). Uma única coluna
-- nullable, `anula_transicao_id`, referenciando outra linha da MESMA tabela:
--   - ausente (default, todo dado legado): evento comercial normal — a
--     ausência de classificação NUNCA é tratada como correção;
--   - presente: esta linha é uma CORREÇÃO OPERACIONAL EXPLÍCITA da linha
--     referenciada (sempre uma linha ANTERIOR do MESMO contato) — não uma
--     nova passagem comercial real.
-- Quem fez a alteração original/quando e quem corrigiu/quando já existem
-- nas 2 linhas envolvidas (`responsavel_id`/`data_transicao` de cada uma) —
-- a FK sozinha basta para reconstruir a relação sem nenhum campo extra.
-- Rejeitado: tabela auxiliar de "correções" (mais uma junção para todo
-- consumidor de histórico refazer) e campo booleano "efetiva" MATERIALIZADO
-- (haveria 2 fontes de verdade — a FK e o booleano — podendo divergir; a
-- interpretação "efetivo × bruto" fica centralizada em TypeScript, no motor
-- `resolverTransicoesEfetivas`/`agruparHistoricoPorContato`,
-- src/lib/crm/indicadores.ts — nenhuma regra de negócio replicada em SQL).
--
-- A interpretação em si (o que "efetivo" significa para cada caso — desfazer
-- puro, correção para outro destino, reversão real) NUNCA vive aqui: esta
-- migration só acrescenta o dado relacional bruto necessário. Toda a
-- semântica fica em `resolverTransicoesEfetivas` (src/lib/crm/indicadores.ts).
--
-- SEGURANÇA DA COLUNA NOVA (legado): `anula_transicao_id` nasce NULL em
-- toda linha existente — nenhum dado histórico é reclassificado
-- automaticamente por esta migration. Nenhuma linha existente muda de
-- significado até uma ação explícita (Desfazer / marcar correção) setar a
-- FK numa transição NOVA ou numa linha antiga já existente.
--
-- APLICAÇÃO: esta migration foi CRIADA mas NÃO aplicada ao banco vivo nesta
-- tarefa — aguarda autorização explícita (`supabase db push`). Até lá,
-- `CORRECAO_TRANSICAO_STATUS_DISPONIVEL` (src/lib/crm/schemaFlags.ts)
-- permanece `false` e nenhum SELECT/INSERT do app referencia esta coluna.
-- ============================================================================

alter table public.historico_transicoes_status
  add column if not exists anula_transicao_id uuid null
    references public.historico_transicoes_status(id) on delete set null;

alter table public.historico_transicoes_status
  add constraint historico_transicoes_status_anula_nao_autorreferente
    check (anula_transicao_id is null or anula_transicao_id <> id);

create index if not exists idx_historico_transicoes_status_anula_transicao_id
  on public.historico_transicoes_status(anula_transicao_id)
  where anula_transicao_id is not null;

comment on column public.historico_transicoes_status.anula_transicao_id is
  'Quando presente: esta linha é uma CORREÇÃO OPERACIONAL EXPLÍCITA da linha referenciada (sempre anterior, mesmo contato) — não uma passagem comercial real. NULL (default/legado) = evento comercial normal. Interpretação em src/lib/crm/indicadores.ts (resolverTransicoesEfetivas), nunca em SQL.';

-- ============================================================================
-- crm_transicao_status_contato — acrescenta p_anula_transicao_id (parâmetro
-- final com default, compatível com todo chamador existente sem alteração).
-- Uso: o chamador já sabe, NO MOMENTO da transição, que está corrigindo uma
-- transição anterior (Desfazer imediato, ou "corrigir para outro status"
-- marcado explicitamente na própria ação) — cobre os Casos 1 e 2 da tarefa.
--
-- Validação: a transição referenciada precisa (a) existir, (b) pertencer ao
-- MESMO contato, (c) ainda não ter sido anulada por outra linha, e (d) seu
-- `status_novo` precisa bater com o `status_anterior` desta transição — só
-- pode "corrigir" a transição que efetivamente produziu o estado do qual
-- estamos saindo agora (nunca um vínculo arbitrário a um histórico não
-- relacionado). Falha em qualquer uma levanta exceção — nenhuma correção
-- malformada chega a ser persistida.
-- ============================================================================

create or replace function public.crm_transicao_status_contato(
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
    insert into historico_transicoes_status (
      contato_id, empresa_id, status_anterior, status_novo, responsavel_id, origem_alteracao, observacao, anula_transicao_id
    ) values (
      p_contato_id, coalesce(p_empresa_id, v_new.empresa_id), p_status_anterior, p_status_novo,
      p_responsavel_id, p_origem_alteracao, p_observacao, p_anula_transicao_id
    ) returning id into v_historico_id;
  elsif p_anula_transicao_id is not null then
    raise exception 'CORRECAO_INVALIDA: correção exige uma transição de status real (p_status_novo distinto de p_status_anterior)';
  end if;

  return jsonb_build_object('ok', true, 'contato', to_jsonb(v_new), 'historico_id', v_historico_id);
end;
$$;

comment on function public.crm_transicao_status_contato is
  'Atômico: UPDATE de contatos (patch arbitrário, restrito à allowlist) com CAS opcional em status + INSERT em historico_transicoes_status na mesma transação. p_anula_transicao_id (opcional): marca a linha inserida como CORREÇÃO OPERACIONAL explícita de uma transição anterior do mesmo contato (Desfazer imediato / corrigir para outro destino) — nunca uma nova passagem comercial real; validado contra concorrência e contra vínculo a histórico não relacionado. SECURITY INVOKER.';

-- ============================================================================
-- crm_marcar_transicao_como_corretiva — correção RETROATIVA de um par
-- CONTÍGUO já existente (Caso 5 da tarefa: o usuário só percebe depois que
-- uma reversão A→B→A ou A→B→C antiga foi, na verdade, um engano corrigido).
-- Não muda `contatos.status` nem insere linha nova — só marca a relação
-- entre 2 linhas de histórico já existentes.
--
-- SEGURO como par: exige que `p_transicao_corretiva_id` seja
-- CRONOLOGICAMENTE POSTERIOR a `p_transicao_corrigida_id`, do MESMO contato,
-- e que NÃO exista nenhuma outra transição do mesmo contato entre as duas
-- (par contíguo — nenhuma mudança comercial real intermediária). Fora
-- disso (histórico AMBÍGUO, com transições reais no meio) a função levanta
-- exceção em vez de inferir — nunca reclassifica destrutivamente um
-- histórico onde algo real pode ter acontecido no meio.
-- ============================================================================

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
-- ============================================================================
-- drop function if exists public.crm_marcar_transicao_como_corretiva(uuid, uuid, uuid);
-- create or replace function public.crm_transicao_status_contato( ... ) -- versão anterior, sem p_anula_transicao_id (20260825220000)
-- drop index if exists idx_historico_transicoes_status_anula_transicao_id;
-- alter table public.historico_transicoes_status drop constraint if exists historico_transicoes_status_anula_nao_autorreferente;
-- alter table public.historico_transicoes_status drop column if exists anula_transicao_id;
-- ============================================================================
