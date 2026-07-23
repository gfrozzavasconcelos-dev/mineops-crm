-- Migration CORRETIVA — substitui o campo singular `contatos.servico_produto`
-- (migration 20260716120000_contatos_servico_produto.sql) por um campo
-- MULTIVALORADO. Diagnóstico desta tarefa: aquela migration nunca chegou a
-- ser aplicada no banco real; o código (schemaFlags.ts) já tratava a coluna
-- como indisponível e descartava silenciosamente qualquer edição antes de
-- enviar ao Supabase — por isso a coluna da tela de Contatos "não funcionava",
-- apesar do seletor responder visualmente. Esta migration não desfaz nenhum
-- dado real (a coluna antiga nunca existiu no banco), apenas substitui a
-- estrutura planejada antes que qualquer uma chegasse a ser aplicada.
--
-- 20260716120000_contatos_servico_produto.sql fica mantida no histórico como
-- registro (nunca aplicada, nunca deve ser aplicada) — não editar migration
-- antiga; esta é a nova migration corretiva.
--
-- Modelo novo: um contato pode ter nenhum, um, ou os dois produtos/serviços
-- simultaneamente (antes era seleção única). Tipo `text[]` — mesmo padrão já
-- usado em contatos.perda_motivos (20260713100000) e contatos.canais_conversa
-- (20260708140000), incluindo o índice GIN equivalente.
--
-- Sem CHECK constraint de valores (mesma convenção de status/prioridade/etapa/
-- perda_motivos neste schema — validação só na aplicação, ver
-- SERVICOS_PRODUTOS_CONTATO em src/lib/crm/constants.ts e
-- normalizarServicosProduto em src/lib/crm/dedupe.ts). Um CHECK aqui seria a
-- primeira exceção a essa convenção.
--
-- Compatibilidade defensiva: o bloco DO abaixo só executa a migração de dados
-- de `servico_produto` -> `servicos_produtos` SE a coluna antiga existir no
-- banco (cobre a hipótese, não confirmada, de alguém ter aplicado a migration
-- 20260716120000 manualmente fora deste registro) — nesse caso:
--   null           -> '{}'
--   'SIMUL8'       -> '{SIMUL8}'
--   'Consultoria'  -> '{Consultoria}'
-- Nenhum outro campo é alterado. Nenhuma linha é criada/excluída.
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS / IF EXISTS). Não altera
-- RLS (RLS atua por linha, não por coluna).
--
-- Rollback (antes de qualquer dado real ser gravado):
-- `alter table public.contatos drop column if exists servicos_produtos;`
-- — seguro, nenhuma outra tabela referencia esta coluna (sem FK). Rollback
-- APÓS gravação real de dados perderia os valores (sem snapshot, não é
-- possível reconstituir servico_produto a partir de servicos_produtos com
-- mais de 1 elemento) — ver seção de backfill/auditoria antes de aplicar.
--
-- NÃO APLICADA — só criada. Aplicar via `supabase db push` (ou o mesmo
-- caminho de Management API já documentado no projeto) somente após
-- autorização explícita.

alter table public.contatos
  add column if not exists servicos_produtos text[] not null default '{}';

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'contatos' and column_name = 'servico_produto'
  ) then
    update public.contatos
    set servicos_produtos = case
      when servico_produto = 'SIMUL8' then array['SIMUL8']
      when servico_produto = 'Consultoria' then array['Consultoria']
      else '{}'
    end
    where servicos_produtos = '{}';

    alter table public.contatos drop column servico_produto;
  end if;
end $$;

comment on column public.contatos.servicos_produtos is
  'Serviços/produtos de interesse do contato — array multivalorado, valores oficiais "SIMUL8"/"Consultoria" (ver SERVICOS_PRODUTOS_CONTATO em src/lib/crm/constants.ts). Nenhum valor definido = array vazio (nunca null). Validado só na aplicação, sem CHECK constraint — mesmo padrão de status/prioridade/etapa/perda_motivos neste schema. Contatos existentes ficam com array vazio até o backfill de SIMUL8 (ver script/migration de backfill separado) ser autorizado e executado.';

create index if not exists contatos_servicos_produtos_idx on public.contatos using gin (servicos_produtos);
