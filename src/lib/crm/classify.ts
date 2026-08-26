import type { CanalConversa } from "./constants";
import { type AreaOficial } from "./constants";
import { inferirAreaPorCargo } from "./areaClassifier";

// "Liderança"/"área operacional relevante" não têm mais listas de palavras-chave
// próprias aqui — classificarContato() reaproveita classificarSenioridadeContato()/
// classificarAreaContatoDetalhado() (ver função abaixo) para não manter duas réguas
// de classificação divergentes (ver auditoria F-07). DESCARTAR/TECNICO continuam
// locais porque não têm equivalente nos classificadores de área/senioridade.
//
// Achado real (2026-08-22, ao ligar "Cargo incompatível com SIMUL8" no BI):
// "rh" batia como SUBSTRING pura dentro de "RHI Magnesita" (nome real de
// empresa/cliente na base) — todo cargo com "RHI Magnesita" no texto
// (headline do LinkedIn costuma incluir a empresa) virava "Descartar" por
// engano, mesmo sendo claramente operacional (ex.: "Coordenador de produção
// RHI Magnesita"). `contemComoPalavraOuPrefixo` corrige isso: só conta uma
// chave se ela começar num limite real de palavra (nunca no meio de uma
// palavra maior). Acrônimos curtos e ambíguos ("rh"/"esg"/"hse") também
// exigem limite de palavra NO FIM — sem isso "rh" ainda bateria dentro de
// "rhi". Os demais radicais (jurídic/financeir/comunica/contab/administrativ/
// estagi/trainee) continuam propositalmente sem limite no fim — servem para
// bater várias flexões de gênero/número do mesmo radical (jurídico/jurídica,
// financeiro/financeira etc.), only o início precisa ser uma palavra real.
const DESCARTAR_ACRONIMO = ["rh", "esg", "hse"];
const DESCARTAR_RADICAL = [
  "recursos humanos",
  "jurídic",
  "juridic",
  "financeir",
  "contab",
  "comunica",
  "marketing",
  "meio ambiente",
  "assistente",
  "estagi",
  "trainee",
  "administrativ",
];
const TECNICO = ["operador", "técnico", "tecnico"];

/**
 * Qualquer letra Unicode (não só a-z/acentuação latina) — único critério de
 * "isto é letra" usado para decidir limite de palavra abaixo. `\p{L}` (e não
 * um intervalo manual tipo `[a-zà-öø-ÿ]`) cobre nomes reais fora do alfabeto
 * latino-1 (ex.: "ı" turco, achado real ao testar "Rhı Magnesita" — um
 * intervalo manual trataria esse caractere como NÃO-letra, reabrindo o mesmo
 * bug de falso positivo que esta função existe para corrigir).
 */
const LETRA = /\p{L}/u;

/**
 * `chave` conta como achada em `texto` só quando começa num limite real de
 * palavra (início do texto ou precedida por um caractere que não é letra) —
 * nunca no meio de uma palavra maior (ver achado real no comentário acima).
 * `exigirFimDePalavra` também checa o caractere seguinte ao match — usado só
 * para os acrônimos curtos, que precisam ser a palavra INTEIRA, nunca um
 * prefixo (diferente dos radicais, que servem exatamente para casar prefixo).
 */
function contemComoPalavraOuPrefixo(
  texto: string,
  chave: string,
  exigirFimDePalavra: boolean,
): boolean {
  let de = 0;
  while (true) {
    const i = texto.indexOf(chave, de);
    if (i === -1) return false;
    const inicioOk = i === 0 || !LETRA.test(texto[i - 1]);
    const fim = i + chave.length;
    const fimOk = !exigirFimDePalavra || fim >= texto.length || !LETRA.test(texto[fim]);
    if (inicioOk && fimOk) return true;
    de = i + 1;
  }
}

export type Prioridade = "Alta" | "Média" | "Baixa" | "Descartar";

export type { AreaOficial };

/**
 * Classifica a área profissional SOMENTE pelo cargo (decisão do negócio:
 * cargo é a única fonte da área — ver areaClassifier.ts/inferirAreaPorCargo).
 * `areaOriginal`/`observacoes`/`mensagemSugerida` não são mais usados para
 * decidir a área — ficam no parâmetro só para não quebrar quem já chama esta
 * função com esses campos; são ignorados de propósito.
 */
type ClassificacaoArea = { area: AreaOficial; fallback: boolean };

/** Igual a classificarAreaContato, mas também informa se o resultado foi "Outro" (nenhum indício encontrado no cargo). */
export function classificarAreaContatoDetalhado(input: {
  cargo?: string | null;
  areaOriginal?: string | null;
  senioridade?: string | null;
  observacoes?: string | null;
  mensagemSugerida?: string | null;
}): ClassificacaoArea {
  const area = inferirAreaPorCargo(input.cargo);
  return { area, fallback: area === "Outro" };
}

