// ---------------------------------------------------------------------------
// regra-crm.js — mesma inteligência do CRM para deduzir ÁREA e SENIORIDADE a
// partir do texto do cargo.
//
// Por que este arquivo existe: o CRM já faz essa dedução na importação de CSV
// (src/lib/crm/prepararContatoImportacao.ts). A extensão precisa do MESMO
// resultado, não de uma régua parecida — duas réguas divergem em silêncio, e foi
// exatamente esse erro que a extensão descontinuada cometeu (pontuação 0-100
// própria).
//
// Como a divergência é evitada:
//   1. Os DADOS (dicionário de área, listas de senioridade, DESCARTAR/TECNICO)
//      são GERADOS a partir do TypeScript por `npm run sync:extension-simul8`.
//      Nunca digitar nada dentro do bloco marcado.
//   2. As FUNÇÕES abaixo espelham à mão a lógica de classify.ts/areaClassifier.ts
//      — necessário porque a extensão é script clássico, sem bundler.
//   3. `src/lib/crm/simul8ScrSync.test.ts` roda dezenas de cargos pelos DOIS
//      lados e exige resultado idêntico. Se divergirem, o teste quebra.
//
// Script clássico (sem import/export), mesma convenção de scraper-core.js.
// ---------------------------------------------------------------------------

