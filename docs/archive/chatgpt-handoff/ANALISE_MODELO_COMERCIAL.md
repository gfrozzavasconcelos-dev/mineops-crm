# Análise: modelo comercial, áreas cumulativas, sincronização e duplicados

Rodada 1 — **diagnóstico e planejamento apenas**. Nenhum código, dado, migration,
RLS ou deploy alterado. Data: 2026-08-04.

Toda afirmação abaixo tem arquivo e linha. Onde não pude confirmar, está escrito
`[NÃO CONFIRMADO]`.

---

## 1–2. Estado confirmado do projeto

```
branch:  feature/ui-redesign
HEAD:    c737578  fix(extensao): so pula de keyword com fim de lista PROVADO
status:  ?? CHATGPT.md
         ?? docs/chatgpt-handoff/
```

Árvore limpa fora desses dois não-rastreados. 22 migrations em
`supabase/migrations/`. 13 tabelas em `src/integrations/supabase/types.ts`.

**Flags de schema** (`src/lib/crm/schemaFlags.ts`):

| Flag                             | Valor       | Migration                                 |
| -------------------------------- | ----------- | ----------------------------------------- |
| `PERDA_MOTIVOS_DISPONIVEL`       | `true`      | aplicada 2026-07-14                       |
| `PRAZO_OPORTUNIDADES_DISPONIVEL` | `true`      | aplicada 2026-07-14                       |
| `VERIFICACOES_ACEITE_DISPONIVEL` | `true`      | aplicada 2026-07-15                       |
| `SERVICOS_PRODUTOS_DISPONIVEL`   | **`false`** | `20260717090000` criada, **não aplicada** |

**Achado 0 — inconsistência de documentação (risco real).**
`supabase/migrations/20260724100000_rls_exige_autenticacao.sql:1-2` diz
`NAO APLICADA ainda neste arquivo`, mas `docs/claude/current-state.md:63`
registra, com verificação ao vivo por REST, que **a RLS está aplicada em
produção**. O cabeçalho da migration está desatualizado. Quem ler só o arquivo
conclui o contrário do real. Correção de comentário, custo zero, sem migration.

`20260719100000_contatos_linkedin_chave_nome_normalizado.sql` — colunas
`linkedin_chave`/`nome_normalizado` existem em `types.ts` e a doc registra
**não aplicada**. `[NÃO CONFIRMADO]` nesta sessão (exigiria leitura do banco).

---

## 3. Diagnóstico comercial

A régua atual **não consegue** responder a maioria dos 30 critérios de aceitação,
por um motivo estrutural único: `contatos.status` é **uma** coluna de texto que
carrega simultaneamente estado de conexão, comunicação e situação comercial.

Evidências diretas:

- `src/lib/crm/situacao.ts:274` — `isAbordado(status) = status !== "Não abordado"`.
  Ou seja: **convite enviado já conta como "abordado"**. É a conflação central.
- `src/lib/crm/situacao.ts:258` — `STATUS_MENSAGEM_OU_ALEM` inclui
  `1º MENSAGEM ENVIADA`, e `isAbordagemEfetiva` (linha 581) chama isso de
  "abordagem comercial efetiva". **Contradiz a regra fundamental confirmada pelo
  usuário**: a 1ª mensagem é apresentação, não abordagem comercial.
- Como `status` é único, um contato **não pode** estar simultaneamente
  "conectado", "com apresentação enviada" e "sem abordagem comercial" — que é
  exatamente o estado real da maior parte da base.
- Não existe nenhuma coluna de `apresentacao_em`, `abordagem_em`, nem
  responsável por etapa. Perguntas 5, 6, 9, 10 dos critérios de aceitação
  (`quem enviou`, `quando`, `quem abordou`, `quando`) são **hoje irrespondíveis**.

Consequência prática: a distinção que o negócio precisa (relacionamento vs.
proposta de conversa) não existe no dado, então nenhuma tela, filtro ou
indicador pode produzi-la.

**Volumetria por status: `[NÃO CONFIRMADO]`.** Exigiria ler dados reais. Não fiz
por decisão (Seção 4 do `CLAUDE.md` e restrição desta rodada). É o **primeiro
insumo** que o plano de migração precisa — proposta de script dry-run na Seção 24.

---

## 4. Diagnóstico técnico

**O que está bem** (e deve ser reaproveitado, não reescrito):

1. **Centralização real.** `src/lib/crm/situacao.ts` (765 linhas) é fonte única
   de fato: o projeto já corrigiu várias "duas réguas divergentes" e documenta
   cada correção no próprio arquivo. A refatoração tem superfície grande mas
   **um** ponto de entrada.
2. **`interacoes` já existe** (`types.ts:315`) com exatamente a forma do modelo-alvo:
   `tipo, data, canal, responsavel_id, resultado, resumo, proxima_acao,
proximo_followup, contato_id, empresa_id`. **Não precisa de tabela nova para
   o log de eventos.**
3. **`historico_transicoes_status` já existe** (`types.ts:254`):
   `status_anterior, status_novo, data_transicao, responsavel_id,
origem_alteracao`. É a **única fonte confiável de data** para o backfill.
4. **`proxima_acao_empresa` já existe** (`types.ts:653`): `descricao,
data_prevista, responsavel_id, origem, prioridade, contato_id, observacoes`.
5. **`inferirAreaContato` já calcula todas as áreas** que casam, com score, e
   devolve `alternatives: AreaOficial[]` (`areaClassifier.ts:286-289`) — e
   `inferirAreaPorCargo` (linha 311) **descarta essa informação**. A
   classificação cumulativa está ~80% pronta e nunca foi exposta.
