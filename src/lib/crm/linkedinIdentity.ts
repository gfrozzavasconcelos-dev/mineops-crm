/**
 * Identidade canônica de perfil do LinkedIn — fonte ÚNICA de normalização de
 * URL/slug do CRM (substitui as duas implementações divergentes que existiam
 * em `dedupe.ts`: `normalizeLinkedinUrl`, baseada em string, e
 * `extrairSlugLinkedin`, baseada em `URL` — cada uma com formato de saída
 * diferente e nenhuma com decode repetido). Usada por: `dedupe.ts` (tela
 * `/importar`), `scripts/import-contatos.ts`, `backfillLinkedin.ts`, cadastro/
 * edição manual no CRM, e espelhada à mão em
 * `LinkedIn Profile Extension/linkedin-utils.js` (script clássico, sem
 * bundler — não pode importar este módulo TS; ver nota de equivalência no
 * topo daquele arquivo e o teste cruzado `linkedinIdentity.test.ts`).
 *
 * Causa raiz do caso real que motivou esta tarefa (perfil
 * "adilson-júnior-5941b2231"): `linkedin_normalizado` nunca foi preenchido
 * para o contato, e o fallback por `linkedin` bruto da extensão construía o
 * filtro ILIKE a partir do slug DECODIFICADO (com "ú" literal), enquanto o
 * valor gravado em `contatos.linkedin` continha o acento ainda
 * percent-encoded como texto literal ("%C3%BA") — o ILIKE nunca compara
 * semanticamente, só bytes/texto, então as duas representações da mesma URL
 * nunca batiam. Ver `LinkedIn Profile Extension/background.js`
 * (`buscarContatoPorLinkedinBruto`) para a correção correspondente (âncora
 * ASCII-invariante em vez de ILIKE sobre o slug decodificado).
 */

const MAX_DECODE_ITERACOES = 5;

/**
 * Decodifica percent-encoding repetidamente até estabilizar (cobre encoding
 * duplicado, ex.: "%25C3%25BA" -> "%C3%BA" -> "ú"), com um teto de iterações
 * contra entrada patológica. Nunca lança em `%` inválido — devolve o valor
 * como estava no ponto em que o decode falhar.
 */
