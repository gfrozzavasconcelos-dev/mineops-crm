// ---------------------------------------------------------------------------
// Fonte única de status/prioridade de contato compartilhada entre o CRM
// (src/lib/crm/situacao.ts, TypeScript/Vite) e a extensão Chrome
// ("LinkedIn Profile Extension/linkedin-utils.js", script clássico sem build) — os dois
// não podem simplesmente importar um do outro (sistemas de módulo diferentes,
// a extensão é carregada "sem compactação", sem bundler).
//
// Este arquivo só tem funções PURAS (ler a fonte real, gerar o texto do bloco
// e o JSON) — nenhuma escrita em disco aqui, para poder ser importado tanto
// pelo script de sincronização (sync-extension-status.ts, que escreve os
// arquivos) quanto pelo teste de defasagem (statusSync.test.ts, que só
// compara, nunca escreve).
// ---------------------------------------------------------------------------
import {
  STATUS_ABORDAGEM_OFICIAIS,
  STATUS_ABORDAGEM_ALIASES,
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABEL,
} from "../src/lib/crm/situacao";
import { PRIORIDADE_CONTATO } from "../src/lib/crm/constants";

export const MARCADOR_INICIO = "// STATUS_CONTATO:GENERATED:START";
export const MARCADOR_FIM = "// STATUS_CONTATO:GENERATED:END";

export type FonteDeStatus = {
  statusOficiais: readonly string[];
  statusAliases: Record<string, readonly string[]>;
  prioridadeOficiais: readonly string[];
  motivosPerda: readonly string[];
  motivoPerdaLabel: Record<string, string>;
};

/** Lê a fonte real do CRM — nunca redigitar estes valores em outro lugar. */
export function lerFonteDeStatus(): FonteDeStatus {
  return {
    statusOficiais: STATUS_ABORDAGEM_OFICIAIS,
    statusAliases: STATUS_ABORDAGEM_ALIASES,
    prioridadeOficiais: PRIORIDADE_CONTATO,
    motivosPerda: MOTIVOS_PERDA,
    motivoPerdaLabel: MOTIVO_PERDA_LABEL,
  };
}

function jsArrayLiteral(valores: readonly string[], indent: string): string {
  return `[\n${valores.map((v) => `${indent}  ${JSON.stringify(v)},`).join("\n")}\n${indent}]`;
}

function jsObjectLiteral(obj: Record<string, readonly string[]>, indent: string): string {
  const entradas = Object.entries(obj).map(
    ([chave, variantes]) => `${indent}  ${JSON.stringify(chave)}: ${JSON.stringify(variantes)},`,
  );
  return `{\n${entradas.join("\n")}\n${indent}}`;
}

function jsStringMapLiteral(obj: Record<string, string>, indent: string): string {
  const entradas = Object.entries(obj).map(
    ([chave, valor]) => `${indent}  ${JSON.stringify(chave)}: ${JSON.stringify(valor)},`,
  );
  return `{\n${entradas.join("\n")}\n${indent}}`;
}

/**
 * Gera o bloco JS clássico (const declarations, sem import/export) que
 * substitui o trecho marcado em "LinkedIn Profile Extension/linkedin-utils.js" — só
 * DADOS (arrays/objetos), nenhuma função aqui (isStatusOficial/
 * normalizarStatusAbordagem/normalizarStatusParaExibicao continuam
 * escritas à mão em linkedin-utils.js, fora do bloco gerado).
 */
export function gerarBlocoLinkedinUtils(fonte: FonteDeStatus): string {
  return [
    MARCADOR_INICIO,
    "// Não editar manualmente — gerado a partir de src/lib/crm/situacao.ts",
    "// (STATUS_ABORDAGEM_OFICIAIS/STATUS_ABORDAGEM_ALIASES) e constants.ts",
    "// (PRIORIDADE_CONTATO), a fonte única real do CRM. Para atualizar, edite",
    "// esses arquivos e rode: npm run sync:extension-status",
    `const STATUS_OFICIAIS = ${jsArrayLiteral(fonte.statusOficiais, "")};`,
    `const PRIORIDADE_OFICIAIS = ${jsArrayLiteral(fonte.prioridadeOficiais, "")};`,
    `const STATUS_ALIASES_NORMALIZACAO = ${jsObjectLiteral(fonte.statusAliases, "")};`,
    `const MOTIVOS_PERDA = ${jsArrayLiteral(fonte.motivosPerda, "")};`,
    `const MOTIVO_PERDA_LABEL = ${jsStringMapLiteral(fonte.motivoPerdaLabel, "")};`,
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

/** JSON exportado em shared/status-contato.json — artefato inspecionável, também gerado a partir da mesma fonte. */
export function gerarJson(fonte: FonteDeStatus): string {
  return (
    JSON.stringify(
      {
        statusOficiais: fonte.statusOficiais,
        statusAliases: fonte.statusAliases,
        prioridadeOficiais: fonte.prioridadeOficiais,
        motivosPerda: fonte.motivosPerda,
        motivoPerdaLabel: fonte.motivoPerdaLabel,
      },
      null,
      2,
    ) + "\n"
  );
}
