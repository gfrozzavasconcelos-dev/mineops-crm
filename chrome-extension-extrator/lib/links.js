// lib/links.js — normalização e validação de links de empresa do LinkedIn.
// Módulo puro (sem DOM/chrome) — importável tanto pelo background.js (service
// worker, "type": "module") quanto pelos testes em Node.

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/i;
// Caminhos que claramente NÃO são uma página de empresa (perfil pessoal, vaga,
// post, grupo, feed) — usados para rejeitar o link antes mesmo de tentar
// extrair um slug de empresa dele.
const CAMINHOS_REJEITADOS = ["/in/", "/jobs/", "/posts/", "/groups/", "/feed/", "/school/"];

/**
 * Extrai o slug de empresa de uma URL do LinkedIn, aceitando variações de
 * protocolo/www e qualquer subpágina (/, /about/, /people/, /posts/ da própria
 * empresa — só rejeitamos por CAMINHOS_REJEITADOS quando o segmento logo após
 * o slug é claramente de outra entidade, nunca por a URL "não ser /people/").
 * Retorna null quando a URL não é reconhecível como página de empresa.
 */
export function extrairSlugEmpresa(urlBruta) {
  if (typeof urlBruta !== "string") return null;
  let texto = urlBruta.trim();
  if (!texto) return null;

  for (const caminho of CAMINHOS_REJEITADOS) {
    if (texto.includes(caminho)) return null;
  }
  // Domínio externo (qualquer coisa que não seja linkedin.com) — rejeita antes
  // de tentar casar o padrão /company/.
  if (/linkedin\.com/i.test(texto) === false) return null;

  if (!/^https?:\/\//i.test(texto)) texto = `https://${texto}`;

  let url;
  try {
    url = new URL(texto);
  } catch {
    return null;
  }
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;

  const partes = url.pathname.split("/").filter(Boolean);
  const idx = partes.indexOf("company");
  if (idx === -1 || !partes[idx + 1]) return null;

  const slug = decodeURIComponent(partes[idx + 1]).toLowerCase();
  if (!SLUG_RE.test(slug)) return null;
  return slug;
}

/** Monta a URL canônica da aba Pessoas a partir de um slug já validado. */
export function montarUrlPessoas(slug) {
  return `https://www.linkedin.com/company/${slug}/people/`;
}

/**
 * Normaliza uma URL de empresa (qualquer subpágina) para a URL canônica da
 * aba Pessoas. Retorna null se a URL não for reconhecível como empresa.
 */
export function normalizarParaPessoas(urlBruta) {
  const slug = extrairSlugEmpresa(urlBruta);
  if (!slug) return null;
  return montarUrlPessoas(slug);
}

/**
 * Separa uma entrada de texto livre (uma ou várias linhas, com links
 * separados por linha, vírgula ou ponto e vírgula) em candidatos individuais,
 * antes da validação.
 */
export function dividirCandidatosDeLinks(textoBruto) {
  if (typeof textoBruto !== "string") return [];
  return textoBruto
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Processa uma lista de links de empresa em texto livre: valida, normaliza,
 * deduplica por slug preservando a primeira ordem de aparição, e separa
 * válidos de inválidos. Não lança — todo link problemático vai para
 * `invalidas` com o motivo.
 */
export function processarListaDeEmpresas(textoBruto) {
  const candidatos = dividirCandidatosDeLinks(textoBruto);
  const validas = [];
  const invalidas = [];
  const duplicadasRemovidas = [];
  const vistos = new Set();

  for (const candidato of candidatos) {
    const slug = extrairSlugEmpresa(candidato);
    if (!slug) {
      invalidas.push({ entrada: candidato, motivo: "link_nao_reconhecido_como_empresa" });
      continue;
    }
    if (vistos.has(slug)) {
      duplicadasRemovidas.push({ entrada: candidato, slug });
      continue;
    }
    vistos.add(slug);
    validas.push({ entrada: candidato, slug, urlPessoas: montarUrlPessoas(slug) });
  }

  return {
    recebidas: candidatos,
    validas,
    invalidas,
    duplicadasRemovidas,
    totalAProcessar: validas.length,
  };
}
