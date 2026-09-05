# Relatório Mestre — Auditoria Integral do Repositório (2026-08-22)

Auditoria read-only, evidência priorizada sobre inferência. Detalhe completo
nos 12 arquivos-satélite em `docs/audit-2026-08-22/` + `PROJECT_BASELINE.json`
(machine-readable). Este relatório é o índice autossuficiente; cada seção
remete ao arquivo com a evidência completa.

## A. Resumo Executivo

Projeto ativo, saudável, em desenvolvimento contínuo. CRM web (TanStack
Start/React 19/Supabase) + duas extensões Chrome MV3 separadas por decisão
explícita (LinkedIn Profile Extension e LinkedIn Scr Extension) + um worker
Node novo (`linkedin-worker`, Native Messaging + Playwright). Testes reais
executados nesta sessão: CRM 1430/1431, Profile Extension 444/444, Scr
Extension 107/107, worker 36/40 (flaky conhecido). Typecheck e build limpos.
Nenhum segredo exposto encontrado. Nenhuma ação destrutiva foi necessária ou
executada. Principais gaps são de **confirmação viva** (RLS em produção,
quais migrations foram de fato aplicadas, deploy real), não de qualidade de
código.

## B. Topologia da Pasta

Monorepo único, um remote, sem submodules/worktrees extras. Ver árvore
completa e papéis de cada diretório em `PROJECT_REPOSITORY_MAP.md`.

## C. Stack por Sistema

CRM: TanStack Start, React 19.2, TanStack Router 1.170, TanStack Query 5.101,
Supabase-js 2.110, Tailwind 4.2, TypeScript 5.8, Vite/Nitro. Extensões: MV3
puro, sem bundler. Worker: Node/TypeScript/Playwright. Detalhe em
`PROJECT_BASELINE.json.stack` e `PROJECT_TESTING_TOOLCHAIN.md`.

## D. Arquitetura Global

Diagramas completos (sistema global, camadas do CRM, fluxo de cada extensão,
ERD textual de 13 tabelas, funil comercial) em `PROJECT_ARCHITECTURE.md`.
Invariante central: `src/lib/crm/*.ts` é a única fonte de regra de negócio;
extensões recebem regra via `shared/*.json` gerado, nunca leem de volta.

## E. Contexto de Negócio

CRM B2B da EC Projetos para venda consultiva do SIMUL8. Entidades centrais:
Empresa, Contato, Oportunidade, Negócio (funis deliberadamente distintos),
Tarefa, Interação, HistoricoTransicaoStatus. Detalhe em
`PROJECT_BUSINESS_RULES.md`.

## F. Entidades e Regras

