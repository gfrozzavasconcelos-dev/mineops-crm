-- ============================================================================
-- Achado real da auditoria sistêmica (2026-08-27): 5 FKs cascateiam de uma
-- entidade "sujeito" (contatos/oportunidades/negocios/tarefas) para a sua
-- PRÓPRIA tabela de histórico/interação, com `ON DELETE CASCADE`:
--
--   historico_transicoes_status.contato_id        -> contatos      (CASCADE)
--   interacoes.contato_id                          -> contatos      (CASCADE)
--   historico_transicoes_oportunidade.oportunidade_id -> oportunidades (CASCADE)
--   historico_transicoes_negocio.negocio_id        -> negocios      (CASCADE)
--   historico_transicoes_tarefa.tarefa_id          -> tarefas       (CASCADE)
--
-- Confirmado ao vivo que TODAS as 4 entidades têm exclusão definitiva real na
-- UI (não é hipotético):
--   src/hooks/useExcluirContato.ts, src/routes/contatos/index.tsx (bulk)
--   src/routes/oportunidades.tsx (delMut)
--   src/routes/negocios/index.tsx (delMut)
--   src/routes/tarefas.tsx / tarefas/$id.tsx (delMut)
--
-- Excluir um contato hoje apaga silenciosamente TODO o seu histórico de
-- transição de status (908 linhas reais na tabela, para a base inteira) e
-- todas as suas interações (380 linhas reais) — violação direta da regra
-- desta tarefa ("fato histórico comprovado é monotônico — mudar de estado
-- não pode apagar o que aconteceu"). O mesmo vale, estruturalmente, para
-- oportunidades/negócios/tarefas (hoje sem linhas reais, mas a mesma exclusão
-- silenciosa se aplicaria assim que a régua nova tiver uso).
--
-- ANÁLISE COMPARATIVA (exigida antes de escolher a correção — não assumir
-- SET NULL por ser a solução "óbvia"):
--
-- Volumetria real (npx supabase db query --linked, 2026-08-27):
--   contatos: 4147 linhas. historico_transicoes_status: 622 contato_id
--   distintos. interacoes: 379 contato_id distintos (não nulos). Ou seja,
--   ~15-20% da base de contatos já tem histórico/interação real hoje.
--   oportunidades, negocios, negocios_contatos e as 3 tabelas de histórico
--   correspondentes: 0 linhas (confirmado, seguem em 0 até este momento).
--
-- (A) ON DELETE SET NULL [ESCOLHIDA]
--   - A linha de histórico sobrevive como registro órfão, mas com contexto
--     de auditoria intacto: empresa_id, responsavel_id, status_anterior/
--     status_novo (ou etapa_anterior/etapa_nova), data_transicao,
--     origem_alteracao, observacao — nenhum desses campos depende do FK
--     para existir, todos são colunas próprias da linha histórica.
--   - Não é solução nova neste banco: `oportunidades.contato_id` já usa
--     ON DELETE SET NULL hoje (ver comentário em useExcluirContato.ts:70-73)
--     — mesmo padrão, mesma tabela-alvo (contatos), já em produção.
--   - Não quebra nenhum dos 4 fluxos de exclusão reais (contato/
--     oportunidade/negócio/tarefa) nem exige alterá-los.
--   - Não introduz padrão novo (soft delete) que o projeto não tem hoje.
--
-- (B) ON DELETE RESTRICT / NO ACTION [REJEITADA]
--   - Bloquearia HOJE a exclusão de ~622-900+ contatos reais (≈15-20% da
--     base) que já têm histórico/interação — uma regressão de UX real em
--     um fluxo que hoje funciona ("excluir contato" passaria a falhar sem
--     aviso prévio ao usuário sobre POR QUE, já que
--     `mensagemErroAmigavel` (src/lib/crm/format.ts:118-124) só devolve a
--     mensagem genérica de FK "está vinculado a outro dado do sistema",
--     não "este contato tem histórico"). Para oportunidades/negócios/
--     tarefas seria inócua hoje (0 linhas), mas passaria a bloquear assim
--     que a régua tiver uso real — mesmo problema, adiado.
--   - Rejeitada por introduzir uma regressão de comportamento imediata e
--     mensurável (a exclusão de contato, que funciona hoje, passaria a
--     falhar para uma fração real e não pequena da base) sem que o projeto
--     tenha pedido essa mudança de comportamento.
--
-- (C) Impedir exclusão física + soft delete/arquivamento [REJEITADA]
--   - Confirmado ao vivo: não existe `deleted_at`/`arquivado`/`is_deleted`
--     em contatos/oportunidades/negocios/tarefas (só `responsaveis.ativo`,
--     não relacionado). Introduzir esse padrão exigiria reforma ampla:
--     nova coluna, filtro em toda leitura existente (listas, indicadores,
--     RLS), migração de fluxos de exclusão em 4 telas, ajuste de contagens
--     de BI. O padrão não existe hoje no projeto e nada aqui exige
--     inventá-lo — a regra de negócio é "quem quer excluir, excluir de
--     fato"; o problema real é só a cascata destruir histórico junto.
--   - Rejeitada por violar a restrição explícita desta tarefa: não
--     introduzir soft delete novo se não for a ÚNICA solução realmente
--     correta — e não é, (A) já resolve sem essa reforma.
--
-- (D) Outra solução mínima [não identificada]
--   - Nenhuma alternativa estrutural mais simples que (A) foi encontrada
--     que preserve tanto a integridade referencial quanto o fluxo de
--     exclusão físico já existente.
--
-- Sobre o limite de SET NULL (endereçado explicitamente, não ignorado): a
-- IDENTIDADE do contato (nome, LinkedIn, etc.) já se perde com QUALQUER das
-- opções acima no momento em que a linha de `contatos` é apagada de fato —
-- isso é inerente a excluir o registro sujeito, não uma escolha do FK. O
-- que o FK decide é só se a LINHA DE AUDITORIA (empresa, responsável,
-- transição, data) sobrevive (SET NULL) ou é destruída junto (CASCADE) ou
-- a exclusão é bloqueada (RESTRICT). SET NULL preserva o máximo de contexto
-- útil sem impedir a operação nem inventar um padrão novo — não é "perder a
-- capacidade de relacionar o histórico à entidade" além do que a própria
-- exclusão do contato já implica.
--
-- CORREÇÃO: troca `ON DELETE CASCADE` por `ON DELETE SET NULL` nas 5 FKs —
-- excluir o registro sujeito agora PRESERVA a linha de histórico/interação
-- como um registro órfão (auditável: ainda tem empresa_id/responsavel_id/
-- data/tipo/resumo, só perde o vínculo direto ao registro apagado), em vez
-- de apagá-la junto. Exige tornar a coluna NULLABLE (hoje NOT NULL nas 4 de
-- histórico; `interacoes.contato_id` já é nullable, sem mudança ali).
--
-- SEM BACKFILL, SEM UPDATE em dado real — só a regra de exclusão futura
-- muda. Nenhuma linha existente é tocada (todo o histórico real hoje já tem
-- contato_id preenchido, então nada vira NULL por esta migration em si).
-- Aditiva, reversível (ver ROLLBACK), sem lock longo (ALTER COLUMN DROP NOT
-- NULL e troca de FK são operações rápidas de catálogo, não reescrevem a
-- tabela). Não altera RLS (nenhuma policy referencia estas FKs).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- historico_transicoes_status.contato_id
-- ---------------------------------------------------------------------------
alter table public.historico_transicoes_status
  alter column contato_id drop not null;

alter table public.historico_transicoes_status
  drop constraint historico_transicoes_status_contato_id_fkey;

alter table public.historico_transicoes_status
  add constraint historico_transicoes_status_contato_id_fkey
  foreign key (contato_id) references public.contatos(id) on delete set null;

-- ---------------------------------------------------------------------------
-- interacoes.contato_id (já nullable — só troca o ON DELETE)
-- ---------------------------------------------------------------------------
alter table public.interacoes
  drop constraint interacoes_contato_id_fkey;

alter table public.interacoes
  add constraint interacoes_contato_id_fkey
  foreign key (contato_id) references public.contatos(id) on delete set null;

-- ---------------------------------------------------------------------------
-- historico_transicoes_oportunidade.oportunidade_id
-- ---------------------------------------------------------------------------
alter table public.historico_transicoes_oportunidade
  alter column oportunidade_id drop not null;

alter table public.historico_transicoes_oportunidade
  drop constraint historico_transicoes_oportunidade_oportunidade_id_fkey;

alter table public.historico_transicoes_oportunidade
  add constraint historico_transicoes_oportunidade_oportunidade_id_fkey
  foreign key (oportunidade_id) references public.oportunidades(id) on delete set null;

-- ---------------------------------------------------------------------------
-- historico_transicoes_negocio.negocio_id
-- ---------------------------------------------------------------------------
alter table public.historico_transicoes_negocio
  alter column negocio_id drop not null;

alter table public.historico_transicoes_negocio
  drop constraint historico_transicoes_negocio_negocio_id_fkey;

alter table public.historico_transicoes_negocio
  add constraint historico_transicoes_negocio_negocio_id_fkey
  foreign key (negocio_id) references public.negocios(id) on delete set null;

-- ---------------------------------------------------------------------------
-- historico_transicoes_tarefa.tarefa_id
-- ---------------------------------------------------------------------------
alter table public.historico_transicoes_tarefa
  alter column tarefa_id drop not null;

alter table public.historico_transicoes_tarefa
  drop constraint historico_transicoes_tarefa_tarefa_id_fkey;

alter table public.historico_transicoes_tarefa
  add constraint historico_transicoes_tarefa_tarefa_id_fkey
  foreign key (tarefa_id) references public.tarefas(id) on delete set null;

-- ============================================================================
-- ROLLBACK (restaura CASCADE + NOT NULL — nunca rodar sem confirmar que
-- nenhuma linha órfã real foi criada nesse meio-tempo por um DELETE real;
-- uma linha com contato_id/oportunidade_id/negocio_id/tarefa_id NULL
-- quebraria o NOT NULL do rollback)
-- ============================================================================
-- alter table public.historico_transicoes_status drop constraint historico_transicoes_status_contato_id_fkey;
-- alter table public.historico_transicoes_status add constraint historico_transicoes_status_contato_id_fkey foreign key (contato_id) references public.contatos(id) on delete cascade;
-- alter table public.historico_transicoes_status alter column contato_id set not null;
-- alter table public.interacoes drop constraint interacoes_contato_id_fkey;
-- alter table public.interacoes add constraint interacoes_contato_id_fkey foreign key (contato_id) references public.contatos(id) on delete cascade;
-- alter table public.historico_transicoes_oportunidade drop constraint historico_transicoes_oportunidade_oportunidade_id_fkey;
-- alter table public.historico_transicoes_oportunidade add constraint historico_transicoes_oportunidade_oportunidade_id_fkey foreign key (oportunidade_id) references public.oportunidades(id) on delete cascade;
-- alter table public.historico_transicoes_oportunidade alter column oportunidade_id set not null;
-- alter table public.historico_transicoes_negocio drop constraint historico_transicoes_negocio_negocio_id_fkey;
-- alter table public.historico_transicoes_negocio add constraint historico_transicoes_negocio_negocio_id_fkey foreign key (negocio_id) references public.negocios(id) on delete cascade;
-- alter table public.historico_transicoes_negocio alter column negocio_id set not null;
-- alter table public.historico_transicoes_tarefa drop constraint historico_transicoes_tarefa_tarefa_id_fkey;
-- alter table public.historico_transicoes_tarefa add constraint historico_transicoes_tarefa_tarefa_id_fkey foreign key (tarefa_id) references public.tarefas(id) on delete cascade;
-- alter table public.historico_transicoes_tarefa alter column tarefa_id set not null;
-- ============================================================================
