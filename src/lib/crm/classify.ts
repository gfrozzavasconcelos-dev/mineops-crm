import type { CanalConversa } from "./constants";

// "Liderança"/"área operacional relevante" não têm mais listas de palavras-chave
// próprias aqui — classificarContato() reaproveita classificarSenioridadeContato()/
// classificarAreaContatoDetalhado() (ver função abaixo) para não manter duas réguas
// de classificação divergentes (ver auditoria F-07). DESCARTAR/TECNICO continuam
// locais porque não têm equivalente nos classificadores de área/senioridade.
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

// ---------------------------------------------------------------------------
// Classificação automática de senioridade — ver SENIORIDADES em constants.ts.
// Prioridade de checagem (primeira que bater vence, igual à ordem oficial):
// C-Level > VP > Diretor > Head > Superintendente > Gerente > Coordenador >
// Especialista > Analista > Supervisor > Técnico > Outro.
// ---------------------------------------------------------------------------

export type SenioridadeOficial =
  | "C-Level" | "VP" | "Diretor" | "Head" | "Superintendente" | "Gerente"
  | "Coordenador" | "Especialista" | "Analista" | "Supervisor" | "Técnico" | "Outro";

// "Managing Director" não entra aqui de propósito: sem contexto adicional não dá para
// confirmar que é o executivo máximo da empresa, então cai em "Diretor" (via a palavra
// "director"), uma classificação mais conservadora.
// "presidente"/"president" ficam fora desta lista de propósito — "Vice President" contém
// "president" como substring e seria classificado incorretamente como C-Level (ver
// isPresidenteChefeExecutivo, que trata esse caso separadamente).
const SENIORIDADE_C_LEVEL = [
  "ceo","cfo","coo","cio","cto","cco","chro","chief",
  "founder","co-founder","cofounder","sócio","socio","partner",
];
const VICE_PRESIDENTE_REGEX = /vice[\s-]?president(e)?/g;
/** "Presidente"/"President" contam como C-Level, exceto quando fazem parte de "Vice President" (aí é VP). */
function isPresidenteChefeExecutivo(texto: string): boolean {
  return containsAny(texto.replace(VICE_PRESIDENTE_REGEX, ""), ["presidente", "president"]);
}
const SENIORIDADE_VP = ["vice president","vice-president","vice presidente","vice-presidente","vicepresidente","vp"];
const SENIORIDADE_DIRETOR = ["diretor","diretora","director","directora","dirección","direccion","direção","direcao"];
// "Lead" isolado fica de fora de propósito: títulos como "Technical Lead"/"Team Lead"
// costumam ser cargo técnico/individual contributor, não liderança de área (Head).
const SENIORIDADE_HEAD = ["head of","head","líder","lider"];
const SENIORIDADE_SUPERINTENDENTE = ["superintendente","superintendent"];
// "Chefe" (ex.: "Chefe de departamento", listado no CLAUDE.md como equivalente a
// Diretor/Gerente) mapeia para o bucket "Gerente" — não tem categoria própria.
const SENIORIDADE_GERENTE = ["gerente geral","general manager","gerente","manager","gerência","gerencia","jefe","chefe"];
const SENIORIDADE_COORDENADOR = [
  "coordenador","coordenadora","coordinator","coordinador","coordinadora",
  "coordenação","coordenacao","coordinación","coordinacion",
];
const SENIORIDADE_ESPECIALISTA = ["especialista","specialist","consultor","consultant","expert","advisor","assessor","assesora"];
const SENIORIDADE_ANALISTA = ["analista","analyst"];
const SENIORIDADE_SUPERVISOR = ["supervisor","supervisora"];
const SENIORIDADE_TECNICO = ["técnico","tecnico","técnica","tecnica","technician"];

function classificarSenioridadePorTexto(texto: string): SenioridadeOficial {
  if (containsAny(texto, SENIORIDADE_C_LEVEL) || isPresidenteChefeExecutivo(texto)) return "C-Level";
  if (containsAny(texto, SENIORIDADE_VP)) return "VP";
  if (containsAny(texto, SENIORIDADE_DIRETOR)) return "Diretor";
  if (containsAny(texto, SENIORIDADE_HEAD)) return "Head";
  if (containsAny(texto, SENIORIDADE_SUPERINTENDENTE)) return "Superintendente";
  if (containsAny(texto, SENIORIDADE_GERENTE)) return "Gerente";
  if (containsAny(texto, SENIORIDADE_COORDENADOR)) return "Coordenador";
  if (containsAny(texto, SENIORIDADE_ESPECIALISTA)) return "Especialista";
  if (containsAny(texto, SENIORIDADE_ANALISTA)) return "Analista";
  if (containsAny(texto, SENIORIDADE_SUPERVISOR)) return "Supervisor";
  if (containsAny(texto, SENIORIDADE_TECNICO)) return "Técnico";
  return "Outro";
}

