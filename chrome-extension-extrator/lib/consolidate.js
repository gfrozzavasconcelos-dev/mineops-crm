// lib/consolidate.js — consolidação e deduplicação em 4 níveis dos resultados
// brutos da extração. Módulo puro (sem DOM/chrome).
//
// Nível 1 (dentro de uma pesquisa) e Nível 2 (entre palavras-chave da MESMA
// empresa) usam a mesma chave — LinkedIn normalizado — e por isso são
// resolvidos numa única passagem de agrupamento (não há diferença prática
// entre "a mesma pessoa apareceu 2x na mesma busca" e "apareceu em buscas
// diferentes da mesma empresa": em ambos os casos, 1 registro final,
// palavrasChaveEncontradas acumulado).
// Nível 3 (entre empresas) NUNCA decide automaticamente: marca
// possivelVinculoMultiplo e preserva todas as empresas onde a pessoa apareceu.
// Nível 4 (nome repetido, links diferentes) só sinaliza — nunca remove.

/** Extrai o slug de /in/... em minúsculas, para comparação — nunca decide sozinho, só normaliza. */
export function normalizarLinkedinSlug(link) {
  if (typeof link !== "string") return null;
  const m = link.match(/\/in\/([^/?#]+)/i);
  if (!m) return null;
  return decodeURIComponent(m[1]).toLowerCase();
}

/** Normalização simples de nome para comparação do Nível 4 — só caixa/espaços, nunca remove acentos (evita falso-negativo por eventual diferença de acentuação não ser o objetivo aqui). */
function normalizarNomeParaComparacao(nome) {
  return (typeof nome === "string" ? nome : "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Consolida a lista de resultados brutos (1 item por pessoa × palavra-chave
 * em que ela apareceu) em registros únicos por pessoa (Níveis 1-3), e então
 * sinaliza possível duplicidade por nome repetido com links diferentes
 * (Nível 4). Nunca lança; itens sem link reconhecível como /in/ válido vão
 * para `invalidos`.
 *
 * Cada item de entrada é o formato descrito na Seção 5 do pedido:
 * { nome, cargo, linkedin, empresaSlug, empresaNome, empresaLinkedin,
 *   palavraChaveOrigem, ordemPalavraChave, extraidoEm }
 */
export function consolidarResultados(resultadosBrutos) {
  const bruta = Array.isArray(resultadosBrutos) ? resultadosBrutos : [];
  const invalidos = [];
  const porSlug = new Map();

  for (const item of bruta) {
    const slug = normalizarLinkedinSlug(item && item.linkedin);
    if (!slug) {
      invalidos.push({ item, motivo: "linkedin_ausente_ou_invalido" });
      continue;
    }

    if (!porSlug.has(slug)) {
      porSlug.set(slug, {
        nome: item.nome || "—",
        cargoOriginal: item.cargo || "—",
        linkedin: item.linkedin,
        linkedinSlug: slug,
        empresaSlug: item.empresaSlug || null,
        empresaNome: item.empresaNome || null,
        palavrasChaveEncontradas: [],
        empresasEncontradas: [],
        possivelVinculoMultiplo: false,
        possivelDuplicidade: false,
        primeiraExtracaoEm: item.extraidoEm || null,
      });
    }
    const consolidado = porSlug.get(slug);

    // Nome/cargo: mantém o primeiro valor "de verdade" (não "—") já visto —
    // uma pesquisa que não capturou o texto do card não deve apagar um nome
    // já capturado por outra pesquisa da mesma pessoa.
    if (consolidado.nome === "—" && item.nome && item.nome !== "—") consolidado.nome = item.nome;
    if (consolidado.cargoOriginal === "—" && item.cargo && item.cargo !== "—")
      consolidado.cargoOriginal = item.cargo;

    if (
      item.palavraChaveOrigem &&
      !consolidado.palavrasChaveEncontradas.includes(item.palavraChaveOrigem)
    ) {
      consolidado.palavrasChaveEncontradas.push(item.palavraChaveOrigem);
    }

    const empresaSlugAtual = item.empresaSlug || null;
    const jaTemEssaEmpresa = consolidado.empresasEncontradas.some(
      (e) => e.empresaSlug === empresaSlugAtual,
    );
    if (!jaTemEssaEmpresa) {
      consolidado.empresasEncontradas.push({
        empresaSlug: empresaSlugAtual,
        empresaNome: item.empresaNome || null,
        empresaLinkedin: item.empresaLinkedin || null,
      });
    }
  }

  // Nível 3 — mais de 1 empresa distinta para o mesmo LinkedIn.
  for (const consolidado of porSlug.values()) {
    if (consolidado.empresasEncontradas.length > 1) {
      consolidado.possivelVinculoMultiplo = true;
    }
  }

  const consolidados = Array.from(porSlug.values());

  // Nível 4 — nome repetido entre LinkedIns DISTINTOS. Nunca remove, só sinaliza.
  const porNome = new Map();
  for (const c of consolidados) {
    const chaveNome = normalizarNomeParaComparacao(c.nome);
    if (!chaveNome || chaveNome === "—") continue;
    if (!porNome.has(chaveNome)) porNome.set(chaveNome, []);
    porNome.get(chaveNome).push(c);
  }
  for (const grupo of porNome.values()) {
    if (grupo.length > 1) {
      for (const c of grupo) c.possivelDuplicidade = true;
    }
  }

  return {
    consolidados,
    invalidos,
    totalBruto: bruta.length,
    totalUnicos: consolidados.length,
    duplicidadesRemovidas: bruta.length - consolidados.length - invalidos.length,
  };
}
