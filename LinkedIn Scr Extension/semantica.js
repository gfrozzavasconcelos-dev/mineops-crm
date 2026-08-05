// ---------------------------------------------------------------------------
// MOTOR SEMÂNTICO — expande um termo digitado pelo usuário para seus
// equivalentes conhecidos, em vez de exigir que ele escreva a lista inteira.
//
// Problema que resolve: quem digita "RH" no filtro quer também "Recursos
// Humanos", "Human Resources", "Gestão de Pessoas", "People Operations". Com
// casamento literal, cada variação perdida é lead perdido — e o usuário não tem
// como adivinhar todas as grafias que o LinkedIn traz.
//
// Determinístico, local e explicável: só dicionário + normalização. Nenhuma
// chamada externa, nenhuma IA remota. Cada expansão sabe dizer de qual grupo
// veio, e é isso que a UI mostra como justificativa.
//
// Script clássico (sem import/export), mesma convenção de scraper-core.js.
// ---------------------------------------------------------------------------

/**
 * Grupos de equivalência. Cada grupo é um conjunto de termos que significam a
 * MESMA coisa para efeito de filtro: digitar qualquer um traz todos.
 *
 * `id` é só rótulo humano, exibido na justificativa. A ordem não importa.
 *
 * Regra de manutenção: um termo deve aparecer em UM grupo só. Se aparecer em
 * dois, a expansão vira união dos dois e o filtro fica largo demais — há teste
 * garantindo que isso não aconteça.
 */
