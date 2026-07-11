-- Vínculo N:N entre tarefas e contatos — uma tarefa pode envolver nenhum, um ou
-- vários contatos da mesma empresa (antes só existia `tarefas.contato_id`,
-- singular). Mesmo padrão já usado em `negocios_contatos`
-- (20260707120000_negocios.sql): tabela de junção simples, sem coluna extra,
-- delete-all-then-reinsert feito pela aplicação a cada salvamento.
--
-- Compatibilidade com `tarefas.contato_id` (legado):
-- - NÃO removido nesta migration — continua existindo no banco, sem dados
--   apagados. Verificado antes desta migration: 0 linhas em `tarefas` tinham
--   `contato_id` preenchido no ambiente atual, então não há necessidade de
--   backfill de dados reais agora. Caso outro ambiente tenha linhas com
--   `contato_id` preenchido, o backfill abaixo (idempotente, aditivo) copia
--   esses vínculos para `tarefa_contatos` sem apagar `contato_id`.
-- - A aplicação (frontend) passa a ler/escrever exclusivamente via
--   `tarefa_contatos` a partir desta tarefa — `tarefas.contato_id` fica
--   congelado (não é mais escrito), mantido só por compatibilidade histórica/
--   necessidade futura de auditoria. Pode ser removido em uma migration futura
--   separada, após confirmação, se ficar comprovadamente sem uso.
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não altera RLS de outras
-- tabelas, não faz drop de nada, não apaga dados.

create table if not exists public.tarefa_contatos (
  id uuid primary key default gen_random_uuid(),
  tarefa_id uuid not null references public.tarefas(id) on delete cascade,
  contato_id uuid not null references public.contatos(id) on delete cascade,
  created_at timestamptz not null default now()
);

create unique index if not exists tarefa_contatos_uniq on public.tarefa_contatos(tarefa_id, contato_id);
create index if not exists tarefa_contatos_tarefa_idx on public.tarefa_contatos(tarefa_id);
create index if not exists tarefa_contatos_contato_idx on public.tarefa_contatos(contato_id);

grant select, insert, update, delete on public.tarefa_contatos to anon, authenticated;
grant all on public.tarefa_contatos to service_role;
alter table public.tarefa_contatos enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'tarefa_contatos' and policyname = 'open tarefa_contatos'
  ) then
    create policy "open tarefa_contatos" on public.tarefa_contatos for all using (true) with check (true);
  end if;
end $$;

-- Backfill aditivo: preserva qualquer vínculo legado já existente via
-- `tarefas.contato_id`, sem apagar a coluna nem os dados nela. Idempotente
-- (ON CONFLICT DO NOTHING via índice único acima).
insert into public.tarefa_contatos (tarefa_id, contato_id)
select t.id, t.contato_id
from public.tarefas t
where t.contato_id is not null
on conflict (tarefa_id, contato_id) do nothing;

comment on table public.tarefa_contatos is
  'Vínculo N:N entre tarefas e contatos (uma tarefa pode envolver 0, 1 ou vários contatos da mesma empresa). Substitui tarefas.contato_id (mantido só por compatibilidade histórica, não mais escrito pela aplicação).';
