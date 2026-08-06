// ---------------------------------------------------------------------------
// VÍNCULO INTELIGENTE DE EMPRESA — sugere a empresa JÁ CADASTRADA que
// corresponde a um nome vindo de importação/extensão, mesmo quando a grafia
// difere.
//
// NUNCA decide sozinho fora da correspondência exata. Este módulo produz
// CANDIDATOS com confiança e EVIDÊNCIA; quem cria vínculo é a tela de preview,
// com confirmação humana. Criar empresa nova diante de suspeita forte de
// duplicidade é exatamente o erro que ele existe para impedir.
//
// Reaproveita as réguas existentes em vez de criar outra:
//   - normalizarEmpresaChaveEstrita / normalizarEmpresaChaveComparacao
//     (identidadeEmpresa.ts) — sufixos jurídicos, acento, pontuação;
//   - resolverAliasEmpresaConfirmado — aliases confirmados por humano.
// A resolução exata continua sendo responsabilidade de
// resolverEmpresasDaImportacao (dedupe.ts): aqui é a camada de SUGESTÃO que
// faltava para os casos que ela classificava apenas como "new".
// ---------------------------------------------------------------------------

import {
  normalizarEmpresaChaveComparacao,
  normalizarEmpresaChaveEstrita,
  resolverAliasEmpresaConfirmado,
} from "./identidadeEmpresa";

export type EmpresaCandidataMin = { id: string; nome: string };

export type ConfiancaVinculo =
  "confirmada" | "provavel" | "possivel" | "ambigua" | "nao_encontrada";

export type CandidatoVinculo = {
  empresaId: string;
  nome: string;
  /** 0..1 — só para ordenar; a decisão é a `confianca`. */
  score: number;
  /** Por que este candidato apareceu, em texto que a tela pode exibir. */
  evidencias: string[];
};

export type ResultadoVinculoEmpresa = {
  confianca: ConfiancaVinculo;
  /** Preenchido SOMENTE quando `confianca === "confirmada"`. */
  empresaId: string | null;
  candidatos: CandidatoVinculo[];
  /** true quando criar empresa nova seria arriscado (há candidato plausível). */
  exigeRevisao: boolean;
};

/**
 * Palavras que não distinguem uma empresa da outra. Sem removê-las,
 * "Mineração Norte" e "Mineração Sul" ficariam parecidas só por "mineração".
 */
const STOPWORDS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "the",
  "of",
  "and",
  "y",
  "del",
  "la",
  "el",
  "cia",
  "companhia",
  "empresa",
  "grupo",
  "group",
  "holding",
  "holdings",
  "industria",
  "industrias",
  "industry",
  "industries",
]);

export function tokensEmpresa(nome: string | null | undefined): string[] {
  const chave = normalizarEmpresaChaveComparacao(nome);
  if (!chave) return [];
  return chave.split(" ").filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Conectores que não entram na sigla. Deliberadamente MENOR que STOPWORDS:
 * "Companhia" é stopword para similaridade (não distingue empresas), mas é o
 * "C" de CBMM — calcular a sigla sobre os tokens já filtrados produzia "BMM" e
 * o casamento nunca acontecia.
 */
const CONECTORES = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "of",
  "the",
  "and",
  "y",
  "del",
  "la",
  "el",
]);

/** Sigla formada pelas iniciais ("CBMM" ← "Companhia Brasileira de Metalurgia e Mineração"). */
export function siglaEmpresa(nome: string | null | undefined): string {
  const chave = normalizarEmpresaChaveComparacao(nome);
  if (!chave) return "";
  const partes = chave.split(" ").filter((t) => t && !CONECTORES.has(t));
  if (partes.length < 2) return "";
  return partes.map((p) => p[0]).join("");
}

/** Distância de edição normalizada (0 = idêntico, 1 = nada em comum). */
export function distanciaRelativaTexto(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length || !b.length) return 1;
  const linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let anterior = linha[0];
    linha[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = linha[j];
      linha[j] = Math.min(
        linha[j] + 1,
        linha[j - 1] + 1,
        anterior + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      anterior = tmp;
    }
  }
  return linha[b.length] / Math.max(a.length, b.length);
}

