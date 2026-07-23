/**
 * Regras comerciais de Negócios/Propostas (tabela `negocios`) — não confundir com
 * Oportunidades (tabela `oportunidades`, avanço comercial inicial). Fonte única de
 * verdade para o indicador de "situação de negócios" usado em /empresas, na página
 * individual da empresa e nos cards/filtros de /negocios.
 */
import { PRIORIDADE_EMPRESA } from "./constants";

/** Status que contam como "proposta enviada" (inclui desfechos Ganha/Perdida). */
export const STATUS_NEGOCIO_PROPOSTA_ENVIADA = [
  "Proposta enviada", "Em negociação", "Aguardando retorno", "Reunião de negociação agendada",
  "Ajuste de proposta solicitado", "Aprovada", "Ganha", "Perdida",
] as const;

/** Status considerados "em negociação" (usado no card/view "Em negociação" de /negocios). */
export const STATUS_NEGOCIO_EM_NEGOCIACAO = [
  "Em negociação", "Aguardando retorno", "Reunião de negociação agendada", "Ajuste de proposta solicitado",
] as const;

/** Status "em aberto" — tudo que ainda não é desfecho final (Ganha/Perdida). */
export const STATUS_NEGOCIO_EM_ABERTO = [
  "Proposta em preparação", "Proposta enviada", "Em negociação", "Aguardando retorno",
  "Reunião de negociação agendada", "Ajuste de proposta solicitado", "Aprovada", "Pausada",
] as const;

type NegocioMin = { status: string; valor_total: number | null };

export type StatusResumoNegocios =
  | "sem_proposta" | "em_preparacao" | "proposta_enviada" | "em_negociacao" | "ganho" | "perdido";

export const STATUS_RESUMO_LABEL: Record<StatusResumoNegocios, string> = {
  sem_proposta: "Sem proposta",
  em_preparacao: "Em preparação",
  proposta_enviada: "Proposta enviada",
  em_negociacao: "Em negociação",
  ganho: "Ganho",
  perdido: "Perdido",
};

export type BadgeVariantNegocio = "default" | "warning" | "success" | "destructive";

export const STATUS_RESUMO_BADGE_VARIANT: Record<StatusResumoNegocios, BadgeVariantNegocio> = {
  sem_proposta: "default",
  em_preparacao: "default",
  proposta_enviada: "default",
  em_negociacao: "warning",
  ganho: "success",
  perdido: "destructive",
};

export type SituacaoNegociosEmpresa = {
  qtdNegocios: number;
  qtdPropostaEnviada: number;
  qtdEmNegociacao: number;
  qtdGanha: number;
  qtdPerdida: number;
  valorEmAberto: number;
  valorGanho: number;
  statusResumo: StatusResumoNegocios;
  labelResumo: string;
  badgeVariant: BadgeVariantNegocio;
};

