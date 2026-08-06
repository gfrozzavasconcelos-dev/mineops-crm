# Mapa do repositório — mineops-crm

> Gerado por auditoria somente-leitura em 2026-07-26, commit `f23e2a5`, branch
> `feature/ui-redesign`. Lista apenas o que é versionado (`git ls-files`) e
> relevante — ignora `node_modules`, builds e caches.

## Árvore resumida (nível 1-2)

```
mineops-crm/
├── CLAUDE.md                    # instruções operacionais para Claude Code (precedência sobre as demais)
├── AGENTS.md                    # aviso de sincronização com Lovable (não editar sem necessidade)
├── MIGRACAO_SUPABASE.md         # histórico da migração para o projeto Supabase atual (mineops-crm)
├── CHATGPT.md                   # briefing pronto para colar em conversas com ChatGPT (não rastreado no git)
├── .env.example                 # nomes de variável, sem valores
├── .mcp.json                    # 1 MCP server configurado (playwright), sem segredo
├── .lovable/project.json        # metadados do template Lovable (schemaVersion, template, revision)
├── .vercel/                     # metadados de link do projeto Vercel (git-ignorado; contém .env.production.local — NUNCA abrir)
├── components.json              # config shadcn/ui (aliases de import, estilo base)
├── package.json / package-lock.json
├── vite.config.ts               # build TanStack Start + Nitro; detecta process.env.VERCEL para trocar preset; define SECURITY_HEADERS
├── eslint.config.js, .prettierrc, .prettierignore, tsconfig.json
├── src/
│   ├── routes/                  # rotas file-based (TanStack Router) — ver lista completa abaixo
│   ├── components/              # componentes reutilizáveis (fora de components/ui)
│   │   ├── ui/                  # wrappers shadcn/ui (Radix + Tailwind)
│   │   └── auth/                # RouteGuard.tsx, UserMenu.tsx
│   ├── hooks/                   # useAtividadesData, usePendingKeys, useExcluirContato, use-mobile
│   ├── lib/crm/                 # ÚNICA fonte de regra de negócio (situacao.ts, negocios.ts, oportunidades.ts, atividades.ts, classify.ts, areaClassifier.ts, dedupe.ts, identidadeNome.ts, identidadeEmpresa.ts, linkedinIdentity.ts, linkedinResolucao.ts, historico.ts, csv.ts, schemaFlags.ts, constants.ts, fetchAll.ts, verificacoesAceite.ts + *.test.ts ao lado de cada módulo)
│   ├── lib/auth/AuthProvider.tsx
│   ├── integrations/supabase/   # client.ts, client.server.ts, auth-middleware.ts, auth-attacher.ts, types.ts (gerado)
│   ├── routeTree.gen.ts         # gerado automaticamente pelo TanStack Router
│   ├── router.tsx, server.ts, start.ts, styles.css
├── scripts/                     # scripts Node/tsx: import, backfill, sync (extensão), normalize, backup, migração
│   └── supabase-migration/      # scripts PowerShell da migração para o novo projeto Supabase
├── supabase/
│   ├── migrations/               # 22 migrations versionadas (schema, índices, RLS)
│   ├── migrations_archive/       # 1 migration obsoleta arquivada (contatos_servico_produto)
│   ├── backfills/                 # 1 backfill SQL (servicos_produtos), não aplicado
│   └── config.toml                # project_id do Supabase (não é segredo — é o ref público do projeto)
├── LinkedIn Profile Extension/   # única extensão Chrome ativa (background.js, content.js, linkedin-utils.js, manifest.json, options.html/js, panel.css + testes .mjs)
├── shared/                       # status-contato.json, area-contato.json — gerados por scripts/sync-extension-*
├── public/                       # favicon, login/ (assets de logo)
├── docs/
│   ├── claude/                  # documentação modular para Claude Code (ver Seção "Documentação" abaixo)
│   ├── chatgpt-handoff/         # esta auditoria (6 arquivos)
│   ├── design/login-assets/      # assets de design da tela de login
│   ├── supabase-migration/       # documentação detalhada da migração de projeto Supabase (auditorias, checklists, rollback)
│   ├── migrations-propostas-futuras/  # 2 migrations propostas nunca aplicadas (RLS antigo, perfil de auth) — supersedidas pela migration real de 07-24
│   ├── DEPLOY_VERCEL.md          # guia de deploy atual e autoritativo (Vercel)
│   ├── CHECKLIST_ENTREGA_VERCEL.md
│   ├── configuracao-ambiente-lovable.md
│   ├── auditoria-geral-crm-simul8.md, correcoes-auditoria-crm-simul8.md   # auditoria histórica (achados F-01 a F-16), a maioria já corrigida
│   ├── diagnostico-performance-arquitetura-crm.md, correcoes-performance-arquitetura-crm.md  # diagnóstico/correção de performance histórica
│   ├── lista-tabelas-colunas-supabase.md, plano-rls-crm-simul8.md, plano-migracao-supabase.md, supabase-schema-inferido.md  # documentação de schema/RLS — DESATUALIZADA (anterior à migration de 07-24, ver CRM_HANDOFF_MASTER.md)
│   └── NOTIONREFERENCE.md        # contém token real do Notion — nunca abrir/copiar, já listado no .gitignore
```

