// ---------------------------------------------------------------------------
// Funções e constantes compartilhadas entre content.js e background.js.
// Carregado como script clássico nos dois contextos — via content_scripts no
// manifest.json (content.js) e via importScripts() no service worker
// (background.js). Não usar import/export aqui.
//
// Régua de status/prioridade: o bloco marcado abaixo (STATUS_CONTATO:
// GENERATED) é gerado a partir da fonte única real do CRM
// (src/lib/crm/situacao.ts + constants.ts) por scripts/statusSync.ts — nunca
// editar esse trecho à mão. Depois de mudar a régua no CRM, rodar:
//   npm run sync:extension-status
// Um teste (src/lib/crm/statusSync.test.ts) falha se o bloco ficar
// defasado em relação à fonte real.
// ---------------------------------------------------------------------------

/**
 * Decodifica percent-encoding repetidamente até estabilizar (cobre encoding
 * duplicado, ex.: "%25C3%25BA" -> "%C3%BA" -> "ú"), com teto de iterações
 * contra entrada patológica. Nunca lança em `%` inválido — devolve o valor
 * como estava no ponto em que o decode falhar. MESMA implementação de
 * `src/lib/crm/linkedinIdentity.ts` (safeDecodeURIComponent) — ver
 * `linkedinIdentity.test.ts`/`linkedin-utils.test.mjs` para o teste cruzado
 * de equivalência entre as duas.
 */
function safeDecodeURIComponent(valor, maxIteracoes) {
  const limite = maxIteracoes || 5;
  let atual = valor;
  for (let i = 0; i < limite; i++) {
    let proximo;
    try {
      proximo = decodeURIComponent(atual);
    } catch {
      return atual;
    }
    if (proximo === atual) return atual;
    atual = proximo;
  }
  return atual;
}

// Hífens Unicode (copiar/colar de editores/PDFs) — U+2010 hyphen, U+2011
// non-breaking hyphen, U+2012 figure dash, U+2013 en dash, U+2014 em dash,
// U+2212 minus sign. Escapes \u explícitos (nunca caracteres literais no
// arquivo-fonte) — mesma lista de linkedinIdentity.ts.
const HIFENS_UNICODE_LINKEDIN = /[\u2010\u2011\u2012\u2013\u2014\u2212]/g;
// Zero-width space/joiners (U+200B-U+200F), marcas de direcionamento de
// texto LTR/RTL (U+202A-U+202E), BOM (U+FEFF).
const CARACTERES_INVISIVEIS_LINKEDIN = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;
// \p{L}/\p{N} (não só [a-z0-9]) — slugs do LinkedIn podem conter acento
// (ex.: "adilson-júnior-5941b2231", caso real desta tarefa) mesmo quando
// colados sem domínio nenhum. MESMA regra de linkedinIdentity.ts.
const SLUG_ISOLADO_LINKEDIN = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;

/**
 * Aceita https://www.linkedin.com/in/<slug> (qualquer subdomínio
 * linkedin.com, com/sem protocolo, com/sem barra final/dupla, com query
 * string/fragmento/trk), slug isolado sem domínio nenhum, hífen Unicode,
 * caracteres invisíveis, formas Unicode equivalentes (NFKC) e encoding
 * simples ou duplicado — sempre com decode controlado e repetido até
 * estabilizar (`safeDecodeURIComponent` acima). Retorna a URL canônica
 * completa (`https://www.linkedin.com/in/<slug>`) em minúsculas, ou null
 * para qualquer outra seção do LinkedIn (empresa, feed, jobs, sales,
 * learning, grupos, buscas etc.) ou entrada inválida — nenhuma delas bate
 * com o padrão /in/<slug> exigido abaixo, então cai no null sem precisar de
 * uma lista de bloqueio separada.
 *
 * MESMA regra de `src/lib/crm/linkedinIdentity.ts` (normalizarUrlLinkedin) —
 * ver nota de equivalência no topo deste arquivo. Corrige a causa raiz do
 * caso real desta tarefa: um único decode (sem repetição) e sem NFKC/hífen
 * Unicode/caracteres invisíveis deixava passar variações de encoding da
 * MESMA URL como se fossem perfis diferentes.
 */
function normalizeLinkedinUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;

  let v = rawUrl.replace(CARACTERES_INVISIVEIS_LINKEDIN, "").trim();
  if (!v) return null;
  v = v.normalize("NFKC");
  v = safeDecodeURIComponent(v);
  v = v.replace(HIFENS_UNICODE_LINKEDIN, "-");

  let candidato = v;
  const semBarraFinal = candidato.replace(/\/+$/, "").replace(/^\/+/, "");
  if (!/linkedin\.com/i.test(candidato) && !/^https?:\/\//i.test(candidato)) {
    if (SLUG_ISOLADO_LINKEDIN.test(semBarraFinal)) {
      candidato = `https://www.linkedin.com/in/${semBarraFinal}`;
    } else {
      return null;
    }
  } else if (!/^https?:\/\//i.test(candidato)) {
    candidato = `https://${candidato.replace(/^\/+/, "")}`;
  }

  let url;
  try {
    url = new URL(candidato);
  } catch {
    return null;
  }

  if (!/^https?:$/.test(url.protocol)) return null;
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;

  const pathColapsado = url.pathname.replace(/\/{2,}/g, "/");
  const match = pathColapsado.match(/^\/in\/([^/]+)\/?$/i);
  if (!match || !match[1]) return null;

  const slug = safeDecodeURIComponent(match[1]).toLowerCase().trim();
  if (!slug) return null;

  return `https://www.linkedin.com/in/${slug}`;
}

/**
 * Extrai só o slug do perfil (ex.: "joao-silva"), sem protocolo, domínio,
 * query string, fragmento ou barra final — formato exigido pela coluna
 * `contatos.linkedin_normalizado` (ver migration correspondente em
 * supabase/migrations/ e docs/lista-tabelas-colunas-supabase.md). Delega toda
 * a validação para normalizeLinkedinUrl (aceita URL crua OU já normalizada) —
 * retorna null nos mesmos casos em que normalizeLinkedinUrl retorna null.
 *
 * Continua existindo separado de normalizeLinkedinUrl (que retorna a URL
 * completa) porque a coluna `contatos.linkedin` (existente, com índice único
 * em lower(linkedin)) guarda a URL inteira — só linkedin_normalizado guarda
 * o slug puro.
 */
function extrairSlugLinkedin(rawUrlOuNormalizado) {
  const normalizado = normalizeLinkedinUrl(rawUrlOuNormalizado);
  if (!normalizado) return null;
  const match = normalizado.match(/\/in\/([^/]+)\/?$/i);
  return match ? match[1] : null;
}

/**
 * Chave agressiva de comparação (sem acento/pontuação/hífen/espaço,
 * minúscula) a partir de um slug JÁ canônico — MESMA regra de
 * `linkedinIdentity.ts` (calcularChaveComparacaoSlug). Só para comparação,
 * nunca para exibição nem para gravar em `linkedin_normalizado`.
 */
function calcularChaveComparacaoSlug(slugCanonico) {
  if (!slugCanonico) return null;
  const v = slugCanonico
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
  return v || null;
}

/**
 * Chave agressiva a partir de uma URL/slug BRUTO (crua) — combina
 * normalizeLinkedinUrl + extrairSlugLinkedin + calcularChaveComparacaoSlug
 * num único passo, para o chamador nunca precisar encadear os três à mão.
 * Retorna null quando a entrada não é um perfil de pessoa reconhecível.
 */
function calcularChaveAgressivaLinkedin(rawUrlOuSlug) {
  const slug = extrairSlugLinkedin(rawUrlOuSlug);
  if (!slug) return null;
  return calcularChaveComparacaoSlug(slug);
}

/**
 * Maior sub-trecho ASCII (sem acentos/caracteres não-ASCII) dentro do slug
 * canônico — usado como âncora de busca ILIKE no servidor (ver
 * `buscarContatoPorLinkedinBruto` em background.js): percent-encoding NUNCA
 * altera caracteres ASCII, só os não-ASCII, então um ILIKE por um trecho
 * puramente ASCII encontra a linha independentemente de o valor gravado
 * estar decodificado ("júnior") ou ainda percent-encoded como texto literal
 * ("j%c3%banior") — ao contrário de um ILIKE construído com o slug
 * decodificado inteiro, que só bate com a forma já decodificada (causa raiz
 * do caso real desta tarefa). MESMA regra de linkedinIdentity.ts. Retorna
 * null quando o slug não tem nenhum trecho ASCII de tamanho mínimo útil.
 */
function extrairAncoraAsciiSlug(slugCanonico, tamanhoMinimo) {
  const minimo = tamanhoMinimo || 4;
  // `\x00` aqui é o limite inferior da FAIXA ASCII `[^\x00-\x7F]`, que é o
  // predicado desta função (partir o slug nos trechos NÃO-ASCII) — não é um
  // caractere de controle esquecido na expressão; trocar por `\x20` mudaria a
  // semântica. Mesma justificativa do lado TypeScript (linkedinIdentity.ts).
  // eslint-disable-next-line no-control-regex
  const trechos = slugCanonico.split(/[^\x00-\x7F]+/).filter((t) => t.length >= minimo);
  if (trechos.length === 0) return null;
  return trechos.reduce(
    (maior, atual) => (atual.length > maior.length ? atual : maior),
    trechos[0],
  );
}

/**
 * Mesma normalização de src/lib/crm/dedupe.ts (normalizeNomeChave) — remove
 * acentos, baixa a caixa, colapsa espaços. Usada para comparar o nome
 * extraído do perfil do LinkedIn com o nome de um contato já cadastrado
 * (nunca compara texto cru) — tanto no fallback de reconhecimento por
 * nome+empresa/nome-só (contato sem LinkedIn cadastrado ou com correspondência
 * fraca) quanto na checagem de divergência sobre um match por LinkedIn (ver
 * nomesMuitoDiferentesExt abaixo).
 */
function normalizeNomeChaveExt(nome) {
  if (!nome) return null;
  const v = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return v || null;
}

/**
 * Mesma chave de `empresas.nome_normalizado` (coluna gerada no banco:
 * lower(trim(nome)) — ver supabase/migrations/20260706225833_*.sql). Usada
 * para casar o texto de empresa extraído do cabeçalho do perfil do LinkedIn
 * com uma empresa já cadastrada, sem duplicar a régua de normalização de
 * empresa (a mesma já usada por resolverEmpresaId, em background.js).
 */
function normalizeEmpresaChaveExt(empresa) {
  if (!empresa) return null;
  const v = empresa.trim().toLowerCase();
  return v || null;
}

/**
 * Mesma heurística de src/lib/crm/importMinimo.ts (nomesMuitoDiferentes):
 * "muito diferentes" = nenhuma palavra de 3+ letras em comum entre os dois
 * nomes. Nomes com dado insuficiente (um dos lados vazio) nunca contam como
 * divergência — falta de dado não é evidência de divergência. Usada para
 * nunca confiar cegamente num match por LinkedIn quando o slug (não único no
 * banco — ver supabase/migrations/20260710150000_*.sql) colide entre duas
 * pessoas diferentes.
 */
