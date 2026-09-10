/**
 * Normalização robusta de nomes para comparação/deduplicação — nunca altera
 * o nome visual exibido no CRM, só produz formas derivadas para comparação.
 * Complementa (não substitui) `normalizeNomeChave` em `dedupe.ts`, que
 * continua sendo a chave estrita usada em `analisarContatosParaImportar`.
 *
 * Decisão deliberada (Seção 6 do pedido): "Júnior"/"Filho"/"Neto"/"Jr." NUNCA
 * são removidos por padrão da chave de comparação principal — são sufixos
 * genealógicos ambíguos que também funcionam como parte real do sobrenome
 * (caso real desta tarefa: o contato "Adilson Júnior" tem "Júnior" como
 * sobrenome de exibição, não como um título a descartar; remover
 * indiscriminadamente causaria falso positivo com qualquer outro "Adilson").
 * Só os títulos puramente acadêmicos/profissionais (nunca usados como
 * sobrenome) são removidos pela variante "sem títulos".
 */

/** Mesma regra de normalizeNomeChave (dedupe.ts) — remove acento, baixa a caixa, colapsa espaço. Reexportada aqui para uso interno sem import circular. */
function normalizarBase(nome: string): string {
  return nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Chave estrita — normalizarBase + remoção de pontuação/apóstrofos (mantém
 * letras/números/espaços). Mais rigorosa que `normalizeNomeChave` (que só
 * colapsa espaço), útil quando o nome de origem tem pontuação decorativa
 * (aspas, vírgulas soltas) que não deveria contar como divergência.
 */
export function normalizarNomeEstrito(nome: string | null | undefined): string | null {
  if (!nome) return null;
  const v = normalizarBase(nome)
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return v || null;
}

/** Tokens (palavras) do nome normalizado, na ordem original. */
export function tokensNome(nome: string | null | undefined): string[] {
  const base = normalizarNomeEstrito(nome);
  if (!base) return [];
  return base.split(" ").filter(Boolean);
}

const CONECTORES_NOME = new Set(["de", "da", "do", "dos", "das", "e"]);

/** Tokens "significativos" — exclui conectores comuns (de/da/do/dos/das/e) e tokens de 1 letra (iniciais soltas). */
export function tokensSignificativosNome(nome: string | null | undefined): string[] {
  return tokensNome(nome).filter((t) => t.length > 1 && !CONECTORES_NOME.has(t));
}

// Títulos/credenciais puramente acadêmicos ou profissionais — nunca usados
// como sobrenome em português/espanhol/inglês, seguros para remover da
// variante "sem títulos". Deliberadamente SEM Jr./Júnior/Filho/Neto (ver
// nota no topo do arquivo). Ordenado do mais longo para o mais curto para o
// regex nunca cortar um título maior pela metade.
const TITULOS_ACADEMICOS = [
  "ph\\.?d\\.?",
  "m\\.?sc\\.?",
  "b\\.?sc\\.?",
  "c\\.?sc\\.?",
  "mba",
  "pmp®?",
  "csc\\.?",
  "eng\\.?°?a?",
  "dra?\\.",
].sort((a, b) => b.length - a.length);

const REGEX_TITULOS = new RegExp(
  `(^|[\\s,.]+)(${TITULOS_ACADEMICOS.join("|")})(?=$|[\\s,.]+)`,
  "giu",
);

/**
 * Remove só títulos/credenciais acadêmicos (MSc, MBA, PhD, Dr., Eng., PMP,
 * CSc. — com ou sem pontos, com ou sem acento/®) do nome — nunca remove
 * Júnior/Filho/Neto/Jr. Preserva o nome visual (não normaliza caixa/acento,
 * só remove o trecho do título e colapsa espaços/vírgulas remanescentes).
 * Exemplo real (contato importado): "Fabio Rodrigues, MBA, PMP®" ->
 * "Fabio Rodrigues".
 */
export function removerTitulosAcademicos(nome: string | null | undefined): string | null {
  if (!nome) return null;
  const semTitulos = nome
    .normalize("NFKC")
    .replace(REGEX_TITULOS, " ")
    .replace(/\s*,\s*,+/g, ",")
    .replace(/[\s,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return semTitulos || null;
}

/** { primeiro, ultimo } a partir dos tokens significativos — null quando não há nome. */
export function primeiroUltimoNome(
  nome: string | null | undefined,
): { primeiro: string; ultimo: string } | null {
  const tokens = tokensSignificativosNome(nome);
  if (tokens.length === 0) return null;
  return { primeiro: tokens[0], ultimo: tokens[tokens.length - 1] };
}

/** Assinatura reduzida ("a.silva") — inicial do primeiro nome + último token. Útil como sinal fraco adicional, nunca como confirmação isolada. */
export function assinaturaReduzida(nome: string | null | undefined): string | null {
  const pu = primeiroUltimoNome(nome);
  if (!pu) return null;
  return `${pu.primeiro[0]}.${pu.ultimo}`;
}

/**
 * Similaridade contínua (0 a 1) entre dois nomes — proporção de tokens
 * significativos em comum sobre o total de tokens únicos (Jaccard), usando
 * os tokens SEM títulos acadêmicos (mas COM Júnior/Filho/Neto, propositalmente
 * — ver nota do arquivo). 0 quando um dos dois lados não tem tokens
 * suficientes para uma comparação com sentido.
 */
export function similaridadeNomes(
  nomeA: string | null | undefined,
  nomeB: string | null | undefined,
): number {
  const a = new Set(tokensSignificativosNome(removerTitulosAcademicos(nomeA ?? "") ?? nomeA));
  const b = new Set(tokensSignificativosNome(removerTitulosAcademicos(nomeB ?? "") ?? nomeB));
  if (a.size === 0 || b.size === 0) return 0;
  let intersecao = 0;
  for (const t of a) if (b.has(t)) intersecao++;
  const uniao = a.size + b.size - intersecao;
  return uniao === 0 ? 0 : intersecao / uniao;
}

/** true quando os dois nomes são EXATAMENTE o mesmo (após normalização estrita, títulos removidos). */
export function nomesIguais(
  nomeA: string | null | undefined,
  nomeB: string | null | undefined,
): boolean {
  const a = normalizarNomeEstrito(removerTitulosAcademicos(nomeA ?? "") ?? nomeA);
  const b = normalizarNomeEstrito(removerTitulosAcademicos(nomeB ?? "") ?? nomeB);
  return Boolean(a) && a === b;
}

/**
 * Mesma heurística de `nomesMuitoDiferentesExt` (linkedin-utils.js) e
 * `nomesMuitoDiferentes` (importMinimo.ts): "muito diferentes" = nenhum
 * token significativo em comum. Nomes com dado insuficiente (um dos lados
 * vazio) nunca contam como divergência.
 */
export function nomesMuitoDiferentes(
  nomeA: string | null | undefined,
  nomeB: string | null | undefined,
): boolean {
  return (
    similaridadeNomes(nomeA, nomeB) === 0 &&
    tokensSignificativosNome(nomeA).length > 0 &&
    tokensSignificativosNome(nomeB).length > 0
  );
}
