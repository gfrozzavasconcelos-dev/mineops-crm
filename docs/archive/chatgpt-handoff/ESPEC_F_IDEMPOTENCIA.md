# Especificação F — Idempotência transacional de `interacoes`

> **Estado:** `[PENDENTE DE AUTORIZAÇÃO]`. Nenhuma migration foi criada ou
> aplicada. Este documento existe para que a decisão seja tomada com o desenho
> inteiro na mesa, e para que a autorização não venha acompanhada de código
> improvisado.
>
> Complementa a proposta F de `PROPOSTAS_BANCO.md` — aqui está o detalhe de
> implantação; lá está a justificativa e a comparação de alternativas.

## 1. Por que a idempotência de aplicação não basta

Hoje o CRM protege o registro de interação em três camadas: `isPending` no
botão, um `Set` de chaves em voo, e um `SELECT` das interações do dia antes do
`INSERT`. As três resolvem o caso realista de uma pessoa clicando duas vezes.

**Nenhuma fecha a corrida entre abas.** O `SELECT` e o `INSERT` são duas idas ao
banco:

```
aba A: SELECT ... where contato=X and tipo=Y and dia=hoje  -> 0 linhas
aba B: SELECT ... (mesma consulta)                          -> 0 linhas
aba A: INSERT                                               -> ok
aba B: INSERT                                               -> ok, duplicata
```

Entre o `SELECT` de A e o `INSERT` de A existe uma janela em que B lê o estado
antigo. Não há bloqueio nem transação envolvendo as duas operações: PostgREST
executa cada requisição isoladamente. Aumentar o número de camadas na aplicação
não muda isso — a janela é estrutural.

O mesmo vale para retry de rede: a requisição pode ter chegado e a resposta ter
se perdido; o retry insere de novo.

**A extensão dobra o problema.** O contrato de registro pela extensão já está
pronto e bloqueado (`EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL = false`). Se for
liberado sem F, passam a existir dois clientes independentes escrevendo na mesma
tabela, e a "trava" de cada um enxerga só as próprias chamadas em voo.

**Esta é a melhor janela técnica que vai existir.** A tabela tem **zero linhas
ligadas a contato** (volumetria de 2026-08-05). Criar um índice único agora é
instantâneo e não pode falhar por dado pré-existente. Depois de meses de uso,
a mesma migration exige limpar duplicatas antes — com decisão humana sobre qual
linha sobrevive, contato a contato.

## 2. A chave: qual fato é "o mesmo fato"

A chave de idempotência é **(contato, tipo canônico, dia operacional)** — a
mesma que a aplicação já usa (`chaveIdempotenciaInteracao`), agora imposta pelo
banco.

### 2.1 Contato

`contato_id`. Interação sem contato não entra na chave (ver índice parcial, §4).

### 2.2 Tipo canônico

O banco precisa comparar o mesmo vocabulário que a aplicação. Hoje
`interacoes.tipo` aceita canônico (`apresentacao_enviada`), rótulo humano
(`Mensagem de apresentação enviada`), aliases e texto livre — a normalização
acontece na **leitura** (`reconhecerEventoComercial`), e nada foi reescrito no
banco.

Duas opções, e a escolha importa:

| Opção                       | Como                                                                                                                                      | Risco                                                               |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **F-a** Normalizar no banco | função `imutável` que replica `canonizarTipoInteracao` em SQL                                                                             | duplica a régua em PL/pgSQL — **exatamente o que o projeto proíbe** |
| **F-b** Gravar já canônico  | a aplicação grava `tipo` sempre canônico (já faz: `prepararRegistroInteracao` chama `canonizarTipoInteracao`), e o índice usa `tipo` puro | depende de todo gravador canonizar                                  |

**Recomendada: F-b.** Os dois gravadores existentes (CRM e extensão) já
canonizam, com paridade provada em `modeloComercialSync.test.ts`. Reimplementar
o dicionário de 16 tipos e ~40 aliases em SQL criaria a segunda régua que a
arquitetura inteira evita.

Consequência aceita e explícita: um `INSERT` feito fora da aplicação (SQL
manual) com grafia não canônica escapa da chave. Isso é aceitável porque
escrita manual em `interacoes` já não é um caminho suportado.

### 2.3 Dia operacional — **nunca** `data::date`

`interacoes.data` é `timestamptz`. `data::date` depende do parâmetro `TimeZone`
da sessão, portanto **não é `IMMUTABLE`** e o PostgreSQL recusa usá-la em índice.
Mesmo que aceitasse, seria errado: a mesma linha cairia em dias diferentes
conforme quem consulta.

Duas formas corretas:

