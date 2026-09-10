// ---------------------------------------------------------------------------
// Classificador multilíngue de área profissional (PT/ES/EN), por cargo/
// headline/função/departamento. Fonte única de área: AREAS em constants.ts —
// este arquivo nunca declara uma área fora dessa lista.
//
// Motivação (achado real): "Gerente de Proyectos" não batia em nenhum termo
// do dicionário anterior (só tinha "projeto"/"project", nunca "proyecto"),
// caindo no fallback para "Operações" — uma classificação errada, silenciosa,
// que também afetava o filtro da coluna Cargo/Área (que já dependia
// corretamente de `contatos.area`, mas a área persistida estava errada).
//
// Determinístico, 100% local, sem chamada externa — pesos e dicionário são
// module-level consts, calculados uma única vez no import do módulo, nunca
// recriados por chamada (auditoria de performance, Seção 15 do pedido).
// ---------------------------------------------------------------------------
import { AREAS, type AreaOficial } from "./constants";

export function normalizarTextoProfissional(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // remove acentos/diacríticos p/ comparação
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s&/-]/gu, " ") // remove pontuação irrelevante, preserva & / -
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Dicionário — termos em PT/ES/EN por área oficial. Peso de cada termo vem do
// número de palavras (expressão completa > composta > isolada, Seção 4 do
// pedido): 3+ palavras = 0.95, 2 palavras = 0.75, 1 palavra = 0.5. Não é uma
// lista fechada (Seção 5: "não limitar o dicionário a esta lista") — pode
// crescer com novos termos reais encontrados na base, sem mudar a lógica.
//
// "operational excellence"/"excelência operacional"/"excelencia operacional"
// só existem no dicionário de MELHORIA_CONTINUA, de propósito — nunca em
// OPERACOES — para nunca competir com Melhoria Contínua nesse termo (regra
// explícita da Seção 6: "Operational Excellence Manager" deve SEMPRE cair em
// Melhoria Contínua, nunca em Operações).
// ---------------------------------------------------------------------------
const DICIONARIO: Record<AreaOficial, string[]> = {
  Projetos: [
    // PT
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
    // ES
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
    // EN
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
    // Auditoria de 2026-08-13 (Seção 2/6 do pedido — expressão específica com
    // precedência sobre termo genérico): "Project Engineering Manager" já
    // resolvia Projetos hoje (via "project engineer" + "project"), mas com
    // confiança apenas média — a âncora de 3 palavras garante alta confiança
    // direto, sem depender da soma de sinais parciais.
    "project engineering manager",
    "program management",
    "portfolio management",
    "capex projects",
    // termos gerais (isolados/compostos, sinal mais fraco)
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
  Operações: [
    // PT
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
    // ES
    "gerente de operaciones",
    "director de operaciones",
    "directora de operaciones",
    "supervisor de operaciones",
    "supervisora de operaciones",
    // EN
    "operations manager",
    "chief operating officer",
    "production manager",
    "plant manager",
    // termos gerais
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
    // MANUTENÇÃO / CONFIABILIDADE / LOGÍSTICA / SERVIÇOS TÉCNICOS — lacuna real
    // corrigida em 2026-08-03. `docs/claude/crm-negocio.md` lista estes temas
    // explicitamente como ALTA prioridade ("manutenção, [...] serviços
    // técnicos, [...] confiabilidade, [...] logística, supply chain"), mas
    // nenhum deles existia no dicionário: "Gerente de Manutenção" caía em
    // fallback -> área "Outro" -> prioridade "Média", rebaixando justamente um
    // perfil-alvo central de SIMUL8. Não existe área oficial própria para
    // manutenção/logística (ver AREAS em constants.ts), então o destino
    // correto na taxonomia vigente é Operações.
    // PT
    "manutenção",
    "manutencao",
    "confiabilidade",
    "logística",
    "logistica",
    "serviços técnicos",
    "servicos tecnicos",
    // MIGRADO EM 2026-09-05: "suprimentos", "cadeia de suprimentos", "compras"
    // e "supply" saíram daqui para a área própria Procurement/Suprimentos.
    // Logística/manutenção/confiabilidade PERMANECEM em Operações — a
    // taxonomia continua sem área própria para elas, e "Logística" isolada num
    // headline não caracteriza função de compras.
    // Âncoras compostas de logística: o CARGO PRINCIPAL pesa mais que um termo
    // solto no fim do headline ("Coordenador de Logística e Operações |
    // Supply Chain" é função de operação/logística, não de compras).
    "coordenador de logística",
    "coordenador de logistica",
    "coordenadora de logística",
    "coordenadora de logistica",
    "gerente de logística",
    "gerente de logistica",
    "logística e operações",
    "logistica e operacoes",
    "logistics and operations",
    "gerente de produção",
    "gerente de producao",
    "coordenador de manutenção",
    "coordenador de manutencao",
    "coordenadora de manutenção",
    "coordenadora de manutencao",
    // ES
    "mantenimiento",
    "confiabilidad",
    "logística de",
    "servicios técnicos",
    "servicios tecnicos",
    // EN
    "maintenance",
    "reliability",
    "logistics",
    "technical services",
    // Auditoria de 2026-08-13 (Seção 4 do pedido — Operações/Produção e Supply
    // Chain/Logística, que a taxonomia oficial não separa em área própria e
    // por isso convergem para Operações, já era a convenção deste dicionário
    // antes desta tarefa). "operational"/"operations" isolados já existiam
    // (linha abaixo); faltavam as expressões compostas mais específicas.
    "operational",
    "manufacturing",
    "mine operations",
    "industrial operations",
    "reliability engineering",
    "reliability engineer",
    "asset management",
    "asset integrity",
    "maintenance planning",
    "distribution",
    "transportation",
    "warehousing",
    "head of operations",
    "maintenance coordinator",
    "maintenance manager",
    // Âncoras compostas de operação de mina/planta: garantem que um título
    // como "Superintendent of Mine Operations" vença mesmo quando o texto
    // também cita compras (peso por nº de palavras — ver pesoPorTamanho).
    "superintendent of mine operations",
    "mine operations manager",
    "mine operations supervisor",
    "open pit operations",
    "operations supervisor",
    "superintendente de operações",
    "superintendente de operacoes",
  ],
  // -------------------------------------------------------------------------
  // PROCUREMENT/SUPRIMENTOS (área criada em 2026-09-05)
  //
  // Antes desta área, todos estes termos viviam em Operações por falta de
  // destino próprio, o que concentrava artificialmente perfis de compras lá.
  //
  // Critério de conflito: o peso vem do nº de palavras do termo
  // (`pesoPorTamanho`), então âncoras compostas ("gerente de suprimentos",
  // "strategic sourcing manager") vencem termos isolados que apareçam de
  // passagem num headline. Por isso NÃO entram aqui palavras ambíguas soltas:
  //   - "contratos" sozinho (pode ser jurídico/contratual, não compras) —
  //     só entra composto com compras/suprimentos/procurement;
  //   - "materiais" sozinho (colide com "engenharia de materiais") —
  //     só como "gestão/administração de materiais";
  //   - "logística" NÃO entra: permanece em Operações.
  // "supply chain"/"cadeia de suprimentos" entram, mas como termo de 2-3
  // palavras: um título majoritariamente operacional que apenas cite supply
  // chain continua vencendo por acúmulo de sinais de Operações.
  // -------------------------------------------------------------------------
  "Procurement/Suprimentos": [
    // PT — âncoras compostas (sinal forte)
    "gerente de suprimentos",
    "gerente de compras",
    "coordenador de suprimentos",
    "coordenadora de suprimentos",
    "coordenador de compras",
    "coordenadora de compras",
    "diretor de suprimentos",
    "diretora de suprimentos",
    "supervisor de compras",
    "analista de suprimentos",
    "analista de compras",
    "especialista em compras",
    "compras e contratos",
    "contratos e compras",
    "suprimentos e contratos",
    // Variantes SEM preposição — padrão real de título brasileiro
    // ("Coordenador Suprimentos CAPEX"). Sem elas, "suprimentos" (1 palavra)
    // empatava com "capex" (1 palavra, de Projetos) e o desempate pela ordem
    // de AREAS mandava o contato para Projetos.
    "coordenador suprimentos",
    "coordenadora suprimentos",
    "gerente suprimentos",
    "analista suprimentos",
    "supervisor suprimentos",
    "coordenador compras",
    "gerente compras",
    "analista compras",
    "gestão de fornecedores",
    "gestao de fornecedores",
    "desenvolvimento de fornecedores",
    "gestão de materiais",
    "gestao de materiais",
    "administração de materiais",
    "administracao de materiais",
    "cadeia de suprimentos",
    "sourcing estratégico",
    "sourcing estrategico",
    // PT — termos gerais
    "suprimentos",
    "compras",
    "comprador",
    "compradora",
    "aquisição",
    "aquisicao",
    "aquisições",
    "aquisicoes",
    // ES
    "jefe de abastecimiento",
    "jefe de adquisiciones",
    "jefa de adquisiciones",
    "gerente de abastecimiento",
    "gestión de proveedores",
    "gestion de proveedores",
    "cadena de suministro",
    "abastecimiento",
    "adquisiciones",
    "aprovisionamiento",
    "suministros",
    // EN — âncoras compostas
    "strategic sourcing manager",
    "strategic sourcing",
    "procurement manager",
    "procurement specialist",
    "procurement director",
    "purchasing manager",
    "category manager",
    "category management",
    "senior buyer",
    "strategic buyer",
    "supply management",
    "supplier management",
    "supplier development",
    "materials management",
    "contracts & procurement",
    "procurement & contracts",
    "contracts and procurement",
    "supply chain manager",
    "head of procurement",
    // EN — termos gerais
    "procurement",
    "purchasing",
    "sourcing",
    "buyer",
    "supply chain",
    "supply",
    "scm",
  ],
  Planejamento: [
    // PT
    "planejamento estratégico",
    "planejamento estrategico",
    "planejamento operacional",
    "planejamento integrado",
    // ES
    "planificación estratégica",
    "planificacion estrategica",
    "planificación operacional",
    "planificacion operacional",
    "planeamiento estratégico",
    "planeamiento estrategico",
    // EN
    "strategic planning",
    "operational planning",
    "business planning",
    "integrated planning",
    "capacity planning",
    "demand planning",
    // Auditoria de 2026-08-13 (Seção 4 — Planejamento/S&OP/Supply Chain
    // Planning): "production planning"/"operations planning" faltavam como
    // expressão composta (só "planning"/"produção" isolados existiam, sinal
    // fraco); "sales & operations planning" é a expansão completa de S&OP.
    "production planning",
    "operations planning",
    "sales & operations planning",
    "supply planning",
    // termos gerais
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
    // PT
    "engenharia industrial",
    "engenharia de processos",
    "engenharia mecânica",
    "engenharia mecanica",
    "engenharia elétrica",
    "engenharia eletrica",
    "engenheiro de processos",
    "engenheira de processos",
    "diretor de engenharia",
    "diretora de engenharia",
    // ES
    "ingeniería industrial",
    "ingenieria industrial",
    "ingeniería de procesos",
    "ingenieria de procesos",
    // EN
    "process engineer",
    "mechanical engineer",
    "electrical engineer",
    "industrial engineer",
    // Auditoria de 2026-08-13 (Seção 2/4 — expressões compostas de engenharia
    // em inglês que só existiam como "engineer", nunca como "engineering"):
    // "Industrial/Mechanical/Electrical/Civil Engineering" e "Production
    // Engineering" caíam só no termo genérico "engineering" (peso fraco).
    // "Automation Engineering"/"Automation Engineer" precisam ter precedência
    // sobre "automação"/"automation" (TI/Inovação) quando o cargo é
    // explicitamente de engenharia — expressão composta > termo genérico
    // (Seção 6), sem remover "automação" de TI/Inovação (convergência válida
    // quando não há qualificador de engenharia).
    "industrial engineering",
    "mechanical engineering",
    "electrical engineering",
    "civil engineering",
    "automation engineering",
    "automation engineer",
    "production engineering",
    // "Manufacturing Engineer(ing)" — sem esta âncora, "manufacturing" (peso
    // 0,5, Operações) e "engineer" isolado (peso 0,5, Engenharia) empatavam, e
    // o empate ia pra Operações só por ordem de iteração (achado real do
    // primeiro teste de paridade rodado nesta tarefa). "Manufacturing
    // Engineering" é disciplina de engenharia reconhecida, mesmo destino de
    // Process/Industrial Engineer.
    "manufacturing engineer",
    "manufacturing engineering",
    "metallurgy manager",
    "gerente de metalurgia",
    // termos gerais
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
  "TI/Inovação": [
    // PT
    "tecnologia da informação",
    "tecnologia da informacao",
    "transformação digital",
    "transformacao digital",
    // ES
    "tecnología de la información",
    "tecnologia de la informacion",
    "transformación digital",
    "transformacion digital",
    // EN
    "information technology",
    "it manager",
    "digital transformation",
    // termos gerais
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
    // PT
    "melhoria contínua",
    "melhoria continua",
    "excelência operacional",
    "excelencia operacional",
    "processos de melhoria",
    "especialista em melhoria contínua",
    "especialista em melhoria continua",
    // ES
    "mejora continua",
    "excelencia operativa",
    "especialista en mejora continua",
    // EN
    "continuous improvement",
    "operational excellence",
    "business excellence",
    "process improvement",
    // Auditoria de 2026-08-13 — achado central do pedido: "Lean Six Sigma"
    // como EXPRESSÃO ÚNICA de 3 palavras (peso 0,95) em vez de só "lean"
    // (0,5) + "six sigma" (0,75) separados — é isso que leva
    // "Manager, Operational Excellence & Lean Six Sigma" de confiança média
    // para alta (Seção 6 do pedido, exemplo literal). "Black Belt"/"Master
    // Black Belt" são certificações Six Sigma — sinal de área tão forte
    // quanto de senioridade (ver classify.ts). "Lean Manufacturing" fica
    // aqui (não em Operações) por decisão explícita do pedido, que lista o
    // termo dentro da seção de Melhoria Contínua/Excelência Operacional.
    "lean six sigma",
    "lean manufacturing",
    "black belt",
    "master black belt",
    "lss",
    // termos gerais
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
    // "performance operacional" é listada como ALTA prioridade em
    // crm-negocio.md e não existia em nenhum dicionário (caía em "Outro").
    // Vai para Melhoria Contínua, não Operações, pela mesma regra explícita que
    // manda "Operational Excellence" sempre cair aqui (ver nota no topo).
    "performance operacional",
    "performance operativa",
    "operational performance",
  ],
  // "Outro" nunca é encontrado por termo — é o resultado quando nenhuma área
  // acima bateu com segurança (ver inferirAreaPorCargo). Precisa constar aqui
  // com lista vazia para o Record<AreaOficial, string[]> ficar completo.
  Outro: [],
};

/**
 * Pesos manuais para SIGLAS curtas mas INEQUÍVOCAS no domínio profissional
 * deste CRM — `pesoPorTamanho` mediria "1 palavra" (peso 0,5), mas PMO/S&OP/
 * LSS/SCM/CAPEX/PCP são tão específicas quanto uma expressão composta de 2
 * palavras (Seção 5/6 do pedido de 2026-08-13: a especificidade vem do
 * VOCABULÁRIO, não da contagem de palavras). Siglas GENUINAMENTE ambíguas
 * (ex.: "CI", "OPEX" isolado — pode ser Operational Expenditure financeiro
 * OU Operational Excellence) ficam de propósito FORA desta lista e fora do
 * dicionário: nunca entram como termo de match algum (Seção 5: "não faça
 * classificação forte apenas pela sigla" — aqui a decisão mais segura é nem
 * tentar, e deixar a forma completa, já presente no dicionário, decidir).
 */
export const PESO_SIGLA_FORTE: Record<string, number> = {
  pmo: 0.75,
  "s&op": 0.75,
  sop: 0.75,
  lss: 0.75,
  scm: 0.75,
  capex: 0.75,
  pcp: 0.75,
};

function pesoPorTamanho(termo: string): number {
  const chave = termo.trim().toLowerCase();
  if (chave in PESO_SIGLA_FORTE) return PESO_SIGLA_FORTE[chave];
  const palavras = termo.trim().split(/\s+/).length;
  if (palavras >= 3) return 0.95;
  if (palavras === 2) return 0.75;
  return 0.5;
}

/** Mesmo critério já usado em classify.ts: termo curto/isolado exige borda de palavra; termo composto/longo aceita substring direta. */
function termoAparece(textoNormalizado: string, termo: string): boolean {
  if (termo.includes(" ") || termo.length > 4) return textoNormalizado.includes(termo);
  const escaped = termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(textoNormalizado);
}

// Termos pré-normalizados uma única vez no carregamento do módulo — nunca
// recalculados por chamada de inferirAreaContato/classificarAreaContato.
const DICIONARIO_NORMALIZADO: Record<AreaOficial, { termo: string; peso: number }[]> =
  Object.fromEntries(
    AREAS.map((area) => [
      area,
      DICIONARIO[area].map((termo) => ({
        termo: normalizarTextoProfissional(termo),
        peso: pesoPorTamanho(termo),
      })),
    ]),
  ) as Record<AreaOficial, { termo: string; peso: number }[]>;

export type CampoEntrada = "cargo" | "headline" | "funcao" | "departamento";
const PESO_CAMPO: Record<CampoEntrada, number> = {
  cargo: 1,
  headline: 0.9,
  funcao: 0.85,
  departamento: 0.8,
};

export type ResultadoInferenciaArea = {
  area: AreaOficial | null;
  confidence: number;
  source: CampoEntrada | null;
  matchedTerms: string[];
  // Carrega a confiança de cada alternativa (achado de auditoria: antes só
  // expunha o nome da área, o que tornava a checagem de "ambiguidade" em
  // explicarClassificacaoCargo.ts uma tautologia — nunca dava para comparar a
  // confiança da alternativa contra a da vencedora sem esse número).
  alternatives: { area: AreaOficial; confidence: number }[];
};

export type NivelConfianca = "alta" | "media" | "baixa";
export function nivelConfianca(confidence: number): NivelConfianca {
  if (confidence >= 0.85) return "alta";
  if (confidence >= 0.6) return "media";
  return "baixa";
}

const PISO_ALTERNATIVA = 0.45;
const BONUS_POR_MATCH_EXTRA = 0.03;
const BONUS_MAXIMO = 0.1;

/**
 * Classificador central de área — multilíngue (PT/ES/EN), determinístico,
 * sem chamada externa. Nunca "inventa" área: se nenhum termo do dicionário
 * aparecer em nenhum campo, devolve `area: null, confidence: 0` — quem chama
 * decide o que fazer (Seção 7: alta preenche, média sugere, baixa não altera).
 */
export function inferirAreaContato(input: {
  cargo?: string | null;
  headline?: string | null;
  funcao?: string | null;
  departamento?: string | null;
}): ResultadoInferenciaArea {
  type Melhor = { score: number; termo: string; campo: CampoEntrada };
  const melhorPorArea = new Map<AreaOficial, Melhor>();
  const matchesPorArea = new Map<AreaOficial, Set<string>>();

  const campos: [CampoEntrada, string | null | undefined][] = [
    ["cargo", input.cargo],
    ["headline", input.headline],
    ["funcao", input.funcao],
    ["departamento", input.departamento],
  ];

  for (const [campo, valor] of campos) {
    if (!valor) continue;
    const textoNormalizado = normalizarTextoProfissional(valor);
    if (!textoNormalizado) continue;

    for (const area of AREAS) {
      for (const { termo, peso } of DICIONARIO_NORMALIZADO[area]) {
        if (!termoAparece(textoNormalizado, termo)) continue;
        const score = peso * PESO_CAMPO[campo];

        const matches = matchesPorArea.get(area) ?? new Set<string>();
        matches.add(termo);
        matchesPorArea.set(area, matches);

        const atual = melhorPorArea.get(area);
        if (!atual || score > atual.score) {
          melhorPorArea.set(area, { score, termo, campo });
        }
      }
    }
  }

  if (melhorPorArea.size === 0) {
    return { area: null, confidence: 0, source: null, matchedTerms: [], alternatives: [] };
  }

  const pontuacoes = AREAS.filter((area) => melhorPorArea.has(area))
    .map((area) => {
      const melhor = melhorPorArea.get(area)!;
      const totalMatches = matchesPorArea.get(area)!.size;
      const bonus = Math.min(BONUS_MAXIMO, (totalMatches - 1) * BONUS_POR_MATCH_EXTRA);
      return { area, confidence: Math.min(1, melhor.score + bonus), melhor };
    })
    .sort((a, b) => b.confidence - a.confidence);

  const vencedor = pontuacoes[0];
  const alternatives = pontuacoes
    .slice(1)
    .filter((p) => p.confidence >= PISO_ALTERNATIVA)
    .map((p) => ({ area: p.area, confidence: Math.round(p.confidence * 100) / 100 }));

  return {
    area: vencedor.area,
    confidence: Math.round(vencedor.confidence * 100) / 100,
    source: vencedor.melhor.campo,
    matchedTerms: Array.from(matchesPorArea.get(vencedor.area)!),
    alternatives,
  };
}

/**
 * Função central pedida pelo negócio: classifica a área profissional a
 * partir SOMENTE do cargo (PT/ES/EN), determinística, sem chamada externa.
 * Nunca retorna null — quando nenhum termo do dicionário aparece no cargo,
 * devolve "Outro" (nunca inventa uma das 6 áreas reais sem indício).
 *
 * `contatos.area` deve ser sempre o resultado desta função quando o cargo
 * está presente — usada na criação, na edição de cargo, na importação, pela
 * extensão do LinkedIn e pelo backfill (decisão do negócio: cargo é a fonte
 * única da área, sobrescrevendo inclusive área já preenchida manualmente).
 */
export function inferirAreaPorCargo(cargo: string | null | undefined): AreaOficial {
  if (!cargo) return "Outro";
  return inferirAreaContato({ cargo }).area ?? "Outro";
}

// ---------------------------------------------------------------------------
// ÁREAS CUMULATIVAS
//
// Um contato pode pertencer a VÁRIAS áreas ao mesmo tempo ("Gerente de
// Planejamento e Projetos" → Planejamento + Projetos). A informação já era
// calculada por inferirAreaContato (campo `alternatives`) e simplesmente
// descartada por inferirAreaPorCargo, que devolve só a vencedora.
//
// SEM ALTERAÇÃO NO SUPABASE. Nada aqui exige coluna nova: o conjunto efetivo é
// derivado de `contatos.area` (já existente) + `contatos.cargo` (já existente).
//
// PRESERVAÇÃO DO AJUSTE MANUAL (decisão D4): a área ARMAZENADA entra SEMPRE no
// conjunto efetivo, mesmo que o classificador não a inferisse do cargo. É isso
// que garante que uma escolha manual nunca é apagada por reclassificação — sem
// precisar de uma coluna `areas_manuais`. Por isso ela vem primeiro: é a
// principal.
// ---------------------------------------------------------------------------

/**
 * Todas as áreas que o CARGO sustenta, da mais forte para a mais fraca.
 * Lista vazia quando nenhum termo do dicionário aparece — nunca devolve "Outro"
 * como se fosse um resultado positivo.
 */
export function inferirAreasPorCargo(cargo: string | null | undefined): AreaOficial[] {
  if (!cargo) return [];
  const r = inferirAreaContato({ cargo });
  if (!r.area) return [];
  return [
    r.area,
    ...r.alternatives.map((a) => a.area).filter((a) => a !== r.area && a !== "Outro"),
  ];
}

/**
 * Conjunto EFETIVO de áreas de um contato = área armazenada (principal, pode ser
 * manual) ∪ áreas inferidas do cargo. Sem duplicatas, ordem estável:
 * principal primeiro.
 *
 * "Outro" só aparece quando é a única coisa que se sabe — nunca junto de uma
 * área real, porque "Outro" significa exatamente "nenhuma área identificada".
 */
export function areasEfetivasContato(contato: {
  area?: string | null;
  cargo?: string | null;
}): AreaOficial[] {
  const efetivas: AreaOficial[] = [];
  const adicionar = (a: string | null | undefined) => {
    if (!a) return;
    if (!(AREAS as readonly string[]).includes(a)) return;
    const area = a as AreaOficial;
    if (!efetivas.includes(area)) efetivas.push(area);
  };

  adicionar(contato.area);
  for (const a of inferirAreasPorCargo(contato.cargo)) adicionar(a);

  const reais = efetivas.filter((a) => a !== "Outro");
  return reais.length ? reais : efetivas;
}

/**
 * Filtro por área com semântica explícita, para nunca contar um contato duas
 * vezes: `qualquer` = interseção não vazia; `todas` = contém todas as
 * selecionadas. Seleção vazia não filtra nada.
 */
export function contatoTemArea(
  contato: { area?: string | null; cargo?: string | null },
  selecionadas: readonly string[],
  modo: "qualquer" | "todas" = "qualquer",
): boolean {
  if (!selecionadas.length) return true;
  const efetivas = areasEfetivasContato(contato);
  return modo === "todas"
    ? selecionadas.every((s) => (efetivas as readonly string[]).includes(s))
    : selecionadas.some((s) => (efetivas as readonly string[]).includes(s));
}

/**
 * Distribuição por área SEM dupla contagem do total: devolve a contagem por
 * área (que naturalmente soma MAIS que o total, porque um contato aparece em
 * várias) e, separadamente, o total de contatos DISTINTOS. Quem exibe deve
 * mostrar os dois — sem isso a soma das barras parece um erro.
 */
type ContatoParaDistribuicao = { id: string; area?: string | null; cargo?: string | null };

export function distribuicaoPorArea<T extends ContatoParaDistribuicao>(
  contatos: T[],
): { porArea: Record<string, number>; totalDistinto: number; somaDasAreas: number } {
  const porArea: Record<string, number> = {};
  const ids = new Set<string>();
  for (const c of contatos) {
    ids.add(c.id);
    for (const a of areasEfetivasContato(c)) porArea[a] = (porArea[a] ?? 0) + 1;
  }
  const somaDasAreas = Object.values(porArea).reduce((s, n) => s + n, 0);
  return { porArea, totalDistinto: ids.size, somaDasAreas };
}

/**
 * Termos "achatados" do mesmo dicionário — usado pelo bloco sincronizado da
 * extensão do LinkedIn (scripts/syncAreaClassifier.ts) para nunca manter um
 * dicionário paralelo divergente. Não usado por classify.ts (que delega
 * direto a inferirAreaPorCargo).
 */
export function termosPorArea(area: AreaOficial): string[] {
  return DICIONARIO[area];
}

/** Todas as áreas reais (exclui "Outro", que não tem termos e não é resultado direto de um match). */
export function areasClassificaveis(): Exclude<AreaOficial, "Outro">[] {
  return AREAS.filter((a): a is Exclude<AreaOficial, "Outro"> => a !== "Outro");
}
