# Configuração de ambiente — Lovable Cloud / Supabase

> Objetivo: garantir que o Lovable Preview e o Lovable Publish estejam
> apontando para o Supabase certo (`mineops-crm`), não para o projeto antigo.
> Ver `docs/diagnostico-performance-arquitetura-crm.md`, achado #1.

## 1. Variáveis que o app realmente lê

Confirmado por leitura de código (`src/integrations/supabase/client.ts`,
`client.server.ts`, `auth-middleware.ts`):

| Variável | Onde é lida | Sensível? | Pode ir no frontend? |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Cliente (build-time, Vite) | Não (é a URL pública da API) | Sim |
| `SUPABASE_URL` | Servidor (SSR, `process.env`) | Não | — (server) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Cliente (build-time, Vite) | Baixa (chave pública/anon, protegida por RLS) | Sim |
| `SUPABASE_PUBLISHABLE_KEY` | Servidor (SSR, `process.env`) | Baixa | — (server) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Só** `client.server.ts` (nunca importado por rotas/frontend) | **Alta — bypassa RLS** | **Nunca** |
| `VITE_SUPABASE_PROJECT_ID` / `SUPABASE_PROJECT_ID` | Não lida diretamente pelo código do app hoje (presente por convenção do Lovable Cloud) | Baixa | Indiferente |

`VITE_*` é a convenção do Vite para expor uma variável ao bundle do navegador
— qualquer variável com esse prefixo vai para o JavaScript público. Por isso
`SUPABASE_SERVICE_ROLE_KEY` **nunca** deve ganhar o prefixo `VITE_`, e hoje
não ganha (confirmado em `client.server.ts`).

Não existe `VITE_SUPABASE_ANON_KEY` neste projeto — o nome usado é
`VITE_SUPABASE_PUBLISHABLE_KEY` (convenção mais nova do Supabase, chaves
`sb_publishable_...`/`sb_secret_...` em vez de JWT).

## 2. Situação encontrada nesta tarefa

- `.env` e `.env.local` **nunca foram versionados** (cobertos pelo
  `.gitignore` desde antes desta tarefa) — não há credencial real exposta no
  histórico do Git por causa deles.
- Localmente, `.env` referencia o projeto Supabase **antigo** e `.env.local`
  referencia o **novo** (`mineops-crm`) — confirmado só por contagem de
  ocorrências do project ref, sem nunca imprimir a URL/chave completa.
- **Isso não prova, por si só, qual projeto o Lovable Preview/Publish usa** —
  a conexão do Lovable Cloud é gerenciada na própria plataforma Lovable, fora
  deste repositório. `.env`/`.env.local` locais servem só para rodar o projeto
  fora do Lovable (ex.: `npm run dev` numa sessão de Claude Code).

## 3. Como confirmar qual Supabase o Lovable está realmente usando

1. **No painel do Lovable** (Project → Settings/Cloud → integração
   Supabase): confira ali qual `project ref` está conectado. Esse é o dado
   definitivo — mais confiável que qualquer arquivo local.
2. **No console do navegador**, com o Preview (ou o site publicado) aberto:
   toda vez que o app carrega, ele agora loga uma linha do tipo:
   ```
   [Supabase] Host conectado: <ref>.supabase.co
   ```
   (implementado em `src/lib/supabase-env-check.ts`, chamado uma vez em
   `src/routes/__root.tsx`). **Nunca imprime chave**, só o host — que já é
   público de qualquer forma (aparece em toda requisição da aba Network do
   navegador).
3. Compare o `<ref>` mostrado com o ref documentado em
   `docs/plano-migracao-supabase.md` (projeto novo `mineops-crm`). Se for
   diferente, o Lovable está no projeto errado.

## 4. Como configurar no Lovable

1. Abrir o painel do Lovable Cloud do projeto.
2. Na integração Supabase, reconectar/selecionar explicitamente o projeto
   **mineops-crm** (não editar isso via arquivo local — a conexão do Lovable
   Cloud é a fonte de verdade para Preview/Publish, um `.env.local` neste
   checkout não chega até lá).
3. Confirmar que as variáveis que o Lovable injeta correspondem à lista da
   Seção 1 (mesmos nomes: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
   etc.) — se o Lovable usar nomes diferentes, `client.ts` não vai encontrar
   as variáveis e a aplicação vai falhar visivelmente ao iniciar (mensagem de
   erro clara "Missing Supabase environment variable(s)", não uma falha
   silenciosa).
4. Depois de reconectar, abrir o Preview e checar o console (Seção 3, passo 2)
   para confirmar o host antes de considerar resolvido.

## 5. Regra permanente

- `SUPABASE_SERVICE_ROLE_KEY` nunca deve ter prefixo `VITE_`, nunca deve ser
  importada por um arquivo de rota (`src/routes/**`) ou qualquer componente
  React — só por `client.server.ts` e outros `*.server.ts`.
- Nenhuma credencial real deve ser commitada — `.env`, `.env.local` e
  `.env.production` continuam no `.gitignore`. Use `.env.example` (este
  commit) como referência de quais variáveis preencher localmente.
