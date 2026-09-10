# Schema Supabase inferido pelo código — MineOps CRM

> **⚠️ Documento obsoleto.** Este levantamento foi feito contra o Supabase
> **antigo** (`kiokoitfuruyzlmshkza`), antes da migração para o projeto novo
> **mineops-crm** (`fhsjmfpivwlvamuiwqqd.supabase.co`) — ver
> `docs/plano-migracao-supabase.md`. As lacunas descritas aqui (tabelas
> `negocios`/`negocios_contatos` ausentes, coluna `canais_conversa` ausente,
> falta de acesso administrativo) **já foram resolvidas** na migração; o
> projeto antigo não deve mais ser usado ou reconectado. Mantido só como
> registro histórico de schema — para o estado atual, ver
> `docs/plano-migracao-supabase.md` e `docs/configuracao-ambiente-lovable.md`.

> Gerado sem acesso administrativo ao Supabase (dashboard/CLI indisponíveis neste
> ambiente). Este documento reconstrói o schema a partir de três fontes cruzadas:
> `src/integrations/supabase/types.ts` (tipos gerados anteriormente), as chamadas
> `supabase.from()` em todo o código de `src/routes/**`, e uma sondagem real e somente
> leitura contra a API (`npm run backup:supabase`) para confirmar o que de fato existe
> hoje no banco ao vivo. Nenhum dado sensível é reproduzido aqui — apenas nomes de
> tabelas/colunas e contagens agregadas.
>
> Data da sondagem: ver `backups/supabase-current/<timestamp>/backup-report.json`
> (pasta local, fora do Git).

---

## 1. Tabelas identificadas

| Tabela              | Declarada em types.ts | Confirmada acessível ao vivo (sondagem) | Registros na sondagem |
| ------------------- | --------------------- | --------------------------------------- | --------------------- |
| `empresas`          | Sim                   | Sim                                     | 45                    |
| `contatos`          | Sim                   | Sim                                     | 2866                  |
| `responsaveis`      | Sim                   | Sim                                     | 3                     |
| `interacoes`        | Sim                   | Sim                                     | 0                     |
| `tarefas`           | Sim                   | Sim                                     | 1                     |
| `oportunidades`     | Sim                   | Sim                                     | 2                     |
| `negocios`          | Sim                   | **Não — 404 (schema cache)**            | —                     |
| `negocios_contatos` | Sim                   | **Não — 404 (schema cache)**            | —                     |
| `modelos_mensagem`  | Sim                   | Sim                                     | 4                     |
| `config_listas`     | Sim                   | Sim                                     | 40                    |

Nenhuma `View`, `Function` ou `Enum` está declarada em `types.ts` (seções vazias).

---

## 2–5. Colunas por tabela, tipo provável, obrigatório/opcional

Fonte: `Row`/`Insert` de `src/integrations/supabase/types.ts`. "Obrigatório" = não tem
`?` em `Insert` (ou seja, não aceita omitir no create).

### `empresas`

| Coluna                  | Tipo                                | Obrigatório   |
| ----------------------- | ----------------------------------- | ------------- |
| id                      | uuid (string)                       | não (default) |
| nome                    | string                              | **sim**       |
| nome_normalizado        | string \| null                      | não           |
| pais                    | string \| null                      | não           |
| estado                  | string \| null                      | não           |
| segmento                | string \| null                      | não           |
| commodity               | string \| null                      | não           |
| tipo_operacao           | string \| null                      | não           |
| porte                   | string \| null                      | não           |
| website                 | string \| null                      | não           |
| linkedin                | string \| null                      | não           |
| status                  | string                              | não (default) |
| prioridade              | string                              | não (default) |
| observacoes             | string \| null                      | não           |
| responsavel_id          | uuid \| null (FK → responsaveis.id) | não           |
| created_at / updated_at | timestamp (string)                  | não (default) |

### `contatos`