6. **`contatos.canais_conversa text[]`** e `perda_motivos text[]` provam que o
   padrão multivalorado já funciona no schema e na UI.
7. **Lotes de 10 no LinkedIn já existem**: `TAMANHO_LOTE_LINKEDIN = 10`
   (`src/lib/crm/linkedinBatch.ts:47`) + `AbrirLinkedinsButton`.

**O que está estruturalmente insuficiente:**

| #   | Problema                                                                           | Evidência                                                                                                                  |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| T1  | `status` acumula 3 dimensões                                                       | `situacao.ts` inteiro                                                                                                      |
| T2  | `TIPO_INTERACAO` é genérico demais para o modelo                                   | `constants.ts:227` — `"Mensagem LinkedIn"`, `"Follow-up"`; não distingue apresentação de abordagem                         |
| T3  | **Atividade não é uma linha** — é derivada de `status` + `proximo_followup`        | `atividades.ts:130-133`, textual: "não existe uma linha de 'atividade' separada"                                           |
| T4  | **Uma única `proximo_followup` por contato** → cadências paralelas são impossíveis | `contatos.proximo_followup`, `atividades.ts:104-113`                                                                       |
| T5  | `area` é `string \| null` — monovalorada                                           | `types.ts` (contatos.Row)                                                                                                  |
| T6  | Classificação automática **sobrescreve área manual, por decisão documentada**      | `areaClassifier.ts:308-309`: "sobrescrevendo inclusive área já preenchida manualmente" — **conflita com o requisito novo** |
| T7  | Dedupe existe **só para importação**, nunca para a base já cadastrada              | `dedupe.ts:121` `analisarContatosParaImportar`                                                                             |
| T8  | Sem critério de telefone no dedupe                                                 | `dedupe.ts:96-102` (`LinhaContatoParaAnalise` só tem nome/linkedin/email/empresa)                                          |
| T9  | Extensão só invalida cache quando **ela própria** cria empresa                     | `LinkedIn Profile Extension/background.js:1090,1112`                                                                       |
| T10 | Cache de listas com TTL de 90s e **sem refresh forçado ao abrir seletor**          | `background.js:58` `CACHE_LISTAS_TTL_MS = 90_000`                                                                          |
| T11 | Nenhuma publication de Realtime em nenhuma migration                               | `grep -rn "realtime\|publication" supabase/migrations/` → vazio                                                            |
| T12 | `AbrirLinkedinsButton` só é usado em `AtividadesJanelaFixaView`                    | `grep` — não está na seção de não abordados                                                                                |

---

## 5. Inventário dos status

Fonte única e autoritativa: `STATUS_ABORDAGEM_OFICIAIS`
(`src/lib/crm/situacao.ts:17-34`) — 16 valores. São exatamente os 16 listados no
pedido. Cada um tem aliases de leitura para dado legado
(`STATUS_ABORDAGEM_ALIASES`, linha 91), e `normalizarStatusAbordagem` (linha 185)
faz fallback silencioso para `"Não abordado"` quando não reconhece
— `isStatusAbordagemReconhecido` (linha 197) existe justamente para relatar isso.

Espelhado na extensão por `npm run sync:extension-status` → bloco gerado em
`LinkedIn Profile Extension/linkedin-utils.js`. **Não editar o bloco.**

---

## 6–7. Fluxo atual e matriz de conversão

Fluxo real hoje (uma dimensão só):

```
Não abordado → Convite enviado → Conectado → 1º MENSAGEM → 2º MENSAGEM
             → Respondeu/Em conversa → Reunião → Oportunidade → Cliente | Perdido
```

Transições permitidas: `getTransicoesValidasStatus` (`atividades.ts:242`).

### Matriz de conversão proposta

| Status legado           | Natureza     | Conexão         | Comunicação          | Situação comercial      | Cadência     | Próxima ação                         | Resultado                  | Ambiguidade            |
| ----------------------- | ------------ | --------------- | -------------------- | ----------------------- | ------------ | ------------------------------------ | -------------------------- | ---------------------- |
| Não abordado            | inicial      | não_convidado   | —                    | sem_abordagem           | conexão      | Enviar convite                       | —                          | não                    |
| Convite enviado         | conexão      | convite_enviado | convite_enviado      | sem_abordagem           | conexão      | Verificar aceite (+2d)               | —                          | não                    |
| Conectado               | conexão      | conectado       | conexao_aceita       | sem_abordagem           | apresentação | Enviar apresentação **ou** abordagem | —                          | não                    |
| Não aceitou             | conexão      | nao_aceitou     | —                    | sem_abordagem           | conexão      | Verificar aceite (+7d)               | —                          | não                    |
| **1º MENSAGEM ENVIADA** | comunicação  | **conectado**   | apresentacao_enviada | **sem_abordagem**       | apresentação | Verificar resposta / follow-up       | —                          | **não** (regra fixada) |
| **2º MENSAGEM ENVIADA** | comunicação  | conectado       | **ambíguo**          | **ambíguo**             | ambíguo      | revisão manual                       | —                          | **SIM**                |
| Respondeu               | resposta     | conectado       | resposta_recebida    | em_conversa             | —            | Responder contato                    | respondeu                  | parcial¹               |
| Em conversa             | comercial    | conectado       | —                    | em_conversa             | —            | Definir próximo passo                | —                          | parcial¹               |
| E-mail enviado          | comunicação  | (preservar)     | email_enviado        | **ambíguo**             | —            | Verificar resposta                   | —                          | **SIM**²               |
| Apresentação enviada    | comunicação  | conectado       | material_enviado     | sem_abordagem³          | apresentação | Verificar resposta                   | —                          | parcial³               |
| Follow-up necessário    | cadência     | (preservar)     | —                    | (preservar)             | (preservar)  | Follow-up                            | —                          | **SIM**⁴               |
| Reunião agendada        | comercial    | conectado       | —                    | reuniao_agendada        | —            | Preparar reunião                     | —                          | não                    |
| Reunião realizada       | comercial    | conectado       | reuniao_realizada    | em_qualificacao         | —            | Revisar próximo passo                | —                          | não                    |
| Oportunidade criada     | comercial    | conectado       | —                    | convertido_oportunidade | —            | Revisar oportunidade                 | oportunidade               | não                    |
| Perdido                 | encerramento | (preservar)     | —                    | encerrado               | encerrada    | —                                    | perdido (+`perda_motivos`) | não                    |
| Cliente                 | encerramento | conectado       | —                    | cliente                 | encerrada    | —                                    | ganho                      | não                    |

