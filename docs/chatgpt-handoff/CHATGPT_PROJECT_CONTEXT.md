# Contexto do projeto para o ChatGPT — mineops-crm

> Este arquivo é autossuficiente: cole-o inteiro num Project novo do ChatGPT
> sem precisar dos outros 5 documentos deste pacote. Gerado por auditoria
> somente-leitura em 2026-07-26 (commit `f23e2a5`, branch `feature/ui-redesign`).

## 1. Empresa e finalidade do CRM

**MineOps CRM** (nome real do repositório: `mineops-crm`) é o CRM comercial B2B
da **EC Projetos** (consultoria de infraestrutura/logística/engenharia/
simulação operacional), usado para a venda consultiva do software **SIMUL8**
(Minitab). Cobre prospecção, contatos, empresas, follow-up, atividades,
oportunidades e negócios, com setores-alvo em mineração, siderurgia,
fertilizantes, infraestrutura, logística, portos, ferrovias, indústria pesada e
energia.

## 2. Fluxo de trabalho ChatGPT → Claude Code

- **ChatGPT**: discussão de arquitetura, revisão de trecho de código colado,
  segunda opinião técnica, brainstorm. Nunca tem acesso direto ao repositório.
- **Claude Code**: acesso completo ao repositório — lê, edita, roda testes/
  build/typecheck, git. Executa o que for decidido aqui.
- **Usuário**: leva o resumo da decisão (não a transcrição inteira) de volta
  para o Claude Code aplicar.
- Nenhuma decisão de arquitetura deve presumir acesso a dado real, credencial
  ou ao painel do Supabase/Vercel/Lovable — esses ficam sempre do lado do
  usuário ou do Claude Code.

## 3. Stack real (não presumir Next.js nem App Router)

TanStack Start (React 19.2, SSR) + Vite 8 + Nitro, TanStack Router (rotas
file-based em `src/routes/`) + TanStack Query 5, Tailwind CSS 4 + Radix UI +
wrappers shadcn/ui, react-hook-form + zod, TypeScript strict. Backend: Supabase
(Postgres + Auth). Testes: `node --test`/`tsx --test` (não é Jest/Vitest).
Deploy: **Vercel** (branch `main`), SSR via Nitro, Build Output API v3.

## 4. Arquitetura em 1 parágrafo

Toda regra de negócio vive em `src/lib/crm/*.ts` (fonte única, nunca duplicar
em componente/rota) — status de contato, cadência/follow-up, classificação de
prioridade, dedupe, identidade LinkedIn/nome/empresa, situação de
empresa/negócio. As rotas (`src/routes/`) consomem essas funções via TanStack
Query. Autenticação real existe (Supabase Auth + `RouteGuard.tsx` central em
`__root.tsx`), sem RBAC (todo usuário autenticado tem o mesmo acesso, decisão
de produto documentada). RLS no Supabase **exige autenticação** desde
2026-07-24 (não é mais aberta). A extensão Chrome (`LinkedIn Profile
Extension/`) espelha a régua de status/área do CRM via scripts de
sincronização, e desde 2026-07-24 também exige login.

## 5. Módulos e entidades

Empresas, Contatos, Interações, Tarefas, Oportunidades (Kanban, funil inicial),
Negócios (propostas avançadas — **entidade distinta de Oportunidades, não
confundir**), Atividades (derivadas do status/follow-up do contato, sem tabela
própria), Importar/Exportar CSV, Modelos de mensagem, Configurações
(responsáveis/listas), Indicadores comerciais, Autenticação, Extensão Chrome
LinkedIn.

13 tabelas no banco: `empresas`, `contatos`, `negocios`, `negocios_contatos`,
`oportunidades`, `tarefas`, `tarefa_contatos`, `interacoes`,
`historico_transicoes_status`, `proxima_acao_empresa`, `responsaveis`,
`modelos_mensagem`, `config_listas`.

## 6. Banco de dados — estado real (não confiar em documentação antiga sobre isto)

- **RLS fechada** desde 2026-07-24: todas as 13 tabelas exigem
  `auth.uid() IS NOT NULL` (aplicado em produção, confirmado por commit e
  teste ao vivo). Qualquer texto que diga "RLS aberta" ou "FOR ALL USING
  (true)" é anterior a essa data e está desatualizado.
- `linkedin_normalizado` (contatos): índice **único** entre valores não-nulos.
- Colunas geradas `contatos.linkedin_chave`/`nome_normalizado`: já usadas pelo
  código, mas o comentário da migration (`20260719100000`) ainda diz "não
  aplicada" — **status real em produção não confirmado**, tratar com cautela.
