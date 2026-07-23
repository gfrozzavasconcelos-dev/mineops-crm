# Artefatos de migração — CRM EC Projetos (biwzcyeziuggvnsvyyks)

Preparados nesta tarefa, **nenhum aplicado remotamente ainda**. Ver
`MIGRACAO_SUPABASE.md` para o histórico completo e
`docs/supabase-migration/README.md` para o contexto geral.

## Por que este método (e não pg_dump/CLI)

Não há, neste ambiente, senha do Postgres, `service_role key` nem sessão do
`supabase login` vinculada (`npx supabase projects list` retorna
`Unauthorized`) — então `pg_dump`/`pg_restore`/`supabase db push` **não podem
ser executados por mim**. O método com menor risco disponível é:

1. **Schema (DDL)**: você cola `01-schema-completo.sql` no SQL Editor do
   Supabase (é a forma oficial de rodar DDL sem CLI/senha do Postgres).
2. **Dados**: eu importo via REST (`scripts/import-to-new-supabase.ts`, já
   revisado e corrigido nesta tarefa — ver "Correção aplicada" abaixo), com a
   mesma chave publicável/anon que o app já usa. Nunca `service_role`.

Isso preserva 100% dos IDs/relacionamentos (o script insere com `on_conflict=id`,
nunca gera IDs novos) e é idempotente (rodar de novo não duplica nada).

## Correção aplicada em `scripts/import-to-new-supabase.ts`

O script tinha uma função `normalizarContato()` que (a) reaplicava
`normalizarStatusAbordagem()` no status e (b) **zerava `canais_conversa`
incondicionalmente** — resquício de quando essa coluna não existia ainda no
backup. Verificado contra o backup fresco desta tarefa: **0 dos 2866
contatos** teriam o status alterado por (a), e **0 contatos** têm
`canais_conversa` preenchido hoje, então o bug era inofensivo na prática —
mas violava a regra de "reproduzir os dados como estão, sem normalizar
silenciosamente". Removido; o script agora só valida campos obrigatórios e
remove colunas geradas (`empresas.nome_normalizado`), sem tocar em mais nada.

## Ordem de execução (dependências reais, não genérica)

1. Rodar `01-schema-completo.sql` no SQL Editor do destino (cria as 10
   tabelas, na ordem responsaveis → empresas → contatos → interacoes/tarefas/
   oportunidades → modelos_mensagem/config_listas → negocios →
   negocios_contatos, com PKs, FKs, índices únicos/normais, RLS aberta
   idêntica à origem, grants, trigger `update_updated_at_column`).
2. Rodar `02-validacao-pos-schema.sql` (leitura) — confirma as 10 tabelas,
   FKs, índices únicos, grants, RLS e trigger antes de importar dados.
3. `notify pgrst, 'reload schema';` — força o PostgREST a reconhecer o
   schema novo (o mesmo comando já sugerido para o diagnóstico do PGRST205).
4. Confirmar `GET /rest/v1/empresas?select=id&limit=1` responde `200` (não
   mais `PGRST205`).
5. Rodar `npm run migrate:new-supabase` (dry-run, já testado nesta tarefa
   contra o backup mais recente — 2866 contatos, 45 empresas, etc., 100%
   válidos) e depois `-- --apply` para gravar de verdade.
6. Validar contagens destino = origem (tabela comparativa no relatório).
7. Só então aplicar `supabase/migrations/20260710150000_contatos_linkedin_normalizado.sql`
   (coluna + índice não-único) — nunca junto com os passos acima.
8. Rodar `npm run backfill:linkedin` (dry-run) e depois `-- --apply` contra o
   destino (já aponta para lá via `.env.local`).
9. Validar CRM local e extensão Chrome de ponta a ponta.

## Rollback

`03-rollback-destino.sql` — remove as 10 tabelas e a função, só no destino,
nunca toca na origem. Usar se o schema for aplicado com erro antes de
importar dados.

## Backup usado como fonte dos dados

`backups/supabase-current/2026-07-11T03-57-18-230Z/` (local, fora do Git) —
10/10 tabelas exportadas com sucesso, checksums SHA-256 em
`checksums-sha256.txt` na mesma pasta. Contagens: empresas=45, contatos=2866,
responsaveis=3, interacoes=0, tarefas=1, oportunidades=2, negocios=1,
negocios_contatos=3, modelos_mensagem=4, config_listas=40.
