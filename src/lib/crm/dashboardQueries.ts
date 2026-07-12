// ---------------------------------------------------------------------------
// Agregação de estado de múltiplas queries independentes do Dashboard
// (empresasQ/contatosQ/tarefasQ/oportunidadesQ/negociosQ) — extraído de
// routes/index.tsx para ser testável sem precisar renderizar o componente
// (este projeto não tem jsdom/testing-library; toda lógica de negócio vive
// em src/lib/crm/*.ts e é testada como função pura — ver situacao.ts).
//
// O Dashboard NUNCA usa Promise.all/useQueries combinando as 5 consultas —
// são 5 useQuery independentes, cada card lê só a combinação de flags que
// realmente depende (ver auditoria "carregamento infinito do Dashboard").
// Estas duas funções só nomeiam essa combinação de forma testável.
// ---------------------------------------------------------------------------

export type EstadoQuery = { isLoading: boolean; isError: boolean };

/** true se QUALQUER uma das consultas informadas estiver em erro (nunca escondida por outra em sucesso). */
export function algumaFalhou(...queries: EstadoQuery[]): boolean {
  return queries.some((q) => q.isError);
}

/** true se QUALQUER uma das consultas informadas ainda estiver carregando. */
export function algumaCarregando(...queries: EstadoQuery[]): boolean {
  return queries.some((q) => q.isLoading);
}
