/**
 * Regras comerciais de Negócios (tabela `negocios`) — não confundir com
 * Oportunidades (tabela `oportunidades`, oportunidade comercial concreta
 * ainda não fechada). Fonte única de verdade para o indicador de "situação de
 * negócios" usado em /empresas, na página individual da empresa e nos
 * cards/filtros de /negocios.
 *
 * REESTRUTURAÇÃO Leads → Oportunidades → Negócios (2026-08-27): Negócio
 * deixa de ser um segundo pipeline de pré-venda e passa a representar só o
 * CICLO CONTRATUAL de uma venda já fechada (Oportunidade ganha → Negócio).
 * A régua anterior de 10 status ("Proposta em preparação", "Em negociação",
 * "Aguardando retorno" etc. — vocabulário de Oportunidade, não de contrato)
 * vira ALIAS de leitura para os 3 status oficiais novos (STATUS_NEGOCIO,
 * constants.ts) — nenhum backfill/UPDATE em dado real, só a leitura muda.
 */
import { PRIORIDADE_EMPRESA, STATUS_NEGOCIO, type StatusNegocio } from "./constants";

function normalizarChave(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Alias de leitura da régua antiga (10 status de pré-venda) para os 3 status
 * contratuais oficiais. Nenhum valor pré-venda vira "Encerrado" por engano —
 * um Negócio real gravado em qualquer estágio de proposta/negociação segue
 * sendo tratado como ATIVO (é um contrato que alguém criou de propósito;
 * classificá-lo como encerrado esconderia trabalho real em andamento).
 * "Perdida" (a única grafia antiga de desfecho negativo desta régua) é o
 * único caso que vira "Encerrado" — um negócio perdido nunca é ativo.
 */
export const STATUS_NEGOCIO_ALIASES: Record<StatusNegocio, string[]> = {
  Ativo: [
    "Ativo",
    "Ganha",
    "Aprovada",
    "Pausada",
    "Proposta em preparação",
    "Proposta enviada",
    "Em negociação",
    "Aguardando retorno",
    "Reunião de negociação agendada",
    "Ajuste de proposta solicitado",
  ],
  "Em renovação": ["Em renovação", "Em renovacao"],
  Encerrado: ["Encerrado", "Perdida"],
};

const STATUS_NEGOCIO_MAP = new Map<string, StatusNegocio>();
for (const [oficial, variantes] of Object.entries(STATUS_NEGOCIO_ALIASES)) {
  for (const v of variantes) STATUS_NEGOCIO_MAP.set(normalizarChave(v), oficial as StatusNegocio);
}

/**
 * Normaliza um status de negócio (dado antigo da régua de pré-venda, ou valor
 * desconhecido) para um dos 3 status contratuais oficiais. Nunca lança erro;
 * valor vazio/desconhecido cai no fallback "Ativo" (nunca esconde um negócio
 * real por status não reconhecido).
 */
export function normalizarStatusNegocio(status: string | null | undefined): StatusNegocio {
  if (!status) return "Ativo";
  const chave = normalizarChave(status);
  if (!chave) return "Ativo";
  return STATUS_NEGOCIO_MAP.get(chave) ?? "Ativo";
}

/** true se o valor já bate exatamente com um status oficial (sem precisar de normalização). */
export function isStatusNegocioOficial(status: string | null | undefined): boolean {
  return !!status && (STATUS_NEGOCIO as readonly string[]).includes(status);
}

/**
 * Opções para um `<Select>` de status que precisa exibir o VALOR ATUAL do
 * registro, mesmo quando é uma grafia legada fora da régua de 3 status
 * oficiais — mesmo padrão de `getOpcoesStatusComLegado` (situacao.ts). O
 * legado aparece SÓ quando já é o valor do registro — nunca como opção nova.
 */
export function getOpcoesStatusNegocioComLegado(
  valorAtual: string | null | undefined,
): readonly string[] {
  if (!valorAtual || (STATUS_NEGOCIO as readonly string[]).includes(valorAtual)) {
    return STATUS_NEGOCIO;
  }
  return [...STATUS_NEGOCIO, valorAtual];
}

/**
 * Status "em aberto" (não encerrado) — oficiais "Ativo"/"Em renovação" MAIS
 * todos os literais legados que normalizam para eles, para uma query
 * server-side (`.in("status", STATUS_NEGOCIO_EM_ABERTO)`) continuar incluindo
 * negócio real ainda não normalizado (mesmo princípio de
 * dashboardAgregacao.ts: nunca um valor oficial isolado quando existe dado
 * legado real com o mesmo significado).
 */
export const STATUS_NEGOCIO_EM_ABERTO = [
  ...STATUS_NEGOCIO_ALIASES.Ativo,
  ...STATUS_NEGOCIO_ALIASES["Em renovação"],
];

type NegocioMin = { status: string; valor_total: number | null };

export type StatusResumoNegocios = "sem_negocio" | "ativo" | "em_renovacao" | "encerrado";

export const STATUS_RESUMO_LABEL: Record<StatusResumoNegocios, string> = {
  sem_negocio: "Sem negócio",
  ativo: "Ativo",
  em_renovacao: "Em renovação",
  encerrado: "Encerrado",
};

export type BadgeVariantNegocio = "default" | "warning" | "success" | "destructive";

export const STATUS_RESUMO_BADGE_VARIANT: Record<StatusResumoNegocios, BadgeVariantNegocio> = {
  sem_negocio: "default",
  ativo: "success",
  em_renovacao: "warning",
  encerrado: "default",
};

export type SituacaoNegociosEmpresa = {
  qtdNegocios: number;
  qtdAtivo: number;
  qtdEmRenovacao: number;
  qtdEncerrado: number;
  valorAtivo: number;
  statusResumo: StatusResumoNegocios;
  labelResumo: string;
  badgeVariant: BadgeVariantNegocio;
};

function formatMoedaResumo(valor: number): string {
  return valor.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });
}

