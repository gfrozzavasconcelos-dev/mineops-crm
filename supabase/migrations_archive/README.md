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