// CRM_REGRA:GENERATED:START
// Não editar manualmente — gerado por: npm run sync:extension-simul8
// Fonte única: src/lib/crm/{constants,areaClassifier,classify}.ts
//
// A ORDEM de CRM_SENIORIDADE_PRECEDENCIA é a ordem oficial de checagem
// (a primeira que bater vence). Não reordenar aqui — reordene na fonte.
const CRM_AREAS_OFICIAIS = [
  "Operações",
  "Planejamento",
  "Engenharia",
  "Projetos",
  "TI/Inovação",
  "Melhoria Contínua/Excelência Operacional",
  "Outro",
];
const CRM_AREA_TERMOS = {
  Operações: [
    "gerente operacional",
    "gerente de operações",
    "gerente de operacoes",
    "diretor de operações",
    "diretor de operacoes",
    "diretora de operações",
    "superintendente de operações",
    "superintendente de operacoes",
    "supervisor operacional",
    "supervisora operacional",
    "gerente de operaciones",
    "director de operaciones",
    "directora de operaciones",
    "supervisor de operaciones",
    "supervisora de operaciones",
    "operations manager",
    "chief operating officer",
    "production manager",
    "plant manager",
    "operações",
    "operacoes",
    "operação",
    "operacao",
    "operations",
    "operaciones",
    "produção",
    "producao",
    "producción",
    "produccion",
    "production",
    "mina",
    "minas",
    "mine",
    "mining",
    "planta",
    "plant",
    "beneficiamento",
    "processing",
    "coo",
    "manutenção",
    "manutencao",
    "confiabilidade",
    "logística",
    "logistica",
    "suprimentos",
    "cadeia de suprimentos",
    "serviços técnicos",
    "servicos tecnicos",
    "compras",
    "supply",
    "mantenimiento",
    "confiabilidad",
    "logística de",
    "abastecimiento",
    "cadena de suministro",
    "servicios técnicos",
    "servicios tecnicos",
    "maintenance",
    "reliability",
    "logistics",
    "supply chain",
    "procurement",
    "technical services",
  ],
  Planejamento: [
    "planejamento estratégico",
    "planejamento estrategico",
    "planejamento operacional",
    "planejamento integrado",
    "planificación estratégica",
    "planificacion estrategica",
    "planificación operacional",
    "planificacion operacional",
    "planeamiento estratégico",
    "planeamiento estrategico",
    "strategic planning",
    "operational planning",
    "business planning",
    "integrated planning",
    "capacity planning",
    "demand planning",
    "planejamento",
    "planificación",
    "planificacion",
    "planeamiento",
    "planning",
    "planner",
    "s&op",
    "sop",
    "pcp",
    "programação",
    "programacao",
    "scheduling",
    "forecast",
  ],
  Engenharia: [
    "engenharia industrial",
    "engenharia de processos",
    "engenharia mecânica",
    "engenharia mecanica",
    "engenharia elétrica",
    "engenharia eletrica",
    "ingeniería industrial",
    "ingenieria industrial",
    "ingeniería de procesos",
    "ingenieria de procesos",
    "process engineer",
    "mechanical engineer",
    "electrical engineer",
    "industrial engineer",
    "engenharia",
    "ingeniería",
    "ingenieria",
    "engineering",
    "engenheiro",
    "engenheira",
    "ingeniero",
    "ingeniera",
    "engineer",
    "geotecnia",
    "geologia",
    "metalurgia",
    "metallurgical",
    "metallurgy",
    "mecânica",
    "mecanica",
    "elétrica",
    "eletrica",
    "civil",
  ],
  Projetos: [
    "gerente de projetos",
    "gestão de projetos",
    "gestao de projetos",
    "diretor de projetos",
    "diretora de projetos",
    "coordenador de projetos",
    "coordenadora de projetos",
    "engenheiro de projetos",
    "engenheira de projetos",
    "implantação",
    "implantacao",
    "planejamento de projetos",
    "controle de projetos",
    "escritório de projetos",
    "escritorio de projetos",
    "gerente de proyectos",
    "gestión de proyectos",
    "gestion de proyectos",
    "director de proyectos",
    "directora de proyectos",
    "jefe de proyectos",
    "jefa de proyectos",
    "coordinador de proyectos",
    "coordinadora de proyectos",
    "ingeniero de proyectos",
    "ingeniera de proyectos",
    "control de proyectos",
    "oficina de proyectos",
    "project manager",
    "project management",
    "project director",
    "head of projects",
    "project coordinator",
    "project engineer",
    "project controls",
    "program manager",
    "programme manager",
    "project controls manager",
    "pmo",
    "capex",
    "portfolio",
    "portfólio",
    "expansao",
    "expansão",
    "ramp-up",
    "rampup",
    "capital projects",
    "projeto",
    "proyecto",
    "project",
    "projects",
    "proyectos",
  ],
  "TI/Inovação": [
    "tecnologia da informação",
    "tecnologia da informacao",
    "transformação digital",
    "transformacao digital",
    "tecnología de la información",
    "tecnologia de la informacion",
    "transformación digital",
    "transformacion digital",
    "information technology",
    "it manager",
    "digital transformation",
    "ti",
    "it",
    "tecnologia",
    "tecnología",
    "technology",
    "inovação",
    "inovacao",
    "innovación",
    "innovacion",
    "innovation",
    "dados",
    "datos",
    "data",
    "analytics",
    "sistemas",
    "systems",
    "software",
    "informática",
    "informatica",
    "bi",
    "erp",
    "sap",
    "inteligência artificial",
    "inteligencia artificial",
    "artificial intelligence",
    "automação",
    "automacao",
    "automatización",
    "automatizacion",
    "automation",
    "cibersegurança",
    "ciberseguranca",
    "ciberseguridad",
    "cybersecurity",
  ],
  "Melhoria Contínua/Excelência Operacional": [
    "melhoria contínua",
    "melhoria continua",
    "excelência operacional",
    "excelencia operacional",
    "processos de melhoria",
    "mejora continua",
    "excelencia operativa",
    "continuous improvement",
    "operational excellence",
    "business excellence",
    "process improvement",
    "lean",
    "six sigma",
    "kaizen",
    "produtividade",
    "productividad",
    "productivity",
    "otimização",
    "otimizacao",
    "optimización",
    "optimizacion",
    "optimization",
    "eficiência operacional",
    "eficiencia operacional",
    "efficiency",
    "qualidade",
    "quality",
    "processos",
    "procesos",
    "performance operacional",
    "performance operativa",
    "operational performance",
  ],
};
const CRM_SENIORIDADE_PRECEDENCIA = [
  {
    senioridade: "C-Level",
    termos: [
      "ceo",
      "cfo",
      "coo",
      "cio",
      "cto",
      "cco",
      "chro",
      "chief",
      "founder",
      "co-founder",
      "cofounder",
      "sócio",
      "socio",
      "partner",
    ],
  },
  {
    senioridade: "VP",
    termos: [
      "vice president",
      "vice-president",
      "vice presidente",
      "vice-presidente",
      "vicepresidente",
      "vp",
    ],
  },
  {
    senioridade: "Diretor",
    termos: [
      "diretor",
      "diretora",
      "director",
      "directora",
      "dirección",
      "direccion",
      "direção",
      "direcao",
    ],
  },
  { senioridade: "Head", termos: ["head of", "head", "líder", "lider"] },
  { senioridade: "Superintendente", termos: ["superintendente", "superintendent"] },
  {
    senioridade: "Gerente",
    termos: [
      "gerente geral",
      "general manager",
      "gerente",
      "manager",
      "gerência",
      "gerencia",
      "jefe",
      "chefe",
    ],
  },
  {
    senioridade: "Coordenador",
    termos: [
      "coordenador",
      "coordenadora",
      "coordinator",
      "coordinador",
      "coordinadora",
      "coordenação",
      "coordenacao",
      "coordinación",
      "coordinacion",
    ],
  },
  {
    senioridade: "Especialista",
    termos: [
      "especialista",
      "specialist",
      "consultor",
      "consultant",
      "expert",
      "advisor",
      "assessor",
      "assesora",
    ],
  },
  { senioridade: "Analista", termos: ["analista", "analyst"] },
  { senioridade: "Supervisor", termos: ["supervisor", "supervisora"] },
  { senioridade: "Técnico", termos: ["técnico", "tecnico", "técnica", "tecnica", "technician"] },
];
const CRM_DESCARTAR = [
  "rh",
  "recursos humanos",
  "jurídic",
  "juridic",
  "financeir",
  "contab",
  "comunica",
  "marketing",
  "esg",
  "hse",
  "meio ambiente",
  "assistente",
  "estagi",
  "trainee",
  "administrativ",
];
const CRM_TECNICO = ["operador", "técnico", "tecnico"];
const CRM_SENIORIDADES_LIDERANCA = [
  "C-Level",
  "VP",
  "Diretor",
  "Head",
  "Superintendente",
  "Gerente",
  "Coordenador",
  "Supervisor",
];
const CRM_PRESIDENTE = ["presidente", "president"];
const CRM_VICE_PRESIDENTE_REGEX_FONTE = "vice[\\s-]?president(e)?";
// CRM_REGRA:GENERATED:END

