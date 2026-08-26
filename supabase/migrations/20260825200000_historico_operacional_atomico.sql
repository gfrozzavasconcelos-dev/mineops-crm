-- ============================================================================
-- HISTÓRICO OPERACIONAL ATÔMICO — fechamento de 2026-08-25 (4ª reavaliação,
-- autorização explícita do usuário para migration/RPC/RLS/deploy nesta
-- tarefa). Substitui o padrão "UPDATE confirma -> INSERT de histórico
-- best-effort" (client-side, historico.ts/execucaoCadencia.ts) por funções
-- Postgres transacionais nos fluxos onde a coluna extra e o histórico
-- precisam ser uma única unidade atômica: falha em qualquer parte da função
-- desfaz TUDO (comportamento padrão de uma função PL/pgSQL — uma exceção não
-- tratada reverte toda a transação da chamada).
--
-- ESCOPO DESTA MIGRATION (deliberadamente não inclui a transição de
-- `contatos.status`): os 4 fluxos abaixo têm patch FIXO e totalmente
-- conhecido (nenhum objeto arbitrário vindo do cliente) — verificado contra
-- os únicos call sites reais (`src/lib/crm/verificacoesAceite.ts`,
-- `execucaoCadencia.ts`, `src/routes/oportunidades.tsx` moveMut,
-- `src/routes/negocios/index.tsx`). A transição de status de CONTATO
-- (`atualizarContatoComTransicaoStatus`, historico.ts) tem patches variáveis
-- por chamador (perda_motivos, data_primeira_abordagem, reset de verificação
-- etc.) e mais de 4 call sites reais — migrar essa função para RPC exige
-- confirmar o conjunto EXATO de campos em cada um deles primeiro; fica para
-- a PRÓXIMA migration, quando essa confirmação (auditoria em andamento)
-- estiver fechada, para nunca arriscar uma função atômica que trave uma
-- combinação de campos real e não testada. Continua coberta pelo padrão
-- best-effort já existente (historico.ts) até lá — não há regressão.
--
-- POR QUE RPC E NÃO só CAS client-side: CAS (`UPDATE ... WHERE coluna =
-- valor_esperado`) já impede sobrescrever um estado mudado por outra ação —
-- mas não impede o INSERT do histórico falhar DEPOIS do UPDATE confirmar
-- (rede cai entre as duas chamadas, por exemplo), deixando "estado mudou,
-- fato histórico não foi preservado" — exatamente o cenário que Part 9 desta
-- tarefa pede para eliminar. Dentro de uma função Postgres, as duas escritas
-- são uma única transação: ou as duas persistem, ou nenhuma.
--
-- SECURITY INVOKER (nunca DEFINER) em toda função: RLS já está FECHADA em
-- produção (`authenticated only *`, migration 20260724100000, confirmado ao
-- vivo nesta auditoria — GET /rest/v1/contatos com só a anon key devolve
-- `[]`) e o modelo de acesso do produto é "todo usuário autenticado tem o
-- mesmo acesso, sem RBAC" (AuthProvider.tsx) — não há nenhum motivo para
-- rodar com privilégio elevado; a função herda exatamente a mesma RLS que o
-- cliente já tinha.
--
-- IDEMPOTÊNCIA EM CAMADA CONFIÁVEL (Part 10): `p_idempotency_key` opcional
-- (uuid gerado 1x pelo cliente por clique/detecção, reenviado em qualquer
-- retry do MESMO clique) + índice único parcial em interacoes. Se a mesma
-- chave já foi processada, a função devolve {ja_processado:true} em vez de
-- duplicar ou lançar erro — protege contra timeout/retry/resposta perdida,
-- que o CAS sozinho não cobre (CAS protege contra DUAS AÇÕES DIFERENTES
-- correndo ao mesmo tempo; idempotency_key protege contra A MESMA AÇÃO
-- sendo reenviada).
--
-- Aditiva, reversível (ver ROLLBACK no fim do arquivo), idempotente (`if not
-- exists`/`create or replace function`) — nenhuma tabela existente perde
-- coluna, nenhum dado é apagado. `interacoes`, `oportunidades` e `negocios`
-- confirmados com 0 linhas em produção nesta auditoria (2026-08-25) — risco
-- de dado real nesta migration é praticamente zero.
--
-- NÃO APLICADA nesta tarefa — sem acesso a SUPABASE_ACCESS_TOKEN/senha do
-- banco/service_role nesta sessão (confirmado: `.env.local` só tem a chave
-- publicável; `npx supabase login` não foi feito; sem Docker para stack
-- local). Aplicar via `supabase db push` (ou SQL Editor do Dashboard) é a
-- única etapa que falta — ver relatório final.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SEÇÃO A — `interacoes`: prazo_anterior como COLUNA PRÓPRIA (substitui o
-- encoding em `resumo` de "prazo_anterior=YYYY-MM-DD" adotado na rodada
-- anterior só porque migration não estava autorizada), origem da escrita
-- (mesmo padrão de `historico_transicoes_status.origem_alteracao`) e chave
-- de idempotência.
-- ----------------------------------------------------------------------------

