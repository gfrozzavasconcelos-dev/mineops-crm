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
  normalizarStatusAbordagem,
  MOTIVOS_PERDA,
  type MotivoPerda,
} from "./situacao";
import { diaLocalDeData } from "./atividades";
import { canonizarTipoInteracao } from "./modeloComercial";

/**
 * Percentual numerador/denominador — `null` (nunca `0`/`NaN`) quando o
 * denominador é zero: "sem base para calcular" não é a mesma coisa que "0%"
 * (Seção 16 da auditoria — nunca apresentar falsa precisão). Única fonte
 * desta fórmula — nenhuma taxa desta página deve repetir o ternário à mão.
 */
export function calcularTaxaPercentual(numerador: number, denominador: number): number | null {
  return denominador > 0 ? (numerador / denominador) * 100 : null;
}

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

// ---------------------------------------------------------------------------
// "Contatos abordados" (Controle BI) — auditoria de 2026-08-13, a pedido
// explícito do usuário. Regra: um contato é "abordado" para o BI quando
// chega a "Em nutrição" ou qualquer etapa comercial posterior (Em
// agendamento, Agendado, Em proposta, Ganho), permanecendo abordado a
// partir daí (mesmo em retrocesso ou perda posterior). Distinta,
// deliberadamente, de `isContatoIniciado` (situacao.ts — "saiu de Não
// conectado", régua mais ampla usada em Empresas/Contatos/Dashboard, NÃO
// alterada por esta tarefa: são consumidores diferentes, com pergunta
// comercial diferente).
//
// "Perdido" é terminal e pode acontecer em QUALQUER etapa — inclusive antes
// de "Em nutrição" (ex.: recusou o convite, nunca respondeu). O status
// isolado "Perdido" nunca diz, por si só, se o contato chegou a ser
// abordado — só o HISTÓRICO real de transições responde isso. Sem
// histórico conhecido, a resposta é "não abordado" (nunca inventa/assume) —
// ver `semDataConhecida` em `calcularContatosAbordados` para essa exceção
// ficar visível, nunca escondida. "Ganho" sempre conta incondicionalmente
// (não é comercialmente possível "ganhar" sem nunca ter sido abordado).
// ---------------------------------------------------------------------------
export const STATUS_ABORDADO_BI = [
  "Em nutrição",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Ganho",
] as const;

function isStatusAbordadoBI(status: string): boolean {
  return (STATUS_ABORDADO_BI as readonly string[]).includes(normalizarStatusAbordagem(status));
}

/**
 * Decide se UM contato é "abordado" para o BI. `eventosDoContato` (opcional)
 * é a sequência real de transições desse contato (ver
 * `agruparHistoricoPorContato`) — só é consultada quando o status atual é
 * "Perdido", para reconstituir se ele chegou a ser abordado antes de ser
 * perdido. Para qualquer outro status, o status atual isolado já decide.
 */
export function contatoAlcancouAbordagemBI(
  statusAtual: string,
  eventosDoContato?: readonly { status: string }[],
): boolean {
  if (isStatusAbordadoBI(statusAtual)) return true;
  if (normalizarStatusAbordagem(statusAtual) !== "Perdido") return false;
  if (!eventosDoContato) return false;
  return eventosDoContato.some((e) => isStatusAbordadoBI(e.status));
}

export type ContatoParaAbordagemBI = { id: string; status: string };

export type ResultadoContatosAbordados = {
  /** Chegaram a Em nutrição+ com a PRIMEIRA transição para lá dentro do período — o número exibido no KPI. */
  noPeriodo: number;
  /** Total sem filtro de período (chegaram a Em nutrição+ em algum momento, de todo o histórico) — nunca misturar com `noPeriodo` no mesmo cálculo/taxa. */
  totalSnapshot: number;
  /** Abordados (status atual OU histórico confirma), mas sem histórico que permita saber QUANDO — não entram em `noPeriodo` (nunca inventamos a data), reportados aqui para nunca desaparecerem em silêncio. */
  semDataConhecida: number;
};

