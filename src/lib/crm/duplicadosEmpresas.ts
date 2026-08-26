// ---------------------------------------------------------------------------
// DETECÇÃO DE EMPRESAS DUPLICADAS — domínio puro.
//
// `duplicados.ts` cobre CONTATOS. Empresa duplicada é um problema diferente e
// mais perigoso: cada duplicata parte a carteira de contatos em duas, e os
// indicadores por empresa (abordagem em andamento, conversa ativa) passam a
// contar a mesma empresa duas vezes, em estados diferentes.
//
// POR QUE NÃO REUSAR `duplicados.ts` DIRETO: a régua de pessoa não serve para
// empresa. Pessoa tem e-mail e telefone, que identificam quase sozinhos;
// empresa tem nome — e nome de empresa colide de formas que nome de pessoa não
// colide (sigla vs. extenso, razão social vs. fantasia, matriz vs. filial,
// empresas distintas do mesmo grupo). Duas réguas separadas, de propósito.
//
// REUTILIZA, nunca reimplementa:
//   identidadeEmpresa.ts  — chave estrita e chave de comparação
//   vinculoEmpresa.ts     — tokens, sigla, distância de edição
//
// NADA AQUI MESCLA, ARQUIVA OU EXCLUI. O módulo descreve suspeitas e simula
// impacto; a mesclagem depende da proposta E (RPC transacional), não aplicada.
//
// LIMITAÇÃO CONHECIDA: `empresas` tem uma coluna `nome` só. Não existe razão
// social separada de nome fantasia no schema. As duas formas entram no mesmo
// campo, e é por isso que a comparação precisa cobrir sigla, sufixo societário
// e variação ortográfica — não porque a régua seja frouxa, mas porque o dado
// não distingue.
// ---------------------------------------------------------------------------

import {
  normalizarEmpresaChaveEstrita,
  normalizarEmpresaChaveComparacao,
} from "./identidadeEmpresa";
import { tokensEmpresa, siglaEmpresa, distanciaRelativaTexto } from "./vinculoEmpresa";

/** Empresa na forma mínima que a detecção precisa. */
export type EmpresaDuplicavel = {
  id: string;
  nome: string;
  nome_normalizado?: string | null;
  website?: string | null;
  linkedin?: string | null;
  segmento?: string | null;
  pais?: string | null;
  estado?: string | null;
  status?: string | null;
  responsavel_id?: string | null;
  created_at?: string | null;
  /** Quantos contatos apontam para esta empresa — sinal e também impacto. */
  contatos?: number;
};

export type ClassificacaoDuplicadoEmpresa =
  "confirmado" | "provavel" | "possivel" | "ambiguo" | "nao_duplicado";

export const LABEL_CLASSIFICACAO_EMPRESA: Record<ClassificacaoDuplicadoEmpresa, string> = {
  confirmado: "Duplicidade confirmada",
  provavel: "Provável duplicidade",
  possivel: "Possível duplicidade",
  ambiguo: "Ambíguo — exige revisão",
  nao_duplicado: "Não duplicado",
};

export type GrupoDuplicadoEmpresa = {
  /** Menor id do grupo — estável entre execuções. */
  chave: string;
  classificacao: ClassificacaoDuplicadoEmpresa;
  confianca: number;
  evidencias: string[];
  conflitos: string[];
  empresas: EmpresaDuplicavel[];
};

// ---------------------------------------------------------------------------
// Sinais
// ---------------------------------------------------------------------------

const PESO = {
  chaveEstrita: 0.95,
  dominio: 0.95,
  linkedin: 0.95,
  chaveComparacao: 0.85,
  sigla: 0.8,
  tokensAltos: 0.75,
  erroOrtografico: 0.7,
  contencao: 0.45,
};

