export type Idioma = "Português" | "Espanhol" | "Inglês";

/** Idiomas oferecidos no seletor manual (mensagens sugeridas) — mesma ordem exibida na UI. */
export const IDIOMAS_DISPONIVEIS: Idioma[] = ["Português", "Espanhol", "Inglês"];

export type MensagensSugeridas = {
  idioma: Idioma;
  mensagemConexao: string;
  mensagemPrimeiroContato: string;
};

/**
 * Palavras-chave de detecção de idioma — exportadas para a extensão Chrome
 * reutilizar a MESMA lista (ver `LinkedIn Profile Extension/linkedin-utils.js`,
 * bloco gerado por `npm run sync:extension-mensagens`; a busca/normalização
 * em si é hand-mirrored, mas nunca uma lista de palavras redigitada).
 */
export const PT_KEYWORDS = ["pt", "pt-br", "portugues", "brasil", "brazil"];
export const ES_KEYWORDS = [
  "es", "espanhol", "espanol", "spanish", "hispano",
  "chile", "peru", "mexico", "colombia", "argentina", "venezuela",
  "equador", "ecuador", "bolivia", "paraguai", "paraguay", "uruguai", "uruguay",
  "espanha", "espana", "spain", "guatemala", "honduras", "el salvador",
  "nicaragua", "costa rica", "panama", "republica dominicana", "dominican republic", "cuba",
];
export const EN_KEYWORDS = [
  "en", "english", "ingles",
  "usa", "united states", "estados unidos", "canada", "uk", "united kingdom",
  "reino unido", "australia", "nova zelandia", "new zealand", "irlanda", "ireland",
  // Termos de CARGO com grafia exclusivamente inglesa (nunca coincidentes com
  // PT/ES — ex.: "director"/"supervisor" foram deixados de fora de propósito
  // por serem grafia idêntica em espanhol). Achado real: cargo em inglês (ex.
  // "Technical Office Engineer") é sinal forte de contato não-lusófono mesmo
  // sem país preenchido — antes só keywords de país/idioma eram reconhecidas.
  "engineer", "manager", "officer", "specialist", "analyst", "consultant",
  "coordinator", "controller", "technician", "head of",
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
 * Detecta o idioma de abordagem de um contato, nesta ordem de prioridade:
 * 1. Campo "idioma" do contato, se preenchido, reconhecido E diferente do
 *    default de importação (ver nota abaixo).
 * 2. País do contato (Brasil → Português; hispano-americanos → Espanhol;
 *    EUA/Canadá/Reino Unido/Austrália → Inglês).
 * 3. Indícios de idioma em empresa, observações, mensagem sugerida (import/
 *    classificação) ou cargo — nesta ordem, primeiro indício que bater vence
 *    (inclui heurística de cargo em inglês — ver EN_KEYWORDS).
 * 4. Fallback final: Português.
 *
 * Achado real desta tarefa (2026-08-19): `contatos.idioma` = "Português" em
 * 100% dos 3841 contatos reais (`pais` = null em 100% também) — um default
 * de importação, nunca uma reclassificação humana confirmada. Sem tratamento
 * especial, esse default sempre venceria o cargo (mesmo claramente em
 * inglês, ex.: "Technical Office Engineer") por estar no nível de prioridade
 * mais alto. Por decisão explícita do usuário: quando o campo vale
 * exatamente "Português", ele é tratado como "não informado" aqui — cargo/
 * empresa/observações decidem antes desse default vencer por engano.
 * Qualquer OUTRO valor (Espanhol/Inglês) continua com prioridade máxima,
 * porque só pode ter chegado ali por uma escolha humana real (nenhum
 * contato real tem hoje, mas a regra vale para o futuro). Nunca afeta a
 * escolha MANUAL do seletor de idioma (`idiomaForcado`, parâmetro separado
 * de `gerarMensagensSugeridasContato`) — essa sempre vence, sem passar por
 * esta função.
 */
export function detectarIdiomaContato(contato: {
  idioma?: string | null;
  pais?: string | null;
  empresa?: string | null;
  observacoes?: string | null;
  mensagemSugerida?: string | null;
  cargo?: string | null;
}): Idioma {
  const porIdioma = contato.idioma && contato.idioma !== "Português" ? matchIdioma(contato.idioma) : null;
  if (porIdioma) return porIdioma;

  const porPais = contato.pais ? matchIdioma(contato.pais) : null;
  if (porPais) return porPais;

  const porFallback =
    (contato.empresa && matchIdioma(contato.empresa))
    || (contato.observacoes && matchIdioma(contato.observacoes))
    || (contato.mensagemSugerida && matchIdioma(contato.mensagemSugerida))
    || (contato.cargo && matchIdioma(contato.cargo))
    || null;
  if (porFallback) return porFallback;

  return "Português";
}

/**
 * Primeiro nome utilizável (ex.: "Adrien Vlieghe" -> "Adrien") — string vazia
 * quando não há nome (nunca lança, nunca "undefined"/"null" literal).
 * Exportada: é a MESMA função usada pela extensão Chrome (mirror manual em
 * `LinkedIn Profile Extension/linkedin-utils.js`, `primeiroNomeExt` — coberta
 * por teste de paridade em `mensagensSync.test.ts`).
 */
export function primeiroNome(nome?: string | null): string {
  return (nome ?? "").trim().split(/\s+/)[0] || "";
}

/**
 * Mensagem PADRÃO comercial de pedido de conexão do LinkedIn — decisão de
 * produto de 2026-08-19: substitui a régua anterior (`CONEXAO_CORPO`, um
 * corpo genérico por idioma mencionando "setor de mineração" em texto fixo,
 * sem citar a empresa do contato). O novo padrão sempre cita a empresa REAL
 * do contato (nunca setor/área/cargo) e continua variando por IDIOMA — a
 * mesma detecção já usada para `mensagemPrimeiroContato`
 * (`detectarIdiomaContato`, inclui heurística de cargo em inglês).
 *
 * `{NOME}`/`{EMPRESA}` são os únicos parâmetros (ver `interpolarTemplateSimples`
 * abaixo). Mesmos textos exatos são reaproveitados pela extensão Chrome —
 * nunca uma segunda cópia divergente (ver
 * `LinkedIn Profile Extension/linkedin-utils.js`, bloco gerado por
 * `npm run sync:extension-mensagens`).
 */
export const TEMPLATE_MENSAGEM_CONEXAO_PADRAO: Record<Idioma, string> = {
  Português:
    "Olá, {NOME}! Vi sua atuação na {EMPRESA} e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?",
  Espanhol:
    "¡Hola, {NOME}! Vi tu trayectoria en {EMPRESA} y me gustaría presentarme. Represento a EC Projetos, partner oficial en América Latina de SIMUL8, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectarnos?",
  Inglês:
    "Hello, {NOME}! I saw your work at {EMPRESA} and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a Minitab simulation software. Simulation helps identify bottlenecks, test scenarios and support decisions. Can we connect?",
};

/** Mesmo texto por idioma, sem menção a empresa — usado quando a empresa não pôde ser resolvida (nunca inventa um nome de empresa nem deixa "na {EMPRESA}" em branco). */
export const TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA: Record<Idioma, string> = {
  Português:
    "Olá, {NOME}! Vi sua atuação profissional e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?",
  Espanhol:
    "¡Hola, {NOME}! Vi tu trayectoria profesional y me gustaría presentarme. Represento a EC Projetos, partner oficial en América Latina de SIMUL8, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectarnos?",
  Inglês:
    "Hello, {NOME}! I saw your professional work and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a Minitab simulation software. Simulation helps identify bottlenecks, test scenarios and support decisions. Can we connect?",
};

/** Mesmo texto por idioma, sem nome NEM empresa — fallback defensivo (contato sem nome não deveria existir na prática; `contatos.nome` é obrigatório). Nunca usado por `gerarMensagemConexaoPadrao` (que devolve `null` neste caso) — só por `gerarMensagensSugeridasContato`, cujo contrato de retorno exige uma `string`. Exportado para sincronizar com a extensão (mesmo padrão dos demais templates). */
export const TEMPLATE_MENSAGEM_CONEXAO_SEM_NOME: Record<Idioma, string> = {
  Português:
    "Olá! Vi sua atuação profissional e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?",
  Espanhol:
    "¡Hola! Vi tu trayectoria profesional y me gustaría presentarme. Represento a EC Projetos, partner oficial en América Latina de SIMUL8, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectarnos?",
  Inglês:
    "Hello! I saw your professional work and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a Minitab simulation software. Simulation helps identify bottlenecks, test scenarios and support decisions. Can we connect?",
};

/**
 * Interpolação simples de placeholders `{CHAVE}` (maiúsculas) — só o
 * suficiente para os templates acima, nunca um motor de template genérico.
 * Token sem valor correspondente em `valores` é preservado como veio (nunca
 * produz string vazia inesperada nem remove o placeholder em silêncio).
 */
export function interpolarTemplateSimples(template: string, valores: Record<string, string>): string {
  return template.replace(/\{([A-Z_]+)\}/g, (match, chave: string) =>
    Object.prototype.hasOwnProperty.call(valores, chave) ? valores[chave] : match,
  );
}

/**
 * Mensagem de pedido de conexão pronta (nome + empresa já interpolados, no
 * idioma pedido) — fonte ÚNICA reutilizada tanto pela ficha do contato
 * (`gerarMensagensSugeridasContato` abaixo) quanto pela extensão Chrome, que
 * agora oferece os 3 idiomas (PT/ES/EN) num seletor próprio (nunca decide
 * um idioma "certo" sozinha sem opção de troca). `idioma` default
 * "Português" só por segurança de tipo — todo chamador real passa o idioma
 * detectado/escolhido explicitamente. Retorna `null` quando nem o primeiro
 * nome pode ser determinado com segurança — o chamador decide o estado
 * nesse caso (ex.: desabilitar o botão de copiar), em vez de produzir uma
 * mensagem com saudação vazia/quebrada.
 */
export function gerarMensagemConexaoPadrao(
  dados: { nome?: string | null; empresa?: string | null },
  idioma: Idioma = "Português",
): string | null {
  const nome = primeiroNome(dados.nome);
  if (!nome) return null;
  const empresa = (dados.empresa ?? "").trim();
  const template = empresa ? TEMPLATE_MENSAGEM_CONEXAO_PADRAO[idioma] : TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA[idioma];
  return interpolarTemplateSimples(template, { NOME: nome, EMPRESA: empresa });
}

/**
 * Mensagem de ABORDAGEM pós-aceite ("Primeiro contato") — modelo substituído
 * em 2026-08-20, a pedido explícito do usuário: comunicação mais suave/de
 * nutrição (cita o setor e a EMPRESA do contato, oferece material sobre o
 * SIMUL8, sem pedir reunião diretamente) — troca o modelo anterior, mais
 * direto, que passou a viver em `TEMPLATE_MENSAGEM_CONVITE_REUNIAO` abaixo.
 * Interpola `{NOME}`/`{EMPRESA}`, mesmo padrão de `TEMPLATE_MENSAGEM_CONEXAO_PADRAO`.
 */
export const TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO: Record<Idioma, string> = {
  Português:
    "Boa tarde, {NOME}! Obrigado pela conexão. Tenho acompanhado o contexto do setor e da {EMPRESA} e acredito que podemos agregar nossos conhecimentos ao longo do tempo. Aproveito para deixar um material breve sobre o SIMUL8, ferramenta que utilizamos para simulação de processos e apoio à tomada de decisão. Caso o tema faça sentido para você, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenas tardes, {NOME}! Gracias por la conexión. He estado siguiendo el contexto del sector y de {EMPRESA}, y creo que con el tiempo podemos sumar nuestros conocimientos. Aprovecho para compartir un material breve sobre SIMUL8, la herramienta que utilizamos para simulación de procesos y apoyo a la toma de decisiones. Si el tema tiene sentido para usted, quedo a disposición para conversar. ¡Hasta pronto!",
  Inglês:
    "Good afternoon, {NOME}! Thank you for connecting. I've been following the context of the industry and of {EMPRESA}, and I believe we can add value to each other's work over time. I'd like to share a brief material about SIMUL8, the tool we use for process simulation and decision-making support. If this topic makes sense for you, I'm happy to talk further. Talk soon!",
};

/** Mesmo texto por idioma, sem menção a empresa — usado quando a empresa não pôde ser resolvida (mesmo tratamento de TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA). */
export const TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_EMPRESA: Record<Idioma, string> = {
  Português:
    "Boa tarde, {NOME}! Obrigado pela conexão. Tenho acompanhado o contexto do setor e acredito que podemos agregar nossos conhecimentos ao longo do tempo. Aproveito para deixar um material breve sobre o SIMUL8, ferramenta que utilizamos para simulação de processos e apoio à tomada de decisão. Caso o tema faça sentido para você, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenas tardes, {NOME}! Gracias por la conexión. He estado siguiendo el contexto del sector, y creo que con el tiempo podemos sumar nuestros conocimientos. Aprovecho para compartir un material breve sobre SIMUL8, la herramienta que utilizamos para simulación de procesos y apoyo a la toma de decisiones. Si el tema tiene sentido para usted, quedo a disposición para conversar. ¡Hasta pronto!",
  Inglês:
    "Good afternoon, {NOME}! Thank you for connecting. I've been following the context of the industry, and I believe we can add value to each other's work over time. I'd like to share a brief material about SIMUL8, the tool we use for process simulation and decision-making support. If this topic makes sense for you, I'm happy to talk further. Talk soon!",
};

/** Mesmo texto por idioma, sem nome NEM empresa — fallback defensivo (mesmo tratamento de TEMPLATE_MENSAGEM_CONEXAO_SEM_NOME, nunca usado por gerarMensagemPrimeiroContato, só por gerarMensagensSugeridasContato). */
export const TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_NOME: Record<Idioma, string> = {
  Português:
    "Boa tarde! Obrigado pela conexão. Tenho acompanhado o contexto do setor e acredito que podemos agregar nossos conhecimentos ao longo do tempo. Aproveito para deixar um material breve sobre o SIMUL8, ferramenta que utilizamos para simulação de processos e apoio à tomada de decisão. Caso o tema faça sentido para você, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenas tardes! Gracias por la conexión. He estado siguiendo el contexto del sector, y creo que con el tiempo podemos sumar nuestros conocimientos. Aprovecho para compartir un material breve sobre SIMUL8, la herramienta que utilizamos para simulación de procesos y apoyo a la toma de decisiones. Si el tema tiene sentido para usted, quedo a disposición para conversar. ¡Hasta pronto!",
  Inglês:
    "Good afternoon! Thank you for connecting. I've been following the context of the industry, and I believe we can add value to each other's work over time. I'd like to share a brief material about SIMUL8, the tool we use for process simulation and decision-making support. If this topic makes sense for you, I'm happy to talk further. Talk soon!",
};

/**
 * Mensagem de ABORDAGEM pós-aceite pronta (nome + empresa já interpolados) —
 * mesmo contrato de `gerarMensagemConexaoPadrao`: `null` quando nem o primeiro
 * nome pode ser determinado (o chamador decide o estado nesse caso).
 */
export function gerarMensagemPrimeiroContato(
  dados: { nome?: string | null; empresa?: string | null },
  idioma: Idioma = "Português",
): string | null {
  const nome = primeiroNome(dados.nome);
  if (!nome) return null;
  const empresa = (dados.empresa ?? "").trim();
  const template = empresa
    ? TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO[idioma]
    : TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_EMPRESA[idioma];
  return interpolarTemplateSimples(template, { NOME: nome, EMPRESA: empresa });
}

/**
 * "Convite Reunião" — modelo ANTERIOR de primeiro contato pós-aceite (2026-08-19),
 * promovido a mensagem própria em 2026-08-20. Pedido explícito do usuário
 * (2026-08-24): passou a interpolar `{NOME}`/`{EMPRESA}`, mesmo padrão de
 * `TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO` — deixou de ser texto genérico/fixo.
 * Botão "Copiar Convite Reunião" na extensão, alternativa mais direta à
 * mensagem de abordagem/nutrição acima.
 */
export const TEMPLATE_MENSAGEM_CONVITE_REUNIAO: Record<Idioma, string> = {
  Português:
    "Boa tarde, {NOME}! Na EC Projetos, usamos o SIMUL8 para desenvolver simulações operacionais que ajudam empresas como a {EMPRESA} a avaliar capacidade e apoiar decisões na implantação de projetos, expansão e dimensionamento de recursos. Você tem interesse numa breve conversa para que eu possa apresentar o software e sua aplicação ao seu negócio?",
  Espanhol:
    "¡Buenas tardes, {NOME}! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operacionales que ayudan a empresas como {EMPRESA} a evaluar capacidad y apoyar decisiones en la implantación de proyectos, expansión y dimensionamiento de recursos. ¿Tendría interés en una breve conversación para que pueda presentarle el software y su aplicación en su negocio?",
  Inglês:
    "Good afternoon, {NOME}! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies like {EMPRESA} assess capacity and support decision-making for project implementation, expansion, and resource sizing. Would you be interested in a brief conversation so I can present the software and its application to your business?",
};

/** Mesmo texto por idioma, sem menção a empresa — usado quando a empresa não pôde ser resolvida (mesmo tratamento de TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_EMPRESA). */
export const TEMPLATE_MENSAGEM_CONVITE_REUNIAO_SEM_EMPRESA: Record<Idioma, string> = {
  Português:
    "Boa tarde, {NOME}! Na EC Projetos, usamos o SIMUL8 para desenvolver simulações operacionais que ajudam empresas de diversos segmentos a avaliar capacidade e apoiar decisões na implantação de projetos, expansão e dimensionamento de recursos. Você tem interesse numa breve conversa para que eu possa apresentar o software e sua aplicação ao seu negócio?",
  Espanhol:
    "¡Buenas tardes, {NOME}! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operacionales que ayudan a empresas de diversos sectores a evaluar capacidad y apoyar decisiones en la implantación de proyectos, expansión y dimensionamiento de recursos. ¿Tendría interés en una breve conversación para que pueda presentarle el software y su aplicación en su negocio?",
  Inglês:
    "Good afternoon, {NOME}! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies across different sectors assess capacity and support decision-making for project implementation, expansion, and resource sizing. Would you be interested in a brief conversation so I can present the software and its application to your business?",
};

/**
 * Mensagem "Convite Reunião" pronta (nome + empresa já interpolados) — mesmo
 * contrato de `gerarMensagemPrimeiroContato`: `null` quando nem o primeiro
 * nome pode ser determinado (o chamador decide o estado nesse caso).
 */
export function gerarMensagemConviteReuniao(
  dados: { nome?: string | null; empresa?: string | null },
  idioma: Idioma = "Português",
): string | null {
  const nome = primeiroNome(dados.nome);
  if (!nome) return null;
  const empresa = (dados.empresa ?? "").trim();
  const template = empresa
    ? TEMPLATE_MENSAGEM_CONVITE_REUNIAO[idioma]
    : TEMPLATE_MENSAGEM_CONVITE_REUNIAO_SEM_EMPRESA[idioma];
  return interpolarTemplateSimples(template, { NOME: nome, EMPRESA: empresa });
}

/**
 * Gera as mensagens sugeridas (pedido de conexão e abordagem pós-aceite) para
 * um contato. Função centralizada — reutilizar em qualquer tela que precise
 * oferecer mensagens prontas para LinkedIn.
 *
 * `mensagemConexao` e `mensagemPrimeiroContato` são os padrões comerciais
 * únicos de CONTEÚDO (nome + empresa, nunca setor/área/cargo) — ambos variam
 * por IDIOMA (`detectarIdiomaContato`, com heurística de cargo em inglês).
 * `idiomaForcado` sobrepõe a detecção automática — usado pelo seletor manual
 * de idioma da tela de contato (e, na extensão, pelos seletores equivalentes
 * dos botões "Copiar convite"/"Copiar abordagem"). Nunca escreve/consulta
 * nada — puro.
 */
export function gerarMensagensSugeridasContato(
  contato: {
    nome?: string | null;
    idioma?: string | null;
    pais?: string | null;
    empresa?: string | null;
    observacoes?: string | null;
    mensagemSugerida?: string | null;
    cargo?: string | null;
  },
  idiomaForcado?: Idioma,
): MensagensSugeridas {
  const idioma = idiomaForcado ?? detectarIdiomaContato(contato);

  return {
    idioma,
    mensagemConexao: gerarMensagemConexaoPadrao(contato, idioma) ?? TEMPLATE_MENSAGEM_CONEXAO_SEM_NOME[idioma],
    mensagemPrimeiroContato:
      gerarMensagemPrimeiroContato(contato, idioma) ?? TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_NOME[idioma],
  };
}