alter table public.interacoes
  add column if not exists prazo_anterior date,
  add column if not exists origem text not null default 'manual',
  add column if not exists idempotency_key uuid;

comment on column public.interacoes.prazo_anterior is
  'Prazo (proximo_followup) vigente ANTES desta interação, capturado no momento exato da ação — nunca reconstruído por encadeamento com a linha anterior do mesmo contato. NULL quando não havia prazo anterior conhecido (nunca inventado). Usado por classificarPontualidadeExecucao (execucaoCadencia.ts) para antecipada/no_prazo/atrasada/sem_prazo_comparavel.';
comment on column public.interacoes.origem is
  'De onde partiu esta interação — valor livre (não enum), mesmo motivo de historico_transicoes_status.origem_alteracao: crm_web | extensao_linkedin | deteccao_automatica | importacao | manual (default, cobre todo INSERT anterior a esta coluna).';
comment on column public.interacoes.idempotency_key is
  'Chave gerada 1x pelo cliente por ação de usuário (clique/detecção), reenviada em qualquer retry da MESMA ação — protege contra duplicação por timeout/resposta perdida/retry automático. NULL para interações sem essa proteção (formulário manual). Índice único parcial abaixo garante a idempotência no banco, não só na UI.';

create unique index if not exists interacoes_idempotency_key_uidx
  on public.interacoes (idempotency_key)
  where idempotency_key is not null;

-- ----------------------------------------------------------------------------
-- SEÇÃO B — histórico de transições de ETAPA de Oportunidade. Gap real
-- confirmado nesta auditoria: `oportunidades`/`negocios` nunca tiveram
-- estrutura equivalente a `historico_transicoes_status` (só `updated_at`,
-- sobrescrito por qualquer edição — não serve de data confiável do evento;
-- comentário já existente em indicadores-comerciais.tsx admite isso
-- explicitamente para "Oportunidades perdidas"/"Negócios perdidos"). Tabela
-- PRÓPRIA (não uma coluna polimórfica em historico_transicoes_status) —
-- Oportunidade ≠ Negócio ≠ Contato é invariante explícito do produto
-- (CLAUDE.md Seção 7); um FK nullable-polimórfico misturaria as três
-- entidades numa tabela só, o oposto do que a invariante pede. Mesmo
-- schema/convenção de historico_transicoes_status (migration
-- 20260712160000), só trocando contato_id->status por oportunidade_id->etapa.
-- ----------------------------------------------------------------------------

create table if not exists public.historico_transicoes_oportunidade (
  id uuid primary key default gen_random_uuid(),
  oportunidade_id uuid not null references public.oportunidades(id) on delete cascade,
  contato_id uuid references public.contatos(id) on delete set null,
  empresa_id uuid references public.empresas(id) on delete set null,
  etapa_anterior text,
  etapa_nova text not null,
  motivo_perda text,
  perda_motivos text[],
  data_transicao timestamptz not null default now(),
  responsavel_id uuid references public.responsaveis(id) on delete set null,
  origem_alteracao text not null default 'manual',
  observacao text,
  created_at timestamptz not null default now()
);

