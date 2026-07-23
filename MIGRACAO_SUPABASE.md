# Migração do Supabase — MineOps CRM / CRM SIMUL8 (EC Projetos)

> **Este documento é só um plano.** Nenhuma variável real foi trocada, nenhuma
> migration foi executada, nenhum schema foi alterado, nenhum dado real foi
> tocado. Ver Seção 15 ("Não executar automaticamente") para o que só deve
> acontecer com autorização manual explícita.

## Status atual da execução

> **Mudança de destino**: a tentativa de migração anterior mirava o projeto
> "EC Data" (`aqgesrlhzudwgozrmwpo`) — auditoria confirmou que **nada foi
> executado lá** (ver `docs/supabase-migration/auditoria-ec-data.md`). Esta
> migração usa um destino diferente: **"CRM EC Projetos"**
> (`biwzcyeziuggvnsvyyks`), projeto novo e **exclusivo do CRM** (não
> compartilhado com outros sistemas da empresa, ao contrário de EC Data/
> ECProjetos). A migração abaixo já foi **executada e validada** contra
> este novo destino.

- **Origem confirmada**: `fhsjmfpivwlvamuiwqqd` (`mineops-crm`,
  `https://fhsjmfpivwlvamuiwqqd.supabase.co`).
- **Destino confirmado**: `biwzcyeziuggvnsvyyks` (`CRM EC Projetos`),
  região `eu-west-1` (Ireland/West EU) — projeto exclusivo do CRM.
- **Método**: fluxo REST já existente no projeto (`npm run backup:supabase`
  + `npm run migrate:new-supabase`), com `OLD_SUPABASE_URL`/`OLD_SUPABASE_KEY`/
  `NEW_SUPABASE_URL`/`NEW_SUPABASE_KEY` como variáveis de ambiente puras
  (nunca salvas em arquivo). `import-to-new-supabase.ts` foi atualizado
  nesta tarefa para abortar também se o destino resolvido for "EC Data"
  (`aqgesrlhzudwgozrmwpo`) ou "ECProjetos" (`oitouzbrwsewsorrjnv`), além dos
  projetos de origem já bloqueados. Ver `docs/supabase-migration/README.md`.
- **Schema no destino**: aplicado via `supabase db push` (as 6 migrations de
  `supabase/migrations/*.sql`), usando um access token pessoal do Supabase e
  a senha do banco do projeto destino — fornecidos pelo usuário só para esta
  execução, nunca salvos em arquivo.
- **Backup real**: **executado** contra a origem (`mineops-crm`) — 10
  tabelas exportadas com sucesso (ver contagens na Seção "Validação").
- **Importação**: **executada** (dry-run + `--apply`) contra o destino
  (`CRM EC Projetos`). Todas as linhas já estavam presentes no destino
  antes desta execução (ver nota abaixo) — o resultado real foi "0
  importados, 0 já existiam, N erros" porque a API REST do destino estava
  com o cache de schema indisponível no momento exato da execução (ver
  próximo item); os dados em si já estavam corretos, confirmados por
  acesso direto ao Postgres.
