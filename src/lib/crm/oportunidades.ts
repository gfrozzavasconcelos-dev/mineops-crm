// ---------------------------------------------------------------------------
// Normalização de etapa de Oportunidades — ver ETAPAS_FUNIL em constants.ts.
// Fonte única de verdade; não duplicar este mapeamento em outra tela/script.
//
// "Lead identificado" e "Abordagem iniciada" foram removidas da régua oficial
// (pertencem à prospecção de Contatos, não ao funil de Oportunidades). Uma
// oportunidade com uma dessas etapas (dado antigo/importação sem coluna "Etapa")
// nunca deve ficar invisível no Kanban — o normalizador sempre resolve para uma
// etapa oficial, nunca deixa a oportunidade "sem lar".
// ---------------------------------------------------------------------------
import { ETAPAS_FUNIL, PRIORIDADE_EMPRESA, type Etapa } from "./constants";

function normalizarChave(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const ETAPA_ALIASES: Record<Etapa, string[]> = {
  // "Apresentação realizada" era o nome oficial anterior desta mesma etapa
  // (reordenada para 1ª posição e renomeada nesta tarefa) — reconhecida aqui
  // como alias para nunca deixar uma oportunidade real "sem lar" no Kanban.
  "Apresentação inicial enviada": [
    "Apresentação inicial enviada", "Apresentacao inicial enviada",
    "Apresentação realizada", "Apresentacao realizada",
  ],
  "Interesse confirmado": ["Interesse confirmado", "Lead identificado", "Abordagem iniciada"],
  "Reunião agendada": ["Reunião agendada", "Reuniao agendada"],
  "Diagnóstico em andamento": ["Diagnóstico em andamento", "Diagnostico em andamento"],
  "Proposta solicitada": ["Proposta solicitada"],
  "Proposta enviada": ["Proposta enviada"],
  "Negociação": ["Negociação", "Negociacao"],
  "Ganho": ["Ganho", "Ganha"],
  "Perdido": ["Perdido", "Perdida"],
};

const ETAPA_MAP = new Map<string, Etapa>();
for (const [oficial, variantes] of Object.entries(ETAPA_ALIASES)) {
  for (const v of variantes) ETAPA_MAP.set(normalizarChave(v), oficial as Etapa);
}

/**
 * Normaliza uma etapa de oportunidade (dado antigo, CSV sem coluna "Etapa", ou
 * valor desconhecido) para uma das etapas oficiais de ETAPAS_FUNIL. Nunca retorna
 * um valor fora da lista oficial e nunca lança erro — valor vazio/desconhecido cai
 * no fallback "Interesse confirmado" (primeira etapa do funil), garantindo que a
 * oportunidade sempre apareça em alguma coluna do Kanban.
 */
export function normalizarEtapaOportunidade(etapa: string | null | undefined): Etapa {
  if (!etapa) return "Interesse confirmado";
  const chave = normalizarChave(etapa);
  if (!chave) return "Interesse confirmado";
  return ETAPA_MAP.get(chave) ?? "Interesse confirmado";
}

/** true se o valor já bate exatamente com uma etapa oficial (sem precisar de normalização). */
export function isEtapaOficial(etapa: string | null | undefined): boolean {
  return !!etapa && (ETAPAS_FUNIL as readonly string[]).includes(etapa);
}

/**
 * Remove de um objeto de oportunidade a decoração client-only `etapaFoiNormalizada`
 * (adicionada na leitura, em oportunidades.tsx, quando a etapa salva não era oficial)
 * antes de montar o payload de insert/update — nunca uma coluna real de `oportunidades`.
 *
 * Achado ao vivo (Rodada 8, Parte 5 — mesmo padrão do bug `_concluida` de tarefas.tsx):
 * editar uma oportunidade legada com etapa fora de ETAPAS_FUNIL e salvar reenviava essa
 * chave no payload; o PostgREST rejeitava com "Could not find the 'etapaFoiNormalizada'
 * column... in the schema cache".
 */
export function removerFlagClienteOportunidade<T extends Record<string, unknown>>(o: T): Omit<T, "etapaFoiNormalizada"> {
  const limpo = { ...o };
  delete (limpo as Record<string, unknown>).etapaFoiNormalizada;
  return limpo;
}

type OportunidadeMin = { etapa: string; valor_estimado: number | null };

/**
 * Agrupa oportunidades por etapa num único passe — usada pelo Kanban de
 * /oportunidades (uma coluna por etapa) para nunca refazer um `.filter()` por
 * etapa a cada render (achado de performance: eram ~11 passes pela lista
 * completa a cada render, inclusive durante o `onDragOver` do drag-and-drop,
 * que dispara vários `setState`/render por segundo).
 */
export function agruparOportunidadesPorEtapa<T extends OportunidadeMin>(oportunidades: T[]): Map<string, T[]> {
  const mapa = new Map<string, T[]>();
  for (const o of oportunidades) {
    const lista = mapa.get(o.etapa);
    if (lista) lista.push(o);
    else mapa.set(o.etapa, [o]);
  }
  return mapa;
}

/** Pipeline = soma de tudo que não é Ganho nem Perdido; Ganho = soma só da etapa "Ganho". */
export function calcularTotaisPipeline<T extends OportunidadeMin>(oportunidades: T[]): { totalPipeline: number; ganho: number } {
  let totalPipeline = 0;
  let ganho = 0;
  for (const o of oportunidades) {
    const valor = Number(o.valor_estimado ?? 0);
    if (o.etapa === "Ganho") ganho += valor;
    else if (o.etapa !== "Perdido") totalPipeline += valor;
  }
  return { totalPipeline, ganho };
}

// ---------------------------------------------------------------------------
// Prazo de oportunidades (migration 20260713110000, aplicada em 2026-07-14) —
// ativo/encerrado, validação e resolução da linha de "próxima ação" usada
// pela central de Atividades e pelo Dashboard. Fonte única: nenhum dos dois
// lugares deve refazer esta régua com suas próprias palavras (achado desta
// tarefa: o Dashboard tinha uma cópia divergente que ainda usava
// data_prevista_fechamento como data operacional — ver useAtividadesData.ts).
// ---------------------------------------------------------------------------

/** Etapas finais do funil — mesmas duas usadas em ETAPAS_FINAIS (oportunidades.tsx) antes desta extração. */
export const ETAPAS_ENCERRADAS_OPORTUNIDADE = ["Ganho", "Perdido"] as const;

/** true para qualquer etapa que ainda não seja um desfecho final (Ganho/Perdido). */
export function isOportunidadeAtiva(etapa: string): boolean {
  return !(ETAPAS_ENCERRADAS_OPORTUNIDADE as readonly string[]).includes(etapa);
}

/**
 * Valida os campos de acompanhamento antes de salvar uma oportunidade ATIVA —
 * `null` quando válido (ou quando a oportunidade já está encerrada, que nunca
 * exige estes campos). Só deve ser chamada quando PRAZO_OPORTUNIDADES_DISPONIVEL
 * for `true` (antes disso os campos nem existem no banco/formulário).
 */
export function validarPrazoOportunidade(o: {
  etapa: string;
  proxima_acao?: string | null;
  proximo_followup?: string | null;
  prioridade?: string | null;
}): string | null {
  if (!isOportunidadeAtiva(o.etapa)) return null;
  if (!o.proxima_acao?.trim()) return "Informe a próxima ação antes de salvar.";
  if (!o.proximo_followup) return "Informe a data da próxima ação antes de salvar.";
  if (!o.prioridade || !(PRIORIDADE_EMPRESA as readonly string[]).includes(o.prioridade)) {
    return "Selecione uma prioridade válida antes de salvar.";
  }
  return null;
}

/**
 * Resolve {dataPrevista, prioridade, proximoPasso} de uma oportunidade para a
 * central de Atividades/Dashboard — `proxima_acao` (texto) já é uma coluna
 * real, sempre exibida; `proximo_followup`/`prioridade` só são usados quando
 * `disponivel` (a migration aplicada) for true, NUNCA como fallback
 * data_prevista_fechamento (forecast — conceito deliberadamente separado, ver
 * Seção 2 da tarefa que criou esta função).
 */
export function proximaAcaoOportunidade(
  o: { proxima_acao?: string | null; proximo_followup?: string | null; prioridade?: string | null },
  disponivel: boolean,
): { dataPrevista: string | null; prioridade: string | null; proximoPasso: string | null } {
  return {
    proximoPasso: o.proxima_acao ?? null,
    dataPrevista: disponivel ? (o.proximo_followup ?? null) : null,
    prioridade: disponivel ? (o.prioridade ?? null) : null,
  };
}
