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
import { ETAPAS_FUNIL, type Etapa } from "./constants";

function normalizarChave(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const ETAPA_ALIASES: Record<Etapa, string[]> = {
  "Interesse confirmado": ["Interesse confirmado", "Lead identificado", "Abordagem iniciada"],
  "Reunião agendada": ["Reunião agendada", "Reuniao agendada"],
  "Diagnóstico em andamento": ["Diagnóstico em andamento", "Diagnostico em andamento"],
  "Apresentação realizada": ["Apresentação realizada", "Apresentacao realizada"],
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
