# Propostas de banco — redigidas, NÃO aplicadas

Data: 2026-08-05. Branch `feature/ui-redesign`. Produção roda `main` e não é
afetada por nada aqui.

**Nenhuma migration foi criada como arquivo, nenhuma foi aplicada, nenhum
backfill rodou, RLS não foi tocada.** Cada proposta abaixo precisa de
autorização explícita e separada.

Ordem recomendada de execução: **F → A → D → C → B → E**. F subiu para primeiro
em 2026-08-06: a tabela `interacoes` está vazia, então o índice único custa zero
hoje e exigiria limpeza de duplicatas depois. A justificativa está em
cada seção; o resumo é que A destrava filtro de área (dor diária), D e C são
minúsculas e destravam as telas de revisão, B só compensa depois da volumetria,
e E é a única com risco de perda de dado.

---

## A. `contatos.areas text[]` + índice GIN

**Problema.** `contatos.area` é `text` singular. `inferirAreaContato` já calcula
todas as áreas que casam (`alternatives`), e a UI já mostra o conjunto efetivo
(`areasEfetivasContato` = armazenada ∪ inferidas), mas **só do que está
carregado na página**. Filtrar "todos os contatos de Planejamento" pela base
inteira é impossível hoje sem varrer tudo no cliente — o que quebra a paginação
server-side exigida pelo `CLAUDE.md`.

Consequência concreta: um "Gerente de Planejamento e Projetos" aparece em
Planejamento (área principal salva) e some do filtro de Projetos.

**Schema**

```sql
alter table public.contatos
  add column if not exists areas text[] not null default '{}';

alter table public.contatos
  add column if not exists areas_manuais text[] not null default '{}';

create index if not exists contatos_areas_gin
  on public.contatos using gin (areas);
```

**Campos.** `areas` = conjunto EFETIVO (inferidas ∪ manuais), o que os filtros
consultam. `areas_manuais` = o que o usuário marcou à mão; a reclassificação
automática nunca o remove. `area` (singular) permanece como **área principal**,
inalterada — extensão, CSV e todos os filtros atuais continuam funcionando no
dia 1.

**Índice.** GIN sobre `areas` — `@>` (contains) e `&&` (overlaps) usam o índice;
sem ele, `.overlaps()` vira seq scan na tabela inteira (~2.900 linhas hoje,
aceitável, mas cresce).

**RLS.** Nenhuma mudança. As policies existentes são por tabela, não por coluna;
colunas novas herdam automaticamente.

**Compatibilidade.** Aditiva e nullable-equivalente (`default '{}'`). Toda linha
existente recebe array vazio. Nenhum código atual lê essas colunas, então
aplicar a migration sozinha não muda comportamento nenhum.

**Feature flag.** `AREAS_MULTIPLAS_DISPONIVEL` em `src/lib/crm/schemaFlags.ts`,
com `protegerPatchAreas()` e `comSelectAreas()` — mesmo padrão de
`PERDA_MOTIVOS_DISPONIVEL`. Enquanto `false`, nenhuma query envia ou lê as
colunas novas (o PostgREST derruba a query inteira com `42703` se uma coluna
inexistente entra no `select`, comprovado antes neste projeto).

**Escrita dupla.** Fase intermediária obrigatória: gravar `area` (como hoje) E
`areas`/`areas_manuais`, sem ainda ler delas. Base nova nasce correta; nada muda
em tela. Só depois a leitura vira.

**Backfill (dry-run primeiro).** Para cada contato: `areas = union(area atual,
inferirAreasContato(cargo))`, `areas_manuais = [area atual]` se houver indício de
que foi ajuste manual — e aqui está o problema: **não há como distinguir área
manual de área inferida no dado atual**. Recomendação: `areas_manuais = '{}'`
para todos, e a partir da migration o usuário marca o que for manual. Inventar
uma origem que o dado não registra seria pior.