create index if not exists historico_transicoes_oportunidade_oportunidade_idx
  on public.historico_transicoes_oportunidade(oportunidade_id, data_transicao desc);
create index if not exists historico_transicoes_oportunidade_empresa_idx
  on public.historico_transicoes_oportunidade(empresa_id, data_transicao desc);
create index if not exists historico_transicoes_oportunidade_data_idx
  on public.historico_transicoes_oportunidade(data_transicao desc);

grant select, insert on public.historico_transicoes_oportunidade to authenticated;
grant all on public.historico_transicoes_oportunidade to service_role;
alter table public.historico_transicoes_oportunidade enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'historico_transicoes_oportunidade' and policyname = 'authenticated only historico_transicoes_oportunidade'
  ) then
    create policy "authenticated only historico_transicoes_oportunidade" on public.historico_transicoes_oportunidade
      for all using (auth.uid() is not null) with check (auth.uid() is not null);
  end if;
end $$;

comment on table public.historico_transicoes_oportunidade is
  'Trilha de auditoria só-acréscimo de oportunidades.etapa (mesma semântica de historico_transicoes_status, escopada a Oportunidade). Preserva também motivo_perda/perda_motivos quando a transição for para "Perdido", já que updated_at é sobrescrito e não serve de data confiável do evento.';

-- ----------------------------------------------------------------------------
-- SEÇÃO C — histórico de transições de STATUS de Negócio. Mesmo raciocínio
-- da Seção B, para a entidade Negócio (nunca a mesma tabela de Oportunidade —
-- Oportunidade ≠ Negócio é invariante explícito). `negocios` não tem
-- contato_id direto (relação N:N via negocios_contatos) — omitido aqui de
-- propósito, nunca inventado.
-- ----------------------------------------------------------------------------

create table if not exists public.historico_transicoes_negocio (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  empresa_id uuid references public.empresas(id) on delete set null,
  status_anterior text,
  status_novo text not null,
  motivo_perda text,
  perda_motivos text[],
  data_transicao timestamptz not null default now(),
  responsavel_id uuid references public.responsaveis(id) on delete set null,
  origem_alteracao text not null default 'manual',
  observacao text,
  created_at timestamptz not null default now()
);

create index if not exists historico_transicoes_negocio_negocio_idx
  on public.historico_transicoes_negocio(negocio_id, data_transicao desc);
create index if not exists historico_transicoes_negocio_empresa_idx
  on public.historico_transicoes_negocio(empresa_id, data_transicao desc);
create index if not exists historico_transicoes_negocio_data_idx
  on public.historico_transicoes_negocio(data_transicao desc);

grant select, insert on public.historico_transicoes_negocio to authenticated;
grant all on public.historico_transicoes_negocio to service_role;
alter table public.historico_transicoes_negocio enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'historico_transicoes_negocio' and policyname = 'authenticated only historico_transicoes_negocio'
  ) then
    create policy "authenticated only historico_transicoes_negocio" on public.historico_transicoes_negocio
      for all using (auth.uid() is not null) with check (auth.uid() is not null);
  end if;
end $$;

comment on table public.historico_transicoes_negocio is
  'Trilha de auditoria só-acréscimo de negocios.status (mesma semântica de historico_transicoes_status, escopada a Negócio). Nunca compartilhada com historico_transicoes_oportunidade — Oportunidade ≠ Negócio é invariante explícito do produto.';

-- ----------------------------------------------------------------------------
-- SEÇÃO D — RPC: reagendamento atômico de follow-up de contato. Substitui o
-- par "UPDATE contatos (CAS) + INSERT interacoes best-effort" de
-- reagendarContatoMut (useAtividadesData.ts) e handleReagendarFollowup
-- (LinkedIn Profile Extension/background.js).
-- ----------------------------------------------------------------------------

