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

## Estado atual — FLUXO ATIVO (confirmado em 2026-09-10)

O fluxo alvo do topo deste arquivo **está funcionando**. Push em `main` para
`ecp` gera Production Deployment automaticamente, sem painel e sem CLI.

Evidência da release de 2026-09-10 (`5dcd588..d33b5a6`, 34 commits,
fast-forward puro nos dois remotos):

- `crm.ecprojetos.com.br` respondeu HTTP 200 (`Server: Vercel`) antes e depois;
- o bundle trocou em produção logo após o push — os hashes de CSS servidos
  (`index-CizuVCBb.css`, `styles-XE_RKHkG.css`) batem EXATAMENTE com os do
  build local do mesmo commit, o que prova qual commit está publicado sem
  precisar de token nem de painel;
- o hash do JS de entrada difere de propósito (`vercel` vs.
  `cloudflare-module`, ver dual-target em Build abaixo) — CSS é independente
  de preset, por isso é o sinal confiável para conferir a release;
- 16 rotas verificadas em produção, todas HTTP 200; gate de autenticação
  levando ao `/login` em todas as protegidas; login renderizando.

### O bloqueio `readyState: BLOCKED` foi resolvido

Entre 2026-09-05 e 2026-09-10 todo deployment nascia `BLOCKED` (build de 0 ms,
`output: []`) — problema de plataforma/conta, nunca de código, resolvido do
lado da conta ECProjetos. Registrado aqui porque a causa é invisível na CLI
(`vercel inspect --json` só mostra o estado) e o sintoma pode voltar se o
plano/cobrança mudar: se um push deixar de publicar e a CLI mostrar `BLOCKED`,
o lugar de olhar é Settings/Billing do team, não o repositório.

### Achado aberto (não bloqueia deploy)

Visitante anônimo em `/` dispara `POST /rest/v1/rpc/dashboard_valores_distintos`
antes de o redirect para `/login` acontecer, e a RLS responde 401. É benigno —
nenhum dado é exposto (foi a RLS fazendo o trabalho dela) e o usuário chega ao
login normalmente —, mas é uma requisição desperdiçada e um 401 no console em
toda visita anônima. Causa: a `useQuery` de `["dashboard","agregados"]` em
`src/routes/index.tsx` não tem `enabled` amarrado à sessão. Corrigir é mudança
de código da aplicação, fora do escopo de um ciclo de deploy.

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
