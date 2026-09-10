# Estado atual — snapshot da auditoria de 2026-08-22

> Este arquivo é um SNAPSHOT temporal. Revalidar `git status`/`git log` antes de confiar cegamente nele em uma sessão futura.

## Git (CONFIRMADO, lido diretamente)

- Branch: `feature/linkedin-extensions-worker-architecture`
- HEAD: `c120e84d738be4e640340779e7af3e82736f6ed1`
- Remote único: `origin → github.com/gfrozzavasconcelos-dev/mineops-crm.git`
- Sem tags.
- `git status --short` no início da auditoria: 84 entradas (working tree com edições reais não commitadas — normal para uma sessão de trabalho em andamento, não um estado "quebrado"). Principais: modificações em ambas extensões + testes, `docs/claude/current-state.md` e `extensao-linkedin.md` (modificados, não commitados), `regra-crm.js` deletado, `scripts/sync-extension-simul8.ts` deletado, `src/lib/crm/simul8ScrSync.test.ts` deletado, vários arquivos novos não rastreados (`scripts/mensagensSync.ts`, `scripts/sync-extension-mensagens.ts`, `src/lib/crm/mensagensSync.test.ts`, `src/components/indicadores/`, `src/routes/estagio-funil.tsx`, `src/routes/perdidos-apos-agendamento.tsx`, `src/routes/prospeccao-*.tsx`).
- 15 commits mais recentes (mais novo primeiro): trabalho contínuo em detector de relacionamento LinkedIn (convite/aceite), sincronização de relacionamento no CRM, arquitetura worker/Native Messaging, retry EPERM/EBUSY, MCP chrome-devtools, correções de `getLinkedinHref`.

## Testes executados NESTA sessão de auditoria (números reais, não reaproveitados de docs)