// ---------------------------------------------------------------------------
// ÁREA — espelho de areaClassifier.ts (normalizarTextoProfissional +
// inferirAreaPorCargo). Mesma normalização e mesmos pesos por tamanho de termo.
// ---------------------------------------------------------------------------

function crmNormalizarTextoProfissional(texto) {
  return String(texto == null ? "" : texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s&/-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Termo mais específico (mais palavras) pesa mais — igual ao CRM. */
function crmPesoPorTamanho(termo) {
  const palavras = termo.trim().split(/\s+/).length;
  if (palavras >= 3) return 0.95;
  if (palavras === 2) return 0.75;
  return 0.5;
}

/**
 * Termo curto exige limite de palavra; termo longo/composto usa `includes`.
 * Regra idêntica à do CRM — mudar só um lado quebraria a equivalência.
 */
function crmTermoAparece(textoNormalizado, termo) {
  if (termo.includes(" ") || termo.length > 4) return textoNormalizado.includes(termo);
  const escaped = termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(textoNormalizado);
}

/** Área oficial a partir do cargo. "Outro" quando nenhum termo bate. */
function crmInferirAreaPorCargo(cargo) {
  if (!cargo || !String(cargo).trim()) return "Outro";
  const texto = crmNormalizarTextoProfissional(cargo);
  let melhorArea = null;
  let melhorScore = 0;
  for (const area of Object.keys(CRM_AREA_TERMOS)) {
    for (const termo of CRM_AREA_TERMOS[area]) {
      const termoNormalizado = crmNormalizarTextoProfissional(termo);
      if (!crmTermoAparece(texto, termoNormalizado)) continue;
      const score = crmPesoPorTamanho(termo);
      if (score > melhorScore) {
        melhorScore = score;
        melhorArea = area;
      }
    }
  }
  return melhorArea || "Outro";
}

// ---------------------------------------------------------------------------
// SENIORIDADE — espelho de classify.ts (classificarSenioridadeContato).
// ---------------------------------------------------------------------------

/** Espelho de keywordMatches: curto exige limite de palavra, longo usa includes. */
function crmKeywordCasa(texto, keyword) {
  if (keyword.includes(" ") || keyword.length > 4) return texto.includes(keyword);
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(texto);
}

function crmContemAlgum(texto, keywords) {
  return (keywords || []).some((k) => crmKeywordCasa(texto, k));
}

/**
 * "Presidente"/"President" é C-Level, EXCETO quando faz parte de
 * "Vice President" — aí é VP. O CRM resolve removendo a expressão de vice antes
 * de procurar "president", e o espelho faz igual.
 */
function crmIsPresidenteChefeExecutivo(texto) {
  const regex = new RegExp(CRM_VICE_PRESIDENTE_REGEX_FONTE, "g");
  return crmContemAlgum(texto.replace(regex, ""), CRM_PRESIDENTE);
}

/** Senioridade oficial pelo texto, na ordem de precedência gerada. */
function crmClassificarSenioridadePorTexto(texto) {
  for (const nivel of CRM_SENIORIDADE_PRECEDENCIA) {
    if (nivel.senioridade === "C-Level") {
      if (crmContemAlgum(texto, nivel.termos) || crmIsPresidenteChefeExecutivo(texto)) {
        return "C-Level";
      }
      continue;
    }
    if (crmContemAlgum(texto, nivel.termos)) return nivel.senioridade;
  }
  return "Outro";
}

/**
 * Senioridade a partir do cargo. Mesmo contrato do CRM: avalia os campos em
 * ordem e devolve o primeiro que render algo diferente de "Outro".
 */
function crmClassificarSenioridade(cargo, areaOriginal) {
  for (const campo of [cargo, areaOriginal]) {
    if (!campo) continue;
    const r = crmClassificarSenioridadePorTexto(String(campo).toLowerCase());
    if (r !== "Outro") return r;
  }
  return "Outro";
}

// ---------------------------------------------------------------------------
// PRIORIDADE — espelho de classify.ts (classificarContato).
// ---------------------------------------------------------------------------

/**
 * Prioridade comercial pelo cargo. Espelha a ordem de decisão do CRM, incluindo
 * a ressalva de que "técnico"/"operador" só rebaixa quando NÃO há liderança —
 * "Diretor Técnico" não é Baixa.
 */
function crmClassificarPrioridade(cargo, area) {
  const c = String(cargo || "").toLowerCase();
  const a = String(area || "").toLowerCase();
  const texto = `${c} ${a}`;

  if (crmContemAlgum(texto, CRM_DESCARTAR)) return "Descartar";

  const senioridade = crmClassificarSenioridade(cargo, area || null);
  const isLideranca = CRM_SENIORIDADES_LIDERANCA.includes(senioridade);
  const areaInferida = crmInferirAreaPorCargo(cargo);
  const isAreaRelevante = areaInferida !== "Outro";
  const isEspecialistaSenior = senioridade === "Especialista" && /s[eê]nior/.test(c);

  if (!isLideranca && !isEspecialistaSenior && crmContemAlgum(c, CRM_TECNICO)) return "Baixa";
  if (isLideranca && isAreaRelevante) return "Alta";
  if (isEspecialistaSenior && isAreaRelevante) return "Alta";
  return "Média";
}

/** Conveniência: os três resultados de uma vez, para preencher o CSV. */
function crmClassificarCargoCompleto(cargo) {
  const area = crmInferirAreaPorCargo(cargo);
  const senioridade = crmClassificarSenioridade(cargo, null);
  return { area, senioridade, prioridade: crmClassificarPrioridade(cargo, null) };
}

/**
 * Anexa `area`, `senioridade` e `prioridadeCrm` a cada perfil coletado, para
 * que o CSV saia já classificado pela MESMA régua do CRM.
 *
 * Nunca lança: um perfil com campo problemático sai sem classificação em vez de
 * derrubar o lote inteiro (mesma classe de bug — getter que estoura ao copiar o
 * objeto — já vista no extinto motor de classificação comercial, removido em
 * 2026-08-11). Por isso a cópia é feita DENTRO do try e o perfil original nunca
 * é relido depois da falha.
 */
function crmEnriquecerLote(perfis) {
  return (perfis || []).map((p) => {
    try {
      const copia = { ...p };
      // Sem cargo não há o que deduzir. Preencher "Outro" seria afirmar uma
      // conclusão sem base — melhor deixar vazio, que é o que a especificação do
      // CSV manda para campo sem informação. Sem filtro comercial (2026-08-11),
      // estes perfis continuam indo para o CSV normalmente, só sem área/
      // senioridade preenchidas.
      if (!copia.cargo || !String(copia.cargo).trim()) return copia;
      const r = crmClassificarCargoCompleto(copia.cargo);
      copia.area = r.area;
      copia.senioridade = r.senioridade;
      copia.prioridadeCrm = r.prioridade;
      return copia;
    } catch {
      return p;
    }
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CRM_AREAS_OFICIAIS,
    CRM_AREA_TERMOS,
    CRM_SENIORIDADE_PRECEDENCIA,
    CRM_DESCARTAR,
    CRM_TECNICO,
    CRM_SENIORIDADES_LIDERANCA,
    crmNormalizarTextoProfissional,
    crmTermoAparece,
    crmInferirAreaPorCargo,
    crmClassificarSenioridade,
    crmClassificarPrioridade,
    crmClassificarCargoCompleto,
    crmEnriquecerLote,
  };
}
