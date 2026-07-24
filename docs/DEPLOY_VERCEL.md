# Deploy do CRM EC Projetos no Vercel

## 1. Repositório

- URL: https://github.com/gfrozzavasconcelos-dev/mineops-crm
- Branch de produção: `main`
- Commit validado: `899e567` (2026-07-24) — RLS aplicada nas 13 tabelas, acesso anônimo bloqueado, extensão LinkedIn autenticada (PR #3) e check-up de estabilidade/performance pós-segurança (PR #4)

## 2. Configuração do projeto

Este não é um SPA estático — é um app **TanStack Start (SSR)** construído com **Nitro**. O
build já gera a saída no formato que a Vercel espera (Build Output API v3,
`.vercel/output`) automaticamente quando roda dentro do ambiente de build da
Vercel — nenhum `vercel.json` é necessário.

| Campo | Valor |
|---|---|
| Framework preset | **Other** (não selecionar "Vite" nem outro preset — o build já entrega `.vercel/output` pronto, a Vercel detecta e usa direto) |
| Root Directory | raiz do repositório (não mexer) |
| Install Command | `npm ci` (usa o `package-lock.json` existente) |
| Build Command | `npm run build` (não precisa de comando especial — o próprio `vite.config.ts` já detecta `process.env.VERCEL`, que a Vercel define sozinha, e ajusta o build automaticamente) |
| Output Directory | **deixar em branco / não configurar** — a Vercel usa `.vercel/output` gerado pelo build, não uma pasta de output tradicional |
| Node.js Version | Selecionar a versão padrão/LTS mais recente oferecida pela Vercel (testado localmente com Node 24; se a Vercel não oferecer essa versão, 22.x também funciona) |

Não há API Routes nem backend separado — todo o servidor (SSR + qualquer
lógica de servidor) roda dentro da própria função gerada pelo Nitro.

## 3. Variáveis de ambiente

Nenhuma delas deve ter valor colocado neste documento — só os nomes.

| Nome | Obrigatória | Ambientes | Finalidade | Pública ou sensível |
|---|---|---|---|---|
| `VITE_SUPABASE_URL` | **Sim** | Production, Preview, Development | URL do projeto Supabase de produção (`biwzcyeziuggvnsvyyks`), usada pelo cliente (navegador) e no SSR | Pública |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Sim** | Production, Preview, Development | Chave publicável/anônima do Supabase, usada pelo cliente e no SSR | Pública |
| `SUPABASE_URL` | Recomendada (mesmo valor de `VITE_SUPABASE_URL`) | Production, Preview, Development | Mesma URL, sem prefixo `VITE_` — mantém compatibilidade com trechos de código server-side que ainda não estão em uso ativo | Pública |
| `SUPABASE_PUBLISHABLE_KEY` | Recomendada (mesmo valor de `VITE_SUPABASE_PUBLISHABLE_KEY`) | Production, Preview, Development | Mesma chave, sem prefixo `VITE_` | Pública |

**Nunca configurar na Vercel** (não são necessárias para o app funcionar e
nunca devem ficar num ambiente de deploy):

- `SUPABASE_SERVICE_ROLE_KEY` — usada só por um cliente administrativo que
  hoje não é chamado por nenhuma rota ativa; se um dia for ativado, precisa
  entrar como variável **sensível/secreta** no ambiente correto, nunca com
  prefixo `VITE_`.
- `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` — só usadas localmente
  pela Supabase CLI para aplicar migrations; o app publicado nunca as lê.
- `SUPABASE_PROJECT_ID` / `VITE_SUPABASE_PROJECT_ID` — usadas só por
  scripts locais (`scripts/*.ts`), não pelo app.

## 4. Passo a passo no Vercel

1. Importar o repositório `gfrozzavasconcelos-dev/mineops-crm`.
2. Selecionar a branch `main`.
3. Configurar o build conforme a tabela da Seção 2 (Framework: Other, Install:
   `npm ci`, Build: `npm run build`, Output Directory: em branco).
4. Cadastrar as variáveis de ambiente da Seção 3 (as duas obrigatórias, no
   mínimo) nos ambientes Production, Preview e Development.
5. Executar o deploy.
6. Abrir a URL de produção gerada pela Vercel.
7. Validar as rotas conforme o checklist da Seção 5.

## 5. Validação pós-deploy

Checklist:

- [ ] Login
- [ ] Dashboard carrega com números reais
- [ ] Contatos (listagem)
- [ ] Empresas (listagem)
- [ ] Importação de contatos (prévia — não precisa confirmar de verdade)
- [ ] Filtros (contatos perdidos, sem empresa)
- [ ] Negócios
- [ ] Refresh (F5) numa rota interna, ex.: `/contatos` — não pode dar 404
- [ ] Acesso direto pela URL a uma rota interna (colar a URL direto no navegador)
- [ ] Console do navegador sem erro crítico
- [ ] Comunicação com o Supabase de produção (`biwzcyeziuggvnsvyyks`) confirmada — dados reais aparecendo

## 6. Problemas comuns

- **Variável ausente**: erro no console mencionando "Missing Supabase
  environment variable(s)" — confirmar que `VITE_SUPABASE_URL` e
  `VITE_SUPABASE_PUBLISHABLE_KEY` estão cadastradas no ambiente certo
  (Production/Preview/Development) e que o deploy foi refeito depois de
  cadastrar (variável nova só vale a partir do próximo build).
- **Rota interna retornando 404**: não deveria acontecer (o app é SSR, não
  SPA estático) — se acontecer, o Build Command ou o Framework Preset foram
  configurados errado (verificar Seção 2).
- **CORS**: não deve ocorrer nesta arquitetura (o navegador fala direto com
  o Supabase, e o Supabase já aceita o domínio `*.vercel.app` por padrão via
  CORS aberto da API REST) — se aparecer, confirmar a URL do Supabase
  configurada.
- **Build incompatível**: se o log de build mostrar que gerou `.output/`
  (formato Cloudflare) em vez de `.vercel/output`, o `process.env.VERCEL`
  não foi detectado — conferir se o Build Command não foi customizado para
  rodar fora do ambiente padrão de build da Vercel.
- **Supabase incorreto**: se os dados que aparecerem não forem os
  esperados, confirmar que a URL cadastrada é exatamente a do projeto
  `biwzcyeziuggvnsvyyks` (produção), não outro projeto Supabase da conta.
- **Chave secreta usada indevidamente**: nunca cadastrar
  `SUPABASE_SERVICE_ROLE_KEY` neste projeto Vercel — ver Seção 3.

## 7. Rollback

- Para reverter o frontend: na aba **Deployments** do projeto na Vercel,
  localizar o deployment anterior (que funcionava) e usar a opção
  **Promote to Production** — isso troca a versão servida sem precisar de
  um novo build.
- Para voltar a um commit específico: criar/apontar o deploy para o commit
  desejado da `main` (via novo deploy manual apontando o commit, ou
  revertendo o commit no Git e deixando o deploy automático rodar).
- **Nunca** alterar o banco Supabase para "desfazer" um problema de
  frontend — rollback de frontend e rollback de banco são operações
  completamente independentes; o banco não deve ser tocado neste processo.