const SEM_GRUPOS = [
  {
    id: "Operações",
    termos: [
      "operacoes",
      "operacao",
      "operacional",
      "operations",
      "operation",
      "operational",
      "operaciones",
      "gerente de operacoes",
      "operations manager",
      "coo",
      "chief operating officer",
      "head of operations",
      "diretor de operacoes",
    ],
  },
  {
    id: "Produção",
    termos: [
      "producao",
      "produção",
      "production",
      "produccion",
      "manufatura",
      "manufacturing",
      "fabrica",
      "fábrica",
      "plant",
      "planta",
      "shop floor",
      "chao de fabrica",
      "production manager",
      "plant manager",
      "gerente de producao",
    ],
  },
  {
    id: "Planejamento",
    termos: [
      "planejamento",
      "planning",
      "planificacion",
      "planeamiento",
      "pcp",
      "planejamento e controle da producao",
      "programacao",
      "scheduling",
      "s&op",
      "sop",
      "sales and operations planning",
      "demand planning",
      "capacity planning",
      "planejamento de capacidade",
      "forecast",
      "previsao de demanda",
    ],
  },
  {
    id: "Projetos / PMO",
    termos: [
      "projetos",
      "projeto",
      "project",
      "projects",
      "proyectos",
      "proyecto",
      "pmo",
      "project management office",
      "escritorio de projetos",
      "gerente de projetos",
      "project manager",
      "program manager",
      "programme manager",
      "gestao de projetos",
      "project management",
      "capex",
      "portfolio de projetos",
    ],
  },
  {
    id: "Melhoria contínua / Excelência operacional",
    termos: [
      "melhoria continua",
      "continuous improvement",
      "mejora continua",
      "excelencia operacional",
      "operational excellence",
      "excelencia operativa",
      "lean",
      "lean manufacturing",
      "six sigma",
      "6 sigma",
      "lean six sigma",
      "green belt",
      "black belt",
      "master black belt",
      "kaizen",
      "wcm",
      "world class manufacturing",
      "tpm",
      "produtividade",
      "performance operacional",
      "operational performance",
    ],
  },
  {
    id: "Processos",
    termos: [
      "processos",
      "processo",
      "process",
      "procesos",
      "proceso",
      "engenharia de processos",
      "process engineering",
      "process engineer",
      "melhoria de processos",
      "process improvement",
      "mapeamento de processos",
      "bpm",
      "business process",
    ],
  },
  {
    id: "Engenharia",
    termos: [
      "engenharia",
      "engineering",
      "ingenieria",
      "ingeniería",
      "engenheiro",
      "engenheira",
      "engineer",
      "ingeniero",
      "ingeniera",
      "engenharia industrial",
      "industrial engineering",
      "industrial engineer",
    ],
  },
  {
    id: "Manutenção / Confiabilidade",
    termos: [
      "manutencao",
      "manutenção",
      "maintenance",
      "mantenimiento",
      "confiabilidade",
      "reliability",
      "confiabilidad",
      "manutencao preditiva",
      "predictive maintenance",
      "asset management",
      "gestao de ativos",
      "engenharia de manutencao",
    ],
  },
  {
    id: "Logística / Supply chain",
    termos: [
      "logistica",
      "logística",
      "logistics",
      "supply chain",
      "cadeia de suprimentos",
      "suprimentos",
      "supply",
      "procurement",
      "compras",
      "abastecimiento",
      "cadena de suministro",
      "distribuicao",
      "distribution",
      "armazenagem",
      "warehouse",
      "transporte",
      "transportation",
      "inbound",
      "outbound",
    ],
  },
  {
    id: "Automação / Transformação digital",
    termos: [
      "automacao",
      "automação",
      "automation",
      "automatizacion",
      "transformacao digital",
      "digital transformation",
      "transformacion digital",
      "industria 4.0",
      "industry 4.0",
      "iiot",
      "digitalizacao",
      "digitalization",
      "rpa",
      "controle e automacao",
    ],
  },
  {
    id: "Simulação / Otimização",
    termos: [
      "simulacao",
      "simulação",
      "simulation",
      "simulacion",
      "otimizacao",
      "otimização",
      "optimization",
      "optimisation",
      "optimizacion",
      "pesquisa operacional",
      "operations research",
      "modelagem",
      "modeling",
      "modelling",
      "discrete event simulation",
      "gemeo digital",
      "digital twin",
    ],
  },
  {
    id: "Mineração",
    termos: [
      "mineracao",
      "mineração",
      "mining",
      "mineria",
      "minería",
      "mina",
      "minas",
      "beneficiamento",
      "processamento mineral",
      "mineral processing",
      "lavra",
      "geologia",
      "metalurgia",
      "metallurgy",
      "pelotizacao",
    ],
  },
  {
    id: "Portos / Ferrovias",
    termos: [
      "porto",
      "portos",
      "port",
      "ports",
      "portuario",
      "portuário",
      "terminal",
      "terminais",
      "ferrovia",
      "ferrovias",
      "railway",
      "rail",
      "ferroviario",
      "ferroviário",
      "intermodal",
      "movimentacao de cargas",
    ],
  },
  {
    id: "Indústria",
    termos: [
      "industria",
      "indústria",
      "industry",
      "industrial",
      "industrias",
      "siderurgia",
      "steel",
      "papel e celulose",
      "pulp and paper",
      "quimica",
      "química",
      "chemical",
      "petroquimica",
      "oil and gas",
      "alimentos",
      "food",
      "bebidas",
      "beverage",
      "farmaceutica",
      "pharmaceutical",
    ],
  },
  {
    id: "Qualidade",
    termos: [
      "qualidade",
      "quality",
      "calidad",
      "garantia da qualidade",
      "quality assurance",
      "controle de qualidade",
      "quality control",
      "sgq",
      "iso 9001",
    ],
  },
  // --- Exemplo de FILTRO LIVRE (não é preset SIMUL8) -----------------------
  // Existe para provar que o motor é genérico: qualquer serviço futuro ganha
  // expansão só acrescentando um grupo aqui, sem tocar na lógica.
  {
    id: "Recursos humanos",
    termos: [
      "rh",
      "recursos humanos",
      "human resources",
      "hr",
      "gestao de pessoas",
      "gestão de pessoas",
      "gestion humana",
      "gestión humana",
      "people",
      "people operations",
      "people and culture",
      "people & culture",
      "talent",
      "talento",
      "talent acquisition",
      "recrutamento",
      "recruiting",
      "desenvolvimento humano",
      "dho",
    ],
  },
  {
    id: "Financeiro",
    termos: [
      "financeiro",
      "finance",
      "financas",
      "finanças",
      "finanzas",
      "controladoria",
      "controlling",
      "controller",
      "fp&a",
      "tesouraria",
      "treasury",
      "custos",
      "costing",
    ],
  },
  {
    id: "Comercial / Vendas",
    termos: [
      "comercial",
      "vendas",
      "sales",
      "ventas",
      "business development",
      "desenvolvimento de negocios",
      "account executive",
      "key account",
      "pre vendas",
      "pre-sales",
      "inside sales",
    ],
  },
  {
    id: "Segurança / Meio ambiente",
    termos: [
      "seguranca do trabalho",
      "segurança do trabalho",
      "safety",
      "hse",
      "ehs",
      "sso",
      "ssma",
      "ssoma",
      "meio ambiente",
      "environment",
      "environmental",
      "sustentabilidade",
      "sustainability",
      "esg",
    ],
  },
];

