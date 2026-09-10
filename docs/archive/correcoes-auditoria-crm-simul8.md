# Correções aplicadas — Auditoria Geral CRM SIMUL8

> Registro das correções aplicadas a partir de `docs/auditoria-geral-crm-simul8.md`.
> RLS **não foi alterada** — apenas planejada em `docs/plano-rls-crm-simul8.md`.
> Nenhum dado real foi alterado manualmente; a única operação em dados foi um
> dry-run (sem `--apply`) que não gravou nada.

## 1. Problemas corrigidos

### F-01 — Exportação de Contatos truncava em 1000 de 2866 registros

Todas as 5 consultas de `/importar` (`empresas`, `contatos`, `interações`,
`tarefas`, `oportunidades`) passaram a usar `fetchAllRows` (paginação em lotes de
1000), em vez de `select("*")` sem `range()`. Cada exportação agora:

- nunca fica truncada, independente do tamanho da tabela;
- mostra um toast com o total exportado (`"2866 contatos exportado(s)."`);
- se a consulta ainda estiver carregando ou tiver falhado, mostra `toast.error`
  explicando o motivo e **não gera um CSV parcial/vazio fingindo sucesso**.

**Validado end-to-end**: cliquei em "Exportar contatos (CSV)" no navegador, o
toast mostrou "2866 contatos exportado(s).", e o arquivo baixado tinha exatamente
2866 linhas de dados (confirmado com `wc -l`).

### F-02 — Oportunidades sem "Etapa" ficavam invisíveis no Kanban

- Criado `src/lib/crm/oportunidades.ts` com `normalizarEtapaOportunidade()` —
  mesmo padrão de `normalizarStatusAbordagem()` em `situacao.ts`: nunca retorna
  um valor fora de `ETAPAS_FUNIL`, nunca lança erro, "Lead identificado" e
  "Abordagem iniciada" (etapas antigas/removidas) e qualquer valor desconhecido
  caem no fallback `"Interesse confirmado"`.
- `importar.tsx`: o default de `etapa` na importação de oportunidades agora usa
  esse normalizador em vez do literal `"Lead identificado"`. O CSV de exemplo
  também foi corrigido.
- `oportunidades.tsx`: a consulta que alimenta o Kanban agora normaliza a etapa
  na leitura (sem gravar no banco) — nenhuma oportunidade pode ficar invisível,
  mesmo que o valor no banco esteja fora da lista oficial. Quando isso acontece,
  um banner discreto avisa quantas oportunidades foram exibidas com etapa
  normalizada e recomenda abrir e salvar cada uma para corrigir no banco.
- Como a normalização acontece **antes** do cálculo do Pipeline, o total do
  cabeçalho e a soma das colunas do Kanban agora **sempre batem**, por
  construção — não é mais possível ter um valor contado no total sem uma coluna
  correspondente.
- Criado `scripts/normalize-etapa-oportunidades.ts` (`npm run normalize:etapa`,
  dry-run por padrão, `--apply` para gravar) para corrigir etapas antigas já
  existentes no banco. **Rodei o dry-run**: as 2 oportunidades reais já têm
  etapas oficiais (`"Diagnóstico em andamento"` e `"Proposta enviada"`) — 0
  mudanças necessárias, `--apply` não foi executado.

### F-05 — Dashboard, Contato, Empresa e Negócio individuais presos em "Carregando…"

Criado `QueryState` em `src/components/PageShell.tsx` — componente compartilhado
que decide entre carregando / erro / vazio real, nunca deixando a tela presa
indefinidamente. Aplicado nas 4 páginas identificadas na auditoria
(`contatos/$id.tsx`, `empresas/$id.tsx`, `negocios/$id.tsx`, `routes/index.tsx`).
Cada uma agora distingue `isLoading`, `isError` (com mensagem específica) e
"não encontrado", e loga o erro real no console **só em desenvolvimento**
(`import.meta.env.DEV`), sem expor nenhuma credencial.

