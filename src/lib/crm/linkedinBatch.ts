import { getLinkedinHref } from "@/lib/crm/format";

/**
 * Lógica pura de "Abrir LinkedIns" (Seções 11-15 do pedido) — coleta e
 * organiza URLs antes de qualquer window.open real, que é sempre disparado
 * pelo componente, nunca por este módulo (facilita testar sem DOM/browser).
 */

export type ContatoParaLinkedin = { id: string; nome: string; linkedin: string | null };

export type ResultadoColetaLinkedins = {
  validos: { id: string; nome: string; href: string }[];
  semLinkedin: number;
  duplicadosRemovidos: number;
};

/**
 * Reaproveita getLinkedinHref (mesma validação/normalização já usada nos
 * botões "Abrir LinkedIn" existentes) — nunca abre um contato sem LinkedIn
 * válido, nunca abre a mesma URL duas vezes (dedup por href normalizado em
 * caixa baixa — dois contatos com a mesma URL salva em caixa diferente contam
 * como duplicata).
 */
export function coletarLinkedinsUnicos(contatos: ContatoParaLinkedin[]): ResultadoColetaLinkedins {
  const vistos = new Set<string>();
  const validos: { id: string; nome: string; href: string }[] = [];
  let semLinkedin = 0;
  let duplicadosRemovidos = 0;
  for (const c of contatos) {
    const href = getLinkedinHref(c.linkedin);
    if (!href) {
      semLinkedin++;
      continue;
    }
    const chave = href.toLowerCase();
    if (vistos.has(chave)) {
      duplicadosRemovidos++;
      continue;
    }
    vistos.add(chave);
    validos.push({ id: c.id, nome: c.nome, href });
  }
  return { validos, semLinkedin, duplicadosRemovidos };
}

/** Lote padrão — evita travar o navegador abrindo dezenas de abas de uma vez (Seção 13). */
export const TAMANHO_LOTE_LINKEDIN = 10;

export function dividirEmLotes<T>(itens: T[], tamanho: number = TAMANHO_LOTE_LINKEDIN): T[][] {
  if (tamanho <= 0) return itens.length ? [itens] : [];
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}
