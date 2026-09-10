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
 *
 * `retornarLinhas` (opcional, default false): quando true, cada INSERT usa
 * `.select()` e as linhas criadas voltam em `linhas` — necessário para quem
 * precisa do `id` gerado (ex.: criação de empresas novas na importação de
 * contatos, que precisa mapear `empresa_id` para os contatos logo em
 * seguida). Sem essa flag, nenhum dado extra é transferido — mantém o
 * comportamento/custo de rede de antes para os chamadores que só precisam
 * da contagem (contatos/tarefas/oportunidades, lotes grandes).
 */
export async function inserirEmLotes(
  tabela: TableName,
  payloads: Record<string, unknown>[],
  opcoes?: { retornarLinhas?: boolean },
): Promise<{ ok: number; fail: number; linhas: Record<string, unknown>[] }> {
  let ok = 0;
  let fail = 0;
  const linhas: Record<string, unknown>[] = [];
  const retornar = opcoes?.retornarLinhas ?? false;
  for (let i = 0; i < payloads.length; i += TAMANHO_LOTE_IMPORTACAO) {
    const lote = payloads.slice(i, i + TAMANHO_LOTE_IMPORTACAO);
    if (!retornar) {
      const { error } = await supabase.from(tabela).insert(lote as never);
      if (!error) {
        ok += lote.length;
        continue;
      }
      for (const item of lote) {
        const { error: erroLinha } = await supabase.from(tabela).insert(item as never);
        if (erroLinha) fail++;
        else ok++;
      }
      continue;
    }
    const { data, error } = await supabase
      .from(tabela)
      .insert(lote as never)
      .select();
    if (!error) {
      ok += lote.length;
      if (data) linhas.push(...(data as Record<string, unknown>[]));
      continue;
    }
    for (const item of lote) {
      const { data: dataLinha, error: erroLinha } = await supabase
        .from(tabela)
        .insert(item as never)
        .select();
      if (erroLinha) {
        fail++;
      } else {
        ok++;
        if (dataLinha) linhas.push(...(dataLinha as Record<string, unknown>[]));
      }
    }
  }
  return { ok, fail, linhas };
}
