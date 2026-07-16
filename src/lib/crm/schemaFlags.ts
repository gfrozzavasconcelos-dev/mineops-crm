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
// oportunidades_negocios.sql aplicada em 2026-07-14 (`supabase db push
// --include-all`, confirmada via `supabase migration list` e via leitura
// direta das colunas — 200 OK; registros existentes receberam prioridade
// "Média" via DEFAULT, nenhuma data foi inventada). Flag virada para `true`
// nesta mesma tarefa — única alteração de código necessária.
//
// VERIFICACOES_ACEITE_DISPONIVEL: migration
// 20260715130000_verificacoes_aceite_convite.sql aplicada em 2026-07-15
// (Supabase Management API, confirmada via leitura direta das 2 colunas —
// 200 OK, valores DEFAULT em todas as linhas existentes: verificacoes_convite=0,
// verificacao_convite_em=null). Flag virada para `true` nesta mesma tarefa —
// única alteração de código necessária para destravar a funcionalidade.
// ---------------------------------------------------------------------------

/** `contatos.perda_motivos` / `oportunidades.perda_motivos` / `negocios.perda_motivos` — migration 20260713100000 (aplicada). */
export const PERDA_MOTIVOS_DISPONIVEL = true;

/** `oportunidades.proximo_followup`/`prioridade`, `negocios.proxima_acao`/`prioridade` — migration 20260713110000 (aplicada). */
export const PRAZO_OPORTUNIDADES_DISPONIVEL = true;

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

/** `contatos.verificacoes_convite`/`verificacao_convite_em` — migration 20260715130000 (aplicada em 2026-07-15). Regra "3 verificações sem aceite", ver src/lib/crm/verificacoesAceite.ts. */
export const VERIFICACOES_ACEITE_DISPONIVEL = true;

/**
 * Remove `verificacoes_convite`/`verificacao_convite_em` de um patch/insert
 * antes de enviar ao Supabase, enquanto VERIFICACOES_ACEITE_DISPONIVEL for
 * `false` — mesmo padrão de protegerPatchPerdaMotivos. Quando a flag virar
 * `true`, devolve o objeto inalterado.
 */
export function protegerPatchVerificacoesAceite<T extends Record<string, unknown>>(patch: T): T {
  if (VERIFICACOES_ACEITE_DISPONIVEL) return patch;
  if (!("verificacoes_convite" in patch) && !("verificacao_convite_em" in patch)) return patch;
  const resto = { ...patch };
  delete (resto as Record<string, unknown>).verificacoes_convite;
  delete (resto as Record<string, unknown>).verificacao_convite_em;
  return resto as T;
}

/** Acrescenta ",verificacoes_convite,verificacao_convite_em" a uma lista de colunas de SELECT de `contatos` só quando as colunas já existirem no banco. */
export function comSelectVerificacoesAceite(colunas: string): string {
  return VERIFICACOES_ACEITE_DISPONIVEL ? `${colunas},verificacoes_convite,verificacao_convite_em` : colunas;
}

/** `contatos.servico_produto` — migration 20260716120000 (criada, NÃO aplicada). Vira `true` só depois da migration ser aplicada. */
export const SERVICO_PRODUTO_DISPONIVEL = false;

/**
 * Remove `servico_produto` de um patch/insert antes de enviar ao Supabase,
 * enquanto SERVICO_PRODUTO_DISPONIVEL for `false` — mesmo padrão de
 * protegerPatchPerdaMotivos. Quando a flag virar `true`, devolve o objeto
 * inalterado, sem precisar tocar nenhum call-site.
 */
export function protegerPatchServicoProduto<T extends Record<string, unknown>>(patch: T): T {
  if (SERVICO_PRODUTO_DISPONIVEL) return patch;
  if (!("servico_produto" in patch)) return patch;
  const { servico_produto, ...resto } = patch;
  return resto as T;
}

/** Acrescenta ",servico_produto" a uma lista de colunas de SELECT de `contatos` só quando a coluna já existir no banco. */
export function comSelectServicoProduto(colunas: string): string {
  return SERVICO_PRODUTO_DISPONIVEL ? `${colunas},servico_produto` : colunas;
}

/** Aplica a mesma proteção a um filtro `.in`/`.eq` de `servico_produto` — enquanto a flag for `false`, nunca envia a cláusula (a coluna não existe no banco real ainda). */
export function podeFiltrarServicoProduto(): boolean {
  return SERVICO_PRODUTO_DISPONIVEL;
}
