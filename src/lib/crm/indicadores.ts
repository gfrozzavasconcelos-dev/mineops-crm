// ---------------------------------------------------------------------------
// Cálculos puros da página "Indicadores Comerciais" — extraídos para serem
// testáveis sem renderizar nada (mesmo padrão de situacao.ts/atividades.ts).
//
// Regra central desta tarefa: taxa de conversão por etapa e tempo médio por
// etapa só podem ser calculados a partir de HISTÓRICO real de transição
// (tabela historico_transicoes_status) — nunca a partir do status atual
// isolado (isso seria só uma foto do funil agora, não uma taxa de conversão
// real). Hoje (12/07/2026) essa tabela está vazia/recém-criada — as funções
// abaixo continuam corretas e testadas com dados sintéticos, mas devolvem
// listas vazias/zeradas até o histórico real acumular, e a UI que as consome
// deve mostrar um estado vazio explícito nesse caso (nunca inventar número).
// ---------------------------------------------------------------------------
import {
  STATUS_ABORDAGEM_OFICIAIS,
  isEncerrado,
  MOTIVOS_PERDA,
  type MotivoPerda,
} from "./situacao";

export type ContatoParaIndicadorPerda = {
  status: string;
  perda_motivos?: readonly string[] | null;
};

/**
 * Total de contatos "Perdido" — SEMPRE conta contatos únicos (um contato com 2+
 * motivos marcados nunca é contado duas vezes aqui). Para a quebra por motivo,
 * ver contarPerdasPorMotivo — essa sim conta OCORRÊNCIAS (um contato com 2
 * motivos soma 1 em cada um dos 2 motivos).
 */
export function contarTotalPerdidosUnicos(contatos: ContatoParaIndicadorPerda[]): number {
  return contatos.filter((c) => c.status === "Perdido").length;
}

/**
 * Quebra de perdas por motivo — conta OCORRÊNCIAS (não contatos únicos): um
 * contato perdido com `perda_motivos: ["sem_fit","sem_resposta"]` soma 1 em
 * "sem_fit" E 1 em "sem_resposta". A soma de todas as barras deste gráfico pode
 * (e deve poder) ultrapassar contarTotalPerdidosUnicos — são métricas diferentes
 * por design (Escopo "Indicadores" do pedido).
 */
export function contarPerdasPorMotivo(
  contatos: ContatoParaIndicadorPerda[],
): Record<MotivoPerda, number> {
  const contagem = Object.fromEntries(MOTIVOS_PERDA.map((m) => [m, 0])) as Record<
    MotivoPerda,
    number
  >;
  for (const c of contatos) {
    if (c.status !== "Perdido") continue;
    for (const m of c.perda_motivos ?? []) {
      if ((MOTIVOS_PERDA as readonly string[]).includes(m)) contagem[m as MotivoPerda]++;
    }
  }
  return contagem;
}

export type OportunidadeParaIndicadorPerda = {
  etapa: string;
  perda_motivos?: readonly string[] | null;
};
export type NegocioParaIndicadorPerda = {
  status: string;
  perda_motivos?: readonly string[] | null;
};

/**
 * Equivalentes de contarTotalPerdidosUnicos/contarPerdasPorMotivo para
 * OPORTUNIDADES e NEGÓCIOS — NUNCA somadas entre si nem com contatos (BI,
 * Objetivo 3/7 da reestruturação de 2026-08-12: contato perdido, oportunidade
 * perdida e negócio perdido são 3 entidades distintas, cada uma com sua
 * própria contagem). "Perdido" (etapa de oportunidade) e "Perdida" (status de
 * negócio) são os literais reais de cada tabela — nunca unificados numa única
 * checagem genérica, mesmo padrão já usado no resto do projeto (cada entidade
 * usa sua própria regra).
 */
export function contarOportunidadesPerdidasUnicas(
  oportunidades: OportunidadeParaIndicadorPerda[],
): number {
  return oportunidades.filter((o) => o.etapa === "Perdido").length;
}

export function contarOportunidadesPerdidasPorMotivo(
  oportunidades: OportunidadeParaIndicadorPerda[],
): Record<MotivoPerda, number> {
  const contagem = Object.fromEntries(MOTIVOS_PERDA.map((m) => [m, 0])) as Record<
    MotivoPerda,
    number
  >;
  for (const o of oportunidades) {
    if (o.etapa !== "Perdido") continue;
    for (const m of o.perda_motivos ?? []) {
      if ((MOTIVOS_PERDA as readonly string[]).includes(m)) contagem[m as MotivoPerda]++;
    }
  }
  return contagem;
}

