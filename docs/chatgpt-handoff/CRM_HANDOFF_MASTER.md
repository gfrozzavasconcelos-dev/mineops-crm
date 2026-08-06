# CRM_HANDOFF_MASTER — Auditoria técnica completa (mineops-crm)

> Auditoria somente-leitura, gerada em 2026-07-26. Nenhum arquivo funcional,
> migration, dado real ou credencial foi alterado, criado ou exposto por esta
> tarefa — só os 6 documentos de `docs/chatgpt-handoff/`. Toda afirmação abaixo
> é rotulada como **confirmado** (evidência direta em código/git/comando) ou
> **doc antiga, não revalidado** (afirmação de uma documentação pré-existente
> que não foi recruzada com o código atual). Branch auditada: `feature/ui-redesign`,
> commit `f23e2a5`.

## 1. Resumo executivo

1. O CRM está funcional: build, typecheck e as duas suítes de teste automatizado
   (615 + 274 casos) passam sem falha nesta auditoria.
2. **Achado central desta auditoria**: a documentação interna do projeto
   (`docs/claude/supabase-e-migrations.md`, `docs/claude/extensao-linkedin.md`,
   `docs/claude/current-state.md`, `docs/correcoes-pendentes-crm-simul8.md`,
   `docs/plano-rls-crm-simul8.md`) descreve RLS aberta e ausência de autenticação
   de usuários — isso está **desatualizado desde 2026-07-24**. O código atual e o
   histórico de commits confirmam que RLS foi fechada (exige `auth.uid()`),
   autenticação real existe (Supabase Auth + `RouteGuard`), e a extensão Chrome
   passou a exigir login.
3. Ciclo de segurança recente (2026-07-23/24, não documentado em `docs/claude/`):
   RLS fechada em 13 tabelas, extensão autenticada, headers de segurança
   aplicados, CSP em modo *Report-Only* (não enforcing — gap real), correção de
   XSS via `href`, injeção de fórmula em CSV, limite de tamanho de importação, e
   correção de uma dependência vulnerável (dev-only).
4. O projeto foi migrado de um fluxo de publicação via **Lovable Cloud**
   (Cloudflare Workers) para deploy em **Vercel** — commit validado `899e567`.
   Não foi possível confirmar se o Lovable Cloud ainda é usado em paralelo (ver
   Seção 15).
5. Dois itens de ação manual ficaram registrados em documentação histórica e não
   têm confirmação de execução: revogação de um Personal Access Token do
   Supabase usado numa migração de projeto, e rotação de uma anon key antiga.
6. Duas entidades comerciais distintas — **Oportunidades** (funil inicial) e
   **Negócios** (propostas avançadas) — não devem ser confundidas; têm tabelas,
   lógica e telas próprias.
7. Não há RBAC/perfis de acesso diferenciados — decisão de produto documentada
   no próprio código, não uma lacuna acidental.
8. Não há CI/CD configurado (`.github/workflows` ausente) — toda validação
   (build/typecheck/testes) é manual, via `npm run`.

## 2. Contexto comercial

**EC Projetos** — consultoria de infraestrutura/logística/engenharia/simulação
operacional, comercializa o **SIMUL8** (Minitab). Setores-alvo: mineração,
siderurgia, fertilizantes, infraestrutura, logística, portos, ferrovias,
indústria pesada, energia. O CRM apoia prospecção B2B, follow-up, priorização de
leads e acompanhamento de funil, com comportamento próximo de
Notion/HubSpot/Pipedrive adaptado ao contexto da empresa.

**Régua de priorização de contatos** (`src/lib/crm/classify.ts`,
`areaClassifier.ts`): Alta (cargo/área operacional + senioridade de
gestão/especialista sênior), Média (relação técnica sem senioridade clara),
Baixa/descartar (RH, jurídico, financeiro, marketing, administrativo genérico,
estagiário). Editável manualmente sempre.

**Estados do funil de Contatos** (`STATUS_ABORDAGEM_OFICIAIS`,
`src/lib/crm/situacao.ts`): Não abordado → Convite enviado → Conectado → Não
aceitou / 1º e 2º MENSAGEM ENVIADA → Respondeu → Em conversa → E-mail enviado →
Apresentação enviada → Follow-up necessário → Reunião agendada → Reunião
realizada → Oportunidade criada → Perdido → Cliente. "Sem interesse"/"Sem fit"
não são mais status — são motivos estruturados de "Perdido".

