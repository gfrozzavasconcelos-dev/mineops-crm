-- Prazo de oportunidades e negociações — controle de próxima ação/data/
-- prioridade em `oportunidades` e `negocios`.
--
-- Diagnóstico (confirmado por leitura do schema real, sem suposição):
-- - `oportunidades` já tem `proxima_acao text` (o QUE fazer), mas NENHUMA
--   coluna de DATA de próxima ação — só `data_abertura` e
--   `data_prevista_fechamento` (previsão de fechamento/forecast, semântica
--   diferente). É por isso que a aba "Oportunidades e negociações" de
--   Atividades de hoje/atrasadas ficava praticamente vazia ou com datas
--   erradas: o código usava `data_prevista_fechamento` como se fosse a data
--   operacional (substituição silenciosa corrigida em
--   src/hooks/useAtividadesData.ts nesta mesma tarefa).
-- - `negocios` já tem `proximo_followup date` (a DATA — já usada
--   corretamente hoje como data operacional), mas NENHUMA coluna de texto
--   descrevendo QUAL é a próxima ação.
-- - Nenhuma das duas tabelas tem `prioridade` (contatos/tarefas têm; ver
--   `contatos.prioridade`/`tarefas.prioridade`).
--
-- Proposta mínima (nomes escolhidos por consistência com o que já existe):
-- - `oportunidades.proximo_followup date` — mesmo nome já usado em
--   `contatos`/`negocios` para o mesmo conceito (data do próximo
--   acompanhamento) — evita 3 nomes diferentes para a mesma ideia.
-- - `oportunidades.prioridade text` — mesma escala de `PRIORIDADE_EMPRESA`
--   (Alta/Média/Baixa).
-- - `negocios.proxima_acao text` — mesmo nome já usado em `oportunidades`
--   para o texto livre da ação.
-- - `negocios.prioridade text` — mesma escala.
--
-- Aditiva, reversível, idempotente (IF NOT EXISTS). Não copia
-- `data_prevista_fechamento` para `proximo_followup` (instrução explícita:
-- não presumir dados equivalentes) — os campos novos nascem vazios (exceto
-- `prioridade`, ver decisão abaixo); ver scripts/dry-run-prazo-oportunidades.ts
-- para o levantamento de quantos registros ativos já têm ou não uma data
-- reutilizável, e o relatório desta tarefa para a decisão de NÃO fazer
-- preenchimento automático de datas.
--
-- Revisão de consistência com o schema real (comparado migration a migration,
-- não presumido): `contatos.prioridade` e `tarefas.prioridade` são `text NOT
-- NULL` (sempre preenchidas pela aplicação, nunca ausentes) — os dois campos
-- `prioridade` abaixo seguem o MESMO padrão (`NOT NULL DEFAULT 'Média'`), em
-- vez de nascerem nulos, para não introduzir uma 3ª variação de "prioridade
-- pode ou não existir" nesta base. `ADD COLUMN ... NOT NULL DEFAULT` em
-- Postgres moderno (11+) não reescreve a tabela — é metadata-only, seguro
-- mesmo com dados existentes.
--
-- Índices: `contatos.prioridade`/`empresas.prioridade` já são indexadas
-- (20260706225833) — os dois campos novos seguem o mesmo padrão. Já
-- `tarefas.prioridade` foi deliberadamente deixada sem índice (achado #10 do
-- diagnóstico anterior, tabela pequena, baixo impacto) — mas como
-- oportunidades/negócios já têm filtro "Alta prioridade" em outras entidades
-- deste mesmo produto (Contatos, Empresas, Tarefas), replicamos o índice por
-- consistência de UX esperada, custo de escrita desprezível no volume atual.
-- `proxima_acao` (texto livre) NUNCA é indexado neste schema — mesmo padrão
-- de `oportunidades.proxima_acao` (coluna já existente, sem índice).
--
-- RLS: não alterada — colunas novas em tabela existente herdam a política de
-- linha já vigente (RLS atua por linha, não por coluna).
--
-- Rollback (se necessário, antes de qualquer dado real ser gravado nos campos
-- novos): `alter table public.oportunidades drop column if exists
-- proximo_followup, drop column if exists prioridade; alter table
-- public.negocios drop column if exists proxima_acao, drop column if exists
-- prioridade;` — seguro, nenhuma outra tabela referencia essas colunas (sem FK).
--
-- NÃO APLICADA — só criada. Aplicar somente após autorização explícita.

alter table public.oportunidades
  add column if not exists proximo_followup date,
  add column if not exists prioridade text not null default 'Média';
comment on column public.oportunidades.proximo_followup is
  'Data operacional do próximo acompanhamento (usada em Atividades de hoje/atrasadas/lembretes) — NUNCA confundir com data_prevista_fechamento (forecast/pipeline). Mesmo nome/semântica de contatos.proximo_followup e negocios.proximo_followup.';
comment on column public.oportunidades.prioridade is
  'Mesma escala de PRIORIDADE_EMPRESA (Alta/Média/Baixa), NOT NULL DEFAULT Média — mesmo padrão de contatos.prioridade/tarefas.prioridade. Ausente até esta migration; Atividades de hoje/atrasadas mostrava "—" para toda oportunidade.';

alter table public.negocios
  add column if not exists proxima_acao text,
  add column if not exists prioridade text not null default 'Média';
comment on column public.negocios.proxima_acao is
  'Descrição textual da próxima ação — negocios já tinha a DATA (proximo_followup), mas não o texto do que fazer. Mesmo nome/semântica de oportunidades.proxima_acao (nunca indexado — texto livre).';
comment on column public.negocios.prioridade is
  'Mesma escala de PRIORIDADE_EMPRESA (Alta/Média/Baixa), NOT NULL DEFAULT Média — mesmo padrão de contatos.prioridade/tarefas.prioridade.';

create index if not exists oportunidades_followup_idx on public.oportunidades(proximo_followup);
create index if not exists oportunidades_prioridade_idx on public.oportunidades(prioridade);
create index if not exists negocios_prioridade_idx on public.negocios(prioridade);
