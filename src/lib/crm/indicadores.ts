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
import { ORIGENS_SEM_DATA_CONFIAVEL } from "./historico";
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
import { normalizarStatusNegocio } from "./negocios";
import { normalizarEtapaOportunidade } from "./oportunidades";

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
 * perdida e negócio encerrado são 3 entidades distintas, cada uma com sua
 * própria contagem).
 *
 * Bug real corrigido (2026-08-27, auditoria sistêmica pós-reestruturação de
 * Pipeline): esta função comparava o literal BRUTO `o.etapa === "Perdido"`,
 * mas `ETAPA_ALIASES.Perdido` (oportunidades.ts) inclui a grafia legada
 * "Perdida" como o mesmo desfecho — uma oportunidade real gravada com esse
 * literal antigo ficava fora da contagem de perdidas E fora da quebra por
 * motivo, subestimando o número real. `normalizarEtapaOportunidade` (nunca o
 * literal bruto) já era o padrão correto usado por `isOportunidadeAtiva` em
 * todo o resto do app — esta função ficou para trás na reestruturação de
 * ontem. Mesmo padrão já usado em `contarNegociosEncerradosUnicos` abaixo
 * (via `normalizarStatusNegocio`), que nunca teve este gap.
 */
export function contarOportunidadesPerdidasUnicas(
  oportunidades: OportunidadeParaIndicadorPerda[],
): number {
  return oportunidades.filter((o) => normalizarEtapaOportunidade(o.etapa) === "Perdido").length;
}

export function contarOportunidadesPerdidasPorMotivo(
  oportunidades: OportunidadeParaIndicadorPerda[],
): Record<MotivoPerda, number> {
  const contagem = Object.fromEntries(MOTIVOS_PERDA.map((m) => [m, 0])) as Record<
    MotivoPerda,
    number
  >;
  for (const o of oportunidades) {
    if (normalizarEtapaOportunidade(o.etapa) !== "Perdido") continue;
    for (const m of o.perda_motivos ?? []) {
      if ((MOTIVOS_PERDA as readonly string[]).includes(m)) contagem[m as MotivoPerda]++;
    }
  }
  return contagem;
}

/**
 * Negócio não tem mais conceito de "perdido" (reestruturação Leads →
 * Oportunidades → Negócios, 2026-08-27) — perda é conceito de Oportunidade;
 * Negócio só existe depois de uma Oportunidade GANHA, então seu desfecho
 * negativo é "Encerrado" (contrato cancelado/não renovado/etc.), nunca
 * "perdido" no sentido de venda que não fechou. `normalizarStatusNegocio`
 * (nunca o literal bruto) cobre também o legado "Perdida" (status antigo de
 * pré-venda, ver STATUS_NEGOCIO_ALIASES em negocios.ts).
 */
export function contarNegociosEncerradosUnicos(negocios: NegocioParaIndicadorPerda[]): number {
  return negocios.filter((n) => normalizarStatusNegocio(n.status) === "Encerrado").length;
}

