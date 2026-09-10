# Otimização de performance de /contatos — 2026-09-03

> Continuação da auditoria `docs/diagnostico-performance-arquitetura-crm.md`.
> Objetivo: tornar as interações mais reclamadas (Status, Prioridade, busca,
> limpar filtros, paginação, revisitar filtro) perceptivelmente rápidas —
> "não masacaradas por spinner" —, medindo antes de decidir arquitetura.

## 1. Decomposição real do custo de 400–900ms/request (ciclo anterior)

Medido ao vivo (headers de resposta reais, múltiplas amostras):

- `x-envoy-upstream-service-time` (processamento Postgres/PostgREST):
  **43–79ms**, consistente mesmo em consultas mais pesadas (COUNT com filtro
  de status na tabela inteira). O banco nunca foi o gargalo.
- `cf-ray` confirma edge Cloudflare em São Paulo (`GRU`) — mesma região do
  usuário; não há indício de proxy/roteamento fora do Brasil.
- A API de Resource Timing do navegador não expõe fases finas
  (DNS/connect/TLS/TTFB) para a origem do Supabase — falta o header
  `Timing-Allow-Origin` na resposta, então essas fases aparecem zeradas.
  Decomposição via CDP completo não estava disponível neste ambiente.
- Análise inferencial (padrão de timing de requests sequenciais): conexões
  alternam entre uma banda "quente" (~213–285ms) e picos periódicos "frios"
  (~580–720ms) — mais provável de ser reciclagem de pool de conexão do que
  TLS pago integralmente a cada request. Ou seja: o custo de transporte é
  real, mas o "400–900ms" do ciclo anterior era uma média que misturava os
  dois regimes.

Conclusão: o custo por request é de transporte/conexão (não Postgres), mas é
pago **por request** — a pergunta certa não é "como acelerar o request", e
sim "como evitar fazer um request novo por interação de filtro".

## 2. Benchmark Estratégia A (server-side, atual até este ciclo) vs. B (dataset compacto client-side)

Base: ~4.298 contatos hoje.

**Estratégia A (server-side, `.range()` + `count:"exact"`, 2 requests por
combinação de filtro — total e página):**

- Cada troca de Status/Prioridade/busca = 2 novos requests (paga o custo de
  transporte descrito acima, 2×).
- `staleTime: 15_000` já evita refazer a MESMA combinação revisitada dentro
  de 15s (fix do ciclo anterior) — mas qualquer combinação nova paga o custo
  cheio de novo.

**Estratégia B (dataset compacto — mesmas 27 colunas já usadas pela
listagem, nunca `select("*")`):**

- Carga única de todas as ~4.298 linhas via `fetchAllRows` (5 páginas de até
  1.000, paralelas): **~2,0s, ~3,5MB** (medido ao vivo, JSON real).
- Filtro/ordenação/paginação em memória sobre esse dataset: **~1,5ms** para
  filtrar 4.298 linhas por status + ordenar + paginar (medido com
  `performance.now()` isolado, sem React) — 2 a 3 ordens de grandeza mais
  rápido que qualquer round-trip.
- Busca local usando exatamente a mesma semântica do servidor (case
  insensitive, **sensível a acento** — Postgres `ILIKE` não normaliza,
  confirmado em `format.ts`): validado ao vivo, "operações" (321) bate
  exatamente com `ilike.%operações%` no servidor (321), enquanto
  `ilike.%operacoes%` (sem acento) retorna um conjunto bem menor (2) — prova
  de que a paridade de acento foi preservada, não uma normalização NFD que
  mudaria os resultados.

## 3. Decisão

**Híbrida** (opção 3 do framework de decisão): dataset compacto client-side
só para o recorte mais comum e mais reclamado — busca + Status + Prioridade,
apenas na view "todos" (Geral) — com fallback automático e sem duplicação de
regra para qualquer filtro mais específico (empresa, área, senioridade,
responsável, serviços/produtos, canal, origem, LinkedIn, follow-up, ou
qualquer uma das ~10 views nomeadas), que continuam 100% no caminho
server-side já existente, auditado e testado.