/**
 * Calcula a situação consolidada de negócios de uma empresa (status
 * normalizado — nunca o literal bruto, ver normalizarStatusNegocio).
 * Regra de prioridade EXATA para statusResumo (ordem importa — a primeira que bater vence):
 *   1. Algum negócio "Em renovação" → "em_renovacao" (o mais acionável — renovação próxima/em curso)
 *   2. Algum negócio "Ativo" → "ativo"
 *   3. Algum negócio "Encerrado" (e nenhum ativo/em renovação) → "encerrado"
 *   4. Nenhum negócio → "sem_negocio"
 */
export function getSituacaoNegociosEmpresa(
  negociosDaEmpresa: NegocioMin[],
): SituacaoNegociosEmpresa {
  const normalizados = negociosDaEmpresa.map((n) => ({
    ...n,
    statusN: normalizarStatusNegocio(n.status),
  }));
  const qtdNegocios = normalizados.length;
  const qtdAtivo = normalizados.filter((n) => n.statusN === "Ativo").length;
  const qtdEmRenovacao = normalizados.filter((n) => n.statusN === "Em renovação").length;
  const qtdEncerrado = normalizados.filter((n) => n.statusN === "Encerrado").length;
  const valorAtivo = normalizados
    .filter((n) => n.statusN === "Ativo" || n.statusN === "Em renovação")
    .reduce((s, n) => s + Number(n.valor_total ?? 0), 0);

  let statusResumo: StatusResumoNegocios;
  if (qtdEmRenovacao > 0) statusResumo = "em_renovacao";
  else if (qtdAtivo > 0) statusResumo = "ativo";
  else if (qtdEncerrado > 0) statusResumo = "encerrado";
  else statusResumo = "sem_negocio";

  let labelResumo: string;
  if (qtdNegocios === 0) {
    labelResumo = "Sem negócio";
  } else if (statusResumo === "em_renovacao") {
    labelResumo =
      qtdNegocios === 1
        ? `Em renovação · ${formatMoedaResumo(valorAtivo)}`
        : `${qtdNegocios} negócios · ${formatMoedaResumo(valorAtivo)}`;
  } else if (statusResumo === "ativo") {
    labelResumo =
      qtdNegocios === 1
        ? `Ativo · ${formatMoedaResumo(valorAtivo)}`
        : `${qtdNegocios} negócios · ${formatMoedaResumo(valorAtivo)}`;
  } else if (statusResumo === "encerrado") {
    labelResumo = qtdNegocios === 1 ? "Encerrado" : `${qtdNegocios} negócios · Encerrado`;
  } else {
    labelResumo = "Sem negócio";
  }

  return {
    qtdNegocios,
    qtdAtivo,
    qtdEmRenovacao,
    qtdEncerrado,
    valorAtivo,
    statusResumo,
    labelResumo,
    badgeVariant: STATUS_RESUMO_BADGE_VARIANT[statusResumo],
  };
}