¹ `Respondeu`/`Em conversa` não dizem **a que** o contato respondeu (apresentação
ou abordagem). Critério 8 ("foi abordado comercialmente?") fica indeterminado para
esses contatos sem consultar `interacoes`/`historico_transicoes_status`.
² `E-mail enviado` não diz se o e-mail era apresentação ou proposta de conversa.
³ `Apresentação enviada` = envio de **material**, não necessariamente proposta de
reunião. Sugiro tratar como apresentação, não como abordagem — **decisão do usuário**.
⁴ `Follow-up necessário` é um lembrete, não um estado — não deve virar situação
comercial. Sugiro migrar para próxima ação e **preservar** o status legado.

---

## 8. Tratamento de `1º MENSAGEM ENVIADA`

Exatamente como especificado, e é executável com o schema atual + colunas novas:

| Campo destino                 | Valor                                                                 | Fonte                                        |
| ----------------------------- | --------------------------------------------------------------------- | -------------------------------------------- |
| `conexao_estado`              | `conectado`                                                           | dedução fixa da regra                        |
| `conexao_aceite_em`           | data da transição para o status, **se existir**                       | `historico_transicoes_status.data_transicao` |
| `apresentacao_enviada_em`     | idem; **null** se não houver linha                                    | idem — **nunca inventar**                    |
| `apresentacao_responsavel_id` | `contatos.responsavel_id` atual                                       | preservar                                    |
| `abordagem_comercial_em`      | **null**                                                              | regra                                        |
| `situacao_comercial`          | `sem_abordagem_comercial`                                             | regra                                        |
| `canal`                       | `LinkedIn` **só se** confirmado (`canal_principal`/`canais_conversa`) | preservar                                    |
| próxima ação                  | Verificar resposta **ou** Follow-up da apresentação                   | regra                                        |
| `status` (legado)             | **inalterado**                                                        | histórico preservado                         |

Uma `interacao` de tipo `apresentacao_enviada` deve ser criada **somente** quando
houver data confiável e **não existir** interação equivalente (idempotência por
`contato_id + tipo + data`).

**Impacto que precisa de aceite explícito:** hoje `1º MENSAGEM ENVIADA` conta em
`STATUS_MENSAGEM_OU_ALEM`/`isAbordagemEfetiva`. Ao aplicar a regra correta, os
contadores **"Já abordados"**, **`/mensagens-enviadas`** e
`isContatoAbordagemEmAndamento` vão **cair**. É a correção pedida, mas muda
número em tela — não pode ser surpresa.

---

## 9. Tratamento de `2º MENSAGEM ENVIADA`

Sem inferência automática. Três caminhos, como pedido:

- retomada da apresentação → `follow_up_apresentacao_enviado`, mantém
  `sem_abordagem_comercial`;
- convite objetivo a reunião/conversa → `abordagem_comercial_enviada`, situação
  `abordado`, cria próxima ação de verificação de resposta;
- **sem evidência → `ambíguo`, fila de revisão manual, nunca inferir abordagem.**

Onde buscar evidência, em ordem: `interacoes.resumo`/`tipo` do contato →
`historico_transicoes_status.observacao` → `contatos.observacoes`. Se as três
estiverem vazias, é ambíguo. **Previsão honesta: a maioria cairá em ambíguo**,
porque não há hoje nenhum campo que registre o teor da mensagem.

Recomendação: `modelos_mensagem` (tabela existente, `types.ts:385`) passa a ser
referenciada em `interacoes.modelo_id`. Daí para frente a distinção é automática;
para o passado, é revisão manual. Sem isso, o problema se repete.

---

## 10. Novo fluxo de aceite

**Melhor notícia do diagnóstico:** a regra é **código puro e isolado** em
`src/lib/crm/verificacoesAceite.ts` (79 linhas), com constante única
`MAX_VERIFICACOES_ACEITE = 3` (linha 16).

Mudança pedida = `3 → 2` + intervalo da 2ª verificação de +2d para +7d +
renomear rótulo. **Sem migration. Sem backfill. Sem alteração de dado.**

| Etapa          | Hoje                        | Proposto                      |
| -------------- | --------------------------- | ----------------------------- |
| 1ª verificação | +2 dias                     | +2 dias (igual)               |
| 2ª verificação | +2 dias                     | **+7 dias**                   |
| 3ª verificação | existe                      | **não existe**                |
| Terminal       | `verificacoes_convite >= 3` | `>= 2`                        |
| Rótulo         | "3 verificações sem aceite" | **"Verificações sem aceite"** |

Pontos de código a mudar: `MAX_VERIFICACOES_ACEITE`;
`calcularProximoFollowupPorStatus` (`atividades.ts:108-109` — hoje `Não aceitou`
devolve +2d, precisa de +7d); `getRotuloReagendarCadencia` (linha 137); rótulo na
UI; comentário da coluna no banco (opcional, só comentário).

