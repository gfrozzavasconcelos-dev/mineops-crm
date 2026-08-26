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
  isStatusAbordagemReconhecido,
  MOTIVOS_PERDA,
  STATUS_IMPLICAM_CONECTADO,
  type MotivoPerda,
} from "./situacao";
import {
  diaLocalDeData,
  somarDias,
  diasDeAtraso,
  DIAS_1A_VERIFICACAO_ACEITE,
  DIAS_2A_VERIFICACAO_ACEITE,
  DIAS_CADENCIA_AGENDAMENTO,
  DIAS_CADENCIA_PRIMEIRA_MENSAGEM,
} from "./atividades";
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
    // `status_anterior` também é evidência REAL de passagem (não inventada —
    // veio do próprio banco), não só `status_novo`. Achado real (2026-08-20):
    // um contato cuja ÚNICA linha de histórico já pula direto de um estágio
    // inicial para "Perdido" (ex.: "Convite enviado" -> "Perdido", sem uma
    // linha própria de entrada em "Convite enviado") tinha essa passagem
    // completamente invisível para `calcularOrigemAcumuladaEtapa` — o status
    // atual "Perdido" não aparece em `ESTAGIOS_GARANTIDOS` (não tem como: a
    // perda pode ocorrer a partir de qualquer etapa), e sem o `status_anterior`
    // aqui o Nível A/B (comprovado) também nunca disparava. Resultado: KPIs
    // como "Convites enviados"/"Aceites" (acumulado) subcontavam qualquer
    // contato perdido cuja passagem só existisse como `status_anterior`.
    // Só injeta quando é uma passagem NOVA (diferente do último `status_novo`
    // já visto) — numa cadeia bem formada, `status_anterior` da transição N
    // já é igual ao `status_novo` da transição N-1, e injetar de novo
    // duplicaria o evento sem necessidade.
    const eventos: { status: string; data: string }[] = [];
    let ultimoConhecido: string | null = null;
    for (const t of ordenadas) {
      if (t.status_anterior && t.status_anterior !== ultimoConhecido) {
        eventos.push({ status: t.status_anterior, data: t.data_transicao });
      }
      eventos.push({ status: t.status_novo, data: t.data_transicao });
      ultimoConhecido = t.status_novo;
    }
    resultado.push({
      contatoId,
      statusAtual: statusAtualReal?.get(contatoId) ?? ordenadas[ordenadas.length - 1].status_novo,
      eventos,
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
    // Revertido depois (engano corrigido, convite retirado etc.) — o status
    // atual regrediu para antes de `de` e não é um encerramento (Perdido/
    // Ganho): a passagem por `de` foi desfeita, nunca conta em nenhuma linha
    // do funil (ver etapaAindaValida/statusEfetivoParaFunil).
    const statusEfetivo = statusEfetivoParaFunil(seq.statusAtual, seq.eventos);
    if (!etapaAindaValida(de, statusEfetivo)) continue;
    origem++;
    // Conversão real: evento literal registrado, OU deterministicamente
    // garantida pelo rank do status efetivo (mesma inferência seletiva de
    // ESTAGIOS_GARANTIDOS, nunca inventada). Achado real de 2026-08-22: com
    // só o evento literal, "Convertidos" ficava bem abaixo do "Acumulado" da
    // mesma tabela sempre que o contato avançou sem deixar uma linha própria
    // da transição intermediária (ex.: "Convite enviado" -> "Em nutrição"
    // direto, sem uma linha de "Conectado"). Nunca inferida quando `para` é
    // "Em nutrição" (único par com caminho alternativo real — "Conectado" ->
    // "Em agendamento" direto, sem nunca passar por "Em nutrição", ver
    // ESTAGIOS_GARANTIDOS) nem quando o status efetivo é AMBÍGUO/não
    // reconhecido (não dá pra inferir progressão a partir de uma incerteza).
    const progressaoInferida =
      para !== "Em nutrição" &&
      isStatusAbordagemReconhecido(para) &&
      isStatusAbordagemReconhecido(statusEfetivo) &&
      rankEtapa(normalizarStatusAbordagem(statusEfetivo)) >= rankEtapa(normalizarStatusAbordagem(para));
    const chegouDepois =
      progressaoInferida ||
      (etapaAindaValida(para, statusEfetivo) &&
        seq.eventos.some(
          (e) => e.status === para && new Date(e.data).getTime() >= new Date(entradaDe.data).getTime(),
        ));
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

/**
 * Versão do funil para "Todo o período" — achado real de 2026-08-22 (usuário
 * reportou a tabela como "errada"): com "Todo o período" selecionado, o
 * usuário espera literalmente TUDO (18 contatos → 17 com convite → 8
 * conectados → ...), mas `calcularFunilCompleto`/`calcularConversaoEtapa`
 * continuavam exigindo um EVENTO REAL DATADO para "Origem"/"Convertidos" —
 * a régua certa para um período genuíno (últimos 7/30/90 dias etc.), mas
 * ERRADA para "todo o período": ela deixava de fora todo contato Nível C
 * (inferido, sem data — ver ESTAGIOS_GARANTIDOS), fazendo "Origem"/
 * "Convertidos" divergirem MUITO do "Acumulado" da própria linha ao lado,
 * mesmo sem nenhum recorte de data ativo.
 *
 * Aqui "Origem"/"Convertidos" passam a ser o mesmo ESTOQUE ACUMULADO já
 * usado na coluna "Acumulado" (`calcularOrigemAcumuladaEtapa` — comprovado +
 * inferido, nunca uma segunda régua): "Origem" de uma linha == "Acumulado"
 * de `de`, "Convertidos" == "Acumulado" de `para`. Por construção da régua
 * linear (ESTAGIOS_GARANTIDOS), quem alcançou `para` sempre alcançou `de`
 * antes, então Convertidos ⊆ Origem sempre — nunca percentual > 100%.
 * "Perdas" continua a régua literal de `calcularConversaoEtapa` (evidência
 * real de onde a perda aconteceu, nunca inferida) — só passamos `periodo`
 * como indefinido (sem recorte, "desde sempre") para não descartar ninguém.
 */
export function calcularFunilAcumulado(
  contatos: readonly ContatoParaAbordagemBI[],
  sequencias: SequenciaContato[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  pares: readonly [string, string][] = PARES_FUNIL_CONTATO,
): ConversaoEtapa[] {
  return pares.map(([de, para]) => {
    const origem = calcularOrigemAcumuladaEtapa(contatos, sequenciasPorContato, de).total;
    const convertidos = calcularOrigemAcumuladaEtapa(contatos, sequenciasPorContato, para).total;
    const { perdas } = calcularConversaoEtapa(sequencias, de, para);
    return {
      de,
      para,
      origem,
      convertidos,
      percentual: origem > 0 ? (convertidos / origem) * 100 : 0,
      perdas,
    };
  });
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
// RESOLUÇÃO DE CADÊNCIA DENTRO DO PRAZO — reavaliação de 2026-08-25: a
// conclusão anterior ("não há histórico suficiente para medir pontualidade")
// foi revista. `historico_transicoes_status` grava TODA transição real de
// status com timestamp imutável (ver historico.ts) — isso permite saber,
// para um contato que ENTROU num status com cadência automática
// (STATUS_COM_CADENCIA_AUTOMATICA, atividades.ts), quando ele SAIU desse
// status (qualquer transição seguinte). Comparando a janela máxima que a
// cadência automática concede (constantes de atividades.ts) contra o tempo
// real decorrido, dá para classificar a resolução como dentro ou fora do
// prazo — sem inventar nenhum dado, só combinando eventos reais com a regra
// determinística de dias úteis já existente (diasDeAtraso).
//
// LIMITAÇÃO CONHECIDA, válida para as famílias de 2 ciclos ("Convite
// enviado"/"Não aceitou" e "Em agendamento"/"Apresentação enviada"): o CRM
// NÃO preserva o timestamp de cada verificação de aceite individual
// (`contatos.verificacao_convite_em` é sobrescrito a cada nova verificação —
// ver verificacoesAceite.ts). A janela de 2 ciclos usada abaixo (ex.: 2+7
// dias para convite) assume que a 1ª verificação ocorreu exatamente no
// prazo — se ela atrasou, o prazo real da 2ª também teria sido mais tarde.
// Por isso esta métrica é um LIMITE CONSERVADOR: nunca finge que uma
// resolução tardia estava no prazo, mas pode classificar como "fora do
// prazo" alguns casos que, com o prazo real (desconhecido), estariam dentro.
// Para "Conectado" (ciclo único, sem 2ª verificação) a janela é exata.
//
// CORREÇÃO SEMÂNTICA (2ª reavaliação, mesmo dia): esta métrica mede
// VELOCIDADE DE PROGRESSÃO da etapa (o status mudou, dentro ou fora da
// janela) — NUNCA "execução no prazo pelo responsável"/"cadência cumprida".
// A UI trata isto como sinal SECUNDÁRIO ("Velocidade de progressão de
// etapa"), nunca como prova de desempenho individual — a próxima transição
// pode depender inteiramente da resposta do prospect, não de nenhuma ação do
// responsável. O evento que faltava (verificação/reagendamento REALMENTE
// executado pelo responsável, com timestamp) passou a ser registrado a
// partir de 2026-08-25 em `interacoes` — ver src/lib/crm/execucaoCadencia.ts.
// ---------------------------------------------------------------------------

export type ResolucaoCadencia = {
  contatoId: string;
  status: string;
  dataEntrada: string;
  dataSaida: string;
  dentroDaJanela: boolean;
  /** 0 quando dentro do prazo — dias ÚTEIS além da janela máxima quando não. */
  diasUteisAlemDoPrazo: number;
};

/**
 * Janela MÁXIMA (dias corridos, mesma unidade dos offsets de
 * calcularProximoFollowupPorStatus) que a cadência automática de um status
 * concede antes de desistir — famílias de 2 ciclos somam os dois offsets
 * (ver limitação no cabeçalho da seção). `null` para status sem cadência
 * automática (nunca inclui esses no cálculo).
 */
function janelaMaximaCadenciaDias(status: string): number | null {
  if (status === "Convite enviado" || status === "Não aceitou") {
    return DIAS_1A_VERIFICACAO_ACEITE + DIAS_2A_VERIFICACAO_ACEITE;
  }
  if (status === "Conectado") return DIAS_CADENCIA_PRIMEIRA_MENSAGEM;
  if (status === "Em agendamento" || status === "Apresentação enviada") {
    return DIAS_CADENCIA_AGENDAMENTO * 2;
  }
  return null;
}

/**
 * Resoluções de cadência REAIS: para cada par (entrada, saída) consecutivo
 * de `historico_transicoes_status` em que `entrada.status` tem cadência
 * automática, classifica se a saída (a transição seguinte, qualquer que
 * seja) aconteceu dentro da janela máxima da cadência. Contatos que NUNCA
 * saíram do status (emAndamento) não entram aqui — mesmo critério de
 * `calcularTempoPorEtapa` (ainda em aberto, não é "no prazo" nem "atrasado").
 *
 * `periodo` (opcional) filtra pela data de SAÍDA (quando a resolução
 * aconteceu) — "o que resolvemos neste período", mesma semântica de cohort
 * de `calcularHistoricoPorPeriodo`.
 */
export function calcularResolucoesCadencia(
  sequencias: SequenciaContato[],
  periodo?: PeriodoFiltro,
): ResolucaoCadencia[] {
  const resultado: ResolucaoCadencia[] = [];
  for (const seq of sequencias) {
    for (let i = 0; i < seq.eventos.length - 1; i++) {
      const entrada = seq.eventos[i];
      const saida = seq.eventos[i + 1];
      const janela = janelaMaximaCadenciaDias(entrada.status);
      if (janela === null) continue;
      if (periodo) {
        const dataSaida = new Date(saida.data);
        if (dataSaida < periodo.desde || dataSaida > periodo.ate) continue;
      }
      const entradaDia = diaLocalDeData(new Date(entrada.data));
      const saidaDia = diaLocalDeData(new Date(saida.data));
      const prazoISO = somarDias(entradaDia, janela);
      const diasUteisAlemDoPrazo = diasDeAtraso(prazoISO, saidaDia);
      resultado.push({
        contatoId: seq.contatoId,
        status: entrada.status,
        dataEntrada: entrada.data,
        dataSaida: saida.data,
        dentroDaJanela: diasUteisAlemDoPrazo === 0,
        diasUteisAlemDoPrazo,
      });
    }
  }
  return resultado;
}

/** Mediana dos dias úteis além do prazo — só entre as resoluções que atrasaram (as no prazo são sempre 0, misturar distorceria a mediana). `null` quando nenhuma atrasou. */
export function calcularMedianaAtrasoResolucaoCadencia(
  resolucoes: ResolucaoCadencia[],
): number | null {
  const atrasos = resolucoes
    .filter((r) => !r.dentroDaJanela)
    .map((r) => r.diasUteisAlemDoPrazo)
    .sort((a, b) => a - b);
  const n = atrasos.length;
  if (n === 0) return null;
  return n % 2 === 1 ? atrasos[(n - 1) / 2] : (atrasos[n / 2 - 1] + atrasos[n / 2]) / 2;
}

export type PontoResolucaoCadencia = {
  periodo: string;
  total: number;
  dentroDaJanela: number;
  taxa: number | null;
};

function chaveMesLocal(data: Date): string {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`;
}

/** Segunda-feira (local) da semana ISO que contém `data`, em "YYYY-MM-DD" — chave de agrupamento semanal. */
function chaveSemanaLocal(data: Date): string {
  const dia = new Date(data.getFullYear(), data.getMonth(), data.getDate());
  const diaSemana = dia.getDay(); // 0=domingo..6=sábado
  dia.setDate(dia.getDate() + (diaSemana === 0 ? -6 : 1 - diaSemana));
  return diaLocalDeData(dia);
}

/**
 * Série temporal (semanal ou mensal) da taxa de resolução dentro do prazo,
 * agrupada pela data de SAÍDA de cada resolução — "a disciplina operacional
 * está melhorando ou piorando?". `granularidade` é escolhida por quem chama
 * a partir do tamanho do período selecionado (semanal para período curto/
 * médio, mensal para período longo).
 */
export function calcularEvolucaoResolucaoCadencia(
  resolucoes: ResolucaoCadencia[],
  granularidade: "semana" | "mes",
): PontoResolucaoCadencia[] {
  const porPeriodo = new Map<string, { total: number; dentroDaJanela: number }>();
  for (const r of resolucoes) {
    const data = new Date(r.dataSaida);
    const chave = granularidade === "mes" ? chaveMesLocal(data) : chaveSemanaLocal(data);
    const atual = porPeriodo.get(chave) ?? { total: 0, dentroDaJanela: 0 };
    atual.total++;
    if (r.dentroDaJanela) atual.dentroDaJanela++;
    porPeriodo.set(chave, atual);
  }
  return Array.from(porPeriodo.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([periodo, { total, dentroDaJanela }]) => ({
      periodo,
      total,
      dentroDaJanela,
      taxa: calcularTaxaPercentual(dentroDaJanela, total),
    }));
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
// ---------------------------------------------------------------------------
// Reversão de etapa (engano de digitação, convite retirado etc. — pedido
// explícito de 2026-08-21: "esses enganos acontecem", os números do funil
// precisam continuar confiáveis quando isso ocorre). Sem isto, uma passagem
// real por uma etapa avançada, corrigida depois de volta para uma etapa
// anterior, ficava contando PARA SEMPRE nos KPIs acumulados/funil — porque
// `historico_transicoes_status` é só-acréscimo (nunca reescrito) e todo
// cálculo de "alcançou a etapa X" olhava só "existe uma linha real disso no
// histórico", nunca "isso ainda é verdade hoje".
//
// Regra: o status ATUAL é a fonte de verdade. Se o contato está hoje numa
// etapa ANTERIOR a `deStatus` (rank menor na régua linear de
// STATUS_ABORDAGEM_OFICIAIS) e não está num estado terminal (Perdido/Ganho),
// a passagem por `deStatus` foi desfeita — nunca mais conta em nenhum KPI
// acumulado ou linha do funil, mesmo tendo realmente acontecido no passado.
// "Perdido"/"Ganho" são exceção deliberada: perder ou ganhar depois de passar
// por uma etapa não desfaz o fato de ter passado por ela (mesmo raciocínio já
// usado por `ultimoEstagioAntesDoEncerramento`/`contatoAlcancouAbordagemBI`).
//
// Um valor de status BRUTO não reconhecido por nenhum alias oficial (ex.:
// "Respondeu"/"Em conversa" — deliberadamente ambíguos, ver
// STATUS_ABORDAGEM_ALIASES em situacao.ts) nunca é tratado como regressão:
// sem certeza de que rank comparar, confiamos no histórico real em vez de
// apagar uma passagem comprovada por um status que só não tem mapeamento
// unívoco ainda.
// ---------------------------------------------------------------------------
const ORDEM_ETAPAS_ABORDAGEM: readonly string[] = STATUS_ABORDAGEM_OFICIAIS.filter(
  (s) => s !== "Perdido",
);

function rankEtapa(statusOficial: string): number {
  return ORDEM_ETAPAS_ABORDAGEM.indexOf(statusOficial);
}

/**
 * Status "efetivo" para decidir se uma passagem por etapa ainda vale hoje.
 * Na maioria dos casos é o próprio status atual — mas quando o contato está
 * "Perdido", o rank relevante é o do ÚLTIMO estágio real ANTES da perda
 * (`ultimoEstagioAntesDoEncerramento`), nunca o pico histórico: perder depois
 * de uma reversão não ressuscita uma passagem que já tinha sido desfeita
 * ANTES da perda (ex.: reverteu para "Não conectado" e só depois foi
 * perdido — a perda parte de "Não conectado", "Convite enviado" nunca conta).
 * "Ganho" não precisa deste tratamento: já é o topo da régua, nenhum rank
 * posterior o invalidaria mesmo sem essa reconstrução.
 */
function statusEfetivoParaFunil(
  statusAtual: string,
  eventos: readonly { status: string }[] | undefined,
): string {
  if (normalizarStatusAbordagem(statusAtual) !== "Perdido" || !eventos) return statusAtual;
  return ultimoEstagioAntesDoEncerramento(eventos) ?? statusAtual;
}

function etapaAindaValida(deStatus: string, statusEfetivo: string): boolean {
  if (!isStatusAbordagemReconhecido(statusEfetivo)) return true;
  return rankEtapa(normalizarStatusAbordagem(statusEfetivo)) >= rankEtapa(normalizarStatusAbordagem(deStatus));
}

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
export type ContatoComOrigemEtapa<T> = {
  contato: T;
  /** true = Nível A/B (linha real de histórico, `data` abaixo é confiável); false = Nível C (inferido pelo status atual, sem data conhecida). */
  comprovado: boolean;
  /** Primeira data conhecida em que o contato alcançou `deStatus` — só quando `comprovado`; `null` quando inferido (nunca inventa uma data). */
  data: string | null;
};

/**
 * MESMA decisão usada por `calcularOrigemAcumuladaEtapa` (ver ali para a
 * explicação completa dos 3 níveis), mas devolvendo os CONTATOS de verdade
 * (com data quando disponível) em vez de só a contagem — fonte única para a
 * tela de drill-down (`HistoricoEtapaView`) nunca divergir do número do KPI.
 */
/**
 * Um evento/status comprova `deStatus`? Sempre por igualdade EXCETO para
 * `deStatus === "Conectado"`: aí qualquer status (oficial atual ou legado)
 * que só existe pós-conexão também comprova (`STATUS_IMPLICAM_CONECTADO`,
 * situacao.ts) — achado real (2026-08-20): contato cujo histórico só tem
 * literais LEGADOS ("Em conversa"/"Respondeu", pré-reestruturação) claramente
 * aceitou a conexão, mesmo o literal exato "Conectado" nunca tendo sido
 * gravado. Nunca generalizado para outros `deStatus` (ex.: "Em nutrição"):
 * esses literais legados são AMBÍGUOS quanto a qual etapa pós-conexão
 * específica o contato alcançou (ver comentário de STATUS_CONVERSA_ATIVA) —
 * só "passou por Conectado" é uma inferência seguro a partir deles.
 */
function statusComprovaEtapa(status: string, deStatus: string): boolean {
  if (status === deStatus) return true;
  if (deStatus === "Conectado") return STATUS_IMPLICAM_CONECTADO.has(status);
  return false;
}

export function filtrarContatosQueAlcancaramEtapa<T extends ContatoParaAbordagemBI>(
  contatos: readonly T[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  deStatus: string,
): ContatoComOrigemEtapa<T>[] {
  const resultado: ContatoComOrigemEtapa<T>[] = [];
  for (const c of contatos) {
    const seq = sequenciasPorContato.get(c.id);
    const statusAtual = seq?.statusAtual ?? c.status;
    // Revertido depois (ver etapaAindaValida/statusEfetivoParaFunil acima) —
    // nunca conta como alcançado hoje, mesmo com uma linha real de histórico
    // comprovando a passagem no passado.
    const statusEfetivo = statusEfetivoParaFunil(statusAtual, seq?.eventos);
    if (!etapaAindaValida(deStatus, statusEfetivo)) continue;
    const eventoReal = seq?.eventos.find((e) => statusComprovaEtapa(e.status, deStatus));
    if (eventoReal) {
      resultado.push({ contato: c, comprovado: true, data: eventoReal.data });
      continue;
    }
    if (
      statusComprovaEtapa(statusAtual, deStatus) ||
      (ESTAGIOS_GARANTIDOS[statusAtual] ?? []).includes(deStatus)
    ) {
      resultado.push({ contato: c, comprovado: false, data: null });
    }
  }
  return resultado;
}

/**
 * "Quantos contatos JÁ alcançaram `deStatus` em algum momento" (estoque
 * acumulado, sem data) — cobre o gap descrito na Seção 18: centenas de
 * contatos comprovadamente avançados sem uma linha de histórico específica
 * para a transição, subcontando a origem real de pares como "Convite
 * enviado → Conectado" quando só se usa `calcularConversaoEtapa` (que é,
 * corretamente, uma coorte DATADA e não deve mudar). Nunca atribui data —
 * ver ESTAGIOS_GARANTIDOS acima para os limites exatos da inferência.
 * Delega para `filtrarContatosQueAlcancaramEtapa` — nunca uma segunda régua.
 */
export function calcularOrigemAcumuladaEtapa(
  contatos: readonly ContatoParaAbordagemBI[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  deStatus: string,
): OrigemAcumuladaEtapa {
  const lista = filtrarContatosQueAlcancaramEtapa(contatos, sequenciasPorContato, deStatus);
  const comprovado = lista.filter((l) => l.comprovado).length;
  const inferidoNivelC = lista.length - comprovado;
  return { comprovado, inferidoNivelC, total: lista.length };
}

export type ResultadoEtapaNoPeriodo = {
  /** Alcançaram `deStatus` com a PRIMEIRA passagem real DENTRO de [desde, ate] — o número exibido no KPI. */
  noPeriodo: number;
  /** Total sem filtro de período (mesmo valor de calcularOrigemAcumuladaEtapa(...).total) — nunca misturar com `noPeriodo` na mesma conta. */
  totalSnapshot: number;
  /** Alcançaram `deStatus` (status atual comprova) mas sem histórico que permita saber QUANDO — não entram em `noPeriodo` (nunca inventamos a data), reportados aqui para nunca desaparecerem em silêncio. */
  semDataConhecida: number;
};

/**
 * Versão DATADA de calcularOrigemAcumuladaEtapa — "quantos contatos
 * alcançaram `deStatus` DENTRO do período selecionado", mesma régua de
 * comprovação de filtrarContatosQueAlcancaramEtapa (nunca uma segunda). Só
 * entram em `noPeriodo` contatos com EVENTO REAL datado (Nível A/B); quem só
 * tem o status atual como evidência (Nível C, sem data) nunca entra num
 * período específico — mesmo princípio de `calcularContatosAbordados`
 * (achado de 2026-08-20: os cards "Em agendamento"/"Em proposta"/"Contatos
 * perdidos" da aba Funil mostravam o rótulo do período selecionado mas
 * contavam sempre o estoque atual, ignorando `desde`/`ate` por completo).
 */
export function calcularEntradasEtapaNoPeriodo(
  contatos: readonly ContatoParaAbordagemBI[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  deStatus: string,
  desde: Date,
  ate: Date,
): ResultadoEtapaNoPeriodo {
  const lista = filtrarContatosQueAlcancaramEtapa(contatos, sequenciasPorContato, deStatus);
  const semDataConhecida = lista.filter((item) => !item.comprovado || !item.data).length;
  return {
    noPeriodo: filtrarContatosQueAlcancaramEtapaNoPeriodo(
      contatos,
      sequenciasPorContato,
      deStatus,
      desde,
      ate,
    ).length,
    totalSnapshot: lista.length,
    semDataConhecida,
  };
}

/**
 * Versão que devolve os CONTATOS de verdade (não só a contagem) de quem
 * alcançou `deStatus` DENTRO do período — fonte única para o drill-down por
 * trás dos cards "Em nutrição"/"Em agendamento"/"Em proposta"/"Contatos
 * perdidos" (aba Funil & Conversão) nunca divergir do número do card.
 * `calcularEntradasEtapaNoPeriodo` delega para esta função — nunca duas
 * réguas para a mesma pergunta.
 */
export function filtrarContatosQueAlcancaramEtapaNoPeriodo<T extends ContatoParaAbordagemBI>(
  contatos: readonly T[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  deStatus: string,
  desde: Date,
  ate: Date,
): ContatoComOrigemEtapa<T>[] {
  return filtrarContatosQueAlcancaramEtapa(contatos, sequenciasPorContato, deStatus).filter(
    (item) => {
      if (!item.comprovado || !item.data) return false;
      const d = new Date(item.data);
      return d >= desde && d <= ate;
    },
  );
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
