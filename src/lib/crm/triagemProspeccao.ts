// ---------------------------------------------------------------------------
// Triagem de linhas colhidas em massa no LinkedIn (página "Pessoas" de uma
// empresa) — a ponte entre o extrator multiempresa e o CRM.
//
// Por que este módulo existe: as extensões de scraping arquivadas em
// `extensions/archive/` terminam num CSV cru e poluído, importado à mão. Duas
// consequências ruins que este módulo resolve ANTES de qualquer escrita no
// banco:
//
//   1. LIXO. A heurística de extração das três variantes (sobe 4 níveis de
//      parentElement e lê innerText) captura o próprio usuário na navbar,
//      "Pessoas que você talvez conheça", rodapé e cards vazios — a
//      `linkedin-scr-v2` chega a empurrar `{nome:'—', cargo:'—'}` de propósito
//      para todo link não casado. Nada disso pode virar contato.
//   2. AUSÊNCIA DE PRIORIZAÇÃO. Nenhuma das três classifica nada; a `eexxx`
//      apenas digita a keyword fixa 'gerente' no campo de busca do LinkedIn,
//      o que descarta justamente diretor/superintendente (público-alvo MAIS
//      alto que gerente).
//
// REGRA CRÍTICA: este módulo NÃO tem régua própria de senioridade/área/
// prioridade. Ele delega inteiramente a `classify.ts`/`areaClassifier.ts`, que
// são a implementação vigente da régua comercial documentada em
// `docs/claude/crm-negocio.md`. Uma segunda lista de palavras-chave aqui
// recriaria exatamente a divergência que a extensão descontinuada tinha
// (`chrome-extension-extrator/lib/classifier.js`, pontuação 0-100 própria).
// ---------------------------------------------------------------------------

import { classificarContato, classificarAreaContato, classificarSenioridadeContato } from "./classify.ts";
import type { AreaOficial, Prioridade, SenioridadeOficial } from "./classify.ts";
import { normalizarUrlLinkedin } from "./linkedinIdentity.ts";
import { normalizarEmpresaChaveComparacao } from "./identidadeEmpresa.ts";

/** Linha crua como sai do extrator (mesmos campos que a `extension-v3` produz). */
export type LinhaColhida = {
  nome?: string | null;
  cargo?: string | null;
  /** Nome da empresa, normalmente derivado da URL `/company/<slug>/people/`. */
  empresa?: string | null;
  empresaUrl?: string | null;
  /** URL do perfil (`/in/<slug>`) — única chave de identidade confiável. */
  link?: string | null;
};

/** Motivo pelo qual uma linha foi descartada antes de qualquer classificação. */
export type MotivoDescarte =
  | "SEM_LINKEDIN"
  | "LINKEDIN_INVALIDO"
  | "PERFIL_OPACO"
  | "SEM_NOME"
  | "NOME_PLACEHOLDER"
  | "NOME_NAO_E_PESSOA";

export type LinhaDescartada = {
  aceita: false;
  motivo: MotivoDescarte;
  /** Texto curto e legível para a UI de triagem explicar a exclusão. */
  explicacao: string;
  original: LinhaColhida;
};

export type LinhaTriada = {
  aceita: true;
  nome: string;
  cargo: string | null;
  empresa: string | null;
  /** URL canônica `https://www.linkedin.com/in/<slug>` — nunca a URL crua. */
  linkedin: string;
  /** Slug canônico — é o valor de `contatos.linkedin_normalizado`. */
  slug: string;
  /** Chave de deduplicação entre empresas/execuções (nunca a URL crua). */
  chaveDedupe: string;
  /** Chave da empresa para agrupar/casar com `empresas` do CRM (null se ausente). */
  chaveEmpresa: string | null;
  prioridade: Prioridade;
  senioridade: SenioridadeOficial;
  area: AreaOficial;
  /** Sinais que explicam o veredito — a UI mostra isto, nunca só o rótulo. */
  sinais: string[];
};

export type ResultadoTriagem = LinhaTriada | LinhaDescartada;

// Placeholders que os extratores arquivados gravam quando não conseguem ler o
// card. `linkedin-scr-v2` usa "—" literal em nome E cargo (Etapa 4).
const NOMES_PLACEHOLDER = new Set(["—", "-", "--", "?", "n/a", "na", "sem nome", "linkedin member", "usuário do linkedin", "usuario do linkedin"]);

