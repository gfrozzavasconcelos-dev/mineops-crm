# Auditoria Geral — CRM SIMUL8 (EC Projetos)

> Auditoria técnica de diagnóstico. **Nenhuma correção foi aplicada nesta etapa** —
> apenas leitura de código, leitura de dados (nenhum insert/update/delete/upsert),
> `npm run build` e `npm run lint`. Nenhuma migration foi rodada. Nenhum dado real,
> credencial ou segredo é reproduzido neste documento.
>
> Branch: `desenvolvimento-crm`. Build: sucesso. Lint: rodou, resultado discutido na
> Seção 7 (achado F-14 — ver nota importante sobre ruído de CRLF).

---

## 1. Resumo executivo

**Estado geral:** o CRM está funcional e a migração para o novo Supabase
(`mineops-crm`) foi bem-sucedida — dados íntegros, schema completo, canais de
conversa e negócios operacionais, performance e estados de loading já corrigidos
numa tarefa anterior. A base de código é organizada, com lógica comercial
centralizada (`situacao.ts`, `negocios.ts`) bem documentada e consistentemente
reutilizada na maior parte das telas.

Esta auditoria encontrou **2 problemas críticos novos** (não identificados em
tarefas anteriores), ambos ligados ao módulo **Importar/Exportar**, e um conjunto de
problemas de severidade alta relacionados a **tratamento de erro** (páginas que
ficam presas em "Carregando…" ou mascaram erro como "vazio") e a **segurança**
(RLS aberta — já conhecida, mas vale reforçar).

**Principais riscos:**

1. A exportação de Contatos em `/importar` carrega só os primeiros 1000 de 2866
   contatos (sem paginação) — quem usa esse botão pensando estar exportando a base
   toda está, na prática, perdendo ~65% dos dados silenciosamente.
2. Oportunidades importadas via CSV sem a coluna "Etapa" recebem um valor
   (`"Lead identificado"`) que não existe mais no Kanban — ficam invisíveis na tela,
   mas continuam contando no valor total do pipeline exibido no cabeçalho,
   inflando um número comercial sem que ninguém consiga encontrar a origem.
3. Quatro páginas (Dashboard, Contato, Empresa e Negócio individuais) ficam presas
   em "Carregando…" para sempre se a consulta falhar — não há distinção entre
   "carregando" e "erro" nessas telas específicas (as páginas de listagem já foram
   corrigidas numa tarefa anterior; as de detalhe, não).
4. O Dashboard mascara falha de rede nas consultas de empresas/tarefas como
   "0 registros" em vez de erro — o mesmo tipo de problema que já causou confusão
   anteriormente ("a base está vazia?" / "a migração falhou?").
5. RLS totalmente aberta (`USING (true)`) em todas as tabelas — a chave anônima tem
   hoje o mesmo poder de leitura/escrita que a service_role para dados comerciais.

**Recomendação geral:** nenhum desses achados exige parar o uso comercial do CRM
hoje — a operação diária (Dashboard, Contatos, Empresas, edição inline) funciona
corretamente. Mas os 2 achados críticos (exportação truncada e oportunidades
"fantasma") devem ser corrigidos antes que alguém tome uma decisão comercial com
base num número ou numa exportação incompleta.

---

## 2. Matriz de achados

