# Mapa da pasta-raiz — MineOps CRM (auditoria 2026-08-22)

> Gerado por auditoria read-only. Regra de evidência: estado real observado &gt; código atual &gt; Git &gt; testes &gt; config &gt; schema/migrations &gt; docs recentes &gt; docs históricos &gt; comentários &gt; inferência.

## Topologia real (CONFIRMADO)

**Um único repositório Git monorepo** — não há múltiplos repos, não há submodules, não há worktrees adicionais (`git worktree list` retorna apenas o worktree principal). Remote único: `https://github.com/gfrozzavasconcelos-dev/mineops-crm.git`.

```
c:\Users\Win11\Desktop\Desenvolvimento\mineops-crm\   (raiz lógica = raiz do workspace)
├── src/                          — CRM web (TanStack Start/React 19/Supabase)
├── LinkedIn Profile Extension/   — Extensão 1 (ativa, canônica para conector de perfil)
├── LinkedIn Scr Extension/       — Extensão 2 (ativa, extrator de páginas de empresa)
├── linkedin-worker/              — Serviço local Node/TS + Playwright (novo, criado ~18/08)
│   └── native-messaging/         — scripts de registro/remoção do Native Messaging Host (HKCU)
├── extensions/archive/           — 3 extensões pré-unificação, ARQUIVADAS (não instalar)
│   ├── linkedin-scr-v2/
│   ├── extension-v3/
│   └── eexxx-experimental/
├── shared/                       — 4 JSON gerados (área/status/cadência/modelo-comercial) — NUNCA editar manualmente
├── scripts/                      — 25 scripts TS (sync, backfill, import/export, diagnóstico)
├── supabase/
│   ├── migrations/                — 23 migrations (status de aplicação real NÃO CONFIRMÁVEL só pelo header)
│   ├── migrations_archive/        — 1 migration superseded antes de aplicar
│   ├── backfills/                  — 1 SQL de backfill preparado, nunca executado (UPDATE comentado)
│   └── config.toml                — project_id = biwzcyeziuggvnsvyyks
├── docs/
│   ├── claude/                    — 14 docs especializados, convenção [ATUAL]/[DECIDIDO]/[FUTURO]/[OBSOLETO]/[PENDENTE]
│   └── audit-2026-08-22/          — ESTA auditoria (pasta nova, não sobrescreve nada)
├── .claude/                       — vazio (nenhum skill/agent/hook versionado no repo)
├── .github/workflows/ci.yml       — pipeline único (validate: typecheck → test:crm → test:linkedin-extension → test:scr-extension → build → npm audit)
├── .mcp.json                      — declara MCP servers: playwright, chrome-devtools (--autoConnect)
├── .lovable/project.json          — vínculo com Lovable Cloud
├── CLAUDE.md, AGENTS.md, CHATGPT.md, SKILL_MESTRE_ANALISTA_FULLSTACK_MINEOPS_CRM.md, MIGRACAO_SUPABASE.md
├── package.json                  — scripts reais (ver PROJECT_TESTING_TOOLCHAIN.md)
└── node_modules/, .output/, .wrangler/, .tanstack/  — build/gerados, ignorar
```

## As "duas extensões" — identificação explícita

|                            | LinkedIn Profile Extension                                                                                                 | LinkedIn Scr Extension                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Diretório                  | `LinkedIn Profile Extension/`                                                                                              | `LinkedIn Scr Extension/`                                                                             |
| Nome no manifest           | "MineOps CRM LinkedIn Connector"                                                                                           | "EC Projetos — Extrator LinkedIn"                                                                     |
| Versão                     | 1.0.1                                                                                                                      | 4.0.0                                                                                                 |
| Finalidade                 | Conecta UM perfil pessoal do LinkedIn ao contato do CRM (lookup/criar/atualizar status), sem automação de conexão/mensagem | Extrai nome/cargo/perfil da aba "Pessoas" de páginas de empresa/escola, em fila, para TXT             |
| Fala com Supabase?         | **Sim**, direto (REST + Auth)                                                                                              | **Não** — zero, nem via worker                                                                        |
| Native Messaging / worker? | Não usa                                                                                                                    | **Sim** — modo worker opcional (Native Messaging → `linkedin-worker/`), com modo legado como fallback |
| Estado                     | Ativa, canônica, desenvolvimento contínuo                                                                                  | Ativa, desenvolvimento contínuo, mid-flight (mudanças não commitadas no momento da auditoria)         |