**Rollback.** `drop index contatos_areas_gin; alter table public.contatos drop
column areas, drop column areas_manuais;` — reversível por completo. Flag volta
a `false` e o código para de tocar nelas.

**Testes.** `areasEfetivasContato` já tem cobertura; acrescentar: união sem
duplicata, manual preservada em reclassificação, filtro "qualquer" (`&&`) vs
"todas" (`@>`), e **contagem sem dupla contagem** (`count(distinct id)` — um
contato em 3 áreas não pode virar 3 no total global).

**Impacto em produção.** `alter table add column` com `default` constante é
instantâneo no PostgreSQL 11+ (não reescreve a tabela). Criação do índice GIN em
~2.900 linhas: milissegundos. Sem downtime.

**Impacto no CRM.** Filtro de área passa a ser correto na base inteira. A
distribuição por área soma mais que o total de contatos — por definição — e a UI
precisa dizer isso, senão o número parece errado.

**Impacto nas extensões.** Nenhum no dia 1. Depois, `sync:extension-area` pode
passar a espelhar o conjunto; a extensão de scraping não classifica (o CSV não
tem Área) e não é afetada.

**Risco.** Baixo. **Esforço.** M. **Recomendação: FAZER** — é a única das cinco
que resolve uma dor diária confirmada.

---

## B. View/RPC somente leitura para segmentos comerciais globais

**Problema.** `useModeloComercialPagina` deriva o modelo da PÁGINA carregada. Um
filtro "portfólio pendente" ou "abordagem indeterminada" sobre a base inteira
não existe — e criar um que filtre só a página seria um filtro falso, proibido
explicitamente.

**Schema.** Sem tabela nova. Uma view:

```sql
create or replace view public.contatos_segmento_comercial as
select
  c.id as contato_id,
  c.status,
  bool_or(i.tipo = 'apresentacao_enviada')        as tem_apresentacao,
  bool_or(i.tipo = 'abordagem_comercial_enviada') as tem_abordagem,
  bool_or(i.tipo = 'portfolio_solicitado')        as portfolio_solicitado,
  bool_or(i.tipo = 'portfolio_enviado')           as portfolio_enviado,
  bool_or(i.tipo = 'resposta_recebida')           as tem_resposta,
  max(i.data)                                     as ultima_interacao_em
from public.contatos c
left join public.interacoes i on i.contato_id = c.id
group by c.id, c.status;
```

**Índices.** `create index if not exists interacoes_contato_tipo_idx on
public.interacoes (contato_id, tipo);` — o `group by` sem isso faz seq scan em
`interacoes`.

**RLS — ATENÇÃO, o ponto crítico desta proposta.** View comum no PostgreSQL roda
com os privilégios do **dono**, o que faria a view **furar a RLS** de `contatos`
e `interacoes`. Obrigatório `security_invoker`:

```sql
alter view public.contatos_segmento_comercial set (security_invoker = on);
```

Sem essa linha, esta proposta vira um vazamento de dados. Requer PostgreSQL 15+
— **confirmar a versão do projeto antes de propor aplicação**.

**Compatibilidade.** Aditiva; nada existente lê a view.

**Feature flag.** `SEGMENTOS_GLOBAIS_DISPONIVEL`; enquanto `false`, os filtros
por segmento continuam ausentes (não parciais).

**Rollback.** `drop view public.contatos_segmento_comercial;` mais o índice.
Nenhum dado envolvido.

**Backfill.** Nenhum — view é derivada.

**Testes.** Paridade obrigatória: para uma amostra de contatos, o resultado da
view tem de bater com `derivarModeloComercial` do TypeScript. Se divergirem,
temos duas réguas — exatamente o que este projeto já corrigiu três vezes.
Recomendo o mesmo padrão de `simul8ScrSync.test.ts`.

**Impacto em produção.** Criar view é instantâneo. Consultá-la em cada listagem
custa um agregado sobre `interacoes`; com o índice, aceitável no volume atual.

