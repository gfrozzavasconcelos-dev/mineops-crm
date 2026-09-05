import { useQuery } from "@tanstack/react-query";
import { fetchAllRows } from "@/lib/crm/fetchAll";

export type EmpresaMin = {
  id: string;
  nome: string;
  /**
   * Setor da empresa (`SEGMENTOS`, constants.ts). Acrescentado em 2026-09-05
   * para o filtro de Setor dos Indicadores Comerciais, que precisa mapear
   * contato -> empresa -> setor. Custo: 1 coluna a mais em ~98 linhas, num
   * cache já compartilhado por ~17 telas com staleTime de 5min — muito menor
   * que abrir uma SEGUNDA consulta à mesma tabela só para o BI (que é o que a
   * auditoria de fechamento acabou de eliminar em outros pontos). Consumidores
   * que só usam id/nome seguem inalterados.
   */
  segmento: string | null;
};

/**
 * "Empresas mínimo" (id+nome, para popular selects/mapas de nome) — FONTE
 * ÚNICA da queryKey `["empresas-min"]`, compartilhada por ~16 telas/
 * componentes (auditoria de métricas, 2026-09-02).
 *
 * Achado real: cada consumidor definia sua PRÓPRIA `useQuery({queryKey:
 * ["empresas-min"], queryFn: ...})` — 14 delas com `supabase.from("empresas")
 * .select("id,nome")` cru (trunca em 1000 linhas, teto padrão do PostgREST),
 * só 2 já usando `fetchAllRows`. Como o React Query faz dedupe SOMENTE pela
 * CHAVE (nunca pelo corpo do `queryFn` — mesmo princípio já documentado em
 * `useDashboardData`/`useRegistrarInteracao`), qual implementação realmente
 * roda para preencher o cache depende de QUAL COMPONENTE MONTA PRIMEIRO: um
 * consumidor "seguro" (fetchAllRows) podia nunca chegar a rodar sua própria
 * queryFn se um consumidor "inseguro" já tivesse populado o cache antes —
 * fazendo a proteção contra truncamento equivaler a uma loteria de ordem de
 * navegação, não a uma garantia real. `empresas` tem ~100 linhas hoje (sem
 * efeito visível), mas é a mesma classe de bug já corrigida individualmente
 * em outros pontos desta auditoria.
 *
 * Consolidando numa ÚNICA implementação (aqui) e migrando todos os
 * consumidores para ela, a pergunta "qual queryFn roda" deixa de importar —
 * só existe uma, e é a segura.
 */
/**
 * `staleTime` de 5 minutos (auditoria de performance, 2026-09-03): mesmo
 * raciocínio de `useResponsaveis` — empresas mudam pouco durante uma sessão
 * de navegação, mas cada uma das ~17 telas que consomem este hook remontava
 * a consulta do zero a cada navegação (staleTime 0 = default). Medido ao
 * vivo: cada request paga ~700-900ms de overhead de transporte neste
 * ambiente (Postgres/PostgREST processam em dezenas de ms —
 * `x-envoy-upstream-service-time` confirmado nos headers de resposta), então
 * eliminar requests redundantes é o ganho de maior alavancagem disponível
 * sem mexer em schema/índice. Nunca bloqueia uma invalidação explícita
 * (`invalidateQueries` sempre força refetch, independente do staleTime).
 */
export function useEmpresasMin() {
  return useQuery({
    queryKey: ["empresas-min"],
    staleTime: 5 * 60_000,
    queryFn: () => fetchAllRows<EmpresaMin>("empresas", "id,nome,segmento", (q) => q.order("nome")),
  });
}
