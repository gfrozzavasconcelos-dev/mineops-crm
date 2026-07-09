# Migração do Supabase — MineOps CRM / CRM SIMUL8 (EC Projetos)

> **Este documento é só um plano.** Nenhuma variável real foi trocada, nenhuma
> migration foi executada, nenhum schema foi alterado, nenhum dado real foi
> tocado. Ver Seção 15 ("Não executar automaticamente") para o que só deve
> acontecer com autorização manual explícita.

## 1. Objetivo da migração

Migrar o banco de dados do CRM para um novo projeto Supabase da empresa, com
**plano Pro ativo**, visando melhorar:

- estabilidade e conexão;
- performance de carregamento do Dashboard;
- performance de carregamento de dados em geral;
- performance de consultas em tabelas maiores (`contatos`, hoje ~2866 linhas
  e crescendo);
- operação geral do CRM (menos cold start, mais capacidade de conexões
  simultâneas).

Esta tarefa **prepara** a migração — mapeia dependências, documenta riscos e
define checklists. A execução real (backup, restore, troca de variáveis) é
uma etapa futura, separada, que exige autorização explícita.

## 2. Supabase atual (origem) — sem expor chaves

Hoje o projeto tem **duas gerações** de Supabase em uso simultâneo, o que já
é, em si, um risco a resolver antes de migrar para o Pro (ver Seção 12,
"Riscos principais", item 1):

| Ambiente | Projeto apontado | Como foi confirmado |
|---|---|---|
| Local (`.env.local`, usado por `npm run dev`/scripts) | Projeto "novo" migrado numa tarefa anterior (`mineops-crm`) | Contagem de ocorrências do project ref no arquivo (sem imprimir URL/chave) |
| `.env` (versionless, fora do Git) | Projeto "antigo" (pré-migração) | Idem |
| Lovable Cloud (Preview/Publish) | **Não confirmado neste ambiente** | Não há acesso a partir daqui; ver `docs/configuracao-ambiente-lovable.md` — o usuário precisa confirmar no painel do Lovable qual projeto está conectado |
| `supabase/config.toml` (link do CLI local) | Projeto "novo" (`mineops-crm`) | Corrigido numa tarefa anterior |
| `chrome-extension/` (extensão Chrome) | Projeto "novo" (`mineops-crm`), hardcoded como default | Ver Seção 4.6 |

**Para os fins desta tarefa, "origem" = o projeto Supabase que estiver
efetivamente em uso no ambiente publicado (Lovable) no momento em que a
migração para o Pro for de fato executada.** Antes de iniciar a migração real,
é obrigatório confirmar isso (checklist pré-migração, item 1).

Nenhuma URL ou chave real está reproduzida neste documento.

## 3. Novo Supabase Pro (destino) — sem expor chaves

Ainda não identificado com um project ref específico nesta tarefa — o usuário
mencionou "um novo projeto Supabase da empresa, com plano Pro ativo", mas não
passou o ref/URL. **Passo necessário antes da execução real**: confirmar
project ref, região, versão do Postgres e que o plano Pro está de fato ativo
(checklist pré-migração, itens 2–4).

## 4. Dependências encontradas no código

### 4.1 Variáveis de ambiente usadas

| Variável | Onde é lida | Como |
|---|---|---|
| `VITE_SUPABASE_URL` | `src/integrations/supabase/client.ts` (cliente, build-time) | `import.meta.env.VITE_SUPABASE_URL` |
| `SUPABASE_URL` | `client.ts` (SSR), `client.server.ts`, `auth-middleware.ts` | `process.env.SUPABASE_URL` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `client.ts` (cliente) | `import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY` |
| `SUPABASE_PUBLISHABLE_KEY` | `client.ts` (SSR), `auth-middleware.ts` | `process.env.SUPABASE_PUBLISHABLE_KEY` |
| `SUPABASE_SERVICE_ROLE_KEY` | **Só** `client.server.ts` (nunca no frontend) | `process.env.SUPABASE_SERVICE_ROLE_KEY` |
| `VITE_SUPABASE_PROJECT_ID` / `SUPABASE_PROJECT_ID` | Não lida por código do app (presente por convenção do Lovable Cloud) | — |