```sql
-- F-2a: coluna GERADA, fuso literal
alter table public.interacoes
  add column if not exists dia_operacional date
  generated always as (((data at time zone 'America/Sao_Paulo'))::date) stored;
```

`at time zone 'America/Sao_Paulo'` com literal é `IMMUTABLE` — o fuso não vem
da sessão. A coluna é `stored`, calculada uma vez na escrita.

```sql
-- F-2b: coluna comum, preenchida pela aplicação
alter table public.interacoes
  add column if not exists dia_operacional date;
```

**Recomendada: F-2a.** A coluna gerada não pode sair de sincronia com `data`;
a versão preenchida pela aplicação pode, e daria um índice único protegendo uma
chave errada — pior que não ter índice.

Fuso fixado em `America/Sao_Paulo` porque a operação é uma equipe única no
Brasil, e "o mesmo dia" é o dia de trabalho dela. Registrar às 21h de Brasília
e às 22h do mesmo dia é o mesmo dia; em UTC seriam dias diferentes.

## 3. Eventos legítimos repetidos

A chave de DIA é deliberada, não uma limitação: "registrei apresentação duas
vezes hoje" é quase sempre engano. Amanhã de novo é legítimo e continua
permitido.

Existem, porém, eventos que **podem** se repetir no mesmo dia de forma legítima:
duas ligações, dois e-mails. Hoje o vocabulário canônico trata `ligacao_realizada`
e `email_enviado` como comunicação ambígua — e a régua atual já os bloqueia por
dia na aplicação.

**Decisão a tomar** (não a assumir aqui): manter o bloqueio por dia para todos os
tipos, ou restringir o índice único aos tipos de MARCO (convite, aceite,
apresentação, abordagem, portfólio, reunião), deixando os de comunicação livres.

O índice parcial suporta as duas — muda só a cláusula `where`. Recomendo
**começar com todos** (comportamento igual ao de hoje) e afrouxar depois se
aparecer um caso real, porque afrouxar é uma migration trivial e apertar depois
exige limpar duplicatas.

## 4. Índice único parcial

```sql
create unique index concurrently if not exists interacoes_idempotencia_uidx
  on public.interacoes (contato_id, tipo, dia_operacional)
  where contato_id is not null;
```

- **parcial** (`where contato_id is not null`): interação solta de empresa, sem
  contato, nunca colide com outra — não há "mesmo contato" para comparar;
- **`concurrently`**: não bloqueia escrita. Com a tabela vazia é irrelevante
  hoje, mas o comando fica correto se a aplicação for adiada;
- `concurrently` **não pode rodar dentro de transação** — a migration precisa
  disso em statement próprio.

## 5. `INSERT ... ON CONFLICT`

O `SELECT`-depois-`INSERT` da aplicação some. A gravação vira uma operação só:

```sql
insert into public.interacoes (contato_id, empresa_id, tipo, data, responsavel_id,
                               canal, resultado, resumo, proxima_acao, proximo_followup)
values (...)
on conflict (contato_id, tipo, dia_operacional) where contato_id is not null
do nothing
returning id;
```

`DO NOTHING` e não `DO UPDATE`: a segunda tentativa é um engano, não uma
correção. Sobrescrever apagaria o resumo e o responsável do registro legítimo.

`returning id` distingue os dois casos sem uma consulta extra: **linha
retornada** = gravou; **nada** = já existia. A UI precisa dos dois textos
("Registrado" vs. "Já registrado hoje") — hoje ela só sabe dizer o primeiro.

**PostgREST:** `Prefer: resolution=ignore-duplicates` no `POST` produz o
`ON CONFLICT DO NOTHING` sem precisar de RPC. Verificar na aplicação se o
retorno vazio é distinguível do erro; se não for, usar RPC dedicada.

## 6. Comportamento do CRM

- `prepararRegistroInteracao` **não muda** — continua validando responsável,
  não inferindo canal e não inventando prazo;
- as três camadas atuais de aplicação **permanecem**: evitam a ida ao banco no
  caso comum e dão resposta imediata. O banco vira a última linha de defesa, não
  a primeira;
- `useRegistrarInteracao` passa a distinguir gravou/já existia pelo `returning`
  e mostra o toast correspondente;
- o `SELECT` prévio (`jaRegistradaHoje`) pode ser mantido como atalho de UI —
  ele deixa de ser a garantia.

## 7. Comportamento da extensão

- desbloquear `EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL` **só depois** de F
  aplicada e verificada;
- a extensão usa o mesmo caminho (`ON CONFLICT DO NOTHING`) e a mesma chave;
- `prepararRegistroInteracaoExt` já produz payload idêntico ao do CRM (paridade
  travada em `modeloComercialSync.test.ts`) — nada muda nele;
