// ---------------------------------------------------------------------------
// CANDIDATOS A ALIAS DE EMPRESA — domínio puro, SOMENTE LEITURA.
//
// `ALIASES_EMPRESA_CONFIRMADOS` está VAZIO. O mecanismo de alias existe em
// `identidadeEmpresa.ts` e é o único caminho, além da chave estrita, que
// vincula empresa automaticamente na importação — mas a lista nunca foi
// preenchida, então na prática o operador refaz o mesmo vínculo manual toda vez
// que "CBMM" chega num CSV.
//
// ESTE MÓDULO NÃO CRIA ALIAS. Ele levanta CANDIDATOS a partir do que já está
// cadastrado, com evidência, para que uma pessoa decida. A distinção é o ponto
// inteiro do módulo:
//
//   candidato  = suspeita calculada, sem valor de verdade
//   alias      = afirmação humana, com autor e data
//
// Confundir os dois transformaria a heurística em fato e faria a importação
// vincular sozinha por semelhança — exatamente o que `vinculoEmpresa.ts` evita.
// Por isso NADA aqui é persistido e nada alimenta ALIASES_EMPRESA_CONFIRMADOS.
// A persistência depende da proposta C, não autorizada.
//
// LIMITAÇÃO DECLARADA: não existe histórico das decisões manuais tomadas no
// preview da importação — nenhuma tabela registra "o operador vinculou este
// nome a esta empresa". Sem esse histórico, a origem `decisao_manual` NÃO é
// produzida por este módulo. Fabricá-la seria inventar evidência humana onde
// houve só cálculo.
// ---------------------------------------------------------------------------

import {
  normalizarEmpresaChaveEstrita,
  normalizarEmpresaChaveComparacao,
  resolverAliasEmpresaConfirmado,
} from "./identidadeEmpresa";
import { tokensEmpresa, siglaEmpresa, distanciaRelativaTexto } from "./vinculoEmpresa";
import { dominioDeWebsite, slugLinkedinEmpresa } from "./duplicadosEmpresas";

export type EmpresaCadastrada = {
  id: string;
  nome: string;
  nome_normalizado?: string | null;
  website?: string | null;
  linkedin?: string | null;
};

/** De onde a sugestão veio. Determina quanta confiança ela merece. */
export type OrigemCandidato =
  | "sigla_extenso"
  | "variacao_juridica"
  | "variacao_ortografica"
  | "dominio_compativel"
  | "linkedin_compatível";

export const LABEL_ORIGEM_CANDIDATO: Record<OrigemCandidato, string> = {
  sigla_extenso: "Sigla × nome por extenso",
  variacao_juridica: "Variação de sufixo societário",
  variacao_ortografica: "Variação ortográfica ou de acento",
  dominio_compativel: "Mesmo domínio corporativo",
  linkedin_compatível: "Mesma página no LinkedIn",
};

/** O que fazer com o candidato — recomendação, nunca decisão. */
export type RecomendacaoAlias = "confirmar" | "revisar" | "rejeitar";

export const LABEL_RECOMENDACAO: Record<RecomendacaoAlias, string> = {
  confirmar: "Confirmar — evidência independente do nome",
  revisar: "Revisar — semelhança de nome, sem prova",
  rejeitar: "Rejeitar — há conflito",
};

export type CandidatoAlias = {
  /** Chave normalizada que viraria o alias, se confirmado por uma pessoa. */
  aliasChave: string;
  /** Nome como está cadastrado no registro de origem. */
  nomeRecebido: string;
  /** Empresa para a qual o alias apontaria. */
  empresaId: string;
  empresaNome: string;
  origem: OrigemCandidato;
  evidencias: string[];
  conflitos: string[];
  confianca: number;
  recomendacao: RecomendacaoAlias;
  /** SEMPRE false neste módulo. Existe para a UI nunca confundir os dois. */
  confirmadoPorHumano: false;
};

const PESO: Record<OrigemCandidato, number> = {
  dominio_compativel: 0.95,
  linkedin_compatível: 0.95,
  sigla_extenso: 0.8,
  variacao_juridica: 0.75,
  variacao_ortografica: 0.7,
};

