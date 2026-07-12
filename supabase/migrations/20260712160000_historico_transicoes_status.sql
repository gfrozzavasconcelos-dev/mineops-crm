-- Histórico de transições de status de contato — não existia nenhuma estrutura
-- equivalente (confirmado por diagnóstico: nenhuma coluna status_anterior/
-- status_novo/data_transicao em nenhuma tabela; `updated_at` é sobrescrito a
-- cada update, sem preservar o valor anterior).
--
-- Objetivo: dar base a indicadores de taxa de conversão e tempo por etapa
-- (fase futura, ainda não implementada) e a uma trilha de auditoria de quem
-- mudou o status de um contato, quando e por onde.
--
-- Escopo desta migration: só contato.status (não inclui etapa_anterior/
-- etapa_nova de um funil unificado — decisão explícita de não mexer nisso por
-- ora). Registra a origem da alteração (página do contato, da empresa,
-- Atividades de hoje, extensão do LinkedIn, automação, importação, manual).
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não altera nenhuma tabela
-- existente, não apaga dados, não remove nada.

create table if not exists public.historico_transicoes_status (
  id uuid primary key default gen_random_uuid(),
  contato_id uuid not null references public.contatos(id) on delete cascade,
  empresa_id uuid references public.empresas(id) on delete set null,
  status_anterior text,
  status_novo text not null,
  data_transicao timestamptz not null default now(),
  responsavel_id uuid references public.responsaveis(id) on delete set null,
  origem_alteracao text not null default 'manual',
  observacao text,
  created_at timestamptz not null default now()
);

create index if not exists historico_transicoes_status_contato_idx
  on public.historico_transicoes_status(contato_id, data_transicao desc);
create index if not exists historico_transicoes_status_empresa_idx
  on public.historico_transicoes_status(empresa_id, data_transicao desc);
create index if not exists historico_transicoes_status_data_idx
  on public.historico_transicoes_status(data_transicao desc);

grant select, insert on public.historico_transicoes_status to anon, authenticated;
grant all on public.historico_transicoes_status to service_role;
alter table public.historico_transicoes_status enable row level security;

-- Histórico é só-acréscimo (nunca update/delete pela aplicação) — nem update
-- nem delete são concedidos a anon/authenticated, só select+insert.
do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'historico_transicoes_status' and policyname = 'open historico_transicoes_status select/insert'
  ) then
    create policy "open historico_transicoes_status select/insert" on public.historico_transicoes_status
      for all using (true) with check (true);
  end if;
end $$;

comment on table public.historico_transicoes_status is
  'Trilha de auditoria de mudanças de contatos.status — só-acréscimo, nunca apagado quando o contato retorna a uma etapa anterior. origem_alteracao registra de onde partiu a mudança (pagina_contato, pagina_empresa, atividades_hoje, extensao_linkedin, automacao, importacao, manual).';
comment on column public.historico_transicoes_status.origem_alteracao is
  'Valor livre (não enum) para não exigir migration a cada novo ponto de escrita: pagina_contato | pagina_empresa | atividades_hoje | extensao_linkedin | automacao | importacao | manual.';
