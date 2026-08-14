// ---------------------------------------------------------------------------
// Fonte única do classificador de área por cargo compartilhada entre o CRM
// (src/lib/crm/areaClassifier.ts) e a extensão Chrome
// ("LinkedIn Profile Extension/linkedin-utils.js") — mesmo padrão de statusSync.ts:
// só dados (arrays/objetos) são gerados; a função de matching é escrita à
// mão nos dois lados, mas opera sobre o MESMO dicionário gerado aqui, para
// nunca divergir silenciosamente (auditoria: extensão tinha um campo de área
// 100% livre, sem nenhuma validação/classificação — achado corrigido nesta
// tarefa).
// ---------------------------------------------------------------------------
import { AREAS } from "../src/lib/crm/constants";
import { termosPorArea, PESO_SIGLA_FORTE } from "../src/lib/crm/areaClassifier";

export const MARCADOR_INICIO = "// AREA_CONTATO:GENERATED:START";
export const MARCADOR_FIM = "// AREA_CONTATO:GENERATED:END";

export type FonteDeArea = {
  areasOficiais: readonly string[];
  areaTermos: Record<string, string[]>;
  /** Auditoria de 2026-08-13: siglas curtas mas inequívocas (PMO, S&OP, LSS,
   * SCM, CAPEX, PCP) pesam como termo composto, não como palavra isolada —
   * ver PESO_SIGLA_FORTE em areaClassifier.ts. Precisa ir para os dois lados
   * (regra-crm.js e linkedin-utils.js), senão o mesmo cargo pesa diferente
   * dependendo de ter vindo do CSV ou da extensão. */
  pesoSiglaForte: Record<string, number>;
};

/** Lê a fonte real do CRM — nunca redigitar estes valores em outro lugar. */
export function lerFonteDeArea(): FonteDeArea {
  const areasClassificaveis = AREAS.filter((a) => a !== "Outro");
  return {
    areasOficiais: AREAS,
    areaTermos: Object.fromEntries(areasClassificaveis.map((a) => [a, termosPorArea(a)])),
    pesoSiglaForte: { ...PESO_SIGLA_FORTE },
  };
}

function jsArrayLiteral(valores: readonly string[], indent: string): string {
  return `[\n${valores.map((v) => `${indent}  ${JSON.stringify(v)},`).join("\n")}\n${indent}]`;
}

function jsObjectLiteral(obj: Record<string, string[]>, indent: string): string {
  const entradas = Object.entries(obj).map(
    ([chave, termos]) => `${indent}  ${JSON.stringify(chave)}: ${JSON.stringify(termos)},`,
  );
  return `{\n${entradas.join("\n")}\n${indent}}`;
}

function jsNumberObjectLiteral(obj: Record<string, number>, indent: string): string {
  const entradas = Object.entries(obj).map(
    ([chave, peso]) => `${indent}  ${JSON.stringify(chave)}: ${peso},`,
  );
  return `{\n${entradas.join("\n")}\n${indent}}`;
}

/**
 * Gera o bloco JS clássico (const declarations, sem import/export) que
 * substitui o trecho marcado em "LinkedIn Profile Extension/linkedin-utils.js" — só
 * DADOS aqui; normalizarTextoProfissionalExt/sugerirAreaPorCargo continuam
 * escritas à mão em linkedin-utils.js, fora do bloco gerado (mesma divisão
 * já usada para status/prioridade).
 */
export function gerarBlocoLinkedinUtils(fonte: FonteDeArea): string {
  return [
    MARCADOR_INICIO,
    "// Não editar manualmente — gerado a partir de src/lib/crm/constants.ts",
    "// (AREAS) e src/lib/crm/areaClassifier.ts (dicionário multilíngue), a",
    "// fonte única real do CRM. Para atualizar, edite esses arquivos e rode:",
    "// npm run sync:extension-area",
    `const AREAS_OFICIAIS = ${jsArrayLiteral(fonte.areasOficiais, "")};`,
    `const AREA_TERMOS = ${jsObjectLiteral(fonte.areaTermos, "")};`,
    `const AREA_PESO_SIGLA_FORTE = ${jsNumberObjectLiteral(fonte.pesoSiglaForte, "")};`,
    MARCADOR_FIM,
  ].join("\n");
}

/** Substitui o trecho entre os marcadores em `conteudoAtual` pelo bloco gerado. Lança se os marcadores não existirem (nunca falha silenciosamente/anexa duplicado). */
export function substituirBlocoGerado(conteudoAtual: string, blocoNovo: string): string {
  const inicio = conteudoAtual.indexOf(MARCADOR_INICIO);
  const fimMarcador = conteudoAtual.indexOf(MARCADOR_FIM);
  if (inicio === -1 || fimMarcador === -1) {
    throw new Error(
      `Marcadores ${MARCADOR_INICIO}/${MARCADOR_FIM} não encontrados — não escrevo um bloco novo sem eles (evita duplicar/corromper o arquivo).`,
    );
  }
  const fim = fimMarcador + MARCADOR_FIM.length;
  return conteudoAtual.slice(0, inicio) + blocoNovo + conteudoAtual.slice(fim);
}

/** JSON exportado em shared/area-contato.json — artefato inspecionável, também gerado a partir da mesma fonte. */
export function gerarJson(fonte: FonteDeArea): string {
  return JSON.stringify(fonte, null, 2) + "\n";
}
