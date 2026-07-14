// lib/extraction.js — regras PURAS de extração de nome/cargo/link a partir do
// texto de um card de perfil (aba Pessoas). Extraído do runExtraction()
// original (chrome-extension-extrator/background.js pré-refatoração, ver
// .local-backups/chrome-extension-extrator-pre-refactor/background.js) —
// mesma heurística, agora testável sem DOM real. O script injetado na página
// (page-worker.js) usa uma cópia inline destas mesmas regras, porque uma
// função passada a chrome.scripting.executeScript não pode importar módulos
// — ver comentário em page-worker.js.

/**
 * Mesma lista de padrões de "lixo" já validada no console do LinkedIn na
 * versão anterior: badge de grau de conexão, botões de ação, contadores de
 * conexões/seguidores, e o próprio nome repetido.
 */
export function ehLinhaLixo(linha, nomeReferencia) {
  const l = typeof linha === "string" ? linha : "";
  const ll = l.toLowerCase();
  const nomeLower = typeof nomeReferencia === "string" ? nomeReferencia.toLowerCase() : "";
  return (
    /^·\s*[23]/.test(l) ||
    ll.startsWith("conexão de") ||
    ll.startsWith("conectar") ||
    ll.startsWith("connect") ||
    ll.startsWith("seguir") ||
    ll.startsWith("follow") ||
    ll.startsWith("mensagem") ||
    ll.startsWith("message") ||
    ll.startsWith("enviar") ||
    ll.startsWith("pendente") ||
    ll.includes("conexão em comum") ||
    ll.includes("conexões em comum") ||
    ll.includes("seguidores") ||
    ll.includes("fornece serviços") ||
    ll.includes("está buscando emprego") ||
    ll === nomeLower
  );
}

/**
 * Recebe as linhas de texto já limpas (trim, sem linhas vazias) do container
 * de um card e devolve { nome, cargo }. nome = 1ª linha; cargo = 1ª linha
 * depois do nome que não seja lixo e tenha mais de 3 caracteres.
 */
export function parseCardDeLinhas(linhas) {
  const arr = Array.isArray(linhas) ? linhas : [];
  const nome = arr[0] || "—";
  const cargo = arr.find((l, i) => i > 0 && !ehLinhaLixo(l, nome) && l.length > 3) || "—";
  return { nome, cargo };
}

/** Divide innerText bruto de um container em linhas não vazias, com trim. */
export function linhasDeTexto(innerTextBruto) {
  return (innerTextBruto || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/**
 * Limpa um href de perfil (/in/...): remove query string, rejeita
 * miniProfile/undefined ou qualquer valor que não contenha "/in/".
 * Retorna null quando o link não é um perfil válido.
 */
export function limparLinkPerfil(hrefBruto) {
  if (typeof hrefBruto !== "string" || !hrefBruto) return null;
  const href = hrefBruto.split("?")[0];
  if (!href || !href.includes("/in/")) return null;
  if (href.includes("miniProfile") || href.includes("/in/undefined")) return null;
  return href;
}

/**
 * Etapa 3+4 do runExtraction original, agora pura: recebe uma lista de
 * { href, innerText } (1 por âncora /in/ encontrada na página, container já
 * resolvido pelo chamador) e devolve os perfis únicos { nome, cargo, link}.
 * Mesmo comportamento do original: um link válido NUNCA é descartado só
 * porque o texto do card não pôde ser interpretado — nesse caso entra com
 * nome/cargo "—" (era a função da Etapa 4 original, aqui unificada com a
 * Etapa 3 porque ambas operam sobre a mesma lista de âncoras).
 */
export function extrairPerfisDeCards(cards) {
  const lista = Array.isArray(cards) ? cards : [];
  const perfis = [];
  const vistos = new Set();

  for (const card of lista) {
    const link = limparLinkPerfil(card && card.href);
    if (!link || vistos.has(link)) continue;
    vistos.add(link);

    const linhas = linhasDeTexto(card && card.innerText);
    const { nome, cargo } = parseCardDeLinhas(linhas);
    const valido = nome && nome.length > 1 && nome !== "—";
    perfis.push(valido ? { nome, cargo, link } : { nome: "—", cargo: "—", link });
  }

  return perfis;
}