**Conflito de negócio não resolvido** (doc antiga vs. código): uma versão
anterior do `CLAUDE.md` descrevia "Conectado" como descontinuado (deveria
normalizar para "Convite enviado"). O código atual trata "Conectado" como
status oficial e distinto, com sua própria seção na tela de Empresa. **Fonte a
seguir até decisão em contrário: o código** (`situacao.ts`).

**Oportunidades vs. Negócios** — tabelas e lógica separadas por design
(`src/lib/crm/oportunidades.ts` vs. `negocios.ts`, comentário explícito no
código). Oportunidades = avanço comercial inicial (Kanban por etapa). Negócios =
propostas avançadas (proposta enviada, negociação, ganho/perdido).

## 3. Stack confirmada

| Camada | Tecnologia | Evidência |
|---|---|---|
| Framework | TanStack Start (React 19.2.0, SSR) | `package.json` |
| Build/dev server | Vite 8, Nitro (via wrapper `@lovable.dev/vite-tanstack-config`) | `vite.config.ts`, `package.json` |
| Roteamento | TanStack Router (file-based, `src/routes/`) | `src/routeTree.gen.ts`, `src/router.tsx` |
| Dados/estado | TanStack Query 5 | `package.json`, uso em toda `src/routes/` |
| Estilo | Tailwind CSS 4 + Radix UI + wrappers shadcn/ui (`components.json`) | `package.json`, `src/components/ui/` |
| Formulário/validação | react-hook-form + zod | `package.json` |
| Backend/dados | Supabase (`@supabase/supabase-js` 2.110) — Postgres + Auth | `src/integrations/supabase/` |
| Linguagem | TypeScript strict; scripts rodados via `tsx` | `tsconfig.json`, `scripts/tsconfig.json` |
| Testes | `node --test`/`tsx --test`, sem Jest/Vitest/Playwright de teste automatizado | `package.json` scripts |
| Lint/format | ESLint 9 + typescript-eslint + Prettier (integrado via `eslint-plugin-prettier`) | `eslint.config.js`, `.prettierrc` |
| Deploy | Vercel (produção) — preset condicional no `vite.config.ts` | `docs/DEPLOY_VERCEL.md`, `.vercel/project.json` |
| Gerenciador de pacotes | npm (`package-lock.json` é a única fonte de lock; `bun.lock` removido numa tarefa anterior) | `docs/claude/current-state.md`, ausência de `bun.lock` |

Não há framework de monitoramento/observabilidade (Sentry, Datadog etc.)
configurado no repositório — nenhuma dependência correspondente em
`package.json`, nenhum arquivo de config encontrado.

## 4. Arquitetura

- **Entrada**: `src/start.ts` (bootstrap TanStack Start), `src/server.ts`
  (servidor SSR), `src/router.tsx` (config do QueryClient/Router,
  `staleTime: 30_000`, `refetchOnWindowFocus: false`, `retry: 1`).
- **Camada de domínio**: `src/lib/crm/*.ts` — única fonte de regra de negócio
  (status, cadência, classificação, dedupe, identidade LinkedIn/nome/empresa,
  histórico de transição, CSV, feature flags de schema). Cada módulo tem
  `*.test.ts` ao lado.
- **Camada de dados**: `src/integrations/supabase/client.ts` (cliente browser,
  chave publicável), `client.server.ts` (cliente admin server-only, nunca
  importado por rota/frontend), `auth-middleware.ts` (valida JWT via
  `supabase.auth.getClaims` no servidor), `auth-attacher.ts` (anexa
  `Authorization: Bearer <token>` em toda chamada de serverFn).
- **Camada de UI**: `src/routes/` (rotas/telas), `src/components/` (compartilhados
  fora de `ui/`), `src/components/ui/` (wrappers shadcn/ui), `src/hooks/`
  (`useAtividadesData`, `usePendingKeys`, `useExcluirContato`, `use-mobile`).
