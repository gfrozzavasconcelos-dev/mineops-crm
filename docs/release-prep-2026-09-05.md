# Preparação de release — 2026-09-05

Branch `feature/linkedin-extensions-worker-architecture`.
**Nenhum deploy foi executado.** Este documento é o que falta ler antes de executar um.

## O que entra

| Área        | Mudança                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Build       | `vite.config.ts` próprio (sem o wrapper Lovable), Montserrat self-hosted, guard de bundle no `postbuild`                            |
| Auth        | Sessão persistente, recuperação de senha, guard de isolamento do `service_role`                                                     |
| Performance | Cache unificado (`cacheKeys.ts`), fim de 3 varreduras duplicadas do histórico, tabelas com linha memoizada e coluna redimensionável |
| Domínio     | Status/histórico consolidados, correções e anulações respeitadas, taxonomia canônica única                                          |
| Indicadores | 4 dimensões de segmentação, tempo de permanência por etapa, funil sem "gargalo" e sem tabela detalhada                              |
| Leads       | Pipeline como tela dedicada                                                                                                         |
| LinkedIn    | Detecção de relacionamento na Profile Extension, guard de permissões na Scr Extension, ajustes no worker                            |
| Repositório | Lovable e Bun removidos, docs separadas em atual × histórico                                                                        |

## Breaking changes

**Nenhuma.** Todas as migrations desta branch já estão aplicadas no banco e são
aditivas ou não-destrutivas. O schema é compatível com o frontend anterior
(ver "Compatibilidade" abaixo).

## Migrations

As 38 migrations locais têm entrada remota correspondente — **zero drift, zero
pendência** (`supabase migration list --linked`). As 7 versionadas nesta branch
já estavam aplicadas antes do commit.

`migrations_archive/20260901120000_correcao_transicao_status.sql` **nunca deve
ser aplicada**: foi substituída por `20260905120000` antes de rodar, está fora
de `supabase/migrations/` e nenhum `db push` a alcança.

## Compatibilidade com client antigo

Se uma aba com o frontend anterior continuar aberta durante o deploy, ela segue
funcionando: `crm_transicao_status_contato` tem **uma única assinatura** (9
argumentos) e é a mesma que o código antigo já chamava depois de
`20260905120000` — que foi aplicada em 2026-09-05, antes deste release. Não há
janela de incompatibilidade de RPC.

Os índices removidos eram redundantes (prefixo à esquerda de UNIQUEs que
permanecem): nenhuma consulta perde plano.

## Variáveis de ambiente (apenas nomes)

| Nome                                                            | Escopo                       | Obrigatória                  |
| --------------------------------------------------------------- | ---------------------------- | ---------------------------- |
| `SUPABASE_URL` (ou `VITE_SUPABASE_URL`)                         | runtime + build              | **sim**                      |
| `SUPABASE_PUBLISHABLE_KEY` (ou `VITE_SUPABASE_PUBLISHABLE_KEY`) | runtime + build, client-safe | **sim**                      |
| `SUPABASE_PROJECT_ID` / `VITE_SUPABASE_PROJECT_ID`              | ferramentas                  | não                          |
| `SUPABASE_SERVICE_ROLE_KEY`                                     | **server-only**              | não (nenhum importador hoje) |
| `CRM_EMAIL`, `CRM_SENHA`                                        | scripts locais de leitura    | não (nunca em produção)      |
| `OLD_*` / `NEW_SUPABASE_*`                                      | script de migração pontual   | não                          |

`client.ts` aceita as duas grafias (com e sem `VITE_`), então o SSR consegue ler
a variante de runtime. **Nenhuma secret pode ir para uma variável `VITE_*`** —
tudo com esse prefixo é embutido no bundle do navegador.

## Deploy — produção é **Vercel** (corrigido em 2026-09-05)

Correção de um erro do ciclo anterior: o relatório de preparação dizia que a
produção era Cloudflare. **Não é.** Verificado agora por requisição real a
`crm.ecprojetos.com.br`, que responde com `Server: Vercel` e `X-Vercel-Id`.

O repositório é **dual-target de propósito** (`vite.config.ts`):