**Efeito colateral desejado:** contatos hoje com `verificacoes_convite = 2`
passam a ser terminais imediatamente e **saem das atrasadas** — é exatamente a
redução de volume pedida, e acontece sem escrever uma linha no banco.

**Aceite posterior** já é suportado: `reiniciarVerificacaoAceite()` (linha 76)
volta a 0, usado por "Convite aceito" e "Reativar acompanhamento". Só falta a UI
ofertar, na saída, **os dois caminhos** (apresentação **ou** abordagem direta).

---

## 11. Modelo-alvo

**Princípio: o log de eventos é a verdade; as colunas do contato são índice.**

Não propor uma máquina de estados paralela. `interacoes` já é o log. As colunas
novas em `contatos` são cache desnormalizado — necessárias porque o `CLAUDE.md`
exige paginação server-side e proíbe N+1, e filtrar "conectados sem mensagem"
por agregação de `interacoes` a cada listagem violaria as duas regras.

### Colunas novas em `contatos` (todas aditivas, nullable, reversíveis)

| Coluna                        | Tipo          | Para quê                                                                             |
| ----------------------------- | ------------- | ------------------------------------------------------------------------------------ |
| `conexao_estado`              | `text`        | não_convidado \| convite_enviado \| conectado \| nao_aceitou \| sem_aceite_encerrado |
| `conexao_convite_em`          | `timestamptz` | critério 1/3                                                                         |
| `conexao_aceite_em`           | `timestamptz` | critério 3                                                                           |
| `apresentacao_enviada_em`     | `timestamptz` | critério 4/6                                                                         |
| `apresentacao_responsavel_id` | `uuid`        | critério 5                                                                           |
| `apresentacao_followup_em`    | `timestamptz` | critério 7                                                                           |
| `abordagem_comercial_em`      | `timestamptz` | critério 8/10                                                                        |
| `abordagem_responsavel_id`    | `uuid`        | critério 9                                                                           |
| `abordagem_followup_em`       | `timestamptz` | critério 7                                                                           |
| `situacao_comercial`          | `text`        | critério 13                                                                          |
| `areas`                       | `text[]`      | áreas cumulativas                                                                    |
| `areas_manuais`               | `text[]`      | áreas nunca sobrescritas pelo classificador                                          |

`verificacoes_convite` / `verificacao_convite_em` **já existem**.
`proximo_followup`, `data_primeira_abordagem`, `data_ultima_interacao`,
`responsavel_id` **já existem** e são preservados.

### Vocabulário novo de `interacoes.tipo` (extensão de `TIPO_INTERACAO`)

`convite_enviado`, `conexao_aceita`, `apresentacao_enviada`,
`follow_up_apresentacao_enviado`, `abordagem_comercial_enviada`,
`follow_up_abordagem_enviado`, `resposta_recebida`, `material_enviado`,
`ligacao_realizada`, `reuniao_realizada`. Os valores atuais continuam válidos
como legado de leitura — mesmo padrão de alias já usado em `situacao.ts`.

Recomendo também `interacoes.modelo_id` (FK → `modelos_mensagem`), que é o que
torna a distinção apresentação/abordagem **automática de agora em diante**.

### `contatos.status`

Mantido, e **passa a ser derivado** para exibição/compatibilidade
(extensão, CSV, filtros legados). Nada deixa de funcionar no dia 1.

---

## 12–13. Áreas cumulativas — estado atual e proposta

**Estado atual confirmado:**

1. `inferirAreaContato` devolve `{ area, confidence, source, matchedTerms, alternatives }` — **já multi-área** (`areaClassifier.ts:207-213, 286-289`, piso `PISO_ALTERNATIVA = 0.45`).
2. `inferirAreaPorCargo` reduz a uma só (linha 311) — é o único consumidor real.
3. Armazenamento: `contatos.area` `text` monovalorado.
4. "Área principal" não existe como conceito nomeado — `area` é a única.
5. Campo multivalorado para área: **não existe**. Precedente existe (`canais_conversa`, `perda_motivos`, `tags`).
6. Extensão consome via bloco gerado (`npm run sync:extension-area` → `linkedin-utils.js`) + `shared/area-contato.json`; e a extensão de scraping via `regra-crm.js` (`npm run sync:extension-simul8`), com **teste de equivalência** (`src/lib/crm/simul8ScrSync.test.ts`).
7. Importação/exportação: `prepararContatoImportacao.ts` grava `area` única; CSV tem coluna `Área` única.
8. **Ajuste manual NÃO é preservado** — `areaClassifier.ts:308-309` documenta a decisão de sobrescrever. **Conflita com o requisito novo.**
9. `shared/area-contato.json` é gerado por `scripts/sync-extension-area.ts`.
10. Risco de dupla contagem: **real e alto** se `areas text[]` for filtrado com `.overlaps` sem `distinct` por id nos indicadores.

**Proposta:**

- `areas text[]` = conjunto efetivo; `area text` continua sendo a **principal**
  (maior confiança) → extensão, CSV e filtros atuais seguem funcionando sem tocar
  em nada no dia 1.
- `areas_manuais text[]` = o que o usuário marcou à mão. Conjunto efetivo =
  `união(areas_inferidas, areas_manuais)`. Reclassificar é **idempotente** e
  **nunca apaga** ajuste manual. Resolve o conflito do item 8 sem revogar a
  decisão original (cargo continua mandando no que é inferido).