Desde uma correção anterior (`client.ts`), o app aceita **as duas
nomenclaturas** (com e sem prefixo `VITE_`) como fallback — ver
`docs/configuracao-ambiente-lovable.md`. Não existe `VITE_SUPABASE_ANON_KEY`/
`SUPABASE_ANON_KEY` neste projeto — a convenção usada é `PUBLISHABLE_KEY`
(chaves `sb_publishable_...`, não JWT). **Achado de inconsistência
documental**: `CLAUDE.md` (seção 5, exemplo de `.env.example`) ainda mostra
`VITE_SUPABASE_ANON_KEY` como exemplo — nome que não corresponde ao usado de
fato pelo código. Não corrigido nesta tarefa (edição de `CLAUDE.md` exige
autorização separada); só documentado aqui.

Os 6 scripts em `scripts/*.ts` (Seção 4.4) usam **só** `VITE_SUPABASE_URL` /
`VITE_SUPABASE_PUBLISHABLE_KEY`, lidas de `.env.local`/`.env` via um loader
próprio (não usam as variantes sem prefixo).

### 4.2 Cliente Supabase (`createClient`)

Usado em exatamente 3 arquivos, todos em `src/integrations/supabase/`
(gerados originalmente pelo Lovable Cloud):

- **`client.ts`** — cliente público (frontend), usa a chave publicável. Usado
  em todo `src/routes/**` via `import { supabase } from "@/integrations/supabase/client"`.
- **`client.server.ts`** — cliente administrativo (service_role), **só para
  uso server-side**, nunca importado por arquivos de rota/frontend
  (confirmado por busca no código). Bypassa RLS — cuidado redobrado na
  migração (Seção 13).
- **`auth-middleware.ts`** — middleware de autenticação Supabase (TanStack
  Start), **não usado hoje** — não há tela de login nem fluxo de sessão
  ativo no app (confirmado em tarefas de auditoria anteriores).

### 4.3 `supabase.from()` — 14 arquivos em `src/`

`src/lib/crm/fetchAll.ts`, `src/routes/index.tsx` (Dashboard),
`src/routes/empresas/index.tsx`, `src/routes/empresas/$id.tsx`,
`src/routes/contatos/index.tsx`, `src/routes/contatos/$id.tsx`,
`src/routes/interacoes.tsx`, `src/routes/tarefas.tsx`,
`src/routes/oportunidades.tsx`, `src/routes/negocios/index.tsx`,
`src/routes/negocios/$id.tsx`, `src/routes/importar.tsx`,
`src/routes/modelos.tsx`, `src/routes/configuracoes.tsx`.

Ou seja: **todas as telas principais do CRM** dependem diretamente do
Supabase (Dashboard, Empresas, Contatos, Interações, Tarefas, Oportunidades,
Negócios, Modelos, Configurações, Importar/Exportar) — não há camada de cache
de longo prazo nem espelho de dados independente do Supabase.

### 4.4 `supabase.auth` / `supabase.storage` / Edge Functions / Realtime

- `supabase.auth.getSession()` — usado só em `auth-attacher.ts` (middleware
  não efetivo hoje, sem sessão real).
- `supabase.auth.getClaims()` — usado só em `auth-middleware.ts` (middleware
  de rota não exercitado, sem fluxo de login).
- `supabase.storage` — **nenhum uso encontrado** em todo o código.
- Edge Functions — **nenhuma pasta `supabase/functions/` existe**; nenhuma
  chamada `.functions.invoke()` encontrada.
- Realtime (`supabase.channel`/`postgres_changes`) — **nenhum uso
  encontrado**.

Migração simplificada por esses três pontos: não há Storage, Functions nem
Realtime para migrar — só schema + dados + RLS.

### 4.5 Scripts locais (`scripts/*.ts`)

Todos usam **REST direto via `fetch`** (não `supabase-js`/`createClient`),
lendo `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` de `.env`/`.env.local`:

