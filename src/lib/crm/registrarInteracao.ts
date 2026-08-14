// ---------------------------------------------------------------------------
// REGISTRO DE INTERAÇÃO CANÔNICA — o que as ações rápidas gravam em `interacoes`.
//
// Contexto (volumetria de 2026-08-05): a tabela `interacoes` não tinha NENHUMA
// linha ligada a contato. Todo o modelo comercial derivado dependia do fallback
// de status legado. Este módulo existe para a equipe passar a alimentar o modelo
// com fato registrado, em vez de status adivinhado.
//
// Domínio PURO: monta e valida o payload; não fala com Supabase, não conhece
// React. Quem grava é o hook — assim a regra fica testável sem rede.
//
// DUAS COISAS QUE ESTE MÓDULO SE RECUSA A FAZER:
//   1. inventar responsável — sem responsável confiável a ação é BLOQUEADA,
//      nunca gravada com um fallback genérico;
//   2. inventar canal — canal só entra quando o usuário escolheu. Ter URL do
//      LinkedIn no cadastro não prova que a mensagem foi por LinkedIn.
// ---------------------------------------------------------------------------

import { TIPOS_EVENTO_COMERCIAL, type TipoEventoComercial } from "./constants";
import { canonizarTipoInteracao } from "./modeloComercial";

/** Ações rápidas oferecidas nas listas. Subconjunto intencional dos eventos. */
export const ACOES_RAPIDAS = [
  "apresentacao_enviada",
  "resposta_recebida",
  "abordagem_comercial_enviada",
  "follow_up_apresentacao_enviado",
  "follow_up_abordagem_enviado",
  "reuniao_agendada",
  "reuniao_realizada",
] as const satisfies readonly TipoEventoComercial[];
export type AcaoRapida = (typeof ACOES_RAPIDAS)[number];

export const LABEL_ACAO_RAPIDA: Record<AcaoRapida, string> = {
  apresentacao_enviada: "Registrar apresentação enviada",
  resposta_recebida: "Registrar resposta recebida",
  abordagem_comercial_enviada: "Registrar abordagem comercial",
  follow_up_apresentacao_enviado: "Registrar follow-up da apresentação",
  follow_up_abordagem_enviado: "Registrar follow-up da abordagem",
  reuniao_agendada: "Registrar reunião agendada",
  reuniao_realizada: "Registrar reunião realizada",
};

export type EntradaRegistroInteracao = {
  contatoId: string;
  empresaId?: string | null;
  tipo: string;
  /** ISO. Quando ausente, quem chama passa o "agora" — nunca inventado aqui. */
  data: string;
  /** OBRIGATÓRIO. Sem ele o registro é recusado. */
  responsavelId: string | null | undefined;
  /** Só quando escolhido pelo usuário. Nunca inferido. */
  canal?: string | null;
  resultado?: string | null;
  resumo?: string | null;
  proximaAcao?: string | null;
  proximoFollowup?: string | null;
  /** true quando a data foi digitada (registro retrospectivo), não "agora". */
  dataInformadaPeloUsuario?: boolean;
};

export type PayloadInteracao = {
  contato_id: string;
  empresa_id: string | null;
  tipo: string;
  data: string;
  responsavel_id: string;
  canal: string | null;
  resultado: string | null;
  resumo: string | null;
  proxima_acao: string | null;
  proximo_followup: string | null;
};

export type ResultadoValidacao =
  | { ok: true; payload: PayloadInteracao; chaveIdempotencia: string }
  | { ok: false; erro: string; campo: "contato" | "tipo" | "data" | "responsavel" };

/**
 * Chave de idempotência: mesma pessoa + mesmo tipo + mesmo DIA.
 *
 * Granularidade de dia, não de milissegundo, de propósito: o clique duplo e o
 * retry chegam com timestamps diferentes, e "registrei apresentação duas vezes
 * hoje" quase sempre é engano, não dois fatos. Registrar de novo amanhã é
 * legítimo e continua permitido.
 */
export function chaveIdempotenciaInteracao(
  contatoId: string,
  tipo: string,
  dataISO: string,
): string {
  const dia = String(dataISO).slice(0, 10);
  return `${contatoId}|${canonizarTipoInteracao(tipo)}|${dia}`;
}

/**
 * "YYYY-MM-DD" para a coluna DATE. Aceita ISO completo e devolve só o dia —
 * nunca converte fuso, porque a data de vencimento é um dia de calendário, não
 * um instante.
 *
 * Implementação de propósito NUNCA passa por `new Date(...).toISOString()`:
 * isso reinterpreta o texto como um instante e o devolve em UTC, deslocando o
 * dia perto da meia-noite em fuso negativo (Brasil, UTC-3) — bug real
 * encontrado em 2026-08-13 em `data_ultima_interacao` (interacoes.tsx),
 * corrigido reaproveitando esta mesma função. Corte de string, nunca Date.
 */
