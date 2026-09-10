# Correções de performance/arquitetura — CRM SIMUL8 (EC Projetos)

> Continuação de `docs/diagnostico-performance-arquitetura-crm.md`. Nenhuma
> RLS foi alterada, nenhum dado real foi alterado, nenhuma credencial foi
> exposta ou commitada.

## 1. Causa raiz — confirmada ou descartada

- **Não confirmada nem descartada (depende de ação fora deste repositório)**:
  o achado #1 do diagnóstico (Lovable Preview/Publish possivelmente conectado
  ao Supabase **antigo**) não pode ser confirmado nem descartado a partir do
  código — só o painel do Lovable Cloud tem essa informação. Ficou
  **mitigado**: agora há um log de diagnóstico no console (`src/lib/
supabase-env-check.ts`) e um guia (`docs/configuracao-ambiente-lovable.md`)
  para o usuário confirmar em segundos, sem precisar deste ambiente.
- **Confirmada como causa real, e corrigida**: múltiplas páginas buscavam a
  tabela `contatos` inteira mais de uma vez, com pequenas variações de
  formato, e a paginação em lotes de `fetchAllRows` era sequencial (uma
  espera atrás da outra). Corrigido nas Seções 4/5 abaixo.
- **Descartada como causa relevante hoje**: qualidade dos dados (duplicados,
  órfãos, status antigos) — já verificada no diagnóstico anterior, amostra
  limpa. Configuração de `staleTime`/`refetchOnWindowFocus`/`retry` do React
  Query — já estava correta antes desta tarefa.

## 2. O que foi corrigido

### Escopo 1 — risco de Supabase errado no Lovable