| Coluna                  | Tipo                                  | Obrigatório                                                                           |
| ----------------------- | ------------------------------------- | ------------------------------------------------------------------------------------- |
| id                      | uuid                                  | não (default)                                                                         |
| nome                    | string                                | **sim**                                                                               |
| empresa_id              | uuid \| null (FK → empresas.id)       | não                                                                                   |
| cargo                   | string                                | **sim**                                                                               |
| area                    | string \| null                        | não                                                                                   |
| senioridade             | string \| null                        | não                                                                                   |
| linkedin                | string \| null                        | não                                                                                   |
| email                   | string \| null                        | não                                                                                   |
| telefone                | string \| null                        | não                                                                                   |
| pais                    | string \| null                        | não                                                                                   |
| idioma                  | string \| null                        | não                                                                                   |
| prioridade              | string                                | não (default)                                                                         |
| status                  | string                                | não (default) — régua oficial em `src/lib/crm/situacao.ts`                            |
| canal_principal         | string \| null                        | não                                                                                   |
| **canais_conversa**     | `string[]` (NOT NULL, default `'{}'`) | não (default) — **ver Seção 15: declarado no types.ts, mas ausente no banco ao vivo** |
| data_primeira_abordagem | timestamp \| null                     | não                                                                                   |
| data_ultima_interacao   | timestamp \| null                     | não                                                                                   |
| proximo_followup        | timestamp \| null                     | não                                                                                   |
| responsavel_id          | uuid \| null (FK → responsaveis.id)   | não                                                                                   |
| observacoes             | string \| null                        | não                                                                                   |
| tags                    | `string[]` \| null                    | não                                                                                   |
| fonte                   | string \| null                        | não                                                                                   |
| created_at / updated_at | timestamp                             | não (default)                                                                         |

### `responsaveis`

| Coluna                  | Tipo           | Obrigatório   |
| ----------------------- | -------------- | ------------- |
| id                      | uuid           | não (default) |
| nome                    | string         | **sim**       |
| email                   | string \| null | não           |
| ativo                   | boolean        | não (default) |
| created_at / updated_at | timestamp      | não (default) |

### `interacoes`

| Coluna                  | Tipo                                | Obrigatório   |
| ----------------------- | ----------------------------------- | ------------- |
| id                      | uuid                                | não (default) |
| contato_id              | uuid \| null (FK → contatos.id)     | não           |
| empresa_id              | uuid \| null (FK → empresas.id)     | não           |
| data                    | timestamp                           | não (default) |
| canal                   | string \| null                      | não           |
| tipo                    | string \| null                      | não           |
| resumo                  | string \| null                      | não           |
| resultado               | string \| null                      | não           |
| proxima_acao            | string \| null                      | não           |
| proximo_followup        | timestamp \| null                   | não           |
| responsavel_id          | uuid \| null (FK → responsaveis.id) | não           |
| created_at / updated_at | timestamp                           | não (default) |

### `tarefas`

| Coluna                  | Tipo                                | Obrigatório   |
| ----------------------- | ----------------------------------- | ------------- |
| id                      | uuid                                | não (default) |
| titulo                  | string                              | **sim**       |
| tipo                    | string \| null                      | não           |
| contato_id              | uuid \| null (FK → contatos.id)     | não           |
| empresa_id              | uuid \| null (FK → empresas.id)     | não           |
| data_vencimento         | timestamp \| null                   | não           |
| prioridade              | string                              | não (default) |
| status                  | string                              | não (default) |
| responsavel_id          | uuid \| null (FK → responsaveis.id) | não           |
| observacoes             | string \| null                      | não           |
| concluida_em            | timestamp \| null                   | não           |
| created_at / updated_at | timestamp                           | não (default) |

### `oportunidades`

| Coluna                   | Tipo                                | Obrigatório   |
| ------------------------ | ----------------------------------- | ------------- |
| id                       | uuid                                | não (default) |
| nome                     | string                              | **sim**       |
| empresa_id               | uuid \| null (FK → empresas.id)     | não           |
| contato_id               | uuid \| null (FK → contatos.id)     | não           |
| etapa                    | string                              | não (default) |
| valor_estimado           | number \| null                      | não           |
| probabilidade            | number \| null                      | não           |
| data_abertura            | timestamp                           | não (default) |
| data_prevista_fechamento | timestamp \| null                   | não           |
| proxima_acao             | string \| null                      | não           |
| responsavel_id           | uuid \| null (FK → responsaveis.id) | não           |
| observacoes              | string \| null                      | não           |
| created_at / updated_at  | timestamp                           | não (default) |

### `negocios` (declarada, **não existe ao vivo** — ver Seção 15/16)

