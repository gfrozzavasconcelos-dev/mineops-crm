/**
 * Análise pura (nunca grava nada) do preenchimento retroativo de
 * `contatos.linkedin_normalizado` a partir de `linkedin` — usada por
 * `scripts/backfill-linkedin-normalizado.ts` (dry-run e prévia antes do
 * `--apply`). Reaproveita `extrairSlugLinkedin` de `./dedupe` (mesma regra de
 * slug da extensão Chrome) em vez de duplicar a normalização aqui.
 *
 * Nunca decide sozinho um caso ambíguo: colisão de slug — seja entre duas
 * linhas ainda não normalizadas, seja entre uma linha nova e um contato que
 * JÁ tem `linkedin_normalizado` preenchido — nunca entra em
 * `atualizacoesPrevistas`, só é reportada para revisão manual.
 */
import { extrairSlugLinkedin } from "./dedupe";

export type ContatoLinkedinBackfill = {
  id: string;
  nome: string;
  linkedin: string | null;
  linkedin_normalizado?: string | null;
};

export type ColisaoBackfillLinkedin = {
  slug: string;
  contatos: { id: string; nome: string }[];
};

export type AtualizacaoPrevistaBackfillLinkedin = { id: string; nome: string; slug: string };

export type ResultadoAnaliseBackfillLinkedin = {
  /** Total de contatos considerados na análise. */
  totalAnalisado: number;
  /** Já tinham linkedin_normalizado preenchido — nunca sobrescritos. */
  jaNormalizados: number;
  /** Sem nenhum valor em `linkedin` — nada a normalizar. */
  semLinkedin: number;
  /** `linkedin` preenchido, mas não reconhecido como /in/<slug> válido. */
  invalidos: { id: string; nome: string; linkedin: string | null }[];
  /**
   * Colisões de slug — nunca resolvidas automaticamente. Cobre os dois casos:
   * duas linhas AINDA não normalizadas com o mesmo slug, e uma linha nova cujo
   * slug já está em uso por um contato que JÁ tem linkedin_normalizado
   * preenchido (gap encontrado em auditoria: a versão anterior do script só
   * comparava candidatos entre si, nunca contra os já preenchidos).
   */
  colisoes: ColisaoBackfillLinkedin[];
  /** `linkedin` preenchido e ainda não normalizado (inválidos + candidatos, de qualquer desfecho). */
  pendentes: number;
  /** Candidatos com slug válido e sem nenhuma colisão — os únicos elegíveis a `--apply`. */
  atualizacoesPrevistas: AtualizacaoPrevistaBackfillLinkedin[];
  /**
   * Reservado para paridade com o relatório de `--apply` (erros de
   * gravação) — a análise em si nunca falha por linha (cada contato cai em
   * exatamente um balde acima), então fica sempre vazio aqui. Nenhuma
   * escrita é realizada por esta função.
   */
  erros: { id: string; motivo: string }[];
};

export function analisarBackfillLinkedin(
  contatos: ContatoLinkedinBackfill[],
  colunaExiste: boolean,
): ResultadoAnaliseBackfillLinkedin {
  const jaPreenchidos: ContatoLinkedinBackfill[] = [];
  const semLinkedin: ContatoLinkedinBackfill[] = [];
  const invalidos: ContatoLinkedinBackfill[] = [];
  const candidatos: { contato: ContatoLinkedinBackfill; slug: string }[] = [];

  // Slugs já em uso por contatos que JÁ têm linkedin_normalizado preenchido —
  // usado abaixo para detectar colisão de uma linha nova contra um valor JÁ
  // gravado (nunca só entre candidatos do próprio lote).
  const porSlugExistente = new Map<string, ContatoLinkedinBackfill[]>();

  for (const c of contatos) {
    if (colunaExiste && c.linkedin_normalizado) {
      jaPreenchidos.push(c);
      const lista = porSlugExistente.get(c.linkedin_normalizado) ?? [];
      lista.push(c);
      porSlugExistente.set(c.linkedin_normalizado, lista);
      continue;
    }
    const bruto = (c.linkedin || "").trim();
    if (!bruto) {
      semLinkedin.push(c);
      continue;
    }
    const slug = extrairSlugLinkedin(bruto);
    if (!slug) {
      invalidos.push(c);
      continue;
    }
    candidatos.push({ contato: c, slug });
  }

  const porSlugCandidatos = new Map<string, { contato: ContatoLinkedinBackfill; slug: string }[]>();
  for (const cand of candidatos) {
    const lista = porSlugCandidatos.get(cand.slug) ?? [];
    lista.push(cand);
    porSlugCandidatos.set(cand.slug, lista);
  }

  const colisoes: ColisaoBackfillLinkedin[] = [];
  const idsAmbiguos = new Set<string>();
  for (const [slug, lista] of porSlugCandidatos.entries()) {
    const existente = porSlugExistente.get(slug) ?? [];
    if (lista.length > 1 || existente.length > 0) {
      colisoes.push({
        slug,
        contatos: [...existente, ...lista.map((l) => l.contato)].map((c) => ({ id: c.id, nome: c.nome })),
      });
      lista.forEach((l) => idsAmbiguos.add(l.contato.id));
    }
  }

  const atualizacoesPrevistas: AtualizacaoPrevistaBackfillLinkedin[] = candidatos
    .filter((c) => !idsAmbiguos.has(c.contato.id))
    .map((c) => ({ id: c.contato.id, nome: c.contato.nome, slug: c.slug }));

  return {
    totalAnalisado: contatos.length,
    jaNormalizados: jaPreenchidos.length,
    semLinkedin: semLinkedin.length,
    invalidos: invalidos.map((c) => ({ id: c.id, nome: c.nome, linkedin: c.linkedin })),
    colisoes,
    pendentes: invalidos.length + candidatos.length,
    atualizacoesPrevistas,
    erros: [],
  };
}