| Script | Comando npm | Função |
|---|---|---|
| `backup-supabase-data.ts` | `npm run backup:supabase` | Exporta todas as tabelas para `backups/supabase-current/<timestamp>/` (CSV + JSON, local, fora do Git) |
| `import-contatos.ts` | `npm run import:contatos` | Importa contatos de um CSV |
| `import-to-new-supabase.ts` | `npm run migrate:new-supabase` | Script usado na migração anterior (backup antigo → projeto novo); tem guarda de segurança `OLD_PROJECT_REF` que aborta se resolver para o projeto errado |
| `update-contact-status-from-csv.ts` | `npm run update:contact-status` | Atualiza status de contatos via CSV (com modo dry-run) |
| `normalize-status-abordagem.ts` | `npm run normalize:status` | Normaliza valores antigos de status |
| `normalize-etapa-oportunidades.ts` | `npm run normalize:etapa` | Normaliza valores antigos de etapa de oportunidade |

Todos são candidatos a reaproveitamento na migração para o Pro — em especial
`backup-supabase-data.ts` (para o backup pré-migração) e o padrão de
`import-to-new-supabase.ts` (script de importação com guarda de projeto e
tratamento de coluna gerada, ver Seção 9).

### 4.6 Extensão Chrome (`chrome-extension/`)

A extensão criada numa tarefa anterior tem **duas dependências hardcoded** do
project atual, que precisarão de atualização manual na migração (não são
lidas de `.env` — é uma extensão de navegador, sem acesso a arquivos do
projeto):

- `chrome-extension/manifest.json` → `host_permissions` inclui o host do
  Supabase atual explicitamente (Manifest V3 só permite fetch para hosts
  declarados aqui — **sem atualizar isso, a extensão não conseguirá falar com
  o Supabase novo**).
- `chrome-extension/background.js` → `DEFAULT_SUPABASE_URL` hardcoded como
  valor padrão (a chave em si vem de `chrome.storage.local`, configurada pelo
  usuário em `options.html` — essa parte não precisa mudar no código, só cada
  usuário reconfigurar a chave manualmente após a migração).
- `chrome-extension/options.html`/`options.js` e `README.md` também citam o
  host atual como texto/placeholder (só documentação/UX, sem efeito
  funcional).

Ver Seção 14 para os cuidados específicos da extensão na migração.

## 5. Arquivos que precisarão ser revisados na troca de Supabase

- `src/integrations/supabase/client.ts` — só se os NOMES das variáveis
  mudarem; se só o valor mudar, não precisa editar código.
- `.env` / `.env.local` (fora do Git) — trocar valores manualmente, nunca via
  commit.
- `chrome-extension/manifest.json` — `host_permissions` (novo host).
- `chrome-extension/background.js` — `DEFAULT_SUPABASE_URL`.
- `chrome-extension/options.html` — placeholder do campo de URL.
- `supabase/config.toml` — `project_id` (para o CLI local apontar para o
  projeto certo).
- Documentação: `docs/configuracao-ambiente-lovable.md`,
  `docs/plano-migracao-supabase.md`, `docs/supabase-schema-inferido.md`,
  `chrome-extension/README.md` — atualizar referências ao projeto após a
  migração real (não nesta tarefa).
- Configuração no painel do **Lovable Cloud** (fora do repositório) — é lá
  que Preview/Publish realmente resolvem a conexão.

## 6. O que existe hoje no banco (schema, RLS, scripts)

Levantado a partir de `supabase/migrations/*.sql` (fonte mais confiável) e
`src/integrations/supabase/types.ts` — ver detalhamento completo em
`docs/lista-tabelas-colunas-supabase.md`.

- **Tabelas (10)**: `empresas`, `contatos`, `responsaveis`, `interacoes`,
  `tarefas`, `oportunidades`, `negocios`, `negocios_contatos`,
  `modelos_mensagem`, `config_listas`.
- **Migrations versionadas (6)**: schema base, `negocios`/`negocios_contatos`,
  `contatos.canais_conversa`, 3 migrations de índices (`indices_adicionais`,
  `indices_performance`, `indice_primeira_abordagem`) — todas em
  `supabase/migrations/`.
- **RLS**: habilitada em todas as 10 tabelas, **com policy totalmente aberta**
  (`FOR ALL USING (true) WITH CHECK (true)`) em cada uma — documentado em
  detalhe (com plano de fechamento em fases) em `docs/plano-rls-crm-simul8.md`.
- **Functions SQL**: 1 — `update_updated_at_column()` (trigger helper
  genérico).
