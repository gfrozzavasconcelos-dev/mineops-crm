import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type TableName = keyof Database["public"]["Tables"];

const TAMANHO_LOTE_IMPORTACAO = 200;

/**
 * Grava em lotes (em vez de 1 INSERT por linha) — reutilizada pela
 * importação geral (`/importar`) e pela importação de contatos por empresa,
 * nunca duplicada entre os dois fluxos. Se um lote falhar (ex.: 1 linha com
 * dado inválido no meio de 200 válidas), refaz SÓ esse lote linha a linha
 * para não perder as válidas e manter a contagem ok/fail exata.
 */
export async function inserirEmLotes(
  tabela: TableName,
  payloads: Record<string, unknown>[],
): Promise<{ ok: number; fail: number }> {
  let ok = 0;
  let fail = 0;
  for (let i = 0; i < payloads.length; i += TAMANHO_LOTE_IMPORTACAO) {
    const lote = payloads.slice(i, i + TAMANHO_LOTE_IMPORTACAO);
    const { error } = await supabase.from(tabela).insert(lote as never);
    if (!error) {
      ok += lote.length;
      continue;
    }
    for (const item of lote) {
      const { error: erroLinha } = await supabase.from(tabela).insert(item as never);
      if (erroLinha) fail++; else ok++;
    }
  }
  return { ok, fail };
}
