# Supabase e migrations — MineOps CRM

> Referenciado por `CLAUDE.md`. Schema completo (sem credenciais):
> `docs/lista-tabelas-colunas-supabase.md`. Plano de RLS (ainda não
> aplicado): `docs/plano-rls-crm-simul8.md`. Histórico de migração de
> projeto Supabase: `docs/plano-migracao-supabase.md`. **Nenhuma credencial
> foi copiada para este arquivo nem para nenhum outro em `docs/claude/`.**

## [OBSOLETO] RLS — migration de fechamento escrita, não aplicada (2026-07-24, aplicada em 2026-08-03)

`supabase/migrations/20260724100000_rls_exige_autenticacao.sql` substitui as
policies abertas (`USING (true)`) por `auth.uid() IS NOT NULL` em todas as
tabelas de dados (empresas, contatos, interações, tarefas, oportunidades,
negócios, negocios_contatos, modelos_mensagem, config_listas, responsaveis,
tarefa_contatos, proxima_acao_empresa, historico_transicoes_status) — `anon`
perde todo acesso, `authenticated` mantém o acesso atual da equipe (sem
RBAC, decisão já documentada em `AuthProvider.tsx`), `service_role`
inalterado. Rollback incluído no próprio arquivo (reverte para `USING
(true)`). Pré-requisito que bloqueava esta migration (extensão LinkedIn
usava só a `anon key`, sem sessão própria) foi resolvido: a extensão agora
autentica via Supabase Auth com a mesma conta do CRM web (ver
`docs/claude/extensao-linkedin.md`).

**Esta seção descrevia um estado transitório — RLS FOI APLICADA em
2026-08-03** (confirmado ao vivo, `docs/claude/current-state.md`, seção
"[ATUAL] RLS ESTÁ APLICADA em produção"). O cabeçalho do arquivo de migration
ainda diz "NAO APLICADA ainda" — **enganoso, não confiar nele** (mesma nota
já registrada em current-state.md; o arquivo não foi editado por precaução
histórica). `anon` não tem mais acesso a nenhuma tabela de dados; toda leitura
exige sessão `authenticated`. Reconfirmado nesta auditoria (2026-08-26):
todas as RPCs atômicas criadas desde então (`crm_transicao_*`,
`dashboard_kpis_agregados`, `dashboard_valores_distintos`) são `SECURITY
INVOKER` com zero grant a `anon` — a mesma postura permanece.

## [ATUAL] Migrations versionadas

22 arquivos em `supabase/migrations/` (de `20260706225833_...` a
`20260719100000_contatos_linkedin_chave_nome_normalizado.sql`) — cobrem:
schema base (empresas/contatos/responsaveis), `negocios`, `canais_conversa`,
índices de performance, `linkedin_normalizado` (+ índice único), `motivo_perda`,
`empresas.mapeada`, `tarefa_contatos`, `historico_transicoes_status`,
`proxima_acao_empresa`, `perda_motivos`, `prazo_oportunidades_negocios`,
`verificacoes_aceite_convite`, o campo singular `servico_produto` (obsoleto
por design, nunca aplicado, substituído pela migration seguinte),
`servicos_produtos` (multivalorado, **aplicada** — ver tabela de flags
abaixo), a remoção de `commodity`, índices de busca/segmento e
`contatos.linkedin_chave`/`nome_normalizado` (colunas GERADAS — ver
`docs/claude/extensao-linkedin.md`, reconstrução da detecção de contatos,
2026-07-19).

**Correção (2026-08-12)**: tanto `20260717090000_contatos_servicos_produtos.sql`
quanto `20260719100000_contatos_linkedin_chave_nome_normalizado.sql` têm o
próprio cabeçalho e este documento diziam "não aplicada" — **falso**,
confirmado por leitura direta ao vivo (`GET /rest/v1/contatos?select=
servicos_produtos,linkedin_chave,nome_normalizado` → 200 OK, as 3 colunas
existem e têm dado real). Nenhum dos dois cabeçalhos SQL foi editado (o
arquivo em si não mentiu sobre o que FAZ, só sobre o status — não presumir
"aplicada"/"não aplicada" pelo cabeçalho de novo; confirmar sempre ao vivo).
`linkedin_chave`/`nome_normalizado` não têm flag em `schemaFlags.ts`
(colunas geradas automaticamente pelo Postgres, nunca gravadas pelo
código) e nenhuma funcionalidade hoje depende delas — o lookup por LinkedIn
ainda usa o fallback `ILIKE` existente; usá-las para acelerar a busca é uma
otimização futura, fora do escopo desta tarefa.

Backfill de SIMUL8/responsável: `supabase/backfills/20260717_backfill_simul8_
contatos.sql` (arquivo de referência SQL, nunca executado como está — sem
acesso a `psql`/`service_role` neste ambiente) foi substituído em
2026-08-12 por `scripts/backfill-simul8-responsavel-guilherme.ts`, que
implementa a MESMA regra de idempotência/preservação de valores via REST
autenticado e **foi executado com sucesso contra produção** (ver
`current-state.md`) — esse SQL de referência pode ser considerado histórico,
não um "próximo passo" pendente.

