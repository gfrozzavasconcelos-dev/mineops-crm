/**
 * Classificação pura para a importação MÍNIMA de contatos (nome, cargo,
 * empresa, e-mail e/ou telefone apenas) usada por
 * `scripts/import-contatos.ts --minimo`. Não decide status, área,
 * prioridade, observações, fonte ou tags — esses campos não fazem parte
 * desta importação; nenhuma função aqui produz ou aceita qualquer um deles.
 *
 * Prioridade de deduplicação (ordem fixa, diferente da usada em dedupe.ts
 * para a tela /importar, que prioriza LinkedIn): e-mail > telefone > nome +
 * empresa. Reaproveita os normalizadores de e-mail/nome já existentes em
 * dedupe.ts em vez de duplicá-los; telefone e empresa são normalizados aqui
 * porque não existiam lá.
 *
 * Nunca decide sozinho um caso ambíguo — qualquer situação em que e-mail e
 * telefone apontem para contatos diferentes, ou em que o e-mail já esteja
 * ligado a um nome muito diferente, ou em que o mesmo e-mail já apareça em
 * mais de um contato cadastrado, é BLOQUEADA para revisão humana, nunca
 * resolvida por suposição.
 */
import { isValidEmail } from "./format";
import { normalizeEmailChave, normalizeNomeChave } from "./dedupe";
import { nomesMuitoDiferentes } from "./identidadeNome";

// ---------------------------------------------------------------------------
// Normalização (nunca inventa dado: só trim/collapse/lowercase/valida forma)
// ---------------------------------------------------------------------------

export function normalizarNomeMinimo(bruto: string | null | undefined): string {
  return (bruto ?? "").replace(/\s+/g, " ").trim();
}

export function normalizarCargoMinimo(bruto: string | null | undefined): string {
  return (bruto ?? "").replace(/\s+/g, " ").trim();
}

export function normalizarEmailMinimo(bruto: string | null | undefined): {
  valor: string | null;
  valido: boolean;
} {
  const semEspacos = (bruto ?? "").replace(/\s+/g, "");
  const valor = normalizeEmailChave(semEspacos);
  if (!valor) return { valor: null, valido: false };
  return { valor, valido: isValidEmail(valor) };
}

/**
 * Telefone: a chave de comparação remove tudo que não é dígito ou "+" (nunca
 * decide DDD/código de país ausente); o valor legível preserva exatamente o
 * que foi digitado (só colapsa espaços), incluindo código de país se já
 * informado. "Válido" aqui só significa "tem dígitos suficientes para ser um
 * telefone real" (>= 8) — não valida DDD nem formato de país específico, para
 * nunca inventar nem rejeitar um número real por formatação regional.
 */
export function normalizarTelefoneMinimo(bruto: string | null | undefined): {
  legivel: string | null;
  chave: string | null;
  valido: boolean;
} {
  const original = (bruto ?? "").trim();
  if (!original) return { legivel: null, chave: null, valido: false };
  const legivel = original.replace(/\s+/g, " ");
  const chave = original.replace(/[^\d+]/g, "");
  const digitos = chave.replace(/\D/g, "");
  return { legivel, chave, valido: digitos.length >= 8 };
}

export function normalizarEmpresaMinimo(bruto: string | null | undefined): {
  exibicao: string | null;
  chave: string | null;
} {
  const exibicao = (bruto ?? "").replace(/\s+/g, " ").trim();
  if (!exibicao) return { exibicao: null, chave: null };
  return { exibicao, chave: exibicao.toLowerCase() };
}

/**
 * "Nomes muito diferentes" (Seção 4: e-mail já ligado a nome muito diferente
 * -> bloquear) — reexportado de `identidadeNome.ts` (fonte única, também usada
 * por `resolverContato.ts`). Bug real corrigido nesta auditoria: esta função
 * tinha uma segunda implementação local aqui, sem remoção de acento e com
 * limiar de tamanho de token diferente (>=3, sem lista de conectores) — dois
 * nomes que só divergiam por acentuação (ex.: "José" vs "Jose") podiam ser
 * classificados como "muito diferentes" só nesta importação, apesar do
 * comentário anterior afirmar (incorretamente) que era "a mesma heurística".
 */
export { nomesMuitoDiferentes } from "./identidadeNome";

// ---------------------------------------------------------------------------
// Reconhecimento de cabeçalhos (Seção 2 — só os 5 campos permitidos)
// ---------------------------------------------------------------------------

const CANDIDATOS_MINIMO = {
  nome: ["nome", "name"],
  cargo: ["cargo", "funcao", "função", "title", "position", "posicao", "posição"],
  empresa: [
    "empresa",
    "company",
    "empresa vinculada",
    "nome da empresa",
    "organizacao",
    "organização",
  ],
  email: ["email", "e-mail", "e mail"],
  telefone: [
    "telefone",
    "celular",
    "phone",
    "fone",
    "whatsapp",
    "telefone/celular",
    "telefone ou celular",
  ],
};