const DISTANCIA_MAXIMA = 0.15;

/**
 * Levanta candidatos a alias entre as empresas JÁ CADASTRADAS.
 *
 * Cada par plausível gera um candidato apontando o nome menos "canônico" para o
 * mais canônico. Canônico aqui = o cadastro com mais evidência externa
 * (domínio, LinkedIn) e, no empate, o nome mais longo — a sigla vira alias do
 * extenso, não o contrário.
 */
export function levantarCandidatosAlias(empresas: EmpresaCadastrada[]): CandidatoAlias[] {
  const candidatos: CandidatoAlias[] = [];
  const lista = empresas.filter((e) => e && e.id && e.nome);

  // Balde por token — mesma razão de duplicadosEmpresas: nunca N² sobre a base.
  const baldes = new Map<string, EmpresaCadastrada[]>();
  const noBalde = (chave: string, e: EmpresaCadastrada) => {
    const atual = baldes.get(chave);
    if (atual) atual.push(e);
    else baldes.set(chave, [e]);
  };
  for (const e of lista) {
    const dom = dominioDeWebsite(e.website);
    if (dom) noBalde(`dom:${dom}`, e);
    const li = slugLinkedinEmpresa(e.linkedin);
    if (li) noBalde(`li:${li}`, e);
    const comp = normalizarEmpresaChaveComparacao(e.nome);
    if (comp) noBalde(`semesp:${comp.replace(/\s/g, "")}`, e);
    const sig = siglaEmpresa(e.nome);
    if (sig) noBalde(`semesp:${sig}`, e);
    for (const t of tokensEmpresa(e.nome)) noBalde(`tok:${t}`, e);
  }

  const paresVistos = new Set<string>();
  for (const grupo of baldes.values()) {
    if (grupo.length < 2 || grupo.length > 40) continue;
    for (let i = 0; i < grupo.length; i++) {
      for (let j = i + 1; j < grupo.length; j++) {
        const a = grupo[i];
        const b = grupo[j];
        const chavePar = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (paresVistos.has(chavePar)) continue;
        paresVistos.add(chavePar);
        const c = avaliarPar(a, b);
        if (c) candidatos.push(c);
      }
    }
  }

  return candidatos.sort(
    (x, y) => y.confianca - x.confianca || x.aliasChave.localeCompare(y.aliasChave),
  );
}

/** Qual dos dois cadastros é o "canônico" (destino do alias). */
function escolherCanonico(
  a: EmpresaCadastrada,
  b: EmpresaCadastrada,
): [EmpresaCadastrada, EmpresaCadastrada] {
  const forca = (e: EmpresaCadastrada) =>
    (dominioDeWebsite(e.website) ? 2 : 0) + (slugLinkedinEmpresa(e.linkedin) ? 2 : 0);
  const fa = forca(a);
  const fb = forca(b);
  if (fa !== fb) return fa > fb ? [a, b] : [b, a];
  // Empate: o nome mais longo é o canônico — sigla vira alias do extenso.
  return a.nome.length >= b.nome.length ? [a, b] : [b, a];
}

