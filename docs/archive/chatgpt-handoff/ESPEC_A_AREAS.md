# Especificação A — `contatos.areas text[]` + índice GIN

> **Estado:** `[PENDENTE DE AUTORIZAÇÃO]`. Nenhuma migration foi criada ou
> aplicada, e o schema não foi alterado. Complementa a proposta A de
> `PROPOSTAS_BANCO.md`.

## 1. O problema, em uma frase

`inferirAreaContato` já calcula **todas** as áreas que casam com o cargo, a UI
já mostra o conjunto efetivo — mas `contatos.area` guarda **uma** área, então
filtrar a base inteira por "Projetos" perde um "Gerente de Planejamento e
Projetos" cuja área principal salva é Planejamento.

Hoje o conjunto completo só existe em memória, na página carregada. Filtrar por
ele no cliente quebraria a paginação server-side.

## 2. Schema

```sql
alter table public.contatos
  add column if not exists areas text[] not null default '{}';

alter table public.contatos
  add column if not exists areas_manuais text[] not null default '{}';

create index if not exists contatos_areas_gin
  on public.contatos using gin (areas);
```

- `not null default '{}'` — array vazio, nunca `NULL`. Evita o `coalesce` em
  toda consulta e faz `@>`/`&&` se comportarem de forma previsível;
- `add column` com default constante é instantâneo no PostgreSQL 11+ (não
  reescreve a tabela);
- GIN é o índice certo para `&&` (interseção) e `@>` (contém) — é assim que o
  filtro "qualquer uma destas áreas" vai consultar.

## 3. `areas_manuais` — por que duas colunas

`areas` é o conjunto efetivo, usado para filtrar. `areas_manuais` registra
**quais dessas áreas uma pessoa afirmou**, em oposição às que o classificador
inferiu do cargo.

Sem essa separação, a primeira reclassificação apaga trabalho humano: alguém
corrige a área de um contato, o cargo é editado depois, o classificador roda de
novo e a correção some. Com ela, a regra fica explícita:

```
areas = areas_manuais ∪ (inferidas do cargo, menos as que a pessoa removeu)
```

**`areas_manuais` começa VAZIO para todo mundo, e o backfill não o preenche.**
Não existe hoje nenhum registro de quem digitou a área de qual contato: os
valores em `contatos.area` vieram de importação, de inferência e de edição
manual, misturados e sem procedência. Preencher `areas_manuais` no backfill
seria **inventar uma origem** — afirmar "uma pessoa decidiu isto" sobre dados
que talvez nenhuma pessoa tenha tocado. A partir da migration, toda edição
manual passa a registrar; o passado fica honestamente marcado como desconhecido.

## 4. Backfill (o que a migration faz com o que já existe)

```sql
update public.contatos
set areas = array[area]
where area is not null and area <> '' and areas = '{}';
```

Só isso. A área principal existente vira o primeiro elemento de `areas`.

- **não** roda o classificador no backfill: inferir 3.165 cargos dentro de uma
  migration gravaria o resultado de uma versão específica do classificador como
  se fosse fato. A inferência continua acontecendo na leitura, como hoje;
- **não** preenche `areas_manuais` (§3);
- é idempotente (`and areas = '{}'`): reexecutar não duplica.

## 5. Compatibilidade — `area` continua existindo

`contatos.area` **não é removida** e continua sendo a área PRINCIPAL:

- é o que aparece onde há espaço para uma só (tabelas densas, CSV, extensão);
- é `areas[1]` por convenção, mantida em sincronia pela aplicação na escrita;
- remover a coluna exigiria mexer em importação, exportação, extensão e em toda
  tela — risco desproporcional ao ganho.

**Regra de escrita:** ao gravar `areas`, gravar `area = areas[1]` no mesmo
patch. Ao gravar só `area` (fluxo antigo que ainda não conhece `areas`), a
aplicação passa a gravar `areas = array[area]` junto — é o que o
`protegerPatch*` correspondente vai garantir.

## 6. Leitura

- `areasEfetivasContato` passa a ler `areas` do banco em vez de derivar só do
  cargo, mantendo a união com as inferidas (para contatos ainda não
  reclassificados);
- `areasNaoPersistidas` **continua existindo e continua sendo primeira classe**:
  é a diferença entre o que o classificador enxerga e o que está gravado. Depois
  da proposta A ela tende a esvaziar, mas enquanto houver contato não
  reclassificado a UI precisa mostrar "esta área é inferida, não está salva";
- nenhuma tela passa a depender de `areas` estar preenchida — array vazio cai no
  comportamento atual.

## 7. Filtros globais

É o ganho concreto:

```sql
-- qualquer uma destas áreas (usa o GIN)
select ... from contatos where areas && array['Projetos','Planejamento'];

-- todas estas áreas
select ... from contatos where areas @> array['Projetos'];
```