**Risco.** **Médio** — pela RLS e pela duplicação de régua (SQL vs TypeScript).
**Esforço.** M. **Recomendação: ADIAR** até a volumetria dizer quantos contatos
caem em cada segmento. Se "portfólio pendente" tiver 4 registros, um filtro
global não se paga.

---

## C. Aliases confirmados de empresa

**Problema.** `ALIASES_EMPRESA_CONFIRMADOS` em `identidadeEmpresa.ts` é um objeto
**vazio e hardcoded**. Quando o usuário confirma no preview que "ERO BRASIL
LTDA." é a "Ero Brasil" já cadastrada, essa decisão se perde: na próxima
importação, `avaliarVinculoEmpresa` sugere de novo e ele decide de novo.

**Schema**

```sql
create table if not exists public.empresa_aliases (
  id uuid primary key default gen_random_uuid(),
  chave text not null unique,      -- normalizarEmpresaChaveComparacao(alias)
  alias_original text not null,    -- como veio, para auditoria
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  confirmado_por uuid references public.responsaveis(id),
  created_at timestamptz not null default now()
);
create index if not exists empresa_aliases_empresa_idx
  on public.empresa_aliases (empresa_id);
```

**RLS.** Habilitar e espelhar a policy de `empresas` (autenticado lê/escreve).
`on delete cascade` evita alias órfão apontando para empresa excluída.

**Compatibilidade.** Tabela nova; `resolverAliasEmpresaConfirmado` passa a
consultar o cache carregado dela em vez do objeto vazio. Sem alias cadastrado, o
comportamento é idêntico ao de hoje.

**Feature flag.** `EMPRESA_ALIASES_DISPONIVEL`.

**Rollback.** `drop table public.empresa_aliases;`. Perde só as confirmações
feitas depois da migration — nenhum dado de negócio.

**Backfill.** Nenhum. A tabela nasce vazia e é preenchida por decisão humana.

**Testes.** Alias confirmado vence a heurística; alias apontando para empresa
inexistente é ignorado (não quebra o preview); um alias por chave (unique).

**Impacto.** Nenhum em produção até a UI usar. **Risco.** Baixo.
**Esforço.** S. **Recomendação: FAZER junto com D** — são as duas menores e
destravam as telas de revisão.

---

## D. Decisões persistidas de "não são duplicados"

**Problema.** Sem persistir a decisão, o par volta a aparecer na tela de
duplicados **para sempre**. A tela fica inutilizável depois da primeira revisão.

**Schema**

```sql
create table if not exists public.contatos_nao_duplicados (
  id uuid primary key default gen_random_uuid(),
  contato_a uuid not null references public.contatos(id) on delete cascade,
  contato_b uuid not null references public.contatos(id) on delete cascade,
  decidido_por uuid references public.responsaveis(id),
  motivo text,
  created_at timestamptz not null default now(),
  -- Par sem ordem: (A,B) e (B,A) são a MESMA decisão. Sem isto, decidir duas
  -- vezes o mesmo par grava duas linhas e o par reaparece.
  constraint contatos_nao_duplicados_ordem check (contato_a < contato_b),
  constraint contatos_nao_duplicados_par unique (contato_a, contato_b)
);
```

**RLS.** Habilitar, espelhando `contatos`.

**Compatibilidade.** Tabela nova, nada existente a consulta.

**Feature flag.** `NAO_DUPLICADOS_DISPONIVEL`.

**Rollback.** `drop table public.contatos_nao_duplicados;`.

**Backfill.** Nenhum.

**Testes.** Ordenação do par aplicada antes de gravar; par já decidido não
reaparece na detecção; exclusão de contato remove a decisão (cascade).

**Risco.** Baixo. **Esforço.** S. **Recomendação: FAZER junto com C.**

---

## E. RPC transacional de merge de contatos

