# Deploy — MineOps CRM

Provedor de produção: **Vercel**. Domínio: `crm.ecprojetos.com.br`.
Projeto: `crm.ecprojetos.com.br` (team ECProjetos). Nunca criar projeto novo.

## Fluxo alvo (o que queremos como processo normal)

```
feature/*  --push-->  Preview Deployment automático
main       --push-->  Production Deployment automático  -->  crm.ecprojetos.com.br
```

Sem abrir painel, sem CLI, sem promover alias à mão.

## ATENÇÃO — existem DOIS repositórios GitHub

Descoberto em 2026-09-05, e é a explicação de meses de "push não publica":

| Repositório                          | Papel                                                              |
| ------------------------------------ | ------------------------------------------------------------------ |
| `ECProjetos/mineops-crm`             | **É o que a Vercel observa.** Push em `main` aqui gera Production. |
| `gfrozzavasconcelos-dev/mineops-crm` | Repositório de trabalho/histórico. A Vercel **não** olha para ele. |

O `origin` local aponta para o segundo. O remote `ecp` aponta para o primeiro.
**Um release só chega em produção se `main` for para `ecp`.**

```bash
git push origin main   # histórico/CI
git push ecp main      # <- este é o que publica
```

Em 2026-09-05 o `ecp/main` estava 94 commits atrás; o push foi fast-forward
puro (`f23e2a5..7ea8ec8`), sem force e sem perda. Confirmado que a integração
respondeu em ~10 s criando um Production Deployment com
`githubCommitSha` correto e `githubCommitAuthorLogin = gfrozzavasconcelos-dev`.

Consolidar os dois repositórios num só é uma decisão pendente do usuário — até
lá, **sempre empurrar para `ecp`**.

## Estado atual — bloqueio aberto (2026-09-05)

O fluxo acima **ainda não está ativo**. Dois problemas independentes, ambos do
lado da plataforma/conta — nenhum no código:

### 1. Deployments retornam `readyState: BLOCKED`

Qualquer deployment, por qualquer método (CLI ou Git), nasce `BLOCKED`:
`createdAt` e o `readyStateAt` do build são o mesmo instante, `output: []`,
build de 0 ms. Não é falha de build, fila nem timeout — a Vercel recusa
processar na criação.

A CLI não expõe o motivo literal (`vercel inspect --json` mostra só o estado).
**Ele aparece no painel**, normalmente como aviso no team/projeto. Causas
típicas: limite de plano atingido, uso comercial detectado em plano Hobby,
cobrança pendente ou conta em revisão.

→ Ação: abrir o painel do team **ECProjetos** → Settings/Billing e o Inspect de
um deployment, e resolver o que estiver sinalizado.

### 2. ~~Git Integration~~ — RESOLVIDO

A integração está conectada a `ECProjetos/mineops-crm` e **funciona**: o push
em `main` cria Production Deployment automaticamente, com o commit e o autor
corretos. O `vercel git connect` falhava antes porque eu tentava conectar o
repositório errado (`gfrozzavasconcelos-dev/…`), ao qual o GitHub App da Vercel
de fato não tem acesso.

Sobre autoria: o objeto Git está correto (`git cat-file -p <sha>` →
`gfrozzavasconcelos-dev <gfrozzavasconcelos@gmail.com>`) e a Vercel associou
`githubCommitAuthorLogin = gfrozzavasconcelos-dev`. **Nunca reescrever
histórico por causa de e-mail exibido em painel.**

## Depois de destravar a conta

`git push ecp main` já basta — a Production nasce sozinha. A CLI deixa de ser
necessária.

## CLI — só como exceção

`vercel deploy --prod` fica reservado a recuperação/diagnóstico, nunca como
release cotidiano. Enquanto o item 1 acima não for resolvido, ela também não
funciona (o deployment nasce `BLOCKED`).

## Build

- Comando: `npm run build`. O `postbuild` roda o guard de bundle e **falha o
  deploy** se instrumentação de dev voltar ao artifact.
- `vite.config.ts` é dual-target: preset `vercel` quando `process.env.VERCEL`
  existe (a Vercel define sozinha), `cloudflare-module` fora dela. O
  `wrangler.json` que aparece no build local é o preset padrão, **não** o alvo
  de produção.
- Framework do projeto na Vercel: `tanstack-start` (nativo). Se algum dia voltar
  a aparecer `tanstack-start-lovable`, é resíduo — corrigir com
  `vercel project update --framework tanstack-start`.
- Node: 24.x, igual ao local e ao CI.

## Env (somente nomes)

Production/Preview/Development têm: `SUPABASE_URL`,
`SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`.
Nenhuma secret sob `VITE_*` além das publicáveis. `SUPABASE_SERVICE_ROLE_KEY`
não está no ambiente de produção — e não deve estar.

## Banco

Migrations **não** fazem parte do deploy. São operação separada e sensível, com
autorização própria. Nenhum deployment aplica schema.

## Checagem de release (não automatizável no repo)

Antes de um release, confirmar no painel: projeto correto, Production Branch =
`main`, framework `tanstack-start`, e nenhum aviso de conta.