- **Triggers**: 8 — um `BEFORE UPDATE` por tabela que tem `updated_at`
  (`empresas`, `contatos`, `interacoes`, `tarefas`, `oportunidades`,
  `responsaveis`, `modelos_mensagem`, `negocios`). `config_listas` e
  `negocios_contatos` não têm `updated_at`/trigger (por design).
- **Views**: nenhuma.
- **Enums**: nenhum — todos os campos de status/prioridade/etapa são `TEXT`
  simples com valores controlados no código (`src/lib/crm/*.ts`), não `ENUM`
  do Postgres.
- **Storage buckets**: nenhum.
- **Autenticação**: Supabase Auth não está em uso (sem tela de login); só
  scaffolding gerado pelo Lovable, não exercitado.
- **Realtime**: não usado.
- **Seed/dado fictício embutido em migration**: a migration
  `20260707120000_negocios.sql` insere 1 negócio fictício de exemplo
  (`"SIMUL8 - Piloto CBMM (fictício)"`) condicionado a `NOT EXISTS` — não é
  destrutivo, mas é dado de exemplo, não real.
- **Scripts locais de importação/exportação/manutenção**: 6, listados na
  Seção 4.5.

## 7. Riscos principais

1. **Ambiguidade sobre qual Supabase está em produção hoje** (Seção 2) — a
   migração para o Pro não pode começar sem resolver isso primeiro; migrar a
   partir do projeto errado (ex.: o antigo, se o Lovable ainda estiver nele)
   geraria uma cópia desatualizada.
2. **RLS totalmente aberta** — se o novo projeto Pro for criado replicando a
   mesma policy `USING (true)`, o risco de segurança é o mesmo de hoje,
   apenas transportado. Fechar RLS é um projeto à parte (`docs/plano-rls-crm-simul8.md`), não algo a fazer durante esta migração — mas vale decidir
   conscientemente se replica a policy aberta ou aproveita a migração para já
   avançar uma fase (decisão do usuário, não desta tarefa).
3. **`.env` local com o projeto errado** — já documentado
   (`docs/configuracao-ambiente-lovable.md`) que `.env` (não versionado)
   ainda referenciava o projeto antigo em alguma tarefa anterior; antes de
   migrar, confirmar que ninguém está testando contra a origem errada.
4. **Extensão Chrome com host hardcoded** — sem atualizar
   `chrome-extension/manifest.json`, a extensão simplesmente não vai
   conseguir fazer nenhuma requisição ao Supabase novo (Manifest V3 bloqueia
   silenciosamente por `host_permissions`, retornando erro de rede).
5. **Coluna gerada `nome_normalizado`** — `empresas.nome_normalizado` é
   `GENERATED ALWAYS AS (...) STORED`; um `INSERT`/import que tente escrever
   nessa coluna diretamente falha (já foi um bug real na migração anterior,
   corrigido em `import-to-new-supabase.ts` removendo a coluna antes de
   gravar — reaproveitar essa correção, não repetir o bug).
6. **`data_primeira_abordagem`/`proximo_followup` são `DATE`, não
   `TIMESTAMPTZ`** — atenção a fuso horário se o backup/restore usar
   ferramentas que assumem timestamp completo.
7. **Dependência de 3 índices únicos** (`empresas_nome_normalizado_uniq`,
   `contatos_linkedin_uniq`, `contatos_nome_empresa_uniq`,
   `config_listas_tipo_valor_uniq`, `negocios_contatos_uniq`) — um
   backup/restore que não preserve esses índices únicos pode permitir
   duplicidade que hoje é bloqueada pelo banco.
8. **`chrome-extension` depende de colunas que nem existem ainda**
   (`linkedin_normalizado`, `empresa` texto solto em `contatos`) — ver
   `chrome-extension/README.md` seção 8. Isso é independente desta migração,
   mas relevante para não confundir as duas pendências.

## 8. Cuidados com performance (achados já documentados, não corrigidos aqui)

Detalhamento completo em `docs/diagnostico-performance-arquitetura-crm.md` —
resumo do que é relevante para a decisão de migrar para o Pro:

- **Dashboard, Empresas e outras telas buscam a tabela `contatos` inteira**
  (hoje ~2866 linhas) para calcular contagens no navegador, em vez de pedir
  agregados prontos ao Postgres — isso significa que o Pro plan por si só
  (mais CPU/conexões) ajuda, mas não resolve a causa raiz; o volume de dados
  trafegado por carregamento continua o mesmo.