- Nova função `inferirAreasContato(): AreaOficial[]` = `[area, ...alternatives]`,
  ordenada por confiança. **É só expor o que já é calculado.**
- Filtro: "qualquer uma" (`.overlaps`) e "todas" (`.contains`).
- Indicadores: contagem **sempre** com `count(distinct contato_id)`; a tabela de
  distribuição por área soma mais que o total de contatos **por definição** — a UI
  precisa dizer isso explicitamente, ou o número parecerá errado.
- Exibição em chips; CSV ganha coluna `Áreas` (separador `;`) **mantendo** `Área`.

---

## 14–16. Sincronização CRM ↔ extensão

**Estado atual:**

- Arquitetura correta já em vigor: `content.js` → mensagens → `background.js` → Supabase. Nenhum content script fala com o banco. Manter.
- Autenticação por Supabase Auth com sessão em `chrome.storage.local`, token renovado, sem `anon` para dados, sem `service_role`. Correto.
- Cache compartilhado entre abas em `chrome.storage.local`, TTL 90s (`background.js:58`).
- **Invalidação só acontece quando a própria extensão cria empresa** (`background.js:1112`).
- Nenhum Realtime em nenhum lugar.

**Consequência exata do que o usuário relatou:** empresa criada no CRM web leva
**até 90 s** para aparecer, e abrir o seletor **não** força atualização.

**Fase 1 — sob demanda (recomendada, sem autorização de banco):**

1. `LIST_EMPRESAS` aceita `{ forcar: true }` → ignora TTL. Seletor sempre chama com `forcar` no `onOpenChange`.
2. Revalidação _stale-while-revalidate_: devolve cache na hora e dispara refresh em segundo plano, notificando as abas quando muda (o painel atualiza sem recarregar).
3. **Coalescência de requisições**: uma promessa em voo por chave — resolve "não gerar várias consultas duplicadas simultâneas" (hoje N abas podem disparar N buscas ao expirar o TTL).
4. Broadcast `LISTAS_ATUALIZADAS` para todos os content scripts ativos.
5. Logout já limpa os caches (`background.js:382-389`) — manter e estender às chaves novas.

**Fase 2 — Realtime (exige autorização):**

`[NÃO CONFIRMADO]` se as tabelas estão na publication `supabase_realtime`. Não há
publication em migration alguma, e não consultei o banco. Habilitar exige
`alter publication` = alteração de banco = **autorização explícita**.

Desenho, quando autorizado: **uma** assinatura central em `background.js`
(`empresas`, `contatos`), nunca uma por aba; invalidação de cache no evento;
re-subscribe no `onStartup`/reinício do service worker (MV3 mata o worker — a
assinatura **não sobrevive**, e isso é a limitação central que torna a Fase 1
obrigatória de qualquer forma); reassinar após renovação de token.

**Avaliação honesta:** com service worker MV3 suspenso agressivamente, Realtime
puro é frágil. A Fase 1 bem feita entrega ~95% do valor percebido
("aparece sem recarregar") com risco muito menor. **Recomendo Fase 1 agora e
Realtime só depois de medido.**

---

## 17–18. Duplicados

**Estado atual:** `dedupe.ts` resolve **só importação**
(`analisarContatosParaImportar`, linha 121). Critérios: LinkedIn normalizado →
e-mail → nome+empresa, nessa ordem; detecta duplicata **dentro do próprio
arquivo**; marca `conflito` quando o mesmo LinkedIn está em outra empresa (linha 188) — bem feito. Índice único `contatos_linkedin_normalizado_uniq`
(migration `20260713120000`) previne repetição por LinkedIn no banco.

**O que não existe:** varredura da base já cadastrada, agrupamento por confiança,
comparação lado a lado, mesclagem, transferência de vínculos, auditoria de merge,
critério de telefone.

**Proposta:**

- Novo módulo `src/lib/crm/duplicados.ts` **reutilizando** os normalizadores de
  `dedupe.ts` (`normalizeLinkedinUrl`, `normalizeEmailChave`,
  `normalizeNomeChave`, `extrairSlugLinkedin`) — sem criar régua paralela.
  Acrescentar `normalizeTelefoneChave` (só dígitos, DDI/DDD tolerante).
- Níveis: `confirmado` (LinkedIn ou e-mail iguais) · `provavel` (telefone igual,
  ou nome+empresa iguais) · `possivel` (nome muito similar na mesma empresa) ·
  `homonimo` (nome igual, empresas diferentes, sem outro sinal) · `nao_duplicado`
  (marcado pelo usuário).
- Persistir a decisão "não são duplicados" — **senão o par volta a aparecer para
  sempre**. Tabela nova `contatos_nao_duplicados(a_id, b_id, decidido_por, em)`.
- Rota nova `/duplicados`, com comparação lado a lado e escolha do principal.
- **Mesclagem por RPC transacional** (`merge_contatos(principal, duplicado)`):
  repontar `interacoes`, `tarefa_contatos`, `negocios_contatos`,
  `historico_transicoes_status`, `proxima_acao_empresa`; unir `areas`,
  `canais_conversa`, `servicos_produtos`, `perda_motivos`; arquivar o duplicado
  (**arquivamento lógico antes de exclusão física**); gravar auditoria.
  Sem RPC não há atomicidade — um merge parcial que falhe no meio deixa vínculos
  órfãos. **Exige migration → autorização.**
- Idempotência: se o duplicado já está arquivado e repontado, repetir o merge não
  faz nada.

---

## 19. Estruturas reutilizáveis (não recriar)