/** Limiar de similaridade de tokens que sustenta suspeita (Jaccard). */
const JACCARD_MINIMO = 0.7;
/** Distância de edição relativa máxima para tratar como erro de digitação. */
const DISTANCIA_MAXIMA = 0.15;
/** Acima disto, o grupo é grande demais para ser duplicata — é padrão de nome. */
export const MAXIMO_EMPRESAS_POR_GRUPO = 25;

/**
 * Domínio corporativo a partir do website. Ignora `www.` e caminho.
 *
 * Domínios genéricos NÃO contam: dezenas de empresas cadastram `gmail.com` ou
 * o próprio LinkedIn como "site", e usá-los como sinal fundiria a base inteira
 * num grupo só.
 */
const DOMINIOS_GENERICOS = new Set([
  "gmail.com",
  "hotmail.com",
  "outlook.com",
  "yahoo.com",
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "google.com",
  "sites.google.com",
  "wixsite.com",
  "wordpress.com",
]);

export function dominioDeWebsite(raw: string | null | undefined): string | null {
  const texto = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!texto) return null;
  const semProtocolo = texto.replace(/^[a-z]+:\/\//, "");
  const host = semProtocolo.split(/[/?#]/)[0].replace(/^www\./, "");
  if (!host || !host.includes(".")) return null;
  if (DOMINIOS_GENERICOS.has(host)) return null;
  return host;
}

/** Slug da página de empresa no LinkedIn (`/company/<slug>`). */
export function slugLinkedinEmpresa(raw: string | null | undefined): string | null {
  const texto = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!texto) return null;
  const m = texto.match(/\/(?:company|showcase)\/([^/?#]+)/);
  if (m) return m[1];
  // Valor colado sem URL (só o slug) também serve.
  if (/^[a-z0-9][a-z0-9._-]*$/.test(texto) && !texto.includes(".")) return texto;
  return null;
}

/** Jaccard entre os tokens significativos de dois nomes. */
function jaccardNomes(a: string, b: string): number {
  const ta = new Set(tokensEmpresa(a));
  const tb = new Set(tokensEmpresa(b));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const uniao = ta.size + tb.size - inter;
  return uniao === 0 ? 0 : inter / uniao;
}

/**
 * Palavras que indicam UNIDADE de uma empresa maior, não a mesma empresa.
 *
 * "Vale" e "Vale Fertilizantes" compartilham token e passariam por contenção —
 * mas são cadastros que devem continuar separados. Matriz, filial, unidade e
 * subsidiária exigem evidência independente (domínio, LinkedIn) para virar
 * duplicata.
 */
const MARCADORES_UNIDADE = [
  "matriz",
  "filial",
  "unidade",
  "planta",
  "usina",
  "mina",
  "porto",
  "terminal",
  "fabrica",
  "subsidiaria",
  "holding",
  "participacoes",
  "servicos",
  "logistica",
  "fertilizantes",
  "energia",
  "mineracao",
  "siderurgia",
];

/** O nome mais longo acrescenta um marcador de unidade ao mais curto? */
function acrescentaMarcadorDeUnidade(a: string, b: string): string | null {
  const ca = normalizarEmpresaChaveComparacao(a) ?? "";
  const cb = normalizarEmpresaChaveComparacao(b) ?? "";
  if (!ca || !cb || ca === cb) return null;
  const [curto, longo] = ca.length <= cb.length ? [ca, cb] : [cb, ca];
  if (!longo.startsWith(`${curto} `)) return null;
  const resto = longo.slice(curto.length + 1).split(" ");
  const marcador = resto.find((t) => MARCADORES_UNIDADE.includes(t));
  return marcador ?? null;
}

type Avaliacao = { score: number; evidencias: string[]; conflitos: string[] };

/**
 * Compara DUAS empresas. Público para a UI poder explicar um par específico
 * sem refazer a detecção inteira.
 */
export function compararEmpresas(a: EmpresaDuplicavel, b: EmpresaDuplicavel): Avaliacao {
  const evidencias: string[] = [];
  const conflitos: string[] = [];
  let score = 0;

  const estritaA = a.nome_normalizado || normalizarEmpresaChaveEstrita(a.nome);
  const estritaB = b.nome_normalizado || normalizarEmpresaChaveEstrita(b.nome);
  const compA = normalizarEmpresaChaveComparacao(a.nome);
  const compB = normalizarEmpresaChaveComparacao(b.nome);
  const domA = dominioDeWebsite(a.website);
  const domB = dominioDeWebsite(b.website);
  const liA = slugLinkedinEmpresa(a.linkedin);
  const liB = slugLinkedinEmpresa(b.linkedin);

  // --- Sinais fortes -------------------------------------------------------
  if (domA && domB && domA === domB) {
    evidencias.push(`mesmo domínio (${domA})`);
    score = Math.max(score, PESO.dominio);
  }
  if (liA && liB && liA === liB) {
    evidencias.push("mesma página de empresa no LinkedIn");
    score = Math.max(score, PESO.linkedin);
  }
  if (estritaA && estritaB && estritaA === estritaB) {
    evidencias.push("nome idêntico após normalizar");
    score = Math.max(score, PESO.chaveEstrita);
  } else if (compA && compB && compA === compB) {
    // Diferem só em sufixo societário, acento ou pontuação.
    evidencias.push("mesmo nome ignorando sufixo societário e pontuação");
    score = Math.max(score, PESO.chaveComparacao);
  }

  // --- Sigla ---------------------------------------------------------------
  const siglaA = siglaEmpresa(a.nome);
  const siglaB = siglaEmpresa(b.nome);
  const semEspacoA = (compA ?? "").replace(/\s/g, "");
  const semEspacoB = (compB ?? "").replace(/\s/g, "");
  if ((siglaA && siglaA === semEspacoB) || (siglaB && siglaB === semEspacoA)) {
    evidencias.push("sigla corresponde ao nome por extenso");
    score = Math.max(score, PESO.sigla);
  }

  // --- Similaridade de nome ------------------------------------------------
  const jac = jaccardNomes(a.nome, b.nome);
  if (jac >= JACCARD_MINIMO && jac < 1) {
    evidencias.push(`nomes ${Math.round(jac * 100)}% semelhantes`);
    score = Math.max(score, PESO.tokensAltos * jac);
  }
  if (compA && compB && compA !== compB) {
    const d = distanciaRelativaTexto(compA, compB);
    if (d > 0 && d <= DISTANCIA_MAXIMA) {
      evidencias.push("diferença compatível com erro de digitação");
      score = Math.max(score, PESO.erroOrtografico);
    }
  }

  // --- Contenção — sinal FRACO --------------------------------------------
  // "Vale" ⊂ "Vale Fertilizantes" não é duplicata. Contenção sozinha nunca
  // passa de "possível"; só entra na lista para o operador olhar.
  if (compA && compB && compA !== compB) {
    const contem = compA.startsWith(`${compB} `) || compB.startsWith(`${compA} `);
    if (contem) {
      evidencias.push("um nome começa com o outro");
      score = Math.max(score, PESO.contencao);
    }
  }

  if (!evidencias.length) return { score: 0, evidencias, conflitos };

  // --- CONFLITOS -----------------------------------------------------------
  if (domA && domB && domA !== domB) {
    conflitos.push(`domínios diferentes (${domA} × ${domB})`);
  }
  if (liA && liB && liA !== liB) {
    conflitos.push("páginas diferentes no LinkedIn");
  }
  const marcador = acrescentaMarcadorDeUnidade(a.nome, b.nome);
  if (marcador) {
    conflitos.push(`um nome acrescenta "${marcador}" — pode ser unidade do mesmo grupo`);
  }
  if (a.pais && b.pais && a.pais !== b.pais) {
    conflitos.push(`países diferentes (${a.pais} × ${b.pais})`);
  }
  if (a.segmento && b.segmento && a.segmento !== b.segmento) {
    conflitos.push(`segmentos diferentes (${a.segmento} × ${b.segmento})`);
  }

  return { score, evidencias, conflitos };
}

// ---------------------------------------------------------------------------
// Agrupamento
// ---------------------------------------------------------------------------

class UniaoBusca {
  private pai = new Map<string, string>();
  raiz(x: string): string {
    if (!this.pai.has(x)) this.pai.set(x, x);
    let r = this.pai.get(x) as string;
    while (r !== this.pai.get(r)) r = this.pai.get(r) as string;
    this.pai.set(x, r);
    return r;
  }
  unir(a: string, b: string) {
    const ra = this.raiz(a);
    const rb = this.raiz(b);
    if (ra !== rb) this.pai.set(ra, rb);
  }
}

/**
 * Agrupa empresas suspeitas de serem a mesma.
 *
 * Comparação por PARES dentro de baldes — nunca N² sobre a base inteira. Duas
 * empresas só são comparadas se compartilham algum indício barato: domínio,
 * LinkedIn, chave de comparação, sigla ou um token significativo. Sem isso,
 * 3 mil empresas dariam 4,5 milhões de comparações.
 */
export function detectarDuplicadosEmpresas(empresas: EmpresaDuplicavel[]): GrupoDuplicadoEmpresa[] {
  const baldes = new Map<string, string[]>();
  const porId = new Map<string, EmpresaDuplicavel>();

  const noBalde = (chave: string, id: string) => {
    const atual = baldes.get(chave);
    if (atual) atual.push(id);
    else baldes.set(chave, [id]);
  };

  for (const e of empresas) {
    if (!e || !e.id) continue;
    porId.set(e.id, e);
    const dom = dominioDeWebsite(e.website);
    if (dom) noBalde(`dom:${dom}`, e.id);
    const li = slugLinkedinEmpresa(e.linkedin);
    if (li) noBalde(`li:${li}`, e.id);
    const comp = normalizarEmpresaChaveComparacao(e.nome);
    if (comp) {
      noBalde(`comp:${comp}`, e.id);
      noBalde(`semesp:${comp.replace(/\s/g, "")}`, e.id);
    }
    const sig = siglaEmpresa(e.nome);
    if (sig) noBalde(`semesp:${sig}`, e.id);
    for (const t of tokensEmpresa(e.nome)) noBalde(`tok:${t}`, e.id);
  }

  const uniao = new UniaoBusca();
  const avaliados = new Map<string, Avaliacao>();
  const parJaVisto = new Set<string>();

  for (const ids of baldes.values()) {
    // Balde gigante = token comum ("brasil", "mineracao"), não indício. Comparar
    // tudo ali dentro é caro e não informa nada.
    if (ids.length < 2 || ids.length > MAXIMO_EMPRESAS_POR_GRUPO * 4) continue;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const [x, y] = ids[i] < ids[j] ? [ids[i], ids[j]] : [ids[j], ids[i]];
        const par = `${x}|${y}`;
        if (parJaVisto.has(par)) continue;
        parJaVisto.add(par);
        const a = porId.get(x);
        const b = porId.get(y);
        if (!a || !b) continue;
        const av = compararEmpresas(a, b);
        if (av.score <= 0) continue;
        avaliados.set(par, av);
        uniao.unir(x, y);
      }
    }
  }

  // Monta os grupos a partir das raízes.
  const porRaiz = new Map<string, string[]>();
  for (const par of avaliados.keys()) {
    for (const id of par.split("|")) {
      const r = uniao.raiz(id);
      const atual = porRaiz.get(r);
      if (atual) {
        if (!atual.includes(id)) atual.push(id);
      } else {
        porRaiz.set(r, [id]);
      }
    }
  }

  const grupos: GrupoDuplicadoEmpresa[] = [];
  for (const ids of porRaiz.values()) {
    if (ids.length < 2) continue;
    if (ids.length > MAXIMO_EMPRESAS_POR_GRUPO) continue;
    const ordenados = [...ids].sort();
    const evidencias = new Set<string>();
    const conflitos = new Set<string>();
    let melhor = 0;
    for (let i = 0; i < ordenados.length; i++) {
      for (let j = i + 1; j < ordenados.length; j++) {
        const av = avaliados.get(`${ordenados[i]}|${ordenados[j]}`);
        if (!av) continue;
        melhor = Math.max(melhor, av.score);
        av.evidencias.forEach((e) => evidencias.add(e));
        av.conflitos.forEach((c) => conflitos.add(c));
      }
    }
    grupos.push({
      chave: ordenados[0],
      classificacao: classificar(melhor, conflitos.size > 0, ordenados.length),
      confianca: melhor,
      evidencias: [...evidencias],
      conflitos: [...conflitos],
      empresas: ordenados.map((id) => porId.get(id) as EmpresaDuplicavel),
    });
  }

  return grupos.sort((a, b) => b.confianca - a.confianca || a.chave.localeCompare(b.chave));
}

/**
 * CONFLITO IMPEDE CONFIRMAÇÃO, sempre. Domínio diferente entre duas empresas de
 * nome parecido é a assinatura de empresas distintas do mesmo grupo — fundir
 * seria irreversível e erraria justamente nos casos que mais importam.
 */
function classificar(
  score: number,
  temConflito: boolean,
  quantidade: number,
): ClassificacaoDuplicadoEmpresa {
  if (quantidade > 2 && temConflito) return "ambiguo";
  if (temConflito) return score >= PESO.chaveComparacao ? "provavel" : "possivel";
  if (score >= PESO.chaveEstrita) return "confirmado";
  if (score >= PESO.tokensAltos) return "provavel";
  if (score > 0) return "possivel";
  return "nao_duplicado";
}

// ---------------------------------------------------------------------------
// Simulação — nada é gravado
// ---------------------------------------------------------------------------

export type ImpactoMesclagemEmpresa = {
  principalId: string;
  duplicadasIds: string[];
  contatosMovidos: number;
  oportunidadesMovidas: number;
  negociosMovidos: number;
  camposEmConflito: { campo: string; valores: string[] }[];
};

export type VinculosEmpresa = Record<
  string,
  { contatos: number; oportunidades: number; negocios: number }
>;

/**
 * Sugere qual cadastro sobreviveria. Prefere quem tem mais vínculo comercial —
 * mover 200 contatos é mais arriscado que mover 2. Empate cai no cadastro mais
 * antigo, que costuma ser o que os outros sistemas já referenciam.
 */
export function sugerirEmpresaPrincipal(
  grupo: GrupoDuplicadoEmpresa,
  vinculos: VinculosEmpresa = {},
): EmpresaDuplicavel {
  const pontos = (e: EmpresaDuplicavel) => {
    const v = vinculos[e.id];
    const total = v ? v.contatos + v.oportunidades + v.negocios : (e.contatos ?? 0);
    const completude =
      (e.website ? 1 : 0) +
      (e.linkedin ? 1 : 0) +
      (e.segmento ? 1 : 0) +
      (e.responsavel_id ? 1 : 0);
    return total * 100 + completude;
  };
  return [...grupo.empresas].sort((a, b) => {
    const d = pontos(b) - pontos(a);
    if (d !== 0) return d;
    const ca = a.created_at ?? "9999";
    const cb = b.created_at ?? "9999";
    return ca.localeCompare(cb);
  })[0];
}

const CAMPOS_COMPARADOS: { campo: keyof EmpresaDuplicavel; rotulo: string }[] = [
  { campo: "website", rotulo: "Website" },
  { campo: "linkedin", rotulo: "LinkedIn" },
  { campo: "segmento", rotulo: "Segmento" },
  { campo: "pais", rotulo: "País" },
  { campo: "estado", rotulo: "Estado" },
  { campo: "status", rotulo: "Situação" },
  { campo: "responsavel_id", rotulo: "Responsável" },
];

/** Descreve a mesclagem SEM executá-la. */
export function simularMesclagemEmpresas(
  grupo: GrupoDuplicadoEmpresa,
  principalId: string,
  vinculos: VinculosEmpresa = {},
): ImpactoMesclagemEmpresa {
  const duplicadas = grupo.empresas.filter((e) => e.id !== principalId);
  const somar = (campo: "contatos" | "oportunidades" | "negocios") =>
    duplicadas.reduce((acc, e) => acc + (vinculos[e.id]?.[campo] ?? 0), 0);

  const camposEmConflito: { campo: string; valores: string[] }[] = [];
  for (const { campo, rotulo } of CAMPOS_COMPARADOS) {
    const valores = [
      ...new Set(grupo.empresas.map((e) => String(e[campo] ?? "").trim()).filter(Boolean)),
    ];
    if (valores.length > 1) camposEmConflito.push({ campo: rotulo, valores });
  }

  return {
    principalId,
    duplicadasIds: duplicadas.map((e) => e.id),
    contatosMovidos: somar("contatos") || duplicadas.reduce((a, e) => a + (e.contatos ?? 0), 0),
    oportunidadesMovidas: somar("oportunidades"),
    negociosMovidos: somar("negocios"),
    camposEmConflito,
  };
}

export function resumirDuplicadosEmpresas(grupos: GrupoDuplicadoEmpresa[]) {
  const porClassificacao: Record<string, number> = {};
  let empresasEnvolvidas = 0;
  for (const g of grupos) {
    porClassificacao[g.classificacao] = (porClassificacao[g.classificacao] ?? 0) + 1;
    empresasEnvolvidas += g.empresas.length;
  }
  return { grupos: grupos.length, empresasEnvolvidas, porClassificacao };
}

/**
 * Mesmo nível de confiança agregado de duplicados.ts (NIVEL_POR_CLASSIFICACAO_DUPLICADO),
 * adaptado ao vocabulário de empresa: "ambíguo" é sempre revisão (nunca vira
 * confirmado — conflito de domínio/LinkedIn/país/segmento bloqueia a confirmação
 * em `classificar`), então entra em "possível" junto de "provável".
 * "não_duplicado" nunca entra em nenhum dos dois níveis.
 */
export type NivelConfiancaDuplicadoEmpresa = "confirmado" | "possivel";

export const NIVEL_POR_CLASSIFICACAO_EMPRESA: Record<
  ClassificacaoDuplicadoEmpresa,
  NivelConfiancaDuplicadoEmpresa | null
> = {
  confirmado: "confirmado",
  provavel: "possivel",
  ambiguo: "possivel",
  possivel: "possivel",
  nao_duplicado: null,
};

export type ResumoDuplicadosEmpresasPorNivel = Record<
  NivelConfiancaDuplicadoEmpresa,
  { grupos: number; empresasEnvolvidas: number }
>;

/** Mesma entrada de resumirDuplicadosEmpresas, agregada pelos 2 níveis de confiança (fonte única — nunca duas réguas de contagem). */
export function resumirDuplicadosEmpresasPorNivel(
  grupos: readonly GrupoDuplicadoEmpresa[],
): ResumoDuplicadosEmpresasPorNivel {
  const resumo: ResumoDuplicadosEmpresasPorNivel = {
    confirmado: { grupos: 0, empresasEnvolvidas: 0 },
    possivel: { grupos: 0, empresasEnvolvidas: 0 },
  };
  for (const g of grupos) {
    const nivel = NIVEL_POR_CLASSIFICACAO_EMPRESA[g.classificacao];
    if (!nivel) continue;
    resumo[nivel].grupos++;
    resumo[nivel].empresasEnvolvidas += g.empresas.length;
  }
  return resumo;
}
