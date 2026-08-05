# Propostas de banco — redigidas, NÃO aplicadas

Data: 2026-08-05. Branch `feature/ui-redesign`. Produção roda `main` e não é
afetada por nada aqui.

**Nenhuma migration foi criada como arquivo, nenhuma foi aplicada, nenhum
backfill rodou, RLS não foi tocada.** Cada proposta abaixo precisa de
autorização explícita e separada.

Ordem recomendada de execução: **A → D → C → B → E**. A justificativa está em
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

## Resumo

| # | Proposta | Risco | Esforço | Recomendação |
|---|---|---|---|---|
| A | `areas text[]` + GIN | Baixo | M | **Fazer** — dor diária |
| C | Aliases de empresa | Baixo | S | **Fazer** com D |
| D | "Não são duplicados" | Baixo | S | **Fazer** com C |
| B | View de segmentos | Médio (RLS) | M | **Adiar** — depende da volumetria |
| E | RPC de merge | **Alto** | L | **Por último** |

Nenhuma será criada ou aplicada sem autorização explícita e separada.
