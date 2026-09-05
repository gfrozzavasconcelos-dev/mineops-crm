import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type TableName = keyof Database["public"]["Tables"];

/**
 * Busca todas as linhas de uma tabela em lotes de 1000, contornando o limite
 * padrão de página do PostgREST/Supabase. Usar para tabelas de cálculo de
 * indicadores (ex.: contatos, para estatísticas agregadas por empresa) e,
 * desde a auditoria de performance de 2026-09-03, também pelo caminho rápido
 * client-side de /contatos (ver `elegivelParaFastPath` em
 * `src/routes/contatos/index.tsx`) — medido ao vivo que, para os filtros mais
 * comuns (busca/Status/Prioridade), carregar o dataset compacto uma vez e
 * filtrar em memória é ordens de grandeza mais rápido que um round-trip por
 * interação neste ambiente. A listagem paginada de /contatos com filtros MAIS
 * específicos (empresa, área, senioridade, responsável, serviços/produtos,
 * canal, origem, LinkedIn, follow-up, ou qualquer view além de "todos")
 * continua usando .range() com filtros server-side — não foi portada nesta
 * auditoria (ver docs/otimizacao-performance-contatos-2026-09-03.md).
 *
 * A 1ª página já pede o total (`count: "exact"`) e as páginas restantes são
 * disparadas em paralelo (Promise.all), não uma de cada vez — mesmo volume de
 * dados buscado, mas o tempo de espera passa a ser o da página mais lenta, não
 * a soma de todas (ver docs/diagnostico-performance-arquitetura-crm.md,
 * achado #3/#4: esta função é chamada por Dashboard, Empresas, Oportunidades,
 * Tarefas, Interações, Negócios e Importar/Exportar).
 *
 * `applyFilter` (opcional) aplica `.eq()/.in()/.not()` etc. ANTES do `.range()`
 * — reduz o volume buscado quando só um subconjunto da tabela é relevante
 * (ex.: useAtividadesData só precisa de status não-encerrados), sem tirar a
 * proteção contra o limite de 1000 linhas do PostgREST para esse subconjunto.
 * Retrocompatível: omitir o argumento mantém o comportamento anterior (tabela
 * inteira) para os demais chamadores.
 */
export async function fetchAllRows<T>(
  table: TableName,
  select: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  applyFilter?: (q: any) => any,
  // `parallelCount` (auditoria de performance, opt-in — NUNCA o default):
  // separa a contagem (`count:"exact",head:true`, sem linhas) da 1ª página de
  // dados, disparando as duas em paralelo, em vez de embutir `count:"exact"`
  // na própria página 1 (comportamento default, inalterado). Medido ao vivo
  // (Contatos, 4.298 linhas/5 páginas): a página 1 com count embutido pagava
  // ~1200ms de parede (a maior das 5, mesmo com upstream Postgres parecido às
  // demais) só por ser a única requisição que precisa fechar a contagem exata
  // antes de responder — com a contagem isolada num HEAD (corpo zero), a
  // 1ª "onda" fica mais leve e TODAS as páginas de dados (0..N, não mais só
  // 1..N) disparam juntas na 2ª onda. Critério explícito para não virar
  // default global: tabelas pequenas (a maioria dos ~8 chamadores desta
  // função) já cabem numa única página e NUNCA pagariam esta requisição
  // extra sem ganho nenhum — só telas com dataset realmente grande (hoje,
  // só o fast-path de Contatos) devem optar por isto.
  opts?: { parallelCount?: boolean },
): Promise<T[]> {
  const pageSize = 1000;
  const baseQuery = (withCount: boolean) => {
    const base = supabase.from(table).select(select, withCount ? { count: "exact" } : undefined);
    return applyFilter ? applyFilter(base) : base;
  };

  if (opts?.parallelCount) {
    const countQuery = () => {
      const base = supabase.from(table).select(select, { count: "exact", head: true });
      return applyFilter ? applyFilter(base) : base;
    };
    const [countResp, firstPageResp] = await Promise.all([
      countQuery(),
      baseQuery(false).range(0, pageSize - 1),
    ]);
    if (countResp.error) throw countResp.error;
    if (firstPageResp.error) throw firstPageResp.error;
    const firstPage = (firstPageResp.data ?? []) as T[];
    const total = countResp.count ?? firstPage.length;

    if (firstPage.length < pageSize || total <= pageSize) return firstPage;

    const remainingPages = Math.ceil((total - pageSize) / pageSize);
    const rest = await Promise.all(
      Array.from({ length: remainingPages }, (_, i) => {
        const offset = pageSize * (i + 1);
        return baseQuery(false).range(offset, offset + pageSize - 1);
      }),
    );
    const all = [...firstPage];
    for (const page of rest) {
      if (page.error) throw page.error;
      all.push(...((page.data ?? []) as T[]));
    }
    return all;
  }

  const first = await baseQuery(true).range(0, pageSize - 1);
  if (first.error) throw first.error;
  const firstPage = (first.data ?? []) as T[];
  const total = first.count ?? firstPage.length;

  if (firstPage.length < pageSize || total <= pageSize) return firstPage;

  const remainingPages = Math.ceil((total - pageSize) / pageSize);
  const rest = await Promise.all(
    Array.from({ length: remainingPages }, (_, i) => {
      const offset = pageSize * (i + 1);
      return baseQuery(false).range(offset, offset + pageSize - 1);
    }),
  );

  const all = [...firstPage];
  for (const page of rest) {
    if (page.error) throw page.error;
    all.push(...((page.data ?? []) as T[]));
  }
  return all;
}