export function contarNegociosEncerradosPorMotivo(
  negocios: NegocioParaIndicadorPerda[],
): Record<MotivoPerda, number> {
  const contagem = Object.fromEntries(MOTIVOS_PERDA.map((m) => [m, 0])) as Record<
    MotivoPerda,
    number
  >;
  for (const n of negocios) {
    if (normalizarStatusNegocio(n.status) !== "Encerrado") continue;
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
  // Opcionais (2026-09-01, correção operacional de status — ver
  // "Histórico comercial efetivo" abaixo): ausentes em qualquer chamador que
  // ainda não selecione as colunas novas, ou em dado legado — tratados como
  // "não é correção de nada" (evento comercial normal), nunca como erro.
  id?: string;
  anula_transicao_id?: string | null;
  /**
   * De onde partiu a transição (ver `OrigemAlteracaoStatus`, historico.ts) —
   * ausente em qualquer chamador que ainda não selecione a coluna. Usada só
   * para decidir se `data_transicao` representa o momento REAL do evento
   * comercial ou só o momento em que o CRM foi corrigido (ver
   * `dataConfiavel` em `SequenciaContato.eventos` abaixo).
   */
  origem_alteracao?: string | null;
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

// ---------------------------------------------------------------------------
// ESTOQUE ATUAL da cadência — REGRA DE NEGÓCIO CONFIRMADA (2026-09-04,
// segunda revisão desta auditoria): para o funil de "Todo o período" de
// Performance Comercial (cards "Convites Enviados"/"Convites aceitos",
// barras do funil, "Acumulado" da tabela, drill-downs correspondentes), a
// fonte da verdade passa a ser SOMENTE `contatos.status` no momento da
// consulta — NUNCA `historico_transicoes_status`, evento antigo, regressão,
// "alguma vez alcançou" ou reconstrução de trajetória. Um status POSTERIOR
// implica todos os anteriores (a cadência é uma sequência linear obrigatória
// — ver PARES_FUNIL_CONTATO); um status ANTERIOR nunca implica um posterior.
//
// Causa-raiz corrigida aqui: a rodada anterior desta mesma auditoria (evento
// histórico real prevalece sobre regressão) tinha acabado de produzir
// "Agendado: 4"/"Em proposta: 3" mesmo com ZERO contatos atualmente nesses
// status — porque contava quem um dia teve um EVENTO real de alcançar essas
// etapas, mesmo já tendo regredido/avançado de lá. O usuário confirmou
// explicitamente que essa não é a pergunta certa para ESTE funil: aqui,
// "alcançou" significa "está lá agora, ou além, agora" — nunca "chegou a
// estar, em algum momento do passado".
//
// "Perdido" NUNCA é reconstruído via histórico aqui: um contato Perdido hoje
// não conta em NENHUMA barra desta cadência (não tentamos adivinhar em qual
// etapa ele estava antes — isso é uma pergunta diferente, respondida por
// `calcularPerdidosAtuais`/`filtrarContatosPerdidosAtuais`, nunca aqui).
// Qualquer status FORA da régua oficial (ex.: literal legado "E-mail
// enviado") também não conta em nenhuma barra — nunca "encaixado" na régua
// por adivinhação.
//
// Estes helpers de histórico continuam existindo e corretos para OUTRAS
// perguntas do domínio (coorte datada de um período específico — "quem
// ENTROU em X dentro do período" —, `identificarReversoesDeEtapa`, `Perdido`
// atual, etc.) — nunca duplicados aqui, e nunca usados por este cálculo.
// ---------------------------------------------------------------------------

/** As 7 etapas ativas da cadência, na ordem oficial — derivado de `PARES_FUNIL_CONTATO` (nunca uma segunda lista): inclui "Não conectado" (a população-base) e vai até "Em proposta". Nunca inclui "Perdido" (encerramento, não etapa) nem "Ganho" (fora da cadência ativa desta métrica — nenhum contato tem esse status hoje; se isso mudar, precisa de decisão de produto explícita antes de encaixá-lo aqui). */
export const CADENCIA_ATIVA: readonly string[] = [
  PARES_FUNIL_CONTATO[0][0],
  ...PARES_FUNIL_CONTATO.map(([, para]) => para),
];

export type ContatoParaCadenciaAtual = { status: string };

/**
 * Conta, por etapa da cadência ativa, quantos contatos têm status ATUAL
 * naquela etapa OU em qualquer etapa posterior — SOMENTE `contatos.status`,
 * nunca histórico (ver cabeçalho acima). Devolve um Map com as 7 etapas
 * SEMPRE presentes (0 quando ninguém está lá), nunca uma chave ausente.
 */
export function contarEstoqueAtualPorEtapa(
  contatos: readonly ContatoParaCadenciaAtual[],
): Map<string, number> {
  const contagem = new Map<string, number>(CADENCIA_ATIVA.map((etapa) => [etapa, 0]));
  for (const c of contatos) {
    if (!isStatusAbordagemReconhecido(c.status)) continue; // fora da régua — nunca encaixado
    const normalizado = normalizarStatusAbordagem(c.status);
    const rankAtual = CADENCIA_ATIVA.indexOf(normalizado);
    if (rankAtual < 0) continue; // "Perdido"/"Ganho" — não pertence à cadência ativa desta métrica
    for (let i = 0; i <= rankAtual; i++) {
      const etapa = CADENCIA_ATIVA[i];
      contagem.set(etapa, (contagem.get(etapa) ?? 0) + 1);
    }
  }
  return contagem;
}

export type ConversaoEstoqueAtual = {
  de: string;
  para: string;
  origem: number;
  convertidos: number;
  /** `null` (nunca 0) quando `origem` é 0 — "sem base para calcular" não é a mesma coisa que "0%". */
  percentual: number | null;
};

/**
 * Funil de conversão do ESTOQUE ATUAL — mesma população de
 * `contarEstoqueAtualPorEtapa`, um par por linha (`pares`, por padrão
 * `PARES_FUNIL_CONTATO`). Por construção da cadência linear, `convertidos`
 * de uma linha é sempre um SUBCONJUNTO de `origem` da mesma linha (quem está
 * em `para` ou além também está em `de` ou além) — nunca > 100%.
 */
export function calcularFunilEstoqueAtual(
  contatos: readonly ContatoParaCadenciaAtual[],
  pares: readonly [string, string][] = PARES_FUNIL_CONTATO,
): ConversaoEstoqueAtual[] {
  const contagem = contarEstoqueAtualPorEtapa(contatos);
  return pares.map(([de, para]) => {
    const origem = contagem.get(de) ?? 0;
    const convertidos = contagem.get(para) ?? 0;
    return {
      de,
      para,
      origem,
      convertidos,
      percentual: calcularTaxaPercentual(convertidos, origem),
    };
  });
}

/**
 * Um contato conta na etapa `etapa` da cadência ativa, pelo status ATUAL?
 * Mesma régua de `contarEstoqueAtualPorEtapa`/`calcularFunilEstoqueAtual`
 * (nunca uma segunda) — usada pelo drill-down para nunca divergir do número
 * do card/funil.
 */
export function contatoContaNaEtapaAtual(status: string, etapa: string): boolean {
  if (!isStatusAbordagemReconhecido(status)) return false;
  const rankStatus = CADENCIA_ATIVA.indexOf(normalizarStatusAbordagem(status));
  const rankEtapaAlvo = CADENCIA_ATIVA.indexOf(etapa);
  if (rankStatus < 0 || rankEtapaAlvo < 0) return false;
  return rankStatus >= rankEtapaAlvo;
}

export type SequenciaContato = {
  contatoId: string;
  statusAtual: string;
  eventos: {
    status: string;
    data: string;
    /**
     * `false` quando `data` é o momento em que o CRM foi CORRIGIDO (ex.:
     * reconciliação com uma fonte externa — origem "reconciliacao_linkedin_docs"),
     * não o momento em que o evento comercial realmente aconteceu — auditoria
     * de reconciliação LinkedIn, 2026-09-04 (achado real: 36 contatos
     * corrigidos para "Conectado" num único dia apareceriam como 36 aceites
     * "hoje" em qualquer métrica por período, mesmo quando a conexão real, por
     * evidência externa, ocorreu meses antes). `undefined`/ausente (todo
     * evento comercial normal, incl. dado legado) significa data confiável —
     * SEMPRE o default, nunca o oposto, para não quebrar nenhum fixture/
     * chamador existente. Nunca usado para decidir SE o evento aconteceu (ver
     * `filtrarContatosQueAlcancaramEtapa` — isso continua contando
     * normalmente) — só para decidir se a data pode atribuir o evento a um
     * período específico (`filtrarContatosComEventoRealNoPeriodo`).
     */
    dataConfiavel?: boolean;
    /**
     * `true` quando o evento NÃO veio de uma linha própria de histórico: foi
     * INFERIDO do `status_anterior` da transição que SAIU dele (ver a injeção
     * em `agruparHistoricoPorContato`). A passagem em si é fato real — o
     * banco a registrou —, mas a `data` é a do momento da SAÍDA, nunca a da
     * entrada, que ninguém gravou.
     *
     * Consequência medida no banco vivo (2026-09-05): usar um evento inferido
     * como início de uma permanência produz duração ZERO por construção — 219
     * de 219 em "Não conectado", 41 de 42 em "Convite enviado", 21 de 24 em
     * "Conectado". Por isso `calcularTempoPermanenciaPorEtapa` só aceita
     * entrada REAL. Contagens de "alcançou a etapa" continuam usando o evento
     * inferido normalmente (é evidência legítima de passagem) — a distinção
     * vale só para MEDIR TEMPO. `undefined`/ausente = evento real, SEMPRE o
     * default (todo fixture existente continua válido sem alteração).
     */
    entradaInferida?: boolean;
  }[];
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
/**
 * Motor de histórico comercial efetivo (2026-09-01) — resolve, a partir das
 * transições BRUTAS de um único contato (nunca modificadas), a lista que
 * `agruparHistoricoPorContato` deve efetivamente tratar como passagem
 * comercial real. Único ponto do domínio que interpreta
 * `anula_transicao_id` — nenhum outro consumidor de histórico deve
 * reimplementar esta regra.
 *
 * Semântica: quando uma transição T tem `anula_transicao_id` apontando para
 * uma transição anterior T0 (mesmo contato, sempre cronologicamente antes —
 * uma correção só pode se referir ao passado), isso é uma CORREÇÃO
 * OPERACIONAL explícita, não uma nova passagem comercial:
 *   - T0 é excluída do histórico efetivo (o erro em si nunca aconteceu
 *     comercialmente) — mas continua intacta e visível no histórico BRUTO.
 *   - T passa a valer com seu `status_anterior` reescrito para o
 *     `status_anterior` EFETIVO de T0 (resolvido recursivamente, para
 *     suportar correções em cadeia) — nunca o `status_anterior` bruto de T.
 *   - Se, depois dessa reescrita, o "de" e o "para" de T ficam iguais
 *     (desfazer puro: A→B corrigido de volta para A), T também não gera
 *     nenhum evento comercial — o resultado líquido é "nada aconteceu".
 *   - Se "de" e "para" ficam diferentes (correção para um destino distinto:
 *     A→B corrigida para C), o evento efetivo é A→C na data/hora de T — a
 *     correção nunca inventa uma data anterior, e o tempo em B nunca conta.
 *
 * Uma transição sem `anula_transicao_id` (todo dado hoje em produção, e todo
 * dado legado) é sempre um evento comercial normal — ausência de
 * classificação nunca é tratada como correção.
 */
function resolverTransicoesEfetivas(ordenadas: TransicaoStatus[]): TransicaoStatus[] {
  if (ordenadas.every((t) => !t.anula_transicao_id)) return ordenadas;
  const porId = new Map<string, TransicaoStatus>();
  for (const t of ordenadas) if (t.id) porId.set(t.id, t);
  const idsAnulados = new Set<string>();
  for (const t of ordenadas) if (t.anula_transicao_id) idsAnulados.add(t.anula_transicao_id);

  function statusAnteriorEfetivo(t: TransicaoStatus, visitados: Set<string>): string | null {
    if (!t.anula_transicao_id || (t.id && visitados.has(t.id))) return t.status_anterior;
    const anulada = porId.get(t.anula_transicao_id);
    if (!anulada) return t.status_anterior; // referência fora do lote carregado — nunca trava a resolução
    if (t.id) visitados.add(t.id);
    return statusAnteriorEfetivo(anulada, visitados);
  }

  const efetivas: TransicaoStatus[] = [];
  for (const t of ordenadas) {
    if (t.id && idsAnulados.has(t.id)) continue; // esta transição foi corrigida/anulada — nunca conta
    const deEfetivo = statusAnteriorEfetivo(t, new Set());
    if (t.anula_transicao_id && deEfetivo === t.status_novo) continue; // correção que voltou ao mesmo estado — sem efeito comercial líquido
    efetivas.push(deEfetivo === t.status_anterior ? t : { ...t, status_anterior: deEfetivo });
  }
  return efetivas;
}

export function agruparHistoricoPorContato(
  historico: TransicaoStatus[],
  statusAtualReal?: ReadonlyMap<string, string>,
): SequenciaContato[] {
  const porContato = new Map<string, TransicaoStatus[]>();
  for (const t of historico) {
    // Linha ÓRFÃ (contato_id nulo) nunca vira sequência. `contato_id` é
    // nullable e a FK usa ON DELETE SET NULL desde
    // 20260827110000_protege_historico_de_cascade_delete.sql (preserva o
    // histórico quando um contato é excluído, em vez de apagá-lo em cascata).
    //
    // Sem esta guarda, TODAS as órfãs caem no MESMO balde `null` do Map e
    // viram um contato FANTASMA — uma trajetória costurada a partir de
    // contatos diferentes. Achado real no banco vivo (2026-09-05): 3 linhas
    // órfãs de pelo menos 2 contatos excluídos distintos (empresas diferentes)
    // formavam a "jornada" Convite enviado (20/08) -> Conectado (27/08) e
    // entravam como 1 avanço de ~7 dias em "Tempo de permanência por etapa".
    // O histórico continua preservado no banco (nada é apagado); ele só deixa
    // de ser lido como se fosse um contato.
    if (!t.contato_id) continue;
    const lista = porContato.get(t.contato_id) ?? [];
    lista.push(t);
    porContato.set(t.contato_id, lista);
  }
  const resultado: SequenciaContato[] = [];
  for (const [contatoId, transicoes] of porContato) {
    const ordenadas = [...transicoes].sort(
      (a, b) => new Date(a.data_transicao).getTime() - new Date(b.data_transicao).getTime(),
    );
    const efetivas = resolverTransicoesEfetivas(ordenadas);
    // `status_anterior` também é evidência REAL de passagem (não inventada —
    // veio do próprio banco), não só `status_novo`. Achado real (2026-08-20):
    // um contato cuja ÚNICA linha de histórico já pula direto de um estágio
    // inicial para "Perdido" (ex.: "Convite enviado" -> "Perdido", sem uma
    // linha própria de entrada em "Convite enviado") tinha essa passagem
    // completamente invisível para `calcularOrigemAcumuladaEtapa` — o status
    // atual "Perdido" não aparece em `ESTAGIOS_GARANTIDOS` (não tem como: a
    // perda pode ocorrer a partir de qualquer etapa), e sem o `status_anterior`
    // aqui o Nível A/B (comprovado) também nunca disparava. Resultado: KPIs
    // como "Convites enviados"/"Convites aceitos" (acumulado) subcontavam qualquer
    // contato perdido cuja passagem só existisse como `status_anterior`.
    // Só injeta quando é uma passagem NOVA (diferente do último `status_novo`
    // já visto) — numa cadeia bem formada, `status_anterior` da transição N
    // já é igual ao `status_novo` da transição N-1, e injetar de novo
    // duplicaria o evento sem necessidade.
    const eventos: SequenciaContato["eventos"] = [];
    let ultimoConhecido: string | null = null;
    for (const t of efetivas) {
      // `dataConfiavel: false` quando a origem prova que `data_transicao` é o
      // momento da CORREÇÃO no CRM, não do evento comercial real — ver
      // ORIGENS_SEM_DATA_CONFIAVEL (historico.ts). `undefined` (omitido, não
      // `true`) no caso normal — mantém os literais `{status, data}` já
      // usados por todo fixture/teste existente válidos sem alteração.
      const dataConfiavel =
        t.origem_alteracao && ORIGENS_SEM_DATA_CONFIAVEL.has(t.origem_alteracao)
          ? false
          : undefined;
      if (t.status_anterior && t.status_anterior !== ultimoConhecido) {
        // `entradaInferida`: a data aqui é a da SAÍDA desta etapa, não a da
        // entrada (ninguém gravou a entrada). Ver o comentário do campo.
        eventos.push({
          status: t.status_anterior,
          data: t.data_transicao,
          dataConfiavel,
          entradaInferida: true,
        });
      }
      eventos.push({ status: t.status_novo, data: t.data_transicao, dataConfiavel });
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
 * "Tempo na etapa" de UM contato específico (Kanban de /leads, 2026-08-28) —
 * data da transição CONFIRMADA mais recente para `statusAtual` dentro de
 * `eventos` (nunca a primeira: reentrar numa etapa depois de sair conta como
 * nova entrada, mesmo princípio de `filtrarContatosQueAlcancaramEtapa` para
 * etapas anteriores). `null` quando `eventos` não tem nenhuma ocorrência real
 * desse status — nunca cai para `updated_at`/`created_at` como aproximação:
 * na ausência de evidência real, "tempo na etapa" é honestamente
 * indisponível, não aproximado.
 */
export function dataEntradaEtapaAtual(
  seq: Pick<SequenciaContato, "eventos"> | undefined,
  statusAtual: string,
): string | null {
  if (!seq) return null;
  for (let i = seq.eventos.length - 1; i >= 0; i--) {
    if (seq.eventos[i].status === statusAtual) return seq.eventos[i].data;
  }
  return null;
}

/**
 * MAIOR estágio NÃO-terminal comprovadamente alcançado numa sequência — usado
 * para decidir em qual etapa atribuir uma perda (nunca "em todas as etapas
 * pelas quais o contato passou") e como "status efetivo" de quem foi perdido
 * (`statusEfetivoParaFunil`). Ignora qualquer evento terminal (ex.: "Perdido").
 *
 * REGRA DE NEGÓCIO CONFIRMADA (auditoria de fechamento da cadência,
 * 2026-09-04): compara por RANK (`rankEtapa`), não mais por ordem
 * cronológica — antes desta revisão, "último" significava o evento mais
 * RECENTE antes do encerramento, então uma regressão sem correção explícita
 * (ex.: Conectado → Em nutrição → Convite enviado → Perdido) "esquecia" o
 * pico real (Em nutrição) e atribuía a perda a um estágio inferior ao
 * realmente alcançado. Isso contradizia o mesmo princípio já aplicado ao
 * acumulado desde a auditoria de reconciliação LinkedIn: "evento histórico
 * real não pode ser apagado por regressão simples". Agora usa o MAIOR rank
 * real (empate ou status não reconhecido resolve pela ocorrência mais
 * recente, já que `eventos` vem em ordem cronológica de
 * `agruparHistoricoPorContato`) — "perder depois de uma reversão" não
 * ressuscita nada: o pico real sempre foi real, a reversão nunca o desfez
 * (mesma regra de `resolverTransicoesEfetivas`/`etapaAindaValida` agora
 * unificada aqui).
 */
function ultimoEstagioAntesDoEncerramento(eventos: readonly { status: string }[]): string | null {
  let melhorStatus: string | null = null;
  let melhorRank = -1;
  for (const e of eventos) {
    if (isEncerrado(e.status)) continue;
    const rank = isStatusAbordagemReconhecido(e.status)
      ? rankEtapa(normalizarStatusAbordagem(e.status))
      : -1;
    if (melhorStatus === null || rank >= melhorRank) {
      melhorStatus = e.status;
      melhorRank = rank;
    }
  }
  return melhorStatus;
}

export type ConversaoEtapa = {
  de: string;
  para: string;
  origem: number;
  convertidos: number;
  /** `null` (nunca 0) quando `origem` é 0 — "sem base para calcular" não é a mesma coisa que "0%" (ver calcularTaxaPercentual). */
  percentual: number | null;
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
 * CAUSA-RAIZ corrigida na auditoria de 2026-09-02: `origem`/o ramo LITERAL
 * de `convertidos` são perguntas sobre FATO HISTÓRICO ("um evento real e
 * datado de entrar em `de`/chegar a `para` aconteceu?") — nunca dependem do
 * status ATUAL do contato. Antes desta correção, ambos eram descartados se o
 * status atual tivesse regredido depois (`etapaAindaValida`), mesmo com uma
 * linha real de histórico provando que o evento aconteceu — apagando
 * "acontecimentos comerciais legítimos" (o próprio pedido da auditoria
 * proíbe isso) sempre que uma edição posterior de status acontecia, tanto
 * faz se essa edição foi uma correção de erro, uma reabertura comercial
 * legítima, ou ruído de detecção automática (o CRM não distingue os três —
 * ver identificarReversoesDeEtapa). `de`/`para` datados agora só olham para
 * `seq.eventos` diretamente, nunca para o status atual.
 *
 * `progressaoInferida` continua current-status-dependente DE PROPÓSITO —
 * não é sobre reversão, é uma inferência Nível C genuína (sem evento literal
 * que prove `para`, mas o rank do status atual garante que já passou por
 * ali) — usa `statusComprovaEtapa`, a MESMA fonte central de
 * `filtrarContatosQueAlcancaramEtapa`/`filtrarContatosComEventoRealNoPeriodo`,
 * nunca uma segunda régua paralela (eliminado nesta auditoria: `entradaDe`/
 * `chegouDepois` faziam sua PRÓPRIA comparação de rank com uma exceção
 * hard-coded para "Em nutrição", divergente da régua central desde a
 * confirmação de que a cadência é uma sequência linear única sem atalhos).
 *
 * "Perdas" continua dependendo do status atual (`isEncerrado`) DE PROPÓSITO
 * — "perda" é inerentemente uma pergunta sobre o desfecho FINAL, não sobre
 * um evento pontual; conta só quem, entre os que NÃO converteram, teve `de`
 * como seu ÚLTIMO estágio real antes do encerramento
 * (`ultimoEstagioAntesDoEncerramento`) — nunca todo contato encerrado que um
 * dia passou por `de`. Sem essa distinção, um contato perdido logo depois
 * de `de` apareceria como perda em TODOS os pares anteriores também — bug
 * real corrigido nesta auditoria (2026-08-13). Esta comparação continua por
 * IGUALDADE ESTRITA (não por rank): é sobre o estágio EXATO de onde a perda
 * partiu, não sobre "alcançou ou superou" `de`.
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
    // "Entrou em `de`": primeiro evento real (cronológico) que comprova `de`
    // — mesma régua central de `statusComprovaEtapa` (rank linear), não mais
    // igualdade estrita: um contato cujo único evento literal é "Em
    // nutrição" (sem uma linha própria de "Conectado") também "entrou" em
    // Conectado, na mesma data — achado real de 2026-08-22, agora resolvido
    // pela fonte central em vez de uma exceção só para "Em nutrição".
    const entradaDe = seq.eventos.find((e) => statusComprovaEtapa(e.status, de));
    if (!entradaDe) continue;
    if (periodo) {
      const dataEntrada = new Date(entradaDe.data);
      if (dataEntrada < periodo.desde || dataEntrada > periodo.ate) continue;
    }
    origem++;
    // Conversão real: evento real (literal ou de etapa POSTERIOR na régua —
    // statusComprovaEtapa) registrado depois da entrada em `de`, OU
    // deterministicamente garantida pelo rank do status EFETIVO atual
    // (Nível C — mesma fonte central, nunca inventada).
    const statusEfetivo = statusEfetivoParaFunil(seq.statusAtual, seq.eventos);
    const progressaoInferida =
      isStatusAbordagemReconhecido(statusEfetivo) && statusComprovaEtapa(statusEfetivo, para);
    const chegouDepois =
      progressaoInferida ||
      seq.eventos.some(
        (e) =>
          statusComprovaEtapa(e.status, para) &&
          new Date(e.data).getTime() >= new Date(entradaDe.data).getTime(),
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
    // Bug real corrigido (2026-08-27, auditoria sistêmica): repetia o
    // ternário à mão em vez de calcularTaxaPercentual (única fonte desta
    // fórmula, ver comentário na função) — mascarado hoje porque o único
    // consumidor de `.percentual` (indicadores-comerciais.tsx) já checava
    // `origem > 0` antes de ler o campo, mas violava a garantia do próprio
    // arquivo e seria um risco real para qualquer consumidor futuro sem essa
    // checagem redundante.
    percentual: calcularTaxaPercentual(convertidos, origem),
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

export type TempoPermanenciaEtapa = {
  etapa: string;
  /** Mediana, em dias, do tempo entre entrar na etapa e AVANÇAR para uma etapa posterior. */
  medianaDias: number | null;
  /** Contatos com um avanço real medido — a amostra da mediana, nunca estoque atual. */
  avancaram: number;
};

/**
 * TEMPO DE PERMANÊNCIA POR ETAPA — responde a UMA pergunta: "quanto tempo os
 * contatos levam para atravessar cada etapa da cadência?".
 *
 * Substitui `calcularTempoPorEtapa` (removida nesta auditoria, 2026-09-05),
 * que misturava três coisas incompatíveis na mesma tabela e errava a
 * semântica em quatro pontos — todos confirmados contra o banco vivo:
 *
 *   1. "Concluíram" contava QUALQUER evento seguinte, inclusive REGRESSÃO
 *      (Conectado -> Convite enviado contava como se o contato tivesse
 *      concluído "Conectado") e inclusive saída para "Perdido".
 *   2. "Ainda na etapa" era ESTOQUE, misturado numa tabela de tempo — e nem
 *      era estoque real: contava "último evento do histórico", não
 *      `contatos.status`. O estoque atual já é respondido pelo funil.
 *   3. Usava a lista `STATUS_ABORDAGEM_OFICIAIS`, que inclui "Perdido" e
 *      "Ganho" — encerramentos, nunca etapas de avanço da cadência.
 *   4. A ordem das linhas era a de inserção num `Set` (ordem de chegada dos
 *      dados), nunca a ordem canônica da cadência.
 *
 * REGRA FINAL
 *
 * Para cada contato e cada etapa de `CADENCIA_ATIVA`:
 *
 *   ENTRADA = primeiro evento REAL daquela etapa (`status_novo` de uma linha
 *             de histórico). Nunca um evento `entradaInferida` — nesse caso a
 *             `data` é a do momento da SAÍDA, e a duração sairia zero por
 *             construção (medido: 219/219 em "Não conectado", 41/42 em
 *             "Convite enviado", 21/24 em "Conectado"). Nunca um evento com
 *             `dataConfiavel: false` (data é a da correção no CRM, não a do
 *             fato).
 *   SAÍDA    = primeiro evento POSTERIOR cuja etapa tem rank MAIOR na
 *             cadência. Regressão, repetição do mesmo status, "Perdido" e
 *             "Ganho" não são saída — nenhum deles é avanço.
 *   TEMPO    = saída - entrada, em dias (fração preservada; a apresentação
 *             arredonda, ver `formatarDuracaoDias`).
 *
 * PRIMEIRA permanência efetiva, nunca todas: um contato que volta a uma etapa
 * já atingida não gera uma segunda amostra — mesma régua da idempotência de
 * marco já vigente em `crm_transicao_status_contato` (SQL). Em
 * `Convite enviado -> Conectado -> Convite enviado -> Conectado`, "Convite
 * enviado" mede da 1ª entrada até o 1º "Conectado", e "Conectado" não gera
 * amostra nenhuma (nada de rank maior aconteceu depois dele).
 *
 * Quem ainda está na etapa simplesmente não tem amostra — não entra na
 * mediana nem em `avancaram`. Nenhuma censura/estoque é misturada aqui.
 *
 * Correções/anulações já foram removidas antes por `resolverTransicoesEfetivas`
 * (dentro de `agruparHistoricoPorContato`), então uma transição corretiva
 * nunca chega aqui como entrada nem como saída.
 *
 * `periodo` (opcional) filtra pela data de ENTRADA na etapa — mesma semântica
 * de coorte do resto da aba ("de quem entrou nesta etapa no período, quanto
 * tempo levou para avançar").
 *
 * Etapas sem nenhuma amostra não aparecem (nunca uma linha inventada); as que
 * aparecem vêm SEMPRE na ordem canônica da cadência.
 */
export function calcularTempoPermanenciaPorEtapa(
  sequencias: SequenciaContato[],
  periodo?: PeriodoFiltro,
): TempoPermanenciaEtapa[] {
  const duracoesPorEtapa = new Map<string, number[]>();

  const rank = (status: string) => CADENCIA_ATIVA.indexOf(status);

  for (const seq of sequencias) {
    const jaMedida = new Set<string>(); // 1ª permanência efetiva por etapa
    for (let i = 0; i < seq.eventos.length; i++) {
      const entrada = seq.eventos[i];
      const rankEntrada = rank(entrada.status);
      if (rankEntrada < 0) continue; // "Perdido"/"Ganho"/legado — fora da cadência
      if (jaMedida.has(entrada.status)) continue;
      // Entrada precisa ser um FATO datado: nem inferida do status_anterior
      // (data = saída), nem de origem cuja data é a da correção no CRM.
      if (entrada.entradaInferida || entrada.dataConfiavel === false) continue;

      const dataEntrada = new Date(entrada.data);
      if (periodo && (dataEntrada < periodo.desde || dataEntrada > periodo.ate)) continue;

      // Primeira saída para uma etapa POSTERIOR — nunca regressão, nunca
      // repetição, nunca encerramento.
      for (let j = i + 1; j < seq.eventos.length; j++) {
        const saida = seq.eventos[j];
        const rankSaida = rank(saida.status);
        if (rankSaida <= rankEntrada) continue;
        if (saida.dataConfiavel === false) break; // data da saída não é confiável: não inventa duração
        const dias = (new Date(saida.data).getTime() - dataEntrada.getTime()) / 86_400_000;
        const lista = duracoesPorEtapa.get(entrada.status) ?? [];
        lista.push(dias);
        duracoesPorEtapa.set(entrada.status, lista);
        jaMedida.add(entrada.status);
        break;
      }
    }
  }

  return CADENCIA_ATIVA.filter((etapa) => (duracoesPorEtapa.get(etapa)?.length ?? 0) > 0).map(
    (etapa) => {
      const duracoes = (duracoesPorEtapa.get(etapa) ?? []).slice().sort((a, b) => a - b);
      const n = duracoes.length;
      return {
        etapa,
        medianaDias:
          n % 2 === 1 ? duracoes[(n - 1) / 2] : (duracoes[n / 2 - 1] + duracoes[n / 2]) / 2,
        avancaram: n,
      };
    },
  );
}

/**
 * Apresentação de uma duração em dias.
 *
 * `Math.round(dias)` sozinho (o que a tabela fazia antes) transforma toda
 * duração abaixo de 12h em "0 dia(s)" — lido como "nenhum tempo", quando na
 * verdade foram horas. `data_transicao` é `timestamptz` (precisão de
 * microssegundos, confirmado no banco), então a informação existe: só a
 * apresentação a destruía.
 */
export function formatarDuracaoDias(dias: number | null): string {
  if (dias === null) return "—";
  if (dias < 1) return "menos de 1 dia";
  const arredondado = Math.round(dias);
  return arredondado === 1 ? "1 dia" : `${arredondado} dias`;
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
 * saíram do status não entram aqui (ainda em aberto, não é "no prazo" nem
 * "atrasado") — mesmo critério de `calcularTempoPermanenciaPorEtapa`.
 *
 * ATENÇÃO à diferença: aqui a saída é a transição SEGUINTE, qualquer que
 * seja (a pergunta é "a cadência foi resolvida no prazo?", e abandonar/
 * regredir também resolve a pendência). Em `calcularTempoPermanenciaPorEtapa`
 * só conta saída para etapa POSTERIOR (a pergunta lá é "quanto tempo para
 * AVANÇAR"). São perguntas diferentes, propositalmente com réguas diferentes.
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
// 2026-08-14, REVISADA na auditoria de fechamento da cadência (2026-09-04).
// Regra de ouro (Seção 9 do pedido original): NUNCA usar o estado atual para
// inventar um evento passado com DATA. Mas quando a sequência oficial é
// obrigatória, o status atual PODE provar que uma etapa anterior foi
// alcançada em algum momento (sem dizer quando) — um contato hoje em
// "Agendado" prova ter passado por "Conectado", mesmo sem uma linha de
// histórico dizendo isso.
//
// REGRA DE NEGÓCIO CONFIRMADA (2026-09-04, substitui a decisão anterior): a
// cadência é uma sequência ÚNICA e obrigatória — Não conectado → Convite
// enviado → Conectado → Em nutrição → Em agendamento → Agendado → Em
// proposta (→ Ganho) — SEM atalhos de negócio entre etapas. Antes desta
// revisão, "Em nutrição" era tratada como um de DOIS caminhos comerciais não-
// sequenciais a partir de "Conectado" (a outra opção sendo ir direto para
// "Em agendamento"), então nenhum status posterior a "Em nutrição" provava
// deterministicamente essa passagem. O usuário confirmou explicitamente que
// essa premissa está incorreta: a cadência é sempre linear, e alcançar
// qualquer etapa prova TODAS as anteriores, sem exceção — ver `rankEtapa`/
// `statusComprovaEtapa`, fonte única desta regra agora (a antiga tabela
// ESTAGIOS_GARANTIDOS foi removida por redundância). "Perdido" nunca aparece
// como origem aqui: é alcançável a partir de QUALQUER etapa (inclusive sem
// nenhuma comunicação), então o status atual "Perdido", isoladamente, não
// prova passagem por etapa nenhuma — só o histórico real (já coberto por
// `comprovado` abaixo) decide isso para quem foi perdido.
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
  return (
    rankEtapa(normalizarStatusAbordagem(statusEfetivo)) >=
    rankEtapa(normalizarStatusAbordagem(deStatus))
  );
}

// A tabela hand-rolled ESTAGIOS_GARANTIDOS (mapa status → lista de etapas
// garantidas) foi REMOVIDA nesta auditoria (2026-09-04): agora que a cadência
// é confirmada como sequência linear única, "quais etapas o status atual
// garante" é só "todas com rank <= rank do status atual" — exatamente o que
// `statusComprovaEtapa` (acima) já calcula via `rankEtapa`, fonte única.
// Manter as duas seria duplicar a mesma regra em dois lugares — a tabela
// também ficava desatualizada silenciosamente (era o bug real desta
// auditoria: "Em agendamento"/"Agendado"/"Em proposta"/"Ganho" não garantiam
// "Em nutrição", mesmo já sendo verdade pela régua confirmada).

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
 * Um evento/status comprova `deStatus`? REGRA DE NEGÓCIO CONFIRMADA (auditoria
 * de fechamento da cadência, 2026-09-04): a régua oficial de abordagem é uma
 * sequência ÚNICA e obrigatória — Não conectado → Convite enviado → Conectado
 * → Em nutrição → Em agendamento → Agendado → Em proposta (→ Ganho) — sem
 * atalhos de negócio entre elas. Se um contato alcançou uma etapa, alcançou
 * TODAS as anteriores. Por isso, `status` comprova `deStatus` sempre que
 * `status` é a MESMA etapa oficial OU qualquer etapa OFICIAL POSTERIOR na
 * régua (`rankEtapa`, já a única fonte de ordem linear do domínio — nunca uma
 * segunda tabela: isto SUBSTITUI a antiga `ESTAGIOS_GARANTIDOS`, que mantinha
 * "Em nutrição"/"Em agendamento" como dois caminhos alternativos não-
 * sequenciais — decisão revista e revertida nesta auditoria a pedido
 * explícito do usuário).
 *
 * Para um literal LEGADO ambíguo, fora da régua oficial (ex.: "Em conversa"/
 * "Respondeu", pré-reestruturação — `isStatusAbordagemReconhecido` falso):
 * não dá pra saber o RANK exato, mas `STATUS_IMPLICAM_CONECTADO` (situacao.ts)
 * já prova que o contato passou por "Conectado" — e, pela régua linear, por
 * TUDO que vem antes de "Conectado" também ("Não conectado", "Convite
 * enviado"), nunca por uma etapa pós-conexão ESPECÍFICA (nutrição vs.
 * agendamento é indecidível a partir de um literal ambíguo, mesmo com a
 * régua agora linear) — achado real (2026-08-20 e 2026-08-27): um histórico
 * só com esses literais claramente prova conexão E o convite que a precede,
 * nunca só uma das duas (evita inflar o numerador de "Taxa de aceite" sem
 * inflar o denominador).
 */
function statusComprovaEtapa(status: string, deStatus: string): boolean {
  if (status === deStatus) return true;
  if (isStatusAbordagemReconhecido(status) && isStatusAbordagemReconhecido(deStatus)) {
    const rankStatus = rankEtapa(normalizarStatusAbordagem(status));
    const rankDe = rankEtapa(deStatus);
    // rank < 0 só acontece para "Perdido" (excluído de ORDEM_ETAPAS_ABORDAGEM
    // de propósito — alcançável a partir de QUALQUER etapa, nunca prova
    // passagem por etapa nenhuma sozinho).
    if (rankStatus >= 0 && rankDe >= 0) return rankStatus >= rankDe;
  }
  if (STATUS_IMPLICAM_CONECTADO.has(status) && isStatusAbordagemReconhecido(deStatus)) {
    const rankDe = rankEtapa(deStatus);
    return rankDe >= 0 && rankDe <= rankEtapa("Conectado");
  }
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
    // Nível A/B — EVIDÊNCIA HISTÓRICA REAL: um evento real de `deStatus`
    // sempre conta, mesmo que o status ATUAL tenha regredido depois (auditoria
    // de reconciliação LinkedIn, 2026-09-04 — achado real: 16 contatos com
    // evento real de "Conectado" no histórico, confirmados conectados pela
    // lista externa do LinkedIn, estavam sendo excluídos daqui só porque o
    // status atual tinha regredido — apagando um fato histórico verdadeiro).
    // `resolverTransicoesEfetivas` (agruparHistoricoPorContato) já removeu
    // qualquer transição marcada como CORREÇÃO OPERACIONAL explícita
    // (`anula_transicao_id`) antes de `seq.eventos` chegar aqui — então um
    // evento que sobrevive até este ponto é, por definição, um evento
    // comercial real, nunca um engano corrigido. Mesmo princípio que
    // `calcularConversaoEtapa`/`filtrarContatosQueAlcancaramEtapaNoPeriodo` já
    // aplicam para a coorte datada ("nunca 'desfeito' por uma edição posterior
    // sem evidência de correção") — agora unificado também no acumulado.
    const eventoReal = seq?.eventos.find((e) => statusComprovaEtapa(e.status, deStatus));
    if (eventoReal) {
      // `comprovado` continua true SEMPRE (o evento aconteceu de fato) — mas
      // `data` vira null quando a data não é confiável (correção de
      // reconciliação): mesmo tratamento de "sem data conhecida" que a
      // inferência Nível C já usa, para nunca atribuir o evento a um período
      // específico sem uma data real que o comprove (ver
      // filtrarContatosComEventoRealNoPeriodo/calcularEntradasEtapaNoPeriodo).
      const data = eventoReal.dataConfiavel === false ? null : eventoReal.data;
      resultado.push({ contato: c, comprovado: true, data });
      continue;
    }
    // Nível C — SEM evento real, só o status ATUAL (ou seu estado efetivo
    // antes de uma perda) infere a passagem deterministicamente, pelo mesmo
    // rank linear de `statusComprovaEtapa` (nunca uma segunda tabela — a
    // antiga ESTAGIOS_GARANTIDOS foi removida por redundância nesta
    // auditoria). Aqui SIM a validade atual decide: não existe "fato
    // histórico" registrado para preservar — a inferência É o status atual,
    // então uma regressão realmente apaga a única evidência que havia.
    const statusEfetivo = statusEfetivoParaFunil(statusAtual, seq?.eventos);
    if (!etapaAindaValida(deStatus, statusEfetivo)) continue;
    if (statusComprovaEtapa(statusAtual, deStatus)) {
      resultado.push({ contato: c, comprovado: false, data: null });
    }
  }
  return resultado;
}

/**
 * "Quantos contatos JÁ alcançaram `deStatus`, com evidência real ou inferida"
 * (histórico acumulado, sem data) — SEGUNDA CORREÇÃO DE SEMÂNTICA (auditoria
 * de reconciliação LinkedIn, 2026-09-04; substitui a descrição da auditoria
 * de 2026-09-02, que tornou esta função "estoque atual válido" e é a que
 * mudou agora). Achado real que motivou a correção: 16 contatos com evento
 * REAL de "Conectado" no histórico — confirmados como efetivamente
 * conectados pela lista externa de conexões do LinkedIn fornecida pelo
 * usuário — estavam sendo excluídos daqui só porque o status atual tinha
 * regredido depois (ex.: voltou para "Convite enviado"). Isso apagava um
 * FATO histórico verdadeiro para responder uma pergunta sobre o AGORA — a
 * pergunta errada para uma métrica de "alguma vez".
 *
 * Comportamento atual (ver `filtrarContatosQueAlcancaramEtapa` para o
 * código): Nível A/B (evento real em `seq.eventos`) SEMPRE conta — nunca
 * apagado por regressão posterior do status atual, nem por "Perdido"
 * posterior. Nível C (sem evento real, só o status ATUAL infere
 * deterministicamente via ESTAGIOS_GARANTIDOS) continua usando
 * `etapaAindaValida`: aí não há fato histórico para preservar — a inferência
 * É o status atual, então uma regressão realmente apaga a única evidência
 * que havia.
 *
 * CORREÇÕES OPERACIONAIS EXPLÍCITAS continuam respeitadas: uma transição
 * marcada com `anula_transicao_id` (engano corrigido, Caso 1) já é removida
 * de `seq.eventos` por `resolverTransicoesEfetivas` (`agruparHistoricoPorContato`)
 * antes de chegar aqui — nunca é tratada como evento real. Sem essa marcação
 * explícita (todo dado hoje, migration da correção ainda não aplicada — ver
 * `CORRECAO_TRANSICAO_STATUS_DISPONIVEL`), o CRM não consegue distinguir uma
 * correção de uma reversão comercial legítima — e a decisão desta auditoria é
 * favorecer NUNCA perder um fato histórico real em vez de arriscar excluir
 * uma conexão genuína (mesmo princípio que `calcularConversaoEtapa`/
 * `filtrarContatosQueAlcancaramEtapaNoPeriodo`, a engine de coorte DATADA, já
 * aplicavam: "nunca 'desfeito' por uma edição posterior sem evidência de
 * correção" — agora unificado também no acumulado). `identificarReversoesDeEtapa`
 * continua existindo para tornar essa população VISÍVEL para revisão
 * operacional — não é mais "quem foi excluído do KPI", e sim "quem tem uma
 * discrepância entre pico histórico e status atual, vale revisar".
 *
 * Cobre também o gap descrito na Seção 18 da auditoria de 2026-08-22:
 * centenas de contatos comprovadamente avançados sem uma linha de histórico
 * específica para a transição, subcontando a origem real de pares como
 * "Convite enviado → Conectado" quando só se usa `calcularConversaoEtapa`
 * (coorte DATADA por evento — pergunta diferente desta). Nunca atribui data —
 * ver ESTAGIOS_GARANTIDOS acima para os limites exatos da inferência. Delega
 * para `filtrarContatosQueAlcancaramEtapa` — nunca uma segunda régua.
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

export type ReversaoEtapa<T> = {
  contato: T;
  /** Maior status oficial alcançado por um evento REAL (Nível A/B) na sequência — nunca inferido. */
  picoComprovado: string;
  /** Data do evento real que comprova o pico. */
  dataPico: string;
  /** Status ATUAL do contato (bruto, como gravado) — mais baixo que o pico e não terminal. */
  statusAtual: string;
};

/**
 * TRANSPARÊNCIA sobre a limitação estrutural documentada em
 * `calcularOrigemAcumuladaEtapa`/`etapaAindaValida` (auditoria de
 * 2026-09-02): o CRM não tem NENHUMA evidência para distinguir uma correção
 * de erro de uma reabertura comercial legítima ou de ruído de detecção
 * automática — os três usam o mesmo formulário de edição livre de status e
 * geram a mesma forma de linha em `historico_transicoes_status` (achado real
 * ao inspecionar dados reais nesta auditoria: a maioria das regressões
 * encontradas são oscilações da extensão do LinkedIn em segundos/minutos —
 * "Não conectado"→"Em agendamento"→"Não conectado" repetidas vezes na mesma
 * hora — não correções humanas deliberadas).
 *
 * Esta função NUNCA tenta adivinhar qual das três aconteceu — ela só torna
 * VISÍVEL, para revisão humana, exatamente a população que
 * `calcularOrigemAcumuladaEtapa` (estoque
 * acumulado — nunca as métricas de coorte datada, que não usam mais este
 * gate) excluem hoje por causa de uma regressão de status: quem tem um
 * evento REAL comprovando uma etapa mais avançada, mas cujo status atual
 * regrediu depois (e não é terminal — "Perdido"/"Ganho" nunca contam como
 * regressão, mesma exceção de `etapaAindaValida`). "Explicitar a limitação e
 * o impacto nos indicadores" (pedido explícito da auditoria) em vez de
 * escondê-la atrás de uma inferência silenciosa.
 */
export function identificarReversoesDeEtapa<T extends ContatoParaAbordagemBI>(
  contatos: readonly T[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
): ReversaoEtapa<T>[] {
  const resultado: ReversaoEtapa<T>[] = [];
  for (const c of contatos) {
    const seq = sequenciasPorContato.get(c.id);
    if (!seq || seq.eventos.length === 0) continue;
    let pico: { status: string; data: string } | null = null;
    let picoRank = -Infinity;
    for (const e of seq.eventos) {
      const oficial = normalizarStatusAbordagem(e.status);
      const rank = rankEtapa(oficial);
      if (rank > picoRank) {
        picoRank = rank;
        pico = { status: oficial, data: e.data };
      }
    }
    if (!pico) continue;
    const statusEfetivo = statusEfetivoParaFunil(seq.statusAtual, seq.eventos);
    if (!etapaAindaValida(pico.status, statusEfetivo)) {
      resultado.push({
        contato: c,
        picoComprovado: pico.status,
        dataPico: pico.data,
        statusAtual: seq.statusAtual,
      });
    }
  }
  return resultado;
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
 * CAUSA-RAIZ corrigida na auditoria de 2026-09-02 (Seção 1/3 do pedido —
 * "estado atual ≠ evento ocorrido no período"): uma coorte DATADA
 * ("quantos entraram em `deStatus` dentro de [desde,ate]") é uma pergunta
 * sobre um FATO HISTÓRICO — ou o evento real aconteceu naquela data, ou não
 * aconteceu. Isso nunca pode depender do status ATUAL do contato, que é uma
 * pergunta completamente diferente ("isso ainda é verdade hoje?"). Até esta
 * correção, `filtrarContatosQueAlcancaramEtapaNoPeriodo` delegava para
 * `filtrarContatosQueAlcancaramEtapa` (que aplica `etapaAindaValida` —
 * pensada para ESTOQUE atual) ANTES de filtrar por data — então um contato
 * cujo status regrediu depois (por QUALQUER motivo: correção de erro,
 * reabertura legítima, ou simplesmente uma leitura ruidosa da extensão do
 * LinkedIn — o CRM não tem hoje nenhuma evidência estrutural para distinguir
 * os três, ver identificarReversoesDeEtapa) tinha o evento REAL e DATADO
 * apagado de QUALQUER contagem por período, mesmo quando esse evento
 * aconteceu genuinamente dentro da janela pedida. Isso é exatamente
 * "apagar um acontecimento comercial legítimo" — nunca aceitável.
 *
 * Esta função agora responde à pergunta datada de forma pura, direto sobre
 * `seq.eventos` (Nível A/B, nunca inferência) — sem NENHUM filtro de
 * validade atual. `calcularOrigemAcumuladaEtapa`/estoque acumulado continua
 * usando `filtrarContatosQueAlcancaramEtapa` (com o gate) — as duas perguntas
 * (fato histórico vs. estoque hoje) agora têm, cada uma, exatamente UMA
 * implementação, nunca confundidas entre si.
 */
/**
 * A transição IMEDIATAMENTE seguinte a uma entrada em `deStatus` desfaz essa
 * entrada específica? (auditoria de 2026-09-03 — Seção "Entrou em
 * agendamento"). Pergunta LOCAL (só o próximo evento real após ESTA entrada),
 * nunca global (nunca o status atual/final do contato — essa é a pergunta
 * diferente já respondida por `etapaAindaValida`, usada para ESTOQUE atual em
 * `filtrarContatosQueAlcancaramEtapa`). "Perdido" nunca é regressão — é
 * desfecho normal depois de qualquer etapa (mesmo tratamento de
 * `statusEfetivoParaFunil`/`ultimoEstagioAntesDoEncerramento`). Um literal não
 * reconhecido (legado ambíguo, ex.: "Em conversa"/"Respondeu") também nunca é
 * tratado como regressão — mesmo princípio do cabeçalho desta seção: sem
 * certeza de qual rank comparar, confia no histórico real em vez de apagar
 * uma entrada comprovada.
 */
function transicaoAposEntradaEhRegressao(deStatus: string, statusSeguinte: string): boolean {
  const normalizado = normalizarStatusAbordagem(statusSeguinte);
  if (normalizado === "Perdido") return false;
  if (!isStatusAbordagemReconhecido(normalizado)) return false;
  return rankEtapa(normalizado) < rankEtapa(normalizarStatusAbordagem(deStatus));
}

/**
 * A entrada em `deStatus` no índice `indiceEntrada` de `eventos` "vingou"?
 * Válida quando o contato permaneceu ali (nenhum evento seguinte) OU a
 * transição seguinte não é uma regressão (ver transicaoAposEntradaEhRegressao)
 * — inválida quando a trajetória mostra regressão IMEDIATA logo depois desta
 * entrada específica (ex.: "Em agendamento" -> "Em nutrição"/"Conectado"/
 * "Convite enviado"/"Não conectado").
 */
function entradaEmEtapaEhValida(
  eventos: readonly { status: string; data: string }[],
  indiceEntrada: number,
  deStatus: string,
): boolean {
  const proximo = eventos[indiceEntrada + 1];
  if (!proximo) return true;
  return !transicaoAposEntradaEhRegressao(deStatus, proximo.status);
}

/**
 * Correção de 2026-09-03 sobre a base de 2026-09-02 (ver comentário de
 * `filtrarContatosQueAlcancaramEtapaNoPeriodo` acima): a base continua certa
 * — uma entrada real e datada dentro do período nunca pode ser apagada só
 * porque o status ATUAL do contato mudou depois, por qualquer motivo alheio a
 * essa entrada específica. O que faltava é mais preciso: quando existem VÁRIAS
 * entradas em `deStatus` (o contato entrou, saiu, voltou a entrar), cada
 * entrada precisa ser avaliada pela sua PRÓPRIA transição seguinte — uma
 * entrada seguida de regressão imediata (ex.: "Em agendamento" ->
 * "Em nutrição" no dia seguinte) nunca deveria ter contado como uma entrada
 * que "pegou", mesmo sendo um fato histórico real. Usa a PRIMEIRA entrada
 * VÁLIDA dentro do período (nunca a primeira entrada sem checar, nem a
 * última) — se todas as entradas do período foram desfeitas imediatamente, o
 * contato não entrou validamente em `deStatus` naquele período.
 */
function filtrarContatosComEventoRealNoPeriodo<T extends ContatoParaAbordagemBI>(
  contatos: readonly T[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  deStatus: string,
  desde: Date,
  ate: Date,
): ContatoComOrigemEtapa<T>[] {
  const resultado: ContatoComOrigemEtapa<T>[] = [];
  for (const c of contatos) {
    const seq = sequenciasPorContato.get(c.id);
    if (!seq) continue;
    for (let i = 0; i < seq.eventos.length; i++) {
      const evento = seq.eventos[i];
      if (!statusComprovaEtapa(evento.status, deStatus)) continue;
      // Data não confiável (correção de reconciliação — ver
      // ORIGENS_SEM_DATA_CONFIAVEL) nunca atribui o evento a NENHUM período
      // específico: o fato aconteceu (conta em totalSnapshot/"Todo o
      // período" via filtrarContatosQueAlcancaramEtapa), mas não temos uma
      // data real para saber SE caiu dentro da janela pedida — mesmo
      // princípio de "nunca inventar uma data" já aplicado à inferência
      // Nível C.
      if (evento.dataConfiavel === false) continue;
      const d = new Date(evento.data);
      if (d < desde || d > ate) continue;
      if (!entradaEmEtapaEhValida(seq.eventos, i, deStatus)) continue;
      resultado.push({ contato: c, comprovado: true, data: evento.data });
      break;
    }
  }
  return resultado;
}

/**
 * Versão que devolve os CONTATOS de verdade (não só a contagem) de quem
 * alcançou `deStatus` DENTRO do período — fonte única para o drill-down por
 * trás dos cards "Em nutrição"/"Em agendamento"/"Em proposta"/"Novas
 * conexões" nunca divergir do número do card. "Contatos perdidos" NÃO usa
 * mais esta função diretamente (ver filtrarContatosPerdidosAtuais[NoPeriodo]
 * abaixo — "Perdido" é estoque atual, não coorte "já alcançou alguma vez").
 * `calcularEntradasEtapaNoPeriodo` delega para esta função — nunca duas
 * réguas para a mesma pergunta. Delega para `filtrarContatosComEventoRealNoPeriodo`
 * (fato histórico puro, sem gate de validade atual — ver comentário ali).
 */
export function filtrarContatosQueAlcancaramEtapaNoPeriodo<T extends ContatoParaAbordagemBI>(
  contatos: readonly T[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  deStatus: string,
  desde: Date,
  ate: Date,
): ContatoComOrigemEtapa<T>[] {
  return filtrarContatosComEventoRealNoPeriodo(
    contatos,
    sequenciasPorContato,
    deStatus,
    desde,
    ate,
  );
}

// ---------------------------------------------------------------------------
// "Contatos perdidos" (card + /estagio-funil?etapa=Perdido) — achado real
// (esta auditoria): a régua acima (`filtrarContatosQueAlcancaramEtapa`) é
// deliberadamente uma coorte "JÁ ALCANÇOU `deStatus` alguma vez" — para
// "Perdido" isso inclui quem foi perdido e DEPOIS reativado para "Em
// nutrição"/"Conectado"/"Não conectado"/etc (a exceção documentada em
// `etapaAindaValida`/`statusEfetivoParaFunil`: perder não desfaz passagens
// anteriores, e "Perdido" nunca é invalidado por reversão — correto para
// COORTE histórica de perdas, ex. `/perdidos-apos-agendamento`, que quer
// exatamente "chegou a X e foi perdido depois, mesmo se reativado").
//
// Mas "Contatos perdidos" (o card e sua página) sempre foi documentado/
// exibido como ESTOQUE ATUAL ("Contatos com status 'Perdido' HOJE" — texto
// do próprio card) — nunca "já foi perdido alguma vez". As duas perguntas
// são diferentes; nunca devem compartilhar a mesma lista.
//
// Fix: reaproveita `filtrarContatosQueAlcancaramEtapa[NoPeriodo]` só para
// achar comprovado/data da perda (nunca uma segunda régua de comprovação),
// e adiciona o filtro que faltava — status ATUAL ainda é "Perdido" — por
// cima. Um contato com status atual "Perdido" SEMPRE aparece em
// `filtrarContatosQueAlcancaramEtapa(..., "Perdido")` (comprovado por evento
// real ou, na ausência dele, pelo match exato do próprio status atual —
// `statusComprovaEtapa`), então o filtro abaixo nunca perde ninguém: o
// resultado é exatamente `contarTotalPerdidosUnicos` (mesma contagem), só
// que com a data da perda quando conhecida.
// ---------------------------------------------------------------------------

/** Estoque atual de "Perdido" — ver comentário acima. Nunca confundir com `filtrarContatosQueAlcancaramEtapa(..., "Perdido")` (coorte "já foi", usada por métricas históricas como /perdidos-apos-agendamento). */
export function filtrarContatosPerdidosAtuais<T extends ContatoParaAbordagemBI>(
  contatos: readonly T[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
): ContatoComOrigemEtapa<T>[] {
  return filtrarContatosQueAlcancaramEtapa(contatos, sequenciasPorContato, "Perdido").filter(
    (item) => item.contato.status === "Perdido",
  );
}

/** Versão DATADA de `filtrarContatosPerdidosAtuais` — estoque atual cuja perda (data real, comprovada) caiu dentro do período. */
export function filtrarContatosPerdidosAtuaisNoPeriodo<T extends ContatoParaAbordagemBI>(
  contatos: readonly T[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  desde: Date,
  ate: Date,
): ContatoComOrigemEtapa<T>[] {
  return filtrarContatosQueAlcancaramEtapaNoPeriodo(
    contatos,
    sequenciasPorContato,
    "Perdido",
    desde,
    ate,
  ).filter((item) => item.contato.status === "Perdido");
}

/**
 * Equivalente a `calcularEntradasEtapaNoPeriodo`, mas para o ESTOQUE ATUAL de
 * "Perdido" — fonte única do card "Contatos perdidos" (Funil & Conversão) e
 * do drill-down `/estagio-funil?etapa=Perdido`, nunca divergem entre si.
 */
export function calcularPerdidosAtuais(
  contatos: readonly ContatoParaAbordagemBI[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  desde: Date,
  ate: Date,
): ResultadoEtapaNoPeriodo {
  const lista = filtrarContatosPerdidosAtuais(contatos, sequenciasPorContato);
  const semDataConhecida = lista.filter((item) => !item.comprovado || !item.data).length;
  return {
    noPeriodo: filtrarContatosPerdidosAtuaisNoPeriodo(contatos, sequenciasPorContato, desde, ate)
      .length,
    totalSnapshot: lista.length,
    semDataConhecida,
  };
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

// ---------------------------------------------------------------------------
// Cobertura de histórico — auditoria de Indicadores Comerciais (2026-08-31):
// NUNCA um limiar binário "histórico suficiente/insuficiente" (não existe
// decisão de produto para isso) — só o NÚMERO OBSERVADO de contatos com pelo
// menos 1 linha real em `historico_transicoes_status`, para a UI declarar a
// amostra ("baseado em 653 de 4159 contatos com histórico") em vez de
// esconder ou aprovar silenciosamente um cálculo sobre uma fração pequena da
// base. Quem decide o que fazer com esse número é a tela, nunca esta função.
// ---------------------------------------------------------------------------
export type CoberturaHistorico = {
  /** Contatos (do array recebido) com pelo menos 1 evento real em `sequenciasPorContato`. */
  comHistorico: number;
  /** Total de contatos considerados — mesmo array recebido, nunca a base inteira do CRM se um subconjunto foi passado. */
  total: number;
};

export function calcularCoberturaHistorico(
  contatos: readonly { id: string }[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
): CoberturaHistorico {
  let comHistorico = 0;
  for (const c of contatos) {
    if ((sequenciasPorContato.get(c.id)?.eventos.length ?? 0) > 0) comHistorico++;
  }
  return { comHistorico, total: contatos.length };
}

// ---------------------------------------------------------------------------
// ESTOQUE atual por status — reconstrução de Indicadores Comerciais
// (2026-09-01): causa-raiz do card "Onde os contatos estão hoje" mostrar
// números que não fecham com o total da base (ex.: "Não conectado: 4107,
// Convite enviado: 1128, Conectado: 523..." somando muito mais que os 4159
// contatos reais). A tela usava `calcularOrigemAcumuladaEtapa` — que é
// DELIBERADAMENTE uma coorte "já passou por esta etapa alguma vez"
// (comprovado + inferido Nível C), correta para o funil acumulado de
// Performance, mas SEMANTICAMENTE ERRADA para "onde está HOJE": um contato
// "Em nutrição" também soma em "Convite enviado" e "Conectado" ali, porque de
// fato passou pelos três — as três categorias não são mutuamente exclusivas.
//
// `contarContatosPorStatusAtual` é a única fonte correta para "estoque atual
// por etapa": usa EXCLUSIVAMENTE `normalizarStatusAbordagem(c.status)` (nunca
// o literal bruto direto — um status legado não reconhecido, ex. "Respondeu",
// cairia fora de qualquer balde e quebraria a soma) para bucketizar cada
// contato em EXATAMENTE um dos 9 status oficiais. Por construção, a soma dos
// valores do Map sempre bate com `contatos.length` — é a mesma normalização
// que TODO o resto do CRM já usa para decidir "qual é o status oficial deste
// contato" (nunca uma segunda régua de status).
// ---------------------------------------------------------------------------
export function contarContatosPorStatusAtual(
  contatos: readonly { status: string }[],
): Map<string, number> {
  const contagem = new Map<string, number>(STATUS_ABORDAGEM_OFICIAIS.map((s) => [s, 0]));
  for (const c of contatos) {
    const statusOficial = normalizarStatusAbordagem(c.status);
    contagem.set(statusOficial, (contagem.get(statusOficial) ?? 0) + 1);
  }
  return contagem;
}

// ---------------------------------------------------------------------------
// Tempo entre etapas (mediana) — reconstrução de Indicadores Comerciais
// (2026-09-01), Performance Comercial > Velocidade. Usa EXCLUSIVAMENTE pares
// de eventos REAIS e datados da mesma sequência (Nível A/B — `seq.eventos`
// nunca contém inferência, ver agruparHistoricoPorContato) — nunca uma data
// reconstruída a partir do status atual. Dias corridos (não úteis): mede
// tempo de calendário decorrido entre dois eventos reais, uma pergunta
// diferente de "atraso vs. prazo da cadência" (essa já é diasUteisAlemDoPrazo
// em calcularResolucoesCadencia, que continua sendo a fonte certa para
// aquela pergunta específica).
// ---------------------------------------------------------------------------
export type TempoEntreEtapas = {
  /** Contatos cuja sequência tem AMBOS os eventos reais, no par certo (de antes de para). */
  amostra: number;
  /** Mediana em dias corridos; `null` quando `amostra` é 0 — nunca 0 fingindo "instantâneo". */
  medianaDias: number | null;
};

/**
 * Mediana de dias corridos entre a PRIMEIRA passagem real por `deStatus` e a
 * PRIMEIRA passagem real por `paraStatus` que aconteceu depois dela, por
 * contato — usada tanto para "tempo por etapa" (pares adjacentes de
 * PARES_FUNIL_CONTATO) quanto para métricas de mais de uma etapa ("tempo até
 * agendamento", "ciclo comercial até Ganho"): a MESMA função, nunca uma
 * segunda régua por métrica.
 */
export function calcularMedianaDiasEntreEventos(
  sequencias: readonly SequenciaContato[],
  deStatus: string,
  paraStatus: string,
  periodo?: PeriodoFiltro,
): TempoEntreEtapas {
  const dias: number[] = [];
  for (const seq of sequencias) {
    const entrada = seq.eventos.find((e) => e.status === deStatus);
    if (!entrada) continue;
    const dataEntrada = new Date(entrada.data).getTime();
    if (periodo && (dataEntrada < periodo.desde.getTime() || dataEntrada > periodo.ate.getTime()))
      continue;
    const saida = seq.eventos.find(
      (e) => e.status === paraStatus && new Date(e.data).getTime() >= dataEntrada,
    );
    if (!saida) continue;
    dias.push(Math.round((new Date(saida.data).getTime() - dataEntrada) / 86_400_000));
  }
  dias.sort((a, b) => a - b);
  const n = dias.length;
  const medianaDias =
    n === 0 ? null : n % 2 === 1 ? dias[(n - 1) / 2] : (dias[n / 2 - 1] + dias[n / 2]) / 2;
  return { amostra: n, medianaDias };
}

// ---------------------------------------------------------------------------
// Evolução temporal de entradas em etapa — Performance Comercial > Evolução
// (2026-09-01). Delega para `filtrarContatosQueAlcancaramEtapaNoPeriodo`
// (mesma régua exata dos cards "Convites enviados"/"Convites aceitos"/"Em nutrição"
// etc. — nunca uma segunda contagem): só bucketiza por semana/mês a mesma
// lista que já alimenta os KPIs, então a soma dos pontos da série sempre bate
// com o KPI agregado do mesmo período. Só eventos REAIS e datados entram
// (Nível A/B) — nunca reconstrói um ponto passado a partir do status atual
// (Seção 15: não inventar histórico).
// ---------------------------------------------------------------------------
export type PontoEvolucaoEtapa = { periodo: string; total: number };

export function calcularEvolucaoEntradasEtapa(
  contatos: readonly ContatoParaAbordagemBI[],
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>,
  deStatus: string,
  desde: Date,
  ate: Date,
  granularidade: "semana" | "mes",
): PontoEvolucaoEtapa[] {
  const itens = filtrarContatosQueAlcancaramEtapaNoPeriodo(
    contatos,
    sequenciasPorContato,
    deStatus,
    desde,
    ate,
  );
  const porPeriodo = new Map<string, number>();
  for (const item of itens) {
    if (!item.data) continue;
    const data = new Date(item.data);
    const chave = granularidade === "mes" ? chaveMesLocal(data) : chaveSemanaLocal(data);
    porPeriodo.set(chave, (porPeriodo.get(chave) ?? 0) + 1);
  }
  return Array.from(porPeriodo.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([periodo, total]) => ({ periodo, total }));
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
