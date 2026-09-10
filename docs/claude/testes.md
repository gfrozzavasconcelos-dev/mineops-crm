# Testes — MineOps CRM

> Referenciado por `CLAUDE.md`. Detalhe dos comandos — a política de quando
> rodar cada um está no `CLAUDE.md` principal (Seção "Estratégia de
> testes"), não duplicada aqui.

## [ATUAL] Scripts de teste existentes (`package.json`)

| Script                                      | Cobre                                                                                                                                                                       | Runner                               |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `npm run test:crm`                          | `src/lib/crm/*.test.ts` (regras de negócio puras) e `src/hooks/*.test.ts` (hooks de mutation/query testáveis via `MutationObserver`/`QueryClient`, sem DOM)                 | `tsx --test`                         |
| `npm run test:linkedin-extension`           | `LinkedIn Profile Extension/*.test.mjs` (conector CRM↔LinkedIn)                                                                                                             | `node --test`                        |
| `npm run test:scr-extension`                | `LinkedIn Scr Extension/*.test.mjs` (extrator/scraper, inclui a ponte com o worker local)                                                                                   | `node --test`                        |
| `npm run test:linkedin-worker`              | Roda `npm test --prefix linkedin-worker` (fila, protocolo Native Messaging, extrator, orquestrador do worker local) — comando raiz desde 2026-08-26, ver seção de CI abaixo | `tsx --test`                         |
| `npm run test:all`                          | Os 4 acima em sequência (`test:crm` → `test:linkedin-extension` → `test:scr-extension` → `test:linkedin-worker`)                                                            | —                                    |
| `npx tsc --noEmit` (ou `npm run typecheck`) | Type-check de `src/**`                                                                                                                                                      | —                                    |
| `npm run typecheck:scripts`                 | Type-check de `scripts/**` (não coberto por `tsc --noEmit` da raiz — `scripts/tsconfig.json` é um projeto TS separado)                                                      | —                                    |
| `npm run build`                             | Build de produção (`vite build`)                                                                                                                                            | —                                    |
| `npm run lint`                              | ESLint em todo o repositório                                                                                                                                                | — (não usar como padrão, ver abaixo) |

`test:extension`/`test:extension-extrator` (apontavam para
`chrome-extension/`/`chrome-extension-extrator/`) foram removidos do
`package.json` nesta tarefa — as duas pastas foram descontinuadas e
removidas do repositório; os dois scripts retornavam "0 testes coletados"
com exit code 0 (falso-verde), silenciosamente, desde a remoção das pastas.

## [DECIDIDO] Quando rodar cada um

- Durante o desenvolvimento: teste focado no arquivo/módulo alterado
  (`npx tsx --test <arquivo>.test.ts` ou `node --test <arquivo>.test.mjs`),
  não a suíte inteira a cada mudança pequena.
- No fechamento de uma funcionalidade/pacote: `test:crm` + `typecheck`
  (`tsc --noEmit` + `typecheck:scripts`) + `build` sempre;
  `test:linkedin-extension`/`test:scr-extension` quando a mudança impactar a
  extensão correspondente, ou no fechamento de um pacote maior. Mudança em
  `linkedin-worker/` (pacote separado, npm próprio): `npm run
test:linkedin-worker` (raiz, desde 2026-08-26) ou `npx tsc --noEmit` +
  `npx tsx --test src/*.test.ts` direto dentro de `linkedin-worker/`.

## [DECIDIDO] Lint

- `npm run lint` (ESLint global) **não é padrão** — não rodar
  automaticamente em toda tarefa.
- Lint restrito aos arquivos alterados é permitido
  (`npx eslint <arquivos-alterados>`), inclusive com `--fix` quando a
  correção é só formatação (`prettier/prettier`) nos arquivos que a própria
  tarefa já está tocando — nunca `--fix` num arquivo pré-existente inteiro
  só para "limpar" débito de lint não relacionado à tarefa.
- Nunca `npm run format` (Prettier global) nem `eslint --fix` no
  repositório inteiro.
- Nunca colar centenas/milhares de linhas de saída de lint na conversa —
  resumir contagem de erros por tipo e mostrar só uma amostra relevante.

## [ATUAL] Convenções de teste por camada

- Módulos puros de regra de negócio (`src/lib/crm/*.ts`): teste unitário
  simples, sem mock de rede, sem DOM.
- Hooks de mutation/query centralizados (`src/hooks/*.ts`, ex.:
  `useExcluirContato`): extrair as `mutationOptions`/`queryOptions` numa
  função exportada separada do próprio hook (que só chama `useMutation`/
  `useQuery` com elas) e testar essa função com um `QueryClient` real +
  `MutationObserver`/`QueryObserver` de `@tanstack/react-query` — reproduz o
  ciclo de vida real (`onMutate`/`mutationFn`/`onSuccess`/`onError`,
  cache) sem precisar de React nem de DOM (ver
  `src/hooks/useExcluirContato.test.ts`).
- Extensão Chrome (`LinkedIn Profile Extension/`): quando o arquivo tem
  efeito colateral de topo (ex.: `content.js`), usar sandbox `node:vm` com
  `document`/`chrome` falsos (ver
  `LinkedIn Profile Extension/content.test.mjs`); quando o arquivo só define
  funções, `import` direto basta, com globals (`document`/`window`)
  trocados por fakes antes/depois de cada teste.
- Camada de UI pura (popup/options HTML+JS de extensão, ou uma tela React
  sem lógica extraída): validação manual documentada no relatório da
  tarefa é aceitável quando não há `jsdom` no projeto — não adicionar
  `jsdom` como dependência nova só para isso sem autorização.

## [ATUAL] CI local versionada

`.github/workflows/ci.yml` roda em `pull_request`/`push` para `main`:
`npm ci` → `npm ci --prefix linkedin-worker` → `typecheck` → `test:crm` →
`test:linkedin-extension` → `test:scr-extension` → `test:linkedin-worker` →
`build` → `npm audit --omit=dev`. Sem secrets, sem acesso ao Supabase, sem
deploy — mesmos comandos desta página, na mesma ordem recomendada de
fechamento de tarefa. Não substitui a validação manual descrita acima
durante o desenvolvimento, só garante que a suíte completa roda antes de
qualquer merge para `main`.

**Correção (2026-08-26)**: esta seção dizia que `linkedin-worker/` não
estava no CI "ainda", por decisão deliberada de 2026-08-19 (evitar baixar
binário de navegador). Isso continua verdade — os testes do worker usam só
fakes, nunca abrem um navegador real (`playwright` é dependência declarada,
mas nenhum teste do pacote a invoca) — então não há custo de binário/
flakiness em rodá-los em CI. Passou a rodar via `npm run test:linkedin-worker`
(root, `npm test --prefix linkedin-worker`), falhando o pipeline se algum
teste do worker quebrar, igual às outras 3 suítes.

## [DECIDIDO] Sincronização entre CRM e extensão

Regras replicadas na extensão (status, área) têm scripts de sincronização
dedicados (`sync:extension-status`, `sync:extension-area`, escrevendo em
`LinkedIn Profile Extension/linkedin-utils.js`) com teste próprio
(`src/lib/crm/statusSync.test.ts`, `src/lib/crm/areaSync.test.ts`, parte de
`test:crm`) que garante que o bloco gerado nunca fica defasado da fonte
(`src/lib/crm/situacao.ts`/`constants.ts`/`areaClassifier.ts`). Ao alterar a
fonte, sempre rodar o sync correspondente antes de considerar a tarefa
concluída.

A régua de **classificação de cargo** (área + senioridade + prioridade) segue o
mesmo padrão para a extensão de scraping: `sync:extension-simul8` escreve em
`LinkedIn Scr Extension/regra-crm.js`, e o teste é de **equivalência**, não de
formato — `src/lib/crm/simul8ScrSync.test.ts` roda os mesmos cargos pelo
TypeScript e pelo espelho e exige resultado idêntico. É a garantia mais forte
das três: não checa "as listas batem", checa "as duas concluem a mesma coisa".
