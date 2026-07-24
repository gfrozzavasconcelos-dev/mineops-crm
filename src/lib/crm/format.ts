/** Remove vírgulas/parênteses (delimitadores do filtro or() do PostgREST) do texto livre de busca. */
export function sanitizeSearchText(v: string): string {
  return v.replace(/[,()]/g, " ").trim();
}
/** Escapa os curingas do ILIKE (%, _) para que a busca trate o texto como literal. */
export function escapeIlike(v: string): string {
  return v.replace(/[%_]/g, "\\$&");
}

/** Formata uma data (YYYY-MM-DD ou timestamp ISO) para dd/mm/aaaa. Retorna "—" se vazia/invalida. */
export function formatDateBR(value: string | null | undefined): string {
  if (!value) return "—";
  const datePart = value.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return "—";
  const [, y, m, d] = match;
  return `${d}/${m}/${y}`;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Valida o valor salvo em `contatos.linkedin` e devolve uma URL segura para uso em
 * `href`, ou `null` se não houver link válido — nunca lança erro, nunca retorna um
 * protocolo diferente de http/https, nunca aceita host fora de linkedin.com (evita
 * abrir `javascript:`, `data:` ou qualquer outro destino a partir de um dado salvo).
 * Não modifica o valor no banco — só completa "https://" no que é exibido quando o
 * valor foi salvo sem protocolo (mesma URL, só como href).
 */
export function getLinkedinHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const comProtocolo = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(comProtocolo);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (host !== "linkedin.com" && host !== "www.linkedin.com") return null;
  return url.toString();
}

/**
 * Mesma validação de `getLinkedinHref`, mas para qualquer URL externa salva
 * pelo usuário (ex.: `empresas.website`) — sem restrição de host, só de
 * protocolo (http/https). Nunca retorna `javascript:`/`data:`/`vbscript:`/
 * qualquer outro esquema a partir de um valor salvo no banco (achado da
 * auditoria de segurança: vários `<a href>` usavam o valor cru direto).
 */
export function getSafeExternalHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const comProtocolo = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(comProtocolo);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.toString();
}

/**
 * Valida o parâmetro `?redirect=` usado para voltar à rota original após o login e
 * devolve um caminho seguro para navegação interna, ou `null` se não for seguro.
 * Só aceita caminho relativo começando com uma única barra (nunca `//host` ou
 * `\\host`, que o navegador trata como protocol-relative e escaparia do domínio
 * atual — evita open redirect) e nunca `/login` (loop) nem string vazia.
 */
export function sanitizeRedirectPath(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  if (value === "/login" || value.startsWith("/login?") || value.startsWith("/login#")) return null;
  return value;
}

/** Resume uma lista de contatos vinculados (ex.: tarefa) em texto curto: "Nome" (1),
 * "Nome +2" (vários), "—" (nenhum) — usado onde a listagem não tem espaço para exibir
 * todos os nomes (ex.: coluna "Contato / Empresa" de Tarefas). */
export function formatarContatosResumo(contatos: { nome: string }[]): string {
  if (contatos.length === 0) return "—";
  if (contatos.length === 1) return contatos[0].nome;
  return `${contatos[0].nome} +${contatos.length - 1}`;
}

/** Formata valor monetário no padrão brasileiro (ex.: R$ 120.000). Retorna "—" se vazio. */
export function formatMoeda(valor: number | null | undefined, moeda: string = "BRL"): string {
  if (valor == null) return "—";
  try {
    return Number(valor).toLocaleString("pt-BR", { style: "currency", currency: moeda || "BRL", maximumFractionDigits: 0 });
  } catch {
    return `${moeda} ${Number(valor).toLocaleString("pt-BR")}`;
  }
}