- Feature flag `SERVICOS_PRODUTOS_DISPONIVEL = false`: a coluna
  `contatos.servicos_produtos` ainda não existe no banco real.
- Sem enums no schema — validação só na aplicação.

## 7. Integrações

Extensão Chrome LinkedIn (única ativa, autenticada), importação/exportação
CSV, sincronização CRM↔extensão via scripts (`sync:extension-status`/
`sync:extension-area`). Google Sheets/Notion/HubSpot/Gmail são roadmap
`[FUTURO]`, não implementados.

## 8. Ambientes e deploy

Produção: **Vercel**, branch `main`, preset "Other", `npm ci` + `npm run
build`, sem `vercel.json`. Variáveis obrigatórias: `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY` (nunca `SUPABASE_SERVICE_ROLE_KEY` no ambiente
de deploy). O repositório também tem vestígios de um fluxo anterior via
**Lovable Cloud** (Cloudflare Workers) — **não confirmado se ainda está em uso
em paralelo ao Vercel**; perguntar ao usuário antes de presumir qualquer um dos
dois como único ambiente real.

## 9. Testes — estado confirmado nesta auditoria (2026-07-26)

`npm run typecheck` sem erros; `npm run test:crm` 615/615; `npm run
test:linkedin-extension` 274/274; `npm run build` sucesso. `npm run lint` não é
comando padrão (ruído histórico de CRLF nunca resolvido). Sem testes de UI/E2E
automatizados.

## 10. Decisões vigentes (não propor alternativa sem justificar)

- Lógica de negócio sempre centralizada em `src/lib/crm/`, nunca duplicada.
- Compare-and-swap para qualquer transição de status concorrente.
- Migrations sempre aditivas/idempotentes/reversíveis, nunca aplicadas sem
  autorização explícita do usuário.
- `service_role` nunca no frontend/extensão.
- Sem RBAC — decisão de produto atual, não uma lacuna a "corrigir" sozinho.
- Duas réguas de deduplicação de importação coexistem intencionalmente
  (fluxo completo vs. `--minimo` vs. tela `/importar`) — não unificar sem
  necessidade.

## 11. Restrições permanentes

- Nunca sugerir `insert`/`update`/`delete` direto em dado real do Supabase,
  migration aplicada, alteração de RLS ou uso de `service_role` sem alertar
  explicitamente que isso exige autorização humana explícita.
- Nunca inventar lead, contato, empresa ou número.
- Nunca presumir Next.js/App Router — é TanStack Start.
- Nunca tratar o retrato de "estado atual" deste documento como
  permanentemente atual — branch, commit e contagem de testes envelhecem;
  reconfirmar com o usuário quando a resposta depender disso.

## 12. Problemas conhecidos (resumo — detalhe completo em CRM_HANDOFF_MASTER.md)

CSP em modo Report-Only (não bloqueia XSS de fato ainda); documentação
`docs/claude/*.md` desatualizada quanto a RLS/autenticação/extensão; rota
`/alta-prioridade-sem-abordagem` órfã na UI; `oportunidades.tsx` com padrão
visual menos consistente que as demais telas principais; exportação de
contatos ainda inclui Status/Prioridade (deveria excluir, por regra já
decidida); 2 arquivos de rota grandes (`contatos/index.tsx`,
`empresas/index.tsx`); sem CI/CD configurado; 2 ações manuais de segurança
pendentes de confirmação (revogação de token/rotação de chave antiga do
Supabase, fora do alcance de qualquer auditoria de código).

## 13. Pendências e riscos

Ver Seções 13/15 de `CRM_HANDOFF_MASTER.md` para a lista completa com
severidade e evidência — resumo: nenhum risco crítico bloqueia a operação
comercial hoje; os itens de maior atenção são o gap de CSP não-enforcing e a
defasagem da documentação interna sobre segurança.

## 14. Decisão necessária antes de avançar

Confirmar com o usuário: (1) se o Lovable Cloud ainda publica em paralelo ao
Vercel; (2) se as duas ações manuais de segurança pendentes (token/chave
antiga) já foram executadas; (3) se o conflito de status "Conectado" (ativo no
código vs. descrito como descontinuado numa doc antiga) tem uma decisão
comercial oficial.

## 15. Próxima ação recomendada

Atualizar `docs/claude/supabase-e-migrations.md`, `docs/claude/extensao-linkedin.md`
e `docs/claude/current-state.md` para refletir o estado real de segurança
(RLS fechada, autenticação real, extensão autenticada, CSP report-only) antes
de iniciar qualquer nova funcionalidade — evita que decisões futuras (de
qualquer IA ou pessoa) partam de uma premissa de segurança errada.