create or replace function public.crm_reagendar_followup_contato(
  p_contato_id uuid,
  p_prazo_anterior date,
  p_novo_prazo date,
  p_empresa_id uuid default null,
  p_responsavel_id uuid default null,
  p_origem text default 'crm_web',
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_contato record;
  v_interacao_id uuid;
begin
  if p_idempotency_key is not null and exists (
    select 1 from public.interacoes where idempotency_key = p_idempotency_key
  ) then
    return jsonb_build_object('ok', true, 'ja_processado', true);
  end if;

  update public.contatos
    set proximo_followup = p_novo_prazo
    where id = p_contato_id
      and (proximo_followup = p_prazo_anterior or (proximo_followup is null and p_prazo_anterior is null))
    returning * into v_contato;

  if not found then
    raise exception 'CONCORRENCIA: contato % já foi atualizado por outra ação — atualize a tela antes de tentar de novo.', p_contato_id;
  end if;

  insert into public.interacoes (
    contato_id, empresa_id, tipo, data, responsavel_id, resultado,
    proximo_followup, prazo_anterior, origem, idempotency_key
  ) values (
    p_contato_id, coalesce(p_empresa_id, v_contato.empresa_id), 'followup_reagendado', now(), p_responsavel_id, 'Reagendado',
    p_novo_prazo, p_prazo_anterior, p_origem, p_idempotency_key
  ) returning id into v_interacao_id;

  return jsonb_build_object('ok', true, 'ja_processado', false, 'contato', to_jsonb(v_contato), 'interacao_id', v_interacao_id);
exception
  when unique_violation then
    -- Corrida entre 2 chamadas com a MESMA idempotency_key (retry concorrente
    -- exato) — a que perdeu a corrida do índice único trata como já
    -- processada, nunca como erro.
    return jsonb_build_object('ok', true, 'ja_processado', true);
end;
$$;

comment on function public.crm_reagendar_followup_contato is
  'Atômico: CAS em contatos.proximo_followup + INSERT em interacoes (tipo=followup_reagendado), na mesma transação. Substitui reagendarContatoMut/handleReagendarFollowup (padrão UPDATE+INSERT best-effort). SECURITY INVOKER — respeita a RLS de quem chama.';

revoke all on function public.crm_reagendar_followup_contato from public;
grant execute on function public.crm_reagendar_followup_contato to authenticated;

-- ----------------------------------------------------------------------------
-- SEÇÃO E — RPC: verificação de aceite atômica. Substitui o par
-- "UPDATE contatos (CAS em verificacoes_convite) + INSERT interacoes
-- best-effort" de registrarVerificacaoAceiteMut/handleRegistrarVerificacaoAceite.
--
-- O PATCH decidido continua 100% em TypeScript (montarPatchVerificacaoAceite,
-- verificacoesAceite.ts, já testado) — esta função só EXECUTA atomicamente o
-- patch já calculado, nunca reimplementa a regra de teto/intervalo em SQL
-- (evitaria duplicar a mesma decisão de negócio em duas linguagens).
-- p_atualizar_proximo_followup distingue "não mexer no campo" (última
-- verificação do teto, patch original OMITE proximo_followup) de "limpar
-- para null" — NULL sozinho seria ambíguo entre os dois casos.
-- ----------------------------------------------------------------------------

create or replace function public.crm_registrar_verificacao_aceite_contato(
  p_contato_id uuid,
  p_contagem_atual int,
  p_nova_contagem int,
  p_verificacao_convite_em timestamptz,
  p_atualizar_proximo_followup boolean,
  p_novo_proximo_followup date,
  p_resultado text,
  p_prazo_anterior date default null,
  p_empresa_id uuid default null,
  p_responsavel_id uuid default null,
  p_origem text default 'crm_web',
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_contato record;
  v_interacao_id uuid;
begin
  if p_idempotency_key is not null and exists (
    select 1 from public.interacoes where idempotency_key = p_idempotency_key
  ) then
    return jsonb_build_object('ok', true, 'ja_processado', true);
  end if;

  if p_atualizar_proximo_followup then
    update public.contatos
      set verificacoes_convite = p_nova_contagem,
          verificacao_convite_em = p_verificacao_convite_em,
          proximo_followup = p_novo_proximo_followup
      where id = p_contato_id and verificacoes_convite = p_contagem_atual
      returning * into v_contato;
  else
    update public.contatos
      set verificacoes_convite = p_nova_contagem,
          verificacao_convite_em = p_verificacao_convite_em
      where id = p_contato_id and verificacoes_convite = p_contagem_atual
      returning * into v_contato;
  end if;

  if not found then
    raise exception 'CONCORRENCIA: contato % já foi atualizado por outra ação — atualize a tela antes de tentar de novo.', p_contato_id;
  end if;

  insert into public.interacoes (
    contato_id, empresa_id, tipo, data, responsavel_id, resultado,
    proximo_followup, prazo_anterior, origem, idempotency_key
  ) values (
    p_contato_id, coalesce(p_empresa_id, v_contato.empresa_id), 'verificacao_aceite_executada', now(), p_responsavel_id, p_resultado,
    case when p_atualizar_proximo_followup then p_novo_proximo_followup else null end,
    p_prazo_anterior, p_origem, p_idempotency_key
  ) returning id into v_interacao_id;

  return jsonb_build_object('ok', true, 'ja_processado', false, 'contato', to_jsonb(v_contato), 'interacao_id', v_interacao_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', true, 'ja_processado', true);
end;
$$;

comment on function public.crm_registrar_verificacao_aceite_contato is
  'Atômico: CAS em contatos.verificacoes_convite (+ verificacao_convite_em + proximo_followup opcional) + INSERT em interacoes (tipo=verificacao_aceite_executada), na mesma transação. O patch em si (nova contagem, se exige nova data) continua decidido em TypeScript (montarPatchVerificacaoAceite) — esta função só executa atomicamente. SECURITY INVOKER.';

revoke all on function public.crm_registrar_verificacao_aceite_contato from public;
grant execute on function public.crm_registrar_verificacao_aceite_contato to authenticated;

-- ----------------------------------------------------------------------------
-- SEÇÃO F — RPC: transição de etapa de Oportunidade (Kanban/moveMut,
-- src/routes/oportunidades.tsx). Hoje SEM CAS nenhum (achado desta
-- auditoria) — dois usuários arrastando o mesmo card ao mesmo tempo dão
-- last-write-wins silencioso. p_atualizar_perda distingue "não mexer" de
-- "limpar para null/vazio", mesmo motivo do parâmetro equivalente acima.
-- ----------------------------------------------------------------------------

create or replace function public.crm_transicao_etapa_oportunidade(
  p_oportunidade_id uuid,
  p_etapa_anterior text,
  p_etapa_nova text,
  p_atualizar_perda boolean default false,
  p_motivo_perda text default null,
  p_perda_motivos text[] default null,
  p_empresa_id uuid default null,
  p_contato_id uuid default null,
  p_responsavel_id uuid default null,
  p_origem_alteracao text default 'manual',
  p_observacao text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_oportunidade record;
  v_historico_id uuid;
begin
  if p_atualizar_perda then
    update public.oportunidades
      set etapa = p_etapa_nova, motivo_perda = p_motivo_perda, perda_motivos = coalesce(p_perda_motivos, '{}')
      where id = p_oportunidade_id and etapa = p_etapa_anterior
      returning * into v_oportunidade;
  else
    update public.oportunidades
      set etapa = p_etapa_nova
      where id = p_oportunidade_id and etapa = p_etapa_anterior
      returning * into v_oportunidade;
  end if;

  if not found then
    raise exception 'CONCORRENCIA: oportunidade % já foi atualizada por outra ação — atualize a tela antes de tentar de novo.', p_oportunidade_id;
  end if;

  insert into public.historico_transicoes_oportunidade (
    oportunidade_id, contato_id, empresa_id, etapa_anterior, etapa_nova,
    motivo_perda, perda_motivos, responsavel_id, origem_alteracao, observacao
  ) values (
    p_oportunidade_id, coalesce(p_contato_id, v_oportunidade.contato_id), coalesce(p_empresa_id, v_oportunidade.empresa_id),
    p_etapa_anterior, p_etapa_nova,
    case when p_atualizar_perda then p_motivo_perda else null end,
    case when p_atualizar_perda then p_perda_motivos else null end,
    p_responsavel_id, p_origem_alteracao, p_observacao
  ) returning id into v_historico_id;

  return jsonb_build_object('ok', true, 'oportunidade', to_jsonb(v_oportunidade), 'historico_id', v_historico_id);
end;
$$;

comment on function public.crm_transicao_etapa_oportunidade is
  'Atômico: CAS em oportunidades.etapa (+ motivo_perda/perda_motivos opcionais) + INSERT em historico_transicoes_oportunidade, na mesma transação. Primeira trava de concorrência real deste fluxo (moveMut/Kanban não tinha nenhuma antes). SECURITY INVOKER.';

revoke all on function public.crm_transicao_etapa_oportunidade from public;
grant execute on function public.crm_transicao_etapa_oportunidade to authenticated;

-- ----------------------------------------------------------------------------
-- SEÇÃO G — RPC: transição de status de Negócio. Mesmo raciocínio da Seção
-- F, para negocios/index.tsx e negocios/$id.tsx (hoje também sem CAS).
-- ----------------------------------------------------------------------------

create or replace function public.crm_transicao_status_negocio(
  p_negocio_id uuid,
  p_status_anterior text,
  p_status_novo text,
  p_atualizar_perda boolean default false,
  p_motivo_perda text default null,
  p_perda_motivos text[] default null,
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
  v_negocio record;
  v_historico_id uuid;
begin
  if p_atualizar_perda then
    update public.negocios
      set status = p_status_novo, motivo_perda = p_motivo_perda, perda_motivos = coalesce(p_perda_motivos, '{}')
      where id = p_negocio_id and status = p_status_anterior
      returning * into v_negocio;
  else
    update public.negocios
      set status = p_status_novo
      where id = p_negocio_id and status = p_status_anterior
      returning * into v_negocio;
  end if;

  if not found then
    raise exception 'CONCORRENCIA: negócio % já foi atualizado por outra ação — atualize a tela antes de tentar de novo.', p_negocio_id;
  end if;

  insert into public.historico_transicoes_negocio (
    negocio_id, empresa_id, status_anterior, status_novo,
    motivo_perda, perda_motivos, responsavel_id, origem_alteracao, observacao
  ) values (
    p_negocio_id, coalesce(p_empresa_id, v_negocio.empresa_id), p_status_anterior, p_status_novo,
    case when p_atualizar_perda then p_motivo_perda else null end,
    case when p_atualizar_perda then p_perda_motivos else null end,
    p_responsavel_id, p_origem_alteracao, p_observacao
  ) returning id into v_historico_id;

  return jsonb_build_object('ok', true, 'negocio', to_jsonb(v_negocio), 'historico_id', v_historico_id);
end;
$$;

comment on function public.crm_transicao_status_negocio is
  'Atômico: CAS em negocios.status (+ motivo_perda/perda_motivos opcionais) + INSERT em historico_transicoes_negocio, na mesma transação. SECURITY INVOKER.';

revoke all on function public.crm_transicao_status_negocio from public;
grant execute on function public.crm_transicao_status_negocio to authenticated;

-- ============================================================================
-- ROLLBACK — reverte esta migration por completo, nesta ordem (funções e
-- tabelas novas primeiro, depois as colunas aditivas em interacoes). Nenhum
-- comando abaixo roda automaticamente — copiar/executar manualmente se
-- necessário reverter.
-- ============================================================================
-- drop function if exists public.crm_transicao_status_negocio(uuid, text, text, boolean, text, text[], uuid, uuid, text, text);
-- drop function if exists public.crm_transicao_etapa_oportunidade(uuid, text, text, boolean, text, text[], uuid, uuid, uuid, text, text);
-- drop function if exists public.crm_registrar_verificacao_aceite_contato(uuid, int, int, timestamptz, boolean, date, text, date, uuid, uuid, text, uuid);
-- drop function if exists public.crm_reagendar_followup_contato(uuid, date, date, uuid, uuid, text, uuid);
--
-- drop table if exists public.historico_transicoes_negocio;
-- drop table if exists public.historico_transicoes_oportunidade;
--
-- drop index if exists public.interacoes_idempotency_key_uidx;
-- alter table public.interacoes
--   drop column if exists idempotency_key,
--   drop column if exists origem,
--   drop column if exists prazo_anterior;
-- ============================================================================