- `defaultPreset: "cloudflare-module"` — usado no build local e em qualquer
  build fora da Vercel;
- `preset: "vercel"` quando `process.env.VERCEL` existe — a Vercel define essa
  variável sozinha durante o build. Nunca configurar à mão.

Por isso o build local gera `.output/server/wrangler.json`: é o preset padrão,
não o alvo de produção. **Não rodar wrangler/`nitro deploy` para publicar** —
isso criaria um ambiente paralelo em outra plataforma, sem efeito no domínio.

- Mecanismo real: **integração Git da Vercel** — a Vercel observa o repositório
  no GitHub e builda sozinha. Push na branch de produção (`main`) dispara o
  deploy de produção; branches de feature geram preview.
- Build: `npm run build` (executado pela Vercel; o `postbuild` roda o guard de
  bundle e falha o deploy se instrumentação de dev voltar).
- Headers/CSP: vêm das `routeRules` do Nitro (`vite.config.ts`), não do
  `.output/public/_headers` — esse arquivo é formato Cloudflare/Netlify e a
  Vercel o ignora.
- Domínio: `crm.ecprojetos.com.br`.
- Não há workflow de deploy no repositório, e não há credencial Cloudflare
  configurada neste ambiente — coerente com o deploy ser da Vercel.

## Headers

`.output/public/_headers`:

- `/assets/*` → `public, max-age=31536000, immutable` (arquivos com hash no
  nome; HTML fica fora dessa regra e não estagna).
- `/*` → CSP **enforcing** com `connect-src` restrito ao projeto Supabase,
  `font-src 'self' data:` (zero Google Fonts), `object-src 'none'`,
  `base-uri 'self'`, `frame-ancestors 'none'`, `form-action 'self'`, mais
  `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy` e
  `Permissions-Policy`.
- `default-src`/`script-src` seguem **apenas em `Content-Security-Policy-Report-Only`**
  — endurecimento deliberadamente em observação. Promover para enforcing é
  decisão à parte, depois de olhar os relatórios; **não afrouxar o que já está
  enforcing.**

## Rollback

1. **Código:** `git revert` do range desta branch em `main` (a Vercel rebuilda
   sozinha), ou promover o deployment anterior na Vercel.
2. **Vercel:** "Instant Rollback" para o deployment anterior no painel do
   projeto — não exige rebuild e é o caminho mais rápido.
3. **Banco:** **não reverter nada.** O schema é backward compatible; o frontend
   antigo funciona com ele. Reverter a consolidação da RPC recriaria a
   ambiguidade PGRST203.
4. Migrations com rollback possível, se algum dia for necessário e autorizado:
   apenas `20260905130000` (recria os 2 índices — bloco de ROLLBACK comentado
   no próprio arquivo). As demais são estruturais e já sustentam dados.
5. Se o frontend voltar: nada a fazer no Supabase.

## Checklist de deploy

### Pré-deploy

- [ ] `git status --short` limpo
- [ ] HEAD testado a partir de estado limpo (`npm ci` + typecheck + testes + build)
- [ ] CI verde (mesma sequência do workflow)
- [ ] `supabase migration list --linked` sem drift
- [ ] Envs presentes no ambiente de produção (nomes acima)
- [ ] CSP conferida no `_headers` gerado
- [ ] Guard de bundle verde no `postbuild`
- [ ] Rollback entendido (seções acima)

### Deploy

- [ ] `npm run build`
- [ ] Publicar via merge em `main` (a Vercel builda sozinha)
- [ ] Validar o build e os logs na Vercel
- [ ] Validar HTTP 200 no domínio
- [ ] Validar login real

### Pós-deploy

- [ ] Dashboard, Contatos, Leads, Empresas, Indicadores
- [ ] Filtros dos Indicadores e funil
- [ ] Extensão Profile contra um perfil real
- [ ] Console sem erro
- [ ] Network sem requisição a origem inesperada
- [ ] Smoke de performance (busca/filtro/paginação)
- [ ] CSP sem violação nova
- [ ] Sessão persistindo após refresh
- [ ] Supabase sem erro novo nos logs