/**
 * "Contatos abordados NO PERÍODO" — o evento temporal relevante é a
 * PRIMEIRA transição real para Em nutrição ou etapa posterior, nunca
 * `contatos.created_at` (mede o cadastro, não a abordagem). Um contato
 * cadastrado há meses que só entrou em nutrição nos últimos 30 dias CONTA
 * nos últimos 30 dias; um contato cadastrado ontem mas ainda "Não
 * conectado" não conta em nenhum período.
 */
export function calcularContatosAbordados(
  contatos: readonly ContatoParaAbordagemBI[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  desde: Date,
  ate: Date,
): ResultadoContatosAbordados {
  let noPeriodo = 0;
  let totalSnapshot = 0;
  let semDataConhecida = 0;
  for (const c of contatos) {
    const seq = sequenciasPorContato.get(c.id);
    if (!contatoAlcancouAbordagemBI(c.status, seq?.eventos)) continue;
    totalSnapshot++;
    const dataEntrada = seq?.eventos.find((e) => isStatusAbordadoBI(e.status))?.data;
    if (!dataEntrada) {
      semDataConhecida++;
      continue;
    }
    const d = new Date(dataEntrada);
    if (d >= desde && d <= ate) noPeriodo++;
  }
  return { noPeriodo, totalSnapshot, semDataConhecida };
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

/**
 * Agrupa transições soltas por contato, em ordem cronológica — base de todo
 * cálculo abaixo. `statusAtualReal` (opcional) é um mapa contatoId -> status
 * VIVO de `contatos.status`: quando presente, substitui o `statusAtual`
 * inferido só do histórico (auditoria de 2026-08-13 — "Status atual ×
 * Histórico"). Existem caminhos reais de escrita que ainda podem deixar de
 * gravar uma transição (documentado no relatório da tarefa); sem esta
 * substituição, um contato cujo status mudou "por fora" do histórico
 * pareceria, para qualquer cálculo abaixo, parado no último status
 * REGISTRADO — nunca no que ele realmente é agora. `eventos` continua sendo
 * só o histórico real (nunca inventa uma transição que não existe).
 */
export function agruparHistoricoPorContato(
  historico: TransicaoStatus[],
  statusAtualReal?: ReadonlyMap<string, string>,
): SequenciaContato[] {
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
      statusAtual: statusAtualReal?.get(contatoId) ?? ordenadas[ordenadas.length - 1].status_novo,
      eventos: ordenadas.map((t) => ({ status: t.status_novo, data: t.data_transicao })),
    });
  }
  return resultado;
}

/**
 * Último estágio NÃO-terminal de uma sequência — usado para decidir em qual
 * etapa atribuir uma perda (nunca "em todas as etapas pelas quais o contato
 * passou"). Ignora qualquer evento terminal já registrado no fim da
 * sequência (ex.: "Perdido") e devolve o estágio real anterior a ele; se o
 * status vivo foi sobrescrito via `statusAtualReal` (perda não registrada no
 * histórico), nenhum evento em `eventos` é terminal — devolve corretamente o
 * último estágio REALMENTE conhecido antes da perda não registrada.
 */
function ultimoEstagioAntesDoEncerramento(eventos: readonly { status: string }[]): string | null {
  for (let i = eventos.length - 1; i >= 0; i--) {
    if (!isEncerrado(eventos[i].status)) return eventos[i].status;
  }
  return null;
}

export type ConversaoEtapa = {
  de: string;
  para: string;
  origem: number;
  convertidos: number;
  percentual: number;
  perdas: number;
};

export type PeriodoFiltro = { desde: Date; ate: Date };

