// ---------------------------------------------------------------------------
// Normalização de etapa de Oportunidades — ver ETAPAS_FUNIL em constants.ts.
// Fonte única de verdade; não duplicar este mapeamento em outra tela/script.
//
// REESTRUTURAÇÃO Leads → Oportunidades → Negócios (2026-08-27): o funil caiu
// de 9 etapas para 4 macroetapas (Agendado/Em proposta/Ganho/Perdido) —
// Oportunidade passa a significar oportunidade comercial CONCRETA (reunião
// marcada em diante), nunca mais prospecção inicial. As 5 etapas antigas de
// pré-reunião/pré-proposta viram ALIAS de leitura (nunca escritas de novo,
// nunca oferecidas no Select) — dado real com esses literais nunca fica "sem
// lar" no Kanban, só passa a ser exibido na coluna macro correspondente:
//   - "Apresentação inicial enviada"/"Interesse confirmado"/"Diagnóstico em
//     andamento" (pré-reunião/pré-proposta) → "Agendado" (macroetapa de
//     entrada — nenhuma delas tinha reunião OU proposta confirmadas).
//   - "Reunião agendada" → "Agendado" (equivalência direta de significado).
//   - "Proposta solicitada"/"Proposta enviada"/"Negociação" → "Em proposta"
//     (a própria definição de "Em proposta" already inclui "avaliação,
//     negociação ou aguardando decisão" — nunca precisou de coluna própria).
// Nenhum backfill/UPDATE em dado real — só a leitura muda.
// ---------------------------------------------------------------------------
import { ETAPAS_FUNIL, PRIORIDADE_EMPRESA, type Etapa } from "./constants";

function normalizarChave(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export const ETAPA_ALIASES: Record<Etapa, string[]> = {
  Agendado: [
    "Agendado",
    // Legado (régua de 9 etapas, até 2026-08-27) — pré-reunião/pré-proposta,
    // sem coluna própria na régua de 4 macroetapas.
    "Apresentação inicial enviada",
    "Apresentacao inicial enviada",
    "Apresentação realizada",
    "Apresentacao realizada",
    "Interesse confirmado",
    "Lead identificado",
    "Abordagem iniciada",
    "Reunião agendada",
    "Reuniao agendada",
    "Diagnóstico em andamento",
    "Diagnostico em andamento",
  ],
  "Em proposta": [
    "Em proposta",
    // Legado — "solicitada"/"enviada"/"negociação" são todas variações de
    // "proposta em avaliação", já cobertas pela definição de "Em proposta".
    "Proposta solicitada",
    "Proposta enviada",
    "Negociação",
    "Negociacao",
  ],
  Ganho: ["Ganho", "Ganha"],
  Perdido: ["Perdido", "Perdida"],
};

const ETAPA_MAP = new Map<string, Etapa>();
for (const [oficial, variantes] of Object.entries(ETAPA_ALIASES)) {
  for (const v of variantes) ETAPA_MAP.set(normalizarChave(v), oficial as Etapa);
}

/**
 * Normaliza uma etapa de oportunidade (dado antigo da régua de 9 etapas, CSV
 * sem coluna "Etapa", ou valor desconhecido) para uma das 4 macroetapas
 * oficiais de ETAPAS_FUNIL. Nunca retorna um valor fora da lista oficial e
 * nunca lança erro — valor vazio/desconhecido cai no fallback "Agendado"
 * (primeira macroetapa), garantindo que a oportunidade sempre apareça em
 * alguma coluna do Kanban.
 */
export function normalizarEtapaOportunidade(etapa: string | null | undefined): Etapa {
  if (!etapa) return "Agendado";
  const chave = normalizarChave(etapa);
  if (!chave) return "Agendado";
  return ETAPA_MAP.get(chave) ?? "Agendado";
}

/** true se o valor já bate exatamente com uma etapa oficial (sem precisar de normalização). */
export function isEtapaOficial(etapa: string | null | undefined): boolean {
  return !!etapa && (ETAPAS_FUNIL as readonly string[]).includes(etapa);
}

/**
 * Opções para um `<Select>` de etapa que precisa exibir o VALOR ATUAL do
 * registro, mesmo quando esse valor é uma grafia legada fora da régua de 4
 * macroetapas (ex.: "Proposta enviada" em oportunidade real ainda não
 * normalizada) — mesmo padrão de `getOpcoesStatusComLegado` (situacao.ts). O
 * legado aparece SÓ quando já é o valor do registro — nunca como opção nova.
 */
export function getOpcoesEtapaComLegado(valorAtual: string | null | undefined): readonly string[] {
  if (!valorAtual || (ETAPAS_FUNIL as readonly string[]).includes(valorAtual)) {
    return ETAPAS_FUNIL;
  }
  return [...ETAPAS_FUNIL, valorAtual];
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
export function removerFlagClienteOportunidade<T extends Record<string, unknown>>(
  o: T,
): Omit<T, "etapaFoiNormalizada"> {
  const limpo = { ...o };
  delete (limpo as Record<string, unknown>).etapaFoiNormalizada;
  return limpo;
}

type OportunidadeMin = { etapa: string; valor_estimado: number | null };

/**
 * Agrupa oportunidades por MACROETAPA (etapa normalizada, nunca o literal
 * bruto) num único passe — usada pelo Kanban de /oportunidades (uma coluna
 * por macroetapa) para nunca refazer um `.filter()` por etapa a cada render
 * (achado de performance original: ~11 passes pela lista completa a cada
 * render, inclusive durante o `onDragOver` do drag-and-drop). Agrupar pelo
 * literal bruto (comportamento anterior à reestruturação de 2026-08-27)
 * deixaria uma oportunidade legada ("Proposta enviada" etc.) sem coluna no
 * Kanban de 4 macroetapas — `normalizarEtapaOportunidade` garante que ela
 * sempre caia na macroetapa correta.
 */
export function agruparOportunidadesPorEtapa<T extends OportunidadeMin>(
  oportunidades: T[],
): Map<string, T[]> {
  const mapa = new Map<string, T[]>();
  for (const o of oportunidades) {
    const etapa = normalizarEtapaOportunidade(o.etapa);
    const lista = mapa.get(etapa);
    if (lista) lista.push(o);
    else mapa.set(etapa, [o]);
  }
  return mapa;
}

/** Pipeline = soma de tudo que não é Ganho nem Perdido (etapa normalizada); Ganho = soma só da macroetapa "Ganho". */
export function calcularTotaisPipeline<T extends OportunidadeMin>(
  oportunidades: T[],
): { totalPipeline: number; ganho: number } {
  let totalPipeline = 0;
  let ganho = 0;
  for (const o of oportunidades) {
    const valor = Number(o.valor_estimado ?? 0);
    const etapa = normalizarEtapaOportunidade(o.etapa);
    if (etapa === "Ganho") ganho += valor;
    else if (etapa !== "Perdido") totalPipeline += valor;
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

/**
 * true para qualquer etapa que ainda não seja um desfecho final (Ganho/
 * Perdido) — normaliza antes de comparar (nunca o literal bruto) porque dado
 * legado pode gravar "Ganha"/"Perdida" (grafias antigas, ver ETAPA_ALIASES);
 * comparar o literal bruto classificaria essas linhas como ativas por engano.
 */
export function isOportunidadeAtiva(etapa: string): boolean {
  return !(ETAPAS_ENCERRADAS_OPORTUNIDADE as readonly string[]).includes(
    normalizarEtapaOportunidade(etapa),
  );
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
