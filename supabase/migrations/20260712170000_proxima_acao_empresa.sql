-- Próxima ação comercial editável por empresa — hoje a "próxima ação" da
-- página da Empresa (ver getProximaAcaoEmpresa em src/lib/crm/situacao.ts) é
-- só um TEXTO DERIVADO automaticamente do status dos contatos, sem nenhuma
-- estrutura própria: não há campo/tabela que o usuário possa editar,
-- concluir, reagendar ou cancelar (confirmado por diagnóstico).
--
-- Esta tabela guarda, por empresa, uma ação manual (criada/editada pelo
-- usuário) que PREVALECE sobre a sugestão automática enquanto estiver
-- pendente — a automação nunca sobrescreve silenciosamente uma ação manual
-- (ver `origem` abaixo; a leitura desse campo pela aplicação decide qual
-- fonte exibir, esta migration só guarda o dado).
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não altera nenhuma tabela
-- existente, não apaga dados, não remove nada.

create table if not exists public.proxima_acao_empresa (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  descricao text not null,
  contato_id uuid references public.contatos(id) on delete set null,
  proximo_contato_sugerido_id uuid references public.contatos(id) on delete set null,
  data_prevista date,
  hora time,
  responsavel_id uuid references public.responsaveis(id) on delete set null,
  prioridade text not null default 'Média',
  observacoes text,
  status text not null default 'pendente',
  origem text not null default 'manual',
  criado_por uuid references public.responsaveis(id) on delete set null,
  atualizado_por uuid references public.responsaveis(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_proxima_acao_empresa_updated
  before update on public.proxima_acao_empresa
  for each row execute function public.update_updated_at_column();

-- Uma empresa pode ter várias ações no histórico (concluídas/canceladas), mas
-- a aplicação só deve tratar a mais recente "pendente"/"reagendada" como a
-- ação vigente — índice parcial para essa consulta ser rápida sem varrer
-- linhas encerradas.
create index if not exists proxima_acao_empresa_empresa_idx
  on public.proxima_acao_empresa(empresa_id, data_prevista);
create index if not exists proxima_acao_empresa_vigente_idx
  on public.proxima_acao_empresa(empresa_id, created_at desc)
  where status in ('pendente', 'reagendada');

grant select, insert, update, delete on public.proxima_acao_empresa to anon, authenticated;
grant all on public.proxima_acao_empresa to service_role;
alter table public.proxima_acao_empresa enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'proxima_acao_empresa' and policyname = 'open proxima_acao_empresa'
  ) then
    create policy "open proxima_acao_empresa" on public.proxima_acao_empresa for all using (true) with check (true);
  end if;
end $$;

comment on table public.proxima_acao_empresa is
  'Próxima ação comercial editável por empresa (criar/editar/concluir/reagendar/cancelar pelo usuário). status: pendente | concluida | reagendada | cancelada. origem: manual | automatica — uma ação manual pendente/reagendada sempre prevalece sobre sugestão automática (regra aplicada pela aplicação, não pelo banco).';
