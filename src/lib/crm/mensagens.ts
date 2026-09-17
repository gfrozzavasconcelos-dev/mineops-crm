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
  "es",
  "espanhol",
  "espanol",
  "spanish",
  "hispano",
  "chile",
  "peru",
  "mexico",
  "colombia",
  "argentina",
  "venezuela",
  "equador",
  "ecuador",
  "bolivia",
  "paraguai",
  "paraguay",
  "uruguai",
  "uruguay",
  "espanha",
  "espana",
  "spain",
  "guatemala",
  "honduras",
  "el salvador",
  "nicaragua",
  "costa rica",
  "panama",
  "republica dominicana",
  "dominican republic",
  "cuba",
];
export const EN_KEYWORDS = [
  "en",
  "english",
  "ingles",
  "usa",
  "united states",
  "estados unidos",
  "canada",
  "uk",
  "united kingdom",
  "reino unido",
  "australia",
  "nova zelandia",
  "new zealand",
  "irlanda",
  "ireland",
  // Termos de CARGO com grafia exclusivamente inglesa (nunca coincidentes com
  // PT/ES — ex.: "director"/"supervisor" foram deixados de fora de propósito
  // por serem grafia idêntica em espanhol). Achado real: cargo em inglês (ex.
  // "Technical Office Engineer") é sinal forte de contato não-lusófono mesmo
  // sem país preenchido — antes só keywords de país/idioma eram reconhecidas.
  "engineer",
  "manager",
  "officer",
  "specialist",
  "analyst",
  "consultant",
  "coordinator",
  "controller",
  "technician",
  "head of",
];