**Problema.** Mesclar contatos toca 5+ tabelas (`interacoes`, `tarefa_contatos`,
`negocios_contatos`, `historico_transicoes_status`, `proxima_acao_empresa`). Sem
transação, uma falha no meio deixa vínculos órfãos apontando para um contato
arquivado — corrupção silenciosa, e a pior consequência possível deste backlog.

**Schema.** Sem tabela nova para o merge em si, mas **arquivamento lógico antes
de exclusão física**:

```sql
alter table public.contatos
  add column if not exists arquivado_em timestamptz,
  add column if not exists arquivado_para uuid references public.contatos(id);

create table if not exists public.merge_auditoria (
  id uuid primary key default gen_random_uuid(),
  principal_id uuid not null,
  duplicado_id uuid not null,
  executado_por uuid references public.responsaveis(id),
  vinculos_movidos jsonb not null,   -- {"interacoes": 12, "tarefas": 3, ...}
  snapshot_duplicado jsonb not null, -- linha completa antes do merge
  created_at timestamptz not null default now()
);
```

`snapshot_duplicado` é o que torna o rollback possível: sem ele, "desfazer" é
impossível depois que os vínculos se movem.

**RPC** (`security definer` + `search_path` fixo, `set search_path = public`):

```
merge_contatos(p_principal uuid, p_duplicado uuid, p_executor uuid)
  returns jsonb
```

Contrato:

1. valida que os dois existem, são diferentes e nenhum está arquivado;
2. grava `snapshot_duplicado` em `merge_auditoria`;
3. repontar `interacoes`, `tarefa_contatos`, `negocios_contatos`,
   `historico_transicoes_status`, `proxima_acao_empresa` para o principal;
4. unir arrays (`areas`, `canais_conversa`, `servicos_produtos`,
   `perda_motivos`) sem duplicar;
5. preencher no principal só os campos VAZIOS (nunca sobrescrever dado
   existente com dado do duplicado);
6. marcar `arquivado_em = now()`, `arquivado_para = p_principal` no duplicado —
   **nunca `delete`**;
7. devolver o resumo do que moveu.

**Idempotência.** Repetir com o duplicado já arquivado para o mesmo principal
retorna o resumo anterior sem alterar nada.

**RLS.** `security definer` **contorna** RLS por construção — por isso: validar
o executor dentro da função, `revoke execute from anon`, `grant execute to
authenticated`, e `search_path` fixo (senão é vetor de escalonamento).

**Feature flag.** `MERGE_CONTATOS_DISPONIVEL`; sem ela a tela de duplicados só
compara, nunca mescla.

**Rollback.** Dois níveis: (1) da migration — `drop function`, `drop table
merge_auditoria`, `drop column`; (2) de um merge específico — restaurar do
`snapshot_duplicado` e repontar de volta, possível porque a auditoria guarda o
que moveu.

**Backfill.** Nenhum.

**Testes.** Merge move todos os vínculos; falha no meio não deixa estado
parcial (transação); idempotência; campo preenchido do principal nunca é
sobrescrito; contato arquivado some das listagens mas mantém histórico;
`anon` não consegue executar.

**Impacto em produção.** Alto se errar: mexe em dado real de forma difícil de
desfazer. Nulo enquanto a flag for `false`.

**Risco.** **ALTO.** **Esforço.** L. **Recomendação: FAZER POR ÚLTIMO**, e só
depois de a tela de comparação estar em uso e as decisões "não duplicado" (D)
estarem persistindo. Sem a RPC não há merge seguro — mas também não há pressa:
comparar já resolve a maior parte da dor.

---

## F. Idempotência transacional das interações

**Problema.** `interacoes` **não tem nenhuma unique constraint** (conferido na
migration `20260706225833`: a tabela só tem PK em `id` e FKs). A idempotência
das ações rápidas é 100% aplicação, em três camadas: `isPending`, Set de chaves
em voo e um `SELECT` das interações do dia antes do `INSERT`.