**Validado no navegador**: acessei `/empresas/00000000-0000-0000-0000-000000000000`
(id inexistente) — antes da correção, isso ficaria preso em "Carregando…" para
sempre; agora mostra "Erro ao carregar esta empresa — verifique sua conexão e
atualize a página." imediatamente.

### F-06 — Dashboard mascarava erro de rede como "0 registros"

O Dashboard foi reestruturado: em vez de uma consulta combinada (`fetchStats`)
que escondia erros de `empresas`/`tarefas` atrás de `?? []`, agora são **3
consultas independentes** (`useDashboardData()`), cada uma verificando `error`
de verdade. Cada card do Dashboard (`KpiCard`) e cada linha de "Ações
prioritárias" (`PriorityActionRow`) ganhou uma prop `error` — quando a consulta
da qual o card depende falha, ele mostra **"Erro"** em vermelho no lugar do
número, nunca "0". Um banner no topo do Dashboard avisa exatamente quais dados
falharam ("Não foi possível carregar: tarefas", por exemplo), sem quebrar o
restante da tela — os cards que dependem só das consultas que funcionaram
continuam mostrando os números corretos normalmente.

**Validado no navegador**: Dashboard carregado normalmente mostra os mesmos
números de antes da refatoração (45 empresas, 2866 contatos, 224 convites
enviados, etc.) — confirma que a reestruturação não alterou nenhum cálculo,
só a forma de tratar falha.

### Escopo 5 — `/contatos` mostrando "0 contatos" antes de carregar

Já havia sido corrigido numa tarefa anterior desta sessão. Revalidei que a
correção continua intacta (`isLoading`/`isError` no cabeçalho e na tabela) — sem
necessidade de nova alteração.

## 2. Arquivos alterados

- `src/routes/importar.tsx` — exportação paginada com feedback de total e erro.
- `src/routes/oportunidades.tsx` — normalização de etapa na leitura + banner de aviso.
- `src/lib/crm/oportunidades.ts` (novo) — normalizador de etapa.
- `src/lib/crm/constants.ts` — exporta o tipo `Etapa`.
- `scripts/normalize-etapa-oportunidades.ts` (novo) — script dry-run/apply.
- `package.json` — novo comando `normalize:etapa`.
- `src/components/PageShell.tsx` — novo componente `QueryState`.
- `src/routes/contatos/$id.tsx`, `src/routes/empresas/$id.tsx`,
  `src/routes/negocios/$id.tsx` — tratamento de erro via `QueryState`.
- `src/routes/index.tsx` (Dashboard) — reestruturado em 3 consultas
  independentes + estado de erro por card.
- `docs/plano-rls-crm-simul8.md` (novo) — plano técnico de RLS, nenhuma alteração aplicada.
- `docs/correcoes-auditoria-crm-simul8.md` (este arquivo, novo).

## 3. O que foi validado

- `npx tsc --noEmit` — sem erros, em cada etapa da correção.
- `npm run build` — sucesso.
- `npm run lint` — mesmo baseline de antes (1 erro `prefer-const` pré-existente
  em `scripts/import-contatos.ts`, 9 warnings pré-existentes de
  `react-hooks/exhaustive-deps`/`react-refresh`; nenhum problema novo
  introduzido pelas correções desta tarefa). O ruído de ~12 mil erros
  "Delete `␍`" (CRLF) já identificado na auditoria (F-14) continua sem correção
  — fora do escopo desta tarefa.
- Testado no navegador (`npm run dev`, Supabase `mineops-crm` real):
  - `/dashboard` — números corretos, sem regressão.
  - `/contatos` — paginação, total real, sem "0" prematuro.
  - `/empresas` — listagem e contadores corretos.
  - `/oportunidades` — Kanban correto, pipeline bate com as colunas, sem
    banner de aviso (as 2 oportunidades reais já eram válidas).
  - `/negocios` — tabela vazia tratada corretamente (0 registros reais).
  - `/importar` — exportação de contatos confirmada em 2866 registros (toast +
    arquivo baixado e contado).
  - Página de empresa individual com id inexistente — erro claro, não fica
    presa em "Carregando…".
- `npm run normalize:etapa` (dry-run) — 0 mudanças necessárias nas 2
  oportunidades reais existentes.