| Necessidade                  | Já existe                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------- |
| Log de interações            | tabela `interacoes`                                                                             |
| Histórico de status          | `historico_transicoes_status` + `historico.ts`                                                  |
| Próxima ação                 | `proxima_acao_empresa`, `tarefas` + `tarefa_contatos`, `contatos.proximo_followup`              |
| Multi-área (cálculo)         | `inferirAreaContato().alternatives`                                                             |
| Padrão multivalorado         | `canais_conversa`, `perda_motivos`, `servicos_produtos`, `tags`                                 |
| Normalizadores de identidade | `dedupe.ts`                                                                                     |
| Contador de verificações     | `verificacoes_convite` (**coluna já aplicada**)                                                 |
| Motivos estruturados         | `MOTIVOS_PERDA` + `perda_motivos`                                                               |
| Lotes de 10 no LinkedIn      | `linkedinBatch.ts` + `AbrirLinkedinsButton`                                                     |
| Espelhamento CRM↔extensão    | `sync:extension-status`, `sync:extension-area`, `sync:extension-simul8` + teste de equivalência |
| Migration sem quebrar build  | padrão `schemaFlags.ts`                                                                         |
| Modelos de mensagem          | `modelos_mensagem`                                                                              |

---

## 20–22. Impacto em banco, UI e extensão

**Banco** (tudo aditivo, reversível, idempotente; **nada aplicado nesta rodada**):
M1 colunas de conexão/apresentação/abordagem/situação · M2 `areas`/`areas_manuais`

- índices GIN · M3 `interacoes.modelo_id` · M4 `contatos_nao_duplicados` ·
  M5 RPC `merge_contatos` · M6 (só se autorizado) publication de Realtime ·
  M7 comentário de `verificacoes_convite`.

**UI:** `situacao.ts` é o epicentro — as ~30 funções derivadas passam a ler as
colunas novas em vez de comparar strings de `status`. Novas colunas opcionais na
listagem de contatos (apresentação sim/não, abordagem sim/não, próxima ação,
prazo). Nova rota `/duplicados`. `/atividades` reorganizada nas 11 categorias
pedidas. Chips de área. Renomeação de "3 verificações sem aceite".
**Não sobrecarregar**: recomendo as colunas novas atrás do seletor de colunas já
existente, não todas visíveis por padrão.

**Extensão:** manter só ações manuais no LinkedIn. Exibir estado de conexão,
apresentação, abordagem, próxima ação e áreas cumulativas. Refresh sob demanda +
coalescência. Rodar `sync:extension-*` e o teste de equivalência a cada mudança
de régua. **`AbrirLinkedinsButton` já existe — só falta usá-lo na seção de não
abordados** (T12).

---

## 23–25. Transição, migração e ambíguos

**Transição em 4 fases, cada uma isolada e reversível:**

- **Fase A (código puro, zero banco):** novo fluxo de aceite (2 verificações),
  renomeação, refresh sob demanda na extensão, `AbrirLinkedinsButton` nos não
  abordados, correção do comentário da migration de RLS. **Nada disso depende de
  migration ou backfill.**
- **Fase B (colunas + escrita dupla):** aplicar M1/M2; passar a **gravar**
  `conexao_estado`/datas/`situacao_comercial`/`areas` junto com `status`, sem
  ainda **ler** delas. Base nova nasce correta; nada muda em tela.
- **Fase C (backfill do legado):** dry-run → relatório → autorização → escrita
  em lotes.
- **Fase D (virar a leitura):** `situacao.ts` passa a derivar das colunas novas;
  `status` fica só exibição/compatibilidade.

**Migração — regras não negociáveis:** dry-run por padrão, flag explícita para
escrever, idempotente, em lotes com retomada, **nunca inventar data nem
responsável**, nunca duplicar interação, ambíguos para revisão manual, contagens
completas, rollback. Padrão a seguir: `scripts/backfill-perdidos-contatos.ts`
(já existe e é dry-run por padrão).

**Contagens mínimas:** todas as 13 pedidas, e recomendo mais duas —
`total sem linha em historico_transicoes_status` (mede quanto do backfill ficará
sem data) e `total com interação conflitante`.

**Casos ambíguos previstos:** `2º MENSAGEM ENVIADA` (maioria) ·
`E-mail enviado` · `Respondeu`/`Em conversa` sem saber a que respondeu ·
`Apresentação enviada` (material vs. proposta) · `Follow-up necessário` ·
contatos sem `historico_transicoes_status` (sem data confiável) ·
contatos com `status` fora dos 16 oficiais (hoje viram `"Não abordado"` em
silêncio — `isStatusAbordagemReconhecido` deve ser usado para listá-los antes) ·
`verificacoes_convite = 2` na virada da regra.

---

## 26. Riscos

| #   | Risco                                                                  | Gravidade                       | Mitigação                                                    |
| --- | ---------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------ |
| R1  | Indicadores caem ao aplicar a regra correta de "abordado"              | **Alta** (confiança do usuário) | Aceite explícito + antes/depois no dry-run                   |
| R2  | Dupla contagem por área cumulativa                                     | Alta                            | `count(distinct)` obrigatório + rótulo na UI                 |
| R3  | Backfill inventar data/responsável                                     | Alta                            | `null` quando não há fonte; jamais heurística de data        |
| R4  | Merge parcial deixando vínculo órfão                                   | Alta                            | RPC transacional; sem RPC, não liberar merge                 |
| R5  | `situacao.ts` tem ~30 funções acopladas a `status`                     | Média                           | Escrita dupla (Fase B) antes de virar leitura                |
| R6  | Regra divergir entre CRM e extensão                                    | Média                           | Só via `sync:extension-*` + teste de equivalência            |
| R7  | Realtime frágil com service worker MV3                                 | Média                           | Fase 1 sob demanda primeiro                                  |
| R8  | Exclusão acidental de contato com histórico                            | Alta                            | Arquivamento lógico + impacto exibido                        |
| R9  | `SERVICOS_PRODUTOS_DISPONIVEL = false` — edição descartada em silêncio | Média                           | Já há `garantirPatchNaoVazio`; decidir se aplica a migration |
| R10 | Cabeçalho da migration de RLS contradiz a realidade                    | Baixa (alta se induzir erro)    | Corrigir comentário                                          |

