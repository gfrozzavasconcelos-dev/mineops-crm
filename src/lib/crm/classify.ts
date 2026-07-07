const LIDERANCA = ["diretor","gerente","gerência","head","superintend","coordenador","líder","lider","chefe","supervisor"];
const AREAS_ALTA = ["opera","mina","planta","manuten","engenharia","projeto","capex","planejamento","melhoria","performance","confiabilidade","automa","logíst","logist","supply","serviços técnicos","servicos tecnicos"];
const DESCARTAR = ["rh","recursos humanos","jurídic","juridic","financeir","contab","comunica","marketing","esg","hse","meio ambiente","assistente","estagi","trainee","administrativ"];
const TECNICO = ["operador","técnico","tecnico"];

export type Prioridade = "Alta" | "Média" | "Baixa" | "Descartar";

export type AreaOficial =
  | "Operações" | "Planejamento" | "Engenharia" | "Projetos"
  | "TI/Inovação" | "Melhoria Contínua/Excelência Operacional";

const AREA_MELHORIA_CONTINUA = [
  "melhoria contínua","melhoria continua","melhora contínua","melhora continua",
  "continuous improvement","excelência operacional","excelencia operacional",
  "operational excellence","opex","lean","six sigma","kaizen","produtividade",
  "productivity","eficiência operacional","eficiencia operacional","efficiency",
  "qualidade","quality","processos de melhoria","transformação operacional",
  "transformacao operacional","business excellence","performance operacional",
];
const AREA_TI_INOVACAO = [
  "tecnologia da informação","tecnologia","technology","sistemas","systems",
  "dados","data","analytics","business intelligence","inteligência artificial",
  "inteligencia artificial","artificial intelligence","automação","automacao",
  "automation","digital","transformação digital","transformacao digital",
  "inovação","inovacao","innovation","software","informática","informatica",
  "cibersegurança","ciberseguranca","cybersecurity","ti","bi","erp","sap","it",
];
const AREA_PROJETOS = [
  "projeto","project","pmo","capex","portfólio","portfolio","expansão","expansao",
  "implantação","implantacao","ramp-up","rampup","investimento","investment",
  "obras","construction","capital projects","viabilidade","feasibility",
];
const AREA_PLANEJAMENTO = [
  "planej","planning","planner","s&op","sop","programação","programacao",
  "scheduling","controle de produção","controle de producao","controle operacional",
  "pcp","cronograma operacional","demanda","forecast","capacity planning",
];
const AREA_ENGENHARIA = [
  "engenharia","engineering","engenheiro","engineer","geotecnia","geologia",
  "processos","process engineer","infraestrutura","facilities","civil",
  "mecânica","mecanica","elétrica","eletrica","metalurgia","metallurgical",
  "técnico especialista","tecnico especialista","serviços técnicos",
  "servicos tecnicos","technical services",
];
const AREA_OPERACOES = [
  "operação","operacao","operações","operacoes","operations","mina","mining",
  "planta","plant","produção","producao","production","beneficiamento",
  "processing","industrial","manutenção","manutencao","maintenance",
  "confiabilidade","reliability","logística","logistica","logistics",
  "supply chain","suprimentos operacionais","terminal","porto","ferrovia",
  "transporte","supervisor operacional","gerente operacional",
  "diretor de operações","diretor de operacoes","superintendente de operações",
  "superintendente de operacoes",
];

function keywordMatches(texto: string, keyword: string): boolean {
  if (keyword.includes(" ") || keyword.length > 4) return texto.includes(keyword);
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(texto);
}

function containsAny(texto: string, keywords: string[]): boolean {
  return keywords.some((k) => keywordMatches(texto, k));
}

/**
 * Classifica a área comercial de um contato dentro das 6 categorias oficiais
 * (ver AREAS em constants.ts). Usada como fallback/normalização — nunca deve
 * retornar um valor fora da lista oficial. Prioridade em caso de sobreposição:
 * Melhoria Contínua > TI/Inovação > Projetos > Planejamento > Engenharia > Operações.
 */
type ClassificacaoArea = { area: AreaOficial; fallback: boolean };

/** Igual a classificarAreaContato, mas também informa se o resultado veio do fallback (nenhum indício encontrado). */
export function classificarAreaContatoDetalhado(input: {
  cargo?: string | null;
  areaOriginal?: string | null;
  senioridade?: string | null;
  observacoes?: string | null;
  mensagemSugerida?: string | null;
}): ClassificacaoArea {
  const texto = [input.cargo, input.areaOriginal, input.senioridade, input.observacoes, input.mensagemSugerida]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (containsAny(texto, AREA_MELHORIA_CONTINUA)) return { area: "Melhoria Contínua/Excelência Operacional", fallback: false };
  if (containsAny(texto, AREA_TI_INOVACAO)) return { area: "TI/Inovação", fallback: false };
  if (containsAny(texto, AREA_PROJETOS)) return { area: "Projetos", fallback: false };
  if (containsAny(texto, AREA_PLANEJAMENTO)) return { area: "Planejamento", fallback: false };
  if (containsAny(texto, AREA_ENGENHARIA)) return { area: "Engenharia", fallback: false };
  if (containsAny(texto, AREA_OPERACOES)) return { area: "Operações", fallback: false };
  return { area: "Operações", fallback: true };
}

/**
 * Classifica a área comercial de um contato dentro das 6 categorias oficiais
 * (ver AREAS em constants.ts). Usada como fallback/normalização — nunca deve
 * retornar um valor fora da lista oficial. Prioridade em caso de sobreposição:
 * Melhoria Contínua > TI/Inovação > Projetos > Planejamento > Engenharia > Operações.
 */
export function classificarAreaContato(input: {
  cargo?: string | null;
  areaOriginal?: string | null;
  senioridade?: string | null;
  observacoes?: string | null;
  mensagemSugerida?: string | null;
}): AreaOficial {
  return classificarAreaContatoDetalhado(input).area;
}

export function classificarContato(cargo: string, area?: string | null): Prioridade {
  const c = (cargo || "").toLowerCase();
  const a = (area || "").toLowerCase();
  const texto = `${c} ${a}`;

  if (DESCARTAR.some((k) => texto.includes(k))) return "Descartar";

  const isLideranca = LIDERANCA.some((k) => c.includes(k));
  const isAreaAlta = AREAS_ALTA.some((k) => texto.includes(k));

  if (isLideranca && isAreaAlta) return "Alta";
  if (c.includes("especialista sênior") && isAreaAlta) return "Alta";
  if (isAreaAlta && !TECNICO.some((k) => c.includes(k))) return "Média";
  if (TECNICO.some((k) => c.includes(k))) return "Baixa";
  return "Média";
}
