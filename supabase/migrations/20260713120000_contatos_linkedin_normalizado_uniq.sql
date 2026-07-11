-- Torna contatos.linkedin_normalizado único entre valores não-nulos.
--
-- A migration anterior (20260710150000_contatos_linkedin_normalizado.sql)
-- criou a coluna com índice NÃO-único de propósito: havia 1 colisão real
-- confirmada no dataset (dois contatos diferentes normalizando para
-- "carzinocelsolopes123"), e um índice único quebraria a migration.
--
-- Diagnóstico feito nesta tarefa (auditoria da extensão Chrome, 2026-07-11):
-- 2864 contatos têm linkedin_normalizado preenchido, 0 slugs duplicados —
-- a colisão documentada não existe mais (resolvida manualmente em sessão
-- anterior, fora desta migration). O pré-requisito da migration anterior
-- está satisfeito.
--
-- Por que isto importa (achado CRÍTICO desta auditoria): sem uma restrição
-- de unicidade no BANCO, duas chamadas concorrentes de
-- CREATE_CONTACT_IF_NOT_EXISTS para o mesmo perfil do LinkedIn (duas abas,
-- duas instalações da extensão, duas máquinas) podiam criar dois contatos
-- duplicados — a checagem "já existe?" feita pela extensão antes do INSERT
-- não fecha essa corrida sozinha. Um guard em memória foi adicionado em
-- chrome-extension/background.js (serializa chamadas concorrentes dentro da
-- MESMA instalação/service worker), mas ele não cobre duas instalações ou
-- máquinas diferentes — só o banco pode garantir isso de verdade.
--
-- Guarda de segurança: a migration FALHA (não aplica nada) se qualquer
-- duplicidade nova tiver aparecido entre o diagnóstico acima e o momento em
-- que isto for executado — nunca tenta escolher/mesclar um registro sozinha.
--
-- Aditiva/substitutiva sem perda de dados: troca um índice não-único por um
-- único sobre a MESMA coluna — não remove nem altera nenhum dado. Reversível
-- (dropar o índice único e recriar o não-único, se necessário).

do $$
declare
  duplicados int;
begin
  select count(*) into duplicados
  from (
    select linkedin_normalizado
    from public.contatos
    where linkedin_normalizado is not null
    group by linkedin_normalizado
    having count(*) > 1
  ) t;
  if duplicados > 0 then
    raise exception
      'Não é possível criar o índice único: % slug(s) de linkedin_normalizado ainda duplicado(s). Resolva manualmente no CRM antes de aplicar esta migration.',
      duplicados;
  end if;
end $$;

drop index if exists public.contatos_linkedin_normalizado_idx;

create unique index if not exists contatos_linkedin_normalizado_uniq
  on public.contatos (linkedin_normalizado)
  where linkedin_normalizado is not null;

comment on column public.contatos.linkedin_normalizado is
  'Slug do perfil do LinkedIn (ex.: "joao-silva"), sem protocolo/domínio/query/barra final, sempre em minúsculas. Usado pela extensão Chrome (LinkedIn Connector) para localizar o contato independentemente do formato salvo em `linkedin`. Único entre valores não-nulos desde 2026-07-13 (duplicidade histórica resolvida) — ver índice contatos_linkedin_normalizado_uniq.';