/** Normalização compartilhada com o filtro: sem acento, minúscula, espaço único. */
function semNormalizar(texto) {
  return String(texto == null ? "" : texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9&.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** termo normalizado -> grupo. Construído uma vez. */
const SEM_INDICE = new Map();
for (const grupo of SEM_GRUPOS) {
  for (const t of grupo.termos) {
    const chave = semNormalizar(t);
    if (chave) SEM_INDICE.set(chave, grupo);
  }
}

/** Grupo a que um termo pertence, ou null quando desconhecido. */
function semGrupoDoTermo(termo) {
  return SEM_INDICE.get(semNormalizar(termo)) ?? null;
}

/**
 * Expande UM termo para todos os equivalentes conhecidos.
 *
 * Termo desconhecido devolve ele mesmo — nunca vira lista vazia, porque isso
 * faria o filtro do usuário deixar de funcionar em silêncio.
 */
function semExpandirTermo(termo) {
  const limpo = semNormalizar(termo);
  if (!limpo) return { termos: [], grupo: null, expandido: false };
  const grupo = SEM_INDICE.get(limpo);
  if (!grupo) return { termos: [limpo], grupo: null, expandido: false };
  return { termos: grupo.termos.map(semNormalizar), grupo: grupo.id, expandido: true };
}

/**
 * Expande uma LISTA de termos, deduplicando. Devolve também de onde cada
 * expansão veio, para a UI justificar por que um cargo entrou no filtro.
 */
function semExpandirLista(termos) {
  const saida = [];
  const vistos = new Set();
  const origens = [];
  for (const t of termos || []) {
    const r = semExpandirTermo(t);
    if (!r.termos.length) continue;
    origens.push({
      digitado: semNormalizar(t),
      grupo: r.grupo,
      expandido: r.expandido,
      total: r.termos.length,
    });
    for (const termo of r.termos) {
      if (vistos.has(termo)) continue;
      vistos.add(termo);
      saida.push(termo);
    }
  }
  return { termos: saida, origens };
}

/** Todos os ids de grupo — para o painel oferecer seleção por tema. */
function semListarGrupos() {
  return SEM_GRUPOS.map((g) => ({ id: g.id, total: g.termos.length }));
}

/**
 * PRESET SIMUL8 — os grupos que descrevem o público-alvo do SIMUL8.
 * Restaurável pelo painel; o usuário pode editar livremente depois.
 *
 * Definido por REFERÊNCIA a grupos, não por uma lista solta de palavras: quando
 * um grupo ganha um sinônimo novo, o preset ganha junto, sem edição em dois
 * lugares.
 */
const SEM_PRESET_SIMUL8_GRUPOS = [
  "Operações",
  "Produção",
  "Planejamento",
  "Projetos / PMO",
  "Melhoria contínua / Excelência operacional",
  "Processos",
  "Engenharia",
  "Manutenção / Confiabilidade",
  "Logística / Supply chain",
  "Automação / Transformação digital",
  "Simulação / Otimização",
  "Mineração",
  "Portos / Ferrovias",
  "Indústria",
  "Qualidade",
];

/** Termos do preset SIMUL8, já expandidos e deduplicados. */
function semTermosPresetSimul8() {
  const saida = [];
  const vistos = new Set();
  for (const id of SEM_PRESET_SIMUL8_GRUPOS) {
    const grupo = SEM_GRUPOS.find((g) => g.id === id);
    if (!grupo) continue;
    for (const t of grupo.termos) {
      const n = semNormalizar(t);
      if (n && !vistos.has(n)) {
        vistos.add(n);
        saida.push(n);
      }
    }
  }
  return saida;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SEM_GRUPOS,
    SEM_PRESET_SIMUL8_GRUPOS,
    semNormalizar,
    semGrupoDoTermo,
    semExpandirTermo,
    semExpandirLista,
    semListarGrupos,
    semTermosPresetSimul8,
  };
}