/** Jaccard sobre tokens significativos. */
function similaridadeTokens(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter++;
  return inter / (sa.size + sb.size - inter);
}

const LIMITE_PROVAVEL = 0.8;
const LIMITE_POSSIVEL = 0.5;

/**
 * Avalia um nome de empresa contra as já cadastradas.
 *
 * `dominio` (opcional) é o domínio corporativo do contato — quando o nome da
 * empresa aparece no domínio ("erobrasil.com" ↔ "Ero Brasil"), é sinal forte,
 * mas ainda assim NUNCA sozinho o suficiente para vincular automaticamente.
 */
/**
 * Teto de candidatos devolvidos ao preview.
 *
 * A lista é ORDENADA por score, então os cortados são sempre os menos
 * plausíveis. Doze candidatos numa linha de importação não ajudam a decidir —
 * atrapalham: o operador precisa comparar todos para escolher um, e a chance de
 * escolher errado cresce com o tamanho da lista. O corte NÃO muda a decisão:
 * `confianca` e `exigeRevisao` continuam calculados sobre o conjunto inteiro,
 * então uma disputa entre 12 candidatos continua sendo "ambígua".
 */
export const MAXIMO_CANDIDATOS_EXIBIDOS = 3;

export function avaliarVinculoEmpresa(
  nomeBruto: string | null | undefined,
  existentes: EmpresaCandidataMin[],
  opcoes: { dominio?: string | null } = {},
): ResultadoVinculoEmpresa {
  const vazio: ResultadoVinculoEmpresa = {
    confianca: "nao_encontrada",
    empresaId: null,
    candidatos: [],
    exigeRevisao: false,
  };
  const estrita = normalizarEmpresaChaveEstrita(nomeBruto);
  if (!estrita) return vazio;

  // 1. CORRESPONDÊNCIA EXATA (chave estrita) — a única que vincula sozinha.
  const exatas = existentes.filter((e) => normalizarEmpresaChaveEstrita(e.nome) === estrita);
  if (exatas.length === 1) {
    return {
      confianca: "confirmada",
      empresaId: exatas[0].id,
      candidatos: [
        { empresaId: exatas[0].id, nome: exatas[0].nome, score: 1, evidencias: ["nome idêntico"] },
      ],
      exigeRevisao: false,
    };
  }
  if (exatas.length > 1) {
    return {
      confianca: "ambigua",
      empresaId: null,
      candidatos: exatas.map((e) => ({
        empresaId: e.id,
        nome: e.nome,
        score: 1,
        evidencias: ["nome idêntico (mais de um cadastro com este nome)"],
      })),
      exigeRevisao: true,
    };
  }

  // 2. ALIAS CONFIRMADO POR HUMANO — vale como exato, por decisão explícita.
  const aliasId = resolverAliasEmpresaConfirmado(nomeBruto);
  if (aliasId) {
    const emp = existentes.find((e) => e.id === aliasId);
    if (emp) {
      return {
        confianca: "confirmada",
        empresaId: emp.id,
        candidatos: [
          { empresaId: emp.id, nome: emp.nome, score: 1, evidencias: ["alias confirmado"] },
        ],
        exigeRevisao: false,
      };
    }
  }

  // 3. SUGESTÕES — nunca vinculam sozinhas.
  const chaveSolta = normalizarEmpresaChaveComparacao(nomeBruto) ?? "";
  const tokensEntrada = tokensEmpresa(nomeBruto);
  const siglaEntrada = siglaEmpresa(nomeBruto);
  const dominioBase = (opcoes.dominio ?? "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .split(".")[0];

  const candidatos: CandidatoVinculo[] = [];
  for (const e of existentes) {
    const evid: string[] = [];
    let score = 0;

    const soltaExistente = normalizarEmpresaChaveComparacao(e.nome) ?? "";
    if (soltaExistente && soltaExistente === chaveSolta) {
      // Só varia caixa/acento/pontuação/sufixo jurídico da MESMA grafia.
      evid.push("mesma grafia ignorando acento, pontuação e sufixo jurídico");
      score = Math.max(score, 0.97);
    }

    const tokensExistente = tokensEmpresa(e.nome);
    const jac = similaridadeTokens(tokensEntrada, tokensExistente);
    if (jac >= LIMITE_POSSIVEL) {
      evid.push(`${Math.round(jac * 100)}% das palavras significativas em comum`);
      score = Math.max(score, jac);
    }

    // Contido: "Vale Fertilizantes" vs "Vale" — sinal fraco de propósito, é o
    // caso clássico de subsidiária que NÃO deve virar vínculo automático.
    if (
      tokensEntrada.length &&
      tokensExistente.length &&
      (tokensEntrada.every((t) => tokensExistente.includes(t)) ||
        tokensExistente.every((t) => tokensEntrada.includes(t))) &&
      jac < 1
    ) {
      evid.push("um nome contém o outro (possível subsidiária ou unidade)");
      score = Math.max(score, 0.6);
    }

    // Sigla: "CBMM" ↔ "Companhia Brasileira de Metalurgia e Mineração".
    const siglaExistente = siglaEmpresa(e.nome);
    if (siglaEntrada && siglaEntrada === soltaExistente.replace(/\s/g, "")) {
      evid.push(`sigla "${siglaEntrada.toUpperCase()}" corresponde ao nome por extenso`);
      score = Math.max(score, 0.85);
    } else if (siglaExistente && siglaExistente === chaveSolta.replace(/\s/g, "")) {
      evid.push(`nome por extenso corresponde à sigla "${siglaExistente.toUpperCase()}"`);
      score = Math.max(score, 0.85);
    }

    // Erro de digitação / plural / letra trocada — sobre o nome INTEIRO, não só
    // quando é uma palavra. "Norac Food" vs "Norac Foods" tem só 33% de tokens
    // em comum (jaccard não pega), mas é 1 caractere de diferença.
    if (soltaExistente && chaveSolta) {
      const d = distanciaRelativaTexto(chaveSolta, soltaExistente);
      if (d > 0 && d <= 0.2) {
        evid.push("grafia muito parecida (possível erro de digitação ou plural)");
        score = Math.max(score, 1 - d);
      }
    }

    if (dominioBase && tokensExistente.length) {
      const juntos = tokensExistente.join("");
      if (juntos === dominioBase || dominioBase.includes(juntos)) {
        evid.push(`domínio "${dominioBase}" corresponde ao nome`);
        score = Math.max(score, 0.9);
      }
    }

    if (evid.length) candidatos.push({ empresaId: e.id, nome: e.nome, score, evidencias: evid });
  }

  if (!candidatos.length) return vazio;

  candidatos.sort((a, b) => b.score - a.score);
  const topo = candidatos[0];
  // Empate técnico no topo = ambíguo. Escolher um seria decidir no lugar de quem
  // conhece a operação.
  const empatados = candidatos.filter((c) => Math.abs(c.score - topo.score) < 0.05);
  if (empatados.length > 1) {
    return {
      confianca: "ambigua",
      empresaId: null,
      candidatos: candidatos.slice(0, MAXIMO_CANDIDATOS_EXIBIDOS),
      exigeRevisao: true,
    };
  }

  const confianca: ConfiancaVinculo =
    topo.score >= LIMITE_PROVAVEL
      ? "provavel"
      : topo.score >= LIMITE_POSSIVEL
        ? "possivel"
        : "nao_encontrada";

  return {
    confianca,
    empresaId: null,
    candidatos: candidatos.slice(0, MAXIMO_CANDIDATOS_EXIBIDOS),
    // Qualquer candidato plausível já obriga revisão antes de criar empresa nova.
    exigeRevisao: confianca !== "nao_encontrada",
  };
}

export const LABEL_CONFIANCA_VINCULO: Record<ConfiancaVinculo, string> = {
  confirmada: "Empresa existente (correspondência exata)",
  provavel: "Provável correspondência — confirmar antes de vincular",
  possivel: "Possível correspondência — revisar",
  ambigua: "Ambígua — mais de uma empresa corresponde",
  nao_encontrada: "Nenhuma empresa correspondente",
};
