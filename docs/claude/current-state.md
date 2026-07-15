# Estado atual do projeto

> Gerado durante a reorganização da documentação (2026-07-15). Curto e
> factual — não é um changelog. Revalidar sempre que a informação parecer
> desatualizada; nunca presumir sem checar `git status`/`git log` de novo.

## Branch canônica

Branch em uso no momento desta reorganização: `feature/extrator-multiempresa-simul8`
(confirmado via `git branch --show-current`). Não há uma branch "canônica"
fixa documentada além de `main` — cada tarefa relevante deve rodar em sua
própria branch de trabalho, e a sessão deve continuar na branch atual
salvo instrução explícita em contrário.

## Git

`git status --short` limpo antes desta reorganização (só os arquivos novos
de `docs/claude/` e a reescrita de `CLAUDE.md` foram adicionados por esta
tarefa). Commits mais recentes antes desta tarefa: importação mínima de
contatos (`feat`/`test`), documentação e testes do extrator multiempresa
LinkedIn (`chore`/`feat`/`test`).

## Testes conhecidos

Confirmado em 2026-07-15, após a correção de reconhecimento de contatos pela
extensão (ver seção abaixo) — revalidar se algum código em `src/lib/crm/`,
`chrome-extension/` ou `chrome-extension-extrator/` mudar depois desta data:

- `npm run test:crm` — 405 testes, 405 passando (394 + 11 novos em
  `src/lib/crm/dedupe.test.ts`).
- `npm run test:extension` — 238 testes, 238 passando (215 + 23 novos entre
  `background.test.mjs`/`content.test.mjs`/`linkedin-utils.test.mjs`).
- `npm run test:extension-extrator` — não revalidado nesta tarefa (nenhum
  arquivo de `chrome-extension-extrator/` foi tocado — extensão intencionalmente
  sem integração com o Supabase, fora de escopo).
- `npx tsc --noEmit` — sem erros.
- `npm run build` — sucesso.

## Correção: reconhecimento de contatos importados/manuais pela extensão (2026-07-15)

**Causa raiz diagnosticada:** `scripts/import-contatos.ts` (fluxo completo de
importação CSV) nunca gravava `contatos.linkedin_normalizado` no INSERT — só
o script de backfill manual (`scripts/backfill-linkedin-normalizado.ts`)
preenchia essa coluna, retroativamente. A extensão Chrome só reconhece um
contato já cadastrado através dessa coluna (nunca de `linkedin`, a URL crua)
— todo contato importado por CSV (ou cadastrado manualmente sem LinkedIn)
ficava invisível para a extensão até alguém rodar o backfill à mão.

**Corrigido:**
- `src/lib/crm/dedupe.ts` ganhou `extrairSlugLinkedin` (mesma regra de
  `chrome-extension/linkedin-utils.js`, mesmo slug) — fonte TS compartilhada.
- `scripts/import-contatos.ts` agora grava `linkedin_normalizado` no INSERT e
  usa o slug (além da URL crua) na deduplicação por LinkedIn.
- `chrome-extension/background.js`: novo fallback de reconhecimento por
  nome+empresa (`FIND_POSSIBLE_DUPLICATE_BY_NOME_EMPRESA` +
  `buscarContatosPorNomeEmpresa`) para contatos já cadastrados SEM LinkedIn —
  nunca confirma automaticamente por nome sozinho, só avisa (painel) e bloqueia
  o cadastro automático (`handleCreateContactPayload`) quando há empresa como
  segundo sinal. Sem sinal de empresa, nunca busca só por nome (evita falso
  positivo entre homônimos).
- `chrome-extension/background.js` (`handleGetContact`): validação cumulativa
  por nome sobre um match por `linkedin_normalizado` — slug não é único no
  banco (colisão real já documentada em
  `supabase/migrations/20260710150000_*.sql`); nome totalmente divergente
  reaproveita a mesma UI de "duplicidade" já existente, em vez de editar o
  contato errado.
- `chrome-extension/content.js`: painel avisa (`state.possibleMatch(es)`)
  quando há candidato plausível na fase "não encontrado", sem nunca decidir
  sozinho.
- Cache revisado: nenhuma consulta de contato é cacheada (só as listas de
  empresas/responsáveis, TTL 90s, não afetadas) — a extensão continua
  consultando o Supabase ao vivo, funciona com o CRM fechado.
- Migration `20260710150000_contatos_linkedin_normalizado.sql` **revisada, não
  aplicada** — ver `docs/claude/supabase-e-migrations.md` (conflito
  `[PENDENTE DE VALIDAÇÃO]` sobre se já está aplicada no banco real continua
  em aberto; este código assume que a coluna já existe, mesma suposição que
  `chrome-extension/background.js` já fazia antes desta tarefa).

## Migrations

15 migrations versionadas em `supabase/migrations/`. Conflito conhecido
sobre se `20260710150000_contatos_linkedin_normalizado.sql` está de fato
aplicada no banco real — ver `docs/claude/supabase-e-migrations.md`
(`[PENDENTE DE VALIDAÇÃO]`). Não presumir nenhum dos dois lados sem
confirmar contra o projeto Supabase ativo.

## Feature flags

Nenhuma confirmada nesta reorganização (não foi feita varredura ampla para
descobrir). Registrar aqui quando uma for identificada com confiança.

## Trabalho em andamento

No momento desta reorganização, o `git status` mostrava apenas os arquivos
desta própria tarefa de documentação. Nenhum outro trabalho em andamento
visível.

## Restrições desta tarefa

- Sem push.
- Sem merge.
- Sem deploy.
- Sem migration aplicada.
- Sem alteração de código funcional do CRM, extensão ou banco.