function normalizeText(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

function keywordMatches(texto: string, keyword: string): boolean {
  if (keyword.includes(" ") || keyword.includes("-") || keyword.length > 4)
    return texto.includes(keyword);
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
  const porIdioma =
    contato.idioma && contato.idioma !== "Português" ? matchIdioma(contato.idioma) : null;
  if (porIdioma) return porIdioma;

  const porPais = contato.pais ? matchIdioma(contato.pais) : null;
  if (porPais) return porPais;

  const porFallback =
    (contato.empresa && matchIdioma(contato.empresa)) ||
    (contato.observacoes && matchIdioma(contato.observacoes)) ||
    (contato.mensagemSugerida && matchIdioma(contato.mensagemSugerida)) ||
    (contato.cargo && matchIdioma(contato.cargo)) ||
    null;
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
 * Mensagem de CONVITE — nota de pedido de conexão do LinkedIn (limite de
 * ~300 caracteres da própria plataforma): a mais curta e direta das 3
 * mensagens comerciais, primeira aproximação. PT é o CONTEÚDO DEFINIDO PELO
 * USUÁRIO (revisão de 2026-09-17 — substitui a revisão de 2026-09-09)
 * — preservado literalmente: "gostaria de me apresentar" vira "gostaria de
 * me conectar", e a EC Projetos passa a se apresentar como "consultoria nas
 * áreas de engenharia, economia e sustentabilidade para projetos
 * estruturantes" antes de citar a parceria com o SIMUL8/Minitab. A frase
 * final da revisão anterior ("A simulação ajuda a identificar gargalos,
 * testar cenários e apoiar decisões. Podemos nos conectar?") SAI do texto —
 * o pedido de conexão já foi feito na primeira frase, não é repetido no
 * fechamento. ABORDAGEM/CONVITE REUNIÃO não são afetados por esta mudança.
 * As variantes SEM_EMPRESA/SEM_NOME abaixo repetem exatamente esta
 * mensagem, mudando só a menção à empresa/ao nome, porque são fallback de
 * dado ausente da MESMA ação ("Copiar convite") — nunca uma segunda
 * mensagem de produto. EN/ES NÃO fazem parte desta revisão (só o texto PT
 * foi aprovado pelo usuário) — continuam a tradução fiel da revisão de
 * 2026-09-10, agora desatualizada em relação ao PT (mesma convenção já
 * registrada para TEMPLATE_MENSAGEM_CONVITE_REUNIAO). Continua variando por
 * IDIOMA — a mesma detecção usada para `mensagemPrimeiroContato`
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
    "Olá, {NOME}! Vi sua atuação na {EMPRESA} e gostaria de me conectar. Represento a EC Projetos, consultoria nas áreas de engenharia, economia e sustentabilidade para projetos estruturantes, e parceira oficial na América Latina do SIMUL8, software de simulação da Minitab.",
  Espanhol:
    "¡Hola, {NOME}! Vi su trayectoria en {EMPRESA} y me gustaría presentarme. Represento a EC Projetos, socio oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?",
  Inglês:
    "Hello, {NOME}! I saw your work at {EMPRESA} and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a simulation software from Minitab. Simulation helps identify bottlenecks, test scenarios, and support decisions. Can we connect?",
};

/** Mesmo texto por idioma, sem menção a empresa — usado quando a empresa não pôde ser resolvida (nunca inventa um nome de empresa nem deixa "na {EMPRESA}" em branco, mesma troca "na {EMPRESA}" -> "profissional" feita nos 3 idiomas). PT segue a revisão de 2026-09-17; EN/ES continuam a tradução fiel da revisão anterior (2026-09-10), fora desta revisão. */
export const TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA: Record<Idioma, string> = {
  Português:
    "Olá, {NOME}! Vi sua atuação profissional e gostaria de me conectar. Represento a EC Projetos, consultoria nas áreas de engenharia, economia e sustentabilidade para projetos estruturantes, e parceira oficial na América Latina do SIMUL8, software de simulação da Minitab.",
  Espanhol:
    "¡Hola, {NOME}! Vi su trayectoria profesional y me gustaría presentarme. Represento a EC Projetos, socio oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?",
  Inglês:
    "Hello, {NOME}! I saw your professional work and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a simulation software from Minitab. Simulation helps identify bottlenecks, test scenarios, and support decisions. Can we connect?",
};

/** Mesmo texto por idioma, sem nome NEM empresa — fallback defensivo (contato sem nome não deveria existir na prática; `contatos.nome` é obrigatório). Nunca usado por `gerarMensagemConexaoPadrao` (que devolve `null` neste caso) — só por `gerarMensagensSugeridasContato`, cujo contrato de retorno exige uma `string`. Exportado para sincronizar com a extensão (mesmo padrão dos demais templates). PT segue a revisão de 2026-09-17; EN/ES continuam a tradução fiel da revisão anterior (2026-09-10), fora desta revisão. */
export const TEMPLATE_MENSAGEM_CONEXAO_SEM_NOME: Record<Idioma, string> = {
  Português:
    "Olá! Vi sua atuação profissional e gostaria de me conectar. Represento a EC Projetos, consultoria nas áreas de engenharia, economia e sustentabilidade para projetos estruturantes, e parceira oficial na América Latina do SIMUL8, software de simulação da Minitab.",
  Espanhol:
    "¡Hola! Vi su trayectoria profesional y me gustaría presentarme. Represento a EC Projetos, socio oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?",
  Inglês:
    "Hello! I saw your professional work and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a simulation software from Minitab. Simulation helps identify bottlenecks, test scenarios, and support decisions. Can we connect?",
};

/**
 * Interpolação simples de placeholders `{CHAVE}` (maiúsculas) — só o
 * suficiente para os templates acima, nunca um motor de template genérico.
 * Token sem valor correspondente em `valores` é preservado como veio (nunca
 * produz string vazia inesperada nem remove o placeholder em silêncio).
 */
export function interpolarTemplateSimples(
  template: string,
  valores: Record<string, string>,
): string {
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
/**
 * Limite da NOTA DE CONEXÃO do LinkedIn. Até 2026-09-05 esse número só existia
 * em comentário — nada no código o verificava, então um nome/empresa longos
 * podiam gerar silenciosamente uma nota que a plataforma recusa.
 */
export const LIMITE_NOTA_CONEXAO_LINKEDIN = 300;

/** A nota cabe no limite do LinkedIn? Função pura — útil para UI e teste. */
export function cabeNaNotaDeConexao(texto: string): boolean {
  return texto.length <= LIMITE_NOTA_CONEXAO_LINKEDIN;
}

export function gerarMensagemConexaoPadrao(
  dados: { nome?: string | null; empresa?: string | null },
  idioma: Idioma = "Português",
): string | null {
  const nome = primeiroNome(dados.nome);
  if (!nome) return null;
  const empresa = (dados.empresa ?? "").trim();
  const template = empresa
    ? TEMPLATE_MENSAGEM_CONEXAO_PADRAO[idioma]
    : TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA[idioma];
  const comEmpresa = interpolarTemplateSimples(template, { NOME: nome, EMPRESA: empresa });
  if (cabeNaNotaDeConexao(comEmpresa)) return comEmpresa;

  // ESTOUROU O LIMITE — nunca truncar. Truncar cortaria a mensagem no meio de
  // uma frase (ou pior, no meio do nome da empresa). O caminho não-destrutivo
  // é cair na variante canônica SEM_EMPRESA, que já existe para o caso de
  // empresa ausente e é sempre mais curta: a mensagem continua íntegra e
  // gramatical, só deixa de citar a empresa. Se ainda assim não couber (nome
  // absurdamente longo), devolve mesmo assim — quem chama decide, e é melhor
  // mostrar o texto real do que um pedaço dele.
  const semEmpresa = interpolarTemplateSimples(TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA[idioma], {
    NOME: nome,
    EMPRESA: "",
  });
  return cabeNaNotaDeConexao(semEmpresa) ? semEmpresa : comEmpresa;
}

/**
 * Mensagem de ABORDAGEM pós-aceite ("Primeiro contato") — apresentação
 * inicial mais leve da progressão comercial: abre contexto sem pedir muita
 * atenção, sem citar referências de mercado nem pedir reunião diretamente
 * (isso fica em `TEMPLATE_MENSAGEM_CONVITE_REUNIAO`, mais completo). PT é o
 * CONTEÚDO DEFINIDO PELO USUÁRIO (revisão de 2026-09-17 — substitui a
 * revisão de 2026-09-09) — preservado literalmente: saudação vira "Olá"
 * (era "Bom dia"), e "agregar nossos conhecimentos ao longo do tempo" vira
 * "existe sinergia nas nossas áreas de atuação"; fechamento "Até mais!"
 * inalterado; nunca reescrever por preferência de estilo. As variantes
 * SEM_EMPRESA/SEM_NOME abaixo repetem exatamente esta mensagem, mudando só a
 * menção à empresa/ao nome, porque são fallback de dado ausente da MESMA
 * ação ("Copiar abordagem") — nunca uma segunda mensagem de produto. EN/ES
 * NÃO fazem parte desta revisão (só o texto PT foi aprovado pelo usuário) —
 * continuam a tradução fiel da revisão de 2026-09-10 ("Good morning"/"Buenos
 * días" e o conteúdo anterior), agora desatualizados em relação ao PT (mesma
 * convenção já registrada para TEMPLATE_MENSAGEM_CONVITE_REUNIAO). Interpola
 * `{NOME}`/`{EMPRESA}`, mesmo padrão de `TEMPLATE_MENSAGEM_CONEXAO_PADRAO`.
 */
export const TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO: Record<Idioma, string> = {
  Português:
    "Olá, {NOME}! Obrigado pela conexão. Tenho acompanhado o contexto da {EMPRESA} e acredito que existe sinergia nas nossas áreas de atuação. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenos días, {NOME}! Gracias por la conexión. He estado siguiendo el contexto de {EMPRESA} y creo que podemos aportar nuestros conocimientos a lo largo del tiempo. Aprovecho para compartir un breve material sobre SIMUL8, que utilizamos para simular operaciones, colas e inventarios, evaluar capacidad, dimensionar recursos y apoyar decisiones de implantación y expansión de proyectos. Si tiene sentido, quedo a disposición para conversar. ¡Hasta luego!",
  Inglês:
    "Good morning, {NOME}! Thank you for connecting. I've been following the context of {EMPRESA} and believe we can add value by sharing our knowledge over time. I'd like to take the opportunity to share a brief material about SIMUL8, which we use to simulate operations, queues and inventories, assess capacity, size resources, and support decisions related to project implementation and expansion. If it makes sense, I'm available to talk. All the best!",
};

/** Mesmo texto por idioma, sem menção a empresa — usado quando a empresa não pôde ser resolvida (mesmo tratamento de TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA, "da {EMPRESA}" -> "do setor"). PT segue a revisão de 2026-09-17; EN/ES continuam a tradução fiel da revisão anterior (2026-09-10), fora desta revisão. */
export const TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_EMPRESA: Record<Idioma, string> = {
  Português:
    "Olá, {NOME}! Obrigado pela conexão. Tenho acompanhado o contexto do setor e acredito que existe sinergia nas nossas áreas de atuação. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenos días, {NOME}! Gracias por la conexión. He estado siguiendo el contexto del sector y creo que podemos aportar nuestros conocimientos a lo largo del tiempo. Aprovecho para compartir un breve material sobre SIMUL8, que utilizamos para simular operaciones, colas e inventarios, evaluar capacidad, dimensionar recursos y apoyar decisiones de implantación y expansión de proyectos. Si tiene sentido, quedo a disposición para conversar. ¡Hasta luego!",
  Inglês:
    "Good morning, {NOME}! Thank you for connecting. I've been following the context of the sector and believe we can add value by sharing our knowledge over time. I'd like to take the opportunity to share a brief material about SIMUL8, which we use to simulate operations, queues and inventories, assess capacity, size resources, and support decisions related to project implementation and expansion. If it makes sense, I'm available to talk. All the best!",
};

/** Mesmo texto por idioma, sem nome NEM empresa — fallback defensivo (mesmo tratamento de TEMPLATE_MENSAGEM_CONEXAO_SEM_NOME, nunca usado por gerarMensagemPrimeiroContato, só por gerarMensagensSugeridasContato). PT segue a revisão de 2026-09-17; EN/ES continuam a tradução fiel da revisão anterior (2026-09-10), fora desta revisão. */
export const TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_NOME: Record<Idioma, string> = {
  Português:
    "Olá! Obrigado pela conexão. Tenho acompanhado o contexto do setor e acredito que existe sinergia nas nossas áreas de atuação. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenos días! Gracias por la conexión. He estado siguiendo el contexto del sector y creo que podemos aportar nuestros conocimientos a lo largo del tiempo. Aprovecho para compartir un breve material sobre SIMUL8, que utilizamos para simular operaciones, colas e inventarios, evaluar capacidad, dimensionar recursos y apoyar decisiones de implantación y expansión de proyectos. Si tiene sentido, quedo a disposición para conversar. ¡Hasta luego!",
  Inglês:
    "Good morning! Thank you for connecting. I've been following the context of the sector and believe we can add value by sharing our knowledge over time. I'd like to take the opportunity to share a brief material about SIMUL8, which we use to simulate operations, queues and inventories, assess capacity, size resources, and support decisions related to project implementation and expansion. If it makes sense, I'm available to talk. All the best!",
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
 * "Convite Reunião" — mensagem mais completa da progressão comercial:
 * explica o que fazemos e propõe diretamente uma conversa. PT é o CONTEÚDO
 * DEFINIDO PELO USUÁRIO (revisão de 2026-09-16 — substitui integralmente a
 * versão anterior, incluindo a de referência a Diego/Aegea Saneamento
 * anteriormente travada em mensagens.test.ts): 3 parágrafos (separados por
 * `\n\n` — LinkedIn preserva quebra de linha em mensagem direta), citando as
 * referências reais de cliente (Vale, CBA, BAMIN, Cargill, ArcelorMittal,
 * Suzano, terminais de contêineres) aprovadas pelo usuário. Preservado
 * literalmente: nenhuma palavra/pontuação alterada além de `[Nome]` (redação
 * do pedido) → `{NOME}` (placeholder real de interpolação já usado por todo
 * o resto do arquivo, ver `interpolarTemplateSimples`).
 *
 * Este texto NÃO referencia a empresa do contato (diferente da versão SIMUL8
 * anterior, que citava "{EMPRESA}") — por isso
 * `TEMPLATE_MENSAGEM_CONVITE_REUNIAO_SEM_EMPRESA` abaixo é, em PT, o MESMO
 * texto: não há mais nada específico de empresa a omitir na variante
 * "sem empresa". EN/ES NÃO foram alterados nesta tarefa (o usuário só
 * aprovou o texto PT) — continuam a tradução da versão SIMUL8 anterior,
 * agora desatualizada em relação ao PT; ver aviso no relatório desta tarefa.
 * Botão "Copiar Convite Reunião" na extensão.
 */
export const TEMPLATE_MENSAGEM_CONVITE_REUNIAO: Record<Idioma, string> = {
  Português:
    "Olá, {NOME}! Temos modelado plantas industriais e terminais para antecipar filas e gargalos na recepção, expedição, produção e armazenagem. Já fizemos isso na Vale, CBA, BAMIN, Cargill, ArcelorMittal, Suzano e em alguns dos maiores terminais de contêineres do Brasil.\n\nVocê teria disponibilidade para agendar uma conversa nos próximos dias? Te mostro como a simulação funciona na prática e a gente vê onde ela entra nas suas atividades e o que dá para ganhar com isso.\n\nFico no aguardo!",
  Espanhol:
    "¡Buenas tardes, {NOME}! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operativas que ayudan a empresas como {EMPRESA} a evaluar capacidad y apoyar decisiones en la implantación de proyectos, expansión y dimensionamiento de recursos. ¿Tiene interés en una breve conversación para que pueda presentarle la utilidad de SIMUL8 en su contexto?",
  Inglês:
    "Good afternoon, {NOME}! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies like {EMPRESA} assess capacity and support decisions related to project implementation, expansion, and resource sizing. Would you be interested in a brief conversation so I can present the usefulness of SIMUL8 in your context?",
};

/** PT: mesmo texto de TEMPLATE_MENSAGEM_CONVITE_REUNIAO (ver comentário acima — a versão aprovada não referencia a empresa do contato, então não há variante "sem empresa" distinta). EN/ES NÃO alterados nesta tarefa — continuam a variante "sem empresa" da tradução SIMUL8 anterior. */
export const TEMPLATE_MENSAGEM_CONVITE_REUNIAO_SEM_EMPRESA: Record<Idioma, string> = {
  Português:
    "Olá, {NOME}! Temos modelado plantas industriais e terminais para antecipar filas e gargalos na recepção, expedição, produção e armazenagem. Já fizemos isso na Vale, CBA, BAMIN, Cargill, ArcelorMittal, Suzano e em alguns dos maiores terminais de contêineres do Brasil.\n\nVocê teria disponibilidade para agendar uma conversa nos próximos dias? Te mostro como a simulação funciona na prática e a gente vê onde ela entra nas suas atividades e o que dá para ganhar com isso.\n\nFico no aguardo!",
  Espanhol:
    "¡Buenas tardes, {NOME}! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operativas que ayudan a empresas de diversos sectores a evaluar capacidad y apoyar decisiones en la implantación de proyectos, expansión y dimensionamiento de recursos. ¿Tiene interés en una breve conversación para que pueda presentarle la utilidad de SIMUL8 en su contexto?",
  Inglês:
    "Good afternoon, {NOME}! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies from different sectors assess capacity and support decisions related to project implementation, expansion, and resource sizing. Would you be interested in a brief conversation so I can present the usefulness of SIMUL8 in your context?",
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
    mensagemConexao:
      gerarMensagemConexaoPadrao(contato, idioma) ?? TEMPLATE_MENSAGEM_CONEXAO_SEM_NOME[idioma],
    mensagemPrimeiroContato:
      gerarMensagemPrimeiroContato(contato, idioma) ??
      TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_NOME[idioma],
  };
}
