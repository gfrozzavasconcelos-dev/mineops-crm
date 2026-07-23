-- Backfill de DADOS (não é migration de schema — por isso mora fora de
-- supabase/migrations/, para nunca ser aplicado automaticamente por um
-- `supabase db push`). Atribui SIMUL8 como produto de interesse a TODOS os
-- contatos existentes, preservando Consultoria em quem já a possuir.
--
-- Operação SET-BASED (1 único UPDATE, sem loop por contato, sem N+1, sem
-- update individual) — atende à exigência de eficiência/segurança do pedido.
-- Idempotente: rodar de novo depois de já aplicado não altera nada (o WHERE
-- já exclui quem tem SIMUL8).
--
-- PRÉ-REQUISITO: supabase/migrations/20260717090000_contatos_servicos_produtos.sql
-- precisa estar APLICADA antes de rodar o UPDATE real (a coluna
-- `servicos_produtos` precisa existir). A PRÉVIA abaixo também depende da
-- coluna existir.
--
-- Regra de transformação:
--   []                     -> ['SIMUL8']
--   null                   -> ['SIMUL8']            (não deveria ocorrer — a coluna é NOT NULL DEFAULT '{}')
--   ['SIMUL8']              -> ['SIMUL8']             (sem alteração)
--   ['Consultoria']         -> ['SIMUL8','Consultoria']
--   ['SIMUL8','Consultoria'] -> ['SIMUL8','Consultoria'] (sem alteração)
--
-- Nunca remove Consultoria. Nunca duplica SIMUL8. Nunca altera nenhum outro
-- campo (empresa_id, status, prioridade, responsavel_id, observacoes, datas,
-- negócios, oportunidades, cadência etc.) — só `servicos_produtos`. Nenhuma
-- linha é criada ou excluída; a contagem total de contatos não muda.
--
-- ---------------------------------------------------------------------------
-- 1) AUDITORIA/SNAPSHOT — rodar ANTES do UPDATE real, para permitir rollback
--    (o rollback não pode presumir os valores anteriores sem isto):
-- ---------------------------------------------------------------------------
create table if not exists public._backfill_simul8_snapshot as
select id, servicos_produtos as servicos_produtos_antes, now() as snapshot_em
from public.contatos
where false; -- cria a estrutura vazia; o INSERT abaixo popula de fato

insert into public._backfill_simul8_snapshot (id, servicos_produtos_antes, snapshot_em)
select id, servicos_produtos, now()
from public.contatos
where not ('SIMUL8' = any(servicos_produtos))
  and id not in (select id from public._backfill_simul8_snapshot);

-- ---------------------------------------------------------------------------
-- 2) PRÉVIA (somente leitura) — SEMPRE rodar e revisar antes do UPDATE real.
--    Reporta exatamente os números pedidos na Seção 15 do pedido.
-- ---------------------------------------------------------------------------
select
  count(*) as total_contatos,
  count(*) filter (where servicos_produtos = '{}') as sem_servico_produto,
  count(*) filter (where servicos_produtos = array['SIMUL8']) as somente_simul8,
  count(*) filter (where servicos_produtos = array['Consultoria']) as somente_consultoria,
  count(*) filter (
    where 'SIMUL8' = any(servicos_produtos) and 'Consultoria' = any(servicos_produtos)
  ) as ambos,
  count(*) filter (
    where exists (
      select 1 from unnest(servicos_produtos) v where v not in ('SIMUL8', 'Consultoria')
    )
  ) as valores_invalidos,
  count(*) filter (where not ('SIMUL8' = any(servicos_produtos))) as sera_alterado,
  count(*) filter (where 'SIMUL8' = any(servicos_produtos)) as permanece_igual
from public.contatos;

-- ---------------------------------------------------------------------------
-- 3) BACKFILL real — COMENTADO DELIBERADAMENTE. Só descomentar e executar
--    após: (a) revisar a prévia acima, (b) autorização explícita do usuário,
--    (c) a migration de schema já aplicada.
-- ---------------------------------------------------------------------------
-- update public.contatos
-- set servicos_produtos = case
--   when 'Consultoria' = any(servicos_produtos) then array['SIMUL8', 'Consultoria']
--   else array['SIMUL8']
-- end
-- where not ('SIMUL8' = any(servicos_produtos));

-- ---------------------------------------------------------------------------
-- 4) VALIDAÇÃO pós-backfill (rodar depois do UPDATE real):
-- ---------------------------------------------------------------------------
-- select count(*) from public.contatos where not ('SIMUL8' = any(servicos_produtos)); -- deve ser 0
-- select count(*) from public.contatos c join public._backfill_simul8_snapshot s on s.id = c.id
--   where 'Consultoria' = any(s.servicos_produtos_antes) and not ('Consultoria' = any(c.servicos_produtos)); -- deve ser 0 (Consultoria preservada)
-- select count(*) from public.contatos; -- comparar com total_contatos da prévia — deve ser igual

-- ---------------------------------------------------------------------------
-- 5) ROLLBACK (usa o snapshot da etapa 1 — nunca presume o valor anterior):
-- ---------------------------------------------------------------------------
-- update public.contatos c
-- set servicos_produtos = s.servicos_produtos_antes
-- from public._backfill_simul8_snapshot s
-- where c.id = s.id;
-- drop table if exists public._backfill_simul8_snapshot;

-- NÃO EXECUTADA — só preparada. Nenhum UPDATE real foi rodado nesta tarefa.