export function safeDecodeURIComponent(
  valor: string,
  maxIteracoes: number = MAX_DECODE_ITERACOES,
): string {
  let atual = valor;
  for (let i = 0; i < maxIteracoes; i++) {
    let proximo: string;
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

export type ResultadoNormalizacaoLinkedin = {
  /** Valor exatamente como recebido, sem nenhuma transformação — para diagnóstico/log. */
  original: string;
  /** "https://www.linkedin.com/in/<slug>" — null quando não é um perfil de pessoa reconhecível. */
  urlCanonica: string | null;
  /** Só o slug (ex.: "joao-silva") — valor gravado em `contatos.linkedin_normalizado`. */
  slugCanonico: string | null;
  /** Chave agressiva (sem acento/pontuação/hífen/espaço, minúscula) — só para comparação, nunca para exibição. */
  chaveComparacao: string | null;
  valido: boolean;
  /** Lista legível das correções/normalizações aplicadas (auditoria/diagnóstico, nunca vazia quando `valido` e o valor de entrada não era já a forma canônica). */
  correcoes: string[];
};

// Hífens Unicode (copiar/colar de editores/PDFs) — U+2010 hyphen, U+2011
// non-breaking hyphen, U+2012 figure dash, U+2013 en dash, U+2014 em dash,
// U+2212 minus sign. Escapes \u explícitos (nunca caracteres literais no
// arquivo-fonte) — evita depender de bytes invisíveis corretos no editor.
const HIFENS_UNICODE = /[\u2010\u2011\u2012\u2013\u2014\u2212]/g;
// Zero-width space/joiners (U+200B-U+200F), marcas de direcionamento de
// texto LTR/RTL (U+202A-U+202E), BOM (U+FEFF). Escapes \u explícitos pelo
// mesmo motivo acima.
const CARACTERES_INVISIVEIS = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;
// \p{L}/\p{N} (não só [a-z0-9]) — slugs do LinkedIn podem conter acento
// (ex.: "adilson-júnior-5941b2231", caso real desta tarefa) mesmo quando
// colados sem domínio nenhum.
const SLUG_ISOLADO = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;

/**
 * true para "linkedin.com" e qualquer subdomínio (`www.`, regional como
 * `br.`, etc.) — nunca para host que só termina com essa string sem um
 * ponto antes (`not-linkedin.com`, `linkedin.com.evil.com`). Fonte única
 * deste teste de host — usada aqui e por `getLinkedinHref`
 * (`src/lib/crm/format.ts`, link "Abrir LinkedIn" do CRM) para as duas
 * nunca divergirem sobre o que conta como uma URL do LinkedIn.
 */
export function ehHostLinkedin(hostname: string): boolean {
  return /(^|\.)linkedin\.com$/i.test(hostname);
}

function vazio(original: string, correcoes: string[]): ResultadoNormalizacaoLinkedin {
  return {
    original,
    urlCanonica: null,
    slugCanonico: null,
    chaveComparacao: null,
    valido: false,
    correcoes,
  };
}

/**
 * Normaliza qualquer referência a um perfil do LinkedIn — URL completa,
 * parcial, slug isolado, com/sem protocolo, com/sem `www`/subdomínio
 * regional (`br.linkedin.com`), com query string/fragmento/parâmetros `trk`,
 * barra final/dupla, encoding simples ou duplicado, hífen Unicode, caracteres
 * invisíveis, formas Unicode equivalentes (NFKC) ou caixa mista — para uma
 * forma canônica única. Nunca lança para entrada malformada
 * (`valido: false`, demais campos `null`).
 */
export function normalizarUrlLinkedin(
  raw: string | null | undefined,
): ResultadoNormalizacaoLinkedin {
  const original = raw ?? "";
  const correcoes: string[] = [];
  if (!raw || typeof raw !== "string") return vazio(original, correcoes);

  let v = raw.replace(CARACTERES_INVISIVEIS, "").trim();
  if (!v) return vazio(original, correcoes);
  if (v !== raw) correcoes.push("caracteres invisíveis/espaços nas bordas removidos");

  const nfkc = v.normalize("NFKC");
  if (nfkc !== v) correcoes.push("normalização Unicode (NFKC) aplicada");
  v = nfkc;

  // Decode controlado e repetido ANTES de interpretar como URL — cobre
  // encoding duplicado, que um único decodeURIComponent nunca resolve.
  const decodificado = safeDecodeURIComponent(v);
  if (decodificado !== v) correcoes.push("percent-encoding decodificado");
  v = decodificado;

  const semHifenUnicode = v.replace(HIFENS_UNICODE, "-");
  if (semHifenUnicode !== v) correcoes.push("hífen Unicode convertido para hífen ASCII");
  v = semHifenUnicode;

  // Aceita slug isolado (sem domínio nenhum) e URL sem protocolo — normaliza
  // as duas formas para uma URL completa antes do parse.
  let candidato = v;
  const semBarraFinal = candidato.replace(/\/+$/, "").replace(/^\/+/, "");
  if (!/linkedin\.com/i.test(candidato) && !/^https?:\/\//i.test(candidato)) {
    if (SLUG_ISOLADO.test(semBarraFinal)) {
      candidato = `https://www.linkedin.com/in/${semBarraFinal}`;
      correcoes.push("slug isolado interpretado como /in/<slug>");
    } else {
      return vazio(original, correcoes);
    }
  } else if (!/^https?:\/\//i.test(candidato)) {
    candidato = `https://${candidato.replace(/^\/+/, "")}`;
    correcoes.push("protocolo ausente — assumido https");
  }

  let url: URL;
  try {
    url = new URL(candidato);
  } catch {
    return vazio(original, correcoes);
  }

  if (!/^https?:$/.test(url.protocol)) return vazio(original, correcoes);
  if (!ehHostLinkedin(url.hostname)) return vazio(original, correcoes);
  if (!/^www\.linkedin\.com$/i.test(url.hostname))
    correcoes.push("subdomínio normalizado para www");

  const pathColapsado = url.pathname.replace(/\/{2,}/g, "/");
  const match = pathColapsado.match(/^\/in\/([^/]+)\/?$/i);
  if (!match || !match[1]) return vazio(original, correcoes);

  const slugBruto = match[1];
  const slugDecodificado = safeDecodeURIComponent(slugBruto);
  if (slugDecodificado !== slugBruto) correcoes.push("slug decodificado");
  const slugCanonico = slugDecodificado.toLowerCase().trim();
  if (!slugCanonico) return vazio(original, correcoes);

  const chaveComparacao = calcularChaveComparacaoSlug(slugCanonico);
  if (!chaveComparacao) return vazio(original, correcoes);

  return {
    original,
    urlCanonica: `https://www.linkedin.com/in/${slugCanonico}`,
    slugCanonico,
    chaveComparacao,
    valido: true,
    correcoes,
  };
}

/** Chave agressiva a partir de um slug já canônico — sem acento/pontuação/hífen/espaço, minúscula. */
export function calcularChaveComparacaoSlug(slugCanonico: string): string {
  return slugCanonico
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

/**
 * Maior sub-trecho ASCII (sem acentos/caracteres não-ASCII) dentro do slug
 * canônico — usado como âncora de busca no servidor (ILIKE) quando não há
 * `linkedin_chave` indexada disponível: percent-encoding NUNCA altera
 * caracteres ASCII, só os não-ASCII, então um ILIKE por um trecho puramente
 * ASCII encontra a linha independentemente de o valor gravado estar
 * decodificado ("júnior") ou ainda percent-encoded como texto literal
 * ("j%c3%banior") — ao contrário de um ILIKE construído com o slug
 * decodificado inteiro, que só bate com a forma já decodificada (causa raiz
 * do caso real desta tarefa). Retorna null quando o slug não tem nenhum
 * trecho ASCII de tamanho mínimo útil (raro; nesse caso o chamador deve cair
 * para outro nível de busca).
 */
export function extrairAncoraAsciiSlug(
  slugCanonico: string,
  tamanhoMinimo: number = 4,
): string | null {
  // `no-control-regex` desligado de propósito (auditoria técnica, 2026-09-10):
  // `\x00` aqui não é um caractere de controle "esquecido" na expressão — é o
  // limite inferior da FAIXA ASCII `[^\x00-\x7F]`, que é justamente o
  // predicado desta função (partir o slug nos trechos NÃO-ASCII). Reescrever
  // como `[^\x20-\x7F]` mudaria a semântica (passaria a tratar controles
  // como não-ASCII); a regra simplesmente não se aplica a este uso.
  // eslint-disable-next-line no-control-regex
  const trechos = slugCanonico.split(/[^\x00-\x7F]+/).filter((t) => t.length >= tamanhoMinimo);
  if (trechos.length === 0) return null;
  return trechos.reduce(
    (maior, atual) => (atual.length > maior.length ? atual : maior),
    trechos[0],
  );
}