## [ATUAL] `20260710150000_contatos_linkedin_normalizado.sql` — confirmado aplicado

Confirmado por leitura direta do schema remoto (2026-07-17, via
`GET /rest/v1/contatos?select=linkedin_normalizado`): a coluna existe no
projeto Supabase ativo. `docs/lista-tabelas-colunas-supabase.md` ainda
precisa de uma atualização manual para refletir isso (ver nota nesse
arquivo). O estado exato do índice (não-único da migration original vs.
único da migration `20260713120000_contatos_linkedin_normalizado_uniq.sql`)
não foi reverificado por leitura direta de metadados de índice — sem acesso
de leitura a `pg_indexes` via REST; tratar como aplicado conforme o
histórico de migrations, salvo evidência em contrário.

## [DECIDIDO] Regras gerais de migration

- Toda alteração de schema exige diagnóstico prévio e autorização explícita
  do usuário — nunca aplicar migration como parte de uma tarefa não
  relacionada a banco de dados.
- Preferir migrations aditivas, idempotentes e reversíveis (só adiciona
  coluna/índice, nunca remove dado sem plano de rollback documentado).
- `service_role` nunca é usado no cliente (frontend nem extensão) — só em
  scripts administrativos locais, nunca commitado.
- RLS: fechada desde 2026-08-03 (`auth.uid() IS NOT NULL` em toda tabela de
  dados — ver seção "[OBSOLETO] RLS — migration de fechamento" acima).
  **Correção (2026-08-26)**: esta linha dizia "hoje as políticas conhecidas
  são abertas" — desatualizado. `docs/plano-rls-crm-simul8.md` também é
  histórico a partir daqui (o plano já foi executado). Nunca desabilitar RLS
  "para fazer funcionar" — reabrir uma policy é decisão do usuário, com o
  mesmo nível de autorização exigido para fechá-la.
- Foreign keys existentes (`empresa_id`, `responsavel_id`, `contato_id`
  etc.) não devem ser removidas/alteradas sem confirmar todos os pontos que
  dependem delas.

## [ATUAL] Padrão de dry-run

Scripts de backfill/importação seguem o mesmo padrão: flag `--dry-run`
(nunca grava, só consulta em modo leitura), log em JSON salvo em
`imports/notion/logs/` (ignorado pelo Git), resumo antes de qualquer
confirmação. Exemplos: `backfill:linkedin`, `backfill:area`,
`backfill:perdidos`, `import:contatos -- --dry-run`,
`dryrun:prazo-oportunidades`. Sempre preferir rodar o dry-run antes de
qualquer execução real — nunca pular essa etapa mesmo que pareça óbvio.

## [ATUAL] Backup

`npm run backup:supabase` — existe um script de backup dedicado. Confirmar
com o usuário a frequência/necessidade antes de qualquer migration
destrutiva.

## [ATUAL] Feature flags dependentes de schema

4 flags em `src/lib/crm/schemaFlags.ts`, cada uma documentando inline qual
migration a habilita e se já foi aplicada:

| Flag                             | Valor  | Migration                                         | Aplicada?                      |
| -------------------------------- | ------ | ------------------------------------------------- | ------------------------------ |
| `PERDA_MOTIVOS_DISPONIVEL`       | `true` | `20260713100000_perda_motivos.sql`                | Sim                            |
| `PRAZO_OPORTUNIDADES_DISPONIVEL` | `true` | `20260713110000_prazo_oportunidades_negocios.sql` | Sim                            |
| `VERIFICACOES_ACEITE_DISPONIVEL` | `true` | `20260715130000_verificacoes_aceite_convite.sql`  | Sim                            |
| `SERVICOS_PRODUTOS_DISPONIVEL`   | `true` | `20260717090000_contatos_servicos_produtos.sql`   | Sim (confirmada em 2026-08-12) |

Padrão: cada flag tem um par `protegerPatch*`/`comSelect*` que remove a
coluna de qualquer patch/select enquanto a flag for `false`, para nunca
falhar com "column does not exist" nem enviar um `.update()` vazio como se
fosse sucesso (ver `garantirPatchNaoVazio`, mesmo arquivo). Nunca reintroduzir
uma flag retirada (`SERVICO_PRODUTO_DISPONIVEL`, singular, retirada quando o
campo virou multivalorado) — uma única fonte de verdade por campo.

## Rollback

Ver padrão documentado em `LinkedIn Profile Extension/README.md` (Seção 8)
para o caso de `linkedin_normalizado` (coluna confirmada aplicada — ver
acima): nunca fazer `DROP COLUMN` direto se a coluna já foi populada por uso
real — exportar dados, remover a dependência no código primeiro, só depois
considerar remover a coluna (e mesmo assim, preferir manter uma coluna
aditiva a apagar dado já coletado). Mesmo padrão seguido pela migration de
remoção de `commodity` (`20260717091000_remove_commodity_empresas.sql`):
dependência no código removida primeiro, migration só depois, com
autorização explícita antes de aplicar.