- `src/lib/crm/fetchAll.ts` pagina tabelas grandes em lotes de 1000 — já
  paralelizado numa correção anterior (era sequencial), mas ainda é uma busca
  completa da tabela.
- Índices já existem para os principais filtros (`status`, `prioridade`,
  `empresa_id`, `responsavel_id`, etc. — ver `docs/diagnostico-performance-arquitetura-crm.md` Seção 6) — **mas não há confirmação de que essas
  migrations de índice foram de fato aplicadas ao banco que está em produção
  hoje** (mesmo risco da Seção 7, item 1). Ao migrar para o Pro, aplicar
  **todas** as migrations do zero, na ordem, garante que os índices existam
  desde o primeiro dia no projeto novo.
- Nenhuma refatoração de query foi feita nesta tarefa — só documentado, como
  pedido.

## 9. Cuidados com RLS e autenticação

- **Não alterar RLS nesta tarefa** (cumprido — nenhuma policy foi tocada).
- Ao criar o schema no projeto Pro, as migrations existentes já recriam a
  mesma policy aberta em cada tabela — isso é uma decisão consciente herdada,
  não um esquecimento; se quiser mudar isso, é uma decisão de produto
  separada (ver `docs/plano-rls-crm-simul8.md`).
- **Não alterar autenticação nesta tarefa** (cumprido) — `client.server.ts`
  (service_role) só deve ser usado em scripts/servidor, nunca no
  frontend/extensão. Confirmar isso novamente depois da migração (grep por
  `client.server` em `src/routes/**` deve continuar vazio).
- Se o projeto Pro tiver alguma configuração de segurança adicional (ex.:
  restrição de IP, SSL enforcement mais estrito), validar que os scripts
  locais e o Lovable Cloud conseguem conectar antes de finalizar a virada.

## 10. Checklist pré-migração

- [ ] 1. Confirmar projeto Supabase de origem (qual projeto está realmente em
      produção — Lovable Preview/Publish, não só o `.env` local).
- [ ] 2. Confirmar projeto Supabase de destino (project ref, região, versão
      do Postgres).
- [ ] 3. Confirmar que o destino está no plano Pro (painel de billing do
      Supabase).
- [ ] 4. Confirmar acesso administrativo ao projeto destino (login,
      permissão de Owner/Admin, MFA se aplicável).
- [ ] 5. Exportar schema do banco atual (`pg_dump --schema-only` ou
      equivalente administrativo — o `backup-supabase-data.ts` atual só
      exporta dados via REST, não o schema completo).
- [ ] 6. Exportar dados do banco atual (`npm run backup:supabase`, ou
      `pg_dump` completo se houver acesso administrativo).
- [ ] 7. Exportar policies/RLS (script SQL de introspecção ou `pg_dump`
      incluindo `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` e `CREATE
      POLICY`).
- [ ] 8. Exportar functions, triggers, views e enums (neste projeto: 1
      function, 8 triggers, 0 views, 0 enums — confirmar que nada novo foi
      adicionado desde este levantamento).
- [ ] 9. Verificar Storage buckets (neste projeto: nenhum encontrado —
      confirmar que continua assim antes de migrar).
- [ ] 10. Verificar Auth, se usado (neste projeto: não usado — confirmar que
      nenhuma tela de login foi adicionada desde este levantamento).
- [ ] 11. Verificar Edge Functions, se usadas (neste projeto: nenhuma).
- [ ] 12. Verificar variáveis em Lovable/ambiente de deploy (painel do
      Lovable Cloud — ver `docs/configuracao-ambiente-lovable.md`).
- [ ] 13. Verificar variáveis locais (`.env`, `.env.local` — nunca commitar).
- [ ] 14. Verificar extensão Chrome (`chrome-extension/manifest.json`
      `host_permissions`, `background.js` `DEFAULT_SUPABASE_URL`).
- [ ] 15. Planejar janela de troca (horário de menor uso comercial, avisar
      time comercial).
- [ ] 16. Definir plano de rollback (ver Seção 13) e confirmar que está
      testável antes de iniciar.

## 11. Checklist de backup

