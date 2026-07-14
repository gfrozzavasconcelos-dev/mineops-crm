// lib/rankings.js — gera os rankings da Seção 17 a partir da base já
// classificada (lib/classifier.js). Módulo puro (sem DOM/chrome).

const AREAS_COM_TOP10 = [
  ["top10Operacoes", "Operações"],
  ["top10Planejamento", "Planejamento"],
  ["top10ManutencaoConfiabilidade", "Manutenção e Confiabilidade"],
  ["top10LogisticaFerroviaPortos", "Logística, Ferrovia e Portos"],
  ["top10ProjetosCapexImplantacao", "Projetos, CAPEX e Implantação"],
  ["top10ExcelenciaProcessosTecnologia", "Excelência Operacional, Processos e Tecnologia"],
];

function ordenarPorPontuacaoDesc(lista) {
  return [...lista].sort((a, b) => (b.pontuacao || 0) - (a.pontuacao || 0));
}

/** A mesma pessoa nunca aparece 2x DENTRO do mesmo ranking (defensivo — a consolidação já garante 1 registro por LinkedIn, mas o ranking não confia só nisso). */
function dedupPorLinkedinDentroDoRanking(lista) {
  const vistos = new Set();
  return lista.filter((c) => {
    const chave = c.linkedinSlug || c.linkedin;
    if (!chave || vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}

function topN(lista, n) {
  return dedupPorLinkedinDentroDoRanking(ordenarPorPontuacaoDesc(lista)).slice(0, n);
}

/**
 * Gera Top 30 geral + Top 10 por área (Seção 17). Descartados nunca entram
 * em nenhum ranking (rankings servem para priorizar abordagem, não para
 * revisar exclusão — isso já está no resumo da Seção 16). A mesma pessoa PODE
 * aparecer em rankings diferentes (ex.: Top 30 geral E Top 10 da sua área),
 * mas nunca duplicada dentro do mesmo ranking.
 */
export function gerarRankings(classificados) {
  const lista = Array.isArray(classificados) ? classificados : [];
  const abordaveis = lista.filter((c) => c && c.prioridade !== "Descartado");

  const rankings = { top30Geral: topN(abordaveis, 30) };
  for (const [chave, area] of AREAS_COM_TOP10) {
    rankings[chave] = topN(
      abordaveis.filter((c) => c.areaPrincipal === area),
      10,
    );
  }
  return rankings;
}