export function normalizarParaData(valor: string | null | undefined): string | null {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;
  const m = texto.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/**
 * "YYYY-MM-DDTHH:mm" do instante ATUAL, em fuso LOCAL — para pré-preencher um
 * `<input type="datetime-local">` com "agora".
 *
 * NUNCA usar `new Date().toISOString().slice(0, 16)` aqui: `toISOString()`
 * devolve o instante em UTC, então o valor mostrado no campo (que o navegador
 * trata como texto local, sem conversão) fica com o relógio errado — em
 * fuso negativo (Brasil, UTC-3) sempre 3h ADIANTADO, e perto da meia-noite
 * (23h+) isso empurra a DATA também para o dia seguinte. Usa os getters
 * locais do `Date` (mesmo padrão de `hojeISO()`, atividades.ts), nunca UTC.
 */
export function agoraParaDatetimeLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Marca gravada no resumo quando a data da interação foi DIGITADA, não capturada
 * no momento da ação.
 *
 * Vive no resumo porque a tabela `interacoes` não tem coluna para isso e o
 * Supabase não pode ser alterado agora. É por isso que a marca é uma constante
 * exportada, e não um literal repetido: quem grava (prepararRegistroInteracao) e
 * quem lê (a tela de Interações) precisam concordar exatamente na mesma string,
 * senão a auditoria mostra um registro retroativo como se fosse capturado ao
 * vivo. A coluna dedicada está na proposta B de PROPOSTAS_BANCO.md.
 */
export const MARCA_DATA_MANUAL = "(data informada manualmente)";

/** A data desta interação foi digitada por alguém, em vez de capturada na hora. */
export function temMarcaDataManual(resumo: string | null | undefined): boolean {
  return String(resumo ?? "").includes(MARCA_DATA_MANUAL);
}

/** Resumo sem a marca, para exibir o texto que a pessoa realmente escreveu. */
export function resumoSemMarcaDataManual(resumo: string | null | undefined): string {
  return String(resumo ?? "")
    .replace(MARCA_DATA_MANUAL, "")
    .trim();
}

/**
 * Valida e monta o payload. Nunca lança; devolve o erro para a UI exibir.
 */
export function prepararRegistroInteracao(entrada: EntradaRegistroInteracao): ResultadoValidacao {
  const contatoId = String(entrada.contatoId ?? "").trim();
  if (!contatoId) {
    return { ok: false, erro: "Interação precisa de um contato.", campo: "contato" };
  }

  const tipo = canonizarTipoInteracao(entrada.tipo);
  if (!tipo) {
    return { ok: false, erro: "Tipo de interação não informado.", campo: "tipo" };
  }

  const data = String(entrada.data ?? "").trim();
  if (!data || Number.isNaN(Date.parse(data))) {
    return { ok: false, erro: "Data da interação inválida.", campo: "data" };
  }

  const responsavelId = String(entrada.responsavelId ?? "").trim();
  if (!responsavelId) {
    // Bloqueio deliberado. A alternativa — gravar sem responsável — é o que
    // produziu 3.063 contatos órfãos na base atual.
    return {
      ok: false,
      erro: "Selecione o responsável antes de registrar. A interação não é gravada sem responsável confiável.",
      campo: "responsavel",
    };
  }

  // Resumo ganha a marca de registro retrospectivo — quem lê o histórico precisa
  // saber que a data foi digitada, não capturada no momento da ação.
  const resumoBase = (entrada.resumo ?? "").trim();
  const resumo = entrada.dataInformadaPeloUsuario
    ? [resumoBase, MARCA_DATA_MANUAL].filter(Boolean).join(" ")
    : resumoBase;

  return {
    ok: true,
    chaveIdempotencia: chaveIdempotenciaInteracao(contatoId, tipo, data),
    payload: {
      contato_id: contatoId,
      empresa_id: entrada.empresaId?.trim() || null,
      tipo,
      data,
      responsavel_id: responsavelId,
      // Canal ausente fica NULL. Preencher "LinkedIn" só porque o contato tem
      // URL de LinkedIn seria inventar o canal.
      canal: entrada.canal?.trim() || null,
      resultado: entrada.resultado?.trim() || null,
      resumo: resumo || null,
      proxima_acao: entrada.proximaAcao?.trim() || null,
      // `interacoes.proximo_followup` é DATE no banco (migration
      // 20260706225833), não timestamptz. Mandar ISO completo funciona por
      // coerção, mas trunca em silêncio e vira fuso errado perto da meia-noite.
      // Normalizar aqui deixa explícito o que será gravado.
      proximo_followup: normalizarParaData(entrada.proximoFollowup),
    },
  };
}

/**
 * Uma interação já gravada corresponde a esta mesma ação (mesmo contato, tipo e
 * dia)? Usado para não gravar duas vezes.
 */
export function jaRegistradaHoje(
  existentes: { contato_id?: string | null; tipo: string | null; data: string }[],
  chave: string,
): boolean {
  return existentes.some(
    (i) => i.contato_id && chaveIdempotenciaInteracao(i.contato_id, i.tipo ?? "", i.data) === chave,
  );
}

/**
 * Próxima ação SUGERIDA depois de registrar um evento — só sugestão, o usuário
 * confirma ou troca. Eventos estritamente históricos não exigem próxima ação.
 */
export function proximaAcaoSugerida(tipo: string): string | null {
  switch (canonizarTipoInteracao(tipo)) {
    case "apresentacao_enviada":
      return "Verificar resposta da apresentação";
    case "follow_up_apresentacao_enviado":
      return "Verificar resposta da apresentação";
    case "abordagem_comercial_enviada":
      return "Verificar resposta da abordagem";
    case "follow_up_abordagem_enviado":
      return "Verificar resposta da abordagem";
    case "resposta_recebida":
      return "Responder contato";
    case "reuniao_agendada":
      return "Preparar reunião";
    case "reuniao_realizada":
      return "Definir próximo passo após a reunião";
    default:
      return null;
  }
}

/** Todo tipo de ação rápida é um evento canônico conhecido — trava de coerência. */
export function acaoRapidaValida(tipo: string): tipo is AcaoRapida {
  return (ACOES_RAPIDAS as readonly string[]).includes(canonizarTipoInteracao(tipo));
}

/** Garantia estrutural: nenhuma ação rápida fora do vocabulário canônico. */
export function acoesRapidasForaDoVocabulario(): string[] {
  const canonicos = new Set<string>(TIPOS_EVENTO_COMERCIAL);
  return ACOES_RAPIDAS.filter((a) => !canonicos.has(a));
}
