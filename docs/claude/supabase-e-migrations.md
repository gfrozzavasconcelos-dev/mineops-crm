# Supabase e migrations — MineOps CRM

> Referenciado por `CLAUDE.md`. Schema completo (sem credenciais):
> `docs/lista-tabelas-colunas-supabase.md`. Plano de RLS (ainda não
> aplicado): `docs/plano-rls-crm-simul8.md`. Histórico de migração de
> projeto Supabase: `docs/plano-migracao-supabase.md`. **Nenhuma credencial
> foi copiada para este arquivo nem para nenhum outro em `docs/claude/`.**

## [ATUAL] Migrations versionadas

15 arquivos em `supabase/migrations/` (de `20260706225833_...` a
`20260713120000_contatos_linkedin_normalizado_uniq.sql`) — cobrem: schema
base (empresas/contatos/responsaveis), `negocios`, `canais_conversa`,
índices de performance, `linkedin_normalizado` (+ índice único),
`motivo_perda`, `empresas.mapeada`, `tarefa_contatos`,
`historico_transicoes_status`, `proxima_acao_empresa`, `perda_motivos`,
`prazo_oportunidades_negocios`.

## [PENDENTE DE VALIDAÇÃO] Conflito sobre `20260710150000_contatos_linkedin_normalizado.sql`

Duas fontes existentes divergem sobre se esta migration específica já foi
aplicada no banco real:

- `docs/lista-tabelas-colunas-supabase.md` (schema, marcado como levantado
  contra o banco real) afirma que esta é a **única** migration do documento
  ainda **não aplicada**.
- `chrome-extension/README.md` (Seção 2) afirma que está **aplicada e com
  backfill completo** (2864 de 2866 contatos).

**Não decidido nesta reorganização qual das duas está correta.** Antes de
confiar em qualquer comportamento que dependa de `linkedin_normalizado`
existir (índice único, dedup da extensão), confirmar o estado real do
schema do projeto Supabase ativo — não presumir a partir de nenhum dos dois
documentos isoladamente.

## [DECIDIDO] Regras gerais de migration

- Toda alteração de schema exige diagnóstico prévio e autorização explícita
  do usuário — nunca aplicar migration como parte de uma tarefa não
  relacionada a banco de dados.
- Preferir migrations aditivas, idempotentes e reversíveis (só adiciona
  coluna/índice, nunca remove dado sem plano de rollback documentado).
- `service_role` nunca é usado no cliente (frontend nem extensão) — só em
  scripts administrativos locais, nunca commitado.
- RLS: hoje as políticas conhecidas são abertas (`FOR ALL USING (true)`) —
  ver `docs/plano-rls-crm-simul8.md`, que é **só um plano**, nenhuma policy
  foi de fato restringida ainda. Fechar RLS é decisão do usuário.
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

Nenhuma feature flag própria confirmada nesta reorganização (não fazer
varredura ampla para descobrir). Se uma tarefa futura depender de uma
feature flag ligada a uma coluna/migration específica, documentar aqui
antes de assumir que existe.

## Rollback

Ver padrão já documentado em `chrome-extension/README.md` (Seção 8.1) para
o caso de `linkedin_normalizado`: nunca fazer `DROP COLUMN` direto se a
coluna já foi populada por uso real — exportar dados, remover a dependência
no código primeiro, só depois considerar remover a coluna (e mesmo assim,
preferir manter uma coluna aditiva a apagar dado já coletado).
