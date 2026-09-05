-- ============================================================================
-- PREPARADA, NÃO APLICADA — aguardando autorização explícita.
--
-- Ajusta os CHECK constraints de `oportunidades.etapa`/`negocios.status`
-- (criados em 20260826110000_check_constraints_enums_criticos.sql) para a
-- reestruturação de Pipeline "Leads → Oportunidades → Negócios" (2026-08-27):
--
--   - Oportunidades: régua caiu de 9 etapas para 4 MACROETAPAS oficiais
--     (`ETAPAS_FUNIL`, constants.ts) = Agendado, Em proposta, Ganho, Perdido.
--   - Negócios: régua caiu de 10 status de pré-venda para 3 status
--     CONTRATUAIS oficiais (`STATUS_NEGOCIO`, constants.ts) = Ativo,
--     Em renovação, Encerrado.
--
-- SEM ISTO, o código já reestruturado (src/lib/crm/oportunidades.ts,
-- src/lib/crm/negocios.ts, src/routes/oportunidades.tsx,
-- src/routes/negocios/*) tenta gravar `etapa = 'Agendado'`/`'Em proposta'`
-- e `status = 'Ativo'`/`'Em renovação'`/`'Encerrado'` — nenhum desses 5
-- literais está no CHECK atual, então TODO INSERT/UPDATE de Oportunidade ou
-- Negócio pela UI reestruturada falha com violação de constraint até esta
-- migration ser aplicada. Este é o gap de schema BLOQUEANTE identificado no
-- relatório da tarefa — não aplicado aqui, só preparado.
--
-- SEGURANÇA DO DADO EXISTENTE (raciocínio, não confirmado ao vivo nesta
-- sessão — sem acesso a SUPABASE_ACCESS_TOKEN/CRM_EMAIL): o CHECK anterior
-- (`oportunidades_etapa_valida`/`negocios_status_valido`, 20260826110000) já
-- restringe TODO INSERT/UPDATE desde 2026-08-26 aos 9/10 literais antigos
-- exatos — e o comment daquela migration confirma 0 linhas em
-- `oportunidades`/`negocios` na época em que foi aplicada. Logo, qualquer
-- linha real hoje só pode conter um dos 9/10 literais antigos (nunca uma
-- grafia mais antiga ainda, pré-CHECK) — os novos CHECKs abaixo incluem os 9
-- + os 10 antigos como leitura/escrita ainda válida (nunca removidos —
-- histórico preservado, mesma régua de leitura de `ETAPA_ALIASES`/
-- `STATUS_NEGOCIO_ALIASES` em TypeScript), ao lado dos novos oficiais.
--
-- Mesmo padrão seguro de 20260826110000: `NOT VALID` primeiro (instantâneo,
-- só passa a validar INSERT/UPDATE daqui pra frente), `VALIDATE CONSTRAINT`
-- depois (varre o dado existente com lock leve, SHARE UPDATE EXCLUSIVE,
-- nunca bloqueia leitura/escrita concorrente). Se alguma linha real violar o
-- novo CHECK (literal fora de ambas as listas), o VALIDATE falha alto e
-- claro — nunca corrompe silenciosamente.
--
-- Antes de aplicar: confirmar ao vivo (volumetria real de `oportunidades.etapa`/
-- `negocios.status`) que nenhuma linha usa um literal fora das duas listas
-- (oficial novo + oficial antigo) abaixo.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- oportunidades.etapa — DEFAULT e CHECK.
-- ---------------------------------------------------------------------------
alter table public.oportunidades
  alter column etapa set default 'Agendado';

alter table public.oportunidades
  drop constraint if exists oportunidades_etapa_valida;

alter table public.oportunidades
  add constraint oportunidades_etapa_valida check (etapa in (
    -- 4 macroetapas oficiais (ETAPAS_FUNIL, constants.ts, 2026-08-27).
    'Agendado','Em proposta','Ganho','Perdido',
    -- Régua anterior (9 etapas, 2026-08-08 a 2026-08-26) — leitura/escrita de
    -- compatibilidade para linha real já existente; nunca oferecida como
    -- opção nova (ver ETAPA_ALIASES em oportunidades.ts).
    'Apresentação inicial enviada','Interesse confirmado','Reunião agendada',
    'Diagnóstico em andamento','Proposta solicitada','Proposta enviada','Negociação'
  )) not valid;

-- ---------------------------------------------------------------------------
-- negocios.status — CHECK.
-- ---------------------------------------------------------------------------
alter table public.negocios
  drop constraint if exists negocios_status_valido;

alter table public.negocios
  add constraint negocios_status_valido check (status in (
    -- 3 status contratuais oficiais (STATUS_NEGOCIO, constants.ts, 2026-08-27).
    'Ativo','Em renovação','Encerrado',
    -- Régua anterior (10 status de pré-venda) — leitura/escrita de
    -- compatibilidade para linha real já existente; nunca oferecida como
    -- opção nova (ver STATUS_NEGOCIO_ALIASES em negocios.ts).
    'Proposta em preparação','Proposta enviada','Em negociação','Aguardando retorno',
    'Reunião de negociação agendada','Ajuste de proposta solicitado','Aprovada',
    'Ganha','Perdida','Pausada'
  )) not valid;

-- ---------------------------------------------------------------------------
-- Validação do dado existente — só roda depois de confirmar ao vivo (ver
-- cabeçalho) que nenhuma linha viola o novo CHECK. NÃO EXECUTAR às cegas.
-- ---------------------------------------------------------------------------
alter table public.oportunidades validate constraint oportunidades_etapa_valida;
alter table public.negocios validate constraint negocios_status_valido;

-- ============================================================================
-- ROLLBACK (restaura exatamente o estado de 20260826110000)
-- ============================================================================
-- alter table public.oportunidades alter column etapa set default 'Apresentação inicial enviada';
-- alter table public.oportunidades drop constraint if exists oportunidades_etapa_valida;
-- alter table public.oportunidades add constraint oportunidades_etapa_valida check (etapa in (
--   'Apresentação inicial enviada','Interesse confirmado','Reunião agendada',
--   'Diagnóstico em andamento','Proposta solicitada','Proposta enviada',
--   'Negociação','Ganho','Perdido'
-- )) not valid;
-- alter table public.negocios drop constraint if exists negocios_status_valido;
-- alter table public.negocios add constraint negocios_status_valido check (status in (
--   'Proposta em preparação','Proposta enviada','Em negociação','Aguardando retorno',
--   'Reunião de negociação agendada','Ajuste de proposta solicitado','Aprovada',
--   'Ganha','Perdida','Pausada'
-- )) not valid;
-- ============================================================================
