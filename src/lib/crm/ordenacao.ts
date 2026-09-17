// ---------------------------------------------------------------------------
// Ciclo de ordenação por coluna clicável — extraído para ser testável sem
// renderizar nada. Usado por SortableHeader.tsx (Tarefas, Contatos em
// agendamento e demais telas dedicadas via ContatosDedicatedView).
// ---------------------------------------------------------------------------
export type SortDirection = "asc" | "desc" | null;

/** Ciclo padrão nenhuma -> asc -> desc -> nenhuma, compartilhado por toda coluna ordenável. */
export function proximoEstadoOrdenacao(
  campoClicado: string,
  campoAtivo: string | null,
  direcaoAtiva: SortDirection,
): { campo: string | null; direcao: SortDirection } {
  if (campoAtivo !== campoClicado) return { campo: campoClicado, direcao: "asc" };
  if (direcaoAtiva === "asc") return { campo: campoClicado, direcao: "desc" };
  return { campo: null, direcao: null };
}

/**
 * Compara duas datas ISO (`YYYY-MM-DD...`) tratando `null` de forma
 * DETERMINÍSTICA: sem data SEMPRE por último, nas DUAS direções (decisão
 * explícita do usuário, 2026-09-16). `mul` é 1 para asc, -1 para desc —
 * inverte a ordem das datas REAIS, mas NUNCA move `null` para o início: é o
 * padrão preferido para toda coluna de data operacional nova (diferente do
 * padrão pré-existente em routes/tarefas/index.tsx, que trata `null` como uma
 * data "infinita" e por isso inverte de posição ao trocar de direção — não
 * alterado, fora do escopo desta tarefa).
 */
export function compararDataComNullPorUltimo(
  a: string | null,
  b: string | null,
  mul: 1 | -1,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return mul * a.localeCompare(b);
}

/**
 * Constrói um mapa `valor -> posição` a partir de uma hierarquia REAL já
 * declarada em ordem (ex.: PRIORIDADE_CONTATO, constants.ts — "Alta" antes de
 * "Baixa"): nunca ordenar esses campos alfabeticamente. Mesmo padrão já usado
 * (hardcoded) em routes/tarefas/index.tsx (PRIORIDADE_RANK/STATUS_RANK, não
 * alterados aqui) — esta função existe para os NOVOS usos não duplicarem o
 * `Object.fromEntries(ordem.map((v, i) => [v, i]))` cada um por conta própria.
 */
export function construirRankOrdenado<T extends string>(
  ordemOficial: readonly T[],
): Record<string, number> {
  return Object.fromEntries(ordemOficial.map((valor, indice) => [valor, indice]));
}