---

## 27. Decisões necessárias do usuário

| #   | Decisão                                                          | Recomendação                                                         |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------- |
| D1  | `Apresentação enviada` conta como apresentação ou abordagem?     | **Apresentação**                                                     |
| D2  | `E-mail enviado` → ambíguo ou apresentação?                      | **Ambíguo** (revisão manual)                                         |
| D3  | `Respondeu`/`Em conversa` sem saber a que respondeu              | Situação `em_conversa`, abordagem `indeterminada`                    |
| D4  | Classificação automática pode sobrescrever área manual?          | **Não** — união com `areas_manuais` (revoga `areaClassifier.ts:308`) |
| D5  | Aceitar queda dos contadores de "abordados"?                     | **Sim** — é a correção pedida                                        |
| D6  | Aplicar migration de `servicos_produtos` (parada há ~2 semanas)? | **Sim**, separado deste escopo                                       |
| D7  | Autorizar Realtime (`alter publication`)?                        | **Não agora** — Fase 1 primeiro                                      |
| D8  | Autorizar RPC de merge?                                          | **Sim**, sem ela não há merge seguro                                 |
| D9  | Nomes finais da régua de situação comercial                      | Confirmar a lista da Seção 11                                        |
| D10 | `verificacoes_convite = 2` vira terminal na virada?              | **Sim** — é a redução de volume pedida                               |
| D11 | Ler volumetria de status no banco (só leitura)                   | **Autorizar** — insumo obrigatório do plano                          |

---

## 28. Melhorias adicionais encontradas (não previstas no pedido)

| ID  | Melhoria                                                                        | Evidência                                   | Impacto comercial                       | Impacto técnico   | Risco | Esforço | Dependências | Prior. | Recomendação              |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------- | ----------------- | ----- | ------- | ------------ | ------ | ------------------------- |
| A1  | Reusar `AbrirLinkedinsButton` na seção de não abordados                         | usado só em `AtividadesJanelaFixaView`      | Alto (pedido explícito, já pronto)      | Nenhum            | Baixo | XS      | —            | **P0** | Obrigatório               |
| A2  | Corrigir cabeçalho da migration de RLS                                          | `20260724100000:1` vs `current-state.md:63` | —                                       | Evita erro grave  | Baixo | XS      | —            | **P0** | Obrigatório               |
| A3  | Coalescência de requisições no cache da extensão                                | `background.js:1039-1058`                   | Médio                                   | Menos carga       | Baixo | S       | —            | **P1** | Recomendado               |
| A4  | Relatar status não reconhecidos em vez de virar "Não abordado"                  | `situacao.ts:185-201`                       | Alto (dado invisível)                   | Baixo             | Baixo | S       | —            | **P1** | Recomendado               |
| A5  | `interacoes.modelo_id` → distinção automática apresentação/abordagem            | `modelos_mensagem` existe, não referenciada | **Alto** (impede o problema de repetir) | Migration aditiva | Baixo | M       | M3           | **P1** | Recomendado               |
| A6  | Decidir sobre `servicos_produtos` (flag `false` há semanas)                     | `schemaFlags.ts:126`                        | Médio                                   | Remove dívida     | Baixo | S       | D6           | **P1** | Recomendado               |
| A7  | Critério de telefone no dedupe                                                  | `dedupe.ts:96`                              | Médio                                   | Baixo             | Baixo | S       | —            | **P2** | Recomendado               |
| A8  | Persistir "não são duplicados"                                                  | não existe                                  | Médio (evita retrabalho eterno)         | Tabela nova       | Baixo | S       | M4           | **P2** | Recomendado               |
| A9  | Índice GIN em `areas` antes de filtrar                                          | —                                           | —                                       | Evita seq scan    | Baixo | XS      | M2           | **P2** | Obrigatório junto com M2  |
| A10 | `data_ultima_interacao` derivada de `interacoes` (hoje pode divergir)           | coluna existe, sem trigger                  | Médio                                   | Consistência      | Médio | M       | —            | **P3** | Futuro                    |
| A11 | Unificar `proxima_acao_empresa` × `tarefas` × `proximo_followup` (3 mecanismos) | `types.ts:653,816`; `atividades.ts`         | Médio (confusão de UX)                  | **Reduz dívida**  | Médio | L       | Fase D       | **P3** | Futuro — mas decidir cedo |
| A12 | Rótulo explícito de "soma > total" na distribuição por área                     | —                                           | Médio (evita "número errado")           | —                 | Baixo | XS      | M2           | **P2** | Recomendado               |

---

## 29. Backlog priorizado

**P0 — código puro, sem banco, sem dado (pode começar já)**

1. Novo fluxo de aceite: 2 verificações, 2ª em +7 dias, sem 3ª (`verificacoesAceite.ts`, `atividades.ts`).
2. Renomear para "Verificações sem aceite".
3. Refresh sob demanda + coalescência na extensão.
4. A1 — `AbrirLinkedinsButton` nos não abordados.
5. A2 — corrigir cabeçalho da RLS.
6. Script **dry-run** de volumetria e matriz de conversão (só leitura, sob D11).