/** Classifica a área profissional de um contato SOMENTE pelo cargo — ver inferirAreaPorCargo em areaClassifier.ts (fonte única). */
export function classificarAreaContato(input: {
  cargo?: string | null;
  areaOriginal?: string | null;
  senioridade?: string | null;
  observacoes?: string | null;
  mensagemSugerida?: string | null;
}): AreaOficial {
  return classificarAreaContatoDetalhado(input).area;
}

function keywordMatches(texto: string, keyword: string): boolean {
  if (keyword.includes(" ") || keyword.length > 4) return texto.includes(keyword);
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(texto);
}

function containsAny(texto: string, keywords: string[]): boolean {
  return keywords.some((k) => keywordMatches(texto, k));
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
// "Leader" (EN) entra aqui, paralelo a "líder"/"lider" (PT) — mesma equivalência
// PT/EN, sem mudar a distinção já existente e deliberada entre "Lead" (fora daqui)
// e "Leader"/"líder" (aqui). Auditoria de 2026-08-13, Seção 3 do pedido.
const SENIORIDADE_HEAD = ["head of","head","líder","lider","leader"];
const SENIORIDADE_SUPERINTENDENTE = ["superintendente","superintendent"];
// "Chefe" (ex.: "Chefe de departamento", listado no CLAUDE.md como equivalente a
// Diretor/Gerente) mapeia para o bucket "Gerente" — não tem categoria própria.
const SENIORIDADE_GERENTE = ["gerente geral","general manager","gerente","manager","gerência","gerencia","jefe","chefe"];
const SENIORIDADE_COORDENADOR = [
  "coordenador","coordenadora","coordinator","coordinador","coordinadora",
  "coordenação","coordenacao","coordinación","coordinacion",
];
// Auditoria de 2026-08-13 (Seção 3 do pedido) — bucket "Especialista" passa a
// acolher os títulos de contribuidor individual sênior que a taxonomia oficial
// não separa em categoria própria: Associate, Master/Staff/Fellow/Principal
// (escadas técnicas), SME, Black Belt (certificação Six Sigma — sinal de
// senioridade tão forte quanto de área), e "Lead"/"Team Lead"/"Technical Lead"
// (mesma razão de "Lead" nunca ter entrado em SENIORIDADE_HEAD, ver comentário
// acima — agora com destino próprio em vez de cair em "Outro"). "Engineer"/
// "Engenheiro" entram via SENIORIDADE_ENGENHEIRO_REGEX abaixo (não aqui: como
// palavra >4 caracteres, entrariam por SUBSTRING e bateriam dentro de
// "Engineering" também — "Engineering Analyst" precisa continuar caindo em
// Analista, não aqui, então o match usa \b explícito).
const SENIORIDADE_ESPECIALISTA = [
  "especialista","specialist","consultor","consultant","expert","advisor","assessor","assesora",
  "associate","associado","associada","master","staff","fellow","principal","sme",
  "subject matter expert","black belt","master black belt","lead","team lead","technical lead",
  "engineering professional","technical professional",
];
/** "Engineer"/"Engenheiro" com fronteira de palavra EXPLÍCITA — nunca via containsAny (que trataria como substring e bateria dentro de "Engineering", quebrando "Engineering Analyst"). */
const SENIORIDADE_ENGENHEIRO_REGEX = /\b(engenheiro|engenheira|ingeniero|ingeniera|engineer)\b/;
const SENIORIDADE_ANALISTA = ["analista","analyst"];
const SENIORIDADE_SUPERVISOR = ["supervisor","supervisora"];
const SENIORIDADE_TECNICO = ["técnico","tecnico","técnica","tecnica","technician"];

/**
 * Senioridades que contam como liderança na régua de prioridade.
 * "Especialista" fica de fora de propósito — só "Especialista sênior" conta,
 * e isso é checado pelo texto do cargo em classificarContato.
 */
const SENIORIDADES_LIDERANCA: SenioridadeOficial[] = [
  "C-Level",
  "VP",
  "Diretor",
  "Head",
  "Superintendente",
  "Gerente",
  "Coordenador",
  "Supervisor",
];

/**
 * Fonte de dados da régua de senioridade/prioridade, usada pela classificação
 * do CRM na importação (`prepararContatoImportacao.ts`). Não tem mais espelho
 * na extensão de scraping (`LinkedIn Scr Extension/regra-crm.js`, deletado em
 * 2026-08-20 — a extensão virou extração pura, sem classificação nenhuma).
 *
 * A ORDEM de `senioridadePorPrecedencia` É a ordem oficial de checagem (a
 * primeira que bater vence).
 */
export function lerFonteDeClassificacao() {
  return {
    descartar: [...DESCARTAR_ACRONIMO, ...DESCARTAR_RADICAL],
    tecnico: [...TECNICO],
    lideranca: [...SENIORIDADES_LIDERANCA],
    // Termos que fazem C-Level por serem "presidente", tratados fora da lista
    // porque "Vice President" contém "president" e precisa virar VP, não C-Level.
    presidente: ["presidente", "president"],
    vicePresidenteRegex: VICE_PRESIDENTE_REGEX.source,
    // "Engineer"/"Engenheiro" no tier Especialista, com fronteira de palavra
    // explícita (nunca substring — bateria dentro de "Engineering" e quebraria
    // "Engineering Analyst"). Auditoria de 2026-08-13.
    especialistaEngenheiroRegex: SENIORIDADE_ENGENHEIRO_REGEX.source,
    senioridadePorPrecedencia: [
      { senioridade: "C-Level", termos: [...SENIORIDADE_C_LEVEL] },
      { senioridade: "VP", termos: [...SENIORIDADE_VP] },
      { senioridade: "Diretor", termos: [...SENIORIDADE_DIRETOR] },
      { senioridade: "Head", termos: [...SENIORIDADE_HEAD] },
      { senioridade: "Superintendente", termos: [...SENIORIDADE_SUPERINTENDENTE] },
      { senioridade: "Gerente", termos: [...SENIORIDADE_GERENTE] },
      { senioridade: "Coordenador", termos: [...SENIORIDADE_COORDENADOR] },
      { senioridade: "Especialista", termos: [...SENIORIDADE_ESPECIALISTA] },
      { senioridade: "Analista", termos: [...SENIORIDADE_ANALISTA] },
      { senioridade: "Supervisor", termos: [...SENIORIDADE_SUPERVISOR] },
      { senioridade: "Técnico", termos: [...SENIORIDADE_TECNICO] },
    ],
  };
}

function classificarSenioridadePorTexto(texto: string): SenioridadeOficial {
  if (containsAny(texto, SENIORIDADE_C_LEVEL) || isPresidenteChefeExecutivo(texto)) return "C-Level";
  if (containsAny(texto, SENIORIDADE_VP)) return "VP";
  if (containsAny(texto, SENIORIDADE_DIRETOR)) return "Diretor";
  if (containsAny(texto, SENIORIDADE_HEAD)) return "Head";
  if (containsAny(texto, SENIORIDADE_SUPERINTENDENTE)) return "Superintendente";
  if (containsAny(texto, SENIORIDADE_GERENTE)) return "Gerente";
  if (containsAny(texto, SENIORIDADE_COORDENADOR)) return "Coordenador";
  if (containsAny(texto, SENIORIDADE_ESPECIALISTA) || SENIORIDADE_ENGENHEIRO_REGEX.test(texto)) return "Especialista";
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

  if (
    DESCARTAR_ACRONIMO.some((k) => contemComoPalavraOuPrefixo(texto, k, true)) ||
    DESCARTAR_RADICAL.some((k) => contemComoPalavraOuPrefixo(texto, k, false))
  )
    return "Descartar";

  const senioridade = classificarSenioridadeContato({ cargo, areaOriginal: area ?? null });
  // "Especialista" (sem qualificador) fica de fora de propósito — só "Especialista
  // sênior" conta como liderança (ver isEspecialistaSenior abaixo), conforme CLAUDE.md.
  const isLideranca = SENIORIDADES_LIDERANCA.includes(senioridade);
  // classificarAreaContato sempre retorna uma área válida, mesmo sem nenhum indício no
  // texto (fallback "Operações") — "fallback: true" é o único jeito de distinguir uma
  // área operacional de fato confirmada de um "chute" genérico antes de dar prioridade alta/média.
  const { fallback } = classificarAreaContatoDetalhado({ cargo, areaOriginal: area ?? null, senioridade });
  const isAreaRelevante = !fallback;

  // "Especialista sênior" é Alta; "Especialista" sem o qualificador é Média (ver
  // CLAUDE.md seção 8) — classificarSenioridadeContato não distingue os dois, então
  // o texto do cargo ainda precisa ser checado aqui para essa nuance específica.
  const isEspecialistaSenior = senioridade === "Especialista" && /s[eê]nior/.test(c);

  // "Técnico"/"operador" rebaixa para Baixa — MAS só sem cargo de liderança.
  // A régua em crm-negocio.md diz "técnico SEM PODER DE DECISÃO", qualificado;
  // o teste antigo rodava antes da senioridade e sem essa ressalva, então
  // "Diretor Técnico" e "Gerente de Serviços Técnicos" caíam em Baixa só por
  // conterem "técnic" — liderança de área operacional classificada como
  // descartável (lacuna real corrigida em 2026-08-03).
  if (
    !isLideranca &&
    !isEspecialistaSenior &&
    TECNICO.some((k) => contemComoPalavraOuPrefixo(c, k, false))
  )
    return "Baixa";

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