- **Autenticação/autorização**: `src/lib/auth/AuthProvider.tsx` (sessão via
  Supabase Auth, estados `loading|anonymous|authenticated`),
  `src/components/auth/RouteGuard.tsx` (guarda única e centralizada em
  `__root.tsx`, protege tudo exceto `/login`, `/esqueci-senha`,
  `/redefinir-senha`). **Sem RBAC** — comentário explícito no código confirma
  que é uma decisão de produto, não uma lacuna.
- **Cache/erro**: `EmptyState`/`QueryState`/`Skeleton` como padrões parciais (ver
  Seção 10); paginação server-side via `.range()` + `ListPagination.tsx` nas
  tabelas principais; `fetchAllRows` (`src/lib/crm/fetchAll.ts`, paginação
  paralela em lotes de 1000) reservado para agregados/dashboards/exportação.
- **Scripts/automação**: `scripts/*.ts` — importação, backfills (LinkedIn, área,
  perdidos), sincronização CRM↔extensão (`sync:extension-status`,
  `sync:extension-area`), backup, migração de projeto Supabase.
- **Extensão**: arquitetura em 2 camadas — `content.js` (detecção de perfil +
  painel) → mensagens → `background.js` (única camada que fala com o Supabase
  REST, com fallback de injeção via `chrome.scripting.executeScript`).
- **Configuração/ambientes**: `.env`/`.env.local` (nunca versionados) para
  desenvolvimento local; Vercel usa variáveis de ambiente próprias (ver Seção
  12); `vite.config.ts` detecta `process.env.VERCEL` para trocar o preset do
  Nitro (Cloudflare por padrão → Vercel quando a env var está presente).

## 5. Inventário funcional

| Módulo | Objetivo | Rota | Tabelas | Status | Testes | Riscos |
|---|---|---|---|---|---|---|
| Dashboard | KPIs e ações prioritárias | `/` | contatos, empresas, tarefas | ativo | indireto (`situacao.ts`, `atividades.ts`) | nenhum crítico |
| Empresas | Cadastro/listagem/detalhe, situação calculada | `/empresas`, `/empresas/$id` | empresas, contatos | ativo | `situacao.test.ts`, `negocios.test.ts` | arquivo de rota grande |
| Contatos | Cadastro/listagem/detalhe, cadência, classificação | `/contatos`, `/contatos/$id` | contatos, empresas | ativo | `situacao.test.ts`, `classify.test.ts`, `areaClassifier.test.ts`, `importMinimo.test.ts` | maior arquivo do repo |
| Tarefas | Listagem/detalhe, views hoje/atrasadas | `/tarefas`, `/tarefas/$id` | tarefas, tarefa_contatos | ativo | `atividades.test.ts` | nenhum crítico |
| Oportunidades | Kanban por etapa do funil | `/oportunidades` | oportunidades | ativo | `oportunidades.test.ts` | UI destoante (menos Badge/Tooltip/EmptyState que as demais telas principais); sem paginação (volume baixo hoje) |
| Negócios | Propostas avançadas, ganho/perdido | `/negocios`, `/negocios/$id` | negocios, negocios_contatos | ativo | `negocios.test.ts` | nenhum crítico |
| Interações | Histórico de contato (canal/tipo/resultado) | `/interacoes` | interacoes | ativo | indireto | nenhum crítico |
| Atividades | Agenda unificada (abordagem/tarefa/oportunidade) | `/atividades`, `/atividades-hoje`, `/atividades-atrasadas` | derivado, sem tabela própria | ativo | `atividades.test.ts`, `rootShell.test.ts` | nenhum crítico |
| Alta prioridade (sem abordagem) | Visão dedicada de contatos de alta prioridade não abordados | `/alta-prioridade-sem-abordagem` | contatos | **órfã na UI** | indireto | acessível só por URL direta |
| Importar/Exportar | CSV de contatos/empresas, preview/dry-run | `/importar` | empresas, contatos | ativo | `dedupe.test.ts`, `csv.test.ts`, `importMinimo.test.ts` | export ainda inclui Status/Prioridade (contraria regra permanente documentada) |
| Modelos | Modelos de mensagem por canal | `/modelos` | modelos_mensagem | ativo | não confirmado | nenhum crítico |
| Configurações | CRUD de responsáveis e listas (segmento/área/fonte/tag) | `/configuracoes` | responsaveis, config_listas | ativo | não confirmado | Status de Contato/Empresa continua fixo no código, não editável (gap de escopo já documentado historicamente) |
| Indicadores comerciais | Dashboard analítico agregado | `/indicadores-comerciais` | agregado | ativo | não confirmado | nenhum crítico |
| Autenticação | Login, recuperação de senha, guarda de rota | `/login`, `/esqueci-senha`, `/redefinir-senha` | Supabase Auth (tabela gerenciada pelo Supabase, fora de `public`) | ativo | não coberto por `test:crm` | sem RBAC (ver Seção 7) |
| Extensão LinkedIn | Reconhecimento/sincronização de contatos no LinkedIn | N/A (extensão Chrome) | contatos | ativo, autenticada desde 07-24 | `test:linkedin-extension` (274) | nenhum crítico |

