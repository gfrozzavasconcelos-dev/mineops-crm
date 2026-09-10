# Diagnóstico de performance e arquitetura — CRM SIMUL8 (EC Projetos)

> Diagnóstico somente leitura. Nenhum dado real foi alterado, nenhuma RLS foi
> tocada, nenhuma migration foi criada ou aplicada, nenhuma credencial foi
> exposta. Nenhum commit foi feito nesta tarefa.

## 1. Resumo executivo

A lentidão relatada (1–2 minutos para carregar, recarregamento ao voltar para
a aba) **não tem uma causa única**. Há evidência concreta de pelo menos três
problemas independentes que se somam:

1. **Achado crítico com alta confiança**: o arquivo `.env` (o que qualquer
   ambiente que não seja este checkout local usaria) ainda referencia o
   projeto Supabase **antigo**, enquanto o `.env.local` (criado só para uso
   local nesta sessão de Claude Code) referencia o projeto **novo**
   (`mineops-crm`). Ou seja, é plausível que o **Lovable Preview/Publish
   esteja apontando para o Supabase antigo**, que já foi documentado como
   tendo schema incompleto (faltam tabelas/colunas) e que pode estar frio/
   pausado por inatividade — o que por si só explicaria um cold start de
   1–2 minutos. Isso não é 100% confirmável sem acesso ao painel do Lovable
   (ver Seção 2 e achado #1).
2. **Arquitetura de dados client-side pesada**: Dashboard, Empresas,
   Oportunidades, Tarefas, Interações e Negócios buscam **linhas inteiras de
   `contatos` e `empresas` para calcular contagens no navegador**, em vez de
   pedir agregados ao Postgres. Isso soma tráfego e trabalho de JS a cada
   carregamento, e piora proporcionalmente ao crescimento da base (hoje 2866
   contatos).
3. **Lovable Preview e produção publicada não são o mesmo ambiente de
   runtime** — Preview roda dentro do sandbox de desenvolvimento do Lovable
   (com um plugin de "component tagger" só de dev, que já está causando um
   aviso de hydration mismatch no console); a publicação usa um build Nitro
   para Cloudflare Workers. Cold starts, comportamento de cache e a própria
   causa do "recarrega ao voltar para a aba" podem ser bem diferentes entre
   os dois.

O comportamento de cache do React Query (`refetchOnWindowFocus`, `staleTime`,
`retry`) **já está configurado corretamente** desde uma tarefa anterior — não
é a causa principal hoje. O maior ganho rápido e seguro é reduzir o volume de
dados buscado por página (Seção 4/5) e confirmar qual projeto Supabase o
Lovable realmente usa (Seção 2, achado #1).

## 2. Causa provável da lentidão — visão por camada

| Camada                           | Está contribuindo?                                  | Evidência                                                                                                                                                                                                                                           |
| -------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Código (React Query/cache)**   | Pouco, hoje                                         | `staleTime: 30_000`, `refetchOnWindowFocus: false`, `retry: 1` já configurados globalmente em `src/router.tsx`. Ver achado #6 (uma invalidação que nunca funciona, mas isso deixa o Dashboard **mais** cacheado, não mais lento).                   |
| **Código (queries/arquitetura)** | **Sim, moderado a alto**                            | Múltiplas páginas buscam a tabela `contatos` inteira (paginada em lotes de 1000) só para contar/agrupar no navegador — achados #2, #3, #4, #8.                                                                                                      |
| **Supabase (schema/índices)**    | Provavelmente, mas não confirmável sem acesso admin | Índices parecem cobrir a maioria dos filtros reais (Seção 6), mas não há confirmação de que as duas migrations mais recentes (`indices_adicionais`, `indices_performance`) foram de fato aplicadas ao banco que o Lovable usa — ver achado #2 e #7. |
| **Supabase (projeto certo?)**    | **Possivelmente crítico**                           | `.env` (fora deste checkout local) ainda aponta para o projeto antigo — achado #1.                                                                                                                                                                  |
| **Lovable Preview (runtime)**    | **Sim, provável**                                   | Preview roda em sandbox de dev (não o build de produção); plugin de "component tagger" já causa hydration mismatch visível no console — achado #9.                                                                                                  |
| **Supabase Free/Nano (plano)**   | Provável, mas secundário                            | Cold start de plano gratuito combina mal com um projeto que pode estar sendo pouco usado (se o Preview estiver no projeto errado, ele fica "frio" com mais frequência) — achado #1, #10.                                                            |
| **Dados/relacionamentos**        | **Não**                                             | Amostra local (backup de 2866 contatos / 45 empresas) está limpa: 0 órfãos, 1 par de LinkedIn duplicado, 1 empresa sem contato, 0 status antigos remanescentes. Não é uma causa relevante hoje.                                                     |

## 3. Lista de achados por severidade

### Crítica

**#1 — `.env` local (fora deste checkout) ainda referencia o Supabase antigo, `.env.local` referencia o novo**

- **Módulo afetado**: toda a aplicação — depende de qual arquivo de ambiente o Lovable realmente usa em Preview/Publish.
- **Causa provável**: `.env.local` foi criado manualmente numa tarefa anterior (migração para `mineops-crm`), mas nunca foi sincronizado para dentro da conexão Supabase do Lovable Cloud (que fica na configuração do próprio Lovable, fora deste repositório). `.env` continua com o valor anterior à migração.
- **Evidência no código**: `.env` e `.env.local` estão no `.gitignore` (corretamente, não são segredos deste diagnóstico). Uma verificação por contagem de ocorrências (sem imprimir nenhum valor) confirmou:
  - `.env` → 4 ocorrências do ref do projeto **antigo**, 0 do novo.
  - `.env.local` → 4 ocorrências do ref do projeto **novo** (`mineops-crm`), 0 do antigo.
  - `docs/supabase-schema-inferido.md` (gerado antes da migração) documenta que o projeto antigo tinha schema incompleto: faltavam as tabelas `negocios`/`negocios_contatos` e a coluna `contatos.canais_conversa` — ambas causavam erro 404/"schema cache" ao vivo.
- **Impacto no uso comercial**: se o Lovable Preview/Publish estiver no projeto antigo, toda a validação feita localmente (dados, índices, migrations, correções de bug) **não se aplica ao que o time comercial realmente vê**. Explica coerentemente cold start de 1–2 min (projeto antigo pouco usado desde a migração, plano gratuito pausa por inatividade) e qualquer erro residual em Negócios/canais de conversa.
- **Correção recomendada**: no painel do Lovable (Project Settings/Cloud → conexão Supabase), confirmar qual `project ref` está conectado. Se for o antigo, reconectar para `mineops-crm` pela própria interface do Lovable (não só editando arquivos locais — a conexão do Lovable Cloud é gerenciada por eles, fora deste repositório).
- **Esforço estimado**: baixo (alguns minutos, é um clique na configuração do Lovable) — mas é uma ação que só o usuário pode fazer.
- **Risco de mexer**: baixo, é apenas reconectar a mesma fonte de dados já migrada e validada; não altera dados nem schema.

**#2 — Não há confirmação de que os índices mais recentes foram aplicados ao banco real**

- **Módulo afetado**: todas as páginas com filtro/ordenação (Contatos, Tarefas, Oportunidades, Negócios, Empresas).
- **Causa provável**: os arquivos de migration em `supabase/migrations/` são a intenção de schema, não uma garantia de que rodaram. O `docs/plano-migracao-supabase.md` confirma que as 4 primeiras migrations (incluindo `20260708190000_indices_adicionais.sql`) foram aplicadas via Management API durante a migração para `mineops-crm`. **Não há registro equivalente para `20260709120000_indices_performance.sql`** (criada depois, por outra tarefa/sessão) — não é possível confirmar se ela chegou a ser aplicada, sem acesso administrativo ao Supabase (fora do alcance deste ambiente/tarefa).
- **Evidência no código**: `supabase/migrations/20260709120000_indices_performance.sql` existe no repositório; nenhum documento do projeto confirma sua aplicação (buscado em todos os `docs/*.md`).
- **Impacto no uso comercial**: se não aplicada, consultas em `tarefas` (por responsável/empresa/contato), `oportunidades` (por contato/responsável) e `negocios` (por responsável/previsão de fechamento) fazem _sequential scan_ em vez de usar índice — hoje as tabelas são pequenas (1 tarefa, 2 oportunidades na amostra), então o impacto real é baixo agora, mas cresce conforme a base comercial crescer.
- **Correção recomendada**: confirmar no painel do Supabase (Database → Indexes) se os índices de `20260709120000_indices_performance.sql` existem no projeto que está realmente em uso (depende de resolver o achado #1 primeiro). Se não existirem, reaplicar via `supabase db push` (ou o mesmo caminho de Management API já documentado) — a migration já é seguramente idempotente (`IF NOT EXISTS`).
- **Esforço estimado**: baixo, só é preciso rodar (ou confirmar) a migration já escrita.
- **Risco de mexer**: baixo — `CREATE INDEX IF NOT EXISTS` não é destrutivo.

### Alta

**#3 — Dashboard calcula todos os KPIs no navegador a partir da tabela `contatos` inteira**

- **Módulo afetado**: Dashboard (`src/routes/index.tsx`).
- **Causa provável**: `useDashboardData()` chama `fetchAllRows<ContatoStat>("contatos", "id,status,prioridade,proximo_followup,empresa_id")`, que pagina a tabela inteira em lotes sequenciais de 1000 linhas (hoje 3 requisições sequenciais para 2866 contatos), só para fazer `.filter()`/`.length` no cliente e produzir números como "Convites enviados", "Taxa de resposta", "Empresas sem abordagem" etc.
- **Evidência no código**: `src/routes/index.tsx:38-63` (três `useQuery`, uma delas via `fetchAllRows`); `src/lib/crm/fetchAll.ts:13-26` (loop sequencial de paginação, um `await` por página, nunca paralelo).
- **Impacto no uso comercial**: a tela mais usada do CRM (ponto de entrada) faz o maior download de dados do app a cada carregamento, sem nenhum limite — e o tempo de resposta cresce linearmente com o número de contatos, então o problema só vai piorar conforme a base comercial crescer.
- **Correção recomendada**: mover a agregação para o Postgres — uma function/RPC (`SELECT status, prioridade, count(*) ... GROUP BY`) ou uma `view` materializada de indicadores, chamada uma vez, sem trazer linha por linha. Alternativa mais simples e ainda segura: usar `select("status,prioridade,proximo_followup,empresa_id", { count: "exact", head: false })` com `count` agregados por combinação de filtros ao invés de `fetchAllRows` completo — mas a solução correta de longo prazo é uma function SQL.
- **Esforço estimado**: médio (nova function SQL + troca do `useDashboardData`; a lógica de negócio de "o que conta como abordado/conversa ativa" já está centralizada em `situacao.ts`, então dá para portar as mesmas regras para SQL com cuidado, ou manter o cálculo no cliente mas sobre um `select` bem mais magro).
- **Risco de mexer**: médio — é lógica comercial sensível (KPIs que a diretoria vê), exige validação cuidadosa dos números antes/depois.

**#4 — O mesmo padrão de "buscar tabela inteira para contar" se repete em Empresas, Oportunidades, Tarefas, Interações e Negócios**

- **Módulo afetado**: Empresas, Oportunidades, Tarefas, Interações, Negócios, Negócio individual.
- **Causa provável**: cada uma dessas páginas precisa saber a situação dos contatos vinculados a uma empresa (conversa ativa, sem abordagem etc.) ou popular um dropdown de contatos, e todas resolvem isso chamando `fetchAllRows` na tabela `contatos` de novo, com uma seleção de colunas ligeiramente diferente a cada vez.
- **Evidência no código**:
  - `src/routes/empresas/index.tsx:132-134` — `fetchAllRows<ContatoMin>("contatos", "id,empresa_id,status")`, `queryKey: ["contatos-situacao"]`.
  - `src/routes/oportunidades.tsx:70-79` — `fetchAllRows<Contato>("contatos", "id,nome")`, `queryKey: ["contatos-dropdown-simples"]`.
  - `src/routes/tarefas.tsx`, `src/routes/interacoes.tsx`, `src/routes/negocios/index.tsx`, `src/routes/negocios/$id.tsx` — todos usam `fetchAllRows<Contato>("contatos", "id,nome,empresa_id")`, `queryKey: ["contatos-dropdown-com-empresa"]` (esses 5 já compartilham cache entre si, de uma correção anterior — F-09).
  - Ou seja: **3 formatos diferentes da mesma "tabela contatos inteira"** convivem em cache ao mesmo tempo (`contatos-situacao`, `contatos-dropdown-simples`, `contatos-dropdown-com-empresa`), cada um pedindo os 2866 registros de novo na primeira vez que a página é visitada.
- **Impacto no uso comercial**: visitar Dashboard → Empresas → Oportunidades → Tarefas em sequência dispara 4 buscas completas e paginadas da tabela `contatos`, cada uma com um formato só ligeiramente diferente. É trabalho de rede e servidor redundante.
- **Correção recomendada**: dois níveis, do mais simples ao mais estrutural:
  1. **Simples/seguro**: unificar `contatos-situacao` para reaproveitar `contatos-dropdown-com-empresa` (já tem `empresa_id`; só falta `status` — dá para acrescentar `status` a esse `select` compartilhado e eliminar a query duplicada de Empresas).
  2. **Estrutural**: para os dropdowns de "selecionar contato" (Oportunidades, Tarefas, Interações, Negócios), considerar filtrar por empresa selecionada no formulário em vez de carregar todos os 2866 contatos de uma vez — a maioria dos formulários só precisa dos contatos de UMA empresa por vez.
- **Esforço estimado**: baixo para o item 1 (mudar 1 `select` e reaproveitar chave já existente); médio para o item 2 (mudança de UX/comportamento do formulário, não só de query).
- **Risco de mexer**: baixo para o item 1; médio para o item 2 (mudança visível de comportamento do formulário).

**#5 — `importar.tsx` busca 5 tabelas inteiras (`select("*")`) só de visitar a página**

- **Módulo afetado**: Importar/Exportar (`src/routes/importar.tsx`).
- **Causa provável**: a página carrega, de forma eager (sem esperar clique em nada), `fetchAllRows` de `empresas`, `contatos`, `interacoes`, `tarefas` e `oportunidades` — todas com `select("*")`, ou seja, todas as colunas de todas as linhas — para alimentar tanto a exportação CSV quanto o preview de deduplicação da importação.
- **Evidência no código**: `src/routes/importar.tsx:51-96` (5 blocos `useQuery` + `fetchAllRows(..., "*")`).
- **Impacto no uso comercial**: qualquer visita a `/importar` (mesmo só para exportar tarefas, por exemplo) paga o custo de buscar a tabela de contatos inteira com todas as colunas — incluindo campos de texto longo como observações — sem necessidade imediata.
- **Correção recomendada**: tornar as 5 buscas _lazy_ (só disparar a busca de uma tabela quando o usuário realmente clicar em "Exportar X" ou selecionar um arquivo para importar X), usando `enabled: false` + `refetch()` do React Query em vez de `useQuery` automático no mount. Reduz drasticamente o custo de simplesmente abrir a tela.
- **Esforço estimado**: baixo a médio — é uma mudança mecânica de `useQuery({ ... })` para `useQuery({ ..., enabled: false })` + chamar `refetch()` nos handlers de clique, sem mudar a lógica de negócio.
- **Risco de mexer**: baixo — não muda o que é buscado, só quando.

### Média

**#6 — Invalidação de cache do Dashboard nunca funciona (chave errada)**

- **Módulo afetado**: Contatos, Empresas, Tarefas, Oportunidades, Interações (qualquer mutação que tenta atualizar o Dashboard).
- **Causa provável**: 13 chamadas espalhadas em 6 arquivos fazem `qc.invalidateQueries({ queryKey: ["dashboard"] })`, mas as queries reais do Dashboard são `["dashboard-empresas"]`, `["dashboard-contatos"]`, `["dashboard-tarefas"]` (strings inteiras diferentes, não um array `["dashboard", "empresas"]`) — o React Query só invalida por _prefixo de array_, então `["dashboard"]` nunca casa com `["dashboard-empresas"]`.
- **Evidência no código**: `grep` por `invalidateQueries\(\{ queryKey: \["dashboard"\] \}\)` retorna 13 ocorrências em `tarefas.tsx`, `oportunidades.tsx`, `interacoes.tsx`, `contatos/$id.tsx`, `empresas/index.tsx`, `contatos/index.tsx`; as chaves reais estão em `src/routes/index.tsx:40,48,55`.
- **Impacto no uso comercial**: não é uma causa de lentidão (na prática faz o Dashboard _ficar mais em cache_, não menos) — é uma inconsistência: depois de editar um contato/tarefa/oportunidade, o Dashboard só reflete a mudança quando o `staleTime` de 30s expirar por conta própria, não porque a invalidação funcionou. Pode gerar a sensação de "os números do Dashboard estão desatualizados".
- **Correção recomendada**: trocar as 13 ocorrências para invalidar o prefixo certo, por exemplo `qc.invalidateQueries({ queryKey: ["dashboard-empresas"] })` + `["dashboard-contatos"]` + `["dashboard-tarefas"]` (ou renomear as query keys do Dashboard para `["dashboard", "empresas"]` etc. e então um único `invalidateQueries({ queryKey: ["dashboard"] })` passaria a funcionar corretamente para todas de uma vez — mais simples de manter).
- **Esforço estimado**: baixo — mudança mecânica e segura, mesma classe da correção F-09 já aplicada.
- **Risco de mexer**: baixo.

**#7 — Chave de cache duplicada para "todas as empresas" (`empresas-min` vs `empresas-min2`)**

- **Módulo afetado**: Contatos, Negócios (usam `empresas-min`) vs. Oportunidades, Tarefas, Interações (usam `empresas-min2`).
- **Causa provável**: mesma consulta exata (`select("id,nome").order("nome")` na tabela `empresas`) foi implementada em momentos diferentes com nomes de chave diferentes — o mesmo problema que a correção F-09 já resolveu para `contatos-min`, mas que não foi estendido para `empresas-min` na mesma tarefa.
- **Evidência no código**: `contatos/index.tsx:133`, `negocios/index.tsx:120`, `negocios/$id.tsx:47` usam `queryKey: ["empresas-min"]`; `oportunidades.tsx:67`, `tarefas.tsx:86`, `interacoes.tsx:74` usam `queryKey: ["empresas-min2"]`. Mesmo formato de dados nos dois casos.
- **Impacto no uso comercial**: baixo hoje (só 45 empresas, resposta rápida mesmo duplicada), mas é uma duplicação de rede evitável — visitar Oportunidades depois de Contatos busca "todas as empresas" de novo, mesmo já tendo os dados em cache sob outro nome.
- **Correção recomendada**: renomear `empresas-min2` para `empresas-min` nos 3 arquivos que usam esse nome, unificando o cache — mesma mecânica já validada na correção F-09 anterior.
- **Esforço estimado**: baixo.
- **Risco de mexer**: baixo.

**#8 — Estado de carregamento do Dashboard é tudo-ou-nada**

- **Módulo afetado**: Dashboard.
- **Causa provável**: `anyLoading = empresasQ.isLoading || contatosQ.isLoading || tarefasQ.isLoading` bloqueia a tela inteira em "Carregando…" até as 3 consultas terminarem, mesmo que `empresas`/`tarefas` (pequenas) já tenham voltado muito antes de `contatos` (grande, paginada em lotes).
- **Evidência no código**: `src/routes/index.tsx:141,147-149`.
- **Impacto no uso comercial**: a percepção de lentidão é maior do que o tempo real da consulta mais rápida — o usuário não vê nenhum KPI até que a consulta mais lenta (contatos) termine, mesmo que 2 das 3 já estejam prontas.
- **Correção recomendada**: renderizar cada `KpiSection`/card de forma independente, mostrando os que já carregaram e um esqueleto/skeleton só nos que dependem da consulta ainda pendente — os cards já têm uma prop `error` individual por card (do trabalho de auditoria anterior); o mesmo padrão pode ganhar um estado `loading` individual.
- **Esforço estimado**: médio — é uma refatoração de UI, não de dados; exige cuidado para não voltar a mostrar "0" antes da hora (regra já estabelecida em uma correção anterior desta mesma auditoria).
- **Risco de mexer**: baixo a médio.

### Baixa

**#9 — Hydration mismatch no console em toda navegação (`data-tsd-source`)**

- **Módulo afetado**: toda a aplicação, visível a partir do primeiro carregamento.
- **Causa provável**: o plugin de "component tagger" do Lovable (`@lovable.dev/vite-tanstack-config`, ativo só em dev/preview) injeta atributos `data-tsd-source` com números de linha, que divergem entre a renderização no servidor (SSR) e a hidratação no cliente sempre que um arquivo foi editado — React descarta a árvore SSR e refaz a hidratação por completo quando isso acontece ("won't be patched up").
- **Evidência**: observado em teste manual de navegador nesta sessão (mensagem de erro do React `A tree hydrated but some attributes of the server rendered HTML didn't match...`, apontando para `data-tsd-source` em `src/routes/__root.tsx`); confirmado que o plugin responsável (`componentTagger (dev-only)`) está documentado no comentário de `vite.config.ts:1-6`.
- **Impacto no uso comercial**: só ocorre no ambiente de **Preview/dev** do Lovable (o tagger é dev-only) — não deve acontecer na versão publicada. Ainda assim, cada hydration mismatch força React a re-renderizar a árvore inteira do lado do cliente, o que pode contribuir (de forma secundária) para a sensação de "recarregando de novo" ao navegar dentro do Preview.
- **Correção recomendada**: nenhuma ação de código recomendada — é um comportamento esperado da ferramenta de dev do próprio Lovable. Vale confirmar com a documentação do Lovable se há uma forma de reduzir a frequência (ex.: evitar edições de arquivo enquanto o Preview está aberto) ou se isso é aceitável como custo do ambiente de dev.
- **Esforço estimado**: não aplicável (não é código do projeto).
- **Risco de mexer**: não aplicável.

**#10 — Índices pequenos faltantes (gap fino, não estrutural)**

- **Módulo afetado**: Contatos (busca por LinkedIn, ordenação por "1ª abordagem"), Tarefas (filtro por prioridade).
- **Causa provável**: ao comparar a lista de índices pedida nesta tarefa com os que já existem nas 5 migrations (`20260706225833`, `20260707120000`, `20260708190000`, `20260709120000`), faltam apenas: `contatos.linkedin`, `contatos.data_primeira_abordagem`, `tarefas.prioridade`. Todo o resto da lista pedida (`status`, `prioridade`, `área`, `senioridade`, `responsável`, `próximo follow-up`, `nome`, `email`, `canais_conversa` em Contatos; `nome/status/prioridade/responsável` em Empresas; `status/responsável/vencimento/empresa/contato` em Tarefas; `empresa/contato/etapa/responsável` em Oportunidades; `empresa/status/responsável/previsão` em Negócios) já está coberto — **assumindo que as migrations tenham sido aplicadas** (ver achado #2).
- **Evidência no código**: comparação linha a linha dos `CREATE INDEX` em `supabase/migrations/*.sql` (listados na Seção 6) contra a lista pedida nesta tarefa.
- **Impacto no uso comercial**: baixo hoje — `linkedin` e `data_primeira_abordagem` não são usados em filtro/ordenação no código atual (só exibidos), e `tarefas.prioridade` afeta uma tabela ainda pequena (1 registro na amostra).
- **Correção recomendada**: se quiser fechar a lista por completo, uma pequena migration aditiva (`IF NOT EXISTS`) cobrindo os 3 campos — mas só depois de confirmar o achado #2 (ordem certa: primeiro confirmar que os índices já propostos foram aplicados, depois considerar os que faltam).
- **Esforço estimado**: muito baixo.
- **Risco de mexer**: nenhum (índice aditivo, não bloqueia nada).

## 4. Achados descartados (verificados e não são causa)

Para não desviar esforço, ficam registrados os itens verificados que **não**
explicam a lentidão hoje:

- **Dados/relacionamentos** (item 8 do pedido): amostra local de 2866
  contatos / 45 empresas está limpa — 0 contatos sem empresa, 0 referências a
  empresa inexistente, 0 cargos/nomes/status vazios, 0 status antigos
  (`Conectado`/`Conexão aceita`) remanescentes, apenas 1 par de LinkedIn
  duplicado e 1 empresa sem contato (ambos esperados/triviais).
- **Configuração de React Query** (`staleTime`, `refetchOnWindowFocus`,
  `retry`): já corrigida numa tarefa anterior, com comentário explícito no
  código citando exatamente este mesmo sintoma ("lentidão percebida ao voltar
  para o CRM"). Não é a causa hoje.
- **Paginação de `/contatos`**: já usa `.range()` no servidor, `count: "exact"`
  e `keepPreviousData` — não busca a tabela inteira para a listagem principal
  (só as consultas auxiliares de agregados é que buscam tudo, achados #3/#4).

## 5. Plano de correção priorizado

### Fazer agora (seguro, rápido, alto valor)

1. **Confirmar no painel do Lovable qual projeto Supabase está conectado**
   (achado #1) — sem isso, qualquer correção de código pode estar sendo
   validada contra o banco errado.
2. **Confirmar se os índices de `20260709120000_indices_performance.sql`
   estão de fato no banco em uso** (achado #2), reaplicando se necessário
   (migration já é idempotente e não destrutiva).
3. **Corrigir a invalidação de cache do Dashboard** (achado #6) — mudança
   mecânica de 13 linhas, mesmo padrão já usado na correção F-09.
4. **Unificar `empresas-min2` → `empresas-min`** (achado #7) — mesma mecânica.

### Fazer depois (correção de arquitetura, precisa de mais cuidado)

5. **Tornar as 5 buscas de `importar.tsx` lazy** (achado #5) — baixo risco,
   mas precisa testar exportação e preview de importação depois da mudança.
6. **Unificar `contatos-situacao` com `contatos-dropdown-com-empresa`**
   (parte do achado #4) — acrescentar `status` ao `select` compartilhado.
7. **Dashboard com loading por seção, não tudo-ou-nada** (achado #8).

### Só fazer se continuar lento depois do acima

8. **Mover o cálculo de KPIs do Dashboard para uma function/RPC no Postgres**
   (achado #3) — maior esforço e maior risco (lógica comercial sensível);
   vale medir o impacto real das correções 1-7 antes de investir nisso.
9. **Filtrar dropdowns de contato por empresa selecionada**, em vez de
   carregar os 2866 contatos inteiros em formulários de Oportunidade/Tarefa/
   Interação/Negócio (parte do achado #4) — mudança de comportamento visível,
   melhor avaliar depois de medir o ganho das correções mais simples.
10. **Fechar os 3 índices pequenos faltantes** (achado #10) — baixo impacto
    hoje, não é urgente.

### Depende de decisão do usuário

- **Reconectar/confirmar o Supabase certo no Lovable** (achado #1) — só o
  usuário tem acesso ao painel do Lovable Cloud.
- **Upgrade do plano Supabase** — ver Seção 9; recomendação é **não** decidir
  isso antes de resolver o achado #1 (pode estar pagando/decidindo sobre o
  projeto errado).
- **Publicar agora vs. corrigir antes** — ver Seção 8.

## 6. Índices — situação encontrada vs. pedida

Cobertura já proposta nas 5 migrations existentes (assumindo aplicação — ver
achado #2), comparada à lista pedida nesta tarefa:

| Tabela.coluna pedida              | Já proposta em migration?                              | Arquivo                                  |
| --------------------------------- | ------------------------------------------------------ | ---------------------------------------- |
| contatos.empresa_id               | Sim                                                    | `20260708190000_indices_adicionais.sql`  |
| contatos.status                   | Sim                                                    | `20260706225833_...sql` (schema base)    |
| contatos.prioridade               | Sim                                                    | `20260706225833_...sql`                  |
| contatos.area                     | Sim                                                    | `20260708190000_indices_adicionais.sql`  |
| contatos.senioridade              | Sim                                                    | `20260708190000_indices_adicionais.sql`  |
| contatos.responsavel              | Sim                                                    | `20260708190000_indices_adicionais.sql`  |
| contatos.proximo_follow_up        | Sim                                                    | `20260706225833_...sql`                  |
| contatos.primeira_abordagem       | **Não**                                                | — (achado #10)                           |
| contatos.nome                     | Sim                                                    | `20260708190000_indices_adicionais.sql`  |
| contatos.linkedin                 | **Não**                                                | — (achado #10)                           |
| contatos.email                    | Sim                                                    | `20260709120000_indices_performance.sql` |
| contatos.canais_conversa          | Sim (GIN)                                              | `20260709120000_indices_performance.sql` |
| empresas.nome                     | Sim                                                    | `20260708190000_indices_adicionais.sql`  |
| empresas.status                   | Sim                                                    | `20260706225833_...sql`                  |
| empresas.prioridade               | Sim                                                    | `20260706225833_...sql`                  |
| empresas.responsavel              | Sim                                                    | `20260709120000_indices_performance.sql` |
| tarefas.status                    | Sim                                                    | `20260706225833_...sql`                  |
| tarefas.prioridade                | **Não**                                                | — (achado #10)                           |
| tarefas.responsavel               | Sim                                                    | `20260709120000_indices_performance.sql` |
| tarefas.data_vencimento           | Sim                                                    | `20260706225833_...sql`                  |
| tarefas.empresa_id                | Sim                                                    | `20260709120000_indices_performance.sql` |
| tarefas.contato_id                | Sim                                                    | `20260709120000_indices_performance.sql` |
| oportunidades.empresa_id          | Sim                                                    | `20260708190000_indices_adicionais.sql`  |
| oportunidades.contato_id          | Sim                                                    | `20260709120000_indices_performance.sql` |
| oportunidades.status/etapa        | Sim (`etapa`, não existe coluna `status` nesta tabela) | `20260706225833_...sql`                  |
| oportunidades.responsavel         | Sim                                                    | `20260709120000_indices_performance.sql` |
| negocios.empresa_id               | Sim                                                    | `20260707120000_negocios.sql`            |
| negocios.status                   | Sim                                                    | `20260707120000_negocios.sql`            |
| negocios.responsavel              | Sim                                                    | `20260709120000_indices_performance.sql` |
| negocios.data_prevista_fechamento | Sim                                                    | `20260709120000_indices_performance.sql` |

**Não foi criada nenhuma migration nova nesta tarefa** — os 3 gaps (achado
#10) são de baixo impacto e ficam propostos, não aplicados, aguardando
confirmação do achado #2 primeiro.

## 7. Arquitetura herdada do Lovable — observações

- `src/integrations/supabase/client.ts`, `client.server.ts`,
  `auth-middleware.ts`, `auth-attacher.ts` são marcados como "gerado
  automaticamente" pelo Lovable Cloud. `auth-middleware.ts`/`auth-attacher.ts`
  implementam autenticação via Supabase Auth que **não está em uso** hoje
  (confirmado em tarefa de auditoria anterior — não há tela de login) — é
  scaffolding do Lovable sem efeito hoje, não é a causa de lentidão, mas é
  código morto que pode confundir manutenção futura.
- `vite.config.ts` usa `@lovable.dev/vite-tanstack-config`, que já inclui
  Nitro (build para Cloudflare Workers), o "component tagger" (achado #9) e
  detecção de sandbox — arquitetura de build inteiramente gerenciada pelo
  Lovable, não editável livremente sem risco de "quebrar a sincronização"
  (regra já vigente no `CLAUDE.md`).
- Arquivos de rota grandes (`contatos/index.tsx` 639 linhas, `empresas/index.tsx`
  516, `importar.tsx` 576, `negocios/index.tsx` 442) — parcialmente reduzidos
  numa correção anterior (F-08, extração de diálogos). O que resta é
  principalmente lógica de busca/filtro/paginação, não facilmente extraível
  sem risco — tratado como pendência de manutenção, não de performance.
- Padrão consistente de **join manual no cliente** via `Map`/`Record` (em vez
  de `select` aninhado do PostgREST) em Empresas/Negócios/Tarefas — funciona,
  mas é outra razão pela qual tantas páginas precisam buscar tabelas
  inteiras em vez de pedir dados já relacionados ao Postgres.
- Nenhuma duplicidade de regra comercial foi encontrada — `situacao.ts`,
  `classify.ts`, `negocios.ts`, `oportunidades.ts` continuam como fonte única
  usada por todas as páginas (resultado de correções de tarefas anteriores).

## 8. Publicar agora ou corrigir antes?

**Corrigir antes de publicar**, especificamente o achado #1 (confirmar/
reconectar o Supabase certo no Lovable). Publicar sem resolver isso arrisca
publicar uma versão que aponta para o banco errado — na melhor hipótese,
apenas lento; na pior, com dados incompletos (schema antigo). As correções
"Fazer agora" da Seção 5 (achados #1, #2, #6, #7) são rápidas, seguras e
resolvem antes de gastar um ciclo de publicação para descobrir que o
problema continua.

## 9. Upgrade do Supabase é necessário?

**Não, ainda não é possível saber** — e não deveria ser decidido antes de
resolver o achado #1. Se o Preview estiver de fato no projeto antigo, um
upgrade não ajudaria nada (o problema seria estar no projeto errado, não a
capacidade do plano). Depois de confirmar o projeto certo e aplicar as
correções "Fazer agora"/"Fazer depois", **medir de novo** o tempo de
carregamento — só considerar upgrade se, com o projeto certo e o volume de
dados por página já reduzido, o tempo de resposta ainda for alto.

## 10. Lista objetiva de arquivos que provavelmente precisam ser alterados

- `src/routes/index.tsx` — achados #3, #8.
- `src/routes/empresas/index.tsx` — achados #4, #6.
- `src/routes/oportunidades.tsx` — achados #4, #6, #7.
- `src/routes/tarefas.tsx` — achados #4, #6, #7.
- `src/routes/interacoes.tsx` — achados #4, #6, #7.
- `src/routes/negocios/index.tsx` — achado #7.
- `src/routes/negocios/$id.tsx` — achado #7.
- `src/routes/contatos/index.tsx` — achado #6.
- `src/routes/contatos/$id.tsx` — achado #6.
- `src/routes/importar.tsx` — achado #5.
- `src/lib/crm/fetchAll.ts` — eventual paralelização/aggregate, se achado #3
  avançar para RPC.
- `supabase/migrations/` — nova migration pequena só se achado #10 for
  priorizado, e só depois do achado #2 confirmado.
- **Fora do código**: painel do Lovable Cloud (conexão Supabase) — achado #1;
  painel do Supabase (Database → Indexes) — achado #2.

## 11. Próximo prompt recomendado

> "Confirme comigo que o Lovable está conectado ao projeto Supabase
> `mineops-crm` (não o antigo) antes de continuar. Depois disso, aplique as
> correções da lista 'Fazer agora' do diagnóstico
> (`docs/diagnostico-performance-arquitetura-crm.md`): corrigir a invalidação
> de cache do Dashboard (achado #6), unificar `empresas-min2` em
> `empresas-min` (achado #7), e confirmar/reaplicar os índices de
> `indices_performance.sql` (achado #2). Faça uma alteração por vez, valide
> com build, e não avance para a lista 'Fazer depois' sem check-in comigo."