function formatMoedaResumo(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

/**
 * Calcula a situação consolidada de negócios/propostas de uma empresa.
 * Regra de prioridade EXATA para statusResumo (ordem importa — a primeira que bater vence):
 *   1. Negócio "Em negociação" ou "Aguardando retorno" → "em_negociacao"
 *   2. Negócio com proposta enviada (não Ganha/Perdida) → "proposta_enviada"
 *   3. Algum negócio "Ganha" → "ganho"
 *   4. Algum negócio "Perdida" → "perdido"
 *   5. Algum negócio "Proposta em preparação" → "em_preparacao"
 *   6. Nenhum negócio → "sem_proposta"
 */
export function getSituacaoNegociosEmpresa(negociosDaEmpresa: NegocioMin[]): SituacaoNegociosEmpresa {
  const qtdNegocios = negociosDaEmpresa.length;
  const qtdPropostaEnviada = negociosDaEmpresa.filter((n) =>
    (STATUS_NEGOCIO_PROPOSTA_ENVIADA as readonly string[]).includes(n.status)).length;
  const qtdEmNegociacao = negociosDaEmpresa.filter((n) =>
    (STATUS_NEGOCIO_EM_NEGOCIACAO as readonly string[]).includes(n.status)).length;
  const qtdGanha = negociosDaEmpresa.filter((n) => n.status === "Ganha").length;
  const qtdPerdida = negociosDaEmpresa.filter((n) => n.status === "Perdida").length;
  const valorEmAberto = negociosDaEmpresa
    .filter((n) => (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(n.status))
    .reduce((s, n) => s + Number(n.valor_total ?? 0), 0);
  const valorGanho = negociosDaEmpresa
    .filter((n) => n.status === "Ganha")
    .reduce((s, n) => s + Number(n.valor_total ?? 0), 0);

  let statusResumo: StatusResumoNegocios;
  if (negociosDaEmpresa.some((n) => n.status === "Em negociação" || n.status === "Aguardando retorno")) {
    statusResumo = "em_negociacao";
  } else if (negociosDaEmpresa.some((n) =>
    (STATUS_NEGOCIO_PROPOSTA_ENVIADA as readonly string[]).includes(n.status) && n.status !== "Ganha" && n.status !== "Perdida"
  )) {
    statusResumo = "proposta_enviada";
  } else if (qtdGanha > 0) {
    statusResumo = "ganho";
  } else if (qtdPerdida > 0) {
    statusResumo = "perdido";
  } else if (negociosDaEmpresa.some((n) => n.status === "Proposta em preparação")) {
    statusResumo = "em_preparacao";
  } else {
    statusResumo = "sem_proposta";
  }

  let labelResumo: string;
  if (qtdNegocios === 0) {
    labelResumo = "Sem proposta";
  } else if (statusResumo === "perdido") {
    labelResumo = qtdNegocios === 1 ? "Perdido" : `${qtdNegocios} negócios · Perdido`;
  } else if (statusResumo === "ganho") {
    labelResumo = qtdNegocios === 1 ? `Ganho · ${formatMoedaResumo(valorGanho)}` : `${qtdNegocios} negócios · ${formatMoedaResumo(valorGanho)}`;
  } else if (statusResumo === "em_negociacao") {
    labelResumo = qtdNegocios === 1 ? `Em negociação · ${formatMoedaResumo(valorEmAberto)}` : `${qtdNegocios} negócios · ${formatMoedaResumo(valorEmAberto)}`;
  } else if (statusResumo === "proposta_enviada") {
    labelResumo = qtdNegocios === 1 ? "1 proposta enviada" : `${qtdNegocios} negócios · ${formatMoedaResumo(valorEmAberto)}`;
  } else if (statusResumo === "em_preparacao") {
    labelResumo = qtdNegocios === 1 ? "Em preparação" : `${qtdNegocios} negócios · ${formatMoedaResumo(valorEmAberto)}`;
  } else {
    labelResumo = "Sem proposta";
  }

  return {
    qtdNegocios, qtdPropostaEnviada, qtdEmNegociacao, qtdGanha, qtdPerdida,
    valorEmAberto, valorGanho, statusResumo, labelResumo,
    badgeVariant: STATUS_RESUMO_BADGE_VARIANT[statusResumo],
  };
}

/** Views de filtro dos cards/tabela de /negocios (query param `view`). */
export type NegocioView =
  | "todos" | "propostas-enviadas" | "em-negociacao" | "ganhos" | "perdidos" | "valor-em-aberto" | "valor-ponderado";

export const NEGOCIO_VIEWS: { key: NegocioView; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "propostas-enviadas", label: "Propostas enviadas" },
  { key: "em-negociacao", label: "Em negociação" },
  { key: "ganhos", label: "Ganhos" },
  { key: "perdidos", label: "Perdidos" },
  { key: "valor-em-aberto", label: "Valor em aberto" },
  { key: "valor-ponderado", label: "Valor ponderado" },
];
const NEGOCIO_VIEW_KEYS = new Set<string>(NEGOCIO_VIEWS.map((v) => v.key));
export function isNegocioView(v: string | undefined): v is NegocioView {
  return !!v && NEGOCIO_VIEW_KEYS.has(v);
}

/** Aplica o predicado de uma view sobre um negócio. `view === "todos"` sempre passa. */
export function matchesNegocioView(negocio: NegocioMin, view: NegocioView): boolean {
  switch (view) {
    case "propostas-enviadas": return (STATUS_NEGOCIO_PROPOSTA_ENVIADA as readonly string[]).includes(negocio.status);
    case "em-negociacao": return (STATUS_NEGOCIO_EM_NEGOCIACAO as readonly string[]).includes(negocio.status);
    case "ganhos": return negocio.status === "Ganha";
    case "perdidos": return negocio.status === "Perdida";
    case "valor-em-aberto": return (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(negocio.status);
    // Simplificação documentada: "valor ponderado" usa o mesmo conjunto de "em aberto"
    // (probabilidade só pondera o valor exibido no card, não filtra negócios adicionais).
    case "valor-ponderado": return (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(negocio.status);
    case "todos": default: return true;
  }
}

/** Ids de status equivalentes ao `.in("status", STATUS_...)` que cada view aplica na
 * query server-side de /negocios — usada só para montar o filtro Supabase; a régua de
 * negócio em si continua sendo matchesNegocioView/STATUS_NEGOCIO_* acima (fonte única). */
export function statusPermitidosPorView(view: NegocioView): readonly string[] | null {
  switch (view) {
    case "propostas-enviadas": return STATUS_NEGOCIO_PROPOSTA_ENVIADA;
    case "em-negociacao": return STATUS_NEGOCIO_EM_NEGOCIACAO;
    case "ganhos": return ["Ganha"];
    case "perdidos": return ["Perdida"];
    case "valor-em-aberto":
    case "valor-ponderado":
      return STATUS_NEGOCIO_EM_ABERTO;
    case "todos":
    default:
      return null;
  }
}

export type StatsNegocios = {
  enviadas: { count: number; valor: number };
  emNegociacao: { count: number; valor: number };
  ganhos: { count: number; valor: number };
  perdidos: { count: number; valor: number };
  valorAberto: number;
  valorPonderado: number;
};

/**
 * Agrega os cards de /negocios (contagem + soma de valor_total por grupo de
 * status, mais valor ponderado por probabilidade) a partir de uma lista JÁ
 * filtrada pelos filtros manuais (busca/empresa/responsável/status/tipoVenda)
 * — nunca aplica a `view` em si, para os cards sempre refletirem "e se eu
 * clicar nesta view agora" (mesma regra de sempre, só extraída para ser
 * chamada tanto no client quanto testada isoladamente sem mock de rede).
 */
export function calcularStatsNegocios(
  negociosFiltrados: { status: string; valor_total: number | null; probabilidade: number | null }[],
): StatsNegocios {
  const sum = (arr: typeof negociosFiltrados) => arr.reduce((s, n) => s + Number(n.valor_total ?? 0), 0);
  const enviadas = negociosFiltrados.filter((n) => (STATUS_NEGOCIO_PROPOSTA_ENVIADA as readonly string[]).includes(n.status));
  const emNegociacao = negociosFiltrados.filter((n) => (STATUS_NEGOCIO_EM_NEGOCIACAO as readonly string[]).includes(n.status));
  const ganhos = negociosFiltrados.filter((n) => n.status === "Ganha");
  const perdidos = negociosFiltrados.filter((n) => n.status === "Perdida");
  const abertos = negociosFiltrados.filter((n) => (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(n.status));
  const valorPonderado = abertos.reduce(
    (s, n) => s + Number(n.valor_total ?? 0) * (Number(n.probabilidade ?? 0) / 100),
    0,
  );
  return {
    enviadas: { count: enviadas.length, valor: sum(enviadas) },
    emNegociacao: { count: emNegociacao.length, valor: sum(emNegociacao) },
    ganhos: { count: ganhos.length, valor: sum(ganhos) },
    perdidos: { count: perdidos.length, valor: sum(perdidos) },
    valorAberto: sum(abertos),
    valorPonderado,
  };
}

// ---------------------------------------------------------------------------
// Prazo de negócios (migration 20260713110000, aplicada em 2026-07-14) —
// ativo/encerrado, validação e resolução da linha de "próxima ação" usada
// pela central de Atividades e pelo Dashboard. Mesmo padrão de
// oportunidades.ts (isOportunidadeAtiva/validarPrazoOportunidade/
// proximaAcaoOportunidade) — fonte única, nenhum outro lugar deve refazer
// esta régua com suas próprias palavras.
// ---------------------------------------------------------------------------

/** true para qualquer status "em aberto" (mesma lista de STATUS_NEGOCIO_EM_ABERTO, que já inclui "Pausada"). */
export function isNegocioAtivo(status: string): boolean {
  return (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(status);
}

/**
 * Valida os campos de acompanhamento antes de salvar um negócio ATIVO —
 * `null` quando válido (ou quando o negócio já está encerrado, que nunca
 * exige estes campos). Só deve ser chamada quando PRAZO_OPORTUNIDADES_DISPONIVEL
 * for `true` (antes disso os campos nem existem no banco/formulário).
 * `proximo_followup` já é uma coluna real hoje (não depende da flag).
 */
export function validarPrazoNegocio(n: {
  status: string;
  proxima_acao?: string | null;
  proximo_followup?: string | null;
  prioridade?: string | null;
}): string | null {
  if (!isNegocioAtivo(n.status)) return null;
  if (!n.proxima_acao?.trim()) return "Informe a próxima ação antes de salvar.";
  if (!n.proximo_followup) return "Informe a data da próxima ação antes de salvar.";
  if (!n.prioridade || !(PRIORIDADE_EMPRESA as readonly string[]).includes(n.prioridade)) {
    return "Selecione uma prioridade válida antes de salvar.";
  }
  return null;
}

/**
 * Resolve {dataPrevista, prioridade, proximoPasso} de um negócio para a
 * central de Atividades/Dashboard — `proximo_followup` (data) já é uma coluna
 * real hoje, sempre usada; `proxima_acao`/`prioridade` só são usados quando
 * `disponivel` (a migration aplicada) for true.
 */
export function proximaAcaoNegocio(
  n: { proximo_followup: string | null; proxima_acao?: string | null; prioridade?: string | null },
  disponivel: boolean,
): { dataPrevista: string | null; prioridade: string | null; proximoPasso: string | null } {
  return {
    dataPrevista: n.proximo_followup ?? null,
    proximoPasso: disponivel ? (n.proxima_acao ?? null) : null,
    prioridade: disponivel ? (n.prioridade ?? null) : null,
  };
}
