-- Reconstrução da detecção de contatos entre LinkedIn e CRM (tarefa de
-- 2026-07-19) — adiciona duas colunas GERADAS (mantidas automaticamente pelo
-- Postgres em todo INSERT/UPDATE, sem precisar de trigger nem script de
-- manutenção separado):
--
-- 1. `contatos.linkedin_chave` — chave AGRESSIVA de comparação (sem acento,
--    pontuação, hífen ou espaço, minúscula) a partir de
--    `linkedin_normalizado`. MESMA regra de
--    `src/lib/crm/linkedinIdentity.ts` (calcularChaveComparacaoSlug) e do
--    espelho em "LinkedIn Profile Extension/linkedin-utils.js". Permite um
--    lookup EXATO indexado (`.eq("linkedin_chave", chave)`) em vez do
--    fallback por ILIKE hoje usado quando `linkedin_normalizado` ainda não
--    foi preenchido (ver `buscarContatoPorLinkedinBruto`,
--    background.js) — mais rápido e imune a qualquer diferença de
--    encoding/hífen/acento entre o valor gravado e o slug atual do perfil.
--
-- 2. `contatos.nome_normalizado` — mesma régua de
--    `src/lib/crm/dedupe.ts` (normalizeNomeChave): sem acento, minúscula,
--    espaços colapsados. Usado para acelerar a busca por nome (níveis 3/4 de
--    `handleGetContact`, hoje um ILIKE do primeiro token + comparação exata
--    no cliente) e para a deduplicação por nome+empresa na importação.
--
-- Nenhum dado existente é alterado por este ALTER TABLE em si — as duas
-- colunas são calculadas a partir de colunas já existentes (`linkedin_normalizado`,
-- `nome`), nunca gravadas por fora. Aditiva, reversível, idempotente
-- (IF NOT EXISTS). Não altera RLS, não altera `linkedin`/`linkedin_normalizado`/
-- `nome`, não torna nenhum campo obrigatório, não faz drop de nada.
--
-- Índices propositalmente NÃO-únicos (mesmo padrão conservador já usado por
-- `contatos_linkedin_normalizado_idx`, ver
-- 20260710150000_contatos_linkedin_normalizado.sql): aplicar um índice ÚNICO
-- em `linkedin_chave` exigiria primeiro rodar a auditoria de colisões
-- (scripts/backfill-linkedin-normalizado.ts --auditar-colisoes, Seção 16 do
-- pedido) e resolver manualmente qualquer duplicidade real encontrada — nunca
-- decidir isso automaticamente nesta migration. Um índice único equivalente
-- pode ser criado numa migration SEPARADA depois dessa auditoria confirmar
-- 0 colisões.
--
-- Rollback:
-- drop index if exists public.contatos_linkedin_chave_idx;
-- drop index if exists public.contatos_nome_normalizado_idx;
-- alter table public.contatos drop column if exists linkedin_chave;
-- alter table public.contatos drop column if exists nome_normalizado;
-- drop function if exists public.immutable_unaccent(text);
-- -- a extensão unaccent não é removida por padrão (pode já estar em uso por
-- -- outra coisa) — remover manualmente só se confirmado que nada mais depende
-- -- dela: drop extension if exists unaccent;
--
-- NÃO APLICADA — só criada. Aplicar somente após autorização explícita.

create extension if not exists unaccent;

-- unaccent() da extensão é STABLE (depende da configuração de dicionário de
-- texto ativa), não IMMUTABLE — colunas GERADAS exigem uma expressão
-- IMMUTABLE. Wrapper padrão do Postgres para este caso (fixa o dicionário
-- "unaccent" em tempo de definição da função, tornando o resultado
-- determinístico para uma mesma entrada).
create or replace function public.immutable_unaccent(text)
returns text as $$
  select unaccent('unaccent', $1);
$$ language sql immutable;

alter table public.contatos
  add column if not exists linkedin_chave text
  generated always as (
    regexp_replace(lower(public.immutable_unaccent(coalesce(linkedin_normalizado, ''))), '[^a-z0-9]', '', 'g')
  ) stored;

comment on column public.contatos.linkedin_chave is
  'Chave agressiva de comparação (sem acento/pontuação/hífen/espaço, minúscula) derivada de linkedin_normalizado — MESMA regra de src/lib/crm/linkedinIdentity.ts (calcularChaveComparacaoSlug). Só para comparação/lookup, nunca para exibição. Coluna gerada (mantida automaticamente); nunca gravar diretamente.';

create index if not exists contatos_linkedin_chave_idx
  on public.contatos (linkedin_chave)
  where linkedin_chave <> '';

alter table public.contatos
  add column if not exists nome_normalizado text
  generated always as (
    regexp_replace(trim(lower(public.immutable_unaccent(coalesce(nome, '')))), '\s+', ' ', 'g')
  ) stored;

comment on column public.contatos.nome_normalizado is
  'Nome normalizado para comparação (sem acento, minúscula, espaços colapsados) — MESMA regra de src/lib/crm/dedupe.ts (normalizeNomeChave). Só para comparação/lookup, nunca para exibição. Coluna gerada (mantida automaticamente); nunca gravar diretamente.';

create index if not exists contatos_nome_normalizado_idx
  on public.contatos (nome_normalizado)
  where nome_normalizado <> '';