function avaliarPar(a: EmpresaCadastrada, b: EmpresaCadastrada): CandidatoAlias | null {
  const compA = normalizarEmpresaChaveComparacao(a.nome);
  const compB = normalizarEmpresaChaveComparacao(b.nome);
  const estritaA = a.nome_normalizado || normalizarEmpresaChaveEstrita(a.nome);
  const estritaB = b.nome_normalizado || normalizarEmpresaChaveEstrita(b.nome);

  // Nome idêntico não é alias — é duplicata, e quem trata isso é
  // duplicadosEmpresas. Um alias de um nome para ele mesmo não serve para nada.
  if (estritaA && estritaB && estritaA === estritaB) return null;

  const domA = dominioDeWebsite(a.website);
  const domB = dominioDeWebsite(b.website);
  const liA = slugLinkedinEmpresa(a.linkedin);
  const liB = slugLinkedinEmpresa(b.linkedin);

  const evidencias: string[] = [];
  const conflitos: string[] = [];
  let origem: OrigemCandidato | null = null;

  if (domA && domB && domA === domB) {
    origem = "dominio_compativel";
    evidencias.push(`mesmo domínio (${domA})`);
  } else if (liA && liB && liA === liB) {
    origem = "linkedin_compatível";
    evidencias.push("mesma página de empresa no LinkedIn");
  } else {
    const siglaA = siglaEmpresa(a.nome);
    const siglaB = siglaEmpresa(b.nome);
    const semEspA = (compA ?? "").replace(/\s/g, "");
    const semEspB = (compB ?? "").replace(/\s/g, "");
    if ((siglaA && siglaA === semEspB) || (siglaB && siglaB === semEspA)) {
      origem = "sigla_extenso";
      evidencias.push("a sigla de um corresponde ao nome por extenso do outro");
    } else if (compA && compB && compA === compB) {
      origem = "variacao_juridica";
      evidencias.push("mesmo nome ignorando sufixo societário e pontuação");
    } else if (compA && compB) {
      const d = distanciaRelativaTexto(compA, compB);
      if (d > 0 && d <= DISTANCIA_MAXIMA) {
        origem = "variacao_ortografica";
        evidencias.push("diferença compatível com variação ortográfica");
      }
    }
  }

  if (!origem) return null;

  if (domA && domB && domA !== domB) conflitos.push(`domínios diferentes (${domA} × ${domB})`);
  if (liA && liB && liA !== liB) conflitos.push("páginas diferentes no LinkedIn");

  const [canonico, apelidado] = escolherCanonico(a, b);
  const aliasChave = normalizarEmpresaChaveComparacao(apelidado.nome);
  if (!aliasChave) return null;

  // Já confirmado por humano? Então não é candidato — é fato, e o módulo não
  // tem nada a propor.
  if (resolverAliasEmpresaConfirmado(apelidado.nome)) return null;

  const confianca = conflitos.length ? Math.min(PESO[origem], 0.5) : PESO[origem];

  return {
    aliasChave,
    nomeRecebido: apelidado.nome,
    empresaId: canonico.id,
    empresaNome: canonico.nome,
    origem,
    evidencias,
    conflitos,
    confianca,
    recomendacao: recomendar(origem, conflitos.length > 0),
    confirmadoPorHumano: false,
  };
}

/**
 * Recomendação, não decisão.
 *
 * "confirmar" só quando existe evidência INDEPENDENTE DO NOME (domínio ou
 * LinkedIn). Semelhança de nome, por mais alta que seja, é circular: o alias
 * serve justamente para casar nomes diferentes, então usar o próprio nome como
 * prova não acrescenta informação.
 */
function recomendar(origem: OrigemCandidato, temConflito: boolean): RecomendacaoAlias {
  if (temConflito) return "rejeitar";
  if (origem === "dominio_compativel" || origem === "linkedin_compatível") return "confirmar";
  return "revisar";
}

/**
 * Como o alias FICARIA se uma pessoa confirmasse — para a UI mostrar o efeito
 * antes de existir a decisão. Não grava, não altera
 * ALIASES_EMPRESA_CONFIRMADOS, e o registro devolvido não tem autor nem data
 * justamente porque ninguém confirmou ainda.
 */
export function simularAliasConfirmado(c: CandidatoAlias) {
  return {
    aliasChave: c.aliasChave,
    empresaId: c.empresaId,
    /** Sempre null aqui: autor só existe quando há confirmação real. */
    confirmadoPor: null,
    confirmadoEm: null,
    efeito: `Importar "${c.nomeRecebido}" passaria a vincular direto em "${c.empresaNome}", sem revisão manual.`,
  };
}

export function resumirCandidatos(candidatos: CandidatoAlias[]) {
  const porRecomendacao: Record<string, number> = {};
  const porOrigem: Record<string, number> = {};
  for (const c of candidatos) {
    porRecomendacao[c.recomendacao] = (porRecomendacao[c.recomendacao] ?? 0) + 1;
    porOrigem[c.origem] = (porOrigem[c.origem] ?? 0) + 1;
  }
  return { total: candidatos.length, porRecomendacao, porOrigem };
}
