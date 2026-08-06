# Evidências de validação — auditoria mineops-crm (2026-07-26)

> Todos os comandos abaixo foram executados nesta sessão, na raiz do
> repositório, branch `feature/ui-redesign`, commit `f23e2a5`. Nenhum comando
> destrutivo, de escrita em dado real, ou que exigisse credencial administrativa
> foi executado.

## Comandos executados

| Comando | Resultado | Duração aprox. | Observação |
|---|---|---|---|
| `git branch --show-current` / `git status --short` / `git branch -a` / `git tag` / `git remote -v` / `git log --oneline -20/-30` | sucesso | instantâneo | identificação do repositório (Seção 1 do pedido) |
| `git rev-parse HEAD` | `f23e2a583bd254cdf951d248fc0f59b8c12270f2` | instantâneo | commit auditado |
| `npm run typecheck` (`tsc --noEmit` + `typecheck:scripts`) | **sucesso, sem erros** | ~poucos segundos | nenhuma saída de erro |
| `npm run test:crm` (`tsx --test src/lib/crm/*.test.ts src/hooks/*.test.ts`) | **615 testes, 615 passando, 0 falhas** | ~1.8s (reportado pelo runner) | cobre toda a lógica de negócio pura e hooks testáveis |
| `npm run test:linkedin-extension` (`node --test "LinkedIn Profile Extension/*.test.mjs"`) | **274 testes, 274 passando, 0 falhas** | ~4.8s (reportado pelo runner) | cobre manifest, régua de status/prioridade, painel, sincronização |
| `npm run build` (`vite build`) | **sucesso** (`✓ built in 691ms`) | <1s de build principal + geração de artefatos Nitro | gera saída padrão Cloudflare (`.output/`) neste ambiente local — esperado, pois `process.env.VERCEL` não está setado fora do ambiente de build da própria Vercel (ver `vite.config.ts`) |
| `npm audit --omit=dev` (dentro do agente de segurança) | 1 vulnerabilidade alta (`postcss`, transitiva de devDependencies, não chega ao bundle) | poucos segundos | executado por um subagente de auditoria, comando somente-leitura, não instala nada |
| `npm run lint` | **não executado** | — | não é comando padrão do projeto (`docs/claude/testes.md`); baseline histórico conhecido de ~12 mil problemas, quase todos ruído de fim de linha CRLF nunca resolvido (`docs/auditoria-geral-crm-simul8.md`) — rodar o lint completo agora só reproduziria esse ruído já documentado, sem valor novo para esta auditoria |

## Leitura de arquivos (evidência, sem execução)

- Todos os 12 arquivos de `docs/claude/*.md` lidos integralmente.
- `package.json`, `.env.example`, `.gitignore`, `.mcp.json`, `.lovable/project.json`,
  `AGENTS.md`, `vite.config.ts` (trecho de configuração de preset/headers),
  `supabase/config.toml` (só `project_id`, não é segredo) lidos.
- `src/integrations/supabase/types.ts` (tipos gerados, sem credencial) lido por
  subagente de auditoria de banco.
- Migrations relevantes (`20260724100000_rls_exige_autenticacao.sql`,
  `20260710150000_...`, `20260713120000_...`) lidas integralmente por
  subagente.
- Código de autenticação (`AuthProvider.tsx`, `RouteGuard.tsx`,
  `auth-middleware.ts`, `auth-attacher.ts`), extensão
  (`LinkedIn Profile Extension/background.js`, `options.html`/`.js`) e
  `vite.config.ts` (headers/CSP) lidos por subagente de auditoria de
  segurança.
- Rotas (`src/routes/`), componentes (`src/components/`) e hooks
  (`src/hooks/`) inventariados por subagente de auditoria funcional (grep
  completo por `<Link` para confirmar rota órfã, contagem de uso de
  `Badge`/`Tooltip`/`EmptyState`/`Skeleton` por tela).
- Documentos históricos de auditoria/performance
  (`docs/auditoria-geral-crm-simul8.md`, `docs/correcoes-auditoria-crm-simul8.md`,
  `docs/correcoes-pendentes-crm-simul8.md`,
  `docs/diagnostico-performance-arquitetura-crm.md`,
  `docs/correcoes-performance-arquitetura-crm.md`, `docs/DEPLOY_VERCEL.md`,
  `docs/CHECKLIST_ENTREGA_VERCEL.md`) lidos integralmente para reconstruir o
  histórico de correções já aplicadas e o que ficou pendente.

## Itens não verificados (limitações desta auditoria)

- **Nenhuma consulta foi feita ao Supabase real** (nem leitura, nem escrita) —
  toda informação de schema/RLS vem de arquivos de migration e `types.ts`
  versionados, não de uma introspecção ao vivo do banco. Onde a migration diz
  "não aplicada" em comentário mas o código já assume a coluna, isso fica
  registrado como não confirmado (ver `CRM_HANDOFF_MASTER.md` Seção 15).
- Nenhum acesso ao painel do Vercel, Supabase ou Lovable Cloud — informações
  que só existem lá (status real de deploy ativo, revogação de token, rotação
  de chave) ficam como lacuna explícita.
- `npm run lint` completo não foi executado nesta auditoria (justificativa
  acima) — o baseline usado é o de auditorias anteriores, com data conhecida.
- Sem ambiente de navegador disponível nesta auditoria — nenhuma validação
  manual de tela foi feita agora; a Seção 10 de `CRM_HANDOFF_MASTER.md` usa
  evidência de código (grep/leitura), não captura de tela ao vivo.

## Instruções para validação manual complementar (quando houver acesso)

1. Confirmar no painel do Supabase (`biwzcyeziuggvnsvyyks`) se a migration
   `20260719100000_contatos_linkedin_chave_nome_normalizado.sql` está de fato
   aplicada (colunas `linkedin_chave`/`nome_normalizado` existem?).
2. Confirmar no painel do Lovable Cloud se ainda há uma conexão de
   publish ativa em paralelo ao Vercel.
3. Confirmar em `supabase.com/dashboard/account/tokens` se o Personal Access
   Token usado na migração de projeto já foi revogado.
4. Rodar `npm run dev` e navegar manualmente por Dashboard, Contatos,
   Empresas, Oportunidades, Negócios, Importar — comparar com o comportamento
   descrito nesta auditoria (especialmente a inconsistência visual de
   `oportunidades.tsx`).

## Confirmações finais

- Nenhum arquivo funcional foi alterado, criado ou deletado por esta tarefa.
- Nenhuma migration foi criada, alterada ou aplicada.
- Nenhum dado real foi lido, criado, alterado ou apagado no Supabase.
- Nenhuma credencial, token, senha ou chave foi copiada para nenhum dos 6
  documentos deste pacote — variáveis de ambiente aparecem só pelo nome.
- `.vercel/.env.production.local` foi identificado como existente, mas seu
  conteúdo nunca foi lido.
- Único arquivo criado nesta tarefa fora de `docs/chatgpt-handoff/`: nenhum —
  todas as alterações de disco desta tarefa estão contidas nessa pasta.
