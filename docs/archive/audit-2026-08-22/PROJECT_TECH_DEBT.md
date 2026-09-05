# Dívida técnica — backlog priorizado (auditoria 2026-08-22)

| Item | Sistema | Evidência | Impacto | Severidade | Esforço | Dependência |
|---|---|---|---|---|---|---|
| Comentário de cascade errado em `useExcluirContato.ts` (diz SET NULL, é CASCADE em `tarefa_contatos`) | CRM/Documentação | `supabase/migrations/20260712150000_tarefa_contatos.sql:26` vs. comentário do hook | Baixo (conclusão prática do comentário ainda é válida) | Baixa | Trivial (corrigir comentário) | Nenhuma |
| `historico_transicoes_status` é apagada em CASCADE ao excluir um contato | Banco | migration real, contradiz propósito documentado de "nunca apagada" | Médio (perda de trilha de auditoria) | Média | Baixo-médio (migration para `SET NULL` em vez de `CASCADE`, ou aceitar e documentar) | **Decisão de produto** — requer autorização para alterar schema |
| 2 vulnerabilidades HIGH em deps transitivas do CRM (`js-yaml`, `nanoid`) | CRM | `npm audit` | Baixo-médio (deps de dev/transitivas, não diretamente exploráveis via app) | Média | Trivial (`npm audit fix`) | Autorização para atualizar dependências |
| 4 testes flaky em `linkedin-worker/src/orchestrator.test.ts` | linkedin-worker | rodado nesta sessão, 36/40 | Baixo (não bloqueia produção, mas reduz confiança no gate de CI se o worker entrar no CI) | Baixa-média | Médio (trocar `setTimeout` fixo por polling orientado a evento) | Nenhuma |
| `src/lib/crm/linkedinResolucao.ts` confirmado morto (0 importadores reais) | CRM | `codigoObsoleto.test.ts` prova estaticamente | Nenhum (já isolado, testado, não afeta nada) | Informativa | Trivial (deletar) | **Autorização explícita** (CLAUDE.md §4 exige para excluir arquivo relevante) |
| 3 rotas órfãs sem link de entrada (`/responderam`, `/sem-abordagem-comercial`, `/conectados-sem-mensagem`) | CRM UI | grep exaustivo, confirmado | Baixo (acessível por URL direta, não impede uso) | Baixa | Baixo (decidir: linkar, ou deletar, ou manter como está) | **Decisão de produto** |
| `supabaseAdmin`/`client.server.ts` sem importadores reais | CRM | grep completo | Nenhum hoje (código morto server-only, não exposto) | Informativa | — | Decisão: manter preparado ou remover |
| 4 docs mencionam `sync:extension-simul8`, removido em 2026-08-20 | Documentação | `ANALISE_MODELO_COMERCIAL.md`, `docs/claude/testes.md`/`extensao-linkedin.md`/`current-state.md` | Baixo (confunde quem ler esses docs) | Baixa | Trivial (atualizar 4 arquivos) | Nenhuma |
| `MIGRACAO_SUPABASE.md` termina num estado alarmante (bloqueio não resolvido) que já foi resolvido sem atualização do doc | Documentação | comparação com `current-state.md` | Baixo (más impressão para quem ler isolado) | Baixa | Trivial (adicionar nota de resolução) | Nenhuma |
| Inconsistências visuais menores (faixa de filtro, chip, empty state duplicado) | CRM UI | ver `PROJECT_UI_UX_PERFORMANCE.md` | Muito baixo (estético) | Muito baixa | Baixo-médio (extrair 1-2 componentes compartilhados) | Nenhuma |
| Migrations com header "NÃO APLICADA" que na prática já parecem aplicadas (schema real reflete as colunas) | Banco/Documentação | 8 migrations com esse padrão, cruzado com `types.ts` | Médio (confunde quem decidir se pode reaplicar) | Média | Baixo (corrigir headers após confirmação viva) | **Verificação viva do banco real** antes de editar qualquer header |
| Gap de teste dedicado em `LinkedIn Scr Extension/content.js` (driver de DOM) | Extensão | confirmado, consistente com filosofia do projeto | Baixo (lógica pura já testada; risco é só no driver de interação) | Baixa | Médio | Nenhuma |
| 4 scripts de backfill "órfãos" (sem entry no package.json, invocados via `npx tsx` direto) | Scripts | `convert-notion-contatos-csv.ts`, `backfill-abordado-para-em-nutricao.ts`, `backfill-canal-linkedin.ts`, `backfill-simul8-responsavel-guilherme.ts` | Nenhum (parecem deliberadamente pontuais, não uma falha) | Informativa | — | Nenhuma |

## Classificação por tipo

- **Bug real de comportamento vs. documentação**: cascade de `tarefa_contatos`/`historico_transicoes_status`.
- **Segurança/dependências**: 2 vulnerabilidades npm HIGH.
- **Testes**: 4 flaky no worker; gap de DOM na Scr Extension.
- **Arquitetura/limpeza**: `linkedinResolucao.ts` morto, `client.server.ts` sem uso, rotas órfãs.
- **Documentação**: 4 docs com script removido, `MIGRACAO_SUPABASE.md` desatualizado, headers de migration não confiáveis.
- **UX**: inconsistências visuais menores.

## O que NÃO é dívida técnica (não confundir)

- `shared/*.json` gerados manualmente parecendo "código morto" — são artefatos deliberados, nunca editar à mão, isso é o comportamento correto.
- Duplicação de regra em `LinkedIn Profile Extension/linkedin-utils.js` e `LinkedIn Scr Extension/scraper-core.js` — é duplicação DELIBERADA e testada (paridade), não um descuido, dado que scripts clássicos MV3 não podem `import` de `src/lib/crm/`.
- `fetchAllRows` baixando tabela inteira em várias telas — decisão deliberada e documentada para os volumes atuais, não um N+1 acidental.
