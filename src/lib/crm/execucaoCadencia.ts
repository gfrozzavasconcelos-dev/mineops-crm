// ---------------------------------------------------------------------------
// Histórico PROSPECTIVO de execução de cadência (ativado em 2026-08-25;
// fechado ATOMICAMENTE na mesma data, 5ª reavaliação). `historico_transicoes_
// status` comprova QUANDO O STATUS MUDOU, nunca quando o responsável de fato
// executou a verificação de aceite ou o reagendamento — essas ações podem
// não mudar status nenhum (montarPatchVerificacaoAceite, verificacoesAceite.ts,
// NUNCA toca `status`) e `contatos.verificacao_convite_em`/`proximo_followup`
// são sobrescritos a cada chamada, sem histórico.
//
// ARQUITETURA ATUAL: a gravação da linha de `interacoes` (tipo
// verificacao_aceite_executada/followup_reagendado) não é mais feita por
// este módulo — passou a acontecer DENTRO das RPCs Postgres
// `crm_registrar_verificacao_aceite_contato`/`crm_reagendar_followup_contato`
// (migration 20260825200000_historico_operacional_atomico.sql), na MESMA
// transação que o UPDATE de `contatos` (CAS + histórico atômicos — nunca
// mais "UPDATE confirma, INSERT do histórico best-effort separado"; ver
// useAtividadesData.ts/LinkedIn Profile Extension background.js, que chamam
// as RPCs diretamente). `prazo_anterior` é uma COLUNA própria de
// `interacoes` (não mais codificada em `resumo` — o encoding
// "prazo_anterior=YYYY-MM-DD" era um workaround temporário de quando
// migration ainda não estava autorizada; substituído pela coluna real
// assim que a migration foi aplicada).
//
// Este módulo continua sendo a fonte única do VOCABULÁRIO (tipos técnicos,
// nunca oferecidos no formulário manual nem no vocabulário de marcos
// comerciais) e da CLASSIFICAÇÃO de pontualidade lida a partir do histórico
// já gravado — nunca grava nada diretamente.
//
// EXCLUÍDOS de `derivarModeloComercial`'s "última interação"/"próxima ação"
// por padrão (ver modeloComercial.ts) — são bookkeeping técnico de cadência,
// não um marco comercial nem a interação mais relevante para o resumo da
// jornada. Continuam visíveis no histórico bruto da ficha do contato
// (`interacoes-por-contato`, contatos/$id.tsx) — não são escondidos, só não
// disputam o resumo compacto com uma interação humana.
// ---------------------------------------------------------------------------
import { diaLocalDeData, diasDeAtraso } from "./atividades";

export const TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA = "verificacao_aceite_executada";
export const TIPO_EVENTO_FOLLOWUP_REAGENDADO = "followup_reagendado";

export const TIPOS_EVENTO_EXECUCAO_CADENCIA = [
  TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA,
  TIPO_EVENTO_FOLLOWUP_REAGENDADO,
] as const;

export type TipoEventoExecucaoCadencia = (typeof TIPOS_EVENTO_EXECUCAO_CADENCIA)[number];

/** true quando `tipo` é um dos eventos técnicos de execução de cadência (nunca um marco comercial nem uma interação manual). */
export function isEventoExecucaoCadencia(tipo: string | null | undefined): boolean {
  return !!tipo && (TIPOS_EVENTO_EXECUCAO_CADENCIA as readonly string[]).includes(tipo);
}

/**
 * Rótulo humano dos tipos técnicos — achado desta auditoria: sem isto,
 * rotuloTipoInteracao (modeloComercial.ts) caía no fallback genérico (o
 * slug técnico cru, ex. "verificacao_aceite_executada") na linha do tempo
 * bruta de contatos/$id.tsx, a única tela onde estes eventos continuam
 * visíveis (excluídos apenas do RESUMO compacto, nunca do histórico bruto).
 */
export const LABEL_EVENTO_EXECUCAO_CADENCIA: Record<TipoEventoExecucaoCadencia, string> = {
  [TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA]: "Verificação de aceite (sem retorno)",
  [TIPO_EVENTO_FOLLOWUP_REAGENDADO]: "Follow-up reagendado",
};

export function rotuloEventoExecucaoCadencia(tipo: string | null | undefined): string | null {
  return isEventoExecucaoCadencia(tipo)
    ? LABEL_EVENTO_EXECUCAO_CADENCIA[tipo as TipoEventoExecucaoCadencia]
    : null;
}

// ---------------------------------------------------------------------------
// KPI de pontualidade — lê o histórico JÁ GRAVADO pelas RPCs (nunca infere
// execuções que não aconteceram). Reaproveita a regra central de dias úteis
// (diasDeAtraso, atividades.ts), nunca uma 2ª régua.
// ---------------------------------------------------------------------------

export type PontualidadeExecucao = "antecipada" | "no_prazo" | "atrasada" | "sem_prazo_comparavel";

/**
 * Classifica UMA execução já registrada. `sem_prazo_comparavel` quando não
 * havia prazo anterior conhecido (1ª execução do contato após a ativação, ou
 * contato sem `proximo_followup` antes desta ação) — nunca conta como "no
 * prazo" nem "atrasada" por omissão. "Antecipada" é decidido por comparação
 * direta de datas (execução ocorreu ANTES do dia do prazo); "atrasada" usa a
 * mesma regra de dias úteis já usada em todo o resto do CRM (fim de semana
 * nunca conta).
 */
export function classificarPontualidadeExecucao(params: {
  prazoAnterior: string | null;
  dataExecucaoISO: string;
}): PontualidadeExecucao {
  if (!params.prazoAnterior) return "sem_prazo_comparavel";
  const diaExecucao = diaLocalDeData(new Date(params.dataExecucaoISO));
  if (diaExecucao < params.prazoAnterior) return "antecipada";
  return diasDeAtraso(params.prazoAnterior, diaExecucao) > 0 ? "atrasada" : "no_prazo";
}

/**
 * Primeira data (`data`, ISO) entre as execuções informadas — o início real
 * do histórico confiável (nunca hardcoded: derivado do próprio dado, então
 * continua correto não importa quando o mecanismo efetivamente entrou em
 * produção). `null` quando ainda não há nenhuma execução registrada — nesse
 * caso não existe "início" para reportar (histórico integralmente
 * desconhecido, não "desde uma data qualquer").
 */
export function calcularInicioHistoricoConfiavel(
  execucoes: readonly { data: string }[],
): string | null {
  if (execucoes.length === 0) return null;
  return execucoes.reduce((min, e) => (e.data < min ? e.data : min), execucoes[0].data);
}