- [ ] Rodar `npm run backup:supabase` contra o projeto de origem confirmado
      (Seção 10, item 1) e guardar o resultado fora do Git
      (`backups/supabase-current/<timestamp>/`, já gitignored).
- [ ] Confirmar que o backup cobre as 10 tabelas e bate em contagem de linhas
      com o que aparece no Dashboard/Table Editor do Supabase.
- [ ] Se houver acesso administrativo, complementar com um backup nativo do
      Supabase (`pg_dump` completo ou o backup gerenciado do painel) — o
      script atual só exporta o que a API REST com a chave configurada
      permite, não é um backup binário completo.
- [ ] Guardar uma cópia do schema (migrations em `supabase/migrations/` já
      são a fonte versionada — conferir que estão 100% sincronizadas com o
      banco real antes de migrar, não só com a intenção).
- [ ] Confirmar que nenhum arquivo de backup foi commitado (checar
      `.gitignore` cobre `backups/`).

## 12. Checklist de restauração

- [ ] Criar o schema no projeto Pro aplicando as 6 migrations, na ordem, do
      zero (`supabase/migrations/*.sql`).
- [ ] Importar os dados do backup preservando os `id` originais (mesmo padrão
      já usado em `scripts/import-to-new-supabase.ts`), removendo antes
      qualquer coluna gerada (`empresas.nome_normalizado`) do payload.
- [ ] Confirmar 0 relacionamentos quebrados após a importação
      (`contatos.empresa_id`, `tarefas.empresa_id`/`contato_id`, etc. sempre
      apontando para um registro existente).
- [ ] Confirmar que os índices únicos (Seção 7, item 7) foram recriados e
      estão de fato bloqueando duplicidade (testar com um insert duplicado
      de teste, não com dado real).
- [ ] Confirmar que a distribuição de `status`/`prioridade`/`etapa` no
      projeto novo bate exatamente com o backup de origem.
- [ ] Rodar `npm run backup:supabase` de novo, agora contra o projeto novo,
      para ter uma segunda cópia de confirmação pós-restauração.

## 13. Checklist de validação técnica

- [ ] `npm run build` passa.
- [ ] `npx tsc --noEmit` sem erros.
- [ ] `npm run lint` sem novos problemas (fora do ruído de CRLF já conhecido).
- [ ] App local (`npm run dev`) conecta no projeto novo sem erro de "Missing
      Supabase environment variable(s)".
- [ ] Console do navegador confirma o host certo (`[Supabase] Host
      conectado: ...`, de `src/lib/supabase-env-check.ts`).
- [ ] Scripts locais (`scripts/*.ts`) rodados em modo dry-run/leitura contra
      o projeto novo, sem erro de autenticação/RLS.

## 14. Checklist de validação funcional

- [ ] 1. Login, se existir (hoje não existe — confirmar que continua assim,
      não que "quebrou o login").
