// ---------------------------------------------------------------------------
// Reconciliação de uma lista externa de conexões do LinkedIn (evidência
// fornecida pelo usuário, ex.: docs/LinkedIn Conexoes Aceitas.txt) contra os
// contatos cadastrados — auditoria de métricas de prospecção/conexão
// (2026-09-04). DOMÍNIO PURO (nenhuma consulta, nenhum `supabase`) — mesmo
// princípio de resolverContato.ts: recebe candidatos já carregados, devolve a
// classificação com evidência.
//
// Reaproveita as réguas existentes, nunca cria uma segunda:
//   - linkedinIdentity.ts — normalização de URL, slug canônico
//   - identidadeNome.ts   — sinal de nome muito divergente (mesma régua que já
//     bloqueia vínculo automático em resolverContato.ts)
//   - situacao.ts         — régua oficial de status (STATUS_ABORDAGEM_OFICIAIS)
//
// ORDEM DE CONFIANÇA do match (do pedido da tarefa):
//   1. URL LinkedIn normalizada/exata (slug canônico idêntico);
//   2. identificador equivalente (mesma chave de comparação — só varia
//      acento/pontuação);
//   3. nome NUNCA confirma sozinho — só desqualifica (nomeDivergente).
// Um match "seguro" por URL cujo nome é MUITO diferente do cadastrado no CRM
// é sinalizado (`nomeDivergente`), nunca promovido a correção automática —
// pode ser URL errada associada ao contato errado (mesma cautela de
// `vinculoAutomaticoPermitido`).
// ---------------------------------------------------------------------------
import { normalizarUrlLinkedin } from "./linkedinIdentity";
import { nomesMuitoDiferentes } from "./identidadeNome";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao";

export type RegistroConexaoExterna = {
  /** Identificador livre do registro na fonte externa (linha do arquivo, por exemplo) — só para rastreabilidade no relatório. */
  idExterno: string;
  nome: string;
  url: string;
};

export type CandidatoContatoLinkedin = {
  id: string;
  nome: string;
  status: string;
  linkedin: string | null;
  linkedinNormalizado: string | null;
};

export type ClassificacaoReconciliacao =
  "match_seguro" | "ambiguo" | "nao_encontrado" | "duplicidade_crm";

export type ResultadoReconciliacaoLinha = {
  registro: RegistroConexaoExterna;
  classificacao: ClassificacaoReconciliacao;
  /** Preenchido só quando `classificacao === "match_seguro"`. */
  contatoId: string | null;
  /** Ids candidatos — preenchido em "ambiguo"/"duplicidade_crm" (mais de um). */
  candidatos: string[];
  /**
   * true quando o match por URL bateu mas o nome do registro externo é MUITO
   * diferente do nome do contato no CRM — sinal de URL associada ao contato
   * errado no cadastro. Nunca promovido a correção automática mesmo com
   * `classificacao === "match_seguro"`; use `elegivelParaCorrecaoAutomatica`.
   */
  nomeDivergente: boolean;
};

/** Only true when the match is both safe AND passes the name sanity check — the only rows a caller may act on automatically. */
export function elegivelParaCorrecaoAutomatica(r: ResultadoReconciliacaoLinha): boolean {
  return r.classificacao === "match_seguro" && !r.nomeDivergente;
}

/**
 * Classifica TODOS os registros de uma lista externa contra os candidatos do
 * CRM. Nunca faz merge, nunca resolve ambiguidade sozinho — só URL EXATA (ou
 * equivalente por chave de comparação) confirma automaticamente, e só quando
 * resolve a UM único contato no CRM.
 */
