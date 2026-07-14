// ---------------------------------------------------------------------------
// Flags de disponibilidade de schema — protegem o código contra colunas que
// já existem em src/integrations/supabase/types.ts (para o build passar) mas
// AINDA NÃO foram aplicadas no banco real.
//
// PERDA_MOTIVOS_DISPONIVEL: migration 20260713100000_perda_motivos.sql
// aplicada em 2026-07-14 (`supabase db push --include-all`, confirmada via
// `supabase migration list` e via leitura direta das 3 colunas — 200 OK).
// Flag virada para `true` nesta mesma tarefa — única alteração de código
// necessária para destravar a funcionalidade.
//
// PRAZO_OPORTUNIDADES_DISPONIVEL: migration 20260713110000_prazo_
// oportunidades_negocios.sql ainda NÃO aplicada (deliberadamente excluída do
// lote de 2026-07-14 — formulários/queries que usariam essas colunas ainda
// não existem no código). Continua `false`. Confirmado empiricamente (REST
// direto): selecionar `oportunidades.proximo_followup`/`prioridade` ou
// `negocios.proxima_acao`/`prioridade` hoje retorna 400 "column ... does not
// exist" (Postgrest 42703) — e um SELECT com erro falha a query INTEIRA, não
// só a coluna.
// ---------------------------------------------------------------------------

/** `contatos.perda_motivos` / `oportunidades.perda_motivos` / `negocios.perda_motivos` — migration 20260713100000 (aplicada). */
export const PERDA_MOTIVOS_DISPONIVEL = true;

/** `oportunidades.proximo_followup`/`prioridade`, `negocios.proxima_acao`/`prioridade` — migration 20260713110000. */
export const PRAZO_OPORTUNIDADES_DISPONIVEL = false;

/**
 * Remove `perda_motivos` de um patch/insert antes de enviar ao Supabase,
 * enquanto PERDA_MOTIVOS_DISPONIVEL for `false` — nunca envia uma chave que o
 * PostgREST rejeitaria com "column does not exist". Quando a flag virar
 * `true`, esta função passa a devolver o objeto inalterado, sem precisar
 * tocar nenhum call-site.
 */
export function protegerPatchPerdaMotivos<T extends Record<string, unknown>>(patch: T): T {
  if (PERDA_MOTIVOS_DISPONIVEL) return patch;
  if (!("perda_motivos" in patch)) return patch;
  const { perda_motivos, ...resto } = patch;
  return resto as T;
}

/** Acrescenta ",perda_motivos" a uma lista de colunas de SELECT só quando a coluna já existir no banco. */
export function comSelectPerdaMotivos(colunas: string): string {
  return PERDA_MOTIVOS_DISPONIVEL ? `${colunas},perda_motivos` : colunas;
}

// PRAZO_OPORTUNIDADES_DISPONIVEL não tem helper de proteção ainda porque
// nenhum formulário/query usa `oportunidades.proximo_followup`/`prioridade`
// nem `negocios.proxima_acao`/`prioridade` hoje (essa parte da funcionalidade
// é implementada DEPOIS da migration ser aplicada — ver relatório desta
// tarefa, Seção 9/11). A flag existe só para o próximo trabalho já ter onde
// ligar, sem precisar decidir o nome de novo.
