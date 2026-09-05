# Deploy — MineOps CRM

Provedor de produção: **Vercel**. Domínio: `crm.ecprojetos.com.br`.
Projeto: `crm.ecprojetos.com.br` (team ECProjetos). Nunca criar projeto novo.

## Fluxo alvo (o que queremos como processo normal)

```
feature/*  --push-->  Preview Deployment automático
main       --push-->  Production Deployment automático  -->  crm.ecprojetos.com.br
```

Sem abrir painel, sem CLI, sem promover alias à mão.

## Estado atual — DOIS bloqueios abertos (2026-09-05)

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

### 2. Git Integration não conecta (repositório privado sem acesso)

`vercel git connect` falha com:

> Failed to connect gfrozzavasconcelos-dev/mineops-crm to project. Make sure
> there aren't any typos and that you have access to the repository if it's
> private.

O repositório é **privado** e o GitHub App da Vercel, na conta conectada ao
team, **não tem acesso a ele**.

→ Ação: no GitHub, conceder acesso do app **Vercel** ao repositório
`gfrozzavasconcelos-dev/mineops-crm` (Settings → Applications → Vercel →
Configure → Repository access), e então reconectar.

Observação importante: é daí que vem a divergência de e-mail vista no painel. O
objeto Git está correto — `git cat-file -p <sha>` mostra
`gfrozzavasconcelos-dev <gfrozzavasconcelos@gmail.com>` em author e committer.
Qualquer e-mail diferente exibido pela Vercel vem da identidade da conexão
GitHub dela, **não do commit**. Nunca reescrever histórico para "corrigir" isso.

## Depois de destravar

1. `vercel git connect` (deve conectar sem erro);
2. confirmar Production Branch = `main`;
3. `git push origin main` e conferir que nasce um Production Deployment com
   source = Git;
4. a partir daí, a CLI deixa de ser necessária.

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