| Coluna                                                   | Tipo                                | Obrigatório   |
| -------------------------------------------------------- | ----------------------------------- | ------------- |
| id                                                       | uuid                                | não (default) |
| nome                                                     | string                              | **sim**       |
| empresa_id                                               | uuid \| null (FK → empresas.id)     | não           |
| produto                                                  | string                              | não (default) |
| status                                                   | string                              | não (default) |
| tipo_venda                                               | string \| null                      | não           |
| tipo_licenca                                             | string \| null                      | não           |
| quantidade_licencas                                      | number \| null                      | não           |
| valor_licenca                                            | number \| null                      | não           |
| valor_total                                              | number \| null                      | não           |
| moeda                                                    | string                              | não (default) |
| duracao_meses                                            | number \| null                      | não           |
| periodo_contratado                                       | string \| null                      | não           |
| inclui_treinamento / inclui_consultoria / inclui_suporte | boolean                             | não (default) |
| probabilidade                                            | number \| null                      | não           |
| data_envio_proposta                                      | timestamp \| null                   | não           |
| data_prevista_fechamento                                 | timestamp \| null                   | não           |
| link_proposta                                            | string \| null                      | não           |
| motivo_perda                                             | string \| null                      | não           |
| proximo_followup                                         | timestamp \| null                   | não           |
| responsavel_id                                           | uuid \| null (FK → responsaveis.id) | não           |
| observacoes                                              | string \| null                      | não           |
| created_at / updated_at                                  | timestamp                           | não (default) |

### `negocios_contatos` (declarada, **não existe ao vivo**)

Tabela de junção N:N entre `negocios` e `contatos`.

| Coluna     | Tipo                    | Obrigatório   |
| ---------- | ----------------------- | ------------- |
| id         | uuid                    | não (default) |
| negocio_id | uuid (FK → negocios.id) | **sim**       |
| contato_id | uuid (FK → contatos.id) | **sim**       |
| created_at | timestamp               | não (default) |

### `modelos_mensagem`

| Coluna                  | Tipo               | Obrigatório   |
| ----------------------- | ------------------ | ------------- |
| id                      | uuid               | não (default) |
| nome                    | string             | **sim**       |
| tipo                    | string \| null     | não           |
| canal                   | string \| null     | não           |
| idioma                  | string \| null     | não           |
| texto                   | string             | **sim**       |
| variaveis               | `string[]` \| null | não           |
| created_at / updated_at | timestamp          | não (default) |

### `config_listas`

| Coluna     | Tipo           | Obrigatório   |
| ---------- | -------------- | ------------- |
| id         | uuid           | não (default) |
| tipo       | string         | **sim**       |
| valor      | string         | **sim**       |
| ordem      | number \| null | não           |
| created_at | timestamp      | não (default) |

---

## 6. Relacionamentos entre tabelas

- `contatos.empresa_id` → `empresas.id`
- `contatos.responsavel_id` → `responsaveis.id`
- `empresas.responsavel_id` → `responsaveis.id`
- `interacoes.contato_id` → `contatos.id`
- `interacoes.empresa_id` → `empresas.id`
- `interacoes.responsavel_id` → `responsaveis.id`
- `tarefas.contato_id` → `contatos.id`
- `tarefas.empresa_id` → `empresas.id`
- `tarefas.responsavel_id` → `responsaveis.id`
- `oportunidades.contato_id` → `contatos.id`
- `oportunidades.empresa_id` → `empresas.id`
- `oportunidades.responsavel_id` → `responsaveis.id`
- `negocios.empresa_id` → `empresas.id`
- `negocios.responsavel_id` → `responsaveis.id`
- `negocios_contatos.negocio_id` → `negocios.id`
- `negocios_contatos.contato_id` → `contatos.id`
- `modelos_mensagem` e `config_listas`: tabelas independentes, sem FK.

Todos os relacionamentos de `contatos`/`empresas`/`interacoes`/`tarefas`/`oportunidades`
com `responsaveis` e entre si são resolvidos no frontend via `Map`/`Record` em memória
(join manual no cliente), não via `select` aninhado do PostgREST — ver `respMap`,
`empresaMap`, `contatoMap` nos componentes de página.

---

## 7. Campos usados em filtros

- **Contatos** (`/contatos`): `empresa_id` (dropdown de empresa), `status` (14 valores
  oficiais, `situacao.ts`), `prioridade`, `area`, `senioridade`, `responsavel_id`,
  `canais_conversa` (`.contains()`, filtro "Todos os canais"), busca textual por
  `nome`/`cargo` (`ilike`) e por `empresa_id` (resolvido a partir de busca por nome de
  empresa), além de abas (`view`) que mapeiam para combinações de `status`.
- **Empresas** (`/empresas`): `status`, `segmento`, `prioridade`, `responsavel_id`, e
  abas calculadas a partir de contatos vinculados (`sem-contatos`, `sem-abordagem`,
  `conversa-ativa`, `sem-conversa-ativa` — via `situacao.ts`, não são coluna do banco).
- **Interações** (`/interacoes`): `contato_id`, `empresa_id`, `canal`, `resultado`,
  `data`.
- **Tarefas** (`/tarefas`): `responsavel_id`, `empresa_id`, `prioridade`, `status`.
- **Oportunidades** (`/oportunidades`): `empresa_id`, `contato_id`, `etapa`,
  `responsavel_id`.
