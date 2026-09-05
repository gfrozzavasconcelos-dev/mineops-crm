# Arquivo histórico

> **Nada aqui descreve o sistema atual.** Estes documentos registram decisões,
> auditorias e migrações **já executadas ou substituídas**. São mantidos porque
> explicam _por que_ o CRM é como é hoje — não _como_ ele é.

Para o estado atual, use **`docs/claude/`** (em especial `current-state.md`) e o
código em `src/lib/crm/`, que é a fonte única de regra de negócio.

## Regras

- **Não** trate nada deste diretório como verdade operacional.
- **Não** execute SQL, script ou checklist daqui.
- **Não** carregue este diretório como contexto por padrão — leia um arquivo
  específico só quando investigar a história de uma decisão.
- Ao descobrir divergência entre um documento daqui e o código/banco vivo, o
  código e o banco vencem, sempre.

## O que está aqui

| Item                                                                                                                                   | O que é                                     | Situação                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `audit-2026-08-22/`                                                                                                                    | Auditoria completa (15 documentos)          | Snapshot de 2026-08-22                                                                                       |
| `supabase-migration/`, `scripts-supabase-migration/`, `plano-migracao-supabase.md`, `MIGRACAO_SUPABASE_V2.md`                          | Migração para o Supabase Pro novo           | **Executada** — o CRM já roda no destino                                                                     |
| `checklist-entrega-vercel-2026-08.md`                                                                                                  | Checklist de uma entrega pontual de agosto  | Histórico. **A Vercel continua sendo a produção** — a doc operacional viva é `docs/deploy-vercel.md`         |
| `configuracao-ambiente-lovable.md`                                                                                                     | Ambiente Lovable Cloud                      | **Morto** — Lovable removido da arquitetura                                                                  |
| `chatgpt-handoff/`                                                                                                                     | Especificações passadas a outro agente      | Snapshots superseded                                                                                         |
| `auditoria-geral-crm-simul8.md`, `correcoes-*.md`, `diagnostico-performance-*.md`, `auditoria-14-blocos.md`, `plano-rls-crm-simul8.md` | Relatórios e planos                         | **Executados**                                                                                               |
| `supabase-schema-inferido.md`, `lista-tabelas-colunas-supabase.md`                                                                     | Schema transcrito à mão                     | **Não é fonte de verdade** — o banco vivo é                                                                  |
| `extensoes-linkedin-pre-unificacao.md`                                                                                                 | Análise comparativa das 3 extensões antigas | O código foi removido (está no Git); a análise dos 10 bugs conhecidos continua útil para não reintroduzi-los |