## Rotas (`src/routes/`) — arquivo → propósito

| Arquivo | URL | Propósito |
|---|---|---|
| `__root.tsx` | layout | shell, sidebar, header, `RouteGuard`, boundary de erro/404 |
| `index.tsx` | `/` | Dashboard — KPIs e ações prioritárias |
| `login.tsx`, `esqueci-senha.tsx`, `redefinir-senha.tsx` | `/login`, `/esqueci-senha`, `/redefinir-senha` | únicas rotas públicas |
| `empresas/index.tsx`, `empresas/$id.tsx`, `empresas/EmpresaDialog.tsx` | `/empresas`, `/empresas/$id` | listagem e ficha de empresa |
| `contatos/index.tsx`, `contatos/$id.tsx`, `contatos/ContatoDialog.tsx` | `/contatos`, `/contatos/$id` | listagem (maior arquivo do repo) e ficha de contato |
| `tarefas.tsx`, `tarefas/$id.tsx` | `/tarefas`, `/tarefas/$id` | listagem e detalhe de tarefas |
| `oportunidades.tsx` | `/oportunidades` | funil Kanban por etapa |
| `negocios/index.tsx`, `negocios/$id.tsx`, `negocios/NegocioDialog.tsx` | `/negocios`, `/negocios/$id` | listagem e detalhe de negócios |
| `interacoes.tsx` | `/interacoes` | histórico de interações |
| `atividades.tsx`, `atividades-hoje.tsx`, `atividades-atrasadas.tsx` | idem | central e visões dedicadas de atividades |
| `alta-prioridade.tsx` | `/alta-prioridade` | visão dedicada, linkada do Dashboard |
| `alta-prioridade-sem-abordagem.tsx` | `/alta-prioridade-sem-abordagem` | **órfã** — sem link no código, só acessível por URL direta |
| `convites-enviados.tsx`, `mensagens-enviadas.tsx`, `em-conversa.tsx`, `responderam.tsx` | idem | visões dedicadas de Contatos, linkadas do Dashboard |
| `importar.tsx` | `/importar` | importação/exportação CSV |
| `modelos.tsx` | `/modelos` | modelos de mensagem por canal |
| `configuracoes.tsx` | `/configuracoes` | CRUD de responsáveis e listas |
| `indicadores-comerciais.tsx` | `/indicadores-comerciais` | dashboard analítico agregado |

## Banco e migrations

Ver `CRM_HANDOFF_MASTER.md` (Seção Banco de Dados) para o detalhe de aplicação de
cada migration. Lista de arquivos em `supabase/migrations/`: 22 arquivos,
`20260706225833_...sql` (schema base) até `20260724100000_rls_exige_autenticacao.sql`
(RLS fechada, a mais recente).

## Testes

- `src/lib/crm/*.test.ts`, `src/hooks/*.test.ts` — `npm run test:crm` (615 testes)
- `LinkedIn Profile Extension/*.test.mjs` — `npm run test:linkedin-extension` (274 testes)
- Não há teste de rota/UI automatizado (React) nem E2E no repositório.

## Extensão

`LinkedIn Profile Extension/` — única extensão ativa. `chrome-extension/` e
`chrome-extension-extrator/` foram removidas do repositório (não existem mais
no disco nem no histórico ativo).

## Documentação (`docs/claude/`)

12 arquivos referenciados por `CLAUDE.md`, lidos sob demanda pela tarefa:
`current-state.md`, `code-map.md`, `crm-negocio.md`, `contatos-e-cadencia.md`,
`empresas.md`, `tarefas-e-atividades.md`, `oportunidades.md`,
`importacao-exportacao.md`, `extensao-linkedin.md`, `supabase-e-migrations.md`,
`testes.md`, `ui-ux.md`. **Atenção**: vários destes (`supabase-e-migrations.md`,
`extensao-linkedin.md`, `current-state.md`) estão desatualizados em relação ao
ciclo de segurança de 2026-07-23/24 — ver `CRM_HANDOFF_MASTER.md`.

## Deploy

`docs/DEPLOY_VERCEL.md` e `docs/CHECKLIST_ENTREGA_VERCEL.md` — guias atuais e
autoritativos para o deploy em produção (Vercel, branch `main`).