No cliente: `q.overlaps("areas", lista)`. O filtro passa a valer para a **base
inteira**, com paginação server-side intacta — hoje é impossível.

Enquanto a flag estiver `false`, o filtro de área continua o atual (`area` igual
a um valor). A troca é interna ao helper de query, não a cada tela.

## 8. Importação

- o CSV **não muda**: continua com uma coluna `Área`, e o contrato com a
  extensão Scr continua idêntico (prioridade Média, sem observação, `Área` e
  `Senioridade` preenchidas);
- a importação passa a gravar `areas = array[area]` além de `area`;
- as áreas adicionais inferidas do cargo **não** são gravadas na importação —
  mesma razão do §4: gravar inferência como fato precisa ser decisão de quem
  opera, não efeito colateral de um import.

## 9. Edição

- a tela de contato ganha seleção múltipla de áreas;
- toda alteração feita ali grava **também** em `areas_manuais` — é o único
  caminho que registra intenção humana;
- remover uma área inferida precisa ser distinguível de "nunca foi inferida":
  ou uma lista de exclusões, ou `areas_manuais` como conjunto fechado quando não
  vazio. **Decisão em aberto**, deliberadamente: depende de como a equipe usa, e
  errar aqui recria o problema que `areas_manuais` veio resolver.

## 10. Extensão

- o painel continua mostrando **uma** área (espaço), lendo `area`;
- `AREA_CONTATO:GENERATED` não muda — a lista oficial de áreas é a mesma;
- nenhuma régua nova do lado da extensão; se um dia ela editar múltiplas áreas,
  o bloco gerado cobre o vocabulário e o teste de paridade cobre a régua.

## 11. Feature flag

```ts
export const AREAS_MULTIPLAS_DISPONIVEL = false;
```

- `false`: tudo como hoje; `protegerPatchAreas` remove `areas`/`areas_manuais`
  de qualquer patch antes de ir ao Supabase (mesmo padrão de
  `protegerPatchServicosProduto`), e `comSelectAreas` não pede as colunas;
- `true`: leitura, escrita e filtro passam a usar `areas`.

Atenção a uma armadilha já vivida neste projeto: com a flag `false`, um patch
que contenha **apenas** `areas` vira `{}` e o Supabase responde 200 sem gravar
nada — a tela mostraria "Salvo" sem ter salvo. `garantirPatchNaoVazio` existe
justamente para isso e precisa ser chamada nos patches de campo único.

## 12. Ordem de implantação

1. mesclar o código com a flag `false` — produção inalterada;
2. aplicar a migration (colunas + GIN + backfill), **com autorização explícita**;
3. verificar: colunas existem, GIN existe, `areas` preenchida onde `area` existia,
   `areas_manuais` vazio em 100% das linhas;
4. virar a flag no CRM;
5. exercitar filtro global, edição e importação num contato de teste.

## 13. Rollback

| Passo       | Como desfazer                                                        |
| ----------- | -------------------------------------------------------------------- |
| flag `true` | voltar para `false` — imediato, sem tocar o banco                    |
| índice GIN  | `drop index contatos_areas_gin;`                                     |
| colunas     | `alter table contatos drop column areas, drop column areas_manuais;` |

`contatos.area` nunca foi tocada, então o rollback **não perde nenhum dado que
existisse antes**. Perde-se apenas o que tiver sido gravado em `areas_manuais`
depois da migration — por isso o rollback de coluna só faz sentido logo após a
aplicação, e vira decisão consciente depois disso.

## 14. Testes

**Antes da migration** (flag `false`):

- `protegerPatchAreas` remove as colunas de todo patch;
- patch que ficaria vazio lança erro em vez de exibir "Salvo";
- `areasEfetivasContato` e `areasNaoPersistidas` continuam idênticos.

**Depois** (ambiente de teste):

- backfill: todo contato com `area` tem `areas = [area]`;
- `areas_manuais` vazio em 100% das linhas após o backfill — o teste que impede
  a invenção de origem;
- filtro `&&` devolve o contato multi-área que hoje some;
- editar área grava em `areas`, `areas_manuais` **e** `area`, os três coerentes;
- `area` continua igual a `areas[1]` depois de qualquer escrita;
- importação grava `areas` sem inventar as inferidas.

## 15. O que esta especificação NÃO decide

- como representar "área inferida removida pela pessoa" (§9);
- se `area` deve um dia ser derivada (coluna gerada) em vez de mantida pela
  aplicação — possível, mas exige que `areas[1]` seja estável, e ordenação de
  array não é uma garantia que se queira depender agora.

Nenhuma migration foi criada. O schema não foi alterado.
