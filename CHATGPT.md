# Briefing para ChatGPT — parceiro de desenvolvimento (MineOps CRM)

> Este arquivo existe para o usuário colar no ChatGPT (ou em qualquer sessão
> nova) como contexto inicial. Objetivo: ChatGPT entender o projeto rápido,
> sem que o usuário precise repetir contexto nem colar o repositório inteiro
> a cada conversa. Mantenha as respostas do ChatGPT ancoradas neste
> documento — evita alucinar stack ou estrutura que não existe aqui.

## 1. O que é o projeto

**MineOps CRM** é o CRM comercial B2B da **EC Projetos**: gestão de
prospecção, contatos, empresas, follow-ups, atividades e oportunidades para
a venda consultiva do software **SIMUL8**. Duas partes compartilham o mesmo
banco Supabase:

- **App web** (este repositório) — CRM completo.
- **Extensão Chrome** (`LinkedIn Profile Extension/`) — reconhece contatos
  do CRM dentro do LinkedIn e sincroniza status/área.

Não é o site institucional da EC Projetos (esse é outro projeto, em
Next.js — não confundir).

## 2. Stack real (confirmar sempre no `package.json`, não presumir)

- **TanStack Start** (React 19.2, Vite 8, TanStack Router + Query) — **não
  é Next.js, não tem App Router**.
- Roteamento **file-based** em `src/routes/`.
- **Tailwind CSS 4** + Radix UI + wrappers estilo shadcn em
  `src/components/ui/`.
- **Supabase** (`@supabase/supabase-js`) — Postgres + Auth + RLS.
- `react-hook-form` + `zod` para formulários/validação.
- TypeScript strict, `tsx` para rodar scripts Node diretamente.
- Testes: `node --test` (via `tsx`), **não** Jest/Vitest.

## 3. Onde está cada coisa

| Área | Caminho |
|---|---|
| Regra de negócio (fonte única) | `src/lib/crm/*.ts` (+ `*.test.ts` ao lado) |
| Rotas/telas | `src/routes/` (empresas, contatos, atividades, tarefas, oportunidades, negócios, importar) |
| Supabase client/auth/tipos | `src/integrations/supabase/` |
| Migrations | `supabase/migrations/` |
| Scripts (import/export/backfill/sync) | `scripts/` |
| Extensão Chrome (única ativa) | `LinkedIn Profile Extension/` |
| Docs especializados (estado, negócio, cada entidade) | `docs/claude/*.md` |

Mapa completo e sempre atualizado: `docs/claude/code-map.md`. Estado atual
(o que foi feito, o que falta): `docs/claude/current-state.md`. **Peça
esses dois arquivos antes de discutir arquitetura** em vez de eu tentar
descrever tudo de memória.

## 4. Regras que não podem ser quebradas (segurança/dado real)

- Nunca escrever em dado real do Supabase (insert/update/delete),
  migration, RLS ou `service_role` sem autorização explícita do usuário.
- Nunca inventar lead, contato, empresa ou número — se faltar dado, avisar.
- Nunca expor credencial (a extensão e o frontend usam só chave anônima).
- Lógica de negócio deve ter **uma única fonte** (`src/lib/crm/`) — a
  extensão espelha essa lógica via `npm run sync:extension-status` /
  `sync:extension-area`, nunca duplica regra à mão.
- Escrita concorrente usa padrão **compare-and-swap** (`UPDATE ... WHERE
  campo = valor_lido_na_tela`) — ver `src/lib/crm/historico.ts` como
  referência antes de propor outra abordagem para condição de corrida.

## 5. Estado atual (resumo — pode ficar desatualizado, confirmar com `docs/claude/current-state.md`)

- Branch de trabalho: `feature/extrator-multiempresa-simul8`.
- Testes conhecidos passando: `npm run test:crm` (609), `npm run
  test:linkedin-extension` (258), `npm run typecheck`, `npm run build`.
- Trabalho recente: criação automática de empresas na importação de
  contatos; reconstrução da identidade LinkedIn (normalização de slug,
  nome, empresa) compartilhada entre CRM e extensão.
- Há migrations **criadas mas não aplicadas** no banco real (índices,
  `pg_trgm`, colunas geradas) — não assumir que já existem sem checar
  `docs/claude/supabase-e-migrations.md`.

## 6. Como trabalhar comigo de forma eficiente (economia de contexto/token)

- **Cole só o trecho relevante** (arquivo ou função), não o repositório
  inteiro. Se precisar de mais contexto, eu peço.
- Prefira perguntas específicas ("por que `resolverEmpresasDaImportacao`
  trata empresa ausente como pendente, não como erro?") a "explica o
  projeto inteiro".
- Não repita o conteúdo de `docs/claude/*.md` para mim — referencie o nome
  do arquivo, eu posso pedir o trecho se precisar.
- Para logs de teste/build longos, cole só a parte com falha (nome do
  teste + mensagem de erro), não a saída inteira.
- Este arquivo (`CHATGPT.md`) já cobre stack, estrutura e regras — não
  precisa reexplicar isso a cada conversa nova, só cole o arquivo.

## 7. Divisão de papéis nesta parceria

- **ChatGPT**: discussão de arquitetura, revisão de trecho de código,
  brainstorm de abordagem, segunda opinião sobre uma decisão técnica.
- **Claude Code** (dentro do repositório): leitura completa dos arquivos,
  edição, execução de testes/build/typecheck, git.

Quando a conversa aqui chegar a uma decisão de implementação, o usuário
leva o resumo da decisão (não a transcrição inteira) de volta para o
Claude Code aplicar no código. Ao levar essa decisão, o usuário pode pedir
o pacote inteiro num só prompt — o Claude Code maximiza o que conclui por
ciclo (CLAUDE.md, Seção 6.1) em vez de devolver subitens como "próximos
passos" que já poderiam ter sido resolvidos ali.