/**
 * Classifica a senioridade de um contato dentro das 12 opções oficiais (ver
 * SENIORIDADES em constants.ts). Nunca retorna um valor fora da lista oficial.
 * Os campos são avaliados em ordem de prioridade — cargo é a fonte principal;
 * área/observações/mensagem sugerida só são usados se o cargo não render nenhuma
 * correspondência clara (evita, por exemplo, que "Business Analytics & Data
 * Science" na área vire "Analista" quando o cargo já classificou outra coisa).
 */
export function classificarSenioridadeContato(input: {
  cargo?: string | null;
  areaOriginal?: string | null;
  observacoes?: string | null;
  mensagemSugerida?: string | null;
}): SenioridadeOficial {
  const campos = [input.cargo, input.areaOriginal, input.observacoes, input.mensagemSugerida];
  for (const campo of campos) {
    if (!campo) continue;
    const resultado = classificarSenioridadePorTexto(campo.toLowerCase());
    if (resultado !== "Outro") return resultado;
  }
  return "Outro";
}

/**
 * Sugestão de prioridade para o botão "Sugerir prioridade" do formulário de contato.
 * Reaproveita os mesmos classificadores oficiais de senioridade e área usados na
 * importação de CSV e em toda a régua de classificação do CRM, em vez de manter uma
 * segunda lista independente de palavras-chave de liderança/área — evita que esta
 * sugestão divirja da classificação automática usada em outros lugares (auditoria F-07).
 */
export function classificarContato(cargo: string, area?: string | null): Prioridade {
  const c = (cargo || "").toLowerCase();
  const a = (area || "").toLowerCase();
  const texto = `${c} ${a}`;

  if (DESCARTAR.some((k) => texto.includes(k))) return "Descartar";
  if (TECNICO.some((k) => c.includes(k))) return "Baixa";

  const senioridade = classificarSenioridadeContato({ cargo, areaOriginal: area ?? null });
  // "Especialista" (sem qualificador) fica de fora de propósito — só "Especialista
  // sênior" conta como liderança (ver isEspecialistaSenior abaixo), conforme CLAUDE.md.
  const isLideranca = (
    ["C-Level", "VP", "Diretor", "Head", "Superintendente", "Gerente", "Coordenador", "Supervisor"] as SenioridadeOficial[]
  ).includes(senioridade);
  // classificarAreaContato sempre retorna uma área válida, mesmo sem nenhum indício no
  // texto (fallback "Operações") — "fallback: true" é o único jeito de distinguir uma
  // área operacional de fato confirmada de um "chute" genérico antes de dar prioridade alta/média.
  const { fallback } = classificarAreaContatoDetalhado({ cargo, areaOriginal: area ?? null, senioridade });
  const isAreaRelevante = !fallback;

  // "Especialista sênior" é Alta; "Especialista" sem o qualificador é Média (ver
  // CLAUDE.md seção 8) — classificarSenioridadeContato não distingue os dois, então
  // o texto do cargo ainda precisa ser checado aqui para essa nuance específica.
  const isEspecialistaSenior = senioridade === "Especialista" && /s[eê]nior/.test(c);

  if (isLideranca && isAreaRelevante) return "Alta";
  if (isEspecialistaSenior && isAreaRelevante) return "Alta";
  if (isAreaRelevante) return "Média";
  return "Média";
}

// ---------------------------------------------------------------------------
// Normalização de canais de conversa — ver CANAIS_CONVERSA em constants.ts.
// Nunca infere canal a partir de LinkedIn/telefone/e-mail cadastrados no contato;
// só reconhece um canal quando o texto de entrada o menciona explicitamente.
// ---------------------------------------------------------------------------

const CANAL_LINKEDIN_ALIASES = ["linkedin", "li", "inmail", "mensagem linkedin", "conexao linkedin", "conexão linkedin"];
const CANAL_WHATSAPP_ALIASES = ["whatsapp", "whats", "zap", "telefone", "celular", "mensagem whatsapp"];
const CANAL_EMAIL_ALIASES = ["e-mail", "email", "mail", "correio", "correio eletronico", "correio eletrônico"];

function normalizarTokenCanal(token: string): CanalConversa | null {
  const chave = token.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  if (!chave) return null;
  if (CANAL_LINKEDIN_ALIASES.includes(chave)) return "LinkedIn";
  if (CANAL_WHATSAPP_ALIASES.includes(chave)) return "WhatsApp";
  if (CANAL_EMAIL_ALIASES.includes(chave)) return "E-mail";
  return null;
}

/**
 * Normaliza um valor livre (texto separado por vírgula/barra/"+"/"e"/"and", ou já um
 * array) para os canais oficiais de conversa (CANAIS_CONVERSA). Remove duplicados e
 * ignora tokens desconhecidos sem quebrar. Retorna array vazio se não houver canal.
 */
export function normalizarCanaisConversa(valor: string | string[] | null | undefined): CanalConversa[] {
  if (!valor) return [];
  const tokens = Array.isArray(valor) ? valor : valor.split(/[,/+;]| e | and /gi);
  const resultado = new Set<CanalConversa>();
  for (const t of tokens) {
    const canal = normalizarTokenCanal(t);
    if (canal) resultado.add(canal);
  }
  return Array.from(resultado);
}