/**
 * Taxa de conversão real entre um par de etapas adjacentes: de todos os
 * contatos que alcançaram `de` (a PRIMEIRA vez — cohort de entrada; se
 * `periodo` for informado, só entram nessa linha os que entraram em `de`
 * dentro do período: "origem" é sempre um recorte por DATA DE ENTRADA, nunca
 * por `created_at` do contato), quantos chegaram depois a `para` em algum
 * momento posterior — mesmo depois do fim do período (o desfecho de uma
 * entrada dentro do período conta, esteja o desfecho dentro ou fora dele).
 *
 * "Perdas" conta só quem, entre os que NÃO converteram, teve `de` como seu
 * ÚLTIMO estágio real antes do encerramento (`ultimoEstagioAntesDoEncerramento`)
 * — nunca todo contato encerrado que um dia passou por `de`. Sem essa
 * distinção, um contato que seguiu um caminho alternativo da régua (ex.:
 * "Conectado" → "Em agendamento" direto, sem passar por "Em nutrição") e só
 * foi perdido depois apareceria como perda TAMBÉM em "Conectado → Em
 * nutrição", mesmo nunca tendo de fato tentado essa etapa — bug real
 * corrigido nesta auditoria (2026-08-13).
 */
export function calcularConversaoEtapa(
  sequencias: SequenciaContato[],
  de: string,
  para: string,
  periodo?: PeriodoFiltro,
): ConversaoEtapa {
  let origem = 0;
  let convertidos = 0;
  let perdas = 0;
  for (const seq of sequencias) {
    const entradaDe = seq.eventos.find((e) => e.status === de);
    if (!entradaDe) continue;
    if (periodo) {
      const dataEntrada = new Date(entradaDe.data);
      if (dataEntrada < periodo.desde || dataEntrada > periodo.ate) continue;
    }
    origem++;
    const chegouDepois = seq.eventos.some(
      (e) => e.status === para && new Date(e.data).getTime() >= new Date(entradaDe.data).getTime(),
    );
    if (chegouDepois) {
      convertidos++;
      continue;
    }
    if (!isEncerrado(seq.statusAtual)) continue; // ainda em aberto — nunca é perda
    if (ultimoEstagioAntesDoEncerramento(seq.eventos) === de) perdas++;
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
  periodo?: PeriodoFiltro,
): ConversaoEtapa[] {
  return pares.map(([de, para]) => calcularConversaoEtapa(sequencias, de, para, periodo));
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
 *
 * `periodo` (opcional), quando informado, só considera entradas na etapa
 * (data do evento ATUAL, nunca a do próximo) dentro do período — mesma
 * semântica de cohort de `calcularConversaoEtapa`: mede "de quem entrou
 * nesta etapa no período, quanto tempo levou", nunca satura a média com
 * quem entrou há muito tempo só porque a SAÍDA caiu dentro do período.
 *
 * Achado do ciclo de alinhamento do BI ao modelo atual: `historico_transicoes_status`
 * é só-acréscimo (nunca reescrito), então uma transição gravada ANTES da
 * reestruturação de ponta a ponta da régua comercial (situacao.ts, 2026-08-08/11)
 * continua com o `status_novo` literal da régua ANTIGA para sempre (ex.:
 * "Respondeu", "Em conversa", "Apresentação enviada", "Oportunidade criada",
 * "1º MENSAGEM ENVIADA" — nenhum é mais um destino de transição possível hoje).
 * Sem o filtro abaixo, essas linhas mortas apareceriam para sempre misturadas
 * com as etapas vigentes na tabela "Tempo médio por etapa" — uma métrica
 * "válida" só porque compila, não porque significa algo no modelo atual (mesmo
 * raciocínio já aplicado à série de evolução da Visão Geral, ver comentário em
 * indicadores-comerciais.tsx sobre a reestruturação de 2026-08-12). Filtra
 * pela régua oficial vigente (STATUS_ABORDAGEM_OFICIAIS, situacao.ts — fonte
 * única, nunca uma lista própria aqui); etapas atuais sem dado nenhum ainda
 * simplesmente não aparecem (nunca inventa uma linha zerada).
 */
export function calcularTempoPorEtapa(
  sequencias: SequenciaContato[],
  periodo?: PeriodoFiltro,
): TempoEtapa[] {
  const duracoesPorStatus = new Map<string, number[]>();
  const emAndamentoPorStatus = new Map<string, number>();

  for (const seq of sequencias) {
    for (let i = 0; i < seq.eventos.length; i++) {
      const atual = seq.eventos[i];
      if (periodo) {
        const dataAtual = new Date(atual.data);
        if (dataAtual < periodo.desde || dataAtual > periodo.ate) continue;
      }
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

  const statusComDados = new Set(
    [...duracoesPorStatus.keys(), ...emAndamentoPorStatus.keys()].filter((status) =>
      (STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes(status),
    ),
  );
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
 * tem ciclo nenhum ainda para medir. `periodo` (opcional) restringe aos
 * contatos cuja PRIMEIRA transição registrada caiu dentro do período —
 * mesma semântica de cohort das demais funções desta família.
 */
export function calcularCicloComercialMedio(
  sequencias: SequenciaContato[],
  periodo?: PeriodoFiltro,
): CicloComercial {
  const duracoes = sequencias
    .filter((s) => s.eventos.length >= 2)
    .filter((s) => {
      if (!periodo) return true;
      const dataPrimeiro = new Date(s.eventos[0].data);
      return dataPrimeiro >= periodo.desde && dataPrimeiro <= periodo.ate;
    })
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

// ---------------------------------------------------------------------------
// Inferência Nível C ("checkpoint obrigatório") — auditoria de BI de
// 2026-08-14. Regra de ouro (Seção 9 do pedido): NUNCA usar o estado atual
// para inventar um evento passado com DATA. Mas quando a sequência oficial é
// obrigatória e não tem caminho alternativo, o status atual PODE provar que
// uma etapa anterior foi alcançada em algum momento (sem dizer quando) —
// exatamente o exemplo da Seção 8: um contato hoje em "Agendado" prova ter
// passado por "Conectado", mesmo sem uma linha de histórico dizendo isso.
//
// "Em nutrição" é deliberadamente EXCLUÍDA da cadeia obrigatória: a partir de
// "Conectado" existem DOIS caminhos comerciais não-sequenciais entre si
// ("Em nutrição" OU "Em agendamento" — ver getTransicoesValidasStatus em
// atividades.ts), então nenhum status posterior a "Em agendamento" pode
// provar deterministicamente que o contato passou por "Em nutrição" (pode
// ter ido direto). "Perdido" nunca aparece como origem aqui: é alcançável a
// partir de QUALQUER etapa (inclusive sem nenhuma comunicação), então o
// status atual "Perdido", isoladamente, não prova passagem por etapa
// nenhuma — só o histórico real (já coberto por `comprovado` abaixo) decide
// isso para quem foi perdido.
// ---------------------------------------------------------------------------
const ESTAGIOS_GARANTIDOS: Record<string, readonly string[]> = {
  "Convite enviado": ["Não conectado"],
  Conectado: ["Não conectado", "Convite enviado"],
  "Em nutrição": ["Não conectado", "Convite enviado", "Conectado"],
  "Em agendamento": ["Não conectado", "Convite enviado", "Conectado"],
  Agendado: ["Não conectado", "Convite enviado", "Conectado", "Em agendamento"],
  "Em proposta": ["Não conectado", "Convite enviado", "Conectado", "Em agendamento", "Agendado"],
  Ganho: [
    "Não conectado",
    "Convite enviado",
    "Conectado",
    "Em agendamento",
    "Agendado",
    "Em proposta",
  ],
};

export type OrigemAcumuladaEtapa = {
  /** Nível A/B: existe registro real de histórico alcançando `deStatus`. */
  comprovado: number;
  /** Nível C: sem registro real, mas o status ATUAL garante deterministicamente a passagem (nunca uma data). */
  inferidoNivelC: number;
  /** comprovado + inferidoNivelC — histórico acumulado (nunca confundir com `origem` de calcularConversaoEtapa, que é coorte datada). */
  total: number;
};

/**
 * "Quantos contatos JÁ alcançaram `deStatus` em algum momento" (estoque
 * acumulado, sem data) — cobre o gap descrito na Seção 18: centenas de
 * contatos comprovadamente avançados sem uma linha de histórico específica
 * para a transição, subcontando a origem real de pares como "Convite
 * enviado → Conectado" quando só se usa `calcularConversaoEtapa` (que é,
 * corretamente, uma coorte DATADA e não deve mudar). Nunca atribui data —
 * ver ESTAGIOS_GARANTIDOS acima para os limites exatos da inferência.
 */
export function calcularOrigemAcumuladaEtapa(
  contatos: readonly ContatoParaAbordagemBI[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  deStatus: string,
): OrigemAcumuladaEtapa {
  let comprovado = 0;
  let inferidoNivelC = 0;
  for (const c of contatos) {
    const seq = sequenciasPorContato.get(c.id);
    const temRegistroReal = seq?.eventos.some((e) => e.status === deStatus) ?? false;
    if (temRegistroReal) {
      comprovado++;
      continue;
    }
    const statusAtual = seq?.statusAtual ?? c.status;
    if (statusAtual === deStatus || (ESTAGIOS_GARANTIDOS[statusAtual] ?? []).includes(deStatus)) {
      inferidoNivelC++;
    }
  }
  return { comprovado, inferidoNivelC, total: comprovado + inferidoNivelC };
}

// ---------------------------------------------------------------------------
// Abordagens/Respostas via `interacoes` — auditoria de BI de 2026-08-14
// (Seção 2, bloco "Abordagem e relacionamento"). Diferente do funil de
// `contatos.status` acima: aqui o evento e o timestamp já são 100% reais e
// automáticos (a interação é registrada com sua própria `data`, nunca
// `updated_at` — ver registrarInteracao.ts), então não há inferência
// nenhuma envolvida — Nível A puro. Vocabulário canônico reaproveitado de
// `modeloComercial.ts` (nunca duplicado — CLAUDE.md Seção 6.2).
// ---------------------------------------------------------------------------
export type InteracaoParaIndicador = { tipo: string; data: string };

/** "Abordagem enviada" (primeiro contato de conteúdo comercial) — nunca inclui follow-up, que é evento distinto (`follow_up_abordagem_enviado`/`follow_up_apresentacao_enviado`). */
export const EVENTOS_ABORDAGEM = ["abordagem_comercial_enviada", "apresentacao_enviada"] as const;

/** "Resposta recebida" — único evento canônico para isso no vocabulário de interações. */
export const EVENTOS_RESPOSTA = ["resposta_recebida"] as const;

/**
 * Conta OCORRÊNCIAS (nunca contatos únicos) de interações cujo tipo canônico
 * está em `tiposAlvo`, dentro do período informado — mede ATIVIDADE (quantas
 * vezes a ação aconteceu), não conversão por contato (essa é outra pergunta,
 * respondida pelo funil baseado em `historico_transicoes_status` acima).
 */
export function contarEventosComerciais(
  interacoes: readonly InteracaoParaIndicador[],
  tiposAlvo: readonly string[],
  periodo?: PeriodoFiltro,
): number {
  let n = 0;
  for (const i of interacoes) {
    if (!tiposAlvo.includes(canonizarTipoInteracao(i.tipo))) continue;
    if (periodo) {
      const d = new Date(i.data);
      if (d < periodo.desde || d > periodo.ate) continue;
    }
    n++;
  }
  return n;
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
    // dia LOCAL da transição — nunca toISOString() (rolaria pro dia seguinte em
    // UTC perto da meia-noite, em fuso negativo como o do Brasil).
    const chave = diaLocalDeData(data);
    porDia.set(chave, (porDia.get(chave) ?? 0) + 1);
  }
  return Array.from(porDia.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([data, total]) => ({ data, total }));
}
