# Arquivo — extensões de scraping LinkedIn (pré-unificação)

> Trazidas para o Git em 2026-07-29 (Fase 0 do projeto de unificação das
> extensões). Antes disso viviam **apenas** em
> `Desktop\Desenvolvimento EC Projetos\2. Extensão Prospecção Google Chrome\`,
> fora de qualquer controle de versão.

## Por que estão aqui

Estas três extensões **não são o produto ativo** e não devem ser instaladas no
Chrome para uso diário. Estão versionadas por dois motivos:

1. **Preservação** — era código sem backup nenhum.
2. **Matéria-prima do merge** — cada uma tem ideias que vão ser absorvidas pela
   extensão unificada. Este documento registra o que vale salvar de cada, para
   ninguém precisar reler 60KB de JS depois.

A extensão ativa e canônica é `LinkedIn Profile Extension/` na raiz do repo.

## Linhagem

Ordem real de criação (por `mtime` do `background.js`):

```
linkedin-scr-v2  (26/06)  →  eexxx-experimental (28/06 19:50)
                          →  extension-v3       (28/06 20:06)
```

`extension-v3` é evolução direta da `linkedin-scr-v2` (traz literalmente o
comentário `// PRESERVADO: runExtraction (etapas 1-4) — não alterada`).
`eexxx-experimental` é um **ramo paralelo**, reescrito a partir do snippet
`JAVASCRIPT COLETA KEYWORD GERENTE.txt`, com arquitetura diferente (lógica no
`content.js`, não injetada via `executeScript`).

O número de `version` no manifest **engana**: `eexxx` diz `1.0.0` mas é
posterior à `2.0.0`.

## Quadro comparativo

|                           | linkedin-scr-v2   | extension-v3                | eexxx-experimental              |
| ------------------------- | ----------------- | --------------------------- | ------------------------------- |
| Manifest version          | 2.0.0             | **3.0.0**                   | 1.0.0 (enganoso)                |
| Página alvo               | qualquer LinkedIn | qualquer + fila de empresas | só `/company/*/people/*`        |
| Fila multiempresa         | não               | **sim**, persistida         | sim, com bug travante           |
| Filtro por keyword        | não               | não                         | **sim** (`'gerente'` hardcoded) |
| Entrega                   | clipboard         | CSV único                   | 2 CSVs (leads + falhas)         |
| Integração CRM/Supabase   | **não**           | **não**                     | **não**                         |
| Testes                    | 0                 | 0                           | 0                               |
| Parada real (kill switch) | sim (`__EC_STOP`) | sim (`__EC_STOP`)           | **não**                         |
| Teto de cliques           | 200               | 200                         | **nenhum** (`while(true)`)      |

**Mais completa: `extension-v3`.** É a única que soma os dois modos de operação
(aba única + fila), fila persistida em `chrome.storage.local` com `currentIndex`
/ `failedCompanies`, validação de página antes de extrair (`validarPagina`
detecta login/authwall/404), kill switch honrado dentro dos loops e parâmetros
configuráveis na UI.

## O que vale salvar de cada

**`extension-v3`** — a base da colheita:

- Modelo de fila com `currentIndex` + `failedCompanies` + `startedAt/finishedAt`.
- `validarPagina()` — detecta `/login`, `/authwall`, 404 e `body.length < 500`
  antes de tentar extrair (evita gravar lixo silenciosamente).
- Kill switch via `window.__EC_STOP`, checado dentro dos loops.
- Geração de CSV com BOM (`﻿`) — abre correto no Excel pt-BR.

**`eexxx-experimental`** — duas ideias boas, isoladas:

- **Etapa 0 / busca por keyword**: preenche o campo de busca de funcionários da
  empresa usando o native setter
  (`Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set`)
  - `KeyboardEvent` Enter. Delega o filtro ao próprio LinkedIn em vez de baixar
    a empresa inteira e filtrar depois — muito mais eficiente.
- **`aguardarPaginaPronta()`**: watchdog com polling de 500ms esperando o React
  do LinkedIn montar de fato, em vez de confiar num `sleep` fixo. É a resposta
  certa para a classe de bug "extraiu antes de renderizar".