export function contarNegociosPerdidosUnicos(negocios: NegocioParaIndicadorPerda[]): number {
  return negocios.filter((n) => n.status === "Perdida").length;
}

export function contarNegociosPerdidosPorMotivo(
  negocios: NegocioParaIndicadorPerda[],
): Record<MotivoPerda, number> {
  const contagem = Object.fromEntries(MOTIVOS_PERDA.map((m) => [m, 0])) as Record<
    MotivoPerda,
    number
  >;
  for (const n of negocios) {
    if (n.status !== "Perdida") continue;
    for (const m of n.perda_motivos ?? []) {
      if ((MOTIVOS_PERDA as readonly string[]).includes(m)) contagem[m as MotivoPerda]++;
    }
  }
  return contagem;
}

export type TransicaoStatus = {
  contato_id: string;
  status_anterior: string | null;
  status_novo: string;
  data_transicao: string; // ISO
};

/**
 * Pares adjacentes da régua oficial de abordagem — base padrão para o funil de
 * contatos. "Perdido" é estado terminal (não sequencial com o anterior) —
 * excluído tanto como origem quanto como destino de qualquer par, para nunca
 * gerar uma etapa sem sentido só porque aparece adjacente na lista de
 * ordenação/badges de STATUS_ABORDAGEM_OFICIAIS. "Cliente" (também terminal)
 * deixou de precisar de exclusão explícita aqui desde a remoção de status
 * obsoletos (2026-08-07): não é mais status oficial, então nem entra em
 * STATUS_ABORDAGEM_OFICIAIS para começar.
 */
export const PARES_FUNIL_CONTATO: readonly [string, string][] = STATUS_ABORDAGEM_OFICIAIS.slice(
  0,
  -1,
)
  .map((s, i) => [s, STATUS_ABORDAGEM_OFICIAIS[i + 1]] as [string, string])
  .filter(([de, para]) => de !== "Perdido" && para !== "Perdido");

export type SequenciaContato = {
  contatoId: string;
  statusAtual: string;
  eventos: { status: string; data: string }[];
};

/** Agrupa transições soltas por contato, em ordem cronológica — base de todo cálculo abaixo. */
export function agruparHistoricoPorContato(historico: TransicaoStatus[]): SequenciaContato[] {
  const porContato = new Map<string, TransicaoStatus[]>();
  for (const t of historico) {
    const lista = porContato.get(t.contato_id) ?? [];
    lista.push(t);
    porContato.set(t.contato_id, lista);
  }
  const resultado: SequenciaContato[] = [];
  for (const [contatoId, transicoes] of porContato) {
    const ordenadas = [...transicoes].sort(
      (a, b) => new Date(a.data_transicao).getTime() - new Date(b.data_transicao).getTime(),
    );
    resultado.push({
      contatoId,
      statusAtual: ordenadas[ordenadas.length - 1].status_novo,
      eventos: ordenadas.map((t) => ({ status: t.status_novo, data: t.data_transicao })),
    });
  }
  return resultado;
}

export type ConversaoEtapa = {
  de: string;
  para: string;
  origem: number;
  convertidos: number;
  percentual: number;
  perdas: number;
};

/**
 * Taxa de conversão real entre um par de etapas adjacentes: quantos contatos
 * alcançaram `de` (dentro do período, se informado) e, entre esses, quantos
 * chegaram depois a `para` em algum momento posterior. "Perdas" conta só os
 * que ficaram parados em `de` e hoje estão num status encerrado — nunca conta
 * quem ainda está em andamento (isso não é perda, é "em aberto").
 */
export function calcularConversaoEtapa(
  sequencias: SequenciaContato[],
  de: string,
  para: string,
): ConversaoEtapa {
  let origem = 0;
  let convertidos = 0;
  let perdas = 0;
  for (const seq of sequencias) {
    const entradaDe = seq.eventos.find((e) => e.status === de);
    if (!entradaDe) continue;
    origem++;
    const chegouDepois = seq.eventos.some(
      (e) => e.status === para && new Date(e.data).getTime() >= new Date(entradaDe.data).getTime(),
    );
    if (chegouDepois) convertidos++;
    else if (isEncerrado(seq.statusAtual)) perdas++;
  }
  return {
    de,
    para,
    origem,
    convertidos,
    percentual: origem > 0 ? (convertidos / origem) * 100 : 0,
    perdas,
  };
}

