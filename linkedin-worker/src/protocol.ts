/**
 * Protocolo de mensagens entre a "LinkedIn Scr Extension" (Chrome) e este
 * worker local, trocado via Chrome Native Messaging (JSON, um objeto por
 * mensagem — o framing de tamanho de 4 bytes é responsabilidade da própria
 * API do Chrome, não deste módulo).
 *
 * Fonte única deste protocolo: este arquivo. O lado da extensão
 * ("LinkedIn Scr Extension/background.js") é script clássico sem bundler e
 * não pode importar isto — os literais de tipo de mensagem são espelhados à
 * mão lá (mesma convenção já usada para identidade/status/área vindos de
 * `src/lib/crm`), e a paridade é travada por um teste que lê o texto-fonte de
 * `background.js` e confere que todo tipo aqui declarado existe lá também
 * (ver protocol.test.ts). Mudar um nome de mensagem aqui sem atualizar o
 * outro lado quebra esse teste, nunca diverge em silêncio.
 */

export const PROTOCOL_VERSION = 1;

/** Mensagens que a extensão envia PARA o worker. */
export const COMANDOS = Object.freeze({
  PING: "WORKER_PING",
  GET_STATUS: "WORKER_GET_STATUS",
  START_JOB: "WORKER_START_JOB",
  STOP_JOB: "WORKER_STOP_JOB",
  CANCEL_JOB: "WORKER_CANCEL_JOB",
  OPEN_LOGIN: "WORKER_OPEN_LOGIN",
});

/** Mensagens que o worker envia PARA a extensão (respostas e eventos). */
export const EVENTOS = Object.freeze({
  PONG: "WORKER_PONG",
  STATUS: "WORKER_STATUS",
  JOB_STARTED: "WORKER_JOB_STARTED",
  JOB_PROGRESS: "WORKER_JOB_PROGRESS",
  JOB_RESULT: "WORKER_JOB_RESULT",
  JOB_DONE: "WORKER_JOB_DONE",
  JOB_FAILED: "WORKER_JOB_FAILED",
  JOB_CANCELLED: "WORKER_JOB_CANCELLED",
  LOGIN_REQUIRED: "WORKER_LOGIN_REQUIRED",
  LOGIN_OPENED: "WORKER_LOGIN_OPENED",
  ERROR: "WORKER_ERROR",
});

const TIPOS_COMANDO = new Set(Object.values(COMANDOS));
const TIPOS_EVENTO = new Set(Object.values(EVENTOS));

/** Estado de sessão do LinkedIn reportado por WORKER_STATUS — nunca inclui
 * cookie/token, só o veredito. */
export type EstadoSessao = "valida" | "ausente" | "expirada" | "desconhecida";

export type MensagemProtocolo = {
  v: number;
  id: string;
  type: string;
  payload?: Record<string, unknown>;
};

export type ResultadoValidacao =
  { ok: true; mensagem: MensagemProtocolo } | { ok: false; code: string; message: string };

function ehObjetoPlano(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

/**
 * Valida uma mensagem crua recebida pelo canal Native Messaging — usada
 * pelos DOIS lados (nunca confiar cegamente no que vem do outro processo,
 * mesmo sendo um processo local sob controle do próprio usuário). Não
 * lança: sempre devolve um resultado tipado.
 */
export function validarMensagemRecebida(
  raw: unknown,
  tiposAceitos: Set<string>,
): ResultadoValidacao {
  if (!ehObjetoPlano(raw)) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Mensagem não é um objeto JSON." };
  }
  if (typeof raw.type !== "string" || !raw.type) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Campo 'type' ausente ou inválido." };
  }
  if (!tiposAceitos.has(raw.type)) {
    return {
      ok: false,
      code: "UNKNOWN_TYPE",
      message: `Tipo de mensagem desconhecido: ${raw.type}`,
    };
  }
  if (typeof raw.id !== "string" || !raw.id) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Campo 'id' ausente ou inválido." };
  }
  if (typeof raw.v !== "number") {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
      message: "Campo 'v' (versão do protocolo) ausente ou inválido.",
    };
  }
  if (raw.v !== PROTOCOL_VERSION) {
    return {
      ok: false,
      code: "VERSION_MISMATCH",
      message: `Versão de protocolo incompatível: recebido v${raw.v}, esperado v${PROTOCOL_VERSION}.`,
    };
  }
  if (raw.payload !== undefined && !ehObjetoPlano(raw.payload)) {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
      message: "Campo 'payload' inválido (esperado objeto ou ausente).",
    };
  }
  return {
    ok: true,
    mensagem: {
      v: raw.v,
      id: raw.id,
      type: raw.type,
      payload: raw.payload as Record<string, unknown> | undefined,
    },
  };
}

/** Valida um comando recebido pelo WORKER (vindo da extensão). */
export function validarComando(raw: unknown): ResultadoValidacao {
  return validarMensagemRecebida(raw, TIPOS_COMANDO);
}

/** Valida um evento recebido pela EXTENSÃO (vindo do worker) — a extensão
 * nunca deve aplicar um payload sem passar por isto primeiro. */
export function validarEvento(raw: unknown): ResultadoValidacao {
  return validarMensagemRecebida(raw, TIPOS_EVENTO);
}

export function montarMensagem(
  type: string,
  id: string,
  payload?: Record<string, unknown>,
): MensagemProtocolo {
  return { v: PROTOCOL_VERSION, id, type, payload };
}
