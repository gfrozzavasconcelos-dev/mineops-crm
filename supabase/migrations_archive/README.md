# Migrations arquivadas — obsoletas, nunca aplicar

Migrations movidas para fora de `supabase/migrations/` porque foram
substituídas antes de chegar a ser aplicadas no banco remoto. Confirmado por
leitura direta do schema (`GET /rest/v1/...`) antes de mover — a coluna/
estrutura de cada uma nunca existiu no projeto Supabase ativo
(`biwzcyeziuggvnsvyyks`).

**Nunca mover nenhum arquivo desta pasta de volta para `supabase/migrations/`
nem aplicá-lo.**

## `20260716120000_contatos_servico_produto.sql`

Criava `contatos.servico_produto` (campo singular). Substituída por
`20260717090000_contatos_servicos_produtos.sql` (campo multivalorado,
`text[]`) antes de qualquer aplicação real — confirmado em 2026-07-23 que a
coluna singular nunca existiu no remoto (`HTTP 400` em
`GET /rest/v1/contatos?select=servico_produto`). Ver
`docs/claude/supabase-e-migrations.md` para o histórico completo.

## `20260901120000_correcao_transicao_status.sql`

Introduzia `historico_transicoes_status.anula_transicao_id` (correção
operacional) e uma versão de **9 argumentos** de
`crm_transicao_status_contato`. Nunca foi aplicada — confirmado em 2026-09-05
por `supabase migration list` (coluna `remote` vazia) e por
`pg_proc`/`information_schema` no banco vivo (1 única função, de 8 args; a
coluna `anula_transicao_id` não existia).

**Por que foi arquivada em vez de aplicada:** ela foi escrita ANTES de
`20260904150000_idempotencia_marco_transicao_status.sql` e portanto não
contém a idempotência de marco. Como `create or replace function` não
substitui uma função com aridade diferente, aplicá-la depois criaria uma
SOBRECARGA de 9 args ao lado da de 8 — deixando as chamadas nomeadas do
PostgREST ambíguas e, pior, podendo silenciosamente reintroduzir a
duplicação de marcos no funil.

Todo o conteúdo útil dela (coluna + check + índice parcial + validações de
correção + `crm_marcar_transicao_como_corretiva`) foi incorporado, já
combinado com a idempotência, em
`supabase/migrations/20260905120000_consolidar_crm_transicao_status_contato.sql`,
que deixa **uma única assinatura canônica** de 9 argumentos. Este arquivo fica
aqui apenas como registro da versão original.
