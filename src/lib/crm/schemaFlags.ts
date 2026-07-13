// ---------------------------------------------------------------------------
// Flags de disponibilidade de schema — protegem o código contra colunas que
// já existem em src/integrations/supabase/types.ts (para o build passar) mas
// AINDA NÃO foram aplicadas no banco real (migrations criadas, não
// executadas — ver supabase/migrations/20260713100000_perda_motivos.sql e
// 20260713110000_prazo_oportunidades_negocios.sql).
//
// Confirmado empiricamente (REST direto contra o banco real): selecionar
// `perda_motivos` hoje retorna 400 "column contatos.perda_motivos does not
// exist" (Postgrest 42703) — e um SELECT com erro falha a query INTEIRA, não
// só a coluna. Por isso os SELECTs explícitos abaixo nunca incluem essas
// colunas incondicionalmente, e os PATCH/INSERT nunca enviam essas chaves no
// payload, enquanto a flag correspondente estiver `false`.
//
// Depois de aplicar cada migration (autorização + `supabase db push`),
// mude a flag para `true` — é a ÚNICA alteração de código necessária para
// destravar a funcionalidade (nenhum outro arquivo precisa mudar).
// ---------------------------------------------------------------------------

/** `contatos.perda_motivos` / `oportunidades.perda_motivos` / `negocios.perda_motivos` — migration 20260713100000. */
export const PERDA_MOTIVOS_DISPONIVEL = false;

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
