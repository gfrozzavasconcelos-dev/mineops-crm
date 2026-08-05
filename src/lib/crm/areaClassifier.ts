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
    "gerente de projetos", "gestão de projetos", "gestao de projetos", "diretor de projetos",
    "diretora de projetos", "coordenador de projetos", "coordenadora de projetos",
    "engenheiro de projetos", "engenheira de projetos", "implantação", "implantacao",
    "planejamento de projetos", "controle de projetos", "escritório de projetos",
    "escritorio de projetos",
    // ES
    "gerente de proyectos", "gestión de proyectos", "gestion de proyectos",
    "director de proyectos", "directora de proyectos", "jefe de proyectos",
    "jefa de proyectos", "coordinador de proyectos", "coordinadora de proyectos",
    "ingeniero de proyectos", "ingeniera de proyectos", "control de proyectos",
    "oficina de proyectos",
    // EN
    "project manager", "project management", "project director", "head of projects",
    "project coordinator", "project engineer", "project controls", "program manager",
    "programme manager", "project controls manager",
    // termos gerais (isolados/compostos, sinal mais fraco)
    "pmo", "capex", "portfolio", "portfólio", "expansao", "expansão", "ramp-up", "rampup",
    "capital projects", "projeto", "proyecto", "project", "projects", "proyectos",
  ],
  Operações: [
    // PT
    "gerente operacional", "gerente de operações", "gerente de operacoes",
    "diretor de operações", "diretor de operacoes", "diretora de operações",
    "superintendente de operações", "superintendente de operacoes", "supervisor operacional",
    "supervisora operacional",
    // ES
    "gerente de operaciones", "director de operaciones", "directora de operaciones",
    "supervisor de operaciones", "supervisora de operaciones",
    // EN
    "operations manager", "chief operating officer", "production manager", "plant manager",
    // termos gerais
    "operações", "operacoes", "operação", "operacao", "operations", "operaciones",
    "produção", "producao", "producción", "produccion", "production", "mina", "minas",
    "mine", "mining", "planta", "plant", "beneficiamento", "processing", "coo",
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
    "manutenção", "manutencao", "confiabilidade", "logística", "logistica",
    "suprimentos", "cadeia de suprimentos", "serviços técnicos", "servicos tecnicos",
    // "supply" e "compras" isolados aparecem muito em cargo real brasileiro
    // ("Coordenador de Supply", "Coordenador de Compras") e caíam em "Outro",
    // mesmo com "suprimentos"/"supply chain"/"procurement" já na lista.
    "compras", "supply",
    // ES
    "mantenimiento", "confiabilidad", "logística de", "abastecimiento",
    "cadena de suministro", "servicios técnicos", "servicios tecnicos",
    // EN
    "maintenance", "reliability", "logistics", "supply chain", "procurement",
    "technical services",
  ],
  Planejamento: [
    // PT
    "planejamento estratégico", "planejamento estrategico", "planejamento operacional",
    "planejamento integrado",
    // ES
    "planificación estratégica", "planificacion estrategica", "planificación operacional",
    "planificacion operacional", "planeamiento estratégico", "planeamiento estrategico",
    // EN
    "strategic planning", "operational planning", "business planning", "integrated planning",
    "capacity planning", "demand planning",
    // termos gerais
    "planejamento", "planificación", "planificacion", "planeamiento", "planning", "planner",
    "s&op", "sop", "pcp", "programação", "programacao", "scheduling", "forecast",
  ],
  Engenharia: [
    // PT
    "engenharia industrial", "engenharia de processos", "engenharia mecânica",
    "engenharia mecanica", "engenharia elétrica", "engenharia eletrica",
    // ES
    "ingeniería industrial", "ingenieria industrial", "ingeniería de procesos",
    "ingenieria de procesos",
    // EN
    "process engineer", "mechanical engineer", "electrical engineer", "industrial engineer",
    // termos gerais
    "engenharia", "ingeniería", "ingenieria", "engineering", "engenheiro", "engenheira",
    "ingeniero", "ingeniera", "engineer", "geotecnia", "geologia", "metalurgia",
    "metallurgical", "metallurgy", "mecânica", "mecanica", "elétrica", "eletrica", "civil",
  ],
  "TI/Inovação": [
    // PT
    "tecnologia da informação", "tecnologia da informacao", "transformação digital",
    "transformacao digital",
    // ES
    "tecnología de la información", "tecnologia de la informacion", "transformación digital",
    "transformacion digital",
    // EN
    "information technology", "it manager", "digital transformation",
    // termos gerais
    "ti", "it", "tecnologia", "tecnología", "technology", "inovação", "inovacao",
    "innovación", "innovacion", "innovation", "dados",
    "datos", "data", "analytics", "sistemas", "systems", "software", "informática",
    "informatica", "bi", "erp", "sap", "inteligência artificial", "inteligencia artificial",
    "artificial intelligence", "automação", "automacao", "automatización", "automatizacion",
    "automation", "cibersegurança", "ciberseguranca", "ciberseguridad", "cybersecurity",
  ],
  "Melhoria Contínua/Excelência Operacional": [
    // PT
    "melhoria contínua", "melhoria continua", "excelência operacional",
    "excelencia operacional", "processos de melhoria",
    // ES
    "mejora continua", "excelencia operativa",
    // EN
    "continuous improvement", "operational excellence", "business excellence",
    "process improvement",
    // termos gerais
    "lean", "six sigma", "kaizen", "produtividade", "productividad", "productivity",
    "otimização", "otimizacao", "optimización", "optimizacion", "optimization",
    "eficiência operacional", "eficiencia operacional", "efficiency", "qualidade", "quality",
    "processos", "procesos",
    // "performance operacional" é listada como ALTA prioridade em
    // crm-negocio.md e não existia em nenhum dicionário (caía em "Outro").
    // Vai para Melhoria Contínua, não Operações, pela mesma regra explícita que
    // manda "Operational Excellence" sempre cair aqui (ver nota no topo).
    "performance operacional", "performance operativa", "operational performance",
  ],
  // "Outro" nunca é encontrado por termo — é o resultado quando nenhuma área
  // acima bateu com segurança (ver inferirAreaPorCargo). Precisa constar aqui
  // com lista vazia para o Record<AreaOficial, string[]> ficar completo.
  Outro: [],
};

function pesoPorTamanho(termo: string): number {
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
  alternatives: AreaOficial[];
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

  const pontuacoes = AREAS
    .filter((area) => melhorPorArea.has(area))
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
    .map((p) => p.area);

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
  return [r.area, ...r.alternatives.filter((a) => a !== r.area && a !== "Outro")];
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
