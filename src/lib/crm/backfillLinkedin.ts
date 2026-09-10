/**
 * Análise pura (nunca grava nada) do preenchimento retroativo de
 * `contatos.linkedin_normalizado` a partir de `linkedin` — usada por
 * `scripts/backfill-linkedin-normalizado.ts` (dry-run e prévia antes do
 * `--apply`). Reaproveita `normalizarUrlLinkedin` de `./linkedinIdentity`
 * (fonte única de normalização — mesma regra da extensão Chrome) em vez de
 * duplicar a normalização aqui.
 *
 * Nunca decide sozinho um caso ambíguo: colisão de SLUG (mesmo resultado de
 * `extrairSlugLinkedin`) ou de CHAVE agressiva (`chaveComparacao` — mais
 * ampla, cobre casos onde dois slugs com hífen/pontuação diferentes
 * produziriam a mesma identidade) — seja entre duas linhas ainda não
 * normalizadas, seja entre uma linha nova e um contato que JÁ tem
 * `linkedin_normalizado` preenchido — nunca entra em `atualizacoesPrevistas`,
 * só é reportada para revisão manual (Seção 16 do pedido de reconstrução da
 * detecção de contatos).
 */
import { normalizarUrlLinkedin } from "./linkedinIdentity";

export type ContatoLinkedinBackfill = {
  id: string;
  nome: string;
  linkedin: string | null;
  linkedin_normalizado?: string | null;
};

export type ColisaoBackfillLinkedin = {
  /** "slug" (mesmo linkedin_normalizado) ou "chave" (mesma chave agressiva, slugs diferentes — ver linkedinIdentity.ts). */
  tipo: "slug" | "chave";
  chave: string;
  contatos: { id: string; nome: string }[];
};

export type AtualizacaoPrevistaBackfillLinkedin = {
  id: string;
  nome: string;
  slug: string;
  /** Diagnóstico das correções aplicadas pelo normalizador canônico (encoding, hífen Unicode, etc.) — vazio quando o valor já estava na forma canônica. */
  correcoes: string[];
};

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
   * Colisões de slug OU de chave agressiva — nunca resolvidas
   * automaticamente. Cobre: duas linhas AINDA não normalizadas com o mesmo
   * slug/chave, e uma linha nova cujo slug/chave já está em uso por um
   * contato que JÁ tem linkedin_normalizado preenchido (gap de auditoria
   * anterior: a versão original do script só comparava candidatos entre si,
   * nunca contra os já preenchidos). Colisão de CHAVE (Seção 16 do pedido de
   * reconstrução) cobre casos onde dois slugs com pontuação/hífen diferentes
   * (mas mesma identidade após normalização agressiva) escapariam de uma
   * checagem só por slug.
   */
  colisoes: ColisaoBackfillLinkedin[];
  /** `linkedin` preenchido e ainda não normalizado (inválidos + candidatos, de qualquer desfecho). */
  pendentes: number;
  /** Candidatos com slug válido e sem nenhuma colisão (slug ou chave) — os únicos elegíveis a `--apply`. */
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
  const candidatos: {
    contato: ContatoLinkedinBackfill;
    slug: string;
    chave: string;
    correcoes: string[];
  }[] = [];

  // Slugs/chaves já em uso por contatos que JÁ têm linkedin_normalizado
  // preenchido — usado abaixo para detectar colisão de uma linha nova contra
  // um valor JÁ gravado (nunca só entre candidatos do próprio lote).
  const porSlugExistente = new Map<string, ContatoLinkedinBackfill[]>();
  const porChaveExistente = new Map<string, ContatoLinkedinBackfill[]>();

  for (const c of contatos) {
    if (colunaExiste && c.linkedin_normalizado) {
      jaPreenchidos.push(c);
      const lista = porSlugExistente.get(c.linkedin_normalizado) ?? [];
      lista.push(c);
      porSlugExistente.set(c.linkedin_normalizado, lista);
      const parseExistente = normalizarUrlLinkedin(c.linkedin_normalizado);
      if (parseExistente.chaveComparacao) {
        const listaChave = porChaveExistente.get(parseExistente.chaveComparacao) ?? [];
        listaChave.push(c);
        porChaveExistente.set(parseExistente.chaveComparacao, listaChave);
      }
      continue;
    }
    const bruto = (c.linkedin || "").trim();
    if (!bruto) {
      semLinkedin.push(c);
      continue;
    }
    const parse = normalizarUrlLinkedin(bruto);
    if (!parse.valido || !parse.slugCanonico || !parse.chaveComparacao) {
      invalidos.push(c);
      continue;
    }
    candidatos.push({
      contato: c,
      slug: parse.slugCanonico,
      chave: parse.chaveComparacao,
      correcoes: parse.correcoes,
    });
  }

  const porSlugCandidatos = new Map<string, typeof candidatos>();
  const porChaveCandidatos = new Map<string, typeof candidatos>();
  for (const cand of candidatos) {
    const listaSlug = porSlugCandidatos.get(cand.slug) ?? [];
    listaSlug.push(cand);
    porSlugCandidatos.set(cand.slug, listaSlug);
    const listaChave = porChaveCandidatos.get(cand.chave) ?? [];
    listaChave.push(cand);
    porChaveCandidatos.set(cand.chave, listaChave);
  }

  const colisoes: ColisaoBackfillLinkedin[] = [];
  const idsAmbiguos = new Set<string>();
  const assinaturasJaReportadas = new Set<string>();
  const assinatura = (ids: string[]) => ids.slice().sort().join("|");

  for (const [slug, lista] of porSlugCandidatos.entries()) {
    const existente = porSlugExistente.get(slug) ?? [];
    if (lista.length > 1 || existente.length > 0) {
      const todosIds = [...existente, ...lista.map((l) => l.contato)].map((c) => c.id);
      colisoes.push({
        tipo: "slug",
        chave: slug,
        contatos: [...existente, ...lista.map((l) => l.contato)].map((c) => ({
          id: c.id,
          nome: c.nome,
        })),
      });
      assinaturasJaReportadas.add(assinatura(todosIds));
      lista.forEach((l) => idsAmbiguos.add(l.contato.id));
    }
  }
  for (const [chave, lista] of porChaveCandidatos.entries()) {
    const existente = porChaveExistente.get(chave) ?? [];
    if (lista.length > 1 || existente.length > 0) {
      const todosIds = [...existente, ...lista.map((l) => l.contato)].map((c) => c.id);
      // Só reporta colisão de CHAVE quando o mesmo CONJUNTO de contatos ainda
      // não foi reportado por uma colisão de slug (caso mais comum: slugs
      // iguais implicam chave igual) — evita duplicar o mesmo alerta duas
      // vezes; uma colisão de chave com um conjunto de contatos DIFERENTE
      // (slugs distintos, mesma identidade após normalização agressiva) é
      // sempre reportada, por revelar algo que a checagem por slug não pega.
      if (assinaturasJaReportadas.has(assinatura(todosIds))) continue;
      colisoes.push({
        tipo: "chave",
        chave,
        contatos: [...existente, ...lista.map((l) => l.contato)].map((c) => ({
          id: c.id,
          nome: c.nome,
        })),
      });
      lista.forEach((l) => idsAmbiguos.add(l.contato.id));
    }
  }

  const atualizacoesPrevistas: AtualizacaoPrevistaBackfillLinkedin[] = candidatos
    .filter((c) => !idsAmbiguos.has(c.contato.id))
    .map((c) => ({ id: c.contato.id, nome: c.contato.nome, slug: c.slug, correcoes: c.correcoes }));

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