As três cobrem o caso realista (duplo clique, retry na mesma aba). **Não cobrem
duas abas concorrentes**: entre o `SELECT` que não encontra nada e o `INSERT`,
a outra aba pode inserir. Resultado: duas linhas do mesmo fato, que a
JornadaComercial exibe como um marco só (usa `maisRecente`), mas que poluem a
auditoria e distorcem qualquer contagem futura de "interações por contato".

Hoje o risco é baixo — 3 responsáveis ativos, e a base tem zero interações. Ele
cresce junto com a adoção.

**Alternativas avaliadas**

| Opção                                                                | Fecha a janela? | Custo | Problema                                                                                                                                           |
| -------------------------------------------------------------------- | --------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Índice único em `(contato_id, tipo, data::date)`                  | Sim             | Baixo | Expressão em índice exige `immutable`; `data::date` sobre `timestamptz` **não é immutable** (depende de `TimeZone`) — o PostgreSQL recusa o índice |
| 2. Coluna gerada `dia_operacional date` + índice único               | Sim             | Baixo | Precisa fixar o fuso na expressão                                                                                                                  |
| 3. Coluna `chave_idempotencia text` + índice único                   | Sim             | Baixo | Duplica no banco uma chave que a aplicação já calcula                                                                                              |
| 4. RPC `registrar_interacao` com `INSERT ... ON CONFLICT DO NOTHING` | Sim             | Médio | Exige 2 ou 3 primeiro; sozinha não resolve                                                                                                         |

**Recomendada: 2 + 4.** A coluna gerada mantém a chave derivada do próprio dado
(nada a sincronizar), e a RPC transforma "verificar depois inserir" em uma única
operação atômica.

**Schema**

```sql
-- Dia operacional em fuso FIXO. `at time zone` com literal é immutable;
-- `data::date` cru não é, e o PostgreSQL recusaria o índice.
alter table public.interacoes
  add column if not exists dia_operacional date
  generated always as (((data at time zone 'America/Sao_Paulo'))::date) stored;

-- Só interações COM contato. Interação de empresa (contato_id null) fica de
-- fora: não é o caso que as ações rápidas produzem, e NULL não conflita.
create unique index if not exists interacoes_idempotencia_uniq
  on public.interacoes (contato_id, tipo, dia_operacional)
  where contato_id is not null;
```

**Índices.** O único acima. Serve também de índice de consulta para
"interações deste contato neste dia", que é exatamente o `SELECT` da camada 3 —
que pode então ser removido do cliente.

**RLS.** Nenhuma mudança. Coluna gerada e índice não interagem com policy. A RPC
da parte 4, se criada, deve ser `security invoker` (padrão) — **não**
`security definer`: ela não precisa de privilégio extra, e definer aqui só
abriria superfície.

**Compatibilidade.** Aditiva. `generated always as ... stored` é calculada para
as linhas existentes na aplicação da migration. Como a base tem **zero
interações**, o custo é nulo hoje — outro motivo para aplicar cedo em vez de
depois de milhares de linhas.

**RISCO REAL a decidir antes de aplicar:** com a base populada, se já
existirem duplicatas, a criação do índice **falha**. Precisa de dry-run
contando duplicatas antes. Hoje: zero, então o risco é zero — e some se
esperarmos.

**Feature flag.** `IDEMPOTENCIA_INTERACOES_DISPONIVEL`. Enquanto `false`, o
cliente segue com as três camadas atuais. Quando `true`, o `SELECT` prévio pode
ser trocado por tratamento do erro `23505` (unique violation) como "já
registrada" — o mesmo toast informativo de hoje, sem a ida extra ao banco.

**Migration aditiva.** Sim: `add column if not exists` + `create unique index
if not exists`.

**Rollback.** `drop index interacoes_idempotencia_uniq; alter table
public.interacoes drop column dia_operacional;` — completo, sem perda de dado.

**Backfill dry-run.** Antes de aplicar:

