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

/** Formata valor monetário no padrão brasileiro (ex.: R$ 120.000). Retorna "—" se vazio. */
export function formatMoeda(valor: number | null | undefined, moeda: string = "BRL"): string {
  if (valor == null) return "—";
  try {
    return Number(valor).toLocaleString("pt-BR", { style: "currency", currency: moeda || "BRL", maximumFractionDigits: 0 });
  } catch {
    return `${moeda} ${Number(valor).toLocaleString("pt-BR")}`;
  }
}
