// ---------------------------------------------------------------------------
// REVISÃO HUMANA NA IMPORTAÇÃO — regra comercial permanente (2026-08-12):
//
//   Fit comercial NUNCA é critério de exclusão automática na importação.
//
// Contato novo e tecnicamente válido (passou pela deduplicação de
// src/lib/crm/dedupe.ts) é elegível para importar independentemente de
// cargo/área/senioridade/prioridade/aderência comercial. Cargo/área/
// senioridade só podem SINALIZAR revisão humana (via
// `precisaRevisaoComercial`, explicarClassificacaoCargo.ts — que por sua vez
// reaproveita `classificarContato` de classify.ts; nenhuma régua nova é
// criada aqui nem em nenhum outro arquivo desta tarefa).
//
// Domínio puro (sem React, sem Supabase) — usado por src/routes/importar.tsx
// para: (1) separar os "novo" da deduplicação em normais/revisão; (2)
// decidir quais revisáveis continuam marcados para importar depois da
// decisão humana (desmarcar manualmente na prévia); (3) provar a invariante
// de auditoria — toda linha analisada termina em exatamente uma categoria
// reconciliável, a soma nunca é menor que o total.
// ---------------------------------------------------------------------------
import type { ResultadoAnaliseContato } from "./dedupe";
import type { ClassificacaoCargoExplicada } from "./explicarClassificacaoCargo";

export type GrupoNovosParaImportar = {
  /** "novo" sem sinal de revisão comercial — entram automaticamente, sem exigir seleção individual. */
  normais: ResultadoAnaliseContato[];
  /** "novo" com sinal de revisão comercial — nunca descartados, só aguardam decisão humana (vêm marcados por padrão na UI). */
  revisao: ResultadoAnaliseContato[];
};

/**
 * Separa os resultados "novo" da deduplicação (dedupe.ts, nunca alterada por
 * esta regra) em normais/revisão — nunca bloqueia, nunca remove ninguém da
 * lista de "novo". `classificacaoPorLinha` é indexada pelo número da linha do
 * CSV (mesma chave usada em `ResultadoAnaliseContato.linha`).
 */
export function separarNovosParaRevisao(
  resultados: readonly ResultadoAnaliseContato[],
  classificacaoPorLinha: ReadonlyMap<number, ClassificacaoCargoExplicada>,
): GrupoNovosParaImportar {
  const normais: ResultadoAnaliseContato[] = [];
  const revisao: ResultadoAnaliseContato[] = [];
  for (const r of resultados) {
    if (r.acao !== "novo") continue;
    if (classificacaoPorLinha.get(r.linha)?.precisaRevisaoComercial) revisao.push(r);
    else normais.push(r);
  }
  return { normais, revisao };
}

/**
 * Revisáveis que continuam MARCADOS para importar — todo revisável, exceto
 * os que o usuário desmarcou manualmente na prévia (chave estável: número da
 * linha do CSV). Vêm todos marcados por padrão (`desmarcados` vazio).
 */
export function filtrarRevisaoMarcados(
  revisao: readonly ResultadoAnaliseContato[],
  desmarcados: ReadonlySet<number>,
): ResultadoAnaliseContato[] {
  return revisao.filter((r) => !desmarcados.has(r.linha));
}

export type ReconciliacaoImportacao = {
  total: number;
  normais: number;
  /** Total em revisão (marcados + desmarcados). */
  revisao: number;
  /** Quantos dos revisáveis estão MARCADOS agora (varia conforme a decisão humana). */
  revisaoMarcados: number;
  existentes: number;
  ambiguos: number;
  conflitos: number;
  invalidos: number;
  /** normais + revisaoMarcados — o que efetivamente será criado ao clicar em "Confirmar importação". */
  seraoCriados: number;
  /**
   * Invariante de auditoria (Seção 7): normais + revisão(total) + existentes
   * + ambíguos + conflitos + inválidos precisa ser exatamente igual ao total
   * de linhas analisadas — nenhuma linha pode desaparecer sem categoria.
   */
  reconciliaComTotal: boolean;
};

/**
 * Prova a invariante de auditoria da importação — toda linha efetivamente
 * analisada termina em exatamente uma categoria visível/reconciliável da
 * prévia (nunca duas, nunca nenhuma).
 */
export function reconciliarImportacao(
  resultados: readonly ResultadoAnaliseContato[],
  classificacaoPorLinha: ReadonlyMap<number, ClassificacaoCargoExplicada>,
  desmarcados: ReadonlySet<number>,
): ReconciliacaoImportacao {
  const { normais, revisao } = separarNovosParaRevisao(resultados, classificacaoPorLinha);
  const revisaoMarcados = filtrarRevisaoMarcados(revisao, desmarcados);
  const existentes = resultados.filter((r) => r.acao === "existente").length;
  const ambiguos = resultados.filter((r) => r.acao === "ambiguo").length;
  const conflitos = resultados.filter((r) => r.acao === "conflito").length;
  const invalidos = resultados.filter((r) => r.acao === "invalido").length;
  const somaCategoriasBase =
    normais.length + revisao.length + existentes + ambiguos + conflitos + invalidos;

  return {
    total: resultados.length,
    normais: normais.length,
    revisao: revisao.length,
    revisaoMarcados: revisaoMarcados.length,
    existentes,
    ambiguos,
    conflitos,
    invalidos,
    seraoCriados: normais.length + revisaoMarcados.length,
    reconciliaComTotal: somaCategoriasBase === resultados.length,
  };
}