```sql
-- SOMENTE LEITURA: quantos grupos violariam o índice?
select contato_id, tipo, ((data at time zone 'America/Sao_Paulo'))::date as dia,
       count(*) as n
from public.interacoes
where contato_id is not null
group by 1,2,3 having count(*) > 1;
```

Resultado esperado hoje: **zero linhas**. Se retornar algo, resolver os
duplicados ANTES — nunca aplicar o índice em cima de dado que ele rejeita.

**Testes.** Duas ações iguais no mesmo dia: a segunda vira "já registrada", não
erro na cara do usuário. Ações DIFERENTES no mesmo dia: as duas gravam. Mesma
ação em dias diferentes: as duas gravam. Interação sem contato: não é afetada
pelo índice parcial. Alias e canônico colidem (a aplicação canoniza antes de
gravar, então o índice vê o mesmo `tipo`).

**Impacto em produção.** Nulo com a tabela vazia. Depois de populada, criação de
índice único bloqueia escrita por instantes — usar `create unique index
concurrently` nesse cenário.

**Impacto no CRM.** Permite remover o `SELECT` prévio (uma ida ao banco a menos
por ação) e trocar por tratamento de `23505`.

**Impacto nas extensões.** Nenhum hoje. Quando a extensão passar a registrar
interações (Fase 13 do escopo), ela herda a mesma proteção sem código extra —
que é justamente o motivo de resolver isto no banco e não só no cliente.

**Risco.** Baixo hoje, **crescente** com a adoção. **Esforço.** S.
**Recomendação: FAZER CEDO** — é a proposta mais barata da lista agora
(tabela vazia, zero duplicata, backfill trivial) e a mais cara depois.

---

## Resumo

| #   | Proposta                   | Risco       | Esforço | Recomendação                               |
| --- | -------------------------- | ----------- | ------- | ------------------------------------------ |
| A   | `areas text[]` + GIN       | Baixo       | M       | **Fazer** — dor diária                     |
| C   | Aliases de empresa         | Baixo       | S       | **Fazer** com D                            |
| D   | "Não são duplicados"       | Baixo       | S       | **Fazer** com C                            |
| B   | View de segmentos          | Médio (RLS) | M       | **Adiar** — depende da volumetria          |
| E   | RPC de merge               | **Alto**    | L       | **Por último**                             |
| F   | Idempotência de interações | Baixo hoje  | S       | **Fazer cedo** — barata agora, cara depois |

Nenhuma será criada ou aplicada sem autorização explícita e separada.

## Atualização — rodada de 2026-08-05 (extensão + Dashboard)

Nenhuma proposta foi aplicada, criada ou alterada. Dois impactos novos que o
desenvolvimento desta rodada revelou, e um bloqueio que precisa ser resolvido
antes de qualquer decisão sobre B.

**F ficou mais urgente e ganhou um segundo consumidor.** A extensão passou a ter
o contrato de registro de interação pronto, mas com a gravação BLOQUEADA
(`EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL = false` em `background.js`) — o insert
real em `interacoes` nunca foi exercido de ponta a ponta e não existe constraint
de unicidade no banco. Hoje a idempotência mora inteiramente na aplicação, em
DOIS lugares (CRM e extensão), com a mesma chave `(contato, tipo canônico, DIA)`
provada equivalente por teste. Isso funciona enquanto houver um operador; não
funciona contra duas abas, um retry de rede ou uma raspagem em fila. Liberar a
gravação pela extensão **sem F** criaria duplicatas exatamente onde o operador
não olha. F deixa de ser "fazer cedo" e vira **pré-requisito para desbloquear a
gravação pela extensão**.

**B ganhou um segundo consumidor, e continua adiada pelo mesmo motivo.** A
extensão agora deriva o modelo comercial no cliente (espelho de
`modeloComercial.ts`, paridade travada em `modeloComercialSync.test.ts`), então
uma view/RPC de segmentos serviria as duas pontas, não só o CRM. Isso aumenta o
valor de B — mas não muda o veredito: os indicadores derivados de `interacoes`
(contatos com interação canônica vs. dependentes do fallback de status)
**ficaram fora do Dashboard nesta rodada** justamente porque só poderiam ser
calculados sobre a página carregada. Um número que parece global sem ser vale
menos que número nenhum.