| Comando                                                                           | Resultado                                                        | Observação                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run test:crm` (`tsx --test src/lib/crm/*.test.ts src/hooks/*.test.ts`)       | **1430/1431 passam**                                             | 1 falha pré-existente conhecida: `importacao-empresas-integracao.test.ts` — regex de comentário não encontra a string exata em `importar.tsx` (drift de texto, não bug de lógica)                                                                         |
| `node --test "LinkedIn Profile Extension/*.test.mjs"` (`test:linkedin-extension`) | **444/444 passam**                                               | 0 falhas                                                                                                                                                                                                                                                  |
| `node --test "LinkedIn Scr Extension/*.test.mjs"` (`test:scr-extension`)          | **107/107 passam**                                               | 0 falhas                                                                                                                                                                                                                                                  |
| `npm run typecheck`                                                               | **Passa limpo**                                                  | ~20s                                                                                                                                                                                                                                                      |
| `npm run build`                                                                   | **Passa limpo**                                                  | ~17s (Vite + Nitro)                                                                                                                                                                                                                                       |
| `npm audit` (CRM)                                                                 | **2-3 vulnerabilidades HIGH** (transitivas: `js-yaml`, `nanoid`) | Fix disponível via `npm audit fix`, não aplicado (fora do escopo read-only)                                                                                                                                                                               |
| `npm audit` (`linkedin-worker/`)                                                  | **0 vulnerabilidades**                                           | limpo                                                                                                                                                                                                                                                     |
| `cd linkedin-worker && npm test` (`tsx --test src/*.test.ts`)                     | **36/40 passam**                                                 | 4 falhas, todas em `src/orchestrator.test.ts` — padrão consistente com flakiness de timing (`setTimeout` fixo mais curto que a duração real observada), não confirmado como bug de lógica; 1 delas crashou em `rmdir ENOTEMPTY` (lock de arquivo Windows) |

## Estado de infraestrutura Supabase (INFERIDO de documentação — ver PROJECT_DATABASE.md para detalhe completo)

- Projeto ativo confirmado por `supabase/config.toml`: `biwzcyeziuggvnsvyyks` ("CRM EC Projetos", eu-west-1).
- Este projeto é o **destino** de uma migração documentada em `MIGRACAO_SUPABASE.md` a partir de um projeto anterior (`fhsjmfpivwlvamuiwqqd`). O próprio documento de migração termina em um estado alarmante (bloqueio `PGRST205`, "nada aplicado remotamente ainda") — mas `docs/claude/current-state.md` (datado depois) descreve esse MESMO projeto como live em produção com dados reais e RLS aplicada. **O bloqueio foi resolvido em algum momento sem uma atualização correspondente em `MIGRACAO_SUPABASE.md`** — quem ler esse arquivo isolado terá uma impressão desatualizada e alarmista do estado real.
- RLS: migração de fechamento (`20260724100000_rls_exige_autenticacao.sql`) documentada como aplicada em produção (verificação REST citada). **NÃO CONFIRMADO nesta sessão** (sem acesso à base real).
- Vários headers de migration dizem "NÃO APLICADA" mas o `types.ts` gerado (reflete o schema real) já tem as colunas dessas migrations — ou seja, **os headers de "aplicada/não aplicada" são conhecidamente não confiáveis** (a própria migration `20260724100000` se autocorrige e avisa "não confiar nele").

## Achados de código NOVOS desta auditoria (não estavam documentados antes)

1. **Discrepância real em `src/hooks/useExcluirContato.ts`**: o comentário afirma `tarefa_contatos.contato_id` é `ON DELETE SET NULL`; a migration real (`20260712150000_tarefa_contatos.sql`) usa `ON DELETE CASCADE` (a coluna é `NOT NULL`, então `SET NULL` nunca foi possível). A conclusão prática do comentário ("a tarefa nunca é excluída") continua válida — só o mecanismo descrito está errado.
2. **`historico_transicoes_status.contato_id` também é `ON DELETE CASCADE`** — excluir um contato apaga silenciosamente toda a sua trilha de auditoria de status, o que conflita com o propósito documentado dessa tabela ("só-acréscimo, nunca apagada"). Não mencionado em nenhum comentário existente.
3. **3 rotas confirmadas órfãs** (sem nenhum link de entrada em lugar algum do código, só alcançáveis por URL direta): `/responderam`, `/sem-abordagem-comercial`, `/conectados-sem-mensagem` (este último é um redirect para o anterior, também não linkado).
4. **`linkedin-worker/src/orchestrator.test.ts`**: 4 testes falhando por padrão de timing flaky (não investigado a fundo — fora do escopo read-only).
5. **4 docs (`ANALISE_MODELO_COMERCIAL.md`, `docs/claude/testes.md`, `extensao-linkedin.md`, `current-state.md`) ainda mencionam `npm run sync:extension-simul8`**, que não existe mais desde 2026-08-20 (script e entry do package.json removidos).
6. **Inconsistências visuais menores** (UI): duas telas (`atividades.tsx`, `negocios/index.tsx`) reimplementam, cada uma à sua maneira, a mesma faixa "filtro ativo + limpar" sem componente compartilhado; um chip de "contato selecionado" em `tarefas.tsx` quase duplica o CSS de `ActiveFilterChip`; `indicadores-comerciais.tsx` tem uma segunda convenção de "empty state" compacta paralela ao componente `EmptyState` compartilhado.
7. **`supabaseAdmin`/`client.server.ts`** (cliente com service_role) não é importado por NENHUM outro arquivo no momento — código server-only presente mas não conectado a nenhuma rota real hoje.

## O que muda desta sessão de trabalho para trás (não é objetivo desta auditoria reconstruir todo o histórico, só sinalizar o que é NOVO/mudou)

- Arquitetura de worker + Native Messaging para `LinkedIn Scr Extension` é **inteiramente nova** (não existia antes de ~18/08/2026).
- Detector de relacionamento (convite/aceite) no `LinkedIn Profile Extension/content.js` é **novo** (últimos commits da branch atual).
- `regra-crm.js` foi removido da `LinkedIn Scr Extension` — ela deixou de ter qualquer classificação comercial.
- Cards do Dashboard e da aba "Qualidade dos dados" de Indicadores Comerciais foram reorganizados nesta mesma sessão de trabalho (ver histórico da conversa — fora do escopo desta auditoria per se, mas relevante para quem ler o código logo após).

## Não confirmado / precisa de verificação viva antes de confiar

Ver `PROJECT_OPEN_QUESTIONS.md` para a lista completa e como confirmar cada item.
