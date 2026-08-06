# Especificações C, D e E — aliases, decisões de duplicidade e merge

> **Estado:** `[PENDENTE DE AUTORIZAÇÃO]`. Nenhuma migration criada, nenhum SQL
> executável. Todo bloco SQL aqui é **proposta**, para leitura e decisão.
>
> Complementa `PACOTE_DECISAO_BANCO.md` (comparação entre as seis) e
> `PROPOSTAS_BANCO.md` (justificativa original).

Nesta rodada as três passaram a cobrir **contatos e empresas** — antes só
contatos existiam no domínio.

---

## C — Aliases confirmados de empresa

### Problema

`ALIASES_EMPRESA_CONFIRMADOS` está **vazio** e mora em código, espelhado em dois
lugares (CRM e extensão). Confirmar um alias hoje exige editar TypeScript, rodar
o sync e publicar. Na prática ninguém faz — e o operador refaz o mesmo vínculo
manual toda vez que "CBMM" chega num CSV.

A tela `/duplicados › Candidatos a alias` (entregue nesta rodada) já levanta os
candidatos com evidência. Falta onde guardar a decisão.

### Estrutura

```sql
-- PROPOSTA — não aplicar sem autorização.
create table public.empresa_aliases (
  id             uuid primary key default gen_random_uuid(),
  alias_chave    text not null,
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  nome_original  text not null,
  origem         text not null check (origem in
                   ('dominio','linkedin','sigla','variacao_juridica',
                    'variacao_ortografica','decisao_importacao','manual')),
  evidencias     text[] not null default '{}',
  confirmado_por uuid not null references public.responsaveis(id),
  confirmado_em  timestamptz not null default now(),
  versao_regua   text not null,
  invalidado_em  timestamptz,
  invalidado_por uuid references public.responsaveis(id),
  motivo_invalidacao text
);

create unique index empresa_aliases_chave_uidx
  on public.empresa_aliases (alias_chave)
  where invalidado_em is null;
```

### Decisões de desenho

**`alias_chave` é a chave normalizada, não o nome bruto.** É
`normalizarEmpresaChaveComparacao(nome)` — a mesma função que a importação usa
para procurar. Guardar o nome cru exigiria normalizar em toda consulta e
correria o risco de duas normalizações divergentes.

**`nome_original` é guardado junto**, porque a chave é irreversível e o operador
precisa ver o que de fato foi digitado quando revisar a decisão depois.

**Unicidade PARCIAL, só entre os não invalidados.** Um alias pode ser desfeito e
o mesmo nome reapontado para outra empresa; com unicidade total, a segunda
decisão seria recusada pelo banco e o histórico se perderia.

**`confirmado_por` obrigatório.** Alias sem autor não é alias — é palpite
persistido, e a distinção entre candidato e alias é a razão de ser do módulo.
Mesmo princípio que já bloqueia interação sem responsável.

**`versao_regua`.** A régua de semelhança muda (limiares, sinais). Uma decisão
tomada sob a régua antiga pode não fazer sentido sob a nova; guardar a versão
permite reavaliar em vez de confiar cegamente.

**`origem` inclui `decisao_importacao`, mas o módulo NÃO a produz hoje** — não
existe histórico dessas escolhas. O valor fica no `check` para quando a
importação passar a registrar; até lá, nenhuma linha o usa.

### Invalidação

Alias não é apagado: é **invalidado**, com autor, data e motivo. Apagar perderia
a informação de que alguém já decidiu aquilo — e a mesma sugestão voltaria a
aparecer como candidata, sem sinal de que foi rejeitada antes.

Reavaliar quando: a empresa de destino for mesclada ou arquivada (proposta E),
ou o domínio/LinkedIn de alguma das pontas mudar.

### Integração

- **importação** — `avaliarVinculoEmpresa` consulta a tabela antes das
  heurísticas. Alias confirmado passa a ser o **segundo** caminho de vínculo
  automático, ao lado da chave estrita, como já é hoje em memória;
- **deduplicação** — um par com alias confirmado deixa de aparecer como
  candidato (já é fato) e passa a reforçar suspeita de **duplicidade**: dois
  cadastros que a mesma pessoa disse serem a mesma empresa;
- **extensão** — só leitura. O bloco gerado passa a incluir os aliases, ou a
  extensão consulta a tabela; a segunda opção é preferível, porque alias muda
  sem deploy e um bloco gerado ficaria defasado até o próximo sync.

### RLS, rollback, testes, esforço

- **RLS:** mesma policy das demais (`auth.uid() is not null`).
- **Rollback:** `drop table` — perde só as decisões registradas depois; o
  mecanismo em código continua funcionando.
- **Testes:** alias confirmado vincula na importação; alias invalidado **não**
  vincula; dois aliases ativos para a mesma chave são recusados pelo índice;
  alias confirmado some da lista de candidatos.
- **Esforço:** baixo. Faz par natural com D — mesma tela, mesma natureza de
  decisão humana persistida.

---

## D — Decisões "não são duplicados" (contatos **e** empresas)

O contrato foi especificado em `docs/claude/auditoria-14-blocos.md`. Aqui fica o
que mudou nesta rodada: **empresas entraram**.

```sql
-- PROPOSTA — não aplicar sem autorização.
create table public.duplicados_decisoes (
  id            uuid primary key default gen_random_uuid(),
  entidade      text not null check (entidade in ('contato','empresa')),
  registro_a    uuid not null,
  registro_b    uuid not null,
  decisao       text not null check (decisao in ('nao_sao_duplicados','sao_duplicados')),
  motivo        text,
  evidencias_hash text not null,
  decidido_por  uuid not null references public.responsaveis(id),
  decidido_em   timestamptz not null default now(),
  versao_regua  text not null,
  constraint duplicados_decisoes_par_ordenado check (registro_a < registro_b)
);
create unique index duplicados_decisoes_par_uidx
  on public.duplicados_decisoes (entidade, registro_a, registro_b);
```