function nomesMuitoDiferentesExt(nomeA, nomeB) {
  const palavras = (s) =>
    new Set(
      String(s || "")
        .toLowerCase()
        .split(/\s+/)
        .filter((p) => p.length >= 3),
    );
  const a = palavras(nomeA);
  const b = palavras(nomeB);
  if (a.size === 0 || b.size === 0) return false;
  for (const p of a) if (b.has(p)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Mensagem PADRÃO de pedido de conexão do LinkedIn — botão "Copiar convite"
// (content.js). Os templates (dados) são gerados a partir da fonte única real
// do CRM (src/lib/crm/mensagens.ts) — nunca editar o bloco abaixo à mão, rodar:
//   npm run sync:extension-mensagens
// A interpolação em si é escrita à mão aqui (fluxo de controle, não dá para
// gerar), mas opera EXCLUSIVAMENTE sobre os templates gerados — paridade com
// o CRM travada por src/lib/crm/mensagensSync.test.ts.
// ---------------------------------------------------------------------------

// MENSAGENS:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/mensagens.ts,
// a fonte única real do CRM. Para atualizar, edite esse arquivo e rode:
// npm run sync:extension-mensagens
const MSG_IDIOMAS = ["Português", "Espanhol", "Inglês"];
const MSG_TEMPLATE_CONEXAO_PADRAO = {
  Português:
    "Olá, {NOME}! Vi sua atuação na {EMPRESA} e gostaria de me conectar. Represento a EC Projetos, consultoria nas áreas de engenharia, economia e sustentabilidade para projetos estruturantes, e parceira oficial na América Latina do SIMUL8, software de simulação da Minitab.",
  Espanhol:
    "¡Hola, {NOME}! Vi su trayectoria en {EMPRESA} y me gustaría presentarme. Represento a EC Projetos, socio oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?",
  Inglês:
    "Hello, {NOME}! I saw your work at {EMPRESA} and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a simulation software from Minitab. Simulation helps identify bottlenecks, test scenarios, and support decisions. Can we connect?",
};
const MSG_TEMPLATE_CONEXAO_SEM_EMPRESA = {
  Português:
    "Olá, {NOME}! Vi sua atuação profissional e gostaria de me conectar. Represento a EC Projetos, consultoria nas áreas de engenharia, economia e sustentabilidade para projetos estruturantes, e parceira oficial na América Latina do SIMUL8, software de simulação da Minitab.",
  Espanhol:
    "¡Hola, {NOME}! Vi su trayectoria profesional y me gustaría presentarme. Represento a EC Projetos, socio oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?",
  Inglês:
    "Hello, {NOME}! I saw your professional work and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a simulation software from Minitab. Simulation helps identify bottlenecks, test scenarios, and support decisions. Can we connect?",
};
const MSG_TEMPLATE_CONEXAO_SEM_NOME = {
  Português:
    "Olá! Vi sua atuação profissional e gostaria de me conectar. Represento a EC Projetos, consultoria nas áreas de engenharia, economia e sustentabilidade para projetos estruturantes, e parceira oficial na América Latina do SIMUL8, software de simulação da Minitab.",
  Espanhol:
    "¡Hola! Vi su trayectoria profesional y me gustaría presentarme. Represento a EC Projetos, socio oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?",
  Inglês:
    "Hello! I saw your professional work and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a simulation software from Minitab. Simulation helps identify bottlenecks, test scenarios, and support decisions. Can we connect?",
};
const MSG_TEMPLATE_PRIMEIRO_CONTATO = {
  Português:
    "Olá, {NOME}! Obrigado pela conexão. Tenho acompanhado o contexto da {EMPRESA} e acredito que existe sinergia nas nossas áreas de atuação. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenos días, {NOME}! Gracias por la conexión. He estado siguiendo el contexto de {EMPRESA} y creo que podemos aportar nuestros conocimientos a lo largo del tiempo. Aprovecho para compartir un breve material sobre SIMUL8, que utilizamos para simular operaciones, colas e inventarios, evaluar capacidad, dimensionar recursos y apoyar decisiones de implantación y expansión de proyectos. Si tiene sentido, quedo a disposición para conversar. ¡Hasta luego!",
  Inglês:
    "Good morning, {NOME}! Thank you for connecting. I've been following the context of {EMPRESA} and believe we can add value by sharing our knowledge over time. I'd like to take the opportunity to share a brief material about SIMUL8, which we use to simulate operations, queues and inventories, assess capacity, size resources, and support decisions related to project implementation and expansion. If it makes sense, I'm available to talk. All the best!",
};
const MSG_TEMPLATE_PRIMEIRO_CONTATO_SEM_EMPRESA = {
  Português:
    "Olá, {NOME}! Obrigado pela conexão. Tenho acompanhado o contexto do setor e acredito que existe sinergia nas nossas áreas de atuação. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenos días, {NOME}! Gracias por la conexión. He estado siguiendo el contexto del sector y creo que podemos aportar nuestros conocimientos a lo largo del tiempo. Aprovecho para compartir un breve material sobre SIMUL8, que utilizamos para simular operaciones, colas e inventarios, evaluar capacidad, dimensionar recursos y apoyar decisiones de implantación y expansión de proyectos. Si tiene sentido, quedo a disposición para conversar. ¡Hasta luego!",
  Inglês:
    "Good morning, {NOME}! Thank you for connecting. I've been following the context of the sector and believe we can add value by sharing our knowledge over time. I'd like to take the opportunity to share a brief material about SIMUL8, which we use to simulate operations, queues and inventories, assess capacity, size resources, and support decisions related to project implementation and expansion. If it makes sense, I'm available to talk. All the best!",
};
const MSG_TEMPLATE_PRIMEIRO_CONTATO_SEM_NOME = {
  Português:
    "Olá! Obrigado pela conexão. Tenho acompanhado o contexto do setor e acredito que existe sinergia nas nossas áreas de atuação. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
  Espanhol:
    "¡Buenos días! Gracias por la conexión. He estado siguiendo el contexto del sector y creo que podemos aportar nuestros conocimientos a lo largo del tiempo. Aprovecho para compartir un breve material sobre SIMUL8, que utilizamos para simular operaciones, colas e inventarios, evaluar capacidad, dimensionar recursos y apoyar decisiones de implantación y expansión de proyectos. Si tiene sentido, quedo a disposición para conversar. ¡Hasta luego!",
  Inglês:
    "Good morning! Thank you for connecting. I've been following the context of the sector and believe we can add value by sharing our knowledge over time. I'd like to take the opportunity to share a brief material about SIMUL8, which we use to simulate operations, queues and inventories, assess capacity, size resources, and support decisions related to project implementation and expansion. If it makes sense, I'm available to talk. All the best!",
};
const MSG_TEMPLATE_CONVITE_REUNIAO = {
  Português:
    "Olá, {NOME}! Temos modelado plantas industriais e terminais para antecipar filas e gargalos na recepção, expedição, produção e armazenagem. Já fizemos isso na Vale, CBA, BAMIN, Cargill, ArcelorMittal, Suzano e em alguns dos maiores terminais de contêineres do Brasil.\n\nVocê teria disponibilidade para agendar uma conversa nos próximos dias? Te mostro como a simulação funciona na prática e a gente vê onde ela entra nas suas atividades e o que dá para ganhar com isso.\n\nFico no aguardo!",
  Espanhol:
    "¡Buenas tardes, {NOME}! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operativas que ayudan a empresas como {EMPRESA} a evaluar capacidad y apoyar decisiones en la implantación de proyectos, expansión y dimensionamiento de recursos. ¿Tiene interés en una breve conversación para que pueda presentarle la utilidad de SIMUL8 en su contexto?",
  Inglês:
    "Good afternoon, {NOME}! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies like {EMPRESA} assess capacity and support decisions related to project implementation, expansion, and resource sizing. Would you be interested in a brief conversation so I can present the usefulness of SIMUL8 in your context?",
};
const MSG_TEMPLATE_CONVITE_REUNIAO_SEM_EMPRESA = {
  Português:
    "Olá, {NOME}! Temos modelado plantas industriais e terminais para antecipar filas e gargalos na recepção, expedição, produção e armazenagem. Já fizemos isso na Vale, CBA, BAMIN, Cargill, ArcelorMittal, Suzano e em alguns dos maiores terminais de contêineres do Brasil.\n\nVocê teria disponibilidade para agendar uma conversa nos próximos dias? Te mostro como a simulação funciona na prática e a gente vê onde ela entra nas suas atividades e o que dá para ganhar com isso.\n\nFico no aguardo!",
  Espanhol:
    "¡Buenas tardes, {NOME}! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operativas que ayudan a empresas de diversos sectores a evaluar capacidad y apoyar decisiones en la implantación de proyectos, expansión y dimensionamiento de recursos. ¿Tiene interés en una breve conversación para que pueda presentarle la utilidad de SIMUL8 en su contexto?",
  Inglês:
    "Good afternoon, {NOME}! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies from different sectors assess capacity and support decisions related to project implementation, expansion, and resource sizing. Would you be interested in a brief conversation so I can present the usefulness of SIMUL8 in your context?",
};
const MSG_PT_KEYWORDS = ["pt", "pt-br", "portugues", "brasil", "brazil"];
const MSG_ES_KEYWORDS = [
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
const MSG_EN_KEYWORDS = [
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
// MENSAGENS:GENERATED:END

/** MESMA função de src/lib/crm/mensagens.ts (primeiroNome) — primeiro token do nome, string vazia se ausente. Nunca lança. */
function primeiroNomeExt(nome) {
  return (nome || "").trim().split(/\s+/)[0] || "";
}

/** MESMA função de src/lib/crm/mensagens.ts (interpolarTemplateSimples) — substitui {CHAVE}, preserva token sem valor correspondente. */
function interpolarTemplateSimplesExt(template, valores) {
  return template.replace(/\{([A-Z_]+)\}/g, (match, chave) =>
    Object.prototype.hasOwnProperty.call(valores, chave) ? valores[chave] : match,
  );
}

/** MESMA regra de src/lib/crm/mensagens.ts (normalizeText/keywordMatches/containsAny/matchIdioma) — detecção de idioma por palavra-chave, sobre os dados JÁ disponíveis no contato da extensão (pais/idioma não existem em CONTATOS_SELECT — só cargo/empresa/observacoes entram na prática, o que já cobre o caso real de cargo em inglês sem país preenchido). */
function normalizeTextoIdiomaExt(v) {
  return (v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

function keywordMatchesExt(texto, keyword) {
  if (keyword.includes(" ") || keyword.includes("-") || keyword.length > 4)
    return texto.includes(keyword);
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("\\b" + escaped + "\\b").test(texto);
}

function containsAnyExt(texto, keywords) {
  return keywords.some((k) => keywordMatchesExt(texto, k));
}

function matchIdiomaExt(textoBruto) {
  const texto = normalizeTextoIdiomaExt(textoBruto);
  if (!texto) return null;
  if (containsAnyExt(texto, MSG_PT_KEYWORDS)) return "Português";
  if (containsAnyExt(texto, MSG_ES_KEYWORDS)) return "Espanhol";
  if (containsAnyExt(texto, MSG_EN_KEYWORDS)) return "Inglês";
  return null;
}

/**
 * MESMA função de src/lib/crm/mensagens.ts (detectarIdiomaContato) — mesma
 * ordem de prioridade (idioma > país > empresa/observações/cargo > fallback
 * Português). A extensão só tem cargo/empresa/observacoes disponíveis
 * (contato da extensão não inclui pais/idioma — ver CONTATOS_SELECT,
 * background.js), então os dois primeiros níveis são sempre no-op aqui —
 * ainda assim mantidos, para a função ficar estruturalmente idêntica à do CRM
 * e nunca divergir se esses campos forem adicionados no futuro.
 */
function detectarIdiomaContatoExt(contato) {
  const c = contato || {};
  // "Português" tratado como "não informado" — MESMA regra de
  // detectarIdiomaContato (mensagens.ts): é o default de importação em 100%
  // dos contatos reais, nunca uma reclassificação humana confirmada. Nunca
  // afeta a escolha MANUAL do seletor da extensão (state.idiomaConviteEscolha),
  // que sempre vence antes mesmo de chegar aqui.
  const porIdioma = c.idioma && c.idioma !== "Português" ? matchIdiomaExt(c.idioma) : null;
  if (porIdioma) return porIdioma;
  const porPais = c.pais ? matchIdiomaExt(c.pais) : null;
  if (porPais) return porPais;
  const porFallback =
    (c.empresa && matchIdiomaExt(c.empresa)) ||
    (c.observacoes && matchIdiomaExt(c.observacoes)) ||
    (c.cargo && matchIdiomaExt(c.cargo)) ||
    null;
  if (porFallback) return porFallback;
  return "Português";
}

/**
 * MESMA função de src/lib/crm/mensagens.ts (gerarMensagemConexaoPadrao) —
 * nome (primeiro nome, obrigatório) + empresa (opcional, cai no template sem
 * empresa se ausente/vazia) + idioma (PT/ES/EN — escolhido pelo seletor do
 * botão "Copiar convite", default = detectarIdiomaContatoExt). `null` quando
 * nem o nome pode ser determinado com segurança — quem chama decide o estado
 * (ver atualizarBotaoCopiarConvite, content.js), nunca copia mensagem quebrada.
 */
function gerarMensagemConexaoPadraoExt(dados, idioma) {
  const nome = primeiroNomeExt(dados && dados.nome);
  if (!nome) return null;
  const idiomaFinal = idioma || "Português";
  const empresa = ((dados && dados.empresa) || "").trim();
  const template = empresa
    ? MSG_TEMPLATE_CONEXAO_PADRAO[idiomaFinal]
    : MSG_TEMPLATE_CONEXAO_SEM_EMPRESA[idiomaFinal];
  return interpolarTemplateSimplesExt(template, { NOME: nome, EMPRESA: empresa });
}

/** MESMA função de src/lib/crm/mensagens.ts (gerarMensagemPrimeiroContato) — mensagem de ABORDAGEM pós-aceite (botão "Copiar abordagem"), nome + empresa interpolados. */
function gerarMensagemPrimeiroContatoExt(dados, idioma) {
  const nome = primeiroNomeExt(dados && dados.nome);
  if (!nome) return null;
  const idiomaFinal = idioma || "Português";
  const empresa = ((dados && dados.empresa) || "").trim();
  const template = empresa
    ? MSG_TEMPLATE_PRIMEIRO_CONTATO[idiomaFinal]
    : MSG_TEMPLATE_PRIMEIRO_CONTATO_SEM_EMPRESA[idiomaFinal];
  return interpolarTemplateSimplesExt(template, { NOME: nome, EMPRESA: empresa });
}

/** MESMA função de src/lib/crm/mensagens.ts (gerarMensagemConviteReuniao) — "Convite Reunião" (botão "Copiar Convite Reunião"), nome + empresa interpolados, mesmo contrato de gerarMensagemPrimeiroContatoExt. */
function gerarMensagemConviteReuniaoExt(dados, idioma) {
  const nome = primeiroNomeExt(dados && dados.nome);
  if (!nome) return null;
  const idiomaFinal = idioma || "Português";
  const empresa = ((dados && dados.empresa) || "").trim();
  const template = empresa
    ? MSG_TEMPLATE_CONVITE_REUNIAO[idiomaFinal]
    : MSG_TEMPLATE_CONVITE_REUNIAO_SEM_EMPRESA[idiomaFinal];
  return interpolarTemplateSimplesExt(template, { NOME: nome, EMPRESA: empresa });
}

// ---------------------------------------------------------------------------
// Auxiliares de identidade reaproveitados pelo resolvedor robusto (mais
// abaixo, resolverContatoRobustoExt — espelho de resolverContato.ts).
// ---------------------------------------------------------------------------

const CONECTORES_NOME_EXT = new Set(["de", "da", "do", "dos", "das", "e"]);

// Títulos/credenciais puramente acadêmicos — nunca usados como sobrenome.
// Deliberadamente SEM Jr./Júnior/Filho/Neto (ver identidadeNome.ts: são
// sufixos genealógicos ambíguos que também funcionam como parte real do
// sobrenome — o caso real desta tarefa, "Adilson Júnior", tem "Júnior" como
// sobrenome de exibição, não um título a descartar).
const TITULOS_ACADEMICOS_EXT = [
  "ph\\.?d\\.?",
  "m\\.?sc\\.?",
  "b\\.?sc\\.?",
  "c\\.?sc\\.?",
  "mba",
  "pmp®?",
  "csc\\.?",
  "eng\\.?°?a?",
  "dra?\\.",
].sort((a, b) => b.length - a.length);
const REGEX_TITULOS_EXT = new RegExp(
  `(^|[\\s,.]+)(${TITULOS_ACADEMICOS_EXT.join("|")})(?=$|[\\s,.]+)`,
  "giu",
);

/** Remove só títulos acadêmicos (MSc/MBA/PhD/Dr./Eng./PMP/CSc.) — MESMA regra de identidadeNome.ts (removerTitulosAcademicos). Nunca remove Júnior/Filho/Neto. */
function removerTitulosAcademicosExt(nome) {
  if (!nome) return null;
  const v = nome
    .normalize("NFKC")
    .replace(REGEX_TITULOS_EXT, " ")
    .replace(/\s*,\s*,+/g, ",")
    .replace(/[\s,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return v || null;
}

// Sufixos jurídicos comuns — removidos só na chave "solta" de empresa, nunca
// na chave estrita (normalizeEmpresaChaveExt, que espelha
// empresas.nome_normalizado). MESMA lista de identidadeEmpresa.ts.
const SUFIXOS_JURIDICOS_EXT = [
  "s\\.?a\\.?",
  "ltda\\.?",
  "eireli",
  "me",
  "epp",
  "sociedade anônima",
  "sociedade limitada",
  "inc\\.?",
  "corp\\.?",
  "corporation",
  "llc",
  "ltd\\.?",
  "co\\.?",
  "company",
  "group",
  "holding",
];
const REGEX_SUFIXO_JURIDICO_EXT = new RegExp(
  `\\b(${SUFIXOS_JURIDICOS_EXT.join("|")})\\b\\.?\\s*$`,
  "gi",
);

/** Chave "solta" de empresa (sem pontuação/sufixo jurídico) — só sinal de pontuação, nunca decide sozinho equivalência. MESMA regra de identidadeEmpresa.ts (normalizarEmpresaChaveComparacao). */
function normalizarEmpresaChaveComparacaoExt(nome) {
  if (!nome) return null;
  // NFD + remoção de diacríticos: estava faltando aqui e existia no TS
  // (identidadeEmpresa.ts), então "Mineração" e "Mineracao" eram tratadas como
  // empresas diferentes só nesta extensão. Divergência de espelho, corrigida
  // pelo teste de equivalência de resolverContatoRobustoExt.
  let v = nome.normalize("NFKC").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  for (let i = 0; i < 3; i++) {
    const sem = v.replace(REGEX_SUFIXO_JURIDICO_EXT, "").trim();
    if (sem === v) break;
    v = sem;
  }
  v = v
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return v || null;
}

// ---------------------------------------------------------------------------
// RESOLVEDOR ROBUSTO DE CONTATO — espelho fiel de src/lib/crm/resolverContato.ts.
//
// É ESTE que o caminho operacional usa (background.js, handleGetContact).
//
// Por que o espelho e não um import: este arquivo é script clássico, carregado
// por content_scripts e por importScripts() no service worker — não há bundler
// nem módulos ES aqui. A garantia de que os dois lados decidem igual vem do
// teste de equivalência em src/lib/crm/resolverContato-paridade.test.ts, que
// roda ESTE arquivo num sandbox `vm` e compara caso a caso com o TS.
//
// Prefixo `rc` nos auxiliares porque as versões `...Ext` já existentes acima
// pertencem ao outro espelho e têm normalização levemente diferente (por
// exemplo, tokens sem remover pontuação). Reaproveitar as erradas quebraria a
// equivalência em silêncio.
// ---------------------------------------------------------------------------

/** normalizarNomeEstrito de identidadeNome.ts: sem acento, sem pontuação, minúsculo. */
function rcNormalizarNomeEstrito(nome) {
  if (!nome) return null;
  const base = String(nome)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  const v = base
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return v || null;
}

/** tokensSignificativosNome de identidadeNome.ts (sobre a chave ESTRITA). */
function rcTokensSignificativos(nome) {
  const base = rcNormalizarNomeEstrito(nome);
  if (!base) return [];
  return base.split(" ").filter((t) => t.length > 1 && !CONECTORES_NOME_EXT.has(t));
}

/** similaridadeNomes de identidadeNome.ts — Jaccard sobre tokens sem títulos. */
function rcSimilaridadeNomes(nomeA, nomeB) {
  const a = new Set(rcTokensSignificativos(removerTitulosAcademicosExt(nomeA || "") || nomeA));
  const b = new Set(rcTokensSignificativos(removerTitulosAcademicosExt(nomeB || "") || nomeB));
  if (a.size === 0 || b.size === 0) return 0;
  let intersecao = 0;
  for (const t of a) if (b.has(t)) intersecao++;
  const uniao = a.size + b.size - intersecao;
  return uniao === 0 ? 0 : intersecao / uniao;
}

/**
 * nomesMuitoDiferentes de identidadeNome.ts — zero token em comum, com os dois
 * lados tendo tokens. NÃO confundir com nomesMuitoDiferentesExt acima, que
 * espelha importMinimo.ts (palavras de 3+ letras) e responde diferente.
 */
function rcNomesMuitoDiferentes(nomeA, nomeB) {
  return (
    rcSimilaridadeNomes(nomeA, nomeB) === 0 &&
    rcTokensSignificativos(nomeA).length > 0 &&
    rcTokensSignificativos(nomeB).length > 0
  );
}

/** assinaturaReduzida de identidadeNome.ts — "a.silva". */
function rcAssinaturaReduzida(nome) {
  const tokens = rcTokensSignificativos(nome);
  if (tokens.length === 0) return null;
  return `${tokens[0][0]}.${tokens[tokens.length - 1]}`;
}

/** normalizeEmailChave de dedupe.ts. */
function rcNormalizarEmail(raw) {
  if (!raw) return null;
  const v = String(raw).trim().toLowerCase();
  return v || null;
}

/** normalizarTelefoneChave de resolverContato.ts — 8 últimos dígitos. */
function rcNormalizarTelefone(raw) {
  const digitos = String(raw == null ? "" : raw).replace(/\D/g, "");
  if (digitos.length < 8) return null;
  return digitos.slice(-8);
}

/** Evidencias nomeadas — MESMAS strings de resolverContato.ts. */
const RC_EVID_SLUG_EXATO = "mesmo perfil do LinkedIn (slug idêntico após normalizar)";
const RC_EVID_SLUG_EQUIVALENTE = "slug do LinkedIn equivalente (varia só acento/pontuação)";
const RC_EVID_EMAIL = "mesmo e-mail";
const RC_EVID_TELEFONE = "mesmo telefone";
const RC_EVID_NOME_EMPRESA = "mesmo nome na mesma empresa";
const RC_EVID_NOME = "mesmo nome";
const RC_EVID_ASSINATURA = "mesmo primeiro e último nome";
const RC_EVID_CARGO = "mesmo cargo";

/** Conflitos nomeados — MESMAS strings de resolverContato.ts. */
const RC_CONFLITO_NOME_DIFERENTE = "nome completamente diferente";
const RC_CONFLITO_EMAIL_DIFERENTE = "e-mail diferente";
const RC_CONFLITO_EMPRESA_DIFERENTE = "empresa diferente da cadastrada";
const RC_CONFLITO_LINKEDIN_DIFERENTE = "URL de LinkedIn diferente";

/** PESO de resolverContato.ts — qualquer mudança aqui quebra a paridade. */
const RC_PESO = {
  slugExato: 1,
  slugChaveComparacao: 0.95,
  email: 0.95,
  telefone: 0.8,
  nomeMaisEmpresa: 0.8,
  nomeAssinatura: 0.55,
  similaridadeNome: 0.5,
  cargoIgual: 0.1,
};

/**
 * resolverContato de src/lib/crm/resolverContato.ts, sem nenhuma consulta.
 *
 * `perfil`: { linkedin, nome, email, telefone, cargo, empresaNome }
 * `candidatos`: [{ id, nome, linkedin, linkedin_normalizado, email, telefone,
 *                  cargo, empresa_id, empresaNome }]
 *
 * Vinculação automática exige DUAS coisas: confiança alta E ausência de
 * conflito. Slug igual com nome totalmente diferente é perfil reciclado ou
 * colagem errada — vincular sobrescreveria a pessoa errada.
 */
function resolverContatoRobustoExt(perfil, candidatos) {
  const vazio = {
    confianca: "nao_encontrado",
    contatoId: null,
    candidatos: [],
    exigeConfirmacao: false,
  };
  const lista = Array.isArray(candidatos) ? candidatos : [];
  if (!lista.length) return vazio;

  const obsSlug = extrairSlugLinkedin(perfil.linkedin);
  const obsSlugChave = obsSlug ? calcularChaveComparacaoSlug(obsSlug) : null;
  const obsEmail = rcNormalizarEmail(perfil.email);
  const obsTelefone = rcNormalizarTelefone(perfil.telefone);
  const obsNome = rcNormalizarNomeEstrito(perfil.nome);
  const obsAssinatura = rcAssinaturaReduzida(perfil.nome);
  const obsEmpresa = normalizarEmpresaChaveComparacaoExt(perfil.empresaNome);
  const obsCargo = normalizarEmpresaChaveComparacaoExt(perfil.cargo);

  const avaliados = [];

  for (const c of lista) {
    const evidencias = [];
    const conflitos = [];
    let score = 0;

    const candSlug = extrairSlugLinkedin(c.linkedin_normalizado || c.linkedin);
    if (obsSlug && candSlug) {
      if (obsSlug === candSlug) {
        evidencias.push(RC_EVID_SLUG_EXATO);
        score = Math.max(score, RC_PESO.slugExato);
      } else {
        const candChave = calcularChaveComparacaoSlug(candSlug);
        if (obsSlugChave && candChave && obsSlugChave === candChave) {
          evidencias.push(RC_EVID_SLUG_EQUIVALENTE);
          score = Math.max(score, RC_PESO.slugChaveComparacao);
        }
      }
    }

    const candEmail = rcNormalizarEmail(c.email);
    if (obsEmail && candEmail && obsEmail === candEmail) {
      evidencias.push(RC_EVID_EMAIL);
      score = Math.max(score, RC_PESO.email);
    }

    const candTelefone = rcNormalizarTelefone(c.telefone);
    if (obsTelefone && candTelefone && obsTelefone === candTelefone) {
      evidencias.push(RC_EVID_TELEFONE);
      score = Math.max(score, RC_PESO.telefone);
    }

    const candNome = rcNormalizarNomeEstrito(c.nome);
    const mesmoNome = Boolean(obsNome && candNome && obsNome === candNome);
    const candEmpresa = normalizarEmpresaChaveComparacaoExt(c.empresaNome);
    if (mesmoNome && obsEmpresa && candEmpresa && obsEmpresa === candEmpresa) {
      evidencias.push(RC_EVID_NOME_EMPRESA);
      score = Math.max(score, RC_PESO.nomeMaisEmpresa);
    } else if (mesmoNome) {
      evidencias.push(RC_EVID_NOME);
      score = Math.max(score, RC_PESO.similaridadeNome);
    } else {
      const candAssinatura = rcAssinaturaReduzida(c.nome);
      if (obsAssinatura && candAssinatura && obsAssinatura === candAssinatura) {
        evidencias.push(RC_EVID_ASSINATURA);
        score = Math.max(score, RC_PESO.nomeAssinatura);
      } else {
        const sim = rcSimilaridadeNomes(perfil.nome, c.nome);
        if (sim >= 0.7) {
          evidencias.push(`nome ${Math.round(sim * 100)}% similar`);
          score = Math.max(score, RC_PESO.similaridadeNome * sim);
        }
      }
    }

    const candCargo = normalizarEmpresaChaveComparacaoExt(c.cargo);
    if (evidencias.length && obsCargo && candCargo && obsCargo === candCargo) {
      evidencias.push(RC_EVID_CARGO);
      score = Math.min(1, score + RC_PESO.cargoIgual);
    }

    if (evidencias.length) {
      if (perfil.nome && c.nome && rcNomesMuitoDiferentes(perfil.nome, c.nome)) {
        conflitos.push(RC_CONFLITO_NOME_DIFERENTE);
      }
      if (obsEmail && candEmail && obsEmail !== candEmail)
        conflitos.push(RC_CONFLITO_EMAIL_DIFERENTE);
      if (obsEmpresa && candEmpresa && obsEmpresa !== candEmpresa) {
        conflitos.push(RC_CONFLITO_EMPRESA_DIFERENTE);
      }
      if (obsSlug && candSlug && obsSlug !== candSlug)
        conflitos.push(RC_CONFLITO_LINKEDIN_DIFERENTE);
      avaliados.push({ contatoId: c.id, nome: c.nome, score, evidencias, conflitos });
    }
  }

  if (!avaliados.length) return vazio;

  avaliados.sort((a, b) => b.score - a.score);
  let topo = avaliados[0];

  const empatados = avaliados.filter((a) => Math.abs(a.score - topo.score) < 0.05);
  if (empatados.length > 1) {
    // Única exceção ao empate: dois candidatos empatados por um sinal que os
    // dois compartilham (o mesmo slug — a coluna não tem índice único e colide
    // de verdade), e só UM deles com o nome exatamente igual. Nome parecido
    // não conta. MESMA regra de resolverContato.ts.
    const comNomeExato = avaliados.filter(
      (c) =>
        Math.abs(c.score - topo.score) < 0.05 &&
        (c.evidencias.indexOf(RC_EVID_NOME) !== -1 ||
          c.evidencias.indexOf(RC_EVID_NOME_EMPRESA) !== -1),
    );
    if (comNomeExato.length !== 1) {
      return {
        confianca: "ambiguo",
        contatoId: null,
        candidatos: avaliados,
        exigeConfirmacao: true,
      };
    }
    topo = comNomeExato[0];
  }

  if (topo.conflitos.length > 0) {
    return {
      confianca: topo.score >= RC_PESO.slugChaveComparacao ? "provavel" : "possivel",
      contatoId: null,
      candidatos: avaliados,
      exigeConfirmacao: true,
    };
  }

  if (topo.score >= RC_PESO.slugChaveComparacao) {
    return {
      confianca: "confirmado",
      contatoId: topo.contatoId,
      candidatos: avaliados,
      exigeConfirmacao: false,
    };
  }
  if (topo.score >= 0.7) {
    return {
      confianca: "provavel",
      contatoId: null,
      candidatos: avaliados,
      exigeConfirmacao: true,
    };
  }
  return { confianca: "possivel", contatoId: null, candidatos: avaliados, exigeConfirmacao: true };
}

/**
 * vinculoAutomaticoPermitido de resolverContato.ts — a política de "posso
 * vincular sem perguntar?" mora no domínio, não aqui, porque CRM e extensão
 * gravam no mesmo Supabase.
 *
 * O caso que justifica ela existir: mesmo LinkedIn, empresa diferente da
 * cadastrada = troca de emprego, não outra pessoa. Barrar aí obrigaria o
 * operador a reconfirmar todo contato que mudou de empresa. Nome completamente
 * diferente barra sempre.
 */
function rcVinculoAutomaticoPermitido(res) {
  if (res.confianca === "confirmado") return true;
  if (res.confianca !== "provavel") return false;
  if (res.candidatos.length !== 1) return false;
  const unico = res.candidatos[0];
  if (unico.conflitos.indexOf(RC_CONFLITO_NOME_DIFERENTE) !== -1) return false;
  return unico.evidencias.some((e) => e.indexOf("LinkedIn") !== -1);
}

// STATUS_CONTATO:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/situacao.ts
// (STATUS_ABORDAGEM_OFICIAIS/STATUS_ABORDAGEM_ALIASES) e constants.ts
// (PRIORIDADE_CONTATO), a fonte única real do CRM. Para atualizar, edite
// esses arquivos e rode: npm run sync:extension-status
const STATUS_OFICIAIS = [
  "Não conectado",
  "Convite enviado",
  "Conectado",
  "Em nutrição",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Perdido",
  "Ganho",
];
const PRIORIDADE_OFICIAIS = ["Alta", "Média", "Baixa", "Descartar"];
const STATUS_ALIASES_NORMALIZACAO = {
  "Não conectado": [
    "Não conectado",
    "Não abordado",
    "Não iniciado",
    "Iniciado",
    "A iniciar",
    "Sem abordagem",
    "Não abordado/iniciado",
  ],
  "Convite enviado": [
    "Convite enviado",
    "Convite enviado/conectado",
    "Convites enviados",
    "Não aceitou",
    "Nao aceitou",
    "Convite não aceito",
    "Convite recusado",
    "Ainda não aceitou",
  ],
  Conectado: ["Conectado", "Conexão aceita", "Convite aceito", "Conectado aguardando mensagem"],
  "Em nutrição": [
    "Em nutrição",
    "Abordado",
    "1º MENSAGEM ENVIADA",
    "Mensagem enviada",
    "Enviado",
    "Mensagem enviada LinkedIn",
    "Mensagens enviadas",
    "2º MENSAGEM ENVIADA",
    "Segunda mensagem enviada",
    "2a mensagem enviada",
    "Segunda mensagem",
    "Follow-up de mensagem enviado",
    "E-mail enviado",
    "Email enviado",
    "Follow-up necessário",
    "Follow-up necessario",
    "Follow up necessario",
    "Follow up",
    "Follow-up",
  ],
  "Em agendamento": ["Em agendamento", "Apresentação enviada", "Apresentacao enviada"],
  Agendado: ["Agendado", "Reunião agendada", "Reuniao agendada"],
  "Em proposta": ["Em proposta", "Reunião realizada", "Reuniao realizada", "Oportunidade criada"],
  Perdido: [
    "Perdido",
    "Fechado — Perdido",
    "Fechado - Perdido",
    "Cliente recusou",
    "Oportunidade perdida",
    "Sem interesse",
    "Não tem interesse",
    "Não têm interesse",
    "Não possui interesse",
    "Não demonstrou interesse",
    "Sem fit",
    "Fora do perfil",
    "Sem aderência",
    "Sem sinergia",
  ],
  Ganho: ["Ganho", "Cliente", "Fechado — Ganho", "Fechado - Ganho"],
};
const MOTIVOS_PERDA = [
  "sem_fit",
  "sem_interesse",
  "sem_resposta",
  "concorrente",
  "orcamento_cancelado",
  "projeto_suspenso",
  "saiu_da_empresa",
  "nao_e_decisor",
  "solucao_interna",
  "retornar_depois",
  "outro",
];
const MOTIVO_PERDA_LABEL = {
  sem_fit: "Sem fit",
  sem_interesse: "Sem interesse",
  sem_resposta: "Sem resposta",
  concorrente: "Optou por concorrente",
  orcamento_cancelado: "Orçamento cancelado ou indisponível",
  projeto_suspenso: "Projeto suspenso ou adiado",
  saiu_da_empresa: "Contato deixou a empresa",
  nao_e_decisor: "Não é o decisor",
  solucao_interna: "Solução desenvolvida internamente",
  retornar_depois: "Retornar depois",
  outro: "Outro",
};
// STATUS_CONTATO:GENERATED:END

// AREA_CONTATO:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/constants.ts
// (AREAS) e src/lib/crm/areaClassifier.ts (dicionário multilíngue), a
// fonte única real do CRM. Para atualizar, edite esses arquivos e rode:
// npm run sync:extension-area
const AREAS_OFICIAIS = [
  "Operações",
  "Planejamento",
  "Engenharia",
  "Projetos",
  "TI/Inovação",
  "Melhoria Contínua/Excelência Operacional",
  "Procurement/Suprimentos",
  "Outro",
];
const AREA_TERMOS = {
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
    "serviços técnicos",
    "servicos tecnicos",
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
    "mantenimiento",
    "confiabilidad",
    "logística de",
    "servicios técnicos",
    "servicios tecnicos",
    "maintenance",
    "reliability",
    "logistics",
    "technical services",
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
    "superintendent of mine operations",
    "mine operations manager",
    "mine operations supervisor",
    "open pit operations",
    "operations supervisor",
    "superintendente de operações",
    "superintendente de operacoes",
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
    "production planning",
    "operations planning",
    "sales & operations planning",
    "supply planning",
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
    "engenheiro de processos",
    "engenheira de processos",
    "diretor de engenharia",
    "diretora de engenharia",
    "ingeniería industrial",
    "ingenieria industrial",
    "ingeniería de procesos",
    "ingenieria de procesos",
    "process engineer",
    "mechanical engineer",
    "electrical engineer",
    "industrial engineer",
    "industrial engineering",
    "mechanical engineering",
    "electrical engineering",
    "civil engineering",
    "automation engineering",
    "automation engineer",
    "production engineering",
    "manufacturing engineer",
    "manufacturing engineering",
    "metallurgy manager",
    "gerente de metalurgia",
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
    "project engineering manager",
    "program management",
    "portfolio management",
    "capex projects",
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
    "especialista em melhoria contínua",
    "especialista em melhoria continua",
    "mejora continua",
    "excelencia operativa",
    "especialista en mejora continua",
    "continuous improvement",
    "operational excellence",
    "business excellence",
    "process improvement",
    "lean six sigma",
    "lean manufacturing",
    "black belt",
    "master black belt",
    "lss",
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
  "Procurement/Suprimentos": [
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
    "suprimentos",
    "compras",
    "comprador",
    "compradora",
    "aquisição",
    "aquisicao",
    "aquisições",
    "aquisicoes",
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
    "procurement",
    "purchasing",
    "sourcing",
    "buyer",
    "supply chain",
    "supply",
    "scm",
  ],
};
const AREA_PESO_SIGLA_FORTE = {
  pmo: 0.75,
  "s&op": 0.75,
  sop: 0.75,
  lss: 0.75,
  scm: 0.75,
  capex: 0.75,
  pcp: 0.75,
};
// AREA_CONTATO:GENERATED:END

function isStatusOficial(status) {
  return STATUS_OFICIAIS.includes(status);
}

function isPrioridadeOficial(prioridade) {
  return PRIORIDADE_OFICIAIS.includes(prioridade);
}

function isAreaOficial(area) {
  return AREAS_OFICIAIS.includes(area);
}

/**
 * Mesma normalização de src/lib/crm/areaClassifier.ts (normalizarTextoProfissional)
 * — minúsculas, sem acento, pontuação irrelevante removida, espaços colapsados.
 * Escrita à mão aqui (não há bundler na extensão para importar a função real).
 */
function normalizarTextoProfissionalExt(texto) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s&/-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Siglas curtas mas inequívocas (AREA_PESO_SIGLA_FORTE — PMO/S&OP/LSS/SCM/
 * CAPEX/PCP) pesam como termo composto, não como palavra isolada — auditoria
 * de 2026-08-13, espelho de PESO_SIGLA_FORTE em areaClassifier.ts.
 */
function pesoPorTamanhoExt(termo) {
  const chave = termo.trim().toLowerCase();
  if (chave in AREA_PESO_SIGLA_FORTE) return AREA_PESO_SIGLA_FORTE[chave];
  const palavras = termo.trim().split(/\s+/).length;
  if (palavras >= 3) return 0.95;
  if (palavras === 2) return 0.75;
  return 0.5;
}

function termoApareceExt(textoNormalizado, termo) {
  if (termo.includes(" ") || termo.length > 4) return textoNormalizado.includes(termo);
  const escaped = termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(textoNormalizado);
}

/**
 * Sugestão de área a partir do cargo — mesmo dicionário e mesmo critério de
 * peso (expressão completa > composta > isolada) de inferirAreaPorCargo em
 * src/lib/crm/areaClassifier.ts, simplificado para só cargo (a extensão só
 * precisa sugerir, quem decide de fato é sempre o cargo salvo no CRM). Nunca
 * chama API externa; roda 100% local, sobre AREA_TERMOS (gerado). Retorna
 * "Outro" quando nenhum termo aparece — nunca inventa uma área real sem indício.
 */
function sugerirAreaPorCargo(cargo) {
  if (!cargo || !cargo.trim()) return "Outro";
  const texto = normalizarTextoProfissionalExt(cargo);
  let melhorArea = null;
  let melhorScore = 0;
  for (const area of Object.keys(AREA_TERMOS)) {
    for (const termo of AREA_TERMOS[area]) {
      const termoNormalizado = normalizarTextoProfissionalExt(termo);
      if (!termoApareceExt(texto, termoNormalizado)) continue;
      const score = pesoPorTamanhoExt(termo);
      if (score > melhorScore) {
        melhorScore = score;
        melhorArea = area;
      }
    }
  }
  return melhorArea || "Outro";
}

// Mesma normalização de chave de situacao.ts (normalizarChave) — remove
// acentos, baixa a caixa, colapsa espaços — para o mapa de aliases abaixo
// reconhecer variações de grafia (não só a grafia antiga exata).
function normalizarChaveStatus(v) {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const STATUS_ALIASES_MAP = new Map();
for (const oficial of Object.keys(STATUS_ALIASES_NORMALIZACAO)) {
  for (const variante of STATUS_ALIASES_NORMALIZACAO[oficial]) {
    STATUS_ALIASES_MAP.set(normalizarChaveStatus(variante), oficial);
  }
}

/**
 * Normaliza um status de contato (qualquer grafia/variação conhecida) para o
 * valor oficial — mesma régua e mesmo fallback de situacao.ts:
 * normalizarStatusAbordagem (valor vazio/desconhecido cai em "Não conectado").
 * Usar quando o valor ainda não é garantidamente um status já validado (ex.:
 * dado importado) — para status já salvo no CRM, ver normalizarStatusParaExibicao.
 */
function normalizarStatusAbordagem(status) {
  if (!status) return "Não conectado";
  const chave = normalizarChaveStatus(status);
  if (!chave) return "Não conectado";
  return STATUS_ALIASES_MAP.get(chave) || "Não conectado";
}

/** Resolve o status ATUAL de exibição de um contato JÁ CADASTRADO no CRM — se vier
 * uma grafia antiga/variação conhecida (banco ainda não migrado), mostra/realça
 * como o nome novo equivalente, SEM alterar o dado salvo. Diferente de
 * normalizarStatusAbordagem: nunca coage um valor desconhecido para "Não
 * conectado" (um status real, só não reconhecido pela lista de aliases, deve
 * continuar aparecendo como está — nunca mentir que o contato "não foi conectado"). */
function normalizarStatusParaExibicao(status) {
  if (!status) return status;
  const chave = normalizarChaveStatus(status);
  return STATUS_ALIASES_MAP.get(chave) || status;
}

/**
 * Mesma regra do CRM principal (situacao.ts: isContatoIniciado) — qualquer
 * status diferente de "Não conectado" conta como abordagem comercial já iniciada.
 */
function statusIndicaAbordagem(status) {
  return status !== "Não conectado";
}

/** "YYYY-MM-DD" de hoje em fuso LOCAL — mesma implementação de atividades.ts (hojeISO).
 * Nunca usar toISOString() aqui: ele converte para UTC e erra a data perto da
 * virada do dia no fuso do usuário (ex.: 22h no Brasil já é o dia seguinte em UTC). */
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Soma dias a uma data "YYYY-MM-DD" em fuso local, sem tocar em nenhum Date externo
 * (o Date criado aqui é local à função). Mesma implementação de atividades.ts (somarDias). */
function somarDias(dataISO, dias) {
  const [y, m, d] = dataISO.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

// CADENCIA_CONTATO:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/atividades.ts
// (STATUS_COM_CADENCIA_AUTOMATICA, calcularProximoFollowupPorStatus,
// getRotuloReagendarCadencia), a fonte única real do CRM. Para atualizar,
// edite esse arquivo e rode: npm run sync:extension-cadencia
const STATUS_COM_CADENCIA_AUTOMATICA = [
  "Convite enviado",
  "Não aceitou",
  "Conectado",
  "Em agendamento",
  "Apresentação enviada",
];
const DIAS_CADENCIA_POR_STATUS = {
  "Convite enviado": 2,
  "Não aceitou": 7,
  Conectado: 2,
  "Em agendamento": 7,
  "Apresentação enviada": 7,
};
const ROTULO_REAGENDAR_POR_STATUS = {
  "Convite enviado": "Ainda não aceitou — reagendar +2 dias",
  "Não aceitou": "Ainda não aceitou — reagendar +7 dias",
  Conectado: "Ainda sem primeira mensagem — reagendar +2 dias",
  "Em agendamento": "Ainda sem confirmação da agenda — reagendar +7 dias",
  "Apresentação enviada": "Ainda sem resposta — reagendar +7 dias",
};
// CADENCIA_CONTATO:GENERATED:END

// ---------------------------------------------------------------------------
// MODELO COMERCIAL — espelho de src/lib/crm/modeloComercial.ts
// (derivarModeloComercial + acoesSugeridas).
//
// Todas as LISTAS vêm do bloco MODELO_COMERCIAL:GENERATED abaixo, gerado da
// fonte real do CRM. Só o fluxo de controle é escrito à mão aqui, porque
// fluxo de controle não dá para gerar — e é comparado caso a caso com o TS em
// src/lib/crm/modeloComercialSync.test.ts.
//
// Por que existe: sem isto o painel do LinkedIn só sabia mostrar
// `contatos.status`, a régua LEGADA que o próprio CRM trata como fallback. O
// operador via "1º MENSAGEM ENVIADA" onde o CRM já dizia "apresentação enviada,
// sem abordagem comercial, aguardando resposta".
//
// HIERARQUIA DE CONFIANÇA (nunca inverter): evento > status > ausente. A origem
// viaja junto com cada marco; a UI nunca deve mostrar algo derivado do status
// legado com a mesma confiança de um evento registrado.
// ---------------------------------------------------------------------------

// MODELO_COMERCIAL:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/modeloComercial.ts,
// situacao.ts, constants.ts e verificacoesAceite.ts, a fonte única real do
// CRM. Para atualizar, edite esses arquivos e rode:
// npm run sync:extension-modelo
const MC_TIPOS_EVENTO = [
  "convite_enviado",
  "conexao_aceita",
  "apresentacao_enviada",
  "follow_up_apresentacao_enviado",
  "resposta_recebida",
  "portfolio_solicitado",
  "portfolio_enviado",
  "follow_up_portfolio_enviado",
  "retorno_portfolio_recebido",
  "abordagem_comercial_enviada",
  "follow_up_abordagem_enviado",
  "material_enviado",
  "email_enviado",
  "ligacao_realizada",
  "reuniao_agendada",
  "reuniao_realizada",
];
const MC_LABEL_EVENTO = {
  convite_enviado: "Convite de conexão",
  conexao_aceita: "Conexão aceita",
  apresentacao_enviada: "Mensagem de apresentação enviada",
  follow_up_apresentacao_enviado: "Follow-up da apresentação enviado",
  resposta_recebida: "Resposta recebida",
  portfolio_solicitado: "Portfólio solicitado",
  portfolio_enviado: "Portfólio enviado",
  follow_up_portfolio_enviado: "Follow-up do portfólio enviado",
  retorno_portfolio_recebido: "Retorno do portfólio recebido",
  abordagem_comercial_enviada: "Abordagem inicial",
  follow_up_abordagem_enviado: "Follow-up da abordagem enviado",
  material_enviado: "Envio de material",
  email_enviado: "E-mail enviado",
  ligacao_realizada: "Ligação",
  reuniao_agendada: "Reunião agendada",
  reuniao_realizada: "Reunião realizada",
};
const MC_ALIASES_EVENTO = {
  convite_enviado: ["convite enviado", "conviteenviado", "convite"],
  conexao_aceita: ["conexão aceita", "conexao aceita", "convite aceito", "conexao-aceita"],
  apresentacao_enviada: [
    "mensagem de apresentação enviada",
    "mensagem de apresentacao enviada",
    "apresentação enviada",
    "apresentacao enviada",
    "apresentacao-enviada",
  ],
  follow_up_apresentacao_enviado: [
    "follow-up da apresentação enviado",
    "follow up da apresentacao enviado",
    "followup apresentacao",
    "follow-up-apresentacao",
  ],
  abordagem_comercial_enviada: [
    "abordagem comercial enviada",
    "abordagem comercial direta enviada",
    "abordagem-comercial",
    "abordagem comercial",
  ],
  follow_up_abordagem_enviado: [
    "follow-up da abordagem enviado",
    "follow up da abordagem enviado",
    "followup abordagem",
    "follow-up-abordagem",
  ],
  resposta_recebida: ["resposta recebida", "respondeu", "resposta"],
  portfolio_solicitado: [
    "portfólio solicitado",
    "portfolio solicitado",
    "pediu portfólio",
    "pediu portfolio",
    "solicitou portfólio",
    "solicitou portfolio",
  ],
  portfolio_enviado: [
    "portfólio enviado",
    "portfolio enviado",
    "envio de portfólio",
    "envio de portfolio",
  ],
  follow_up_portfolio_enviado: [
    "follow-up do portfólio enviado",
    "follow up do portfolio enviado",
    "followup portfolio",
    "follow-up-portfolio",
  ],
  retorno_portfolio_recebido: [
    "retorno do portfólio recebido",
    "retorno do portfolio recebido",
    "retorno portfolio",
    "resposta ao portfólio",
    "resposta ao portfolio",
  ],
  material_enviado: ["material enviado", "envio de apresentação", "envio de apresentacao"],
  email_enviado: ["e-mail enviado", "email enviado"],
  ligacao_realizada: ["ligação realizada", "ligacao realizada", "ligação", "ligacao"],
  reuniao_agendada: ["reunião agendada", "reuniao agendada"],
  reuniao_realizada: ["reunião realizada", "reuniao realizada", "reunião", "reuniao"],
};
const MC_TIPOS_COMUNICACAO_AMBIGUA = [
  "mensagem linkedin",
  "e-mail",
  "ligacao",
  "follow-up",
  "outro",
  "contato de relacionamento",
];
const MC_TIPOS_POS_ABORDAGEM = ["reuniao", "demonstracao", "proposta", "negociacao"];
const MC_STATUS_COM_APRESENTACAO = [
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "Apresentação enviada",
];
const MC_STATUS_COM_CONEXAO = [
  "Conectado",
  "Em nutrição",
  "Apresentação enviada",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Ganho",
  "Abordado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "Respondeu",
  "Em conversa",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
];
const MC_STATUS_PROPOSTA_OBJETIVA = [
  "Agendado",
  "Em proposta",
  "Ganho",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
];
const MC_STATUS_COMUNICACAO_ATIVA_ENVIADA = [
  "Em nutrição",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Ganho",
  "Apresentação enviada",
  "Abordado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "E-mail enviado",
  "Follow-up necessário",
  "Respondeu",
  "Em conversa",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
];
const MC_SITUACAO_POR_STATUS = {
  "Não conectado": "Sem abordagem comercial",
  "Convite enviado": "Sem abordagem comercial",
  Conectado: "Sem abordagem comercial",
  "Em nutrição": "Abordado",
  "Em agendamento": "Abordado",
  Agendado: "Reunião agendada",
  "Em proposta": "Convertido em oportunidade",
  Perdido: "Encerrado",
  Ganho: "Cliente",
};
const MC_SITUACOES = [
  "Sem abordagem comercial",
  "Abordado",
  "Em conversa",
  "Em qualificação",
  "Reunião agendada",
  "Convertido em oportunidade",
  "Encerrado",
  "Cliente",
];
const MC_ACOES_COMERCIAIS = [
  "Enviar convite",
  "Verificar aceite",
  "Enviar mensagem de apresentação",
  "Verificar resposta da apresentação",
  "Enviar follow-up da apresentação",
  "Enviar portfólio",
  "Verificar retorno do portfólio",
  "Enviar follow-up do portfólio",
  "Avaliar abordagem comercial",
  "Enviar abordagem comercial",
  "Verificar resposta da abordagem",
  "Enviar follow-up da abordagem",
  "Responder contato",
  "Agendar reunião",
  "Preparar reunião",
  "Revisar oportunidade",
];
const MC_MAX_VERIFICACOES_ACEITE_CONVITE = 2;
const MC_MAX_VERIFICACOES_ACEITE_AGENDAMENTO = 2;
const MC_SENIORIDADES = [
  "C-Level",
  "VP",
  "Diretor",
  "Head",
  "Superintendente",
  "Gerente",
  "Coordenador",
  "Especialista",
  "Analista",
  "Supervisor",
  "Técnico",
  "Outro",
];
const MC_FONTES = [
  "LinkedIn",
  "Pesquisa manual",
  "Base interna",
  "Indicação",
  "Evento",
  "Site da empresa",
  "PRM Minitab",
  "Outro",
];
const MC_FONTE_PRM_MINITAB = "PRM Minitab";
// MODELO_COMERCIAL:GENERATED:END

/** normalizar() de modeloComercial.ts — sem acento, minúsculo, aparado. */
function mcNormalizar(texto) {
  return String(texto == null ? "" : texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Mapa de reconhecimento: canônico, rótulo humano e aliases -> canônico. */
const MC_MAPA_EVENTOS = (() => {
  const mapa = new Map();
  for (const canonico of MC_TIPOS_EVENTO) {
    mapa.set(mcNormalizar(canonico), canonico);
    mapa.set(mcNormalizar(MC_LABEL_EVENTO[canonico]), canonico);
    for (const alias of MC_ALIASES_EVENTO[canonico] || []) mapa.set(mcNormalizar(alias), canonico);
  }
  return mapa;
})();

/** reconhecerEventoComercial — null quando é tipo genérico/legado. */
function reconhecerEventoComercialExt(tipo) {
  const achado = MC_MAPA_EVENTOS.get(mcNormalizar(tipo));
  return achado === undefined ? null : achado;
}

/** rotuloTipoInteracao — rótulo humano de qualquer tipo, canônico ou legado. */
function rotuloTipoInteracaoExt(tipo) {
  const evento = reconhecerEventoComercialExt(tipo);
  if (evento) return MC_LABEL_EVENTO[evento];
  const rotuloTecnico = rotuloEventoExecucaoCadenciaExt(tipo);
  if (rotuloTecnico) return rotuloTecnico;
  const texto = String(tipo == null ? "" : tipo).trim();
  return texto || "—";
}

const MC_MARCO_AUSENTE = {
  ocorreu: false,
  em: null,
  responsavelId: null,
  canal: null,
  origem: "ausente",
};

function mcMaisRecente(a, b) {
  if (!a) return b;
  return b.data > a.data ? b : a;
}

function mcMarcoDeInteracao(i) {
  return {
    ocorreu: true,
    em: i.data || null,
    responsavelId: i.responsavel_id == null ? null : i.responsavel_id,
    canal: i.canal == null ? null : i.canal,
    origem: "evento",
  };
}

/**
 * Marco derivado do STATUS legado: afirma que o fato ocorreu, mas sem data nem
 * responsável — o status não guarda nenhum dos dois, e preencher com "hoje"
 * seria inventar informação.
 */
function mcMarcoDeStatus() {
  return { ocorreu: true, em: null, responsavelId: null, canal: null, origem: "status" };
}

/**
 * Tipos técnicos de execução de cadência (2026-08-25) — espelho de
 * src/lib/crm/execucaoCadencia.ts (paridade travada em
 * modeloComercialSync.test.ts, mesmo mecanismo de MC_ALIASES_EVENTO acima).
 * Definidos aqui (não em background.js) porque o teste de paridade carrega
 * SÓ este arquivo num sandbox isolado — background.js usa estas mesmas
 * constantes via importScripts, nunca uma cópia própria.
 */
const TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA_EXT = "verificacao_aceite_executada";
const TIPO_EVENTO_FOLLOWUP_REAGENDADO_EXT = "followup_reagendado";
const TIPOS_EVENTO_EXECUCAO_CADENCIA_EXT = [
  TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA_EXT,
  TIPO_EVENTO_FOLLOWUP_REAGENDADO_EXT,
];

function isEventoExecucaoCadenciaExt(tipo) {
  return !!tipo && TIPOS_EVENTO_EXECUCAO_CADENCIA_EXT.includes(tipo);
}

/**
 * Rótulo humano dos tipos técnicos — espelho de LABEL_EVENTO_EXECUCAO_CADENCIA
 * (execucaoCadencia.ts). Sem isto, rotuloTipoInteracaoExt caía no fallback
 * genérico (o slug técnico cru) na linha do tempo bruta do painel
 * (GET_CONTACT_JOURNEY, background.js).
 */
const LABEL_EVENTO_EXECUCAO_CADENCIA_EXT = {
  [TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA_EXT]: "Verificação de aceite (sem retorno)",
  [TIPO_EVENTO_FOLLOWUP_REAGENDADO_EXT]: "Follow-up reagendado",
};

function rotuloEventoExecucaoCadenciaExt(tipo) {
  return isEventoExecucaoCadenciaExt(tipo) ? LABEL_EVENTO_EXECUCAO_CADENCIA_EXT[tipo] : null;
}

/**
 * derivarModeloComercial de src/lib/crm/modeloComercial.ts.
 *
 * `contato`: { status, responsavel_id, proximo_followup, verificacoes_convite,
 *              verificacao_convite_em }
 * `interacoes`: linhas de `interacoes` (tipo, data, canal, responsavel_id,
 *               resultado, proxima_acao, proximo_followup)
 *
 * Lista vazia é o caso NORMAL hoje: tudo sai do status legado, com
 * origem "status", e nenhuma data ou responsável é inventado.
 */
function derivarModeloComercialExt(contato, interacoes) {
  const status = contato.status;
  const lista = Array.isArray(interacoes) ? interacoes : [];
  // Eventos técnicos de execução de cadência NUNCA entram aqui — mesmo
  // motivo de modeloComercial.ts: não são marco comercial e, sem este
  // filtro, dominariam "última interação" por serem os mais frequentes.
  const ordenadas = lista
    .filter((i) => i && i.data && !isEventoExecucaoCadenciaExt(i.tipo))
    .slice()
    .sort((a, b) => (a.data < b.data ? -1 : 1));

  let convite = null;
  let aceite = null;
  let apresentacao = null;
  let followApresentacao = null;
  let abordagem = null;
  let followAbordagem = null;
  let resposta = null;
  let ambigua = null;
  let posAbordagem = null;
  let portfolioSolicitado = null;
  let portfolioEnviado = null;
  let portfolioFollowUp = null;
  let portfolioRetorno = null;

  for (const i of ordenadas) {
    const evento = reconhecerEventoComercialExt(i.tipo);
    if (evento === "convite_enviado") {
      convite = mcMaisRecente(convite, i);
      continue;
    }
    if (evento === "conexao_aceita") {
      aceite = mcMaisRecente(aceite, i);
      continue;
    }
    if (evento === "apresentacao_enviada") {
      apresentacao = mcMaisRecente(apresentacao, i);
      continue;
    }
    if (evento === "follow_up_apresentacao_enviado") {
      followApresentacao = mcMaisRecente(followApresentacao, i);
      continue;
    }
    if (evento === "abordagem_comercial_enviada") {
      abordagem = mcMaisRecente(abordagem, i);
      continue;
    }
    if (evento === "follow_up_abordagem_enviado") {
      followAbordagem = mcMaisRecente(followAbordagem, i);
      continue;
    }
    if (evento === "resposta_recebida") {
      resposta = mcMaisRecente(resposta, i);
      continue;
    }
    // Pedir portfólio é interesse comercial demonstrado PELO CONTATO — e é
    // também uma resposta. Não é abordagem: quem propôs o passo foi ele.
    if (evento === "portfolio_solicitado") {
      portfolioSolicitado = mcMaisRecente(portfolioSolicitado, i);
      resposta = mcMaisRecente(resposta, i);
      continue;
    }
    if (evento === "portfolio_enviado") {
      portfolioEnviado = mcMaisRecente(portfolioEnviado, i);
      continue;
    }
    if (evento === "follow_up_portfolio_enviado") {
      portfolioFollowUp = mcMaisRecente(portfolioFollowUp, i);
      continue;
    }
    if (evento === "retorno_portfolio_recebido") {
      portfolioRetorno = mcMaisRecente(portfolioRetorno, i);
      resposta = mcMaisRecente(resposta, i);
      continue;
    }
    // Reunião não existe sem convite objetivo anterior — comprova abordagem
    // mesmo que o evento da abordagem nunca tenha sido registrado.
    if (evento === "reuniao_agendada" || evento === "reuniao_realizada") {
      posAbordagem = mcMaisRecente(posAbordagem, i);
      continue;
    }
    // Material, e-mail e ligação registram COMUNICAÇÃO sem dizer o teor.
    // Sustentam a dúvida, nunca a afirmação.
    if (
      evento === "material_enviado" ||
      evento === "email_enviado" ||
      evento === "ligacao_realizada"
    ) {
      ambigua = mcMaisRecente(ambigua, i);
      continue;
    }

    const chave = mcNormalizar(i.tipo);
    if (MC_TIPOS_POS_ABORDAGEM.indexOf(chave) !== -1) posAbordagem = mcMaisRecente(posAbordagem, i);
    else if (MC_TIPOS_COMUNICACAO_AMBIGUA.indexOf(chave) !== -1)
      ambigua = mcMaisRecente(ambigua, i);
    if (mcNormalizar(i.resultado) === mcNormalizar("Respondeu"))
      resposta = mcMaisRecente(resposta, i);
  }

  // --- CONEXÃO -------------------------------------------------------------
  const bruto = Number(contato.verificacoes_convite == null ? 0 : contato.verificacoes_convite);
  const verificacoes = Math.max(0, Number.isNaN(bruto) ? 0 : bruto);
  const marcoConvite = convite
    ? mcMarcoDeInteracao(convite)
    : status === "Não conectado"
      ? MC_MARCO_AUSENTE
      : mcMarcoDeStatus();
  const marcoAceite = aceite
    ? mcMarcoDeInteracao(aceite)
    : MC_STATUS_COM_CONEXAO.indexOf(status) !== -1
      ? mcMarcoDeStatus()
      : MC_MARCO_AUSENTE;

  // Bug real corrigido (espelho de modeloComercial.ts): a verificação de
  // aceite NUNCA muda o status do contato — no fluxo real, quem esgota as
  // verificações continua "Convite enviado", nunca passa a "Não aceitou"
  // (legado, só existe em dado antigo pré-contador). Checar o teto só
  // quando status === "Não aceitou" deixava "sem_aceite_encerrado"
  // inalcançável pelo fluxo real. Escopado às duas grafias da família
  // convite (nunca a "Perdido"/outro status com contagem legada parada em
  // número alto por acaso).
  // Bug real corrigido (2026-08-27, espelho de modeloComercial.ts): "Perdido"/
  // "Ganho" são alcançáveis de QUALQUER etapa (inclusive direto de "Convite
  // enviado", sem nunca ter conectado) — sem evento real, "convite_enviado"
  // (afirmação ATIVA de "aguardando aceite") é enganoso para um
  // relacionamento já encerrado. Só suprime o INFERIDO por status
  // (marcoConvite.origem !== "evento") — um convite com evento real nunca é
  // descartado, mesmo após o contato ser perdido.
  const conviteSemEvidenciaRealAposEncerramento =
    (status === "Perdido" || status === "Ganho") && marcoConvite.origem !== "evento";
  let estado;
  if (marcoAceite.ocorreu) estado = "conectado";
  else if (
    (status === "Convite enviado" || status === "Não aceitou") &&
    estaNaCategoriaEspecialVerificacaoExt(verificacoes, status)
  )
    estado = "sem_aceite_encerrado";
  else if (status === "Não aceitou") estado = "nao_aceitou";
  else if (marcoConvite.ocorreu && !conviteSemEvidenciaRealAposEncerramento)
    estado = "convite_enviado";
  else estado = "nao_convidado";

  // --- APRESENTAÇÃO --------------------------------------------------------
  const marcoApresentacao = apresentacao
    ? mcMarcoDeInteracao(apresentacao)
    : MC_STATUS_COM_APRESENTACAO.indexOf(status) !== -1
      ? mcMarcoDeStatus()
      : MC_MARCO_AUSENTE;

  // "2º MENSAGEM ENVIADA" no legado É follow-up da apresentação SE não houver
  // evidência de que foi abordagem comercial.
  const marcoFollowApresentacao = followApresentacao
    ? mcMarcoDeInteracao(followApresentacao)
    : status === "2º MENSAGEM ENVIADA"
      ? mcMarcoDeStatus()
      : MC_MARCO_AUSENTE;

  // --- ABORDAGEM COMERCIAL -------------------------------------------------
  const marcoAbordagem = abordagem
    ? mcMarcoDeInteracao(abordagem)
    : posAbordagem
      ? mcMarcoDeInteracao(posAbordagem)
      : MC_STATUS_PROPOSTA_OBJETIVA.indexOf(status) !== -1
        ? mcMarcoDeStatus()
        : MC_MARCO_AUSENTE;

  const marcoFollowAbordagem = followAbordagem
    ? mcMarcoDeInteracao(followAbordagem)
    : MC_MARCO_AUSENTE;

  const marcoResposta = resposta
    ? mcMarcoDeInteracao(resposta)
    : status === "Respondeu" || status === "Em conversa"
      ? mcMarcoDeStatus()
      : MC_MARCO_AUSENTE;

  // "abordado" (binário canônico) = existe QUALQUER evidência objetiva de
  // comunicação ativa enviada pela EC. Não existe mais categoria
  // "indeterminada" — mesma régua de src/lib/crm/modeloComercial.ts.
  //
  // "Perdido" sempre conta (bug real corrigido 2026-08-27, paridade com
  // isContatoJaAbordado/situacao.ts): perder pressupõe trabalho comercial
  // prévio, mesmo sem nenhuma `interacao` registrada e mesmo quando o status
  // atual sozinho (Perdido é alcançável de qualquer etapa) não prova nada.
  const abordado =
    marcoAbordagem.ocorreu ||
    marcoApresentacao.ocorreu ||
    marcoResposta.ocorreu ||
    Boolean(ambigua) ||
    Boolean(portfolioEnviado) ||
    status === "Perdido" ||
    MC_STATUS_COMUNICACAO_ATIVA_ENVIADA.indexOf(status) !== -1;

  // --- SITUAÇÃO ------------------------------------------------------------
  let situacao;
  let situacaoOrigem;
  const situacaoLegada = MC_SITUACAO_POR_STATUS[status] || "Sem abordagem comercial";
  // O status legado só é sobreposto quando está ATRÁS do que os eventos
  // comprovam. Situação já avançada nunca é rebaixada por evento antigo.
  const legadaAtrasada =
    situacaoLegada === "Sem abordagem comercial" || situacaoLegada === "Abordado";
  if (marcoResposta.origem === "evento" && legadaAtrasada) {
    situacao = "Em conversa";
    situacaoOrigem = "evento";
  } else if (marcoAbordagem.origem === "evento" && situacaoLegada === "Sem abordagem comercial") {
    situacao = "Abordado";
    situacaoOrigem = "evento";
  } else {
    situacao = situacaoLegada;
    situacaoOrigem = ordenadas.length > 0 ? "evento" : "status";
  }

  // --- ÚLTIMA INTERAÇÃO E PRÓXIMA AÇÃO ------------------------------------
  const ultima = ordenadas.length ? ordenadas[ordenadas.length - 1] : null;
  const ultimaComProximaAcao = ordenadas
    .slice()
    .reverse()
    .find((i) => i.proxima_acao || i.proximo_followup);

  return {
    conexao: {
      estado,
      convite: marcoConvite,
      aceite: marcoAceite,
      verificacoes,
      verificacaoEm: contato.verificacao_convite_em == null ? null : contato.verificacao_convite_em,
      origem: aceite || convite ? "evento" : status === "Não conectado" ? "ausente" : "status",
    },
    apresentacao: marcoApresentacao,
    followUpApresentacao: marcoFollowApresentacao,
    portfolio: {
      solicitado: portfolioSolicitado ? mcMarcoDeInteracao(portfolioSolicitado) : MC_MARCO_AUSENTE,
      enviado: portfolioEnviado ? mcMarcoDeInteracao(portfolioEnviado) : MC_MARCO_AUSENTE,
      followUp: portfolioFollowUp ? mcMarcoDeInteracao(portfolioFollowUp) : MC_MARCO_AUSENTE,
      retorno: portfolioRetorno ? mcMarcoDeInteracao(portfolioRetorno) : MC_MARCO_AUSENTE,
      pendente: Boolean(portfolioSolicitado) && !portfolioEnviado,
      aguardandoRetorno: Boolean(portfolioEnviado) && !portfolioRetorno,
    },
    abordagem: marcoAbordagem,
    followUpAbordagem: marcoFollowAbordagem,
    resposta: marcoResposta,
    abordado,
    situacao,
    situacaoOrigem,
    ultimaInteracao: ultima ? { tipo: ultima.tipo, em: ultima.data, origem: "evento" } : null,
    proximaAcao: {
      descricao:
        ultimaComProximaAcao && ultimaComProximaAcao.proxima_acao
          ? ultimaComProximaAcao.proxima_acao
          : null,
      // Prazo do contato tem precedência: é o que Atividades usa.
      prazo:
        contato.proximo_followup != null
          ? contato.proximo_followup
          : ultimaComProximaAcao && ultimaComProximaAcao.proximo_followup
            ? ultimaComProximaAcao.proximo_followup
            : null,
      responsavelId:
        contato.responsavel_id != null
          ? contato.responsavel_id
          : ultimaComProximaAcao && ultimaComProximaAcao.responsavel_id
            ? ultimaComProximaAcao.responsavel_id
            : null,
    },
  };
}

/**
 * acoesSugeridas de modeloComercial.ts — ações possíveis a partir do estado,
 * em ordem de recomendação. Mais de uma quando o negócio permite escolher.
 *
 * A extensão só EXIBE: nada aqui dispara mensagem, convite ou navegação.
 */
function acoesSugeridasExt(m) {
  if (m.situacao === "Encerrado" || m.situacao === "Cliente") return [];
  if (m.situacao === "Convertido em oportunidade") return ["Revisar oportunidade"];
  if (m.situacao === "Reunião agendada") return ["Preparar reunião"];

  // Portfólio tem precedência: pediram e ainda não receberam é compromisso
  // assumido, e atrasar isso custa a conversa.
  if (m.portfolio.pendente) return ["Enviar portfólio"];
  if (m.portfolio.aguardandoRetorno) {
    return m.portfolio.followUp.ocorreu
      ? ["Verificar retorno do portfólio"]
      : ["Verificar retorno do portfólio", "Enviar follow-up do portfólio"];
  }

  if (m.resposta.ocorreu) return ["Responder contato", "Agendar reunião"];

  if (m.conexao.estado === "nao_convidado") return ["Enviar convite"];
  if (m.conexao.estado === "convite_enviado" || m.conexao.estado === "nao_aceitou") {
    return ["Verificar aceite"];
  }
  // Fila de revisão manual: nenhuma ação automática é criada.
  if (m.conexao.estado === "sem_aceite_encerrado") return [];

  if (m.abordagem.ocorreu) {
    return m.followUpAbordagem.ocorreu
      ? ["Verificar resposta da abordagem"]
      : ["Verificar resposta da abordagem", "Enviar follow-up da abordagem"];
  }
  if (m.apresentacao.ocorreu) {
    if (m.followUpApresentacao.ocorreu) {
      return ["Avaliar abordagem comercial", "Enviar abordagem comercial"];
    }
    return [
      "Verificar resposta da apresentação",
      "Enviar follow-up da apresentação",
      "Enviar abordagem comercial",
    ];
  }
  // Conectado e sem nenhuma mensagem: os DOIS caminhos são válidos.
  return ["Enviar mensagem de apresentação", "Enviar abordagem comercial"];
}

// ---------------------------------------------------------------------------
// REGISTRO DE INTERAÇÃO e VERIFICAÇÃO DE ACEITE — espelhos de
// src/lib/crm/registrarInteracao.ts e src/lib/crm/verificacoesAceite.ts.
//
// A gravação de interação pela extensão está BLOQUEADA (ver
// EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL em background.js). O contrato existe
// mesmo assim para que, quando for liberado, a extensão grave exatamente o que
// o CRM grava — e para que a UI mostre hoje o que está bloqueado, em vez de
// esconder a ação.
// ---------------------------------------------------------------------------

/** ACOES_RAPIDAS de registrarInteracao.ts — subconjunto dos tipos canônicos. */
const RI_ACOES_RAPIDAS = [
  "apresentacao_enviada",
  "resposta_recebida",
  "abordagem_comercial_enviada",
  "follow_up_apresentacao_enviado",
  "follow_up_abordagem_enviado",
  "reuniao_agendada",
  "reuniao_realizada",
];

/** Marca gravada no resumo quando a data foi DIGITADA — MESMA string do CRM. */
const RI_MARCA_DATA_MANUAL = "(data informada manualmente)";

/** canonizarTipoInteracao — canônico quando reconhece; texto limpo caso contrário. */
function canonizarTipoInteracaoExt(tipo) {
  const evento = reconhecerEventoComercialExt(tipo);
  if (evento) return evento;
  return String(tipo == null ? "" : tipo).trim();
}

/**
 * chaveIdempotenciaInteracao — mesma pessoa + mesmo tipo + mesmo DIA.
 * Granularidade de dia, não de milissegundo: clique duplo e retry chegam com
 * timestamps diferentes, e "registrei apresentação duas vezes hoje" quase
 * sempre é engano. Amanhã de novo é legítimo.
 */
function chaveIdempotenciaInteracaoExt(contatoId, tipo, dataISO) {
  const dia = String(dataISO).slice(0, 10);
  return `${contatoId}|${canonizarTipoInteracaoExt(tipo)}|${dia}`;
}

/** normalizarParaData — "YYYY-MM-DD", sem conversão de fuso. */
function normalizarParaDataExt(valor) {
  const texto = String(valor == null ? "" : valor).trim();
  if (!texto) return null;
  const m = texto.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/**
 * prepararRegistroInteracao — valida e monta o payload. Nunca lança.
 *
 * Duas recusas deliberadas, iguais às do CRM: sem responsável NÃO grava (a base
 * tem 3.063 contatos órfãos porque algum fluxo aceitou gravar sem ele), e canal
 * nunca é inferido — o contato ter URL de LinkedIn não prova que a conversa
 * aconteceu por lá.
 */
function prepararRegistroInteracaoExt(entrada) {
  const contatoId = String((entrada && entrada.contatoId) || "").trim();
  if (!contatoId) return { ok: false, erro: "Interação precisa de um contato.", campo: "contato" };

  const tipo = canonizarTipoInteracaoExt(entrada.tipo);
  if (!tipo) return { ok: false, erro: "Tipo de interação não informado.", campo: "tipo" };

  const data = String(entrada.data == null ? "" : entrada.data).trim();
  if (!data || Number.isNaN(Date.parse(data))) {
    return { ok: false, erro: "Data da interação inválida.", campo: "data" };
  }

  const responsavelId = String(entrada.responsavelId == null ? "" : entrada.responsavelId).trim();
  if (!responsavelId) {
    return {
      ok: false,
      erro: "Selecione o responsável antes de registrar. A interação não é gravada sem responsável confiável.",
      campo: "responsavel",
    };
  }

  const limpar = (v) => String(v == null ? "" : v).trim();
  const resumoBase = limpar(entrada.resumo);
  const resumo = entrada.dataInformadaPeloUsuario
    ? [resumoBase, RI_MARCA_DATA_MANUAL].filter(Boolean).join(" ")
    : resumoBase;

  return {
    ok: true,
    chaveIdempotencia: chaveIdempotenciaInteracaoExt(contatoId, tipo, data),
    payload: {
      contato_id: contatoId,
      empresa_id: limpar(entrada.empresaId) || null,
      tipo,
      data,
      responsavel_id: responsavelId,
      canal: limpar(entrada.canal) || null,
      resultado: limpar(entrada.resultado) || null,
      resumo: resumo || null,
      proxima_acao: limpar(entrada.proximaAcao) || null,
      proximo_followup: normalizarParaDataExt(entrada.proximoFollowup),
    },
  };
}

/**
 * STATUS_ELEGIVEIS_VERIFICACAO_ACEITE — mesma generalização de
 * verificacoesAceite.ts (reestruturação de ponta a ponta, 2026-08-08): duas
 * famílias, aceite de convite ("Convite enviado"/"Não aceitou" legado) e
 * cadência de agendamento ("Em agendamento"/"Apresentação enviada"),
 * reaproveitando o MESMO contador `verificacoes_convite`.
 */
const VA_STATUS_ELEGIVEIS = [
  "Convite enviado",
  "Não aceitou",
  "Em agendamento",
  "Apresentação enviada",
];

/**
 * Família "cadência de agendamento" — mesmo intervalo (7 dias) em todo ciclo,
 * teto próprio (MC_MAX_VERIFICACOES_ACEITE_AGENDAMENTO). Espelho de
 * FAMILIA_AGENDAMENTO em verificacoesAceite.ts.
 */
const VA_FAMILIA_AGENDAMENTO = ["Em agendamento", "Apresentação enviada"];

/** getMaxVerificacoesAceite — mesma generalização de verificacoesAceite.ts: teto por família, nunca um número flat único. */
function getMaxVerificacoesAceiteExt(status) {
  return VA_FAMILIA_AGENDAMENTO.indexOf(status) !== -1
    ? MC_MAX_VERIFICACOES_ACEITE_AGENDAMENTO
    : MC_MAX_VERIFICACOES_ACEITE_CONVITE;
}

function podeRegistrarVerificacaoAceiteExt(status) {
  return VA_STATUS_ELEGIVEIS.indexOf(status) !== -1;
}

/** getRotuloVerificacaoAceite — mesma generalização de verificacoesAceite.ts. */
function getRotuloVerificacaoAceiteExt(status) {
  if (status === "Convite enviado" || status === "Não aceitou") return "Ainda não aceitou";
  if (status === "Em agendamento") return "Ainda sem confirmação";
  if (status === "Apresentação enviada") return "Ainda sem resposta";
  return null;
}

/**
 * getIntervaloProximaVerificacaoAceite — mesma generalização de
 * verificacoesAceite.ts. Com MAX=2 nas duas famílias, só existe UM ponto de
 * reagendamento possível (contagemAtual 0, completando a 1ª verificação e
 * agendando a 2ª/última) — a 2ª não chama esta função porque
 * registrarVerificacaoAceiteExt já devolve exigeNovaData:false nesse ponto.
 * Família convite: sempre +7 dias (DIAS_CADENCIA_POR_STATUS["Não aceitou"] —
 * a 1ª verificação em si já foi agendada com +2 na ENTRADA do status
 * "Convite enviado", ver calcularProximoFollowupPorStatus abaixo). Família
 * agendamento: sempre +7, nos dois ciclos. `contagemAtual` recebido por
 * compatibilidade de assinatura com o lado CRM.
 */
function getIntervaloProximaVerificacaoAceiteExt(status, contagemAtual) {
  if (VA_FAMILIA_AGENDAMENTO.indexOf(status) !== -1)
    return DIAS_CADENCIA_POR_STATUS["Em agendamento"];
  return DIAS_CADENCIA_POR_STATUS["Não aceitou"];
}

/**
 * estaNaCategoriaEspecialVerificacao — mesma generalização de
 * verificacoesAceite.ts: true quando o contato já esgotou o teto de
 * verificações da PRÓPRIA família (nunca um número fixo isolado).
 */
function estaNaCategoriaEspecialVerificacaoExt(contagemAtual, status) {
  return contagemAtual >= getMaxVerificacoesAceiteExt(status);
}

/**
 * getRotuloVerificacaoAceiteComPrazo — mesma generalização de
 * verificacoesAceite.ts: texto único do botão, família + prazo real da
 * PRÓXIMA verificação, ou o encerramento quando esta é a última (nunca "+7"
 * na última — a última nunca promete um prazo que não existe).
 */
function getRotuloVerificacaoAceiteComPrazoExt(status, contagemAtual) {
  const base = getRotuloVerificacaoAceiteExt(status) || "Ainda sem retorno";
  // Reusa registrarVerificacaoAceiteExt (não recalcula nova/max aqui) — a
  // decisão "ainda exige nova data" depende da PRÓXIMA contagem (nova),
  // nunca da atual: comparar a atual contra o teto rotularia a ÚLTIMA
  // verificação como se ainda houvesse uma seguinte.
  const resultado = registrarVerificacaoAceiteExt(contagemAtual, status, null, null).resultado;
  if (resultado.exigeNovaData) {
    const dias = getIntervaloProximaVerificacaoAceiteExt(status, contagemAtual);
    return `${base} — reagendar +${dias} dias`;
  }
  return `${base} — última verificação, encerra a cadência`;
}

/**
 * montarPatchVerificacaoAceite — patch exato de uma confirmação de "Ainda não
 * aceitou"/"Ainda sem confirmação"/"Ainda sem resposta". Idempotente: já no
 * limite, devolve o limite de novo.
 *
 * REGRA COMERCIAL DEFINITIVA da família convite (2026-08-14, pedido explícito
 * do usuário — supersede a 3ª verificação introduzida em 2026-08-11): 1ª
 * verificação sem aceite reagenda +7 dias (2ª e ÚLTIMA), 2ª sem aceite
 * ENCERRA (nunca uma 3ª). Família agendamento: sempre teve exatamente esta
 * mesma forma (2 verificações, sempre +7). A última verificação de cada
 * família NÃO empurra o follow-up: empurrar manteria o contato pendente para
 * sempre, que é o volume de atrasadas que o teto existe para eliminar. E o
 * patch NUNCA altera `status`.
 */
function registrarVerificacaoAceiteExt(contagemAtual, status, agoraISO, hoje) {
  const max = getMaxVerificacoesAceiteExt(status);
  const bruto = Math.trunc(Number(contagemAtual)) || 0;
  const atual = Math.max(0, Math.min(bruto, max));
  const nova = atual >= max ? max : atual + 1;
  const resultado = {
    novaContagem: nova,
    exigeNovaData: nova < max,
    moverParaCategoriaEspecial: nova >= max,
  };
  const patch = { verificacoes_convite: nova, verificacao_convite_em: agoraISO };
  if (resultado.exigeNovaData) {
    const dataBase = hoje || hojeISO();
    patch.proximo_followup = somarDias(
      dataBase,
      getIntervaloProximaVerificacaoAceiteExt(status, contagemAtual),
    );
  } else {
    // Última do teto da família: zera de propósito (nunca deixa a data ANTIGA
    // residual na coluna) — mesma correção de verificacoesAceite.ts
    // (montarPatchVerificacaoAceite), 2026-08-26.
    patch.proximo_followup = null;
  }
  return { resultado, patch };
}

/**
 * proximo_followup calculado a partir do novo status — mesma régua de
 * atividades.ts (calcularProximoFollowupPorStatus), agora lendo a tabela
 * GERADA acima em vez de prazos redigitados. null quando o status não define
 * regra automática — a MAIORIA dos status oficiais cai aqui (não é "não
 * mexer": ver aplicarRegraFollowupPorStatus abaixo, que decide o que fazer
 * com esse null).
 *
 * Os prazos eram escritos à mão aqui e já tinham divergido: "Não aceitou"
 * estava na cadência do CRM (+7 dias) e faltava nesta lista, então mudar o
 * status por aqui não agendava nada — e ainda limpava o follow-up quando o
 * status anterior estava na cadência. O contato sumia de Atividades.
 */
function calcularProximoFollowupPorStatus(status, dataBaseISO) {
  const dias = DIAS_CADENCIA_POR_STATUS[status];
  if (typeof dias !== "number") return null;
  return somarDias(dataBaseISO || hojeISO(), dias);
}

/**
 * Mesma decisão de atividades.ts: aplicarRegraFollowupPorStatus. Retorna:
 * - uma data "YYYY-MM-DD": o novo status entrou na cadência automática.
 * - null: o novo status NÃO tem cadência automática, mas o status ANTERIOR
 *   estava nela — limpa o campo em vez de deixar a data da etapa anterior.
 * - undefined: nenhum dos dois casos acima — não mexe no campo (preserva
 *   qualquer data definida manualmente pelo usuário/tarefa).
 */
function aplicarRegraFollowupPorStatus(statusAnterior, novoStatus, dataBaseISO) {
  const novoFollowup = calcularProximoFollowupPorStatus(novoStatus, dataBaseISO);
  if (novoFollowup) return novoFollowup;
  if (statusAnterior && STATUS_COM_CADENCIA_AUTOMATICA.includes(statusAnterior)) return null;
  return undefined;
}

/**
 * REGRA CENTRAL ÚNICA de "existe uma etapa de verificação devida AGORA"
 * (auditoria de 2026-09-03) — espelho exato de verificacaoAceiteDevida
 * (src/lib/crm/verificacoesAceite.ts), cobrindo as DUAS famílias (convite E
 * agendamento — mesmo universo de podeRegistrarVerificacaoAceiteExt). Nunca
 * olha `verificacao_convite_em` nem quantas vezes o botão foi clicado —
 * cliques repetidos no mesmo dia devolvem o MESMO resultado. Paridade travada
 * por modeloComercialSync.test.ts.
 *
 * Usada pelo botão manual ("Ainda não aceitou"/"Ainda sem confirmação",
 * content.js) — hoje o ÚNICO gatilho de verificação na extensão. Antes desta
 * função, o botão não checava data nenhuma (só status + teto), permitindo
 * consumir uma etapa antes da hora só por clicar cedo.
 */
function verificacaoAceiteDevida(contato, hoje) {
  const hojeEfetivo = hoje || hojeISO();
  if (!contato || !podeRegistrarVerificacaoAceiteExt(contato.status)) return false;
  const contagem = Number(contato.verificacoes_convite) || 0;
  if (estaNaCategoriaEspecialVerificacaoExt(contagem, contato.status)) return false;
  const followup = contato.proximo_followup;
  if (!followup) return false;
  return String(followup).slice(0, 10) <= hojeEfetivo;
}

/**
 * Rótulo do botão de reagendamento manual — mesma implementação de
 * atividades.ts: getRotuloReagendarCadencia. Mantém o status atual, só
 * empurra proximo_followup para frente (calculado de novo a partir de hoje).
 * null quando o status não pertence à cadência automática (não faz sentido
 * reagendar — não inventa prazo para status fora da régua oficial).
 */
function getRotuloReagendarCadencia(status) {
  return ROTULO_REAGENDAR_POR_STATUS[status] || null;
}