## 4. O que ficou pendente

- **F-03/F-13 e RLS** — não corrigidos nesta etapa, por decisão explícita do
  escopo (só planejamento, ver `docs/plano-rls-crm-simul8.md`).
- **F-04** (importação via UI sem deduplicação de aplicação, só índices únicos
  parciais no banco) — não corrigido nesta etapa; não fazia parte do escopo
  pedido (Escopos 1–6 focaram em exportação truncada, Kanban, loading/erro e
  RLS). Continua registrado na auditoria original.
- **F-07** (duas réguas de classificação de prioridade divergentes) — não
  corrigido, fora do escopo desta tarefa.
- **F-08** (componentes grandes) — não corrigido, é melhoria futura de baixa
  urgência.
- **F-09** (colisão de `queryKey` "contatos-min" entre páginas com selects
  diferentes) — não corrigido nesta etapa; continua sendo um risco de
  performance/consistência menor, não crítico.
- **F-11/F-12** (referências mortas: `"Conexão aceita"` em `StatusBadge`,
  `canal_principal` sem uso) — não corrigidos, são limpezas cosméticas de
  baixo risco/baixa urgência.
- **F-14/F-15** (ruído de lint CRLF, warnings de `exhaustive-deps`) — não
  corrigidos nesta etapa.

## 5. Riscos remanescentes

- RLS continua totalmente aberta — risco de segurança já documentado, decisão
  de quando endereçar é do usuário (ver Seção 7 abaixo).
- A importação de contatos via `/importar` ainda depende só de índices únicos
  parciais do banco para evitar duplicidade — contatos sem empresa vinculada e
  sem LinkedIn preenchido não têm nenhuma proteção contra duplicação.
- Nenhum teste automatizado existe no projeto — toda validação de regressão
  desta tarefa foi manual (build + navegação assistida).

## 6. Próximos passos recomendados

1. Decidir com o usuário se/quando iniciar a Fase 1 do plano de RLS
   (implementar autenticação) — é o maior bloqueio estrutural para qualquer
   avanço de segurança.
2. Corrigir F-04 (deduplicação na importação via UI) se o time comercial usar
   `/importar` para cargas reais com frequência.
3. Corrigir F-09 (chaves de cache de "contatos-min") — baixo esforço, evita um
   efeito colateral sutil já potencializado pelo `staleTime` adicionado numa
   tarefa de performance anterior.
4. Resolver F-14 (configuração de fim de linha do Prettier/ESLint) para que o
   lint volte a ser útil no dia a dia.
5. Avaliar F-07 e F-08 como parte de um ciclo de manutenção/refatoração
   futuro, sem pressa.

## 7. Itens que exigem decisão do usuário

- **RLS (F-03)**: manter aberta até haver autenticação, ou investir agora em
  autenticação para poder fechar RLS? Nenhuma ação de RLS deve ser tomada sem
  essa decisão — ver `docs/plano-rls-crm-simul8.md` para o plano completo em
  fases, com SQL proposto (não aplicado) e estratégia de rollback.
- **F-13 (Status editável via Configurações)**: vale o esforço de tornar
  Status de Contato/Empresa editável pela equipe via `/configuracoes`, ou isso
  permanece fixo no código como está hoje?
- **F-04 (deduplicação na importação via UI)**: se `/importar` for usado com
  frequência para cargas reais, vale reforçar a deduplicação de aplicação
  (hoje só há proteção parcial via banco).

---

## Confirmações finais

- `npm run build`: sucesso.
- `git status`: nenhum arquivo sensível staged (verificado — ver mensagem final
  da tarefa para a lista exata).
- Nenhuma migration de RLS foi aplicada — só planejada.
- Nenhuma migration destrutiva foi rodada.
- O único dry-run rodado (`normalize:etapa`) não gravou nada no banco (0
  mudanças necessárias, `--apply` não foi usado).
- Nenhum dado real foi alterado manualmente.
- Nenhuma credencial, `.env`, `.env.local`, backup real, CSV real ou log
  sensível foi exposto ou commitado.
