-- Adiciona o contador da regra "3 verificações sem aceite" (convite de
-- LinkedIn sem resposta) — conta somente quando o usuário confirma
-- EXPLICITAMENTE "Ainda não aceitou" na tela de Atividades atrasadas (nunca
-- por reagendamento, edição, cancelamento, exclusão ou qualquer outra ação
-- indireta — ver src/lib/crm/verificacoesAceite.ts, a fonte única desta
-- regra, testada isoladamente).
--
-- Ao atingir 3, o contato sai da lista normal de Atividades atrasadas (e da
-- contagem/badge/Dashboard correspondentes) e passa a aparecer só na
-- categoria dedicada "3 verificações sem aceite" — ver
-- docs/claude/tarefas-e-atividades.md.
--
-- NÃO APLICADA nesta tarefa — aguardando autorização explícita (ver
-- CLAUDE.md, Seção 6: "Nunca executar sem autorização explícita: ...
-- migration"). Código que dependeria desta coluna fica protegido por
-- VERIFICACOES_ACEITE_DISPONIVEL = false em src/lib/crm/schemaFlags.ts
-- (mesmo padrão já usado por PERDA_MOTIVOS_DISPONIVEL/
-- PRAZO_OPORTUNIDADES_DISPONIVEL) até esta migration ser aplicada e a flag
-- virar true.
--
-- Aditiva, reversível (`drop column`/`drop index` desfaz por completo),
-- idempotente (`if not exists`) — nenhum dado existente é alterado; toda
-- linha já existente recebe o DEFAULT 0 (equivalente a "nunca verificado").

alter table public.contatos
  add column if not exists verificacoes_convite integer not null default 0;

comment on column public.contatos.verificacoes_convite is
  'Quantidade de vezes que o usuário confirmou explicitamente "Ainda não aceitou" o convite deste contato (0-3). Ao atingir 3 (MAX_VERIFICACOES_ACEITE, ver src/lib/crm/verificacoesAceite.ts), o contato sai da lista/contagem normal de Atividades atrasadas e passa para a categoria "3 verificações sem aceite". Nunca decrementado automaticamente — só reiniciado a 0 explicitamente ("Convite aceito" ou "Reativar acompanhamento").';

-- Data/hora da última confirmação de "Ainda não aceitou" — usada para exibir
-- "Terceira verificação" na categoria especial (quando verificacoes_convite
-- chegou a 3). Nulo enquanto o contato nunca passou por essa confirmação.
alter table public.contatos
  add column if not exists verificacao_convite_em timestamptz;

comment on column public.contatos.verificacao_convite_em is
  'Data/hora da última confirmação explícita de "Ainda não aceitou" (ver verificacoes_convite). Nulo enquanto o contato nunca passou por essa confirmação; nunca preenchido por reagendamento/edição/outra ação indireta.';

-- Índice parcial: só as linhas na categoria especial (>=3) são consultadas
-- pela tela dedicada — não há necessidade de indexar as demais (0-2), que já
-- aparecem normalmente na consulta geral de atividades atrasadas.
create index if not exists contatos_verificacoes_convite_idx
  on public.contatos (verificacoes_convite)
  where verificacoes_convite >= 3;