function normalizeChaveCabecalho(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export type CabecalhosMinimo = {
  nome: string | null;
  cargo: string | null;
  empresa: string | null;
  email: string | null;
  telefone: string | null;
};

export function resolverCabecalhosMinimo(headers: string[]): CabecalhosMinimo {
  const resolve = (candidatos: string[]) =>
    headers.find((h) => candidatos.includes(normalizeChaveCabecalho(h))) ?? null;
  return {
    nome: resolve(CANDIDATOS_MINIMO.nome),
    cargo: resolve(CANDIDATOS_MINIMO.cargo),
    empresa: resolve(CANDIDATOS_MINIMO.empresa),
    email: resolve(CANDIDATOS_MINIMO.email),
    telefone: resolve(CANDIDATOS_MINIMO.telefone),
  };
}

// ---------------------------------------------------------------------------
// Classificação do lote (Seções 3-6)
// ---------------------------------------------------------------------------

export type LinhaBrutaMinima = {
  linha: number;
  arquivoOrigem: string;
  nome: string;
  cargo: string;
  empresa: string;
  email: string;
  telefone: string;
};

/** Só os campos que esta importação lê/compara — nunca status/área/prioridade/observações/fonte/tags. */
export type ContatoExistenteMinimo = {
  id: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  cargo: string | null;
  empresa_id: string | null;
};

export type EmpresaExistenteMinima = { id: string; nome: string };

export type CamposAPreencher = Partial<{
  email: string;
  telefone: string;
  cargo: string;
  empresa_id: string;
}>;

export type ResultadoLinhaMinima =
  | {
      tipo: "bloqueado";
      motivo: string;
      linha: LinhaBrutaMinima;
      detalhes?: Record<string, unknown>;
    }
  | { tipo: "mesclado_no_lote"; linha: LinhaBrutaMinima; chaveLote: string }
  | {
      tipo: "novo";
      linha: LinhaBrutaMinima;
      nome: string;
      cargo: string;
      email: string | null;
      telefone: string | null;
      empresaId: string | null;
      empresaNovaNome: string | null;
    }
  | {
      tipo: "atualizacao";
      linha: LinhaBrutaMinima;
      contatoExistenteId: string;
      nivelConfianca: "email" | "telefone" | "nome_empresa";
      camposAPreencher: CamposAPreencher;
    };

function chaveLoteDeIdentidade(
  emailUsavel: string | null,
  telefoneChaveUsavel: string | null,
  nome: string,
  empresaChave: string | null,
): string {
  if (emailUsavel) return `email:${emailUsavel}`;
  if (telefoneChaveUsavel) return `tel:${telefoneChaveUsavel}`;
  return `nomeempresa:${nome.toLowerCase()}|${empresaChave ?? "sem-empresa"}`;
}

/**
 * Classifica um lote de linhas (de 1 ou mais arquivos combinados) contra os
 * contatos/empresas já existentes. Nunca grava nada — só decide o que SERIA
 * feito. `empresasNovas` devolve a exibição (grafia original, primeira vista)
 * de cada empresa nova distinta que precisaria ser criada.
 */
export function classificarLoteMinimo(
  linhas: LinhaBrutaMinima[],
  existentesContatos: ContatoExistenteMinimo[],
  existentesEmpresas: EmpresaExistenteMinima[],
): { resultados: ResultadoLinhaMinima[]; empresasNovas: string[] } {
  const porEmail = new Map<string, ContatoExistenteMinimo[]>();
  const porTelefone = new Map<string, ContatoExistenteMinimo[]>();
  const porNomeEmpresa = new Map<string, ContatoExistenteMinimo[]>();

  for (const c of existentesContatos) {
    const emailChave = normalizeEmailChave(c.email);
    if (emailChave) porEmail.set(emailChave, [...(porEmail.get(emailChave) ?? []), c]);
    const telChave = (c.telefone ?? "").replace(/[^\d+]/g, "");
    if (telChave) porTelefone.set(telChave, [...(porTelefone.get(telChave) ?? []), c]);
    const nomeChave = normalizeNomeChave(c.nome) ?? "";
    const key2 = `${nomeChave}|${c.empresa_id ?? "sem-empresa"}`;
    porNomeEmpresa.set(key2, [...(porNomeEmpresa.get(key2) ?? []), c]);
  }

  const empresaPorChave = new Map(
    existentesEmpresas.map((e) => [normalizarEmpresaMinimo(e.nome).chave as string, e]),
  );

  const resultados: ResultadoLinhaMinima[] = [];
  const empresasNovasPorChave = new Map<string, string>();
  const novosPorChaveLote = new Map<string, ResultadoLinhaMinima & { tipo: "novo" }>();

  for (const linhaBruta of linhas) {
    const nome = normalizarNomeMinimo(linhaBruta.nome);
    if (!nome) {
      resultados.push({ tipo: "bloqueado", motivo: "nome_ausente", linha: linhaBruta });
      continue;
    }

    const cargo = normalizarCargoMinimo(linhaBruta.cargo);
    const { exibicao: empresaNome, chave: empresaChave } = normalizarEmpresaMinimo(
      linhaBruta.empresa,
    );
    const empresaExistente = empresaChave ? empresaPorChave.get(empresaChave) : undefined;

    const { valor: email, valido: emailValido } = normalizarEmailMinimo(linhaBruta.email);
    const emailInvalidoBruto = !!linhaBruta.email?.trim() && !emailValido;
    const {
      legivel: telefone,
      chave: telefoneChave,
      valido: telefoneValido,
    } = normalizarTelefoneMinimo(linhaBruta.telefone);
    const telefoneInvalidoBruto = !!linhaBruta.telefone?.trim() && !telefoneValido;

    const emailUsavel = emailValido ? email : null;
    const telefoneUsavel = telefoneValido ? telefone : null;
    const telefoneChaveUsavel = telefoneValido ? telefoneChave : null;

    if (!emailUsavel && !telefoneUsavel) {
      resultados.push({
        tipo: "bloqueado",
        motivo: "sem_dado_de_contato",
        linha: linhaBruta,
        detalhes: { emailInvalidoBruto, telefoneInvalidoBruto },
      });
      continue;
    }

    const matchEmail = emailUsavel ? (porEmail.get(emailUsavel) ?? []) : [];
    const matchTelefone = telefoneChaveUsavel ? (porTelefone.get(telefoneChaveUsavel) ?? []) : [];
    const chaveNomeEmpresaDb = `${normalizeNomeChave(nome) ?? ""}|${empresaExistente?.id ?? "sem-empresa"}`;
    const matchNomeEmpresa = porNomeEmpresa.get(chaveNomeEmpresaDb) ?? [];

    if (matchEmail.length > 1) {
      resultados.push({
        tipo: "bloqueado",
        motivo: "email_ja_ambiguo_no_banco",
        linha: linhaBruta,
        detalhes: { candidatos: matchEmail.map((c) => c.id) },
      });
      continue;
    }
    if (matchEmail[0] && matchTelefone[0] && matchEmail[0].id !== matchTelefone[0].id) {
      resultados.push({
        tipo: "bloqueado",
        motivo: "email_e_telefone_em_contatos_diferentes",
        linha: linhaBruta,
        detalhes: { emailContatoId: matchEmail[0].id, telefoneContatoId: matchTelefone[0].id },
      });
      continue;
    }
    if (matchEmail[0] && nomesMuitoDiferentes(nome, matchEmail[0].nome)) {
      resultados.push({
        tipo: "bloqueado",
        motivo: "email_associado_a_nome_muito_diferente",
        linha: linhaBruta,
        detalhes: { nomeExistente: matchEmail[0].nome, contatoExistenteId: matchEmail[0].id },
      });
      continue;
    }

    const existenteAlvo = matchEmail[0] ?? matchTelefone[0] ?? matchNomeEmpresa[0] ?? null;
    if (existenteAlvo) {
      const nivelConfianca: "email" | "telefone" | "nome_empresa" = matchEmail[0]
        ? "email"
        : matchTelefone[0]
          ? "telefone"
          : "nome_empresa";
      const camposAPreencher: CamposAPreencher = {};
      if (!existenteAlvo.email && emailUsavel) camposAPreencher.email = emailUsavel;
      if (!existenteAlvo.telefone && telefoneUsavel) camposAPreencher.telefone = telefone as string;
      if ((!existenteAlvo.cargo || existenteAlvo.cargo === "—") && cargo)
        camposAPreencher.cargo = cargo;
      if (!existenteAlvo.empresa_id && empresaExistente)
        camposAPreencher.empresa_id = empresaExistente.id;
      resultados.push({
        tipo: "atualizacao",
        linha: linhaBruta,
        contatoExistenteId: existenteAlvo.id,
        nivelConfianca,
        camposAPreencher,
      });
      continue;
    }

    const chaveLote = chaveLoteDeIdentidade(emailUsavel, telefoneChaveUsavel, nome, empresaChave);
    const jaNoLote = novosPorChaveLote.get(chaveLote);
    if (jaNoLote) {
      if (!jaNoLote.email && emailUsavel) jaNoLote.email = emailUsavel;
      if (!jaNoLote.telefone && telefoneUsavel) jaNoLote.telefone = telefone;
      if (!jaNoLote.cargo && cargo) jaNoLote.cargo = cargo;
      if (!jaNoLote.empresaId && empresaExistente) jaNoLote.empresaId = empresaExistente.id;
      resultados.push({ tipo: "mesclado_no_lote", linha: linhaBruta, chaveLote });
      continue;
    }

    if (empresaChave && !empresaExistente && !empresasNovasPorChave.has(empresaChave)) {
      empresasNovasPorChave.set(empresaChave, empresaNome as string);
    }

    const novo: ResultadoLinhaMinima & { tipo: "novo" } = {
      tipo: "novo",
      linha: linhaBruta,
      nome,
      cargo,
      email: emailUsavel,
      telefone: telefoneUsavel ? telefone : null,
      empresaId: empresaExistente?.id ?? null,
      empresaNovaNome: empresaExistente ? null : empresaNome,
    };
    novosPorChaveLote.set(chaveLote, novo);
    resultados.push(novo);
  }

  return { resultados, empresasNovas: [...empresasNovasPorChave.values()] };
}
