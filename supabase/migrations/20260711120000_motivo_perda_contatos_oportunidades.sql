-- Adiciona `motivo_perda text` em `contatos` e `oportunidades` — mesmo padrão já
-- usado em `negocios.motivo_perda` (ver 20260707120000_negocios.sql), agora
-- reaproveitado para os dois. Necessário porque nenhuma das duas tabelas tinha
-- coluna dedicada para justificativa de perda (só `observacoes` genérico), e esta
-- tarefa passa a EXIGIR justificativa obrigatória antes de qualquer contato mudar
-- para status "Perdido" ou oportunidade mudar para etapa "Perdido" (a exigência é
-- aplicada na camada de mutação/serviço do app — esta coluna só guarda o texto).
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não altera dados existentes,
-- não altera RLS/policies, não torna nenhum campo obrigatório no banco (a
-- obrigatoriedade é de produto/aplicação, não de schema), não faz drop de nada.

alter table public.contatos
  add column if not exists motivo_perda text;

comment on column public.contatos.motivo_perda is
  'Justificativa textual obrigatória (exigida pela aplicação, não pelo banco) registrada quando o contato é movido para o status "Perdido".';

alter table public.oportunidades
  add column if not exists motivo_perda text;

comment on column public.oportunidades.motivo_perda is
  'Justificativa textual obrigatória (exigida pela aplicação, não pelo banco) registrada quando a oportunidade é movida para a etapa "Perdido".';