// Textos que aparecem no lugar do nome quando a heurística de "subir 4 níveis"
// pega um bloco de UI em vez de um card de pessoa. Comparados sobre o nome
// inteiro normalizado (nunca `includes`, para não descartar alguém chamado
// "Vitória" por causa de "vitória" em outro contexto).
const NOMES_NAO_PESSOA = new Set([
  "pessoas que você talvez conheça",
  "pessoas que voce talvez conheca",
  "people also viewed",
  "mais perfis para você",
  "mais perfis para voce",
  "seguir",
  "follow",
  "conectar",
  "connect",
  "mensagem",
  "message",
  "ver perfil completo",
  "cadastre-se",
  "entrar",
  "sign in",
  "join now",
]);

function limpar(valor: string | null | undefined): string {
  return (valor ?? "").replace(/\s+/g, " ").trim();
}

function normalizarParaComparacao(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/**
 * Slug opaco = URN interno do LinkedIn (`/in/ACwAAAB1c...`), servido quando o
 * perfil não expõe vanity URL. Não é lixo — é uma pessoa real — mas NÃO serve
 * como identidade estável: o mesmo perfil aparece como URN numa página e como
 * slug legível em outra, então deduplicar por ele criaria duplicata garantida
 * no CRM (limitação registrada em `extensions/archive/README.md`, §4).
 */
function pareceSlugOpaco(slug: string): boolean {
  // URNs começam com "ACwAAA"/"ACoAAA" e são longos, sem hífen separando
  // palavras. Exigimos os dois sinais para nunca descartar um nome real longo.
  // Case-insensitive de propósito: `normalizarUrlLinkedin` devolve o slug
  // canônico em MINÚSCULAS, então um regex ancorado em "AC" maiúsculo nunca
  // casaria (bug pego pelo próprio teste desta função).
  if (/^ac[a-z0-9]{10,}$/i.test(slug)) return true;
  return slug.length >= 24 && !slug.includes("-");
}

/**
 * Aplica a triagem completa a uma linha crua: valida identidade, rejeita lixo e
 * classifica pela régua oficial. Nunca lança — toda entrada produz um veredito.
 */
export function triarLinhaColhida(linha: LinhaColhida): ResultadoTriagem {
  const nomeBruto = limpar(linha.nome);
  const cargoBruto = limpar(linha.cargo);
  const empresaBruta = limpar(linha.empresa);
  const linkBruto = limpar(linha.link);

  if (!linkBruto) {
    return {
      aceita: false,
      motivo: "SEM_LINKEDIN",
      explicacao: "Linha sem URL de perfil — sem identidade, não pode virar contato.",
      original: linha,
    };
  }

  const identidade = normalizarUrlLinkedin(linkBruto);
  if (!identidade.valido || !identidade.slugCanonico || !identidade.urlCanonica) {
    return {
      aceita: false,
      motivo: "LINKEDIN_INVALIDO",
      explicacao: `Não é uma URL de perfil de pessoa reconhecível: ${linkBruto}`,
      original: linha,
    };
  }

  if (pareceSlugOpaco(identidade.slugCanonico)) {
    return {
      aceita: false,
      motivo: "PERFIL_OPACO",
      explicacao:
        "Perfil servido com URN interno do LinkedIn em vez de URL legível — identidade instável, deduplicar por ela geraria contato duplicado.",
      original: linha,
    };
  }

  if (!nomeBruto) {
    return {
      aceita: false,
      motivo: "SEM_NOME",
      explicacao: "Card sem nome legível (extração provavelmente rodou antes do card renderizar).",
      original: linha,
    };
  }

  const nomeComparacao = normalizarParaComparacao(nomeBruto);
  if (NOMES_PLACEHOLDER.has(nomeComparacao)) {
    return {
      aceita: false,
      motivo: "NOME_PLACEHOLDER",
      explicacao: `Nome é um placeholder do extrator ("${nomeBruto}"), não uma pessoa.`,
      original: linha,
    };
  }
  if (NOMES_NAO_PESSOA.has(nomeComparacao)) {
    return {
      aceita: false,
      motivo: "NOME_NAO_E_PESSOA",
      explicacao: `"${nomeBruto}" é texto de interface do LinkedIn, não um nome — o card capturado não era de uma pessoa.`,
      original: linha,
    };
  }

  // Cargo placeholder não invalida a linha (a pessoa existe e o cargo pode ser
  // preenchido depois, no CRM) — só não alimenta a classificação.
  const cargo = cargoBruto && !NOMES_PLACEHOLDER.has(normalizarParaComparacao(cargoBruto)) ? cargoBruto : null;

  // Régua OFICIAL, sem reimplementação local. Sem cargo, `classificarContato`
  // receberia string vazia e devolveria "Média" por fallback de área — o que
  // seria um chute apresentado como veredito. Nesse caso marcamos explicitamente.
  const senioridade = classificarSenioridadeContato({ cargo });
  const area = classificarAreaContato({ cargo });
  const prioridade: Prioridade = cargo ? classificarContato(cargo) : "Média";

  const sinais: string[] = [];
  if (cargo) {
    sinais.push(`cargo: "${cargo}"`);
    sinais.push(`senioridade: ${senioridade}`);
    sinais.push(`área: ${area}`);
  } else {
    sinais.push("cargo não capturado — prioridade provisória, revisar manualmente");
  }
  if (empresaBruta) sinais.push(`empresa: ${empresaBruta}`);
  identidade.correcoes.forEach((c) => sinais.push(`URL normalizada: ${c}`));

  return {
    aceita: true,
    nome: nomeBruto,
    cargo,
    empresa: empresaBruta || null,
    linkedin: identidade.urlCanonica,
    slug: identidade.slugCanonico,
    chaveDedupe: identidade.chaveComparacao ?? identidade.slugCanonico,
    chaveEmpresa: normalizarEmpresaChaveComparacao(empresaBruta),
    prioridade,
    senioridade,
    area,
    sinais,
  };
}

export type LoteTriado = {
  aceitas: LinhaTriada[];
  descartadas: LinhaDescartada[];
  /** Aceitas removidas por já existirem no próprio lote (mesma chaveDedupe). */
  duplicadasNoLote: LinhaTriada[];
  /** Contagem por motivo de descarte — alimenta o resumo da UI de triagem. */
  resumoDescartes: Record<string, number>;
  /** Contagem por prioridade entre as aceitas — o usuário tria a fila de cima. */
  resumoPrioridades: Record<Prioridade, number>;
};

/**
 * Tria um lote inteiro e deduplica dentro dele pela chave canônica.
 *
 * Deduplicação por `chaveDedupe` (chave agressiva do slug), NUNCA pela URL
 * exata como as extensões arquivadas fazem: elas comparam `a.href` cru, então
 * `/in/joao-silva` e `/in/joao-silva/` são duas pessoas diferentes para elas.
 * Aqui a primeira ocorrência ganha e as demais vão para `duplicadasNoLote`
 * (nunca descartadas em silêncio — o usuário precisa poder auditar).
 *
 * Esta função NÃO consulta o banco: dedupe contra o CRM é uma etapa separada,
 * feita pelo resolvedor de 4 níveis que já existe na extensão conectora.
 */
export function triarLote(linhas: LinhaColhida[]): LoteTriado {
  const aceitas: LinhaTriada[] = [];
  const descartadas: LinhaDescartada[] = [];
  const duplicadasNoLote: LinhaTriada[] = [];
  const vistas = new Set<string>();

  for (const linha of linhas ?? []) {
    const resultado = triarLinhaColhida(linha);
    if (!resultado.aceita) {
      descartadas.push(resultado);
      continue;
    }
    if (vistas.has(resultado.chaveDedupe)) {
      duplicadasNoLote.push(resultado);
      continue;
    }
    vistas.add(resultado.chaveDedupe);
    aceitas.push(resultado);
  }

  const resumoDescartes: Record<string, number> = {};
  for (const d of descartadas) {
    resumoDescartes[d.motivo] = (resumoDescartes[d.motivo] ?? 0) + 1;
  }

  const resumoPrioridades: Record<Prioridade, number> = {
    Alta: 0,
    Média: 0,
    Baixa: 0,
    Descartar: 0,
  };
  for (const a of aceitas) resumoPrioridades[a.prioridade] += 1;

  return { aceitas, descartadas, duplicadasNoLote, resumoDescartes, resumoPrioridades };
}

/** Ordem de trabalho da fila de triagem: maior potencial comercial primeiro. */
const PESO_PRIORIDADE: Record<Prioridade, number> = {
  Alta: 0,
  Média: 1,
  Baixa: 2,
  Descartar: 3,
};

/**
 * Ordena as aceitas para a UI de triagem: prioridade Alta primeiro e, dentro da
 * mesma prioridade, ordem alfabética estável por nome (nunca a ordem de
 * raspagem, que é a ordem arbitrária do DOM do LinkedIn).
 */
export function ordenarParaTriagem(linhas: LinhaTriada[]): LinhaTriada[] {
  return [...linhas].sort((a, b) => {
    const peso = PESO_PRIORIDADE[a.prioridade] - PESO_PRIORIDADE[b.prioridade];
    if (peso !== 0) return peso;
    return a.nome.localeCompare(b.nome, "pt-BR");
  });
}
