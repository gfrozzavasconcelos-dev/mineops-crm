// ---------------------------------------------------------------------------
// ATRIBUIÇÃO ASSISTIDA DE RESPONSÁVEL — domínio puro.
//
// PROBLEMA REAL: 3.063 dos 3.165 contatos da base não têm responsável
// (volumetria de 2026-08-05). Sem responsável ninguém responde pelo contato, e
// o registro de interação BLOQUEIA — foi exatamente assim que a base ficou
// órfã. Resolver isso um a um não é viável nessa ordem de grandeza.
//
// O QUE ESTE MÓDULO FAZ: descreve, com precisão, o que uma atribuição em lote
// FARIA. Quantos contatos, quais, quais ficam de fora e por quê.
//
// O QUE ELE NÃO FAZ, e não vai fazer aqui: escrever. Nenhuma função deste
// arquivo toca Supabase. A execução exige autorização explícita do usuário
// (CLAUDE.md, Seção 4 — atribuição em lote é operação de escrita em dado real)
// e o contrato de execução abaixo existe para que, quando for autorizada, ela
// seja feita em lotes pequenos, idempotente e reversível — nunca um UPDATE
// gigante de uma vez.
//
// Por que um UPDATE único seria ruim mesmo com autorização: 3.063 linhas numa
// transação só, sem registro do que mudou, é irreversível na prática. Se o
// filtro estivesse errado, não haveria como saber quais linhas já tinham
// responsável antes.
// ---------------------------------------------------------------------------

/** Contato na forma mínima que o preview precisa. */
export type ContatoAtribuivel = {
  id: string;
  nome: string;
  status: string;
  responsavel_id?: string | null;
  empresa_id?: string | null;
  empresaNome?: string | null;
  fonte?: string | null;
  prioridade?: string | null;
  area?: string | null;
  senioridade?: string | null;
};

/**
 * Filtros do preview. Lista VAZIA significa "não filtra por este campo" —
 * nunca "nenhum valor aceito". A diferença importa: um filtro vazio interpretado
 * como restritivo zeraria o resultado em silêncio.
 */
export type FiltrosAtribuicao = {
  empresas: string[];
  fontes: string[];
  status: string[];
  prioridades: string[];
  areas: string[];
  senioridades: string[];
};

export const FILTROS_ATRIBUICAO_VAZIO: FiltrosAtribuicao = {
  empresas: [],
  fontes: [],
  status: [],
  prioridades: [],
  areas: [],
  senioridades: [],
};

/** Por que um contato do universo filtrado NÃO seria atribuído. */
export type MotivoExclusao = "ja_tem_responsavel" | "fora_do_filtro";

export const LABEL_MOTIVO_EXCLUSAO: Record<MotivoExclusao, string> = {
  ja_tem_responsavel: "Já tem responsável — nunca é sobrescrito",
  fora_do_filtro: "Fora dos filtros selecionados",
};

export type PreviewAtribuicao = {
  /** Contatos que RECEBERIAM o responsável. */
  afetados: ContatoAtribuivel[];
  /** Primeiros N afetados, para conferência visual antes de decidir. */
  amostra: ContatoAtribuivel[];
  /** Quantos ficaram de fora, por motivo. */
  excluidos: Record<MotivoExclusao, number>;
  /** Distribuição dos afetados, para o operador ver se o filtro pegou o que queria. */
  porEmpresa: { chave: string; quantidade: number }[];
  porStatus: { chave: string; quantidade: number }[];
  porArea: { chave: string; quantidade: number }[];
  /** Quantos lotes a execução levaria, com o tamanho de lote atual. */
  lotes: number;
};

export const TAMANHO_AMOSTRA = 25;

/**
 * Tamanho do lote de execução.
 *
 * Pequeno de propósito. Com 3.063 contatos, 50 por lote dá ~62 requisições:
 * cada uma confirma o que gravou, uma falha isolada não derruba as outras, e o
 * progresso é visível. Um lote grande falharia inteiro por causa de uma linha.
 */
export const TAMANHO_LOTE_ATRIBUICAO = 50;

function passaNaLista(valor: string | null | undefined, lista: string[]): boolean {
  if (lista.length === 0) return true;
  return Boolean(valor) && lista.includes(String(valor));
}

/** O contato está dentro dos filtros escolhidos? (Ignora o responsável.) */
export function contatoDentroDoFiltro(c: ContatoAtribuivel, f: FiltrosAtribuicao): boolean {
  return (
    passaNaLista(c.empresa_id, f.empresas) &&
    passaNaLista(c.fonte, f.fontes) &&
    passaNaLista(c.status, f.status) &&
    passaNaLista(c.prioridade, f.prioridades) &&
    passaNaLista(c.area, f.areas) &&
    passaNaLista(c.senioridade, f.senioridades)
  );
}

