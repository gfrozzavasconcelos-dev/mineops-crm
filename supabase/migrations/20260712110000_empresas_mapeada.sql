-- Adiciona `empresas.mapeada` — status booleano específico de empresa, distinto
-- da quantidade de contatos cadastrados. Substitui, no Dashboard, o card
-- "Empresas sem contatos" (baseado em contagem de contatos) por "Empresas não
-- mapeadas" (baseado neste novo campo), evitando inferir automaticamente que uma
-- empresa está mapeada apenas porque possui contatos vinculados.
--
-- NOT NULL DEFAULT false segue o mesmo padrão já usado para os booleanos de
-- negocios (inclui_suporte/inclui_treinamento/inclui_consultoria, ver
-- 20260707120000_negocios.sql) — todas as linhas existentes recebem `false`
-- (não mapeada) na própria migration, nunca ficando nulas. A leitura no
-- frontend ainda trata ausência/valor não-verdadeiro como "não mapeada" por
-- segurança (ver isEmpresaNaoMapeada em situacao.ts).
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não altera dados reais em
-- massa (só define um valor padrão para linhas existentes, sem inferir a partir
-- de contatos), não altera RLS/policies, não faz drop de nada.

alter table public.empresas
  add column if not exists mapeada boolean not null default false;

comment on column public.empresas.mapeada is
  'Empresa já mapeada pela equipe comercial (independente de possuir contatos cadastrados). NOT NULL DEFAULT false — nunca nula; frontend trata qualquer valor não-verdadeiro como "não mapeada".';

create index if not exists empresas_mapeada_idx on public.empresas(mapeada);