## 6. Banco de dados

**13 tabelas confirmadas** via `src/integrations/supabase/types.ts`: `empresas`,
`contatos`, `negocios`, `negocios_contatos` (N:N), `oportunidades`, `tarefas`,
`tarefa_contatos` (N:N), `interacoes`, `historico_transicoes_status`,
`proxima_acao_empresa`, `responsaveis`, `modelos_mensagem`, `config_listas`.
Sem enums no schema Postgres (`Enums: { [_ in never]: never }`) — validação de
valores é só na aplicação.

**Extensões**: `pg_trgm` (busca textual, migration `20260718100500`) e
`unaccent` (migration `20260719100000`).

**Colunas geradas**: `empresas.nome_normalizado` (schema base); `contatos.linkedin_chave`
e `contatos.nome_normalizado` (migration `20260719100000` — **atenção**: o
comentário interno do arquivo SQL ainda diz "não aplicada", mas as colunas já
são referenciadas por `types.ts` e por código ativo em `dedupe.ts`/
`identidadeEmpresa.ts`/`importar.tsx`/`linkedinIdentity.ts`; status real de
aplicação em produção **não confirmado por esta auditoria** — recomenda-se
confirmar antes de assumir).

**`linkedin_normalizado`** — esclarecido nesta auditoria: hoje é **único**
entre valores não-nulos (`contatos_linkedin_normalizado_uniq`, migration
`20260713120000`, com guarda que aborta se houver duplicidade remanescente).
Documentação antiga que descreve esse índice como "não-único" reflete um
estado anterior (migration `20260710150000`), já superado.

**RLS — o achado mais importante desta auditoria**: migration
`20260724100000_rls_exige_autenticacao.sql` faz `DROP POLICY` das policies
antigas (`USING (true)`) e cria `CREATE POLICY ... FOR ALL USING (auth.uid() IS
NOT NULL) WITH CHECK (auth.uid() IS NOT NULL)` em 13 tabelas (as listadas
acima). Commit `037c2d1` confirma aplicação real em produção (projeto
`biwzcyeziuggvnsvyyks`), validado por teste ao vivo (SELECT vazio e INSERT
42501 para chave anônima) e pela suíte de testes (615/274 verdes na época). Um
bug de nomes de policy divergentes em `modelos_mensagem`/`config_listas` (que
teria deixado a policy antiga viva nessas 2 tabelas) foi corrigido no mesmo
commit. **Toda documentação que descreve "RLS aberta" é anterior a este commit
e está desatualizada.**

**Feature flags dependentes de schema** (`src/lib/crm/schemaFlags.ts`):

| Flag | Valor | Migration | Aplicada? |
|---|---|---|---|
| `PERDA_MOTIVOS_DISPONIVEL` | `true` | `20260713100000_perda_motivos.sql` | Sim |
| `PRAZO_OPORTUNIDADES_DISPONIVEL` | `true` | `20260713110000_prazo_oportunidades_negocios.sql` | Sim |
| `VERIFICACOES_ACEITE_DISPONIVEL` | `true` | `20260715130000_verificacoes_aceite_convite.sql` | Sim |
| `SERVICOS_PRODUTOS_DISPONIVEL` | `false` | `20260717090000_contatos_servicos_produtos.sql` | Não |