**P1 — modelo (exige migration autorizada)** 7. M1 colunas de conexão/apresentação/abordagem/situação. 8. Escrita dupla (Fase B). 9. M2 `areas`/`areas_manuais` + GIN; expor `inferirAreasContato()`. 10. M3 + A5 `interacoes.modelo_id`; novos tipos de interação. 11. A4 relatar status desconhecidos.

**P2 — duplicados e áreas na ponta** 12. `duplicados.ts` + `/duplicados` (comparação, sem merge). 13. M4 + A8 persistir "não duplicado"; A7 telefone. 14. M5 RPC de merge + auditoria + arquivamento lógico. 15. Chips de área, filtros "qualquer/todas", A9, A12.

**P3 — virada e consolidação** 16. Fase C backfill (dry-run → autorização → lotes). 17. Fase D virar a leitura; `status` só exibição. 18. Atividades nas 11 categorias; indicadores novos. 19. A10, A11.

---

## 30. Menor primeira implementação segura

**Item 1 do P0, isolado: o novo fluxo de aceite.**

Por quê: resolve sozinho o objetivo 4 (volume excessivo de verificações); é
**código puro**; a regra já está isolada e testada em 79 linhas; **não precisa de
migration, backfill nem alteração de dado**; contatos hoje em
`verificacoes_convite = 2` saem das atrasadas imediatamente; reversível trocando
uma constante de volta.

Arquivos: `src/lib/crm/verificacoesAceite.ts`, `src/lib/crm/atividades.ts`
(2 funções), rótulo na UI, `src/lib/crm/verificacoesAceite.test.ts`.

Teste: 1ª verificação em +2d · 2ª em +7d · **inexistência de 3ª** · terminal em 2 ·
saída de atrasadas · aceite posterior volta a 0 e oferece **os dois** caminhos ·
idempotência de clique duplo.

---

## 31–33. Comandos, arquivos e git status

**Comandos:** `git branch --show-current`, `git status --short`, `git log --oneline -1`,
`ls supabase/migrations`, `grep`/`awk`/`sed` de leitura sobre `src/` e
`supabase/migrations/`. **Nenhum** comando de escrita, migration, backfill,
deploy ou acesso a dados reais. Nenhum arquivo de segredo aberto.

**Arquivos consultados:** `CLAUDE.md` · `docs/claude/current-state.md` ·
`src/lib/crm/{situacao,atividades,verificacoesAceite,schemaFlags,areaClassifier,dedupe,constants,historico,prepararContatoImportacao,linkedinBatch}.ts` ·
`src/integrations/supabase/types.ts` · `supabase/migrations/{20260715130000,20260724100000}*.sql` ·
`src/routes/` (listagem) · `src/components/atividades/AbrirLinkedinsButton.tsx` ·
`LinkedIn Profile Extension/background.js`.

**Git status final:** idêntico ao inicial —
`?? CHATGPT.md`, `?? docs/chatgpt-handoff/` (+ este arquivo).
Nenhum arquivo rastreado modificado.

---

## Veredito: PROPOSTA AJUSTADA

O modelo conceitual do pedido está **correto e é o alvo certo**. Ajusto três
pontos, com evidência:

**Ajuste 1 — `interacoes` em vez de estrutura nova; colunas do contato como índice, não como verdade.**
_Evidência:_ `types.ts:315` — a tabela já tem `tipo/data/canal/responsavel_id/resultado/proxima_acao`.
_Ganho:_ menos migration, histórico já existente aproveitado.
_Risco:_ `TIPO_INTERACAO` precisa vocabulário novo (aditivo).
_Esforço:_ menor que criar tabela.
_Dados:_ nenhum reescrito. _Comercial:_ nenhum. _Extensão:_ nenhum no dia 1.

**Ajuste 2 — áreas cumulativas como `união(inferidas, manuais)`, com `area` preservada como principal.**
_Evidência:_ `alternatives` já é calculado (`areaClassifier.ts:286`); e
`areaClassifier.ts:308-309` hoje **manda sobrescrever área manual**, o que
contradiz o requisito — precisa ser revogado explicitamente (D4).
_Ganho:_ reclassificação idempotente que nunca apaga trabalho manual; extensão,
CSV e filtros atuais continuam funcionando sem alteração.
_Risco:_ dupla contagem se `count(distinct)` for esquecido (R2).
_Esforço:_ baixo. _Dados:_ aditivo. _Extensão:_ só ganha as áreas extras.

**Ajuste 3 — Realtime depois, não agora.**
_Evidência:_ nenhuma publication em migration; MV3 encerra o service worker e
mata a assinatura; o TTL de 90 s e a falta de refresh forçado
(`background.js:58,1090`) **já explicam por completo** o sintoma relatado.
_Ganho:_ ~95% do valor percebido sem tocar em configuração de banco.
_Risco:_ sem Realtime, mudança feita em outra máquina só aparece na próxima
abertura de painel/seletor — aceitável para uso individual, a reavaliar se a
equipe crescer.
_Esforço:_ baixo. _Dados:_ nenhum. _Comercial:_ nenhum.

Mantenho **integralmente**, sem ajuste: as 15 distinções comerciais, a regra
fundamental (conectado ≠ mensagem; apresentação ≠ abordagem), o tratamento de
`1º MENSAGEM ENVIADA`, o tratamento em três caminhos de `2º MENSAGEM ENVIADA`,
o novo fluxo de aceite (2 verificações), a renomeação, os dois caminhos
comerciais (padrão e direto), e todas as regras de mesclagem e exclusão.

**Aguardando autorização.** Nada será implementado antes da sua aprovação, e as
decisões D1–D11 precisam de resposta antes da Fase B.
