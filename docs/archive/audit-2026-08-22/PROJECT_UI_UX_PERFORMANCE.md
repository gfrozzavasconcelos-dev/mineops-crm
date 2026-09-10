# UI/UX e performance — padrões atuais e gargalos (auditoria 2026-08-22)

## Stack de UI

TanStack Router (file-based, `src/routes/`), TanStack Query v5, Tailwind v4, componentes shadcn-style em `src/components/ui/`, React 19.

## Componentes compartilhados (inventário confirmado)

| Componente                                                                                                    | Arquivo                      | Consumidores                   | Observação                                                  |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------ | ----------------------------------------------------------- |
| `PageShell`/`PageHeader`                                                                                      | `PageShell.tsx`              | 27 arquivos                    | Layout universal, sem inconsistência                        |
| `QueryState`                                                                                                  | `PageShell.tsx`              | 11 arquivos                    | loading/error/empty de páginas de detalhe                   |
| `EmptyState`                                                                                                  | `EmptyState.tsx`             | 17 arquivos                    | Ver inconsistência abaixo                                   |
| `ListPagination`                                                                                              | `ListPagination.tsx`         | 13 arquivos                    | Sem inconsistência — nenhuma rota reimplementa paginação    |
| `FilterableColumnHeader` + `SelectFilterList`/`MultiSelectFilterList`/`ActiveFilterChip`/`ClickableCellValue` | `FilterableColumnHeader.tsx` | 12 arquivos                    | Ver inconsistências abaixo                                  |
| `DebouncedSearchInput`                                                                                        | `DebouncedSearchInput.tsx`   | 8 arquivos                     | Sem inconsistência — nenhuma rota reimplementa debounce     |
| `BulkActionBar`                                                                                               | `BulkActionBar.tsx`          | 5 arquivos                     | Sem inconsistência                                          |
| `StatusBadge`/`PriorityBadge` (+`SituacaoBadge`/`SituacaoContatosBadge`/`NegocioResumoBadge`)                 | `StatusBadge.tsx`            | `PriorityBadge` em 10 arquivos | Sem inconsistência de cor — só `StatusBadge.tsx` mapeia cor |
| `Table`/`TableHead`/`TableCell`                                                                               | `ui/table.tsx`               | 15 arquivos                    | `overflow-hidden` adicionado 2026-08-22 (ver Resize)        |

### Inconsistências reais encontradas (menores, não bloqueantes)

1. **"Faixa de filtro ativo + limpar tudo"** reimplementada de forma diferente em 2 lugares: `atividades.tsx` (borda+fundo `bg-accent/10`, ícone `h-4 w-4`) vs. `negocios/index.tsx` (sem borda, texto simples, ícone `h-3 w-3`, botão menor). Nenhum componente compartilhado existe para esse padrão.
2. **Chip "contato selecionado"** em `tarefas.tsx` quase duplica o CSS de `ActiveFilterChip` (`px-2 py-0.5` vs `px-2 py-1`, resto idêntico) — semanticamente diferente (item selecionado, não filtro ativo), mas deveria compartilhar um primitivo `Chip`/`RemovableTag`.
3. **Dois "empty state" paralelos**: `EmptyState` compartilhado (ícone + título + descrição) vs. um card local em `indicadores-comerciais.tsx` (`&lt;p className="text-xs text-muted-foreground p-3"&gt;`, sem ícone) para as listas compactas da aba "Qualidade dos dados" — provavelmente intencional (grid compacto), mas é uma segunda convenção.
4. **String "Nenhum contato vinculado." duplicada literalmente** em `negocios/$id.tsx:357` e `tarefas/$id.tsx:232`, sem usar `EmptyState`.

## Hooks (inventário)

`use-mobile.tsx` (breakpoint 768px), `usePendingKeys.ts` (Set de chaves "salvando" por célula — corrige bug onde editar 1 célula desabilitava a mesma coluna em TODAS as linhas), `useAtividadesData.ts` (7 queries + 7 mutations, hub de Atividades), `useEmpresasParaRevisao.ts` (unifica 2 queries redundantes de Duplicados), `useExcluirContato.ts` (implementação única de exclusão, com `cancelQueries`+`removeQueries` para evitar ressuscitar registro excluído), `useModeloComercialPagina.ts` (jornada comercial, escopo só da página atual), `useRegistrarInteracao.ts` (3 camadas de proteção contra duplo-clique/duplicata), `useResizableColumns.tsx` (ver Resize).