**Por PAR ordenado, nunca por grupo** — confirmado. Grupo é derivado por
union-find e muda quando um cadastro novo entra; decisão sobre grupo perderia o
sentido no dia seguinte. `registro_a < registro_b` impede que "A vs B" e "B vs A"
virem duas linhas.

**`entidade` discrimina, e a FK fica de fora de propósito.** Uma coluna só não
pode referenciar duas tabelas; usar duas colunas nulas (`contato_a`,
`empresa_a`) tornaria a constraint de par ordenado impossível de escrever de
forma simples. A integridade fica na aplicação — decisão consciente, registrada
aqui.

**`evidencias_hash` é o que permite invalidação honesta.** Guarda um resumo das
evidências e conflitos no momento da decisão. Quando o resumo atual divergir, o
par volta a aparecer **com o histórico visível** e o aviso de que a situação
mudou. Não é auto-invalidação silenciosa: a decisão anterior continua registrada
e o operador decide de novo.

Exemplo que justifica: dois contatos foram julgados pessoas diferentes porque
tinham e-mails diferentes; alguém corrige um e-mail e os dois passam a ter o
mesmo. Sem invalidação, a decisão antiga esconderia uma duplicata real.

- **Rollback:** `drop table`.
- **Testes:** par ordenado impede duplicidade de linha; decisão reaparece quando
  o hash muda; decisão de contato não vaza para empresa.
- **Esforço:** baixo.

---

## E — Merge transacional (contatos **e** empresas, separados)

**Risco alto.** É a única proposta que move e arquiva dado real.

### E-1: merge de CONTATOS

Move para o principal: `interacoes`, `tarefa_contatos`, `negocios_contatos`.
Arquiva os demais (lógico, nunca `DELETE`).

### E-2: merge de EMPRESAS — mais arriscado que E-1

Move: `contatos.empresa_id`, `oportunidades.empresa_id`, `negocios.empresa_id`.

Por que é pior: uma empresa carrega dezenas ou centenas de contatos. Um merge
errado em contato afeta uma pessoa; em empresa, afeta a carteira inteira e o
histórico comercial de todos eles.

Por isso E-2 exige, além de tudo que E-1 exige:

- **contagem prévia exibida e confirmada** — quantos contatos, oportunidades e
  negócios vão se mover (a tela já simula isso hoje);
- **bloqueio quando houver conflito de domínio** — é a assinatura de empresas
  distintas do mesmo grupo;
- **campos divergentes resolvidos explicitamente** antes de executar (segmento,
  responsável, país), nunca "o principal vence" em silêncio.

### Forma

```sql
-- PROPOSTA — não aplicar sem autorização.
create or replace function public.mesclar_empresas(
  p_principal uuid,
  p_duplicadas uuid[],
  p_decisoes jsonb,     -- campo -> valor escolhido pelo operador
  p_idempotencia uuid   -- mesma chamada repetida não executa de novo
) returns jsonb
language plpgsql
security invoker        -- RLS de quem chama, nunca do dono
as $$ ... $$;
```

**`security invoker`, nunca `definer`.** Um merge que roda com privilégio do
dono ignoraria a RLS e poderia mover dados que o usuário não pode nem ler.

**Idempotência por chave.** Retry de rede numa operação que já moveu 200
contatos não pode movê-los de novo — a segunda chamada devolve o resultado da
primeira.

### Arquivamento lógico e reversão

Nada é apagado. Os registros duplicados recebem marca de arquivado e a
referência ao principal. A tabela de auditoria guarda **o que foi movido, de
onde, para onde e por quem** — sem isso, "desfazer" seria um chute.

```sql
create table public.merge_auditoria (
  id           uuid primary key default gen_random_uuid(),
  entidade     text not null check (entidade in ('contato','empresa')),
  principal_id uuid not null,
  duplicada_id uuid not null,
  tabela       text not null,
  registro_id  uuid not null,
  valor_anterior uuid,
  executado_por uuid not null references public.responsaveis(id),
  executado_em timestamptz not null default now(),
  lote_id      uuid not null
);
```

A reversão lê `merge_auditoria` por `lote_id` e devolve cada registro ao
`valor_anterior`. É por isso que a auditoria é **por registro movido**, não um
resumo: um resumo não permite desfazer.

- **Rollback do código:** flag.
- **Rollback do dado:** função de reversão por `lote_id`.
- **Rollback da migration:** `drop function` + `drop table merge_auditoria` —
  mas **só antes de qualquer merge executado**; depois disso, apagar a auditoria
  tornaria os merges irreversíveis.
- **Testes:** merge move tudo e nada se perde; reexecutar com a mesma chave não
  duplica; reversão restaura o estado exato; conflito de domínio bloqueia;
  RLS impede mesclar o que o usuário não vê.
- **Esforço:** alto. **Depende de D.**

---

## Ordem, revalidada após esta rodada

**F → A → D → C → B → E** — mantida.

D e C ganharam peso: as duas telas que dependem delas (`/duplicados` com três
abas) agora **existem e estão prontas**, esperando só a persistência. Antes eram
propostas para um consumidor hipotético; hoje o consumidor está escrito e
testado.

E continua por último e agora tem **duas partes**, sendo E-2 (empresas) a mais
arriscada de todo o pacote.