**Nota de divergência documental (achado real):** `extensions/archive/README.md` (29/07) afirma _"a extensão ativa e canônica é `LinkedIn Profile Extension/`"_ — frase escrita quando ainda existia um plano de UNIFICAR as extensões em uma só. Esse plano foi revertido antes de concluir; `CLAUDE.md`/`docs/claude/extensao-linkedin.md` (mais recentes) confirmam que as DUAS continuam separadas por decisão explícita. Tratar a frase do archive README como **DESATUALIZADA**, não como estado atual.

## Linhagem das extensões arquivadas (CONFIRMADO via `extensions/archive/README.md` + comparação de código)

```
linkedin-scr-v2 (26/06) ──► eexxx-experimental (28/06 19:50)
                        └─► extension-v3       (28/06 20:06)
                                  │
                                  ▼ (absorveu fila/kill-switch/CSV de v3 + keyword-search de eexxx,
                                    corrigiu 10 bugs catalogados)
                        LinkedIn Scr Extension (atual, v4.0.0)
```

`regra-crm.js` (espelho de classificação comercial) foi **deletado** de `LinkedIn Scr Extension/` em 2026-08-20 — não movido, removido de propósito junto com seu gerador (`scripts/sync-extension-simul8.ts`) e seu teste de paridade — a extensão passou a ser puramente extratora, sem classificação comercial.

## `linkedin-worker/` — o que é

Pacote Node/TypeScript **separado** (próprio `package.json`, próprio `node_modules`) — Playwright nunca é dependência do CRM web, por decisão de propósito documentada no próprio `package.json`. Roda a extração da `LinkedIn Scr Extension` fora do Chrome do usuário, via um perfil de navegador Playwright dedicado (`%APPDATA%\mineops-linkedin-worker\perfil-linkedin`). Comunica com a extensão via Chrome Native Messaging (framing binário oficial: 4 bytes little-endian + JSON UTF-8).

## Onde vive cada regra que se repete entre CRM e extensões (ver PROJECT_BUSINESS_RULES.md para detalhe)

- `src/lib/crm/*.ts` é a **fonte única real**, sempre.
- `shared/*.json` são **gerados** a partir de `src/lib/crm/` via `scripts/*Sync.ts` + `scripts/sync-extension-*.ts` — nunca editar manualmente, nunca lidos de volta pelo CRM.
- `LinkedIn Profile Extension/linkedin-utils.js` mantém um **espelho manual, testado** das regras (não pode `import` de `src/lib/crm/` — é script clássico sem bundler).
- `linkedin-worker/src/identity.ts` **importa direto** de `src/lib/crm/dedupe`/`linkedinIdentity` (é TypeScript sem restrição de bundler) — zero duplicação aqui.
- `LinkedIn Scr Extension/scraper-core.js` tem sua PRÓPRIA lógica de slug/dedupe (duplicação residual, pois também é script clássico) — não há mais classificação comercial nela desde 2026-08-20.

## Arquivos de auditoria gerados nesta tarefa

Todos em `docs/audit-2026-08-22/` (pasta nova, não sobrescreve `docs/claude/`):
`PROJECT_CURRENT_STATE.md`, `PROJECT_REPOSITORY_MAP.md` (este arquivo), `PROJECT_ARCHITECTURE.md`, `PROJECT_BUSINESS_RULES.md`, `PROJECT_DATABASE.md`, `PROJECT_EXTENSIONS.md`, `PROJECT_METRICS.md`, `PROJECT_SECURITY.md`, `PROJECT_UI_UX_PERFORMANCE.md`, `PROJECT_TESTING_TOOLCHAIN.md`, `PROJECT_TECH_DEBT.md`, `PROJECT_OPEN_QUESTIONS.md`, `PROJECT_BASELINE.json`.
