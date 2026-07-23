-- Motivos estruturados da perda (checkboxes) — reorganização de status/motivos
-- de perda de contatos, oportunidades e negócios.
--
-- Diagnóstico: `contatos`/`oportunidades`/`negocios` já têm `motivo_perda text`
-- (migrations 20260707120000_negocios.sql e
-- 20260711120000_motivo_perda_contatos_oportunidades.sql) — um único campo de
-- texto livre, usado até aqui como a própria justificativa da perda. A nova
-- regra de negócio exige motivo(s) ESTRUTURADO(s) (lista oficial fixa,
-- múltipla escolha), com o texto livre passando a ser só uma observação
-- complementar opcional. Não existe hoje nenhuma coluna array/lista reutilizável
-- para isso — por isso esta migration ADICIONA `perda_motivos text[]`, sem
-- remover nem renomear `motivo_perda` (reaproveitado como observação
-- complementar, evitando criar uma coluna extra só para isso).
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não remove nem renomeia
-- nenhuma coluna existente, não altera nenhum dado, não altera RLS (colunas
-- novas em tabela existente herdam a política de linha já vigente — RLS atua
-- por linha, não por coluna).
--
-- Constraint deliberadamente NÃO adicionada: nenhuma coluna "tipo enum" deste
-- schema (contatos.status, contatos.prioridade, oportunidades.etapa,
-- negocios.status) tem CHECK restringindo valores — todas são validadas só na
-- aplicação (2 camadas aqui: CRM e extensão, ambas contra MOTIVOS_PERDA em
-- src/lib/crm/situacao.ts). Um CHECK em perda_motivos seria a primeira
-- exceção a essa convenção e exigiria nova migration a cada motivo adicionado
-- — mantido consistente com o padrão já estabelecido.
--
-- Tipo: `text[]` (não jsonb) — mesmo padrão de contatos.canais_conversa
-- (20260708140000), incluindo o índice GIN equivalente abaixo.
--
-- Rollback (se necessário, antes de qualquer dado real ser gravado):
-- `alter table public.contatos drop column if exists perda_motivos; alter
-- table public.oportunidades drop column if exists perda_motivos; alter table
-- public.negocios drop column if exists perda_motivos;` — seguro, nenhuma
-- outra tabela referencia esta coluna (sem FK).
--
-- NÃO APLICADA — só criada. Aplicar via `supabase db push` (ou o mesmo
-- caminho de Management API já documentado no projeto) somente após
-- autorização explícita, e só depois disso rodar o backfill de dados antigos
-- (scripts/backfill-perdidos-contatos.ts, dry-run primeiro).

alter table public.contatos
  add column if not exists perda_motivos text[] not null default '{}';
comment on column public.contatos.perda_motivos is
  'Motivos estruturados da perda (checkboxes) — valores oficiais: sem_fit, sem_interesse, sem_resposta, concorrente, orcamento_cancelado, projeto_suspenso, saiu_da_empresa, nao_e_decisor, solucao_interna, outro (ver MOTIVOS_PERDA em src/lib/crm/situacao.ts). motivo_perda (texto livre, coluna já existente) passa a ser só a observação complementar opcional.';

alter table public.oportunidades
  add column if not exists perda_motivos text[] not null default '{}';
comment on column public.oportunidades.perda_motivos is
  'Mesma estrutura de contatos.perda_motivos — ver comentário lá.';

alter table public.negocios
  add column if not exists perda_motivos text[] not null default '{}';
comment on column public.negocios.perda_motivos is
  'Mesma estrutura de contatos.perda_motivos — ver comentário lá.';

create index if not exists contatos_perda_motivos_idx on public.contatos using gin (perda_motivos);
