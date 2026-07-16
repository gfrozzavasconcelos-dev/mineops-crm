-- Remove `empresas.commodity` de todo o sistema, a pedido explícito desta
-- tarefa. O campo era um filtro/coluna de segmentação (minério de ferro,
-- ouro, cobre etc.) redundante com Segmento — nunca deve ser confundido com
-- Segmento/tipo de empresa nem com Serviço/Produto do contato (conceitos
-- distintos, ver src/lib/crm/constants.ts).
--
-- IMPACTO: destrutiva — qualquer valor de `commodity` já gravado em empresas
-- reais é perdido ao aplicar esta migration (DROP COLUMN). O código (frontend)
-- já para de ler/gravar/exibir/filtrar/exportar/importar este campo a partir
-- desta tarefa, então a coluna passa a ficar órfã no banco até esta migration
-- ser aplicada. Nenhuma empresa é alterada em nome/status/prioridade/demais
-- campos — só a coluna commodity desaparece.
--
-- Sem FK, sem índice dedicado sobre esta coluna (confirmado em
-- 20260706225833_*.sql e 20260709120000_indices_performance.sql) — DROP
-- simples e seguro do ponto de vista de integridade referencial.
--
-- Rollback (recria a COLUNA, mas NUNCA os valores antigos sem um snapshot
-- prévio — ver Seção de auditoria/backfill do pedido original; esta migration
-- não cria snapshot automático porque não apaga dado nenhum até ser aplicada):
-- `alter table public.empresas add column if not exists commodity text;`
--
-- NÃO APLICADA — só criada. Aplicar somente após autorização explícita e,
-- de preferência, após confirmar que nenhum valor de `commodity` ainda em uso
-- precisa ser preservado em outro lugar (export/backup) antes do DROP.

alter table public.empresas
  drop column if exists commodity;
