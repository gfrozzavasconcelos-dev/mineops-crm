-- ---------------------------------------------------------------------------
-- Fase 3 (autenticação) / Fase 2 do plano de RLS (docs/plano-rls-crm-simul8.md)
-- Vincula a tabela `responsaveis` (já existente, cadastro de nomes) a contas
-- reais do Supabase Auth (`auth.users`), e adiciona o perfil de acesso de
-- cada responsável — os 4 perfis já descritos no CLAUDE.md (seção 12):
-- Administrador, Diretor, Comercial, Visualizador.
--
-- Aditivo e reversível: só adiciona colunas (com default seguro) a uma tabela
-- existente. Não toca em RLS, não remove nada, não exige nenhum dado prévio.
-- `auth_user_id` fica NULL para todo responsável que ainda não tiver uma
-- conta de login criada — o cadastro de responsáveis continua funcionando
-- exatamente como hoje até que cada um seja vinculado manualmente.
--
-- NÃO APLICAR sem autorização explícita do usuário (regra do CLAUDE.md,
-- seção 4.1 — migration no Supabase é ação sensível). Aplicar com
-- `supabase db push` (ou equivalente administrativo) só depois de revisar.
-- ---------------------------------------------------------------------------

alter table public.responsaveis
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null,
  add column if not exists perfil_acesso text not null default 'Comercial';

alter table public.responsaveis
  drop constraint if exists responsaveis_perfil_acesso_check;
alter table public.responsaveis
  add constraint responsaveis_perfil_acesso_check
  check (perfil_acesso in ('Administrador', 'Diretor', 'Comercial', 'Visualizador'));

-- Um responsável só pode estar vinculado a UMA conta de login (mas várias
-- linhas podem seguir com auth_user_id NULL — ainda sem conta criada).
create unique index if not exists responsaveis_auth_user_id_key
  on public.responsaveis (auth_user_id)
  where auth_user_id is not null;

comment on column public.responsaveis.auth_user_id is
  'FK opcional para auth.users.id — vincula este responsável a uma conta real de login. NULL = responsável cadastrado mas sem conta própria ainda (ver CLAUDE.md seção 12 e docs/plano-rls-crm-simul8.md).';
comment on column public.responsaveis.perfil_acesso is
  'Perfil de acesso do responsável: Administrador, Diretor, Comercial ou Visualizador (CLAUDE.md seção 12). Default "Comercial" para não bloquear cadastros existentes.';

-- ---------------------------------------------------------------------------
-- Rollback (se necessário reverter esta migration):
--
-- drop index if exists public.responsaveis_auth_user_id_key;
-- alter table public.responsaveis drop constraint if exists responsaveis_perfil_acesso_check;
-- alter table public.responsaveis drop column if exists perfil_acesso;
-- alter table public.responsaveis drop column if exists auth_user_id;
-- ---------------------------------------------------------------------------
