-- ============================================================================
-- CHECK constraints nos enums críticos — fecha o P2 "banco não possui CHECK
-- constraints para enums críticos" da auditoria Raio-X do MineOps CRM
-- (2026-08-26). Confirmado ao vivo antes desta migration: ZERO linha
-- existente em produção viola qualquer um dos CHECKs abaixo (contatos.status,
-- 3.945 linhas, todas dentro da régua oficial + legado tolerado; demais
-- colunas, incluindo todo `oportunidades`/`negocios`/`tarefas`, hoje vazias).
--
-- ESCOPO DELIBERADO — só os campos de maior impacto (nunca "todas as
-- colunas"): status/etapa de cada entidade de pipeline (Contato/Empresa/
-- Oportunidade/Negócio/Tarefa) e prioridade/moeda. Cada lista é a MESMA régua
-- oficial já centralizada em TypeScript (situacao.ts/constants.ts) — nunca
-- um enum criado do zero no banco; se a régua central mudar, esta migration
-- precisa ser atualizada junto (documentado no comment de cada constraint).
--
-- `contatos.status` inclui, além da régua oficial atual
-- (STATUS_ABORDAGEM_OFICIAIS), os 13 valores legados TOLERADOS e travados por
-- teste em dashboard-contatos-parity.test.ts (LEGADOS_TOLERADOS) — a mesma
-- lista fechada que a aplicação já trata como leitura de compatibilidade.
-- Um valor legado novo, fora dessa lista fechada, nunca deveria ter existido
-- e agora o banco também rejeita — mesma essa a garantia que este CHECK
-- adiciona (hoje só a aplicação garantia isso).
--
-- ESTRATÉGIA SEGURA: `NOT VALID` + `VALIDATE CONSTRAINT` em transações
-- separadas — `NOT VALID` adiciona o constraint instantaneamente (só valida
-- INSERT/UPDATE daqui pra frente), `VALIDATE CONSTRAINT` varre o dado
-- existente depois com um lock leve (SHARE UPDATE EXCLUSIVE, nunca bloqueia
-- leitura/escrita concorrente) — nunca um ACCESS EXCLUSIVE longo na tabela
-- `contatos` em produção.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- contatos.status — STATUS_ABORDAGEM_OFICIAIS (situacao.ts) + legado tolerado
-- (LEGADOS_TOLERADOS, dashboard-contatos-parity.test.ts).
-- ---------------------------------------------------------------------------
alter table public.contatos
  add constraint contatos_status_valido check (status in (
    'Não conectado','Convite enviado','Conectado','Em nutrição','Em agendamento',
    'Agendado','Em proposta','Perdido','Ganho',
    'Sem interesse','Sem fit','Apresentação enviada','Abordado',
    '1º MENSAGEM ENVIADA','2º MENSAGEM ENVIADA','E-mail enviado',
    'Follow-up necessário','Respondeu','Em conversa','Reunião agendada',
    'Reunião realizada','Oportunidade criada','Cliente'
  )) not valid;

alter table public.contatos
  add constraint contatos_prioridade_valida check (prioridade in ('Alta','Média','Baixa')) not valid;

-- ---------------------------------------------------------------------------
-- empresas.status — STATUS_EMPRESA (constants.ts).
-- ---------------------------------------------------------------------------
alter table public.empresas
  add constraint empresas_status_valido check (status in (
    'Não iniciada','Em mapeamento','Contatos identificados','Abordagem iniciada',
    'Em relacionamento','Reunião realizada','Oportunidade aberta','Sem fit','Pausada','Cliente'
  )) not valid;

alter table public.empresas
  add constraint empresas_prioridade_valida check (prioridade in ('Alta','Média','Baixa')) not valid;

-- ---------------------------------------------------------------------------
-- Parte 4 da mesma auditoria, aplicada ANTES do CHECK abaixo de propósito:
-- `oportunidades.etapa` tinha DEFAULT 'Lead identificado' — valor que a
-- própria aplicação trata como legado/removido da régua oficial
-- (normalizarEtapaOportunidade, scripts/normalize-etapa-oportunidades.ts).
-- Se o CHECK entrasse primeiro, o DEFAULT da própria coluna passaria a violar
-- o novo constraint em qualquer INSERT que o usasse — corrigido para a 1ª
-- etapa oficial atual (ETAPAS_FUNIL[0], constants.ts) antes do CHECK existir.
-- Nenhuma linha existente é tocada (0 linhas em produção hoje) — só o
-- DEFAULT de INSERTs futuros muda.
-- ---------------------------------------------------------------------------
alter table public.oportunidades
  alter column etapa set default 'Apresentação inicial enviada';

