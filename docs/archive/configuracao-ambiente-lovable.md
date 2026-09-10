# Configuração de ambiente — Lovable Cloud / Supabase

> Objetivo: garantir que o Lovable Preview e o Lovable Publish estejam
> apontando para o Supabase certo (`CRM EC Projetos`, `biwzcyeziuggvnsvyyks`),
> não para um projeto antigo (`mineops-crm`/`fhsjmfpivwlvamuiwqqd` ou o
> projeto anterior a esse). Ver `docs/diagnostico-performance-arquitetura-crm.md`,
> achado #1, e `MIGRACAO_SUPABASE.md` para o histórico da troca de projeto.

## 1. Variáveis que o app realmente lê

Confirmado por leitura de código (`src/integrations/supabase/client.ts`,
`client.server.ts`, `auth-middleware.ts`):

| Variável                                                          | Onde é lida                                                                                 | Sensível?                                     | Pode ir no frontend? |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------- | -------------------- |
| `SUPABASE_URL` **ou** `VITE_SUPABASE_URL`                         | Cliente e servidor — o app tenta as duas formas, nessa ordem de preferência (ver Seção 1.1) | Não (é a URL pública da API)                  | Sim                  |
| `SUPABASE_PUBLISHABLE_KEY` **ou** `VITE_SUPABASE_PUBLISHABLE_KEY` | Cliente e servidor — mesma lógica de fallback                                               | Baixa (chave pública/anon, protegida por RLS) | Sim                  |
| `SUPABASE_SERVICE_ROLE_KEY`                                       | **Só** `client.server.ts` (nunca importado por rotas/frontend)                              | **Alta — bypassa RLS**                        | **Nunca**            |
| `VITE_SUPABASE_PROJECT_ID` / `SUPABASE_PROJECT_ID`                | Não lida diretamente pelo código do app hoje (presente por convenção do Lovable Cloud)      | Baixa                                         | Indiferente          |

`VITE_*` é a convenção do Vite para expor uma variável ao bundle do navegador
— qualquer variável com esse prefixo vai para o JavaScript público. Por isso
`SUPABASE_SERVICE_ROLE_KEY` **nunca** deve ganhar o prefixo `VITE_`, e hoje
não ganha (confirmado em `client.server.ts`).

Não existe `VITE_SUPABASE_ANON_KEY` neste projeto — o nome usado é
`VITE_SUPABASE_PUBLISHABLE_KEY` (convenção mais nova do Supabase, chaves
`sb_publishable_...`/`sb_secret_...` em vez de JWT).

### 1.1 Por que existem duas nomenclaturas, e qual o app aceita

O Lovable Preview mostrou o erro `Missing Supabase environment variable(s):
SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY` mesmo com o Supabase novo conectado —
porque, dependendo do ambiente, o Lovable Cloud injeta essas variáveis **sem**
o prefixo `VITE_` (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`), enquanto rodar
localmente com `npm run dev`/`.env.local` usa a convenção `VITE_<NOME>` do
Vite. `client.ts` só aceitava a segunda forma.

Corrigido: `readSupabaseEnvVar()` em `client.ts` agora tenta, nesta ordem,
`import.meta.env.VITE_<NOME>` → `import.meta.env.<NOME>` →
`process.env.<NOME>` → `process.env.VITE_<NOME>`, e só reporta erro se
nenhuma das quatro existir. Basta configurar **uma** das duas formas no
Lovable — não precisa das duas.

## 2. Situação encontrada nesta tarefa

- `.env` e `.env.local` **nunca foram versionados** (cobertos pelo
  `.gitignore` desde antes desta tarefa) — não há credencial real exposta no
  histórico do Git por causa deles.
- Localmente, `.env` e `.env.local` foram atualizados nesta tarefa e agora
  referenciam o mesmo projeto (`CRM EC Projetos`, `biwzcyeziuggvnsvyyks`) —
  sem divergência entre os dois arquivos.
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
3. Compare o `<ref>` mostrado com `biwzcyeziuggvnsvyyks` (projeto
   `CRM EC Projetos`, atual desde a troca documentada em
   `MIGRACAO_SUPABASE.md`). Se for diferente, o Lovable está no projeto errado.

## 4. Como configurar no Lovable

Variáveis a configurar no painel do Lovable Cloud (Project → Settings →
Environment Variables, ou na tela de conexão do Supabase), para o projeto
**CRM EC Projetos** (host `biwzcyeziuggvnsvyyks.supabase.co`):

1. **Obrigatório** — configurar `SUPABASE_URL` com a URL do projeto
   `CRM EC Projetos` (`https://biwzcyeziuggvnsvyyks.supabase.co`).
2. **Obrigatório** — configurar `SUPABASE_PUBLISHABLE_KEY` com a chave
   publicável/anônima desse mesmo projeto (pegar no painel do Supabase,
   Project Settings → API — nunca a `service_role`).
3. **Opcional** — configurar também `VITE_SUPABASE_URL` (mesmo valor do item
   1). Só é necessário se o ambiente específico (ex.: alguma etapa de build)
   não repassar `SUPABASE_URL` para `import.meta.env`/`process.env` — com a
   correção desta tarefa, `client.ts` já tenta as duas formas, então isso é
   redundância de segurança, não obrigação.
4. **Opcional** — configurar também `VITE_SUPABASE_PUBLISHABLE_KEY` (mesmo
   valor do item 2), pela mesma razão do item 3.
5. **Nunca** configurar `SUPABASE_SERVICE_ROLE_KEY` (nem com nem sem prefixo
   `VITE_`) em nenhuma variável visível ao Lovable Preview/Publish do
   frontend — essa chave bypassa RLS e só deve existir em ambiente
   estritamente server-side, fora do alcance deste projeto Lovable/Vite.
6. Depois de configurar, abrir o Preview e checar o console (Seção 3, passo 2)
   para confirmar o host antes de considerar resolvido — deve aparecer
   `[Supabase] Host conectado: biwzcyeziuggvnsvyyks.supabase.co`.
   **Atenção**: no momento desta troca, a API REST (PostgREST) deste projeto
   está retornando erro `PGRST205` (schema cache) para todas as tabelas — ver
   `MIGRACAO_SUPABASE.md`. Não publicar o Lovable apontando para este projeto
   até esse bloqueio ser resolvido do lado do Supabase.

## 5. Regra permanente

- `SUPABASE_SERVICE_ROLE_KEY` nunca deve ter prefixo `VITE_`, nunca deve ser
  importada por um arquivo de rota (`src/routes/**`) ou qualquer componente
  React — só por `client.server.ts` e outros `*.server.ts`.
- Nenhuma credencial real deve ser commitada — `.env`, `.env.local` e
  `.env.production` continuam no `.gitignore`. Use `.env.example` (este
  commit) como referência de quais variáveis preencher localmente.