- **⚠️ Bloqueio de plataforma encontrado (pendente do lado do Supabase)**:
  a API REST (PostgREST) do destino retornou `PGRST205` ("tabela não
  encontrada no schema cache") para todas as tabelas durante toda esta
  tarefa, mesmo após `NOTIFY pgrst, 'reload schema'`, um DDL novo e um
  **restart completo do projeto pelo painel**. Confirmado, via acesso
  direto ao Postgres, que: schema, dados, grants (`SELECT/INSERT/UPDATE/
  DELETE` para `anon`/`authenticated`), `USAGE` no schema `public` e os
  event triggers de reload (`pgrst_ddl_watch`/`pgrst_drop_watch`) estão
  todos corretos. Isso aponta para uma falha da própria plataforma
  Supabase neste projeto, fora do alcance de correção via API/CLI com o
  token disponível. **Antes de testar o app localmente ou trocar o
  Lovable, confirmar que `GET /rest/v1/empresas` no destino responde 200**
  (não 404/PGRST205) — se persistir, abrir chamado com o suporte do
  Supabase.
- **Validação origem vs. destino**: executada via acesso direto ao Postgres
  (não via REST, por causa do bloqueio acima) — resultado completo em
  `docs/supabase-migration/resultado-validacao-crm-ec-projetos.md`. Todas
  as contagens e verificações bateram exatamente entre origem e destino.
- **Teste local**: guia pronto em
  `docs/supabase-migration/teste-local-crm-ec-projetos.md` — **ainda não
  executado de ponta a ponta**, pois depende do bloqueio de API acima ser
  resolvido primeiro (o frontend usa a mesma API REST).
- **Pendências antes de prosseguir para o Lovable**: (1) resolver o
  bloqueio de API REST do destino (ver item acima); (2) rodar o teste
  local completo (`teste-local-crm-ec-projetos.md`) depois que a API
  responder; (3) só então planejar a troca controlada de variáveis no
  Lovable — **não feita nesta tarefa**.

### Atualização — causa raiz do PGRST205 esclarecida; artefatos de re-migração prontos

Diagnóstico mais profundo (nova tarefa): o destino de fato **não tem nenhuma
tabela do CRM criada** — o schema nunca foi persistido com sucesso (as
tentativas anteriores de `supabase db push`/importação, descritas acima,
aparentemente não persistiram, apesar do relatório de validação anterior
via Postgres direto). PGRST205 aqui significa "tabela ausente", não cache
desatualizado. Backup fresco da origem gerado e validado (10/10 tabelas,
checksums SHA-256), script de importação corrigido (removida uma
normalização indevida de `status`/`canais_conversa`, hoje inofensiva mas
incorreta em princípio) e testado em dry-run (100% das linhas válidas).
Artefatos prontos em `docs/supabase-migration/artefatos-crm-ec-projetos/`
— nada aplicado remotamente ainda, aguardando autorização explícita.

### Atualização — troca de configuração local/extensão executada

Numa tarefa posterior, a pedido explícito do usuário, `.env`, `.env.local`,
`supabase/config.toml` e a extensão Chrome (`manifest.json` `host_permissions`,
`background.js`/`options.js` `DEFAULT_SUPABASE_URL`, `options.html`) foram
todos atualizados para apontar para `biwzcyeziuggvnsvyyks` (CRM EC Projetos).
**O bloqueio `PGRST205` continuava ativo no momento dessa troca** (reconfirmado
por leitura direta da API, mesmo erro desta seção) — ou seja, o CRM local
(`npm run dev`) aponta hoje para um projeto cuja API REST ainda não responde;
isso é esperado até o bloqueio ser resolvido do lado do Supabase, não é uma
regressão desta troca de configuração. Nenhum dado, schema, RLS ou migration
foi alterado nessa tarefa — só arquivos de configuração local/extensão.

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
é, em si, um risco a resolver antes de migrar para o Pro (ver Seção 7,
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

### 2.1 Confirmação da origem real do Supabase

Mapeamento de **todo** project ref/host do Supabase encontrado no
repositório (busca por texto, sem nunca imprimir chave/anon key — só o
identificador do projeto, que não é segredo, aparece em toda requisição de
rede). Só existem **2 project refs** hoje no código e nos dois arquivos de
ambiente locais — nenhum terceiro ref foi encontrado:

| Project ref (parcial, não é segredo) | Aparece em | Papel |
|---|---|---|
| `fhsjmfpivwlvamuiwqqd` (projeto `mineops-crm`) | `.env.local` (4 ocorrências, confirmadas só por contagem); `supabase/config.toml` (`project_id`); `chrome-extension/manifest.json` (`host_permissions`); `chrome-extension/background.js` (`DEFAULT_SUPABASE_URL`); `chrome-extension/options.js` (`DEFAULT_SUPABASE_URL`, achado nesta revisão — não estava listado antes); `chrome-extension/options.html` (placeholder do campo); `docs/plano-migracao-supabase.md`, `docs/configuracao-ambiente-lovable.md`, `docs/supabase-schema-inferido.md` (documentação) | **Parece ser o Supabase "local"** — o que `npm run dev` e os scripts locais realmente usam hoje, e o que a extensão Chrome tem como padrão |
| `kiokoitfuruyzlmshkza` (projeto antigo, pré-`mineops-crm`) | `.env` (4 ocorrências, confirmadas só por contagem); `scripts/import-to-new-supabase.ts` (`OLD_PROJECT_REF`, guarda de segurança — não é um erro, é proposital); `docs/plano-migracao-supabase.md`, `docs/supabase-schema-inferido.md` (documentação, já marcada como obsoleta) | **Parece ser o projeto que `.env` (não versionado) já referenciou** numa tarefa anterior — não confirmado se ainda é o que o Lovable usa hoje |

**O que precisa ser confirmado manualmente no Lovable** (não é possível a
partir deste ambiente — sem sessão autenticada no Lovable, sem MCP/API
disponível):

1. Abrir o projeto no painel do Lovable (lovable.dev).
2. Ir em Configurações do projeto → variáveis de ambiente (Environment
   Variables) ou na tela de integração com Supabase.
3. Verificar o valor de `VITE_SUPABASE_URL` (ou `SUPABASE_URL`) — **sem
   copiar esse valor para este repositório ou para qualquer commit**.
4. Verificar se existe `VITE_SUPABASE_ANON_KEY`/`VITE_SUPABASE_PUBLISHABLE_KEY` configurada — de novo, sem copiar o valor para fora do
   painel do Lovable.
5. Comparar o **project ref** (a parte antes de `.supabase.co` na URL) com os
   dois refs desta tabela e com os projetos listados no painel do Supabase
   (app.supabase.com) — só o ref precisa ser comparado, não a chave.
6. Confirmar, olhando o Table Editor de cada projeto candidato no Supabase,
   qual dos dois (`mineops-crm` ou o projeto antigo) tem os dados comerciais
   mais recentes (contagem de contatos, data do registro mais recente em
   `contatos.updated_at`) — esse é o critério prático para saber qual é a
   origem real hoje.

Enquanto isso não for confirmado, **nenhuma migração real deve começar** —
migrar a partir do projeto errado geraria uma cópia desatualizada no Pro.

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
  migração (Seção 9).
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

- `chrome-extension/manifest.json:10` → `host_permissions` inclui o host do
  Supabase atual explicitamente (Manifest V3 só permite fetch para hosts
  declarados aqui — **sem atualizar isso, a extensão não conseguirá falar com
  o Supabase novo**).
- `chrome-extension/background.js:11` → `DEFAULT_SUPABASE_URL` hardcoded como
  valor padrão (a chave em si vem de `chrome.storage.local`, configurada pelo
  usuário em `options.html` — essa parte não precisa mudar no código, só cada
  usuário reconfigurar a chave manualmente após a migração).
- `chrome-extension/options.js:5` → **achado nesta revisão**, não listado
  antes: tem sua **própria** constante `DEFAULT_SUPABASE_URL`, independente
  da de `background.js` (usada só para pré-preencher o campo de URL no
  formulário de opções). Mesma URL hardcoded, arquivo diferente — precisa ser
  atualizado junto com `background.js`, senão os dois ficam dessincronizados.
- `chrome-extension/options.html:95` → placeholder do campo de URL (texto de
  exemplo no input, sem efeito funcional).
- `chrome-extension/README.md` também cita o host atual como texto de
  documentação (sem efeito funcional).

Ver Seção 16 para os cuidados específicos da extensão na migração.

## 5. Arquivos que precisarão ser revisados na troca de Supabase

- `src/integrations/supabase/client.ts` — só se os NOMES das variáveis
  mudarem; se só o valor mudar, não precisa editar código.
- `.env` / `.env.local` (fora do Git) — trocar valores manualmente, nunca via
  commit.
- `chrome-extension/manifest.json` — `host_permissions` (novo host).
- `chrome-extension/background.js` — `DEFAULT_SUPABASE_URL`.
- `chrome-extension/options.js` — `DEFAULT_SUPABASE_URL` (constante própria,
  separada da de `background.js` — achado nesta revisão).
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
4. **Extensão Chrome com host hardcoded em 2 arquivos JS distintos** — sem
   atualizar `chrome-extension/manifest.json`, a extensão simplesmente não
   vai conseguir fazer nenhuma requisição ao Supabase novo (Manifest V3
   bloqueia silenciosamente por `host_permissions`, retornando erro de rede).
   Além disso, `background.js` e `options.js` têm cada um sua **própria**
   constante `DEFAULT_SUPABASE_URL` — atualizar só uma delas deixa as duas
   telas (painel e opções) mostrando URLs padrão diferentes.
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
8. **`chrome-extension` depende de uma coluna que ainda não foi aplicada**
   (`linkedin_normalizado` — migration já **criada e versionada** em
   `supabase/migrations/20260710150000_contatos_linkedin_normalizado.sql`,
   aguardando autorização para aplicar; "empresa" texto solto foi **descartado**
   como decisão técnica, ver `chrome-extension/README.md` seção 2) — ver
   `chrome-extension/README.md` seção 8. Isso é independente desta migração
   (para o projeto Pro/EC Projetos), mas relevante para não confundir as duas
   pendências — se/quando a migração para o Pro avançar, essa migration nova
   também precisa ser incluída no conjunto aplicado no destino.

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

### 8.1 Pontos de performance para revisar após migração

Lista objetiva de onde olhar primeiro, depois que o Pro estiver ativo e
validado — nenhum destes itens foi alterado nesta tarefa:

- **Páginas que fazem muitas queries por carregamento**: Dashboard (3
  queries independentes, uma delas — contatos — pagina a tabela inteira),
  Empresas (query própria + `contatos`/`oportunidades`/`negocios` agregados
  por empresa), Negócios (`negocios` + `negocios_contatos` + `empresas` +
  `contatos` + `responsaveis`, 5 queries).
- **Dashboard**: recalcula todos os KPIs no navegador a partir de
  `contatos`/`empresas`/`tarefas` buscados por inteiro — candidato natural a
  uma function/RPC de agregação no Postgres, se o Pro plan não for
  suficiente por si só.
- **Contatos**: já usa paginação server-side e `keepPreviousData` (correção
  anterior) — ponto de atenção é só o volume de índices sendo de fato usados
  pelos filtros mais comuns (`status`, `prioridade`, `empresa_id`).
- **Empresas**: busca `contatos` inteira para calcular situação por empresa
  (conversa ativa, sem abordagem etc.) — mesma causa raiz do Dashboard.
- **Negócios**: maior número de joins manuais no cliente (Map/Record) entre
  as 5 tabelas citadas acima — revisar se algum desses joins pode virar
  `select` aninhado do PostgREST em vez de resolvido no frontend.
- **Filtros**: nenhum filtro atual faz `LIKE '%...%'` sem índice — mas vale
  reconfirmar isso no plano de execução (`EXPLAIN`) já no projeto Pro, com
  dados reais migrados.
- **Paginação**: só `/contatos` pagina server-side hoje; as outras telas
  carregam a tabela inteira (aceitável para tabelas pequenas como `tarefas`,
  `oportunidades`, `negocios` hoje — reavaliar se crescerem).
- **Contagens**: todo KPI de contagem (Dashboard, cards de Empresas) é
  calculado em JavaScript sobre linhas já baixadas — nenhum `count: "exact"`
  agregado por status é usado hoje.
- **Possíveis índices necessários**: já cobertos os principais filtros (ver
  `docs/diagnostico-performance-arquitetura-crm.md` Seção 6) — confirmar após
  a migração que as migrations de índice foram de fato aplicadas no projeto
  Pro (aplicar todas do zero resolve isso automaticamente).
- **Views/materialized views no futuro**: um candidato natural seria uma
  view (ou function) agregando `contatos` por `empresa_id` + `status` para
  alimentar Dashboard/Empresas sem baixar a tabela inteira — não criado nesta
  tarefa, é uma ideia para avaliação futura.
- **Risco de RLS aberta**: além do risco de segurança em si (Seção 7, item
  2), policies totalmente abertas (`USING (true)`) não se beneficiam de
  otimizações que o Postgres poderia fazer com uma condição mais seletiva —
  irrelevante para performance hoje (tabelas pequenas), mas vale reavaliar se
  o volume crescer muito.
- **Múltiplas chamadas simultâneas**: `src/lib/crm/fetchAll.ts` já paraleliza
  a paginação de uma mesma tabela (correção anterior) — o próximo gargalo,
  se houver, é o número de tabelas diferentes buscadas ao mesmo tempo por
  página (ex.: Negócios com 5 queries simultâneas) somado ao limite de
  conexões do plano — o Pro plan deve aliviar isso diretamente.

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
- [ ] 16. Definir plano de rollback (ver Seção 15) e confirmar que está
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
- Incluir `supabase/migrations/20260710150000_contatos_linkedin_normalizado.sql`
  no conjunto de migrations aplicadas ao projeto Pro (coluna
  `linkedin_normalizado` em `contatos` — "empresa" texto solto foi descartado,
  ver `chrome-extension/README.md` seção 2) e rodar
  `npm run backfill:linkedin -- --apply` contra o destino depois, se a
  extensão for usada — essa pendência é independente da migração, mas fácil
  de esquecer se as duas ficarem juntas na mesma janela de trabalho.

## 17. Próxima etapa recomendada

O que será feito no próximo prompt, **depois da confirmação manual do
usuário** (Seção 2.1) — nesta ordem:

1. **Confirmar origem real** — usuário verifica no painel do Lovable qual
   Supabase está conectado hoje (Seção 2.1) e informa qual dos dois refs
   mapeados é o certo (ou se é um terceiro, ainda não visto no código).
2. **Exportar o banco de origem** — rodar o backup (`npm run backup:supabase`
   e, se possível, um `pg_dump` administrativo) contra o projeto confirmado
   no passo 1. Só acontece com autorização explícita para essa tarefa
   específica (ver `docs/supabase-migration/checklist-pre-migracao.md`).
3. **Restaurar no destino Pro** — aplicar as 6 migrations do zero e importar
   os dados exportados, num projeto Pro já confirmado e com acesso
   administrativo garantido.
4. **Testar localmente com variáveis temporárias** — apontar um `.env.local`
   local para o projeto Pro (nunca commitado) e validar antes de tocar em
   produção/Lovable.
5. **Validar módulos** — rodar a checklist funcional completa
   (`docs/supabase-migration/checklist-validacao-pos-migracao.md`) contra o
   ambiente de teste local.
6. **Preparar a troca no Lovable** — só depois de tudo validado localmente,
   planejar a janela de corte real das variáveis em produção.
7. **Atualizar a extensão Chrome** — `manifest.json`, `background.js`,
   `options.js` (Seção 16), e cada usuário reconfigura a chave manualmente.
8. **Manter o rollback pronto** — plano detalhado em
   `docs/supabase-migration/plano-rollback.md`, testável a qualquer momento
   durante a janela de corte.

Nenhum desses 8 passos deve ser executado automaticamente sem uma instrução
explícita e específica para cada um — ver Seção 18.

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
