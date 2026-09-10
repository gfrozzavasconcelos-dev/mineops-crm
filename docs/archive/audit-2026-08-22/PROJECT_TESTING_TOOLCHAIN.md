# Testes, build, toolchain, Claude Code (auditoria 2026-08-22)

## Scripts reais (`package.json`, raiz)

| Script                                                                                                                                                                                                                                                                                                                           | Comando                                                    | Propósito                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| `dev`/`build`/`preview`                                                                                                                                                                                                                                                                                                          | `vite dev/build/preview`                                   | App CRM                                        |
| `lint`                                                                                                                                                                                                                                                                                                                           | `eslint .`                                                 | Não é padrão rodar globalmente (ver CLAUDE.md) |
| `test:crm`                                                                                                                                                                                                                                                                                                                       | `tsx --test src/lib/crm/*.test.ts src/hooks/*.test.ts`     | **1430/1431**, 1 falha pré-existente conhecida |
| `test:linkedin-extension`                                                                                                                                                                                                                                                                                                        | `node --test "LinkedIn Profile Extension/*.test.mjs"`      | **444/444**                                    |
| `test:scr-extension`                                                                                                                                                                                                                                                                                                             | `node --test "LinkedIn Scr Extension/*.test.mjs"`          | **107/107**                                    |
| `typecheck`                                                                                                                                                                                                                                                                                                                      | `tsc --noEmit && npm run typecheck:scripts`                | Passa limpo                                    |
| `import:contatos`, `update:contact-status`, `normalize:status`, `normalize:etapa`, `backup:supabase`, `migrate:new-supabase`, `backfill:linkedin`, `backfill:area`, `backfill:perdidos`, `dryrun:prazo-oportunidades`, `volumetria:status`, `sync:extension-*` (status/area/cadencia/modelo/mensagens), `diagnostico:interacoes` | Ver PROJECT_TECH_DEBT.md para classificação de cada script |

`linkedin-worker/package.json`: `start`, `login` (abre janela visível de login), `test` (`tsx --test src/*.test.ts` — **36/40**), `typecheck` (não executado nesta auditoria).

## CI (`.github/workflows/ci.yml`)

Trigger: PR/push para `main`. Job único `validate` (ubuntu, node 24, timeout 15min): checkout → `npm ci` → `typecheck` → `test:crm` → `test:linkedin-extension` → `test:scr-extension` → `build` → `npm audit --omit=dev`. Nenhum job de deploy automático encontrado neste workflow.

## Resultados reais desta sessão (não reaproveitados de docs antigas)

| Comando                         | Resultado                                                     |
| ------------------------------- | ------------------------------------------------------------- |
| `npm run test:crm`              | 1430/1431 pass                                                |
| `test:linkedin-extension`       | 444/444 pass                                                  |
| `test:scr-extension`            | 107/107 pass                                                  |
| `npm run typecheck`             | limpo                                                         |
| `npm run build`                 | limpo                                                         |
| `npm audit` (CRM)               | 2-3 HIGH (transitivas)                                        |
| `npm audit` (`linkedin-worker`) | 0                                                             |
| `linkedin-worker` `npm test`    | 36/40 pass (4 falhas, timing flaky, ver PROJECT_TECH_DEBT.md) |

## Cobertura funcional (matriz resumida)

| Área                            | Teste existe?            | Tipo                                                                                                                                                                                | Qualidade                                                                                                                                                  |
| ------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domínio CRM (`src/lib/crm/`)    | Sim, extensivo           | Unit (Node `--test`)                                                                                                                                                                | Alta — ~95 módulos, maioria com `.test.ts` próprio, invariantes de negócio provadas por teste (reconciliação de import, paridade de sync, código obsoleto) |
| UI/rotas CRM                    | Parcial                  | Testes "source-text" (leem o arquivo real via `fs` e fazem assert em string/regex) — ex.: `rootShell.test.ts`, `dashboard-contatos-parity.test.ts`, `historico-integridade.test.ts` | Um padrão específico deste projeto (sem jsdom) — bom para travar convenções, não substitui teste de interação real                                         |
| LinkedIn Profile Extension      | Sim                      | Unit (`node --test`, DOM via fixtures manuais/`node:vm`)                                                                                                                            | Alta — 444 testes, cobre manifest/regras/extrator/detector de relacionamento                                                                               |
| LinkedIn Scr Extension          | Sim, exceto `content.js` | Unit                                                                                                                                                                                | Alta na lógica pura; gap conhecido e documentado no driver de DOM                                                                                          |
| `linkedin-worker`               | Sim                      | Unit                                                                                                                                                                                | 4 testes flaky em `orchestrator.test.ts` — precisa investigação (fora do escopo desta auditoria read-only)                                                 |
| Homologação viva (browser real) | Sim, mas manual/pontual  | E2E manual via MCP Playwright/chrome-devtools nas sessões de trabalho                                                                                                               | Não é uma suíte automatizada — depende do humano/agente rodar                                                                                              |
| Segurança dedicada              | Não                      | —                                                                                                                                                                                   | Nenhuma suíte de teste de segurança automatizada encontrada                                                                                                |

## Claude Code / IDE / MCP (CONFIRMADO)

- `.claude/` no repo está **vazio** — nenhum skill/agent/hook versionado neste projeto especificamente.
- `.mcp.json` (raiz): declara `playwright` (`npx @playwright/mcp@latest`) e `chrome-devtools` (`npx chrome-devtools-mcp@latest --autoConnect`).
- Sem `.vscode/` — nenhuma configuração de IDE versionada.
- Configuração global do usuário (`~/.claude/settings.json`) só define `"model": "sonnet"` — nada de skills/agents/hooks/MCP adicionais fora do repo confirmado nesta sessão (não inspecionado a fundo por respeito à privacidade — `.credentials.json` explicitamente NÃO foi lido).

## Deploy

- `docs/claude/current-state.md` afirma o CRM está live em `crm.ecprojetos.com.br` via Vercel — **INFERIDO**, não confirmado por esta auditoria (nenhuma config de deploy Vercel foi lida a fundo nesta sessão; `.wrangler`/`.output` no diretório sugerem também um caminho de build Cloudflare/Nitro, cuja relação exata com o deploy real não foi verificada).