- **Negócios** (`/negocios`): `empresa_id`, `status`, `responsavel_id`, `tipo_venda`
  (tabela atualmente inacessível ao vivo — filtros não podem ser validados contra
  dados reais agora).

## 8. Campos usados em ordenação

`nome` (empresas, contatos, responsaveis, modelos_mensagem — ordem alfabética padrão),
`id` (desempate na paginação de `/contatos`), `data_vencimento` (tarefas, mais vencidas
primeiro), `data` (interações, mais recentes primeiro), `data_abertura` (oportunidades,
mais recentes primeiro), `created_at` (negócios, mais recentes primeiro), `ordem`
(config_listas).

## 9. Campos usados em edição inline

- **Contatos**: `status`, `prioridade`, `area`, `senioridade`, `responsavel_id`,
  `proximo_followup`, `canais_conversa` (via `InlineMultiSelect` — **hoje quebrado, ver
  Seção 15**), `observacoes`.
- **Empresas**: `segmento`, `commodity`, `pais`/`estado`, `status`, `prioridade`,
  `responsavel_id`.
- Todas as edições inline usam `update` parcial (`patch`), nunca reenviam a linha
  inteira — reduz o risco de sobrescrever campos não editados.

## 10. Campos usados em cards e contadores

- Contagem de contatos/empresas por status via `contatosStats()`/`situacaoEmpresa()`
  (`src/lib/crm/situacao.ts`) — calculado no cliente a partir de `status`, nunca uma
  coluna agregada no banco.
- Card de "Negócios" na tabela de empresas usa `negocios.status` e `negocios.valor_total`
  agregados por `empresa_id` (`getSituacaoNegociosEmpresa`) — **hoje sempre vazio/erro
  494, pois a tabela não existe ao vivo**.

## 11. Campos usados no Dashboard

`empresas(id,status,prioridade)`, `contatos(id,status,prioridade,proximo_followup,
empresa_id)` (via `fetchAllRows`, paginado — necessário pois a base de contatos já
passa de 1000 linhas), `tarefas(id,status,data_vencimento)`. Todos os KPIs (convites
enviados, mensagens enviadas, responderam, follow-ups vencidos, empresas sem
abordagem/contatos/conversa ativa, oportunidades abertas, taxa de resposta) são
derivados desses três selects no cliente, usando a régua central de `situacao.ts`.

## 12. Campos usados na página `/empresas`

`id, nome, pais, estado, segmento, commodity, tipo_operacao, porte, website, linkedin,
status, prioridade, observacoes, responsavel_id` (linha da tabela) + agregados de
`contatos(id,empresa_id,status)` via `fetchAllRows`, `oportunidades(id,empresa_id,etapa)`
e `negocios(id,empresa_id,status,valor_total)` (este último atualmente falha
silenciosamente com 404, tratado como lista vazia pelo react-query).

## 13. Campos usados na página `/contatos`

Todas as colunas de `contatos` (`select("*")`, paginado com `.range()` e `count: "exact"`
no servidor), mais `empresas(id,nome)` e `responsaveis(id,nome,ativo)` para popular
dropdowns. Busca por nome/cargo usa `ilike` no servidor; busca por empresa resolve
`empresa_id` a partir do nome antes de filtrar `contatos`.

## 14. Campos usados na página `/negocios`

`negocios.*` + `negocios_contatos(negocio_id,contato_id)` + `empresas(id,nome)` +
`contatos(id,nome,empresa_id)` + `responsaveis(id,nome)`. **Toda a página depende de
duas tabelas que não existem no banco ao vivo hoje** (ver Seção 15/16) — funciona
apenas porque os erros 404 são tratados como "lista vazia" pelas queries, então a UI
não quebra, mas também não mostra nenhum negócio real.

---

## 15. Campos/tabelas ausentes ou inconsistentes identificados

1. **`contatos.canais_conversa`** — declarada em `types.ts` e usada ativamente no
   frontend (filtro "Todos os canais", edição inline, página individual do contato),
   mas **não existe na tabela `contatos` ao vivo**. Confirmado por: (a) erro relatado
   pelo usuário ao salvar — _"Could not find the 'canais_conversa' column of 'contatos'
   in the schema cache"_; (b) a exportação de backup desta tarefa não traz esse campo
   em nenhuma linha de `contatos.json`. Existe uma migration pronta e correta em
   `supabase/migrations/20260708140000_canais_conversa.sql` (`alter table ... add
column if not exists canais_conversa text[] not null default '{}'`), mas **nunca
   foi aplicada ao banco** — falta acesso administrativo ao projeto (ver histórico
   desta conversa).