| ID   | Módulo                                                     | Tipo                          | Severidade                          | Impacto comercial                                                       | Esforço                   | Risco de mexer |
| ---- | ---------------------------------------------------------- | ----------------------------- | ----------------------------------- | ----------------------------------------------------------------------- | ------------------------- | -------------- |
| F-01 | Importar/Exportar                                          | Dados / Bug                   | **Crítica**                         | Exportação de contatos incompleta e enganosa                            | Baixo                     | Baixo          |
| F-02 | Oportunidades / Importar                                   | Regra comercial / Bug         | **Crítica**                         | Pipeline com valor inflado por registros invisíveis                     | Baixo                     | Baixo          |
| F-03 | Segurança / Supabase                                       | Segurança                     | Alta                                | Exposição total de dados comerciais via anon key                        | Alto (decisão de produto) | Alto           |
| F-04 | Importar/Exportar                                          | Dados                         | Alta                                | Risco de contatos duplicados sem empresa/LinkedIn                       | Médio                     | Baixo          |
| F-05 | Dashboard / Empresas / Contatos / Negócios (detalhe)       | Bug / Usabilidade             | Alta                                | Tela presa em "Carregando…" sem explicação ao usuário                   | Baixo                     | Baixo          |
| F-06 | Dashboard                                                  | Bug                           | Alta                                | Números do Dashboard podem cair para 0 silenciosamente em erro de rede  | Baixo                     | Baixo          |
| F-09 | Contatos / Tarefas / Oportunidades / Negócios / Interações | Arquitetura / Bug             | Alta (agravado por F-perf anterior) | Dropdown de contato pode faltar `empresa_id` por até 30s após navegação | Baixo                     | Baixo          |
| F-07 | Contatos (classificação)                                   | Arquitetura / Regra comercial | Média                               | Sugestão de prioridade pode divergir da classificação oficial           | Médio                     | Médio          |
| F-08 | Contatos / Empresas / Negócios (arquivos)                  | Arquitetura                   | Média                               | Maior custo/risco de manutenção, não afeta usuário final                | Alto                      | Médio          |
| F-10 | Oportunidades / Negócios                                   | Performance / Arquitetura     | Baixa (hoje)                        | Nenhum hoje — risco cresce com o volume                                 | Médio                     | Médio          |
| F-11 | StatusBadge                                                | Dados / Arquitetura           | Baixa                               | Nenhum funcional — clareza de código                                    | Baixo                     | Baixo          |
| F-12 | Contatos (schema)                                          | Dados                         | Baixa                               | Nenhum — campo morto                                                    | Baixo                     | Baixo          |
| F-13 | Configurações                                              | Usabilidade / Produto         | Baixa/Média                         | Status não é autoadministrável como o CLAUDE.md prevê                   | Alto                      | Médio          |
| F-14 | Ferramental (lint)                                         | Processo                      | Baixa                               | Lint hoje não é útil para pegar regressões reais                        | Baixo                     | Baixo          |
| F-15 | Contatos / Empresas / Negócios (hooks)                     | Bug (potencial)               | Baixa                               | Casos extremos de estado desatualizado em filtros                       | Baixo                     | Baixo          |
| F-16 | Importar/Exportar                                          | Segurança / Processo          | Informativo                         | —                                                                       | —                         | —              |

---

## 3. Problemas críticos

### F-01 — Exportação de Contatos trunca em 1000 de 2866 registros

**Evidência:** `src/routes/importar.tsx:26-29`

```ts
const { data: contatos = [] } = useQuery({
  queryKey: ["contatos"],
  queryFn: async () => (await supabase.from("contatos").select("*").order("nome")).data ?? [],
});
```

Sem `.range()`, o PostgREST limita a resposta a 1000 linhas por padrão. A base tem
2866 contatos — o botão "Exportar Contatos" gera um CSV com apenas os primeiros
~1000 por ordem alfabética de nome, sem qualquer aviso.

**Causa provável:** este componente foi escrito antes da base crescer além de
1000 registros, ou copiado de um padrão mais simples sem o cuidado de paginação já
aplicado em `fetchAllRows` (usado em outras telas).

**Consequência real:** qualquer exportação para análise externa, backup manual ou
compartilhamento com terceiros fica incompleta sem nenhum sinal de alerta.

**Recomendação:** trocar por `fetchAllRows` (já existe em `src/lib/crm/fetchAll.ts`
e é usado em várias outras telas) nas 5 queries deste arquivo (`contatos`,
`empresas` já está OK por ter só 45 linhas, mas `contatos` precisa do fix; revisar
também `interacoes`/`tarefas`/`oportunidades`, hoje pequenas mas sem essa garantia
para o futuro).

---

### F-02 — Oportunidades importadas sem "Etapa" ficam invisíveis mas contam no pipeline

**Evidência:** `src/routes/importar.tsx:230`

```ts
etapa: r["Etapa"] ?? "Lead identificado",
```

