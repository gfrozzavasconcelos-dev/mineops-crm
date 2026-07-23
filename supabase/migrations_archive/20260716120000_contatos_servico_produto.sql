-- Campo "Serviço/Produto" do contato — qualifica se a prospecção é para o
-- software SIMUL8 ou para Consultoria (EC Projetos vende os dois). Não existia
-- nenhuma coluna equivalente (confirmado por diagnóstico: nenhuma menção a
-- "serviço"/"produto" em nenhuma migration existente).
--
-- Tipo: TEXT nullable, SEM CHECK constraint — mesmo padrão já estabelecido em
-- contatos.status/prioridade/etapa (ver nota em
-- 20260713100000_perda_motivos.sql): nenhuma coluna "tipo enum" deste schema
-- tem CHECK restringindo valores, validação sempre só na aplicação (2 camadas:
-- CRM em src/lib/crm/constants.ts SERVICOS_PRODUTOS_CONTATO, e a extensão
-- Chrome/LinkedIn Profile Extension quando aplicável). Um CHECK aqui seria a
-- primeira exceção a essa convenção e exigiria nova migration a cada valor
-- novo — mantido consistente com o padrão já estabelecido.
--
-- Nullable, sem default e sem backfill — contatos existentes permanecem com
-- null (nunca inventa um valor para dado que não existia antes).
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não altera nenhum dado
-- existente, não altera RLS (coluna nova em tabela existente herda a política
-- de linha já vigente — RLS atua por linha, não por coluna).
--
-- Valores válidos (aplicação): 'SIMUL8' | 'Consultoria' | null.
--
-- Rollback (se necessário, antes de qualquer dado real ser gravado):
-- `alter table public.contatos drop column if exists servico_produto;`
-- — seguro, nenhuma outra tabela referencia esta coluna (sem FK).
--
-- NÃO APLICADA — só criada. Aplicar via `supabase db push` (ou o mesmo
-- caminho de Management API já documentado no projeto) somente após
-- autorização explícita. Sem backfill automático previsto nem necessário.

alter table public.contatos
  add column if not exists servico_produto text;

comment on column public.contatos.servico_produto is
  'Serviço/Produto de interesse do contato — "SIMUL8" | "Consultoria" | null (sem valor definido). Validado só na aplicação (SERVICOS_PRODUTOS_CONTATO em src/lib/crm/constants.ts), sem CHECK constraint — mesmo padrão de status/prioridade/etapa neste schema. Contatos existentes permanecem null (sem backfill).';
