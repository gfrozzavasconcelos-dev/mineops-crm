# Arquitetura — MineOps CRM e sistemas relacionados

## Diagrama global

```
                         ┌────────────────────────────┐
                         │        Supabase             │
                         │  (biwzcyeziuggvnsvyyks)      │
                         │  Postgres + Auth + REST      │
                         └────┬──────────┬────────────┘
                              │ REST+Auth │ REST+Auth
                 ┌────────────┘           └───────────────┐
                 ▼                                          ▼
        ┌──────────────────┐                    ┌────────────────────────┐
        │  MineOps CRM web  │                    │ LinkedIn Profile        │
        │  (TanStack Start) │                    │ Extension (MV3)         │
        │  src/              │                    │ — content.js detecta    │
        └──────────────────┘                    │   relacionamento,        │
                 ▲                                │   background.js fala    │
                 │ humano lê/edita                │   com Supabase          │
                 │                                └────────────────────────┘
                 │ import manual de TXT
        ┌──────────────────┐
        │  LinkedIn Scr      │   (nunca fala com Supabase)
        │  Extension (MV3)   │
        │  — extrai pessoas   │
        │    de página empresa│
        └────────┬──────────┘
                 │ Native Messaging (opcional, "modo worker")
                 ▼
        ┌──────────────────┐
        │  linkedin-worker    │  Node/TS + Playwright, perfil de browser dedicado
        │  (processo local)   │  fila persistente (fila.json), nunca fala com Supabase
        └──────────────────┘
```

## CRM: UI → domínio → dados → banco

```
src/routes/**.tsx  (TanStack Router, file-based)
   │  usa componentes compartilhados: PageShell/PageHeader/QueryState/EmptyState/
   │  ListPagination/FilterableColumnHeader/DebouncedSearchInput/BulkActionBar/
   │  StatusBadge/PriorityBadge/Table (ui/table.tsx)
   ▼
src/lib/crm/*.ts  (95+ módulos — ÚNICA fonte de regra de negócio)
   │  situacao.ts, atividades.ts, indicadores.ts, duplicados*.ts, dedupe.ts,
   │  classify.ts, areaClassifier.ts, oportunidades.ts, negocios.ts, historico.ts…
   ▼
@supabase/supabase-js client  (src/integrations/supabase/client.ts — anon key, browser)
   │  + client.server.ts (service_role, SERVER-ONLY, hoje sem importador real)
   ▼
Supabase Postgres (13 tabelas, RLS "autenticado apenas", sem RBAC)
```

## Extensão 1 (LinkedIn Profile Extension) — fluxo

```
Página linkedin.com/in/<slug>
   │  content_scripts (linkedin-utils.js → content.js), document_idle
   ▼
content.js: normaliza URL, extrai nome/cargo/empresa, detecta relacionamento
   │  (detectarRelacionamentoLinkedin — CONFIRMED/PROBABLE/INDETERMINATE)
   │  chrome.runtime.sendMessage(...)
   ▼
background.js (service worker) — ÚNICA camada que fala com Supabase
   │  valida transição (transicaoRelacionamentoValidaExt), CAS PATCH em contatos,
   │  grava historico_transicoes_status, aplica cadência de follow-up
   ▼
Supabase (contatos, historico_transicoes_status, empresas, responsaveis)
```

## Extensão 2 (LinkedIn Scr Extension) + linkedin-worker — fluxo (dois modos, mutuamente exclusivos)

```
MODO LEGADO (padrão/fallback):
Página linkedin.com/company/<slug>/people/*
   │  content_scripts (scraper-core.js → content.js)
   ▼
content.js dirige o DOM (scroll/clique), scraper-core.js decide (pura, sem chrome.*)
   │  fila em chrome.storage.local, orquestrada por background.js
   ▼
background.js gera TXT (chrome.downloads.download, data: URL) — NUNCA toca Supabase

MODO WORKER (opt-in, exige worker rodando + sessão LinkedIn válida no worker):
background.js ──Native Messaging (framing 4-byte length + JSON)──► linkedin-worker (Node)
   │  WORKER_START_JOB/STOP/CANCEL/STATUS/PING          WORKER_JOB_*/PONG/STATUS/ERROR
   ▼                                                            │
                                                    Playwright dirige um Chromium
                                                    com perfil dedicado (login manual,
                                                    nunca automatizado)
                                                            │
                                                    fila.json (escrita atômica: tmp+rename,
                                                    retry em EPERM/EBUSY do Windows)
                                                            ▼
                                                    também gera saída para a extensão
                                                    (NUNCA Supabase)
```

**Ponte para o CRM em ambos os modos: sempre manual/humana** — o TXT é importado pelo humano em `/importar` (CRM), nunca escrito automaticamente.

## ERD textual (13 tabelas — ver PROJECT_DATABASE.md para o detalhe coluna-a-coluna)

```
responsaveis ──(SET NULL)──┬──────────────────────────────────────────┐
                            ▼                                          ▼
                        empresas ◄──(SET NULL)── (referenciada por quase toda tabela)
                            │
                            ▼ (SET NULL)
                        contatos ──┬─(CASCADE)→ interacoes
                            │       ├─(SET NULL)→ oportunidades
                            │       ├─(SET NULL via tarefas legado)
                            │       ├─(CASCADE)→ historico_transicoes_status
                            │       ├─(CASCADE)→ negocios_contatos ◄─(CASCADE)── negocios
                            │       └─(CASCADE)→ tarefa_contatos ◄─(CASCADE)── tarefas
                            └─(SET NULL)→ proxima_acao_empresa (via contato_id/proximo_contato_sugerido_id)
empresas ──(CASCADE)──► proxima_acao_empresa
modelos_mensagem, config_listas — standalone, sem FK
```

## Fluxo comercial (funil conceitual)

```
Empresa (mapeada) → Contato (Não conectado → Convite enviado → Conectado)
                                                       │
                                       ┌───────────────┴───────────────┐
                                       ▼ (Em nutrição)                 ▼ (Em agendamento — pula nutrição)
                                       └───────────────┬───────────────┘
                                                        ▼
                                            Agendado → Em proposta → Ganho
                                                        │
                                            (Perdido alcançável de QUALQUER etapa)

Em paralelo, a partir de qualquer ponto do contato:
  Oportunidade (funil próprio: Apresentação inicial → ... → Proposta enviada → Negociação → Ganho/Perdido)
        │
        ▼ (avança para formalização)
  Negócio (funil próprio: Proposta em preparação → ... → Aprovada → Ganha/Perdida/Pausada)
```

## Invariantes arquiteturais (tratar como permanentes, não circunstanciais)

- `src/lib/crm/*.ts` é sempre a fonte única de regra de negócio — nunca duplicar em rotas/componentes/scripts sem um mecanismo de sincronização testado.
- CRM → `shared/*.json` → extensão é **sempre unidirecional** — os JSONs são gerados, nunca lidos de volta pelo CRM.
- Contato (abordagem/prospecção) ≠ Oportunidade (funil inicial) ≠ Negócio (proposta formal) — três vocabulários e três status ladders deliberadamente distintos, nunca unificados.
- Nenhuma automação de login/MFA em nenhum serviço, em nenhum sistema (CRM, extensões, worker) — sempre ação humana.
- Nenhuma extensão/worker usa `service_role` — todas usam Auth de usuário real ou nenhuma autenticação Supabase (Scr Extension).
- Ambiguidade em dedupe/identidade/merge nunca é resolvida automaticamente — sempre exposta para decisão humana.
