# Preparação de release — 2026-09-05

Branch `feature/linkedin-extensions-worker-architecture`.
**Nenhum deploy foi executado.** Este documento é o que falta ler antes de executar um.

## O que entra

| Área | Mudança |
|---|---|
| Build | `vite.config.ts` próprio (sem o wrapper Lovable), Montserrat self-hosted, guard de bundle no `postbuild` |
| Auth | Sessão persistente, recuperação de senha, guard de isolamento do `service_role` |
| Performance | Cache unificado (`cacheKeys.ts`), fim de 3 varreduras duplicadas do histórico, tabelas com linha memoizada e coluna redimensionável |
| Domínio | Status/histórico consolidados, correções e anulações respeitadas, taxonomia canônica única |
| Indicadores | 4 dimensões de segmentação, tempo de permanência por etapa, funil sem "gargalo" e sem tabela detalhada |
| Leads | Pipeline como tela dedicada |
| LinkedIn | Detecção de relacionamento na Profile Extension, guard de permissões na Scr Extension, ajustes no worker |
| Repositório | Lovable e Bun removidos, docs separadas em atual × histórico |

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

| Nome | Escopo | Obrigatória |
|---|---|---|
| `SUPABASE_URL` (ou `VITE_SUPABASE_URL`) | runtime + build | **sim** |
| `SUPABASE_PUBLISHABLE_KEY` (ou `VITE_SUPABASE_PUBLISHABLE_KEY`) | runtime + build, client-safe | **sim** |
| `SUPABASE_PROJECT_ID` / `VITE_SUPABASE_PROJECT_ID` | ferramentas | não |
| `SUPABASE_SERVICE_ROLE_KEY` | **server-only** | não (nenhum importador hoje) |
| `CRM_EMAIL`, `CRM_SENHA` | scripts locais de leitura | não (nunca em produção) |
| `OLD_*` / `NEW_SUPABASE_*` | script de migração pontual | não |

`client.ts` aceita as duas grafias (com e sem `VITE_`), então o SSR consegue ler
a variante de runtime. **Nenhuma secret pode ir para uma variável `VITE_*`** —
tudo com esse prefixo é embutido no bundle do navegador.

## Deploy (Cloudflare Workers via Nitro)

- Build: `npm run build` (o `postbuild` roda o guard de bundle e falha se
  instrumentação de dev voltar).
- Saída: `.output/` — `public/` (assets) + `server/index.mjs` (Worker).
- Config gerada: `.output/server/wrangler.json`
  (`compatibility_date` 2026-09-02, `nodejs_compat`).
- Publicação: `npx nitro deploy --prebuilt` (ou o fluxo de Pages/Workers já
  configurado no projeto Cloudflare). **Confirmar o alvo antes de rodar.**
- Domínio: `crm.ecprojetos.com.br`.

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

1. **Código:** `git revert` do range desta branch ou redeploy do build anterior
   no Cloudflare (o Workers mantém versões anteriores publicadas).
2. **Cloudflare:** rollback pela própria versão anterior do Worker — não exige
   rebuild.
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
- [ ] Publicar com o fluxo Cloudflare do projeto
- [ ] Validar logs do Worker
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