-- ---------------------------------------------------------------------------
-- oportunidades.etapa — ETAPAS_FUNIL (constants.ts).
-- ---------------------------------------------------------------------------
alter table public.oportunidades
  add constraint oportunidades_etapa_valida check (etapa in (
    'Apresentação inicial enviada','Interesse confirmado','Reunião agendada',
    'Diagnóstico em andamento','Proposta solicitada','Proposta enviada',
    'Negociação','Ganho','Perdido'
  )) not valid;

alter table public.oportunidades
  add constraint oportunidades_prioridade_valida check (prioridade in ('Alta','Média','Baixa')) not valid;

-- ---------------------------------------------------------------------------
-- negocios.status — STATUS_NEGOCIO (constants.ts). negocios.moeda — MOEDAS.
-- ---------------------------------------------------------------------------
alter table public.negocios
  add constraint negocios_status_valido check (status in (
    'Proposta em preparação','Proposta enviada','Em negociação','Aguardando retorno',
    'Reunião de negociação agendada','Ajuste de proposta solicitado','Aprovada',
    'Ganha','Perdida','Pausada'
  )) not valid;

alter table public.negocios
  add constraint negocios_prioridade_valida check (prioridade in ('Alta','Média','Baixa')) not valid;

alter table public.negocios
  add constraint negocios_moeda_valida check (moeda in ('BRL','USD','EUR')) not valid;

-- ---------------------------------------------------------------------------
-- tarefas.status — STATUS_TAREFA (constants.ts).
-- ---------------------------------------------------------------------------
alter table public.tarefas
  add constraint tarefas_status_valido check (status in (
    'Aberta','Em andamento','Concluída','Cancelada','Vencida'
  )) not valid;

alter table public.tarefas
  add constraint tarefas_prioridade_valida check (prioridade in ('Alta','Média','Baixa')) not valid;

-- ---------------------------------------------------------------------------
-- Validação do dado já existente — confirmado ao vivo, antes desta migration,
-- que nenhuma linha viola nenhum CHECK acima (0 exceções em todas as
-- consultas de conferência). VALIDATE CONSTRAINT aqui é uma formalidade que
-- fecha o ciclo (constraint deixa de aparecer como "NOT VALIDATED" em
-- introspecção), não uma correção de dado.
-- ---------------------------------------------------------------------------
alter table public.contatos validate constraint contatos_status_valido;
alter table public.contatos validate constraint contatos_prioridade_valida;
alter table public.empresas validate constraint empresas_status_valido;
alter table public.empresas validate constraint empresas_prioridade_valida;
alter table public.oportunidades validate constraint oportunidades_etapa_valida;
alter table public.oportunidades validate constraint oportunidades_prioridade_valida;
alter table public.negocios validate constraint negocios_status_valido;
alter table public.negocios validate constraint negocios_prioridade_valida;
alter table public.negocios validate constraint negocios_moeda_valida;
alter table public.tarefas validate constraint tarefas_status_valido;
alter table public.tarefas validate constraint tarefas_prioridade_valida;

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- alter table public.contatos drop constraint if exists contatos_status_valido;
-- alter table public.contatos drop constraint if exists contatos_prioridade_valida;
-- alter table public.empresas drop constraint if exists empresas_status_valido;
-- alter table public.empresas drop constraint if exists empresas_prioridade_valida;
-- alter table public.oportunidades drop constraint if exists oportunidades_etapa_valida;
-- alter table public.oportunidades drop constraint if exists oportunidades_prioridade_valida;
-- alter table public.negocios drop constraint if exists negocios_status_valido;
-- alter table public.negocios drop constraint if exists negocios_prioridade_valida;
-- alter table public.negocios drop constraint if exists negocios_moeda_valida;
-- alter table public.tarefas drop constraint if exists tarefas_status_valido;
-- alter table public.tarefas drop constraint if exists tarefas_prioridade_valida;
-- ============================================================================