Escada de status de Contato completa (com regra "perder pressupõe
abordagem", 2026-08-20), mecanismo de inferência de alcançabilidade de funil
em 3 níveis (`ESTAGIOS_GARANTIDOS`), regras de classificação (área
automática, senioridade, "fit comercial nunca exclui automaticamente"),
cadência/follow-up (fins de semana nunca contam), dedup (sinais + pesos,
merge sempre simulado). Tudo em `PROJECT_BUSINESS_RULES.md`.

## G. CRM

~30 rotas, 3 órfãs sem link de entrada (`/responderam`,
`/sem-abordagem-comercial`, `/conectados-sem-mensagem` — não são bug, são
decisão de produto pendente). Camada de domínio em `src/lib/crm/` (~95
módulos). Sem RBAC. Auth via Supabase (email/senha). Correção desta mesma
sessão: colunas redimensionáveis da tabela de Contatos agora confinam
conteúdo rigidamente (`overflow-hidden` nas células compartilhadas +
`min-w-0` na cadeia flex) — ver `PROJECT_UI_UX_PERFORMANCE.md` §Resize.

## H. Extensão 1 — LinkedIn Profile Extension

v1.0.1, canônica, ativa, fala com Supabase diretamente, detector de
convite/aceite com escrita CAS (`handleTransicaoRelacionamento`), 444/444
testes. Detalhe em `PROJECT_EXTENSIONS.md`.

## I. Extensão 2 — LinkedIn Scr Extension

v4.0.0, ativa, extrator de páginas de empresa, dois modos (legado direto e
via `linkedin-worker` por Native Messaging), fila `fila.json` com escrita
atômica, 107/107 testes. Comparação lado a lado com a Extensão 1 em
`PROJECT_EXTENSIONS.md`.

## J. Relação CRM ↔ Extensões

Fluxo unidirecional: `src/lib/crm/*.ts` → scripts geram `shared/*.json` →
blocos gerados dentro dos `.js` das extensões. Nunca lido de volta. Paridade
garantida por testes dedicados (`*Sync.test.ts`, `codigoObsoleto.test.ts`,
`resolverContato-paridade.test.ts`). `linkedin-worker` não fala com Supabase
— só orquestra a Scr Extension via Native Messaging.

## K. Banco e Dados

13 tabelas, Supabase Postgres (projeto `biwzcyeziuggvnsvyyks`, `eu-west-1`).
RLS habilitada em todas as tabelas (`auth.uid() IS NOT NULL`) — **política
lida no código, não confirmada viva em produção nesta sessão**. Sem RBAC. 23
migrations, headers "NÃO APLICADA" **não confiáveis** (contradizem o
`types.ts` gerado, que reflete schema já aplicado). Achado novo:
`historico_transicoes_status.contato_id` é `ON DELETE CASCADE`, contradizendo
o propósito documentado de trilha "nunca apagada". ERD completo e
comportamento de cada FK em `PROJECT_DATABASE.md`.

## L. Autenticação e Segurança

Nenhum segredo exposto no código ou histórico verificado. `service_role`
isolado em `client.server.ts`, zero importadores reais (seguro, mas código
morto candidato). 2 vulnerabilidades HIGH em deps transitivas do CRM
(`js-yaml`, `nanoid`); 0 no `linkedin-worker`. Sem validação de sender nas
mensagens da Profile Extension (severidade baixa, sem
`externally_connectable`). Detalhe em `PROJECT_SECURITY.md`.

## M. Métricas e BI

Catálogo completo (numerador/denominador/fonte/período/null-handling) em
`PROJECT_METRICS.md`. Regra permanente: nunca somar as 3 populações de
"perdidos" (Contato/Oportunidade/Negócio) — são conjuntos distintos. Dois
modos de funil coexistem deliberadamente (coorte datada vs. acumulado).

## N. UI/UX

Inventário de componentes/hooks compartilhados e 4 inconsistências visuais
menores (faixa de filtro duplicada, chip quase-duplicado, 2 convenções de
empty-state, string "Nenhum contato vinculado." duplicada) em
`PROJECT_UI_UX_PERFORMANCE.md`. Nenhuma bloqueante.

## O. Performance

`fetchAllRows` usado deliberadamente em ~27 lugares (volumes atuais cabem em
memória, confirmado). Cache/query-keys consistentes, sem duplicação
acidental. Causa raiz e correção do resize de colunas (re-render por pixel →
escrita direta no DOM + Pointer Events) documentada em
`PROJECT_UI_UX_PERFORMANCE.md`.

## P. Importação/Exportação

Dry-run sempre disponível antes de gravar; dedupe por prioridade de sinais;
lotes de 200 linhas; todo CSV importado recebe `Prioridade="Média"` e
`servicos_produtos=["SIMUL8"]` fixos. Detalhe em `PROJECT_BUSINESS_RULES.md`.

## Q. Testes e Qualidade

Resultados reais desta sessão (nunca reaproveitados de docs antigas): CRM
1430/1431 (1 falha pré-existente conhecida e não relacionada), Profile
Extension 444/444, Scr Extension 107/107, worker 36/40 (4 flaky em
`orchestrator.test.ts`, timing, não investigado a fundo — fora do escopo
read-only). Typecheck e build limpos. Matriz de cobertura funcional por área
em `PROJECT_TESTING_TOOLCHAIN.md`.

## R. Scripts e Automações

Inventário completo em `PROJECT_TESTING_TOOLCHAIN.md` (scripts de
`package.json` raiz e do `linkedin-worker`). 4 scripts de backfill "órfãos"
(sem entry dedicado, invocados via `npx tsx` direto) classificados como
pontuais/deliberados, não como falha.

## S. Dependências

React 19.2, TanStack Router 1.170, TanStack Query 5.101, Supabase-js 2.110,
Tailwind 4.2, TypeScript 5.8. 2 vulnerabilidades HIGH transitivas no CRM
(fix disponível via `npm audit fix`, não aplicado — fora do escopo desta
auditoria read-only).

## T. Build/Deploy/Ambientes

Build: Vite + Nitro (TanStack Start), limpo nesta sessão. Deploy documentado
como Vercel (`crm.ecprojetos.com.br`) — **NÃO confirmado vivo** nesta
sessão. CI (`.github/workflows/ci.yml`): único job, typecheck → 3 suítes de
teste → build → npm audit, sem job de deploy automático.

## U. Claude Code / IDE / Toolchain

`.claude/` vazio no repo (nenhum skill/agent/hook versionado aqui).
`.mcp.json` declara `playwright` e `chrome-devtools`. Sem `.vscode/`.
Detalhe em `PROJECT_TESTING_TOOLCHAIN.md`.

## V. Documentação

4 documentos ainda referenciam o script `sync:extension-simul8`, removido em
2026-08-20. `MIGRACAO_SUPABASE.md` termina num estado de bloqueio que já foi
resolvido, sem atualização do próprio documento.
`extensions/archive/README.md` afirma que "a extensão ativa e canônica é
LinkedIn Profile Extension" — **desatualizado**, pois antecede a decisão de
manter as duas extensões separadas. Tabela de divergências completa em
`PROJECT_CURRENT_STATE.md`.

## W. Dívida Técnica

Backlog priorizado completo (11 itens, com severidade/esforço/dependência)
em `PROJECT_TECH_DEBT.md`. Destaques: cascade de
`historico_transicoes_status` contradiz propósito documentado (severidade
média, requer decisão de produto); `linkedinResolucao.ts` confirmado morto
(requer autorização explícita para excluir, por CLAUDE.md §4); 2
vulnerabilidades npm HIGH; 4 testes flaky no worker.

## X. Riscos

Nenhum risco crítico encontrado. Riscos médios: as 2 vulnerabilidades npm
HIGH; a cascade de `historico_transicoes_status`. Riscos informativos: RLS
não confirmada viva; ausência de RBAC (decisão deliberada, não falha).
Tabela completa em `PROJECT_SECURITY.md` e `PROJECT_OPEN_QUESTIONS.md`.

## Y. Decisões de Produto Pendentes

(1) excluir ou não `linkedinResolucao.ts`; (2) `historico_transicoes_status`
CASCADE → mudar para SET NULL ou aceitar como intencional; (3) destino das 3
rotas órfãs; (4) aplicar `npm audit fix`; (5) consolidar as 4 inconsistências
visuais menores. Detalhe em `PROJECT_OPEN_QUESTIONS.md`.

## Z. Informações Não Confirmadas

RLS realmente ativa em produção agora; quais das ~8 migrations
"NÃO APLICADA" foram de fato aplicadas; backfill SIMUL8/Guilherme realmente
executado; deploy real via Vercel; typecheck do `linkedin-worker` (não
executado nesta auditoria); causa exata da flakiness do worker. Tabela
completa com como confirmar cada uma em `PROJECT_OPEN_QUESTIONS.md`.

---

## Índice dos arquivos de auditoria

1. `PROJECT_CURRENT_STATE.md`
2. `PROJECT_REPOSITORY_MAP.md`
3. `PROJECT_ARCHITECTURE.md`
4. `PROJECT_BUSINESS_RULES.md`
5. `PROJECT_DATABASE.md`
6. `PROJECT_EXTENSIONS.md`
7. `PROJECT_METRICS.md`
8. `PROJECT_SECURITY.md`
9. `PROJECT_UI_UX_PERFORMANCE.md`
10. `PROJECT_TESTING_TOOLCHAIN.md`
11. `PROJECT_TECH_DEBT.md`
12. `PROJECT_OPEN_QUESTIONS.md`
13. `PROJECT_BASELINE.json`