`"Lead identificado"` foi deliberadamente removida de `ETAPAS_FUNIL`
(`src/lib/crm/constants.ts:84-88`, com comentário explícito: _"'Lead identificado' e
'Abordagem iniciada' foram removidas por pertencerem à prospecção de Contatos"_).

O Kanban de `/oportunidades` (`src/routes/oportunidades.tsx:124`) renderiza uma
coluna por item de `ETAPAS_FUNIL` e filtra `opsFiltradas.filter(o => o.etapa ===
etapa)` — uma oportunidade com etapa `"Lead identificado"` **não aparece em nenhuma
coluna**.

Porém, o cálculo do pipeline (`oportunidades.tsx:73`) é:

```ts
const totalPipeline = opsFiltradas.filter((o) => !["Ganho","Perdido"].includes(o.etapa))...
```

`"Lead identificado"` não está em `["Ganho","Perdido"]`, então **entra na soma do
pipeline exibido no cabeçalho**, mesmo sem nenhum card visível representando-a.

**Consequência real:** um registro "fantasma" — conta no número que a diretoria vê
("Pipeline: R$ X"), mas não pode ser encontrado, editado ou removido por ninguém
através da interface.

**Recomendação:** trocar o default para o primeiro valor real de `ETAPAS_FUNIL`
(`"Interesse confirmado"`), e adicionar uma migration de dados (fora desta etapa de
diagnóstico) para corrigir quaisquer oportunidades já existentes com etapas fora da
lista oficial, se houver.

---

## 4. Problemas de performance

A maior parte dos problemas de performance já foi corrigida numa tarefa anterior
desta mesma sessão (índices, `staleTime`, paginação de `/contatos`, estados de
loading das páginas de listagem). Os itens abaixo são novos ou remanescentes:

- **F-09 — Cache de "contatos-min" compartilhado entre páginas com formatos
  diferentes** (`src/routes/oportunidades.tsx` usa `select("id,nome")` sob a chave
  `["contatos-min"]`, enquanto `tarefas.tsx`/`interacoes.tsx` usam
  `select("id,nome,empresa_id")` sob a **mesma chave**). Antes da correção de
  performance anterior (que adicionou `staleTime: 30_000` globalmente), esse
  problema era mascarado porque toda montagem de componente refazia a busca
  imediatamente. Agora, navegar de Oportunidades para Tarefas dentro de 30 segundos
  pode mostrar contatos sem `empresa_id` por um instante, até o refetch em segundo
  plano corrigir. Não deixa o app quebrado, mas é um efeito colateral real do meu
  próprio ajuste anterior que vale registrar e corrigir (renomear as chaves para
  incluir as colunas buscadas, ex.: `["contatos-min", "id,nome"]`).
- **F-10 — `/oportunidades` e `/negocios` sem paginação server-side.** Hoje têm 2 e
  0 registros reais — nenhum impacto agora. Se a base de negócios crescer como a de
  contatos, a mesma classe de problema (carregar tudo no cliente) vai se repetir.
  Não é urgente, mas vale planejar antes de crescer.
- **Queries que buscam a tabela `contatos` inteira para agregação por empresa**
  (Dashboard, `/empresas`) permanecem necessárias — já documentado na tarefa
  anterior como limitação arquitetural aceitável (exigiria uma RPC/view no banco
  para eliminar, fora do escopo de "só índices").
- **Nenhuma query nova com `select("*")` desnecessário** foi encontrada nas telas
  de listagem principais além das já conhecidas em `/importar` (ver F-01).

---

## 5. Problemas de consistência comercial

- Dashboard, Empresas e Contatos usam a mesma fonte de verdade (`situacao.ts`) para
  abordado/não abordado/conversa ativa/encerrado — **consistentes entre si**,
  confirmado por leitura de código (não há regra duplicada nas 3 telas).
- Negócios usa sua própria régua (`negocios.ts`, com `STATUS_NEGOCIO_EM_ABERTO` etc.)
  — separada de Oportunidades por design, e o comentário no código deixa isso
  explícito. Não há confusão entre as duas entidades no código.
- **F-07 — Sugestão de prioridade manual usa uma régua diferente da oficial.**
  O botão "Sugerir prioridade" no diálogo de contato (`contatos/index.tsx:651-655`)
  chama `classificarContato()`, que usa listas de palavras-chave próprias
  (`LIDERANCA`, `AREAS_ALTA`, `DESCARTAR`, `TECNICO`, definidas só nesse arquivo,
  linhas 3-6 de `classify.ts`) — completamente separadas das listas usadas por
  `classificarAreaContato`/`classificarSenioridadeContato` (usadas em todo o resto
  do sistema, inclusive na importação de CSV). As duas podem divergir: um cargo que
  a importação classificaria como "Especialista" em área "Projetos" pode receber
  uma sugestão de prioridade diferente ao clicar em "Sugerir" no formulário manual,
  porque o código que decide a prioridade nem olha para a área oficial — julga só
  palavras-chave de cargo. Contraria a diretriz do próprio `CLAUDE.md` (seção 6):
  _"Evitar duplicação de listas de status, áreas, prioridades e segmentos"_.
- Contadores "Empresas sem abordagem", "Empresas sem contatos", "Empresas em
  conversa ativa", "Empresas sem conversa ativa" no Dashboard usam exatamente as
  mesmas funções (`isEmpresaSemAbordagem`, etc.) que a página `/empresas` usa nas
  suas abas — **consistentes**, confirmado por leitura de código.

---

## 6. Problemas de segurança

- **F-03 — RLS totalmente aberta.** Todas as tabelas (`empresas`, `contatos`,
  `interacoes`, `tarefas`, `oportunidades`, `negocios`, `negocios_contatos`,
  `modelos_mensagem`, `config_listas`, `responsaveis`) têm policy
  `FOR ALL USING (true) WITH CHECK (true)` — a chave anônima usada no frontend tem
  hoje o mesmo poder de leitura/escrita irrestrita que a service_role para dados
  comerciais (não para operações administrativas de schema, essas continuam
  exigindo credencial de gerenciamento). Aceitável enquanto não há autenticação de
  usuários implementada (Prioridade 4 do `CLAUDE.md`, ainda não construída), mas é o
  maior risco de segurança do sistema hoje — qualquer bug de frontend que rode um
  `.update()`/`.delete()` sem filtro adequado afeta a tabela inteira, sem nenhuma
  proteção de banco.
- **`.env`/`.env.local`/backups/CSVs reais/logs**: confirmados fora do Git —
  `git status --porcelain --ignored=matching` mostra `.env`, `.env.local`,
  `backups/`, `supabase/.temp/`, `imports/notion/*.csv` e `imports/notion/logs/`
  todos corretamente ignorados. Nenhum arquivo sensível está staged nesta sessão.
- **Nenhum uso de `service_role key` no frontend** foi encontrado em
  `src/**` — confirmado por busca no código; o cliente Supabase
  (`src/integrations/supabase/client.ts`) só usa `VITE_SUPABASE_PUBLISHABLE_KEY`.
- **F-16 (informativo) — duas credenciais administrativas circularam nesta sessão
  de conversa** (uma anon key do projeto antigo, exposta historicamente no
  histórico do Git em commit anterior; e um Personal Access Token do Supabase
  colado pelo usuário no chat para viabilizar a migração de schema). Ambas já
  foram recomendadas para rotação/revogação em tarefas anteriores — **reforço
  aqui**: confirme se já rotacionou a anon key antiga e se já revogou o Personal
  Access Token (`supabase.com/dashboard/account/tokens`), já que ele não é mais
  necessário para operação normal do CRM.
- **F-04 — Importação via UI sem deduplicação de aplicação** (detalhado na Seção 2)
  — não é uma falha de acesso, mas um risco de integridade de dados que vale
  registrar aqui também porque pode ser explorado por um upload malicioso/repetido
  de CSV.

---

## 7. Problemas de usabilidade

- **F-05 — Quatro páginas de detalhe ficam presas em "Carregando…" para sempre em
  caso de erro.** Padrão idêntico encontrado em:
  - `src/routes/index.tsx:116` — `if (isLoading || !data) { return <PageShell>Carregando…</PageShell>; }`
  - `src/routes/contatos/$id.tsx:153` — mesmo padrão
  - `src/routes/negocios/$id.tsx:103` — mesmo padrão
  - `src/routes/empresas/$id.tsx:139` — mesmo padrão

  Em todos os 4 casos, quando a consulta falha, `isLoading` assenta em `false` mas
  a variável de dados (`data`/`empresa`/`contato`/`negocio`) permanece `undefined`
  — a condição `isLoading || !data` continua `true` para sempre, e a tela mostra
  "Carregando…" indefinidamente, sem nenhuma mensagem de erro nem forma de tentar
  de novo. As páginas de **listagem** (Contatos, Empresas, Negócios, Tarefas,
  Oportunidades, Interações) já foram corrigidas numa tarefa anterior desta mesma
  sessão — este achado é especificamente sobre as páginas de **detalhe/individual**
  e o **Dashboard**, que ficaram de fora daquela correção.

- **F-06 — Dashboard mascara erro como "zero".** `fetchStats()`
  (`src/routes/index.tsx:30-43`) não verifica `error` nas consultas de `empresas` e
  `tarefas` (só usa `.data ?? []`), então uma falha de rede nessas duas consultas
  específicas produz silenciosamente "0 empresas"/"0 tarefas" em vez de um erro —
  exatamente o tipo de situação que já gerou confusão anteriormente nesta operação
  ("a base está vazia? a migração falhou?"). Se a consulta de `contatos`
  (`fetchAllRows`) falhar, o comportamento é o inverso: a promise rejeita, e como o
  Dashboard não trata `isError` (só `isLoading`), a tela cai no mesmo problema do
  F-05 (presa em "Carregando…" para sempre).

- **Estados vazios reais estão bem tratados** em todas as páginas de listagem
  (mensagens específicas como "Nenhum contato encontrado.", "Nenhum negócio
  encontrado." — confirmado em tarefa anterior e revalidado nesta auditoria).

- **Botão "Exibir mais" na página individual da empresa** (`ContatoSection` em
  `empresas/$id.tsx:323-386`) funciona corretamente — expande a lista de contatos
  por seção (conversa ativa / abordados / não abordados / encerrados) sem paginar
  server-side, aceitável dado que o volume por empresa é pequeno.

- **Densidade e clareza de status**: badges de status usam cores consistentes
  (verde=positivo, vermelho=negativo, laranja=atenção) via `StatusBadge`. Nenhuma
  inconsistência visual encontrada nas telas principais.

---

## 8. Achados de arquitetura (complementar)

- **F-08 — Três "componentes gigantes".** `contatos/index.tsx` (740 linhas),
  `empresas/index.tsx` (598 linhas) e `negocios/index.tsx` (567 linhas) concentram,
  cada um, listagem + filtros + diálogo de criação/edição + confirmação de exclusão
  - cálculos de negócio no mesmo arquivo. Funciona, mas qualquer alteração nesses
    arquivos tem mais chance de causar uma regressão não relacionada, e a revisão de
    código fica mais difícil. Não é urgente corrigir, mas é o principal fator de
    risco de manutenção do projeto a médio prazo.
- **F-11 — Referência morta em `StatusBadge.tsx`.** O array `positive`
  (`src/components/StatusBadge.tsx:8`) ainda contém a string `"Conexão aceita"`,
  status oficialmente eliminado (substituído por "Convite enviado" numa tarefa
  anterior). Não causa bug — nenhum dado tem mais esse valor — mas é uma referência
  morta que pode confundir quem ler o código pensando que esse status ainda é
  válido.
- **F-12 — Campo morto `contatos.canal_principal`.** Escrito pelo importador CSV de
  `/importar` (`importar.tsx:145`), mas não é lido, exibido nem filtrado em nenhuma
  tela hoje (substituído por `canais_conversa`, de seleção múltipla). Não remover
  sem confirmar com o time comercial que não há uso previsto — apenas documentar.
- **F-13 — `/configuracoes` não gerencia Status.** O comentário da migration base
  (`tipo TEXT NOT NULL, -- segmento, area, fonte, tag, status_empresa,
status_contato`) previa 6 tipos de lista editável; a tela hoje só expõe 4
  (`segmento`, `area`, `fonte`, `tag`). Os status de Contato e Empresa continuam
  fixos em `constants.ts`, não editáveis pela equipe — diverge do que o
  `CLAUDE.md` (seção 11) descreve como comportamento esperado da tela de
  Configurações. Não é um bug, é um gap de implementação relativo ao que foi
  planejado.
- **F-14 — Lint praticamente inutilizável neste checkout.** `npm run lint` retornou
  **12.108 erros**, dos quais **12.107 são "Delete `␍`"** (diferença de fim de
  linha CRLF/LF entre o Prettier configurado e os arquivos como estão salvos no
  Windows). Isso enterra os únicos problemas reais que o lint encontrou:
  - 1 erro real: `scripts/import-contatos.ts:226` — variável `linkedin` deveria
    ser `const` (nunca é reatribuída).
  - 3 warnings reais de `react-hooks/exhaustive-deps`: `contatos/index.tsx:214`,
    `empresas/index.tsx:109` (falta `view` nas deps do `useEffect`), e
    `negocios/index.tsx:158` (falta `search.empresaId`).
    Recomenda-se configurar o Prettier/ESLint para não brigar com o fim de linha do
    Git neste ambiente (ex.: `endOfLine: "auto"` no `.prettierrc`), para que o lint
    volte a ser útil para pegar regressões reais.
- **F-15** — os 3 warnings de `exhaustive-deps` acima são de baixo risco prático
  (o comportamento atual funciona), mas valem correção de baixo custo quando o
  F-14 for resolvido e o lint voltar a ser legível.
- **Sem testes automatizados**: `package.json` não tem script `test`. Toda
  validação de regressão nesta e nas tarefas anteriores foi manual (build +
  navegação assistida). Registrado conforme pedido — não é uma recomendação de
  implementar testes agora, apenas uma constatação factual para o registro.

---

## 9. Plano de correção priorizado

### Correções imediatas (baixo esforço, alto impacto)

1. F-01 — trocar a query de `contatos` em `/importar` por `fetchAllRows`.
2. F-02 — trocar o default de `etapa` na importação de oportunidades para
   `"Interesse confirmado"`.
3. F-05 — adicionar tratamento de `isError` nas 4 páginas de detalhe/Dashboard,
   mesmo padrão já usado nas páginas de listagem.
4. F-06 — checar `error` nas consultas de `empresas`/`tarefas` do Dashboard.

### Correções importantes (médio esforço)

5. F-09 — renomear as `queryKey`s de "contatos-min" para incluir as colunas
   buscadas, evitando colisão de cache entre páginas.
6. F-04 — decidir se vale adicionar uma verificação de duplicidade explícita no
   importador de `/importar` (hoje depende só de índices únicos parciais no banco).
7. F-14 — ajustar configuração de fim de linha do Prettier/ESLint para o lint
   voltar a ser útil.
8. F-15 — corrigir os 3 warnings de `exhaustive-deps` depois que o lint estiver
   legível.

### Melhorias futuras (maior esforço, sem urgência)

9. F-07 — unificar `classificarContato` com a régua oficial de área/senioridade.
10. F-08 — dividir os 3 arquivos grandes em componentes menores (lista, filtros,
    diálogo) quando houver oportunidade de tocar neles por outro motivo.
11. F-13 — decidir se Status de Contato/Empresa devem se tornar editáveis via
    `/configuracoes` ou permanecer fixos no código (decisão de produto).
12. F-10 — planejar paginação server-side para `/negocios`/`/oportunidades` antes
    que o volume real justifique.
13. F-11/F-12 — limpeza de referências mortas (`"Conexão aceita"`,
    `canal_principal`) quando o time confirmar que não há uso previsto.

### Itens que exigem decisão do usuário (não são "bugs" a corrigir sozinhos)

- **F-03** — manter RLS aberta até a autenticação de usuários existir, ou investir
  agora em RLS por perfil mesmo sem login completo? É uma decisão de produto/prazo,
  não uma correção técnica isolada.
- **F-13** — vale o esforço de tornar Status editável via UI agora, ou isso
  permanece como trabalho futuro (Prioridade 5 do CLAUDE.md)?
- **F-16** — confirmar rotação da anon key antiga e revogação do Personal Access
  Token usado na migração — ação que só o usuário pode fazer no dashboard do
  Supabase.

---

## 10. Próximos prompts recomendados

Prompts curtos, um por bloco de correção, para rodar quando o usuário autorizar:

1. _"Corrija F-01 e F-02 do relatório de auditoria: troque a exportação de
   contatos em /importar para usar fetchAllRows, e corrija o default de etapa na
   importação de oportunidades para 'Interesse confirmado'. Rode build e valide
   manualmente antes de commitar."_
2. _"Corrija F-05 e F-06 do relatório de auditoria: adicione tratamento de isError
   no Dashboard, Contato individual, Empresa individual e Negócio individual,
   seguindo o mesmo padrão já usado nas páginas de listagem."_
3. _"Corrija F-09 do relatório de auditoria: renomeie as queryKeys 'contatos-min'
   duplicadas em oportunidades.tsx, tarefas.tsx, interacoes.tsx, negocios/index.tsx
   e negocios/$id.tsx para refletir exatamente as colunas buscadas em cada uma."_
4. _"Avalie e corrija F-14 do relatório de auditoria: ajuste a configuração de fim
   de linha do Prettier/ESLint para o lint parar de gerar ruído de CRLF, depois
   corrija os warnings reais de exhaustive-deps (F-15) e o erro prefer-const."_
5. _"Discuta comigo a decisão de produto do achado F-03 (RLS aberta) e do F-13
   (Status não editável via Configurações) antes de decidirmos se e quando
   implementar."_

---

## Anexo — validação desta auditoria

- `npm run build` → sucesso.
- `npm run lint` → rodou; 12.108 problemas reportados, dos quais apenas 1 erro e 3
  warnings são reais (ver F-14/F-15); o restante é ruído de fim de linha CRLF/LF.
- Nenhum script de teste automatizado (`npm test`) configurado neste projeto.
- `git status` verificado antes e depois da auditoria — nenhuma alteração de
  código foi feita nesta etapa além da criação deste próprio relatório.
- Nenhum dado real, credencial, token ou chave foi reproduzido neste documento.
