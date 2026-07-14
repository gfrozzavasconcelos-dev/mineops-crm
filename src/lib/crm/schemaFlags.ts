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

/**
 * Remove `proximo_followup`/`prioridade` de um patch/insert de `oportunidades`
 * antes de enviar ao Supabase, enquanto PRAZO_OPORTUNIDADES_DISPONIVEL for
 * `false` — mesmo padrão de protegerPatchPerdaMotivos. Quando a flag virar
 * `true`, devolve o objeto inalterado.
 */
export function protegerPatchPrazoOportunidades<T extends Record<string, unknown>>(patch: T): T {
  if (PRAZO_OPORTUNIDADES_DISPONIVEL) return patch;
  if (!("proximo_followup" in patch) && !("prioridade" in patch)) return patch;
  const resto = { ...patch };
  delete (resto as Record<string, unknown>).proximo_followup;
  delete (resto as Record<string, unknown>).prioridade;
  return resto as T;
}

/** Acrescenta ",proximo_followup,prioridade" a uma lista de colunas de SELECT de `oportunidades` só quando as colunas já existirem no banco. */
export function comSelectPrazoOportunidades(colunas: string): string {
  return PRAZO_OPORTUNIDADES_DISPONIVEL ? `${colunas},proximo_followup,prioridade` : colunas;
}

/**
 * Remove `proxima_acao`/`prioridade` de um patch/insert de `negocios` antes de
 * enviar ao Supabase, enquanto PRAZO_OPORTUNIDADES_DISPONIVEL for `false`.
 * `negocios.proximo_followup` NUNCA é removido aqui — já existe no banco real
 * desde antes desta migration, não é protegido pela flag.
 */
export function protegerPatchPrazoNegocios<T extends Record<string, unknown>>(patch: T): T {
  if (PRAZO_OPORTUNIDADES_DISPONIVEL) return patch;
  if (!("proxima_acao" in patch) && !("prioridade" in patch)) return patch;
  const resto = { ...patch };
  delete (resto as Record<string, unknown>).proxima_acao;
  delete (resto as Record<string, unknown>).prioridade;
  return resto as T;
}

/** Acrescenta ",proxima_acao,prioridade" a uma lista de colunas de SELECT de `negocios` só quando as colunas já existirem no banco. */
export function comSelectPrazoNegocios(colunas: string): string {
  return PRAZO_OPORTUNIDADES_DISPONIVEL ? `${colunas},proxima_acao,prioridade` : colunas;
}