export function classificarRegistrosReconciliacaoLinkedin(
  registros: readonly RegistroConexaoExterna[],
  candidatosCrm: readonly CandidatoContatoLinkedin[],
): ResultadoReconciliacaoLinha[] {
  type Entrada = { contatoId: string; slug: string };
  const porSlugExato = new Map<string, Entrada[]>();
  const porChaveComparacao = new Map<string, Entrada[]>();

  for (const c of candidatosCrm) {
    const norm = normalizarUrlLinkedin(c.linkedinNormalizado ?? c.linkedin);
    if (!norm.valido || !norm.slugCanonico || !norm.chaveComparacao) continue;
    const entrada: Entrada = { contatoId: c.id, slug: norm.slugCanonico };
    const listaExata = porSlugExato.get(norm.slugCanonico) ?? [];
    listaExata.push(entrada);
    porSlugExato.set(norm.slugCanonico, listaExata);
    const listaChave = porChaveComparacao.get(norm.chaveComparacao) ?? [];
    listaChave.push(entrada);
    porChaveComparacao.set(norm.chaveComparacao, listaChave);
  }

  const duplicadosNoCrm = new Set<string>();
  for (const [slug, lista] of porSlugExato) {
    if (new Set(lista.map((e) => e.contatoId)).size > 1) duplicadosNoCrm.add(slug);
  }

  const candidatoPorId = new Map(candidatosCrm.map((c) => [c.id, c]));
  const resultados: ResultadoReconciliacaoLinha[] = [];

  for (const registro of registros) {
    const norm = normalizarUrlLinkedin(registro.url);
    if (!norm.valido || !norm.slugCanonico) {
      resultados.push({
        registro,
        classificacao: "nao_encontrado",
        contatoId: null,
        candidatos: [],
        nomeDivergente: false,
      });
      continue;
    }

    const exatos = porSlugExato.get(norm.slugCanonico) ?? [];
    const idsExatos = [...new Set(exatos.map((e) => e.contatoId))];
    if (idsExatos.length === 1) {
      if (duplicadosNoCrm.has(norm.slugCanonico)) {
        resultados.push({
          registro,
          classificacao: "duplicidade_crm",
          contatoId: null,
          candidatos: idsExatos,
          nomeDivergente: false,
        });
        continue;
      }
      resultados.push(construirMatchSeguro(registro, idsExatos[0], candidatoPorId));
      continue;
    }
    if (idsExatos.length > 1) {
      resultados.push({
        registro,
        classificacao: "duplicidade_crm",
        contatoId: null,
        candidatos: idsExatos,
        nomeDivergente: false,
      });
      continue;
    }

    // Sem match exato — tenta a chave de comparação (só varia acento/pontuação).
    const porChave = (porChaveComparacao.get(norm.chaveComparacao!) ?? []).filter(
      (e) => !exatos.some((x) => x.contatoId === e.contatoId),
    );
    const idsChave = [...new Set(porChave.map((e) => e.contatoId))];
    if (idsChave.length === 1) {
      resultados.push(construirMatchSeguro(registro, idsChave[0], candidatoPorId));
      continue;
    }
    if (idsChave.length > 1) {
      resultados.push({
        registro,
        classificacao: "ambiguo",
        contatoId: null,
        candidatos: idsChave,
        nomeDivergente: false,
      });
      continue;
    }
    resultados.push({
      registro,
      classificacao: "nao_encontrado",
      contatoId: null,
      candidatos: [],
      nomeDivergente: false,
    });
  }

  return resultados;
}

function construirMatchSeguro(
  registro: RegistroConexaoExterna,
  contatoId: string,
  candidatoPorId: ReadonlyMap<string, CandidatoContatoLinkedin>,
): ResultadoReconciliacaoLinha {
  const c = candidatoPorId.get(contatoId);
  const nomeDivergente = c ? nomesMuitoDiferentes(registro.nome, c.nome) : false;
  return {
    registro,
    classificacao: "match_seguro",
    contatoId,
    candidatos: [contatoId],
    nomeDivergente,
  };
}

// ---------------------------------------------------------------------------
// Posição do status atual do contato em relação a "Conectado" — decide o que
// a reconciliação faz com um match seguro (ver REGRA DE RECONCILIAÇÃO DE
// STATUS da tarefa): nunca regride quem avançou, nunca mexe em Perdido
// automaticamente, só sinaliza quem está comprovadamente ANTES de Conectado
// como candidato a correção.
// ---------------------------------------------------------------------------
export type PosicaoRelativaConectado =
  "ja_conectado" | "posterior" | "perdido" | "anterior" | "status_nao_reconhecido";

const RANK: ReadonlyMap<string, number> = new Map(
  STATUS_ABORDAGEM_OFICIAIS.filter((s) => s !== "Perdido").map((s, i) => [s, i] as const),
);
const RANK_CONECTADO = RANK.get("Conectado")!;

/** Posição do `statusAtual` (bruto, como gravado) em relação a "Conectado" na régua oficial. */
export function posicaoRelativaAConectado(statusAtual: string): PosicaoRelativaConectado {
  if (statusAtual === "Perdido") return "perdido";
  if (statusAtual === "Conectado") return "ja_conectado";
  if (!RANK.has(statusAtual)) return "status_nao_reconhecido";
  return RANK.get(statusAtual)! > RANK_CONECTADO ? "posterior" : "anterior";
}
