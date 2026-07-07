import type { AreaOficial } from "@/lib/crm/classify";

export type Idioma = "Português" | "Espanhol" | "Inglês";

export type MensagensSugeridas = {
  idioma: Idioma;
  mensagemConexao: string;
  mensagemPrimeiroContato: string;
};

const PT_KEYWORDS = ["pt", "pt-br", "portugues", "brasil", "brazil"];
const ES_KEYWORDS = [
  "es", "espanhol", "espanol", "spanish", "hispano",
  "chile", "peru", "mexico", "colombia", "argentina", "venezuela",
  "equador", "ecuador", "bolivia", "paraguai", "paraguay", "uruguai", "uruguay",
  "espanha", "espana", "spain", "guatemala", "honduras", "el salvador",
  "nicaragua", "costa rica", "panama", "republica dominicana", "dominican republic", "cuba",
];
const EN_KEYWORDS = [
  "en", "english", "ingles",
  "usa", "united states", "estados unidos", "canada", "uk", "united kingdom",
  "reino unido", "australia", "nova zelandia", "new zealand", "irlanda", "ireland",
];

function normalizeText(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

function keywordMatches(texto: string, keyword: string): boolean {
  if (keyword.includes(" ") || keyword.includes("-") || keyword.length > 4) return texto.includes(keyword);
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(texto);
}

function containsAny(texto: string, keywords: string[]): boolean {
  return keywords.some((k) => keywordMatches(texto, k));
}

function matchIdioma(textoBruto: string): Idioma | null {
  const texto = normalizeText(textoBruto);
  if (!texto) return null;
  if (containsAny(texto, PT_KEYWORDS)) return "Português";
  if (containsAny(texto, ES_KEYWORDS)) return "Espanhol";
  if (containsAny(texto, EN_KEYWORDS)) return "Inglês";
  return null;
}

/**
 * Resolve o idioma da abordagem: usa o campo "idioma" do contato quando reconhecido,
 * senão infere pelo país, senão usa Português como padrão (ver ESCOPO 4 da tarefa).
 */
export function resolverIdioma(idiomaCampo?: string | null, pais?: string | null): Idioma {
  const porIdioma = idiomaCampo ? matchIdioma(idiomaCampo) : null;
  if (porIdioma) return porIdioma;
  const porPais = pais ? matchIdioma(pais) : null;
  if (porPais) return porPais;
  return "Português";
}

const AREA_CONTEXTO: Record<Idioma, Record<AreaOficial, string>> = {
  Português: {
    "Operações": "operações",
    "Planejamento": "planejamento operacional",
    "Engenharia": "engenharia",
    "Projetos": "projetos e CAPEX",
    "TI/Inovação": "tecnologia, dados e inovação",
    "Melhoria Contínua/Excelência Operacional": "melhoria contínua e excelência operacional",
  },
  Espanhol: {
    "Operações": "operaciones",
    "Planejamento": "planificación operacional",
    "Engenharia": "ingeniería",
    "Projetos": "proyectos y CAPEX",
    "TI/Inovação": "tecnología, datos e innovación",
    "Melhoria Contínua/Excelência Operacional": "mejora continua y excelencia operacional",
  },
  Inglês: {
    "Operações": "operations",
    "Planejamento": "operational planning",
    "Engenharia": "engineering",
    "Projetos": "projects and CAPEX",
    "TI/Inovação": "technology, data and innovation",
    "Melhoria Contínua/Excelência Operacional": "continuous improvement and operational excellence",
  },
};

const AREA_VAZIA: Record<Idioma, string> = {
  Português: "operações",
  Espanhol: "operaciones",
  Inglês: "operations",
};

function contextoArea(idioma: Idioma, area?: string | null): string {
  if (area && area in AREA_CONTEXTO[idioma]) return AREA_CONTEXTO[idioma][area as AreaOficial];
  return AREA_VAZIA[idioma];
}

function primeiroNome(nome?: string | null): string {
  return (nome ?? "").trim().split(/\s+/)[0] || "";
}

const SAUDACAO_COM_NOME: Record<Idioma, (nome: string) => string> = {
  Português: (nome) => `Olá, ${nome}!`,
  Espanhol: (nome) => `Hola, ${nome}!`,
  Inglês: (nome) => `Hi ${nome},`,
};

const SAUDACAO_SEM_NOME: Record<Idioma, string> = {
  Português: "Olá!",
  Espanhol: "Hola!",
  Inglês: "Hi,",
};

const CONEXAO_CORPO: Record<Idioma, (area: string) => string> = {
  Português: (area) => `Vi sua atuação em gestão de ${area} e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?`,
  Espanhol: (area) => `Vi tu trayectoria en gestión de ${area}. Represento a EC Projetos, partner oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?`,
  Inglês: (area) => `I saw your work in ${area} management and wanted to connect. I represent EC Projetos, SIMUL8’s official partner in Latin America. SIMUL8, a Minitab simulation software, helps identify bottlenecks, test scenarios and support better decisions. Can we connect?`,
};

const MENSAGEM_PRIMEIRO_CONTATO: Record<Idioma, string> = {
  Português: "Obrigado por aceitar a conexão! Na EC Projetos, usamos o SIMUL8 para desenvolver simulações operacionais que ajudam empresas de diversos segmentos, inclusive mineração, a avaliar capacidade e apoiar decisões na implantação de projetos, expansão e dimensionamento de recursos. Você tem interesse em agendar uma reunião para que eu possa apresentar o software e sua aplicação ao seu negócio?",
  Espanhol: "¡Gracias por aceptar la conexión! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operacionales que ayudan a empresas de diversos sectores, incluida la minería, a evaluar capacidad y apoyar la toma de decisiones en la implantación de proyectos, procesos de expansión y dimensionamiento de recursos. Me gustaría saber si tendría interés en agendar una reunión para que pueda presentarle el software y mostrarle sus posibles aplicaciones en su negocio.",
  Inglês: "Thank you for accepting the connection! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies across different sectors, including mining, assess capacity and support decision-making for project implementation, expansion, and resource sizing. Would you be interested in scheduling a meeting so I can present the software and its application to your business?",
};

/**
 * Gera as mensagens sugeridas (pedido de conexão e primeiro contato pós-aceite)
 * para um contato, adaptando nome, área e idioma. Função centralizada — reutilizar
 * em qualquer tela que precise oferecer mensagens prontas para LinkedIn.
 */
export function gerarMensagensSugeridasContato(contato: {
  nome?: string | null;
  area?: string | null;
  idioma?: string | null;
  pais?: string | null;
}): MensagensSugeridas {
  const idioma = resolverIdioma(contato.idioma, contato.pais);
  const nome = primeiroNome(contato.nome);
  const area = contextoArea(idioma, contato.area);
  const saudacao = nome ? SAUDACAO_COM_NOME[idioma](nome) : SAUDACAO_SEM_NOME[idioma];

  return {
    idioma,
    mensagemConexao: `${saudacao} ${CONEXAO_CORPO[idioma](area)}`,
    mensagemPrimeiroContato: MENSAGEM_PRIMEIRO_CONTATO[idioma],
  };
}