**Migrations propostas nunca aplicadas** (`docs/migrations-propostas-futuras/`):
`20260711100000_responsaveis_auth_perfil.sql` (RBAC/perfil — não implementado,
consistente com a ausência de RBAC confirmada) e
`20260711100100_rls_authenticated_only.sql` (proposta antiga de RLS,
**superseded** pela migration real `20260724100000`, que usa uma abordagem
mais simples de tabela-por-tabela em vez desta proposta).

**Migration arquivada**: `supabase/migrations_archive/20260716120000_contatos_servico_produto.sql`
(campo singular obsoleto, nunca aplicado, substituído pelo multivalorado).

**Backfill não executado**: `supabase/backfills/20260717_backfill_simul8_contatos.sql`.

## 7. Autenticação, autorização e segurança

**Autenticação** (confirmado no código atual): Supabase Auth via
`AuthProvider.tsx` (`getSession`/`onAuthStateChange`) + `RouteGuard.tsx`
(redireciona para `/login` sem sessão, exceto rotas públicas). Recuperação de
senha (`esqueci-senha.tsx`) sempre mostra a mesma mensagem de sucesso (evita
enumeração de e-mail); `redefinir-senha.tsx` exige sessão de recuperação válida
e senha mínima de 8 caracteres; `login.tsx` usa mensagem de erro genérica
(evita enumeração).

**Sem RBAC** — confirmado por comentário explícito no código: todo usuário
autenticado tem o mesmo acesso, sem perfil/vínculo com `responsaveis`. Uma
versão antiga do `CLAUDE.md` descrevia 4 perfis (Administrador/Diretor/
Comercial/Visualizador) — **não implementados**, e a migration que os
proporia (`20260711100000_responsaveis_auth_perfil.sql`) nunca foi aplicada.

**RLS + JWT**: `auth-attacher.ts` anexa o JWT do usuário a toda chamada
server-side; `auth-middleware.ts` valida antes de liberar contexto — RLS
baseada em `auth.uid()` funciona de fato (não é cosmética).

**Extensão Chrome**: desde commit `a704c99`, exige login (mesma conta do CRM
web) via REST direto (`/auth/v1/token`, `/auth/v1/logout`), sessão em
`chrome.storage.local` (token, nunca senha), sem fallback anônimo, renovação de
token com lock de concorrência, bloqueio heurístico contra colar uma chave que
pareça `service_role`.