function contar(
  itens: ContatoAtribuivel[],
  chaveDe: (c: ContatoAtribuivel) => string,
): { chave: string; quantidade: number }[] {
  const mapa = new Map<string, number>();
  for (const c of itens) {
    const chave = chaveDe(c);
    mapa.set(chave, (mapa.get(chave) ?? 0) + 1);
  }
  return [...mapa.entries()]
    .map(([chave, quantidade]) => ({ chave, quantidade }))
    .sort((a, b) => b.quantidade - a.quantidade || a.chave.localeCompare(b.chave));
}

/**
 * Descreve a atribuição sem executá-la.
 *
 * REGRA CENTRAL: contato que JÁ TEM responsável nunca entra. Sobrescrever a
 * atribuição de outra pessoa em massa é o tipo de erro que ninguém desfaz —
 * a informação anterior simplesmente deixa de existir. Quem quiser transferir
 * carteira faz isso conscientemente, contato a contato ou por um fluxo próprio.
 */
export function simularAtribuicao(
  contatos: ContatoAtribuivel[],
  filtros: FiltrosAtribuicao,
): PreviewAtribuicao {
  const afetados: ContatoAtribuivel[] = [];
  const excluidos: Record<MotivoExclusao, number> = {
    ja_tem_responsavel: 0,
    fora_do_filtro: 0,
  };

  for (const c of contatos) {
    if (!contatoDentroDoFiltro(c, filtros)) {
      excluidos.fora_do_filtro += 1;
      continue;
    }
    if (c.responsavel_id) {
      excluidos.ja_tem_responsavel += 1;
      continue;
    }
    afetados.push(c);
  }

  return {
    afetados,
    amostra: afetados.slice(0, TAMANHO_AMOSTRA),
    excluidos,
    porEmpresa: contar(afetados, (c) => c.empresaNome ?? "Sem empresa"),
    porStatus: contar(afetados, (c) => c.status),
    porArea: contar(afetados, (c) => c.area ?? "Sem área"),
    lotes: Math.ceil(afetados.length / TAMANHO_LOTE_ATRIBUICAO),
  };
}

// ---------------------------------------------------------------------------
// CONTRATO DE EXECUÇÃO — definido agora, executado só depois de autorizado.
//
// Nada abaixo grava. São as funções que a execução usaria, prontas e testadas,
// para que a autorização não venha acompanhada de código improvisado.
// ---------------------------------------------------------------------------

export type LoteAtribuicao = {
  indice: number;
  ids: string[];
};

/** Quebra os afetados em lotes pequenos e estáveis (ordem preservada). */
export function montarLotesAtribuicao(
  afetados: ContatoAtribuivel[],
  tamanho: number = TAMANHO_LOTE_ATRIBUICAO,
): LoteAtribuicao[] {
  const limite = Math.max(1, Math.trunc(tamanho) || 1);
  const lotes: LoteAtribuicao[] = [];
  for (let i = 0; i < afetados.length; i += limite) {
    lotes.push({ indice: lotes.length, ids: afetados.slice(i, i + limite).map((c) => c.id) });
  }
  return lotes;
}

/**
 * Filtro de IDEMPOTÊNCIA do UPDATE, além do `id`.
 *
 * `responsavel_id IS NULL` viaja junto com cada gravação: reexecutar o mesmo
 * lote (retry, dupla submissão, execução interrompida no meio) afeta 0 linhas
 * em vez de sobrescrever quem já foi atribuído nesse intervalo. Sem isso, um
 * retry depois de uma falha parcial reatribuiria contatos que outra pessoa
 * acabou de pegar.
 */
export const CONDICAO_IDEMPOTENCIA_ATRIBUICAO = "responsavel_id IS NULL";

export type ResultadoItemAtribuicao = {
  contatoId: string;
  /** "atribuido" | "ja_tinha" (idempotência barrou) | "erro". */
  estado: "atribuido" | "ja_tinha" | "erro";
  erro?: string;
};

export type ResultadoLoteAtribuicao = {
  indice: number;
  itens: ResultadoItemAtribuicao[];
};

/** Resumo por contato, nunca só "N atualizados" — auditoria exige o individual. */
export function resumirExecucao(lotes: ResultadoLoteAtribuicao[]) {
  const itens = lotes.flatMap((l) => l.itens);
  return {
    total: itens.length,
    atribuidos: itens.filter((i) => i.estado === "atribuido").length,
    jaTinham: itens.filter((i) => i.estado === "ja_tinha").length,
    erros: itens.filter((i) => i.estado === "erro"),
    /** Só os que falharam — a retentativa nunca reprocessa quem já deu certo. */
    idsParaRetentar: itens.filter((i) => i.estado === "erro").map((i) => i.contatoId),
  };
}

/**
 * IDs a reverter: só os que ESTA execução atribuiu.
 *
 * A reversão devolve `responsavel_id` a NULL apenas nesses — nunca em quem já
 * tinha responsável antes, e nunca em quem falhou (não mudou nada). É por isso
 * que o resultado precisa ser por contato: sem ele, "desfazer" seria um chute.
 */
export function idsParaReverter(lotes: ResultadoLoteAtribuicao[]): string[] {
  return lotes.flatMap((l) =>
    l.itens.filter((i) => i.estado === "atribuido").map((i) => i.contatoId),
  );
}