- [ ] 2. Dashboard carrega corretamente.
- [ ] 3. Cards do Dashboard batem com as páginas filtradas (ex.: "Convites
      enviados" no Dashboard bate com o filtro correspondente em Contatos).
- [ ] 4. Empresas carrega corretamente.
- [ ] 5. Contatos carrega corretamente.
- [ ] 6. Paginação server-side em Contatos funciona.
- [ ] 7. Filtros de Contatos funcionam.
- [ ] 8. Edição inline em Contatos funciona.
- [ ] 9. Página individual de Contato funciona.
- [ ] 10. Página individual de Empresa funciona.
- [ ] 11. Indicadores de contatos por empresa funcionam (situação, contagens).
- [ ] 12. Oportunidades (Kanban) funciona.
- [ ] 13. Negócios/Propostas funciona.
- [ ] 14. Interações funciona.
- [ ] 15. Tarefas funciona.
- [ ] 16. Importação/exportação funciona (preview/dry-run de importação,
      exportação de CSV).
- [ ] 17. Modelos de mensagem funcionam.
- [ ] 18. Extensão Chrome consulta e atualiza contatos (depois de atualizar
      `host_permissions`/`DEFAULT_SUPABASE_URL` e reconfigurar a chave em
      `options.html`).
- [ ] 19. Build funciona.
- [ ] 20. Deploy (Lovable Publish) funciona.

## 15. Plano de rollback

1. Manter as variáveis antigas (`VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` do projeto de origem) salvas fora do repositório (gestor de senhas, não
   `.env` commitado) antes de trocar qualquer coisa.
2. **Não apagar o Supabase antigo** — mantê-lo intacto e acessível até a
   validação completa do novo estar assinada/aprovada.
3. **Não alterar dados no projeto antigo durante a validação** — nenhuma
   escrita de teste deve ir para o projeto de origem depois que o corte
   começar.
4. Se o novo Supabase falhar, restaurar `VITE_SUPABASE_URL` e
   `VITE_SUPABASE_PUBLISHABLE_KEY` (e as variantes sem prefixo, se
   configuradas) antigas no ambiente (local e Lovable Cloud).
5. Rebuildar/redeployar apontando para o Supabase antigo.
6. Validar Dashboard, Empresas e Contatos depois do rollback (mínimo — ideal
   rodar a checklist completa da Seção 14 de novo).

## 16. Cuidados com a extensão Chrome na migração

- Atualizar `chrome-extension/manifest.json` (`host_permissions`) para
  incluir o host do projeto Pro **antes** de qualquer usuário tentar usar a
  extensão contra o banco novo — sem isso, toda requisição falha
  silenciosamente por permissão de host.
- Atualizar `DEFAULT_SUPABASE_URL` em `chrome-extension/background.js`.
- Cada usuário da extensão precisa reconfigurar manualmente a chave em
  `options.html` (a chave vive em `chrome.storage.local`, por perfil de
  navegador — não há como atualizar isso centralmente).
- Reaplicar o SQL documentado em `chrome-extension/README.md` (colunas
  `linkedin_normalizado` e `empresa` em `contatos`) no projeto Pro, se a
  extensão for usada — essa pendência é independente da migração, mas fácil
  de esquecer se as duas ficarem juntas na mesma janela de trabalho.

## 17. Passos recomendados para a próxima etapa

1. Confirmar com o usuário: qual é exatamente o projeto Supabase de destino
   (ref/URL), e confirmar acesso administrativo a ele.
2. Confirmar, de uma vez por todas, qual Supabase está em produção hoje no
   Lovable (resolvendo a ambiguidade da Seção 2) — não migrar "no escuro".
3. Rodar a checklist de backup (Seção 11) contra a origem confirmada.
4. Aplicar as 6 migrations no destino, do zero, em uma janela de teste (não
   produção ainda).
5. Rodar a checklist de restauração (Seção 12) nesse ambiente de teste.
6. Rodar a checklist de validação técnica e funcional completas (Seções 13 e
   14) contra o ambiente de teste, com dados restaurados.
7. Só depois de validado, planejar a janela de corte real (troca de
   variáveis em produção), com o plano de rollback (Seção 15) pronto.
8. Depois do corte, atualizar a extensão Chrome (Seção 16) e reconfigurar
   cada instalação.
9. Considerar, como tarefa separada e futura (não parte desta migração),
   revisar as otimizações de performance já documentadas em
   `docs/diagnostico-performance-arquitetura-crm.md` — o Pro plan melhora
   capacidade, mas não substitui as correções de arquitetura de query já
   identificadas.

## 18. Não executar automaticamente

Os itens abaixo **nunca** devem ser feitos por automação/IA sem autorização
manual explícita, mensagem por mensagem, mesmo em tarefas futuras desta
mesma migração:

- Rodar `npm run backup:supabase` contra qualquer projeto sem confirmação
  explícita de qual é o projeto de origem.
- Aplicar migrations (`supabase db push` ou equivalente) no projeto Pro.
- Rodar `npm run migrate:new-supabase` (ou script equivalente) para importar
  dados.
- Trocar `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` (ou as variantes
  sem prefixo) em `.env`, `.env.local` ou no painel do Lovable Cloud.
- Editar `chrome-extension/manifest.json`/`background.js` para apontar para o
  projeto novo.
- Apagar, pausar ou alterar qualquer configuração do Supabase de origem.
- Alterar RLS, policies ou autenticação em qualquer um dos dois projetos.
- Publicar (Lovable Publish) uma versão apontando para o projeto novo.

Todos esses itens exigem uma instrução explícita e específica do usuário,
tarefa por tarefa — não uma autorização genérica antecipada.
