// ---------------------------------------------------------------------------
// Ciclo de ordenação por coluna clicável — extraído para ser testável sem
// renderizar nada. Usado por SortableHeader.tsx (Tarefas, Negócios, Interações).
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
