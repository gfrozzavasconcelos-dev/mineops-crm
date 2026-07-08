import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type TableName = keyof Database["public"]["Tables"];

/**
 * Busca todas as linhas de uma tabela em lotes de 1000, contornando o limite
 * padrão de página do PostgREST/Supabase. Usar apenas para tabelas de cálculo
 * de indicadores (ex.: contatos, para estatísticas agregadas por empresa) —
 * a listagem paginada de /contatos continua usando .range() com filtros
 * server-side e não deve chamar esta função.
 */
export async function fetchAllRows<T>(table: TableName, select: string): Promise<T[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: T[] = [];
  for (;;) {
    const { data, error } = await supabase.from(table).select(select).range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = (data ?? []) as T[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}