/** Views de filtro dos cards/tabela de /negocios (query param `view`). */
export type NegocioView = "todos" | "ativos" | "em-renovacao" | "encerrados";

export const NEGOCIO_VIEWS: { key: NegocioView; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "ativos", label: "Ativos" },
  { key: "em-renovacao", label: "Em renovação" },
  { key: "encerrados", label: "Encerrados" },
];
const NEGOCIO_VIEW_KEYS = new Set<string>(NEGOCIO_VIEWS.map((v) => v.key));
export function isNegocioView(v: string | undefined): v is NegocioView {
  return !!v && NEGOCIO_VIEW_KEYS.has(v);
}

/** Aplica o predicado de uma view sobre um negócio (status normalizado). `view === "todos"` sempre passa. */
export function matchesNegocioView(negocio: NegocioMin, view: NegocioView): boolean {
  const statusN = normalizarStatusNegocio(negocio.status);
  switch (view) {
    case "ativos":
      return statusN === "Ativo";
    case "em-renovacao":
      return statusN === "Em renovação";
    case "encerrados":
      return statusN === "Encerrado";
    case "todos":
    default:
      return true;
  }
}

/** Ids de status equivalentes ao `.in("status", STATUS_...)` que cada view aplica na
 * query server-side de /negocios — usada só para montar o filtro Supabase; a régua de
 * negócio em si continua sendo matchesNegocioView/STATUS_NEGOCIO_* acima (fonte única). */
export function statusPermitidosPorView(view: NegocioView): readonly string[] | null {
  switch (view) {
    case "ativos":
      return STATUS_NEGOCIO_ALIASES.Ativo;
    case "em-renovacao":
      return STATUS_NEGOCIO_ALIASES["Em renovação"];
    case "encerrados":
      return STATUS_NEGOCIO_ALIASES.Encerrado;
    case "todos":
    default:
      return null;
  }
}

export type StatsNegocios = {
  ativos: { count: number; valor: number };
  emRenovacao: { count: number; valor: number };
  encerrados: { count: number; valor: number };
  valorContratado: number;
};

/**
 * Agrega os cards de /negocios (contagem + soma de valor_total por grupo de
 * status) a partir de uma lista JÁ filtrada pelos filtros manuais
 * (busca/empresa/responsável/status/tipoVenda) — nunca aplica a `view` em si,
 * para os cards sempre refletirem "e se eu clicar nesta view agora" (mesma
 * regra de sempre, só extraída para ser chamada tanto no client quanto
 * testada isoladamente sem mock de rede).
 */
export function calcularStatsNegocios(
  negociosFiltrados: { status: string; valor_total: number | null }[],
): StatsNegocios {
  const sum = (arr: typeof negociosFiltrados) =>
    arr.reduce((s, n) => s + Number(n.valor_total ?? 0), 0);
  const porStatus = negociosFiltrados.map((n) => ({
    ...n,
    statusN: normalizarStatusNegocio(n.status),
  }));
  const ativos = porStatus.filter((n) => n.statusN === "Ativo");
  const emRenovacao = porStatus.filter((n) => n.statusN === "Em renovação");
  const encerrados = porStatus.filter((n) => n.statusN === "Encerrado");
  return {
    ativos: { count: ativos.length, valor: sum(ativos) },
    emRenovacao: { count: emRenovacao.length, valor: sum(emRenovacao) },
    encerrados: { count: encerrados.length, valor: sum(encerrados) },
    valorContratado: sum(ativos) + sum(emRenovacao),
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

/** true para qualquer status (normalizado) que não seja "Encerrado" — inclui "Ativo" e "Em renovação". */
export function isNegocioAtivo(status: string): boolean {
  return normalizarStatusNegocio(status) !== "Encerrado";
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
