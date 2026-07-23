-- Adiciona contatos.linkedin_normalizado — coluna de matching usada pela
-- extensão Chrome (LinkedIn Connector, ver chrome-extension/README.md) para
-- localizar um contato pelo SLUG do perfil do LinkedIn (ex.: "joao-silva"),
-- sem depender de como a URL foi originalmente digitada/importada.
--
-- Guarda SOMENTE o slug (não a URL completa) — decisão tomada nesta tarefa
-- (ver chrome-extension/README.md e docs/lista-tabelas-colunas-supabase.md):
--   "https://www.linkedin.com/in/joao-silva/?trk=abc"  ->  "joao-silva"
--
-- Por que não é redundante com o índice único já existente em `linkedin`
-- (contatos_linkedin_uniq, na migration base): aquele índice é só
-- lower(linkedin) — não remove protocolo, "www.", barra final nem query
-- string, então "https://linkedin.com/in/x" e "https://www.linkedin.com/in/x/"
-- contam como valores DIFERENTES hoje, mesmo sendo o mesmo perfil. A extensão
-- precisa de uma chave de matching mais estrita, daí a nova coluna.
--
-- Não cria coluna "empresa": decisão desta tarefa (ver chrome-extension/README.md,
-- seção 2, e docs/lista-tabelas-colunas-supabase.md) foi usar a relação já
-- existente contatos.empresa_id -> empresas.id em vez de duplicar a empresa
-- como texto solto — um campo "empresa" deixaria contatos cadastrados pela
-- extensão invisíveis para as telas/indicadores por empresa (Dashboard,
-- /empresas). Resolver/criar o empresa_id a partir do nome extraído do
-- LinkedIn é uma etapa futura e separada, ainda não implementada.
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não altera dados
-- existentes, não altera RLS/policies, não torna nenhum campo obrigatório,
-- não faz drop de nada.
--
-- Índice NÃO-único de propósito: uma verificação de duplicidade (ver
-- scripts/backfill-linkedin-normalizado.ts, modo dry-run) encontrou 1
-- colisão real já existente na base atual (dois contatos diferentes cujo
-- linkedin normaliza para o mesmo slug "carzinocelsolopes123") — criar um
-- índice ÚNICO agora quebraria a migration. Depois que essa duplicidade for
-- revisada e resolvida manualmente (e o preenchimento retroativo confirmar
-- 0 colisões), um índice único equivalente pode ser criado numa migration
-- separada.

alter table public.contatos
  add column if not exists linkedin_normalizado text;

comment on column public.contatos.linkedin_normalizado is
  'Slug do perfil do LinkedIn (ex.: "joao-silva"), sem protocolo/domínio/query/barra final, sempre em minúsculas. Usado pela extensão Chrome (LinkedIn Connector) para localizar o contato independentemente do formato salvo em `linkedin`. Preenchido retroativamente por scripts/backfill-linkedin-normalizado.ts. Ainda NÃO é único — ver nota de duplicidade nesta migration.';

create index if not exists contatos_linkedin_normalizado_idx
  on public.contatos (linkedin_normalizado)
  where linkedin_normalizado is not null;
