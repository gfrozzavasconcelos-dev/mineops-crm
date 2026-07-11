import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type TableName = keyof Database["public"]["Tables"];

/**
 * Busca todas as linhas de uma tabela em lotes de 1000, contornando o limite
 * padrão de página do PostgREST/Supabase. Usar apenas para tabelas de cálculo
 * de indicadores (ex.: contatos, para estatísticas agregadas por empresa) —
 * a listagem paginada de /contatos continua usando .range() com filtros
 * server-side e não deve chamar esta função.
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
): Promise<T[]> {
  const pageSize = 1000;
  const filtered = () => {
    const base = supabase.from(table).select(select, { count: "exact" });
    return applyFilter ? applyFilter(base) : base;
  };
  const first = await filtered().range(0, pageSize - 1);
  if (first.error) throw first.error;
  const firstPage = (first.data ?? []) as T[];
  const total = first.count ?? firstPage.length;

  if (firstPage.length < pageSize || total <= pageSize) return firstPage;

  const remainingPages = Math.ceil((total - pageSize) / pageSize);
  const rest = await Promise.all(
    Array.from({ length: remainingPages }, (_, i) => {
      const offset = pageSize * (i + 1);
      const base = supabase.from(table).select(select);
      const q = applyFilter ? applyFilter(base) : base;
      return q.range(offset, offset + pageSize - 1);
    }),
  );

  const all = [...firstPage];
  for (const page of rest) {
    if (page.error) throw page.error;
    all.push(...((page.data ?? []) as T[]));
  }
  return all;
}
