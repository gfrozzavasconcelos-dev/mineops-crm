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

Confirmado nesta sessão (2026-07-15), antes desta tarefa de documentação —
revalidar se algum código em `src/lib/crm/`, `chrome-extension/` ou
`chrome-extension-extrator/` mudar depois desta data:

- `npm run test:crm` — 394 testes, 394 passando.
- `npm run test:extension` — 215 testes, 215 passando.
- `npm run test:extension-extrator` — 117 testes, 117 passando.
- `npx tsc --noEmit` — sem erros.
- `npm run build` — sucesso.

Esta tarefa (reorganização de documentação) não alterou nenhum arquivo
executável, então não foi necessário revalidar esses números — ver
`docs/claude/testes.md` para a política de quando rodar cada um.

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