- CSV separado de falhas (`ec_falhas_*.csv`) com motivo por empresa.

**`linkedin-scr-v2`** — só valor histórico. Tudo que tem foi absorvido pela v3.

## Bugs conhecidos (NÃO corrigir aqui — código arquivado)

Registrados para não serem reintroduzidos na extensão unificada:

1. **`extension-v3` — race condition na fila.** `TIMEOUT_EMPRESA = 90000` é
   menor que o tempo real de extração (com `maxTentativas=200` a ~1,6s/clique
   passa de 5 min). O timeout chama `onEmpresaFalhou` (que faz `currentIndex+1`)
   e depois a extração ainda em curso manda `COMPANY_DONE` (que faz
   `currentIndex+1` de novo) → empresa pulada + falha falsa + duas empresas
   processadas em paralelo na mesma aba.
2. **`eexxx` — deadlock na fila.** Em `processarAtual()` o `catch` chama
   `await registrarFalha(...)` **antes** de zerar `aguardandoColeta`;
   `registrarFalha` → `avancar()` → `processarAtual()`, que retorna de imediato
   no guard `if (aguardandoColeta) return;`. Primeira falha = fila travada para
   sempre, `isRunning` preso em `true`.
3. **`eexxx` — botão "Parar" não para nada.** `parar()` só faz
   `setEstado({ isRunning: false })`; o `while (true)` do `content.js` não
   consulta flag alguma.
4. **`extension-v3` — aba com `active: false`.** O Chrome faz throttling de
   timers em aba oculta (mínimo ~1s), então os `sleep(100)` da Etapa 2 viram
   ~1s e o lazy-load por viewport pode não disparar → sub-coleta silenciosa
   _e_ estouro do `TIMEOUT_EMPRESA`.
5. **`extension-v3` — `normalizarUrl()` não remove querystring.**
   `.../company/vale/?trk=x` vira `.../company/vale/?trk=x/people/`, URL
   inválida → falha sem causa aparente. `eexxx` trata isso corretamente.
6. **~130 linhas duplicadas** entre `runExtraction` e `runExtractionFila` na
   `extension-v3` — duas réguas de extração para manter em sincronia.
7. **Extração de nome/cargo por heurística frágil** (as três, código idêntico):
   sobe 4 níveis de `parentElement` a partir da âncora `a[href*="/in/"]` e lê
   `container.innerText.split('\n')`, com `nome = linhas[0]`. Quebra a qualquer
   mudança de wrapper do LinkedIn.
8. **Seletores internos do LinkedIn hardcoded**:
   `button.scaffold-finite-scroll__load-button` (as três) e
   `textarea.org-people__search-input` + `placeholder*="funcionários"`
   (`eexxx`, só funciona com UI em pt-BR).
9. **`linkedin-scr-v2` — Etapa 4 polui o resultado**: empurra
   `{nome:'—', cargo:'—', link}` para todo `a[href*="/in/"]` não capturado,
   incluindo o próprio usuário na navbar, "Pessoas que você talvez conheça" e
   rodapé.
10. **`linkedin-scr-v2` — resultado volátil**: `lastResult` vive só na memória
    do popup; fechar o popup durante a extração perde tudo.

## Ritmo de colheita (decisão registrada)

A pauta de rate limiting/jitter foi discutida em 2026-07-29 e a decisão do
usuário foi **priorizar volume**, mantendo o comportamento agressivo atual
(delays fixos, sem jitter, sem pausa entre empresas, até 200 cliques por
empresa). Na extensão unificada esses valores passam a ser **configuráveis**
(hoje são hardcoded no `content.js` da `eexxx` — isso é bug), com os defaults
agressivos como escolhido. Ver `docs/claude/extensao-linkedin.md`.

## Integração com o CRM: nenhuma das três tem

Verificado por grep em todos os arquivos: zero ocorrência de `fetch(`,
`supabase`, `XMLHttpRequest`, `Bearer` ou webhook. As três são 100% offline —
a ponte para o CRM é o CSV, importado à mão. Eliminar esse passo manual é o
objetivo central da unificação.
