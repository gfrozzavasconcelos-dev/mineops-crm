// ---------------------------------------------------------------------------
// Resolução de um responsável PADRÃO por nome — nunca UUID hardcoded, nunca
// escolha ambígua. Extraído de scripts/backfill-simul8-responsavel-guilherme.ts
// (mesma regra, mesmo comportamento) para virar a fonte única reutilizável
// tanto pelo app (importação de contatos) quanto por scripts standalone —
// nenhum dos dois deve reimplementar esta lógica separadamente.
// ---------------------------------------------------------------------------

export type ResponsavelMinimo = { id: string; nome: string };

/**
 * Casa a PRIMEIRA palavra do nome de cada responsável (case/acento-
 * insensível) contra `primeiroNome` — nunca substring solta (evita casar
 * sobrenomes de terceiros que só contenham o termo em outro lugar do nome).
 * Zero ou 2+ correspondências: devolve `null` — quem chama decide o que
 * fazer (nunca escolhe sozinho entre candidatos ambíguos).
 */
export function resolverResponsavelPorPrimeiroNome<T extends ResponsavelMinimo>(
  responsaveis: readonly T[],
  primeiroNome: string,
): T | null {
  const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const alvo = normalizar(primeiroNome);
  const candidatos = responsaveis.filter((r) => normalizar(r.nome).split(/\s+/)[0] === alvo);
  return candidatos.length === 1 ? candidatos[0] : null;
}

/**
 * Regra obrigatória da importação de contatos (2026-08-25, pedido explícito
 * do usuário): todo contato criado por qualquer fluxo de importação recebe
 * este responsável, independente do que o arquivo importado traga — nunca
 * fallback visual, nunca sobrescreve contato já existente (só linhas "novo").
 */
export const RESPONSAVEL_PADRAO_IMPORTACAO_NOME = "Guilherme";