Por quê não migrar tudo: os filtros excluídos (view `switch`, cláusulas
`servicos_produtos`/`origem`/`follow-up`) são lógica comercial não-trivial já
auditada — replicá-los client-side nesta janela arriscaria divergência
(exatamente o tipo de "segunda régua" que o CLAUDE.md pede para evitar) sem
ganho adicional relevante (esses filtros são usados com bem menos frequência
que Status/Prioridade/busca).

## 4. Implementação

- `src/routes/contatos/index.tsx`: nova query `["contatos","compacto"]`
  (`useQuery` + `fetchAllRows`, `staleTime: 2min`, `enabled:
elegivelParaFastPath`); `elegivelParaFastPath` cobre exatamente o recorte
  acima; filtro/ordenação/paginação em memória (`contatosFastPath`,
  `contatosPageFastPath`); as duas queries server-side existentes ganham
  `enabled: !elegivelParaFastPath` (não desligam a lógica, só evitam o
  request redundante); merge transparente em `totalCount`/`contatosPage`/
  `isLoading`/`isError`/`rowsRefetching`/`refetchListaAtual` — o resto do
  componente (tabela, paginação, cabeçalho) não sabe qual caminho está ativo.
- `CONTATOS_SELECT_COLUNAS`: constante única com as mesmas 27 colunas,
  compartilhada pelos dois caminhos — elimina o risco de divergência de
  schema entre eles.
- `invalidarCacheContatos` (`cacheKeys.ts`) já invalida por prefixo
  `["contatos"]`, cobrindo a nova chave `["contatos","compacto"]`
  automaticamente — nenhuma mudança necessária ali.
- `fetchAll.ts`: comentário do `fetchAllRows` atualizado — deixou de proibir
  o uso por `/contatos` (a proibição original era sobre um padrão diferente:
  buscar a tabela inteira só para AGREGAR/CONTAR no cliente, achados #3/#4 da
  auditoria anterior; aqui o uso é para alimentar filtro/ordenação/paginação
  local de um recorte específico, medido e comparado antes de adotar).

## 5. Achado lateral: contenção de CPU no ambiente de teste automatizado

Durante a homologação ao vivo (Playwright), medições de "clique até UI
atualizada" mostraram, de forma reprodutível **tanto no caminho novo quanto
no antigo (server-side, inalterado)**, pausas de vários segundos entre
renders — isolado via `PerformanceObserver({entryTypes:['longtask']})` e
logs de render. Investigação encontrou um processo `vite dev` duplicado
(`node`, PID 22908, escutando na porta 8081) consumindo ~1.862s de CPU
acumulado — órfão de um ciclo anterior desta mesma sessão. Ao encerrá-lo, o
padrão de pausas não desapareceu totalmente (a máquina segue com múltiplos
processos Chrome/VSCode/OneDrive concorrendo por CPU), então as medições de
"tempo de parede" via este navegador automatizado **não são confiáveis como
número absoluto** nesta sessão específica — por isso a tabela de evidência
deste ciclo usa contagem de requests, headers de resposta reais e
microbenchmarks isolados de JS (`performance.now()` sem depender de render
do navegador) como evidência primária, não o cronômetro de parede do
Playwright.

Isso não invalida a decisão: o ganho da Estratégia B independe da máquina de
teste — ele vem de eliminar 1–2 round-trips de rede por interação, o que é
estritamente melhor sob qualquer nível de contenção (uma máquina mais
carregada penaliza AINDA MAIS o caminho que depende de rede/scheduler, nunca
o contrário).

## 6. Não executado nesta auditoria (só documentado)

- Região do projeto Supabase: `cf-ray` mostra edge `GRU` (São Paulo), já
  próximo do usuário — não há indício de necessidade de migração de região.
  Se uma investigação futura quiser confirmar a região real do banco
  Postgres (não só do edge Cloudflare), isso exigiria acesso ao painel
  Supabase (fora do escopo desta auditoria de código).
- Extensão do caminho rápido para os demais filtros/views: possível ganho
  futuro, não implementado agora por risco de duplicar regra comercial sem
  necessidade comprovada (uso menos frequente que Status/Prioridade/busca).