export function calcularFunilCompleto(
  sequencias: SequenciaContato[],
  pares: readonly [string, string][] = PARES_FUNIL_CONTATO,
): ConversaoEtapa[] {
  return pares.map(([de, para]) => calcularConversaoEtapa(sequencias, de, para));
}

export type TempoEtapa = {
  status: string;
  media: number | null;
  mediana: number | null;
  minimo: number | null;
  maximo: number | null;
  concluidos: number;
  emAndamento: number;
};

/**
 * Tempo (em dias) entre entrar num status e saltar para o próximo status do
 * mesmo contato. Contatos cujo status atual ainda é esse (nunca saíram) contam
 * em `emAndamento`, nunca entram na média/mediana/min/max — evita que um
 * contato "parado há 400 dias" distorça o tempo médio de quem já concluiu a etapa.
 */
export function calcularTempoPorEtapa(sequencias: SequenciaContato[]): TempoEtapa[] {
  const duracoesPorStatus = new Map<string, number[]>();
  const emAndamentoPorStatus = new Map<string, number>();

  for (const seq of sequencias) {
    for (let i = 0; i < seq.eventos.length; i++) {
      const atual = seq.eventos[i];
      const proximo = seq.eventos[i + 1];
      if (proximo) {
        const dias =
          (new Date(proximo.data).getTime() - new Date(atual.data).getTime()) / 86_400_000;
        const lista = duracoesPorStatus.get(atual.status) ?? [];
        lista.push(dias);
        duracoesPorStatus.set(atual.status, lista);
      } else {
        emAndamentoPorStatus.set(atual.status, (emAndamentoPorStatus.get(atual.status) ?? 0) + 1);
      }
    }
  }

  const statusComDados = new Set([...duracoesPorStatus.keys(), ...emAndamentoPorStatus.keys()]);
  return Array.from(statusComDados).map((status) => {
    const duracoes = (duracoesPorStatus.get(status) ?? []).slice().sort((a, b) => a - b);
    const n = duracoes.length;
    return {
      status,
      media: n > 0 ? duracoes.reduce((a, b) => a + b, 0) / n : null,
      mediana:
        n > 0
          ? n % 2 === 1
            ? duracoes[(n - 1) / 2]
            : (duracoes[n / 2 - 1] + duracoes[n / 2]) / 2
          : null,
      minimo: n > 0 ? duracoes[0] : null,
      maximo: n > 0 ? duracoes[n - 1] : null,
      concluidos: n,
      emAndamento: emAndamentoPorStatus.get(status) ?? 0,
    };
  });
}

export type CicloComercial = { media: number | null; mediana: number | null; quantidade: number };

/**
 * Ciclo comercial médio = dias entre a primeira e a última transição
 * registrada do contato — só conta quem já teve pelo menos 1 avanço real
 * (2+ eventos); um contato com um único evento (só a entrada inicial) não
 * tem ciclo nenhum ainda para medir.
 */
export function calcularCicloComercialMedio(sequencias: SequenciaContato[]): CicloComercial {
  const duracoes = sequencias
    .filter((s) => s.eventos.length >= 2)
    .map((s) => {
      const primeiro = new Date(s.eventos[0].data).getTime();
      const ultimo = new Date(s.eventos[s.eventos.length - 1].data).getTime();
      return (ultimo - primeiro) / 86_400_000;
    })
    .sort((a, b) => a - b);
  const n = duracoes.length;
  return {
    media: n > 0 ? duracoes.reduce((a, b) => a + b, 0) / n : null,
    mediana:
      n > 0
        ? n % 2 === 1
          ? duracoes[(n - 1) / 2]
          : (duracoes[n / 2 - 1] + duracoes[n / 2]) / 2
        : null,
    quantidade: n,
  };
}

export type PontoHistorico = { data: string; total: number };

/**
 * Série diária de quantas transições ALCANÇARAM um status específico dentro
 * do período — base do gráfico "Histórico por período" (uma série por marco:
 * abordagens/respostas/reuniões/apresentações/propostas/negociações/fechamentos/perdas).
 */
export function calcularHistoricoPorPeriodo(
  historico: TransicaoStatus[],
  statusAlvo: string[],
  desde: Date,
  ate: Date,
): PontoHistorico[] {
  const porDia = new Map<string, number>();
  for (const t of historico) {
    if (!statusAlvo.includes(t.status_novo)) continue;
    const data = new Date(t.data_transicao);
    if (data < desde || data > ate) continue;
    const chave = data.toISOString().slice(0, 10);
    porDia.set(chave, (porDia.get(chave) ?? 0) + 1);
  }
  return Array.from(porDia.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([data, total]) => ({ data, total }));
}