- o teste de paridade passa a cobrir também o tratamento do "já existia".

## 8. Compatibilidade com registros existentes

`interacoes` tem **zero linhas ligadas a contato**. Ainda assim, a migration
não pode assumir isso:

1. antes de criar o índice, contar duplicatas:

```sql
select contato_id, tipo, ((data at time zone 'America/Sao_Paulo'))::date as dia, count(*)
from public.interacoes
where contato_id is not null
group by 1, 2, 3
having count(*) > 1;
```

2. se retornar qualquer linha, **parar**: a limpeza é decisão humana (qual
   registro sobrevive), nunca automática numa migration;
3. a coluna gerada é calculada para todas as linhas existentes no `ALTER` — em
   tabela vazia, instantâneo.

## 9. RLS

A policy atual é `for all using (auth.uid() is not null) with check (auth.uid()
is not null)`.

- coluna gerada e índice **não interagem com RLS** — não é preciso alterar
  policy nenhuma;
- `ON CONFLICT DO NOTHING` respeita RLS normalmente: uma linha invisível para o
  usuário por RLS ainda causa conflito no índice (o índice é global). Isso é o
  comportamento correto aqui, já que a policy atual não segmenta por usuário;
- **se a RLS um dia passar a segmentar por responsável**, revisar: o usuário
  receberia "já existe" sobre uma linha que não pode ver. Registrar isso como
  condição a reavaliar, não como problema atual.

## 10. Feature flag

`schemaFlags.ts` ganha:

```ts
export const IDEMPOTENCIA_INTERACOES_DISPONIVEL = false;
```

- `false`: caminho atual (`SELECT` + `INSERT`), nada muda;
- `true`: `ON CONFLICT` + tratamento de "já existia".

Mesmo padrão de `VERIFICACOES_ACEITE_DISPONIVEL`. A flag existe para que o
código possa ser mesclado e testado antes da migration, e para que um rollback
não exija reverter código.

## 11. Ordem segura de implantação

1. mesclar o código com a flag em `false` — nada muda em produção;
2. rodar a consulta de duplicatas (§8) e registrar o resultado;
3. aplicar a migration (coluna gerada + índice), **com autorização explícita**;
4. verificar: coluna existe, índice existe e é único, `\d interacoes` confere;
5. virar a flag para `true` no CRM;
6. exercitar o registro de interação **num contato de teste**, verificando que a
   segunda tentativa devolve "já registrado" e não cria linha;
7. só então liberar `EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL`.

Cada passo é reversível sozinho. Nenhum deles depende do seguinte ter sido feito.

## 12. Rollback

| Passo         | Como desfazer                                                |
| ------------- | ------------------------------------------------------------ |
| flag `true`   | voltar para `false` — efeito imediato, sem tocar o banco     |
| índice único  | `drop index concurrently interacoes_idempotencia_uidx;`      |
| coluna gerada | `alter table public.interacoes drop column dia_operacional;` |

Nenhum dos três perde dado: a coluna é derivada de `data`, e o índice não guarda
informação própria. O rollback é seguro em qualquer ordem, desde que a flag volte
a `false` primeiro (senão a aplicação usa `ON CONFLICT` num índice que sumiu).

## 13. Testes

**Antes da migration** (rodam com a flag em `false`, sem banco):

- a chave que a aplicação calcula é idêntica à que o índice imporia —
  `(contato_id, tipo canônico, dia em America/Sao_Paulo)`;
- `dia_operacional` derivado na aplicação bate com a expressão SQL para
  timestamps de virada de dia (23:30 e 00:30 de Brasília, e o equivalente em
  UTC);
- paridade CRM ↔ extensão do payload **e** da chave (já existe, estender).

**Depois da migration** (ambiente de teste, nunca produção):

- dois `INSERT` do mesmo fato: o segundo não cria linha e é distinguível;
- `INSERT` do mesmo tipo em dias diferentes: os dois entram;
- `INSERT` com `contato_id` nulo duas vezes: os dois entram (índice parcial);
- horário de virada: 23:30 e 00:30 de Brasília são dias diferentes.

**Teste que não existe hoje e precisa existir:** um que force a corrida — duas
requisições simultâneas do mesmo fato — e confirme que exatamente uma linha
sobrevive. É a razão de ser da proposta; sem esse teste, ela não está verificada.

## 14. O que esta especificação NÃO decide

- se os tipos de comunicação (ligação, e-mail) devem ficar fora do índice (§3);
- se o retorno do PostgREST distingue "não inseriu" de erro sem RPC (§5);
- a data de aplicação.

Nenhuma migration foi criada. Nenhum arquivo `supabase/migrations/` foi tocado.