**Headers/CSP**: `vite.config.ts` define `SECURITY_HEADERS` via
`nitro.routeRules["/**"]` — `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (todos
enforcing). **CSP está em `Content-Security-Policy-Report-Only`, não
enforcing** — decisão deliberada documentada no próprio comentário do código
("promover para enforcing só depois de confirmar que nenhuma diretiva quebra
recurso legítimo"). Nenhum endpoint de coleta de report configurado ainda.
**Risco: médio, é a maior lacuna real entre "hardening feito" e "proteção
ativa".**

**Proteção de entrada** (commit `50e3c77`, confirmado): XSS via `href` bruto de
campo do banco corrigido em 6 pontos (`getSafeExternalHref`); injeção de
fórmula CSV/Excel neutralizada (`toCSV`, prefixo de aspas); limite de tamanho
(10 MB) e linhas (20 mil) na importação — todos com teste.

**Dependências**: `brace-expansion` (dev-only, transitiva de eslint) corrigida
via `npm audit fix` (commit `a29a29d`). `npm audit --omit=dev` executado nesta
auditoria: **1 alta severidade em `postcss`** (path traversal via
auto-load de sourcemap, GHSA-r28c-9q8g-f849) — transitiva de
`tailwindcss`→`lovable-tagger` e de `vite`, ambos em `devDependencies`, não
chega ao bundle de produção. Risco baixo/informativo.

**`service_role`**: confirmado ausente do bundle client-side — só aparece em
comentários de aviso, em `client.server.ts` (server-only, com aviso explícito
de risco), na heurística defensiva da extensão, e como placeholder vazio em
`.env.example`.

**Ações manuais pendentes, não confirmadas por esta auditoria** (registradas em
`docs/correcoes-pendentes-crm-simul8.md` e `docs/auditoria-geral-crm-simul8.md`,
histórico, sem confirmação posterior):
- Revogar o Personal Access Token do Supabase usado na migração de projeto
  (`supabase.com/dashboard/account/tokens`).
- Confirmar rotação de uma anon key antiga (projeto Supabase anterior).

## 8. Integrações e automações

| Integração | Gatilho | Autenticação | Status |
|---|---|---|---|
| Extensão Chrome LinkedIn | ação manual do usuário na página de perfil | Supabase Auth (login obrigatório desde 07-24) | ativa |
| Sincronização CRM↔extensão (status/área) | `npm run sync:extension-status`/`sync:extension-area`, manual | N/A (script local) | ativa, testada (`statusSync.test.ts`/`areaSync.test.ts`) |
| Importação/exportação CSV | ação manual do usuário em `/importar` | sessão do usuário logado | ativa |
| Backfills (LinkedIn, área, perdidos, servicos_produtos) | scripts manuais, `--dry-run` por padrão | credencial local (nunca commitada) | prontos, a maioria não executada contra produção |
| Google Sheets / Notion / HubSpot / Gmail | — | — | `[FUTURO]`, não implementado |

A extensão nunca automatiza convite/mensagem/navegação em massa no LinkedIn —
toda ação de contato é manual por clique explícito (decisão de produto
documentada).

## 9. Importação e tratamento de dados

Três réguas de deduplicação distintas e intencionais coexistem (não unificar
sem necessidade): `scripts/import-contatos.ts` (LinkedIn > Nome+Empresa),
`src/lib/crm/importMinimo.ts` (E-mail > Telefone > Nome+Empresa),
`src/lib/crm/dedupe.ts` (tela `/importar`: LinkedIn > E-mail > Nome+Empresa).
Empresa referenciada no CSV mas ausente do CRM é criada automaticamente
(`resolverEmpresasDaImportacao`), nunca invalida o contato. Limite de 10 MB /
20 mil linhas por arquivo (corrigido no ciclo de segurança). Preview
obrigatório antes de confirmar gravação real.

**Discrepância pendente de correção de código**: a regra permanente de
exportação (excluir Status e Prioridade) **não está implementada** em
`contatos/index.tsx` (`copyList`) nem em `importar.tsx` (exportação CSV) —
ambos ainda incluem esses dois campos.

## 10. Interface e experiência do usuário

Princípios documentados (`docs/claude/ui-ux.md`): tabelas densas, sidebar azul
escura fixa, tags coloridas com texto/ícone (nunca só cor), filtros com chips
removíveis, ações rápidas na linha da tabela, tooltips em campos calculados,
foco visível.

**Confirmado nesta auditoria**:
- Componentes compartilhados reais: `ListPagination`, `SortableHeader`,
  `FilterableColumnHeader` + `ActiveFilterChip` (chip removível),
  `DebouncedSearchInput`, `EmptyState`, `BulkActionBar` (seleção múltipla +
  exclusão em lote), `StatusBadge`/`PriorityBadge`, `PageShell`/`PageHeader`,
  `QueryState` (decide entre carregando/erro/vazio).
- Paginação **server-side** via `.range()` nas 5 tabelas principais
  (contatos, empresas, tarefas, interações, negócios); `oportunidades.tsx`
  carrega tudo via Kanban (volume baixo por natureza, sem paginação).
- Ações em lote confirmadas em 4 telas (contatos, empresas, interações,
  tarefas); `oportunidades.tsx` e `negocios/index.tsx` não têm.
- **Inconsistência real encontrada**: `oportunidades.tsx` usa muito menos
  `Badge`/`Tooltip`/`Skeleton`/chip que as demais telas principais, loading em
  texto puro, sem `EmptyState`.
- **Inconsistência real encontrada**: `contatos/index.tsx` e
  `empresas/index.tsx` (as 2 tabelas mais críticas) não usam o componente
  `EmptyState` compartilhado — mensagem de vazio escrita à mão.
- `Skeleton` só é usado no Dashboard; o resto do app usa texto "Carregando…"
  ad hoc.
- Rota órfã: `/alta-prioridade-sem-abordagem` existe e funciona, mas não tem
  nenhum link na interface (a mesma métrica é acessível via
  `/contatos?view=...`).

## 11. Testes e qualidade

| Comando | Resultado | Observação |
|---|---|---|
| `npm run typecheck` | sem erros | `tsc --noEmit` + `typecheck:scripts` |
| `npm run test:crm` | 615/615 passando | regras de negócio + hooks |
| `npm run test:linkedin-extension` | 274/274 passando | extensão Chrome |
| `npm run build` | sucesso | gera saída Cloudflare (`.output/`) neste ambiente local, por não estar dentro do build da Vercel — esperado |
| `npm run lint` | não executado nesta auditoria | não é comando padrão do projeto; baseline histórico de ~12 mil problemas, quase todos ruído CRLF nunca resolvido (ver `docs/auditoria-geral-crm-simul8.md`, achado F-14) |
| `npm audit --omit=dev` | 1 alta (postcss, dev-only transitivo) | ver Seção 7 |

Sem framework de teste de UI/E2E (Jest, Vitest, Playwright de teste
automatizado) no repositório — validação de tela é manual, documentada nos
relatórios de auditoria históricos.

## 12. Deploy e ambientes

**Vercel é o ambiente de produção confirmado e atual** (`docs/DEPLOY_VERCEL.md`,
commit validado `899e567`, branch `main`). Não é SPA estático — SSR via TanStack
Start + Nitro, Build Output API v3 (`.vercel/output`), sem `vercel.json`
necessário. Framework preset "Other", Install `npm ci`, Build `npm run build`,
Output Directory em branco, Node 24.x (ou 22.x).

**Variáveis de ambiente obrigatórias em produção**: `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY` (mais os equivalentes sem prefixo `VITE_`,
recomendados). **Nunca configurar** `SUPABASE_SERVICE_ROLE_KEY`,
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` no ambiente de deploy.

