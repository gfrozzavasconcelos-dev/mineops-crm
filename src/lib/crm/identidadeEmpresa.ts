/**
 * Normalização de nome de empresa para comparação — usada na resolução de
 * contatos por nome+empresa (Seção 7 do pedido). Nunca inventa
 * correspondência entre nomes diferentes: dois nomes só contam como a MESMA
 * empresa quando (a) a chave estrita bate exatamente (mesma regra do banco:
 * `empresas.nome_normalizado = lower(trim(nome))`, ver
 * `supabase/migrations/20260706225833_*.sql`), ou (b) existe um alias
 * EXPLICITAMENTE cadastrado em `ALIASES_EMPRESA_CONFIRMADOS` abaixo — nunca
 * por semelhança textual solta. "EroBrasil"/"ERO Brasil"/"Ero Brasil S.A."/
 * "Ero Copper Brasil" (exemplos do pedido) NUNCA são tratados como iguais
 * automaticamente por esta função — só uma entrada explícita nesta lista (ou
 * o mesmo `empresa_id`) confirma o vínculo.
 */

/** Mesma regra de `empresas.nome_normalizado` (coluna gerada no banco). */
export function normalizarEmpresaChaveEstrita(nome: string | null | undefined): string | null {
  if (!nome) return null;
  const v = nome.trim().toLowerCase();
  return v || null;
}

// Sufixos jurídicos comuns (PT-BR e EN) — removidos SÓ na chave "solta"
// (normalizarEmpresaChaveComparacao), nunca na chave estrita usada para achar
// o `empresa_id` real. Não decide sozinho equivalência: a chave solta serve
// só para o SCORE de "empresa normalizada exata" na resolução (Seção 9), não
// para escolher automaticamente entre candidatos.
const SUFIXOS_JURIDICOS = [
  "s\\.?a\\.?", "ltda\\.?", "eireli", "me", "epp", "sociedade anônima", "sociedade limitada",
  "inc\\.?", "corp\\.?", "corporation", "llc", "ltd\\.?", "co\\.?", "company", "group", "holding",
];
const REGEX_SUFIXO_JURIDICO = new RegExp(`\\b(${SUFIXOS_JURIDICOS.join("|")})\\b\\.?\\s*$`, "gi");

/**
 * Chave "solta" — minúscula, sem pontuação, sem sufixo jurídico ao final,
 * espaços colapsados. Mais tolerante que a chave estrita, mas SÓ usada como
 * sinal de pontuação (Seção 9: "empresa normalizada exata: +25"), nunca para
 * decidir sozinho que duas empresas são a mesma — ver nota do arquivo sobre
 * "EroBrasil" vs. "Ero Brasil S.A.".
 */
export function normalizarEmpresaChaveComparacao(nome: string | null | undefined): string | null {
  if (!nome) return null;
  let v = nome.normalize("NFKC").trim().toLowerCase();
  // Remove sufixo jurídico repetidamente (ex.: "Ero Brasil Ltda. ME" -> duas passadas).
  for (let i = 0; i < 3; i++) {
    const sem = v.replace(REGEX_SUFIXO_JURIDICO, "").trim();
    if (sem === v) break;
    v = sem;
  }
  v = v.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  return v || null;
}

/**
 * Aliases CONFIRMADOS explicitamente — cada entrada mapeia uma chave
 * (normalizarEmpresaChaveComparacao de uma variação conhecida) para o
 * empresa_id real correspondente. Vazio por padrão: nenhum alias é inventado
 * por esta tarefa; cadastrar aqui é uma decisão humana explícita (nunca
 * inferida automaticamente por semelhança de texto), documentando o motivo
 * ao lado de cada entrada.
 *
 * Exemplo de uso (quando confirmado): `{ "ero copper brasil": "<empresa_id
 * real de EroBrasil>" }` — só depois de alguém confirmar que são a mesma
 * empresa comercial, nunca por dedução automática.
 */
export const ALIASES_EMPRESA_CONFIRMADOS: Readonly<Record<string, string>> = {};

/**
 * Resolve um texto de empresa para um `empresa_id`, só quando: (a) a chave
 * estrita bate com `nome_normalizado` de uma empresa candidata (comparação
 * feita por quem chama, contra a lista de empresas carregada), ou (b) existe
 * alias confirmado. Esta função só consulta o mapa de aliases — a
 * comparação por chave estrita é responsabilidade de quem já tem a lista de
 * empresas (evita esta função depender de acesso a rede/Supabase).
 */
export function resolverAliasEmpresaConfirmado(nome: string | null | undefined): string | null {
  const chave = normalizarEmpresaChaveComparacao(nome);
  if (!chave) return null;
  return ALIASES_EMPRESA_CONFIRMADOS[chave] ?? null;
}
