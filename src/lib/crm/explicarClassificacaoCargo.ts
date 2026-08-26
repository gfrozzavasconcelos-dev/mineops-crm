// ---------------------------------------------------------------------------
// EXPLICAÇÃO DA CLASSIFICAÇÃO DE CARGO — o que o preview da importação mostra.
//
// O CRM já infere área e senioridade (areaClassifier.ts / classify.ts). O que
// faltava era EXPLICAR: qual área principal, quais adicionais, qual senioridade,
// com que confiança, por quais termos, e — o ponto mais importante — QUAIS
// ÁREAS NÃO SERÃO SALVAS.
//
// `contatos.area` é singular. Mostrar 3 áreas no preview e salvar 1 sem avisar
// seria mentir para quem confirma a importação. Por isso `areasNaoPersistidas`
// é campo de primeira classe aqui, e não uma nota de rodapé.
//
// Domínio puro: sem React, sem Supabase. Reaproveita as réguas existentes; não
// cria classificador novo.
// ---------------------------------------------------------------------------

import {
  inferirAreaContato,
  inferirAreasPorCargo,
  nivelConfianca,
  type NivelConfianca,
} from "./areaClassifier";
import { classificarSenioridadeContato, classificarContato } from "./classify";
import type { AreaOficial } from "./constants";

export type ClassificacaoCargoExplicada = {
  cargo: string;
  /** Área que SERÁ gravada em `contatos.area`. */
  areaPrincipal: AreaOficial;
  /** Todas as áreas que o cargo sustenta, principal incluída. */
  areasInferidas: AreaOficial[];
  /**
   * Áreas reconhecidas que NÃO serão gravadas, porque a coluna é singular.
   * Vazio quando o cargo só sustenta uma área. Ver proposta A em
   * docs/chatgpt-handoff/PROPOSTAS_BANCO.md (`areas text[]`), não aplicada.
   */
  areasNaoPersistidas: AreaOficial[];
  senioridade: string;
  confianca: number;
  nivel: NivelConfianca;
  /** Termos do dicionário que apareceram no cargo — a justificativa legível. */
  termos: string[];
  /** Campo que sustentou a decisão ("cargo", "headline"...). */
  origem: string | null;
  /** true quando nenhum termo bateu: a área caiu em "Outro" por ausência. */
  semIndicio: boolean;
  /**
   * true quando o cargo sustenta mais de uma área com força parecida — o
   * usuário precisa decidir qual é a principal, e hoje só uma sobrevive.
   */
  ambiguo: boolean;
  /** Área já gravada manualmente no contato existente, quando houver. */
  areaManualExistente?: string | null;
  /**
   * true quando `classificarContato` (classify.ts — mesma régua usada pelo
   * botão "Sugerir prioridade" do cadastro, fonte única, nunca duplicada
   * aqui) classificaria este cargo/área como "Descartar" — cargo típico de
   * função de suporte (RH, Financeiro, Jurídico, Marketing, Administrativo
   * etc.), sem relação com a área comercial prioritária.
   *
   * REGRA DE NEGÓCIO PERMANENTE (2026-08-12): fit comercial NUNCA é critério
   * de exclusão automática na importação. Este campo é usado SOMENTE para
   * sinalizar "enviar para revisão humana" na tela de importação — nunca
   * para bloquear, filtrar ou impedir a criação do contato. A decisão de
   * excluir por falta de fit é sempre humana (ver PreviewImportacao/
   * routes/importar.tsx, seção "Revisar antes de importar").
   */
  precisaRevisaoComercial: boolean;
};

/** Diferença de confiança abaixo da qual duas áreas são consideradas empatadas. */
const MARGEM_AMBIGUIDADE = 0.15;

export function explicarClassificacaoCargo(
  cargo: string | null | undefined,
  opcoes: { areaManualExistente?: string | null; senioridadeInformada?: string | null } = {},
): ClassificacaoCargoExplicada {
  const texto = String(cargo ?? "").trim();
  const inferencia = inferirAreaContato({ cargo: texto });
  const todas = inferirAreasPorCargo(texto);
  const principal = (inferencia.area ?? "Outro") as AreaOficial;

  const semIndicio = inferencia.area === null;
  const senioridade =
    (opcoes.senioridadeInformada ?? "").trim() || classificarSenioridadeContato({ cargo: texto });

  // Ambíguo = existe alternativa com confiança PRÓXIMA da vencedora. Uma
  // alternativa muito mais fraca não é dúvida, é ruído.
  //
  // Bug real corrigido nesta auditoria: a expressão anterior comparava
  // `inferencia.confidence` só contra ELA MESMA (`alternatives` só carregava
  // o nome da área, nunca a confiança de cada uma) — era uma tautologia,
  // sempre verdadeira para qualquer `confidence >= 0`. Agora
  // `alternatives[0]` é de fato a alternativa mais forte (já vem ordenada por
  // `pontuacoes.sort()` em areaClassifier.ts) e a margem compara confiança
  // real contra confiança real.
  const melhorAlternativa = inferencia.alternatives[0];
  const ambiguo =
    !!melhorAlternativa &&
    inferencia.confidence > 0 &&
    inferencia.confidence - melhorAlternativa.confidence <= MARGEM_AMBIGUIDADE &&
    todas.length > 1;

  return {
    cargo: texto,
    areaPrincipal: principal,
    areasInferidas: todas.length ? todas : [principal],
    // A principal é a única que sobrevive à gravação hoje.
    areasNaoPersistidas: todas.filter((a) => a !== principal),
    senioridade,
    confianca: inferencia.confidence,
    nivel: nivelConfianca(inferencia.confidence),
    termos: inferencia.matchedTerms,
    origem: inferencia.source,
    semIndicio,
    ambiguo,
    areaManualExistente: opcoes.areaManualExistente ?? null,
    precisaRevisaoComercial: classificarContato(texto, principal) === "Descartar",
  };
}

/**
 * Resumo de um lote — alimenta os contadores do preview sem que a tela precise
 * recalcular nada.
 */
export type ResumoClassificacaoLote = {
  total: number;
  semIndicio: number;
  ambiguos: number;
  comAreasNaoPersistidas: number;
  confiancaBaixa: number;
  senioridadeIndefinida: number;
  /** Quantos contatos por área principal — nunca soma acima do total. */
  porAreaPrincipal: Record<string, number>;
  /** Quantos cargos caem no sinal de revisão comercial (ver precisaRevisaoComercial) — nunca usado para excluir, só para contagem informativa. */
  revisaoComercial: number;
};

export function resumirClassificacaoLote(
  itens: ClassificacaoCargoExplicada[],
): ResumoClassificacaoLote {
  const resumo: ResumoClassificacaoLote = {
    total: itens.length,
    semIndicio: 0,
    ambiguos: 0,
    comAreasNaoPersistidas: 0,
    confiancaBaixa: 0,
    senioridadeIndefinida: 0,
    porAreaPrincipal: {},
    revisaoComercial: 0,
  };
  for (const i of itens) {
    if (i.semIndicio) resumo.semIndicio++;
    if (i.ambiguo) resumo.ambiguos++;
    if (i.areasNaoPersistidas.length > 0) resumo.comAreasNaoPersistidas++;
    if (i.nivel === "baixa") resumo.confiancaBaixa++;
    if (!i.senioridade || i.senioridade === "Outro") resumo.senioridadeIndefinida++;
    if (i.precisaRevisaoComercial) resumo.revisaoComercial++;
    resumo.porAreaPrincipal[i.areaPrincipal] = (resumo.porAreaPrincipal[i.areaPrincipal] ?? 0) + 1;
  }
  return resumo;
}