**Ambiguidade não resolvida por esta auditoria**: o repositório também contém
artefatos de um fluxo anterior via **Lovable Cloud** (`.lovable/project.json`,
aviso de sincronização em `AGENTS.md`, preset Cloudflare Workers default no
Nitro, `docs/configuracao-ambiente-lovable.md`). Não foi possível confirmar, só
por leitura do repositório, se o Lovable Cloud ainda publica em paralelo ao
Vercel ou se foi totalmente substituído — ver Seção 15.

## 13. Dívida técnica, problemas e pendências

| Item | Categoria | Severidade | Evidência | Esforço |
|---|---|---|---|---|
| CSP Report-Only, não enforcing | Segurança | Média | `vite.config.ts`, comentário explícito | Médio (validar recursos antes de promover) |
| Doc `docs/claude/*` desatualizada sobre RLS/auth/extensão | Documentação | Alta (risco de decisão errada) | Seção 6/7 acima | Pequeno |
| Migration `20260719100000` — status de aplicação real não confirmado | Integridade de dados | Média | comentário interno "não aplicada" vs. uso ativo no código | Pequeno (só confirmar) |
| Exportação de contatos ainda inclui Status/Prioridade | Qualidade/regra de negócio | Baixa | `contatos/index.tsx` (`copyList`), `importar.tsx` | Pequeno |
| Rota órfã `/alta-prioridade-sem-abordagem` | UX/Arquitetura | Baixa | sem `<Link>` em `src/` | Pequeno |
| `oportunidades.tsx` destoa do padrão visual | UX | Baixa-Média | grep de Badge/Tooltip/EmptyState | Médio |
| `contatos/index.tsx`/`empresas/index.tsx` sem `EmptyState` compartilhado | UX/Manutenção | Baixa | leitura direta | Pequeno |
| Arquivos de rota grandes (contatos/empresas/negócios) | Arquitetura | Baixa (manutenção, não bug) | histórico F-08, parcialmente corrigido | Grande |
| Ruído de lint CRLF (~12 mil) nunca resolvido | Processo/Qualidade | Baixa | `docs/auditoria-geral-crm-simul8.md` | Médio (reformatação de fim de linha) |
| Sem CI/CD | Deploy/Processo | Média | ausência de `.github/workflows` | Médio |
| PAT do Supabase / anon key antiga — revogação não confirmada | Segurança | Média | `docs/correcoes-pendentes-crm-simul8.md` | Pequeno (ação manual) |
| `postcss` vulnerável (dev-only) | Segurança | Baixa | `npm audit --omit=dev` desta auditoria | Pequeno |
| Sem RBAC | Arquitetura/Produto | Informativo (decisão, não bug) | comentário no código | Grande, se decidido implementar |
| Conflito de status "Conectado" (ativo vs. descontinuado) | Regra de negócio | Média | doc antiga vs. `situacao.ts` | Decisão, não código |
| Ambiguidade Lovable vs. Vercel como publish ativo | Deploy/Processo | Média | Seção 12/15 | Decisão do usuário |