2. **Tabelas `negocios` e `negocios_contatos`** — declaradas em `types.ts` e usadas
   extensivamente em `/negocios`, `/negocios/$id` e no card de "Negócios" de
   `/empresas`, mas **não existem no banco ao vivo** (confirmado por 404 tanto na
   sondagem desta tarefa quanto em validações de navegador de tarefas anteriores desta
   sessão). Existe migration pronta em
   `supabase/migrations/20260707120000_negocios.sql`, também nunca aplicada. Mesma
   causa raiz do item 1: falta de acesso administrativo ao projeto para aplicar
   migrations.

3. **`contatos.canal_principal`** — coluna existe em `types.ts` e no banco (aparece nos
   exports de backup), mas não é lida nem escrita por nenhuma tela do frontend hoje
   (`grep` não encontra uso em `src/routes/**`). Provável resíduo de um modelo de dados
   anterior ao `canais_conversa` (múltipla seleção). Não removida — sem necessidade
   nem autorização para isso, e não custa nada mantê-la.

4. **`contatos.senioridade`** — presente no schema e usada pela classificação
   automática (`classify.ts`), porém `null` em boa parte dos registros da amostra de
   backup — não é uma inconsistência de schema, é dado incompleto (classificação só
   roda no momento do import/edição).

---

## 16. Riscos para a próxima migração

- **Sem acesso administrativo ao Supabase**: nenhuma migration pode ser aplicada
  (nem as duas já escritas e prontas, nem futuras) até o acesso ser recuperado. Isso
  bloqueia qualquer evolução de schema, revisão de RLS/policies, geração de backup
  completo via `pg_dump` (o backup desta tarefa só cobre o que a API REST com a chave
  anônima consegue ler) e a própria correção do bug de `canais_conversa`.
- **`types.ts` desalinhado do banco real**: os tipos TypeScript foram gerados/editados
  assumindo que as duas migrations pendentes já estavam aplicadas. Qualquer novo código
  que confie cegamente nesses tipos (ex.: um novo `insert` em `negocios` ou `update` com
  `canais_conversa`) vai falhar em produção com o mesmo erro de "schema cache" — o
  TypeScript não vai acusar erro de compilação porque o tipo declarado "existe".
- **RLS aberta em `contatos`** (mencionado em sessões anteriores) — não foi possível
  reconfirmar isso sem acesso ao dashboard; a chave anônima consegue ler e escrever
  livremente. Isso é uma exposição relevante para quando o acesso for recuperado: vale
  revisar/apertar as policies assim que houver controle administrativo.
- **Backup incompleto por natureza**: o script desta tarefa exporta apenas o que a API
  REST com RLS/anon permite — não é um backup binário/`pg_dump` do Postgres (não inclui
  schema completo, extensions, triggers, functions, RLS policies em si). Serve como
  rede de segurança para os dados comerciais, não substitui um backup administrativo
  real assim que o acesso for recuperado.
- **Tabela `interacoes` vazia (0 registros)** — pode ser esperado (funcionalidade pouco
  usada ainda) ou pode indicar que os registros de interação não estão sendo
  persistidos corretamente; vale confirmar com o time comercial antes de assumir
  qualquer uma das duas hipóteses.

## 17. Recomendações para a próxima etapa

1. **Prioridade máxima**: recuperar acesso administrativo ao projeto Supabase
   (`kiokoitfuruyzlmshkza`) — sem isso, os itens 2 e 3 abaixo ficam bloqueados
   indefinidamente.
2. Aplicar as duas migrations já escritas e revisadas (`20260707120000_negocios.sql` e
   `20260708140000_canais_conversa.sql`) assim que houver acesso — ambas são aditivas,
   não destrutivas, e já foram validadas neste projeto.
3. Depois de aplicar, rodar novamente `npm run backup:supabase` para confirmar que
   `negocios`/`negocios_contatos` passam a responder e que `canais_conversa` aparece
   nas linhas de `contatos`.
4. Assim que houver acesso ao dashboard, exportar um backup administrativo completo
   (`pg_dump` ou o backup nativo do Supabase) — o backup desta tarefa é um
   complemento de emergência, não substitui isso.
5. Revisar as RLS policies de todas as tabelas com o acesso recuperado — hoje elas não
   puderam ser auditadas por falta de acesso.
6. Considerar remover `contatos.canal_principal` num momento futuro, apenas após
   confirmar com o time comercial que não há uso previsto — não fazer isso agora, fora
   do escopo desta tarefa.