**BLOQUEIO: a versão do PostgreSQL não está confirmada.** A proposta B exige
`security_invoker = on` na view, disponível a partir do **PostgreSQL 15**. Sem
essa cláusula a view roda com os privilégios do dono e **contorna a RLS** — o que
transformaria uma proposta de leitura num vazamento de dados. A versão do banco
de produção não foi verificada nesta rodada (verificar exige consultar o
Supabase real, e o resultado precisa ser registrado antes de qualquer decisão).

Antes de discutir B, rodar no SQL editor do Supabase, com o usuário presente:

```sql
select current_setting('server_version');
```

Se o retorno for **menor que 15**, a proposta B **não pode ser feita como view** —
teria de virar RPC `security definer` com filtro de autenticação explícito no
corpo, o que muda o risco e o esforço da proposta e exige reavaliá-la do zero.
Não recomendar view nessa hipótese.

Ordem recomendada, atualizada: **F → A → D → C → B (bloqueada na versão) → E**.

## Atualização — rodada de 2026-08-06 (validação em Chrome real)

### Versão do PostgreSQL: tentada, NÃO obtida — e a decisão que isso força

Tentado por leitura, com a extensão autenticada de verdade contra o Supabase de
produção:

| Caminho                                               | Resultado                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| `rpc/version`, `rpc/pg_version`, `rpc/server_version` | não existem — criar RPC não está autorizado                       |
| Headers do PostgREST                                  | expõem a versão do PostgREST, nunca a do PostgreSQL               |
| Root `/rest/v1/`                                      | `401 {"message":"Secret API key required"}` — exige chave secreta |

`select current_setting('server_version')` precisa do SQL editor do Supabase ou
de uma RPC. Nenhum dos dois está disponível numa rodada somente leitura sem
criar objeto no banco.

**A versão continua NÃO CONFIRMADA.** Pela regra de decisão definida para este
caso — _versão inferior ou dúvida: preferir RPC `SECURITY INVOKER`_ — a proposta
B passa a ser especificada como **RPC `SECURITY INVOKER`, não como view**:

```sql
create or replace function public.contatos_segmento_comercial(...)
returns table (...)
language sql
stable
security invoker          -- default em funções, mas explícito aqui de propósito
as $$ ... $$;
```

Por que isso resolve o bloqueio em vez de adiá-lo:

- `SECURITY INVOKER` é o **padrão** de funções no PostgreSQL, em todas as
  versões — não depende de 15+, ao contrário de `security_invoker` em views
  (que só existe a partir do 15 e cuja ausência silenciosa faz a view rodar como
  o dono);
- a RLS de `contatos` e `interacoes` continua sendo avaliada com o papel de quem
  chama. **Nenhuma linha que o usuário não poderia ler passa a ser legível.**

O risco que a view trazia era concreto: sem `security_invoker = on`, ela roda
com os privilégios do dono e **contorna a RLS** — uma proposta de leitura viraria
vazamento de dados. A RPC `SECURITY INVOKER` não tem esse modo de falha.

**Nenhuma view e nenhuma RPC foram criadas nesta rodada.** Se a versão for
confirmada como 15+ depois, a view volta a ser uma alternativa avaliável — mas
não uma necessária: a RPC já resolve.

Confirmar quando houver acesso ao SQL editor, com o usuário presente:

```sql
select current_setting('server_version');
```

### F e A viraram especificação

`ESPEC_F_IDEMPOTENCIA.md` e `ESPEC_A_AREAS.md` — decisões de schema, ordem de
implantação, feature flag, rollback e testes, prontos para decisão. Nenhuma
migration criada. As duas especificações registram explicitamente o que **não**
decidem, para essas escolhas não passarem por consenso silencioso.