## Query keys e cache

- `staleTime: 30_000`, `refetchOnWindowFocus: false`, `retry: 1` (`src/router.tsx`), `gcTime` = default da lib (5min), nunca sobrescrito.
- `["empresas-min"]` e `["responsaveis"]` são usados de forma CONSISTENTE (mesmo select) em 14 arquivos cada — já corrigido em auditoria anterior (comentários documentam a correção).
- **Exceções deliberadas e corretas**: `["responsaveis","email-ativo"]` (select mais largo, chave separada de propósito, com teste estático garantindo que nenhuma tela nova reintroduza a colisão) e `["responsaveis-admin"]` (tela de CRUD, invalida ambas as chaves).
- Nenhuma duplicação de chave/formato acidental encontrada nas entidades verificadas (contatos, empresas, negócios).

## Mutations — padrão de feedback (auditoria confirma o trabalho já feito nesta mesma sessão)

- **Update otimista** (`onMutate` + patch de cache + rollback em `onError`) usado especificamente onde a interação precisa parecer instantânea: edição inline de célula (Contatos/Empresas), toggle concluir/reabrir (Tarefas), drag-and-drop de etapa (Oportunidades Kanban) — todos com comentário datado 2026-08-22 explicando o motivo (round-trip parecia travar em rede lenta).
- Criar/editar/excluir (formulários em diálogo) e bulk-delete continuam invalidate-then-refetch — padrão aceitável para essas interações (usuário já espera um pequeno delay ao salvar um formulário).
- Toast de sucesso/erro presente em quase toda mutation, exceto o drag-and-drop de Oportunidades (silencioso no sucesso, por design — só erro tem toast).
- Pending desabilita só a célula/linha afetada (`usePendingKeys`), nunca a tela inteira, em todos os pontos revisados.

## Resize de colunas (Contatos) — causa raiz e correção (trabalho desta mesma sessão)

- **Causa raiz original**: `setState` do React a cada `mousemove` durante o arraste → re-render da tabela inteira (50 linhas) por pixel movido.
- **Correção**: largura escrita direto no DOM via `ref` durante o arraste; `setState` só uma vez, no `pointerup` (persiste + grava `localStorage`). Pointer Events + `setPointerCapture` em vez de `mousemove`/`mouseup` em `window`.
- **Confinamento de conteúdo** (2ª correção, mesma sessão): `overflow-hidden` adicionado ao `TableCell`/`TableHead` compartilhados (seguro — dropdowns do Radix são portalados, não são cortados); `min-w-0` adicionado em toda a cadeia flex das células Empresa/Cargo-Área/Contato para permitir que o conteúdo realmente encolha em vez de invadir a coluna vizinha.
- Testado ao vivo (Playwright): arrasto rápido/lento, larguras mínimas agressivas em 2 colunas diferentes — conteúdo permaneceu confinado, sem overlap, sem seleção de texto acidental, sem disparo de sort/filtro.
- Persistência: `localStorage`, chave por tabela (`col-widths:contatos`), nunca no Supabase.

## Navegação

- TanStack Router — client-side puro, shell (sidebar) montado uma única vez em `__root.tsx`, nunca remontado entre rotas. Confirmado ao vivo: trocar de rota não gera reload nem flash.
- `keepPreviousData` usado nas listagens paginadas (Contatos, Empresas, Tarefas, Negócios, Interações) — trocar de página/filtro nunca substitui a tabela por "Carregando…" depois da primeira carga real.

## Áreas não auditadas exaustivamente

Dashboard/Indicadores Comerciais foram revisados a fundo (rotas + queries). Interações/Importação/Modelos/Configurações foram mapeados (filtros/paginação/mutations) mas não passaram por um profiling de renderização dedicado nesta auditoria — se necessário, é um próximo passo pontual, não uma pendência crítica.