## 14. Decisões e convenções confirmadas

- Lógica de negócio SEMPRE em `src/lib/crm/*.ts` — nunca duplicada em
  componente/rota (padrão seguido de forma consistente, sem contra-exemplo
  encontrado nas áreas auditadas).
- Padrão de teste: lógica pura → `node --test` direto; hooks de
  mutation/query → extrair `mutationOptions`/`queryOptions` e testar com
  `QueryClient` real (ver `useExcluirContato.test.ts`).
- Compare-and-swap (`UPDATE ... WHERE campo = valor_lido`) para qualquer
  transição de status concorrente (`historico.ts`).
- Migrations sempre aditivas/idempotentes/reversíveis; nunca aplicar sem
  autorização explícita.
- Nomenclatura de rota: `index.tsx` (listagem), `$id.tsx` (detalhe), diálogos
  extraídos em arquivo próprio (`XxxDialog.tsx`) para os 3 maiores.
- Commits recentes seguem prefixo semântico (`feat`, `fix`, `perf`,
  `security`, `chore`, `docs`) — confirmado no `git log`.

## 15. Informações ausentes / não confirmadas

| Lacuna | Por que importa | Onde buscar | Risco de seguir sem ela |
|---|---|---|---|
| Lovable Cloud ainda publica em paralelo ao Vercel? | Pode haver 2 ambientes de produção divergentes | Painel do Lovable Cloud (fora do repositório) | Médio — confusão operacional, possível deploy divergente |
| Migration `20260719100000` (linkedin_chave/nome_normalizado) aplicada em produção? | Código já assume as colunas existentes | Painel Supabase (schema real) ou nova consulta autorizada | Médio — falha silenciosa se código ler coluna inexistente |
| Personal Access Token do Supabase (migração de projeto) foi revogado? | Token administrativo pode ainda estar ativo, sem necessidade | `supabase.com/dashboard/account/tokens` | Médio — token administrativo esquecido é superfície de ataque |
| Anon key do projeto Supabase antigo foi rotacionada? | Chave antiga pode ainda estar em uso em algum lugar esquecido | Painel do projeto Supabase antigo | Baixo-médio |
| RBAC/perfis diferenciados: ainda é objetivo de produto ou foi descartado? | Define se vale investir nisso ou fechar o item | Decisão do usuário | Baixo (não bloqueia operação atual) |
| CSP: quando promover de Report-Only para enforcing? | Maior gap real de segurança ativa hoje | Decisão + validação técnica | Médio |
| Conflito "Conectado" (ativo vs. descontinuado) — decisão comercial final? | Afeta contadores/UI da Empresa/Contato | Decisão do usuário/time comercial | Baixo-médio |
| Monitoramento/observabilidade em produção (fora do repo)? | Nenhuma ferramenta encontrada no código | Painel Vercel (analytics/logs) | Baixo |

## 16. Recomendações de priorização

1. **Atualizar `docs/claude/supabase-e-migrations.md`, `extensao-linkedin.md`
   e `current-state.md`** para refletir o ciclo de segurança de 07-23/24 —
   sem isso, qualquer decisão futura (própria ou de outra IA) baseada nesses
   documentos herda a informação errada de "RLS aberta"/"sem autenticação".
2. Confirmar as duas ações manuais pendentes (PAT do Supabase, anon key
   antiga) — baixo esforço, fecha uma lacuna de segurança conhecida há tempo.
3. Confirmar se a migration `20260719100000` está de fato aplicada em
   produção antes de confiar nas colunas `linkedin_chave`/`nome_normalizado`.
4. Esclarecer o status do Lovable Cloud como publish target — decisão
   operacional simples, mas com risco de ambiguidade se não resolvida.
5. Promover CSP para enforcing quando houver confiança de que nada quebra.
6. Corrigir a exportação de contatos (Status/Prioridade) para bater com a
   regra permanente já documentada — baixo esforço.
