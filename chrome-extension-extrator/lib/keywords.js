// lib/keywords.js — interpretação da lista de palavras-chave informada pelo
// usuário. Módulo puro (sem DOM/chrome).

/**
 * Separa uma entrada de texto livre (uma ou várias linhas, com palavras-chave
 * separadas por linha, vírgula ou ponto e vírgula) em candidatos individuais.
 * Preserva acentos e funciona igualmente para português, espanhol e inglês
 * (nenhuma transliteração é aplicada — só espaços são normalizados).
 */
export function processarPalavrasChave(textoBruto) {
  if (typeof textoBruto !== "string") {
    return { recebidas: [], validas: [], ordem: [], total: 0 };
  }

  const candidatos = textoBruto
    .split(/[\n,;]+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 0);

  const validas = [];
  const vistas = new Set();
  for (const c of candidatos) {
    // Deduplicação por comparação sem diferenciar caixa (mas o valor
    // preservado é o da PRIMEIRA aparição, com a capitalização original).
    const chave = c.toLowerCase();
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    validas.push(c);
  }

  return {
    recebidas: candidatos,
    validas,
    ordem: validas.map((v, i) => ({ palavraChave: v, ordem: i })),
    total: validas.length,
  };
}

/** Total de combinações empresa × palavra-chave, só para exibição de progresso. */
export function totalCombinacoes(totalEmpresas, totalPalavrasChave) {
  const e = Number.isFinite(totalEmpresas) ? Math.max(0, totalEmpresas) : 0;
  const k = Number.isFinite(totalPalavrasChave) ? Math.max(0, totalPalavrasChave) : 0;
  return e * k;
}
