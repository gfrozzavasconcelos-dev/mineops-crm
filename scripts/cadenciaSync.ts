// ---------------------------------------------------------------------------
// Fonte única da CADÊNCIA automática compartilhada entre o CRM
// (src/lib/crm/atividades.ts) e a extensão Chrome
// ("LinkedIn Profile Extension/linkedin-utils.js") — mesmo padrão de
// statusSync.ts e areaSync.ts: só DADOS são gerados; as funções
// (calcularProximoFollowupPorStatus, aplicarRegraFollowupPorStatus,
// getRotuloReagendarCadencia) continuam escritas à mão nos dois lados, mas
// passam a ler a MESMA tabela gerada aqui.
//
// POR QUE ESTE ARQUIVO EXISTE: a extensão tinha os prazos escritos à mão e já
// havia divergido. "Não aceitou" estava na cadência do CRM (+7 dias) e NÃO
// estava na da extensão. Efeito real: mudar o status para "Não aceitou" pelo
// painel do LinkedIn não agendava follow-up nenhum — pior, se o status
// anterior estivesse na cadência, o campo era LIMPO. O contato sumia de
// Atividades. Pela mesma mudança feita no CRM, ele reaparecia em 7 dias.
//
// Nenhum prazo é redigitado aqui: tudo sai de atividades.ts.
// ---------------------------------------------------------------------------
import {
  STATUS_COM_CADENCIA_AUTOMATICA,
  calcularProximoFollowupPorStatus,
  getRotuloReagendarCadencia,
} from "../src/lib/crm/atividades";

export const MARCADOR_INICIO = "// CADENCIA_CONTATO:GENERATED:START";
export const MARCADOR_FIM = "// CADENCIA_CONTATO:GENERATED:END";

/** Data-base fixa só para DERIVAR o número de dias de cada status. */
const BASE = "2000-01-01";

export type FonteDeCadencia = {
  statusComCadencia: readonly string[];
  /** status -> dias somados a partir de hoje. */
  diasPorStatus: Record<string, number>;
  /** status -> rótulo do botão de reagendamento manual. */
  rotuloPorStatus: Record<string, string>;
};

function diasEntre(base: string, destino: string): number {
  const [y1, m1, d1] = base.split("-").map(Number);
  const [y2, m2, d2] = destino.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/**
 * Lê a fonte real do CRM. Os dias saem de
 * `calcularProximoFollowupPorStatus` executada contra uma data-base fixa —
 * nunca de constantes recopiadas: se a régua mudar de forma (outro prazo,
 * outro status), o número gerado muda junto, sem ninguém precisar lembrar.
 */
export function lerFonteDeCadencia(): FonteDeCadencia {
  const diasPorStatus: Record<string, number> = {};
  const rotuloPorStatus: Record<string, string> = {};
  for (const status of STATUS_COM_CADENCIA_AUTOMATICA) {
    const destino = calcularProximoFollowupPorStatus(status, BASE);
    if (!destino) {
      throw new Error(
        `"${status}" está em STATUS_COM_CADENCIA_AUTOMATICA mas calcularProximoFollowupPorStatus não devolve data — a régua está inconsistente consigo mesma.`,
      );
    }
    diasPorStatus[status] = diasEntre(BASE, destino);
    const rotulo = getRotuloReagendarCadencia(status);
    if (rotulo) rotuloPorStatus[status] = rotulo;
  }
  return {
    statusComCadencia: STATUS_COM_CADENCIA_AUTOMATICA,
    diasPorStatus,
    rotuloPorStatus,
  };
}

function jsArrayLiteral(valores: readonly string[]): string {
  return `[\n${valores.map((v) => `  ${JSON.stringify(v)},`).join("\n")}\n]`;
}

function jsObjectLiteral(obj: Record<string, string | number>): string {
  const entradas = Object.entries(obj).map(
    ([chave, valor]) => `  ${JSON.stringify(chave)}: ${JSON.stringify(valor)},`,
  );
  return `{\n${entradas.join("\n")}\n}`;
}

/** Bloco JS clássico (sem import/export) que substitui o trecho marcado. */
export function gerarBlocoLinkedinUtils(fonte: FonteDeCadencia): string {
  return [
    MARCADOR_INICIO,
    "// Não editar manualmente — gerado a partir de src/lib/crm/atividades.ts",
    "// (STATUS_COM_CADENCIA_AUTOMATICA, calcularProximoFollowupPorStatus,",
    "// getRotuloReagendarCadencia), a fonte única real do CRM. Para atualizar,",
    "// edite esse arquivo e rode: npm run sync:extension-cadencia",
    `const STATUS_COM_CADENCIA_AUTOMATICA = ${jsArrayLiteral(fonte.statusComCadencia)};`,
    `const DIAS_CADENCIA_POR_STATUS = ${jsObjectLiteral(fonte.diasPorStatus)};`,
    `const ROTULO_REAGENDAR_POR_STATUS = ${jsObjectLiteral(fonte.rotuloPorStatus)};`,
    MARCADOR_FIM,
  ].join("\n");
}

/** Substitui o trecho entre os marcadores. Lança se não existirem — nunca anexa duplicado. */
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

/** Artefato inspecionável, da mesma fonte. */
export function gerarJson(fonte: FonteDeCadencia): string {
  return JSON.stringify(fonte, null, 2) + "\n";
}