- `docs/configuracao-ambiente-lovable.md` (novo): lista as variáveis reais
  lidas pelo código (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY` só server-side), como confirmar no painel do
  Lovable e no console do navegador qual projeto está conectado, e a regra
  permanente de nunca usar `service_role key` no frontend.
- `.env.example` (novo): placeholders vazios para todas as variáveis — nenhum
  valor real.
- `src/lib/supabase-env-check.ts` (novo) + `src/routes/__root.tsx` (1 import +
  1 `useEffect`): loga uma vez, no console, só o **host** do Supabase
  conectado (ex.: `abcd1234.supabase.co`) — nunca a chave. O host já é público
  de qualquer forma (visível em qualquer requisição na aba Network).
- Confirmado (sem imprimir nenhum valor): `.env` e `.env.local` **nunca foram
  versionados** — não havia credencial real no histórico do Git por causa
  deles, então não havia nada para "sanitizar" no Git. O que existia era um
  risco de desalinhamento entre o que este checkout local usa e o que o
  Lovable usa — esse risco agora está documentado e com um jeito rápido de
  confirmar (Seção 3 do guia).

### Escopo 4 — invalidação de cache do Dashboard

- `src/routes/index.tsx`: as 3 query keys do Dashboard passaram de string
  simples (`"dashboard-empresas"`, `"dashboard-contatos"`,
  `"dashboard-tarefas"`) para array com prefixo comum
  (`["dashboard", "empresas"]`, `["dashboard", "contatos"]`,
  `["dashboard", "tarefas"]`).
- Nenhum dos 13 pontos de `invalidateQueries({ queryKey: ["dashboard"] })`
  espalhados em `contatos/index.tsx`, `contatos/$id.tsx`, `empresas/index.tsx`,
  `tarefas.tsx`, `oportunidades.tsx`, `interacoes.tsx` precisou ser tocado —
  o React Query invalida por prefixo de array, então esses 13 pontos passam a
  funcionar corretamente sem nenhuma mudança neles.
- Resultado: depois de editar um contato/tarefa/oportunidade, o Dashboard
  agora atualiza os números na próxima visita, em vez de depender só do
  `staleTime` de 30s expirar por conta própria.

### Escopo 5 — `empresas-min2` vs `empresas-min`

- `src/routes/tarefas.tsx`, `src/routes/interacoes.tsx`,
  `src/routes/oportunidades.tsx`: as 3 ocorrências de `queryKey:
["empresas-min2"]` (mesmo formato de dado — `select("id,nome").order("nome")`
  — que `"empresas-min"` já usado em Contatos/Negócios) foram renomeadas para
  `["empresas-min"]`.
- Não existe mais nenhuma chave `"empresas-min2"` no código. As 7 telas que
  precisam de "todas as empresas, id+nome" (Contatos, Contato individual,
  Negócios, Negócio individual, Tarefas, Interações, Oportunidades) agora
  compartilham uma única busca em cache.

### Escopo 2 — queries que buscam `contatos` inteiro para contagem

1. **`src/lib/crm/fetchAll.ts`** (a função usada por Dashboard, Empresas,
   Oportunidades, Tarefas, Interações, Negócios e Importar/Exportar para
   contornar o limite de 1000 linhas do PostgREST): a paginação passou de
   **sequencial** (uma página espera a outra terminar) para **paralela**
   (a 1ª página já pede o total via `count: "exact"`; as páginas restantes
   são disparadas juntas com `Promise.all`). Mesmo volume de dados buscado,
   mas o tempo de espera passa a ser o da página mais lenta, não a soma de
   todas — para os 2866 contatos de hoje (3 páginas), isso reduz o tempo de
   rede dessa etapa em até ~3×, e o ganho cresce conforme a base crescer.
   Esse ganho se aplica **a todas as 8 telas que chamam `fetchAllRows`**,
   sem precisar editar cada uma.
2. **`src/routes/empresas/index.tsx`**: a query `"contatos-situacao"`
   (`id,empresa_id,status`) foi unificada com a query de contatos do
   Dashboard (`["dashboard", "contatos"]`, mesmo select de 5 colunas) — as
   duas telas agora compartilham uma única busca da tabela `contatos`
   inteira em vez de cada uma buscar a sua.

**Deliberadamente não alterado nesta rodada**: as buscas de `contatos`/
`empresas` em `src/routes/importar.tsx` (achado #5 do diagnóstico, 5 queries
`select("*")` disparadas ao simplesmente abrir a página). Essas duas
(`empresas`, `contatos`) alimentam tanto a exportação quanto a deduplicação da
importação (`empresaIdByName`, `contatoIdByName`) — torná-las lazy exigiria
disparar o fetch a partir de qualquer botão de exportar OU de qualquer seleção
de arquivo de importar, um comportamento novo que merece atenção dedicada, não
uma mudança apressada numa tela que já lida com gravação de dados reais. Já
`interacoes`/`tarefas`/`oportunidades` nessa mesma tela são candidatas mais
seguras para virar lazy — ficam como recomendação para uma próxima tarefa
(Seção 6).

**Também deliberadamente não alterado**: os dropdowns de contato em
Oportunidades/Tarefas/Interações/Negócios (`contatos-dropdown-simples`/
`contatos-dropdown-com-empresa`) continuam buscando todos os 2866 contatos —
são usados para SELECIONAR um contato num formulário, não para contar, e
filtrar por empresa selecionada (a melhoria natural) muda o comportamento
visível do formulário. Fica como item de "só fazer se continuar lento" no
diagnóstico original — não foi tocado para não arriscar regressão nos
formulários de Oportunidade/Tarefa/Interação/Negócio.

### Escopo 3 — índices de performance

- Comparado o pedido desta tarefa com as 5 migrations já existentes em
  `supabase/migrations/` — praticamente toda a lista já estava coberta
  (schema base, `indices_adicionais`, `indices_performance`, `negocios`). O
  único item faltante era `contatos.data_primeira_abordagem`.
- Criada `supabase/migrations/20260709130000_indice_primeira_abordagem.sql`
  — um único `CREATE INDEX IF NOT EXISTS`, idempotente, aditivo, sem
  alteração de dado ou de RLS.
- **Esta migration (e as duas anteriores, `indices_adicionais`/
  `indices_performance`) foram criadas mas não têm confirmação de terem sido
  aplicadas ao banco que o Lovable realmente usa** — ver achado #1/#2 do
  diagnóstico. Aplicar migrations exigiria acesso administrativo ao Supabase
  (CLI logada ou painel), que este ambiente não tem de forma segura sem
  reusar um token já recomendado para revogação numa tarefa anterior. Por
  isso, a migration foi **criada, não aplicada** — decisão deliberada para
  não usar credenciais fora do escopo autorizado.

## 3. O que depende de configuração manual no Lovable

- **Confirmar/reconectar o Supabase certo** (achado #1) — só o usuário tem
  acesso ao painel do Lovable Cloud; ver `docs/configuracao-ambiente-
lovable.md`, Seções 3 e 4.
- **Aplicar as migrations de índice** (`indices_adicionais`,
  `indices_performance`, `indice_primeira_abordagem`) ao projeto Supabase
  correto — via `supabase db push` (com CLI autenticada) ou pelo painel do
  Supabase, depois de resolver o item anterior.

## 4. Queries otimizadas

| Arquivo                         | O que mudou                                                               |
| ------------------------------- | ------------------------------------------------------------------------- |
| `src/lib/crm/fetchAll.ts`       | Paginação sequencial → paralela (`Promise.all`), afeta 8 telas            |
| `src/routes/empresas/index.tsx` | `"contatos-situacao"` unificada com `["dashboard","contatos"]`            |
| `src/routes/index.tsx`          | Query keys do Dashboard em formato de prefixo (`["dashboard", entidade]`) |
| `src/routes/tarefas.tsx`        | `"empresas-min2"` → `"empresas-min"`                                      |
| `src/routes/interacoes.tsx`     | `"empresas-min2"` → `"empresas-min"`                                      |
| `src/routes/oportunidades.tsx`  | `"empresas-min2"` → `"empresas-min"`                                      |

## 5. Índices criados ou confirmados

- **Criado nesta tarefa**: `contatos_data_primeira_abordagem_idx` (migration
  `20260709130000_indice_primeira_abordagem.sql`).
- **Confirmados por inspeção de arquivo** (já existiam em migrations
  anteriores, ver `docs/diagnostico-performance-arquitetura-crm.md` Seção 6
  para a tabela completa): `contatos.empresa_id/status/prioridade/area/
senioridade/responsavel_id/proximo_followup`, `empresas.nome/status/
prioridade`, `tarefas.status/data_vencimento`, `oportunidades.empresa_id/
etapa`, `negocios.empresa_id/status`.
- **Não confirmado se aplicado ao banco real em uso** — ver Seção 2, Escopo 3,
  e achado #2 do diagnóstico.

## 6. O que ainda pode ser cold start do Lovable/Supabase

Mesmo depois de todas as correções desta tarefa, dois fatores fora do
controle do código continuam podendo causar lentidão perceptível:

- **Cold start do Lovable Preview** (sandbox de dev, plugin de "component
  tagger", não é o runtime de produção) — não é algo que se corrija no
  código do app.
- **Cold start do Supabase** (plano gratuito/Nano pausa projetos por
  inatividade) — se o achado #1 confirmar que o Preview estava no projeto
  antigo (pouco usado desde a migração), reconectar para o projeto certo
  deve reduzir isso, mas o primeiro carregamento depois de um período sem
  uso ainda pode ser mais lento que os seguintes — isso é esperado do plano,
  não um bug.

## 7. É seguro publicar depois disso?

**Sim, com uma condição**: confirmar antes (não depois) que o Lovable está
conectado ao Supabase `mineops-crm` (achado #1, Seção 3 do guia de
ambiente). As correções de código desta tarefa (cache, invalidação,
paralelização de busca) são seguras e já validadas por build — mas não
resolvem nada se o ambiente publicado estiver no banco errado. Depois de
confirmar o projeto certo, publicar é seguro.

## 8. Checklist para testar

### No Lovable Preview

- [ ] Abrir o console do navegador e confirmar a linha `[Supabase] Host
conectado: ...` — comparar com o ref de `mineops-crm`.
- [ ] Dashboard: carrega e os KPIs aparecem corretos.
- [ ] Editar um contato (mudar status) e voltar ao Dashboard — o número
      correspondente deve refletir a mudança sem precisar de F5 forçado.
- [ ] Empresas: lista carrega, filtros/abas (`sem-abordagem`, `sem-contatos`,
      `conversa-ativa` etc.) continuam corretos.
- [ ] Contatos: paginação, busca e filtros continuam funcionando.
- [ ] Oportunidades: Kanban carrega, dropdown de empresa/contato no formulário
      continua populado.
- [ ] Tarefas e Interações: dropdown de empresa continua populado (agora via
      cache compartilhado `"empresas-min"`).
- [ ] Negócios: lista e formulário continuam funcionando.
- [ ] Importar/Exportar: exportar cada tipo continua gerando CSV completo;
      importar contatos/empresas continua mostrando a prévia antes de gravar.
- [ ] Medir o tempo do primeiro carregamento (comparar com o relatado
      1-2 minutos antes desta tarefa).

### Depois, no Publish

- [ ] Repetir a confirmação do host no console.
- [ ] Repetir os mesmos testes de navegação acima.
- [ ] Medir o tempo do primeiro carregamento publicado — se ainda estiver
      alto mesmo com o projeto certo, considerar as ações de "só fazer se
      continuar lento" do diagnóstico original (RPC para o Dashboard,
      filtrar dropdowns por empresa).

## 9. Validação realizada nesta tarefa

- `npx tsc --noEmit` — sem erros.
- `npm run build` — sucesso.
- `git status` — revisado, nenhum `.env`/`.env.local`/token/chave/backup/CSV
  real/JSON real/log sensível presente.
- Nenhuma alteração de RLS, autenticação ou dado real.
- Nenhuma migration destrutiva — a única migration criada é um
  `CREATE INDEX IF NOT EXISTS` aditivo.
