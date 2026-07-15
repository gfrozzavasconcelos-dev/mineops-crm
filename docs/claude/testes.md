# Testes — MineOps CRM

> Referenciado por `CLAUDE.md`. Detalhe dos comandos — a política de quando
> rodar cada um está no `CLAUDE.md` principal (Seção "Estratégia de
> testes"), não duplicada aqui.

## [ATUAL] Scripts de teste existentes (`package.json`)

| Script | Cobre | Runner |
|---|---|---|
| `npm run test:crm` | `src/lib/crm/*.test.ts` (regras de negócio puras) | `tsx --test` |
| `npm run test:extension` | `chrome-extension/*.test.mjs` (conector individual) | `node --test` |
| `npm run test:extension-extrator` | `chrome-extension-extrator/**/*.test.mjs` (extrator multiempresa) | `node --test` |
| `npx tsc --noEmit` | Type-check de todo o projeto | — |
| `npm run build` | Build de produção (`vite build`) | — |
| `npm run lint` | ESLint em todo o repositório | — (não usar como padrão, ver abaixo) |

Não faltam scripts focados o suficiente para o uso atual — não foi
identificado benefício evidente em adicionar novos nesta reorganização.
Se uma tarefa futura precisar de um script dedicado (ex.: rodar só um
subconjunto de `test:crm`), registrar a necessidade aqui antes de
implementar.

## [DECIDIDO] Quando rodar cada um

- Durante o desenvolvimento: teste focado no arquivo/módulo alterado
  (`npx tsx --test <arquivo>.test.ts` ou `node --test <arquivo>.test.mjs`),
  não a suíte inteira a cada mudança pequena.
- No fechamento de uma funcionalidade/pacote: `test:crm` + `tsc --noEmit` +
  `build` sempre; `test:extension`/`test:extension-extrator` quando a
  mudança impactar alguma das duas extensões, ou no fechamento de um pacote
  maior.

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
- Extensões Chrome: quando o arquivo tem efeito colateral de topo (ex.:
  `content.js`), usar sandbox `node:vm` com `document`/`chrome` falsos (ver
  `chrome-extension/content.test.mjs`); quando o arquivo só define funções
  (ex.: `page-worker.js`), `import` direto basta, com globals
  (`document`/`window`) trocados por fakes antes/depois de cada teste.
- Camada de UI pura (popup/review HTML+JS de extensão, ou uma tela React
  sem lógica extraída): validação manual documentada no relatório da
  tarefa é aceitável quando não há `jsdom` no projeto — não adicionar
  `jsdom` como dependência nova só para isso sem autorização.

## [DECIDIDO] Sincronização entre CRM e extensão

Regras replicadas na extensão (status, área) têm scripts de sincronização
dedicados (`sync:extension-status`, `sync:extension-area`) com teste
próprio que garante que o bloco gerado nunca fica defasado da fonte
(`src/lib/crm/situacao.ts`/`areaClassifier.ts`). Ao alterar a fonte, sempre
rodar o sync correspondente antes de considerar a tarefa concluída.
