// ---------------------------------------------------------------------------
// Regra "Verificações sem aceite" — conta somente quando o usuário confirma
// EXPLICITAMENTE que ainda não teve retorno (nunca por reagendamento, correção
// de data, abertura de tela, edição, cancelamento, exclusão, mudança de
// responsável, clique duplo ou retry — nenhum desses caminhos deve chamar
// `registrarVerificacaoAceite`).
//
// Depende de `contatos.verificacoes_convite` (int, default 0) — coluna APLICADA
// no banco em 2026-07-15 (migration
// 20260715130000_verificacoes_aceite_convite.sql; VERIFICACOES_ACEITE_DISPONIVEL
// = true em schemaFlags.ts). Esta lógica continua pura — nenhuma função deste
// arquivo toca Supabase.
//
// GENERALIZADA na reestruturação de ponta a ponta da régua comercial
// (2026-08-08) para também cobrir "Em agendamento"/"Apresentação enviada"
// (cadência 7+7 — ver DIAS_CADENCIA_AGENDAMENTO em atividades.ts), reusando a
// MESMA coluna/contador de "Convite enviado" (família convite) em vez de criar
// uma coluna nova.
//
// REGRA COMERCIAL DEFINITIVA da família CONVITE (redefinida em 2026-08-14,
// pedido explícito do usuário cobrindo CRM + extensão de ponta a ponta —
// supersede a rodada de 2026-08-11, que tinha introduzido uma 3ª verificação
// só para esta família; volta ao teto único de 2 já usado pela família
// agendamento, e que já era a única leitura consistente com os comentários
// de atividades.ts/useAtividadesData.ts, nunca atualizados quando a rodada de
// 2026-08-11 introduziu a 3ª verificação — divergência interna encontrada e
// corrigida nesta tarefa):
//   Convite enviado → 1ª verificação (+2 dias, agendada na entrada do status)
//                    → sem aceite: reagendar +7 dias (2ª e ÚLTIMA verificação)
//                    → sem aceite: ENCERRA — move para "Verificações sem
//                      aceite" (nunca uma 3ª)
// A família AGENDAMENTO ("Em agendamento"/"Apresentação enviada", esta última
// legada desde 2026-08-11 — ver situacao.ts) sempre teve exatamente esta
// mesma forma (teto 2, sempre +7) — as duas famílias voltam a ter o MESMO
// teto (MAX_VERIFICACOES_ACEITE_CONVITE = MAX_VERIFICACOES_ACEITE_AGENDAMENTO
// = 2), mantidas como constantes PRÓPRIAS (nunca uma só, fixa) para as duas
// poderem voltar a divergir no futuro sem procurar todo lugar que hoje
// assume o mesmo número. Reaproveitam a MESMA coluna — seguro porque um
// contato só pertence a UM status por vez, e toda função abaixo decide o
// teto/intervalo a partir do status atual (nunca de um número fixo isolado).
// ---------------------------------------------------------------------------

import {
  DIAS_2A_VERIFICACAO_ACEITE,
  DIAS_CADENCIA_AGENDAMENTO,
  somarDias,
  hojeISO,
  getTipoAtividadeContato,
  isFollowupHoje,
  isFollowupVencido,
  diasDeAtraso,
  type ContatoParaAtividade,
} from "./atividades";
import { normalizarStatusAbordagem, STATUS_ABORDAGEM_OFICIAIS } from "./situacao";
import { PRIORIDADE_CONTATO } from "./constants";

/**
 * Família "cadência de agendamento" — mesmo intervalo (7 dias) em todo ciclo,
 * teto próprio (2), nunca alterada por nenhuma redefinição da família
 * convite. "Apresentação enviada" é legada (status oficial só até 2026-08-11
 * — ver situacao.ts) mas continua elegível: um contato existente nesse
 * literal não pode perder a régua de verificação que já tinha.
 */
const FAMILIA_AGENDAMENTO = ["Em agendamento", "Apresentação enviada"];

/** Teto de verificações da família CONVITE ("Convite enviado"/"Não aceitou") — 2 desde 2026-08-14: 1ª +2 dias (auto), 2ª (e última) +7 dias, depois encerra. */
export const MAX_VERIFICACOES_ACEITE_CONVITE = 2;

/** Teto da família AGENDAMENTO ("Em agendamento"/"Apresentação enviada") — 2, sempre +7 dias por ciclo. */
export const MAX_VERIFICACOES_ACEITE_AGENDAMENTO = 2;

/** Teto de verificações aplicável ao status atual — nunca um número fixo isolado, sempre derivado da família do status. */
export function getMaxVerificacoesAceite(status: string): number {
  return FAMILIA_AGENDAMENTO.includes(status)
    ? MAX_VERIFICACOES_ACEITE_AGENDAMENTO
    : MAX_VERIFICACOES_ACEITE_CONVITE;
}

/**
 * Status em que faz sentido confirmar "ainda sem retorno" — duas famílias:
 * ACEITE DE CONVITE ("Convite enviado", "Não aceitou" legado) e CADÊNCIA DE
 * AGENDAMENTO ("Em agendamento", "Apresentação enviada" — legada desde
 * 2026-08-11). Os status de mensagem passiva ("Em nutrição" e os legados
 * fundidos nela) nunca contam verificação — não têm cadência automática para
 * encerrar.
 */
export const STATUS_ELEGIVEIS_VERIFICACAO_ACEITE = [
  "Convite enviado",
  "Não aceitou",
  "Em agendamento",
  "Apresentação enviada",
];

/** true quando o status atual do contato é elegível para a ação explícita "ainda sem retorno". */
export function podeRegistrarVerificacaoAceite(status: string): boolean {
  return STATUS_ELEGIVEIS_VERIFICACAO_ACEITE.includes(status);
}

/**
 * REGRA CENTRAL ÚNICA de "existe uma etapa de verificação devida AGORA"
 * (auditoria de 2026-09-03) — decide isto e SÓ isto: status elegível (das
 * duas famílias), ainda não esgotou o teto, e a data de `proximo_followup` já
 * chegou (hoje ou vencida). Nunca olha `verificacao_convite_em` nem quantas
 * vezes o botão foi clicado — cliques repetidos no mesmo dia devolvem o MESMO
 * resultado (idempotente por construção, nunca por contagem de clique).
 *
 * Todo lugar que decide "posso consumir uma etapa agora" (botão manual do CRM,
 * botão manual da extensão, e o gate da observação automática de
 * relacionamento da extensão) precisa passar por AQUI — nunca reimplementar a
 * comparação de data isoladamente. Antes desta função, o botão manual da
 * extensão ("Ainda não aceitou"/"Ainda sem confirmação") não checava data
 * nenhuma (só status + teto), permitindo consumir uma etapa antes da hora só
 * por clicar cedo — bug real corrigido nesta auditoria (ver
 * `verificacaoAceiteDevidaExt`/uso em content.js, LinkedIn Profile Extension).
 */
export function verificacaoAceiteDevida(
  contato: {
    status: string;
    verificacoes_convite?: number | null;
    proximo_followup?: string | null;
  },
  hoje: string = hojeISO(),
): boolean {
  if (!podeRegistrarVerificacaoAceite(contato.status)) return false;
  if (estaNaCategoriaEspecialVerificacao(contato.verificacoes_convite ?? 0, contato.status))
    return false;
  if (!contato.proximo_followup) return false;
  return String(contato.proximo_followup).slice(0, 10) <= hoje;
}

/**
 * Rótulo da ação explícita de verificação, adaptado à família do status atual
 * — o texto do botão "Ainda não aceitou" nunca fez sentido para "Em
 * agendamento"/"Apresentação enviada" (não é sobre aceite de convite). `null`
 * quando o status não é elegível (mesmo universo de podeRegistrarVerificacaoAceite).
 */
export function getRotuloVerificacaoAceite(status: string): string | null {
  if (status === "Convite enviado" || status === "Não aceitou") return "Ainda não aceitou";
  if (status === "Em agendamento") return "Ainda sem confirmação";
  if (status === "Apresentação enviada") return "Ainda sem resposta";
  return null;
}

/**
 * Quantos dias a próxima verificação (se houver) fica no futuro — nunca do
 * texto/status sozinho (a etapa real é o contador persistido, não o rótulo).
 * Com MAX=2 nas duas famílias, só existe UM ponto de reagendamento possível
 * (`contagemAtual` 0, completando a 1ª verificação e agendando a 2ª/última) —
 * a 2ª (`contagemAtual` 1 = MAX-1) não chama esta função porque
 * `registrarVerificacaoAceite` já devolve `exigeNovaData: false` nesse ponto.
 * Família convite: sempre +7 dias (DIAS_2A_VERIFICACAO_ACEITE — a 1ª
 * verificação em si já foi agendada com DIAS_1A_VERIFICACAO_ACEITE na
 * ENTRADA do status "Convite enviado", ver calcularProximoFollowupPorStatus
 * em atividades.ts; esta função só decide o reagendamento APÓS a 1ª
 * confirmação explícita de "ainda sem retorno"). Família agendamento: sempre
 * +7, nos dois ciclos. `contagemAtual` recebido por compatibilidade de
 * assinatura (uso futuro caso uma família volte a ter mais de um intervalo).
 */
export function getIntervaloProximaVerificacaoAceite(
  status: string,
  contagemAtual: number,
): number {
  return FAMILIA_AGENDAMENTO.includes(status)
    ? DIAS_CADENCIA_AGENDAMENTO
    : DIAS_2A_VERIFICACAO_ACEITE;
}

export type ResultadoVerificacaoAceite = {
  /** Nova contagem (0 até o teto da família — ver getMaxVerificacoesAceite), nunca ultrapassa o teto. */
  novaContagem: number;
  /** true enquanto ainda existir verificação seguinte — o fluxo exige escolher a nova data antes de confirmar. */
  exigeNovaData: boolean;
  /** true ao atingir o teto da família — o contato sai da lista/contagem normal de atrasadas. */
  moverParaCategoriaEspecial: boolean;
};

/**
 * Decide o efeito de UMA confirmação explícita de "Ainda não aceitou"/"Ainda
 * sem confirmação"/"Ainda sem resposta", a partir da contagem atual E do
 * status (decide o teto da família — ver getMaxVerificacoesAceite).
 * Idempotente por construção: chamar de novo já no limite devolve o limite de
 * novo (nunca incrementa além) — chamar duas vezes seguidas (clique duplo/
 * retry) só é seguro se quem chama também descartar a segunda chamada
 * enquanto a primeira está em voo (mesma disciplina de `state.busy`/
 * `isPending` já usada em todo o resto do CRM); esta função em si nunca lança
 * nem produz um valor inválido.
 */
export function registrarVerificacaoAceite(
  contagemAtual: number,
  status: string,
): ResultadoVerificacaoAceite {
  const max = getMaxVerificacoesAceite(status);
  const atual = Math.max(0, Math.min(Math.trunc(contagemAtual) || 0, max));
  if (atual >= max) {
    return { novaContagem: max, exigeNovaData: false, moverParaCategoriaEspecial: true };
  }
  const nova = atual + 1;
  return {
    novaContagem: nova,
    exigeNovaData: nova < max,
    moverParaCategoriaEspecial: nova >= max,
  };
}

/** true quando o contato pertence à categoria especial "Verificações sem aceite" — sai da lista/contagem normal de atrasadas, do badge, do Dashboard e de notificações normais. Depende do status (decide o teto da família), nunca só do número. */
export function estaNaCategoriaEspecialVerificacao(contagemAtual: number, status: string): boolean {
  return contagemAtual >= getMaxVerificacoesAceite(status);
}

/**
 * Reativa o acompanhamento normal — usado tanto por "Convite aceito" (o
 * contato respondeu, sai da categoria especial preservando o histórico de
 * transições de status já registrado) quanto por "Reativar acompanhamento"
 * (decisão manual de voltar a tentar do zero). Sempre volta a contagem a 0 —
 * nunca decrementa parcialmente.
 */
export function reiniciarVerificacaoAceite(): number {
  return 0;
}

/**
 * Patch exato que uma confirmação de "Ainda não aceitou" envia ao Supabase.
 *
 * Estava embutido na mutation de useAtividadesData, onde só dava para verificar
 * lendo o código. Fora dali, o efeito da ação — quantas verificações, se a data
 * anda, se para de andar — passa a ser afirmável por teste, que é o único jeito
 * de revalidar essa regra sem escrever em contato real.
 *
 * Recebe `status` (não mais uma data já calculada) porque o intervalo da
 * PRÓXIMA verificação depende de QUANTAS já foram feitas, e isso só esta
 * função pode decidir corretamente — ver getIntervaloProximaVerificacaoAceite.
 * `agoraISO`/`hoje` entram por parâmetro para o teste ser determinístico; a
 * mutation passa `new Date().toISOString()`/o hojeISO() real.
 *
 * O que este patch NUNCA contém: `status`. Verificação de aceite não muda o
 * status do contato — quem estava em "Convite enviado" continua lá. Mexer no
 * status aqui misturaria duas decisões e faria a cadência pular etapa.
 */
export function montarPatchVerificacaoAceite(
  contagemAtual: number,
  status: string,
  agoraISO: string,
  hoje: string = hojeISO(),
): { resultado: ResultadoVerificacaoAceite; patch: Record<string, unknown> } {
  const resultado = registrarVerificacaoAceite(contagemAtual, status);
  const patch: Record<string, unknown> = {
    verificacoes_convite: resultado.novaContagem,
    verificacao_convite_em: agoraISO,
  };
  if (resultado.exigeNovaData) {
    // Ainda há verificação seguinte — agenda a próxima. NUNCA normaliza o
    // pouso para o próximo dia útil aqui (mesmo motivo documentado em
    // calcularProximoFollowupPorStatus, atividades.ts — auditoria de
    // 2026-08-30: a leitura já classifica corretamente um pouso de fim de
    // semana, e normalizar na escrita quebraria a sincronia de
    // scripts/cadenciaSync.ts com a extensão).
    patch.proximo_followup = somarDias(
      hoje,
      getIntervaloProximaVerificacaoAceite(status, contagemAtual),
    );
  } else {
    // Última do teto da família: `estaNaCategoriaEspecialVerificacao` já tira
    // o contato da lista/contagem normal de atrasadas independente da data,
    // mas até aqui a coluna em si ficava com o valor ANTIGO (às vezes já
    // vencido) — resíduo silencioso que sobrevivia à classificação e podia
    // vazar para qualquer consumidor que leia `proximo_followup` bruto sem
    // passar por essa classificação (BI, extensão, export). Zerar aqui de
    // propósito: nenhuma atividade futura/vencida residual, nunca uma data
    // nova inventada.
    patch.proximo_followup = null;
  }
  return { resultado, patch };
}

/**
 * Rótulo completo do botão de verificação — família + prazo real da PRÓXIMA
 * verificação, ou o encerramento quando esta é a última (nunca "+2"/"+7" na
 * última — a última nunca promete um prazo que não existe). Único texto que
 * a UI deve exibir para esta ação — nunca montar "Ainda não aceitou" e o
 * prazo em lugares separados.
 */
export function getRotuloVerificacaoAceiteComPrazo(status: string, contagemAtual: number): string {
  const base = getRotuloVerificacaoAceite(status) ?? "Ainda sem retorno";
  const resultado = registrarVerificacaoAceite(contagemAtual, status);
  if (resultado.exigeNovaData) {
    const dias = getIntervaloProximaVerificacaoAceite(status, contagemAtual);
    return `${base} — reagendar +${dias} dias`;
  }
  return `${base} — última verificação, encerra a cadência`;
}

// ---------------------------------------------------------------------------
// "Tem ação pendente de verdade" — combina getTipoAtividadeContato
// (atividades.ts, não sabe nada sobre verificações) com o teto de
// verificações (só este módulo sabe). Movidas de atividades.ts em
// 2026-08-14: aquele módulo não pode importar daqui (este arquivo já importa
// de atividades.ts — ciclo), e a régua "há ação pendente" agora depende dos
// dois lados.
//
// Bug real corrigido na mudança: a verificação de aceite NUNCA muda o status
// do contato (ver cabeçalho acima) — um contato já em "Verificações sem
// aceite" continua com status "Convite enviado"/"Em agendamento", que
// getTipoAtividadeContato isoladamente sempre trata como "tem ação
// pendente". Como a ÚLTIMA verificação de propósito NÃO reagenda
// `proximo_followup` (empurrar manteria o contato pendente para sempre — a
// razão de existir do teto), a data antiga que sobra ali reaparecia como
// "Hoje"/"Atrasado" em Contatos e na ficha da Empresa, exatamente a
// inconsistência que este módulo existe para eliminar.
// ---------------------------------------------------------------------------

/** Contato mínimo aceito por estas funções — mesmo tipo de atividades.ts, mais o contador de verificações. */
export type ContatoParaVerificacao = ContatoParaAtividade & {
  verificacoes_convite?: number | null;
};

/**
 * Contato tem uma ação comercial automática pendente — MESMA régua que
 * decide o que entra em /atividades (getTipoAtividadeContato), estendida
 * para também excluir quem já esgotou o teto de verificações da própria
 * família (estaNaCategoriaEspecialVerificacao). Fonte única para qualquer
 * tela decidir se um `proximo_followup` ainda representa pendência real —
 * nunca comparar a data isoladamente, nem checar só o status.
 */
export function contatoTemAcaoPendente(contato: ContatoParaVerificacao): boolean {
  if (estaNaCategoriaEspecialVerificacao(contato.verificacoes_convite ?? 0, contato.status))
    return false;
  return getTipoAtividadeContato(contato) !== null;
}

/** Contato tem ação pendente E o prazo é HOJE — ver contatoTemAcaoPendente. */
export function contatoTemFollowupHoje(contato: ContatoParaVerificacao): boolean {
  return contatoTemAcaoPendente(contato) && isFollowupHoje(contato);
}

/** Contato tem ação pendente E o prazo já VENCEU — ver contatoTemAcaoPendente. */
export function contatoTemFollowupVencido(contato: ContatoParaVerificacao): boolean {
  return contatoTemAcaoPendente(contato) && isFollowupVencido(contato);
}

/** Contatos com atividade prevista para hoje (exclui status sem atividade e "Verificações sem aceite"). */
export function getAtividadesDoDia<T extends ContatoParaVerificacao>(contatos: T[]): T[] {
  return contatos.filter(contatoTemFollowupHoje);
}

/** Contatos com atividade vencida (exclui status sem atividade e "Verificações sem aceite"). */
export function getAtividadesVencidas<T extends ContatoParaVerificacao>(contatos: T[]): T[] {
  return contatos.filter(contatoTemFollowupVencido);
}

// ---------------------------------------------------------------------------
// "Verificação de aceite de conexão" ≠ "Follow-up comercial" (regra de
// negócio obrigatória, auditoria de BI de 2026-08-14): a cadência de aceite
// (família convite/agendamento — ver getTipoAtividadeContato === "verificar_aceite")
// é prospecção/pré-relacionamento, NUNCA disciplina de relacionamento. Um
// atraso nessa cadência é "verificação de aceite vencida" — nunca "follow-up
// comercial vencido". `getAtividadesVencidas`/`getAtividadesDoDia` acima
// continuam existindo (uso geral, ex.: Dashboard/Central de Atividades que
// tratam qualquer pendência do mesmo jeito), mas o BI (Indicadores
// Comerciais) e qualquer métrica de "cumprimento de follow-up" precisam da
// distinção abaixo — nunca somar as duas categorias numa métrica só.
// ---------------------------------------------------------------------------

/** true quando a pendência do contato é de VERIFICAÇÃO DE ACEITE (família convite/agendamento) — nunca follow-up comercial. */
export function contatoEhVerificacaoAceite(contato: ContatoParaVerificacao): boolean {
  return getTipoAtividadeContato(contato) === "verificar_aceite";
}

/** Contato mínimo para o card de BI "Verificações sem aceite" — mesmo tipo de contatoEhVerificacaoAceite/estaNaCategoriaEspecialVerificacao, mais a data real da última verificação (nunca inventada — `verificacao_convite_em` só existe quando alguém de fato confirmou "ainda sem retorno", ver montarPatchVerificacaoAceite). */
type ContatoParaVerificacaoDatada = ContatoParaVerificacao & {
  verificacao_convite_em?: string | null;
};

export type ResultadoVerificacoesSemAceiteNoPeriodo = {
  /** Contatos na categoria especial cuja última verificação (data real, `verificacao_convite_em`) caiu dentro de [desde, ate]. */
  noPeriodo: number;
  /** Estoque atual da categoria especial, sem filtro de período (mesmo número de sempre) — nunca some quando o usuário volta para "Todo o período". */
  totalSnapshot: number;
  /** Na categoria especial, mas sem `verificacao_convite_em` conhecido (registro anterior à coluna, ou entrada por outro caminho) — nunca aparece em `noPeriodo` (não dá pra saber SE caiu no período), mas continua contando em `totalSnapshot`. */
  semDataConhecida: number;
};

/**
 * Versão DATADA do card de BI "Verificações sem aceite" (auditoria de
 * 2026-08-28: o card ignorava por completo o filtro temporal da página,
 * sempre mostrando o estoque atual da categoria especial). A REGRA de "está
 * na categoria especial" continua exatamente a mesma de
 * `contatoEhVerificacaoAceite`/`estaNaCategoriaEspecialVerificacao` (nunca
 * uma segunda régua) — o que muda é só QUAIS desses contatos entram no
 * recorte `noPeriodo`, usando a data real da última verificação
 * (`verificacao_convite_em`, gravada por `montarPatchVerificacaoAceite` toda
 * vez que alguém confirma "ainda sem retorno"), nunca `updated_at`/status
 * atual/qualquer outro fallback.
 */
export function calcularVerificacoesSemAceiteNoPeriodo(
  contatos: readonly ContatoParaVerificacaoDatada[],
  desde: Date,
  ate: Date,
): ResultadoVerificacoesSemAceiteNoPeriodo {
  const naCategoriaEspecial = contatos.filter(
    (c) =>
      contatoEhVerificacaoAceite(c) &&
      estaNaCategoriaEspecialVerificacao(c.verificacoes_convite ?? 0, c.status),
  );
  let noPeriodo = 0;
  let semDataConhecida = 0;
  for (const c of naCategoriaEspecial) {
    if (!c.verificacao_convite_em) {
      semDataConhecida++;
      continue;
    }
    const data = new Date(c.verificacao_convite_em);
    if (data >= desde && data <= ate) noPeriodo++;
  }
  return { noPeriodo, totalSnapshot: naCategoriaEspecial.length, semDataConhecida };
}

/** Contato tem VERIFICAÇÃO DE ACEITE vencida (nunca follow-up comercial) — ver contatoTemFollowupVencido. */
export function contatoTemVerificacaoAceiteVencida(contato: ContatoParaVerificacao): boolean {
  return contatoTemFollowupVencido(contato) && contatoEhVerificacaoAceite(contato);
}

/** Contato tem FOLLOW-UP COMERCIAL vencido (relacionamento pós-conexão — nunca verificação de aceite). */
export function contatoTemFollowupComercialVencido(contato: ContatoParaVerificacao): boolean {
  return contatoTemFollowupVencido(contato) && !contatoEhVerificacaoAceite(contato);
}

/** Contato tem VERIFICAÇÃO DE ACEITE prevista para hoje (nunca follow-up comercial). */
export function contatoTemVerificacaoAceiteHoje(contato: ContatoParaVerificacao): boolean {
  return contatoTemFollowupHoje(contato) && contatoEhVerificacaoAceite(contato);
}

/** Contato tem FOLLOW-UP COMERCIAL previsto para hoje (nunca verificação de aceite). */
export function contatoTemFollowupComercialHoje(contato: ContatoParaVerificacao): boolean {
  return contatoTemFollowupHoje(contato) && !contatoEhVerificacaoAceite(contato);
}

/** Contatos com verificação de aceite vencida — nunca inclui follow-up comercial (ver cabeçalho da seção). */
export function getVerificacoesAceiteVencidas<T extends ContatoParaVerificacao>(
  contatos: T[],
): T[] {
  return contatos.filter(contatoTemVerificacaoAceiteVencida);
}

/** Contatos com follow-up comercial vencido — nunca inclui verificação de aceite (ver cabeçalho da seção). */
export function getFollowupsComerciaisVencidos<T extends ContatoParaVerificacao>(
  contatos: T[],
): T[] {
  return contatos.filter(contatoTemFollowupComercialVencido);
}

// ---------------------------------------------------------------------------
// BI "Qualidade da Operação" — estado ATUAL do backlog de vencidos (nunca
// filtrado por período, mesmo princípio do cabeçalho acima). Reaproveita
// SEMPRE getVerificacoesAceiteVencidas/getFollowupsComerciaisVencidos como
// população de entrada — nunca uma segunda régua de "vencido".
// ---------------------------------------------------------------------------

/**
 * Mediana (não média — reduz distorção de casos muito antigos) dos dias
 * ÚTEIS de atraso de uma lista de contatos já vencidos (tipicamente o
 * resultado de getFollowupsComerciaisVencidos OU getVerificacoesAceiteVencidas
 * — nunca as duas populações juntas, ver cabeçalho da seção acima). `null`
 * quando a lista está vazia — nenhum atraso para medir, nunca "0 dias" (que
 * sugeriria um caso real no limite do prazo).
 */
export function medianaDiasUteisAtraso(
  contatos: { proximo_followup?: string | null }[],
): number | null {
  const dias = contatos
    .map((c) => (c.proximo_followup ? diasDeAtraso(c.proximo_followup) : 0))
    .sort((a, b) => a - b);
  const n = dias.length;
  if (n === 0) return null;
  return n % 2 === 1 ? dias[(n - 1) / 2] : (dias[n / 2 - 1] + dias[n / 2]) / 2;
}

export type PendenciaCritica = {
  id: string;
  nome: string;
  empresaId: string | null;
  status: string;
  tipo: "aceite" | "followup";
  diasUteisAtraso: number;
  prioridade: string | null;
  createdAt: string | null;
};

/** Índice de STATUS_ABORDAGEM_OFICIAIS (etapa mais avançada = índice maior) — nunca uma segunda régua de ordem. `-1` (menor rank possível) para status legado/não reconhecido. */
function rankEstagioPendencia(status: string): number {
  return (STATUS_ABORDAGEM_OFICIAIS as readonly string[]).indexOf(
    normalizarStatusAbordagem(status),
  );
}

/** Índice de PRIORIDADE_CONTATO ("Alta" primeiro) — `PRIORIDADE_CONTATO.length` (pior rank) quando nulo/não reconhecido, para nunca furar na frente de uma prioridade real. */
function rankPrioridadePendencia(prioridade: string | null | undefined): number {
  const i = (PRIORIDADE_CONTATO as readonly string[]).indexOf(prioridade ?? "");
  return i === -1 ? PRIORIDADE_CONTATO.length : i;
}

/**
 * Top-N pendências mais urgentes para triagem rápida (BI "Qualidade da
 * Operação", bloco "Pendências críticas") — combina verificação de aceite
 * vencida e follow-up comercial vencido NUM ÚNICO RANKING (cada item rotulado
 * com seu `tipo`). Isto NÃO viola a regra de nunca somar as duas populações
 * numa métrica: aqui não há contagem nem percentual combinado, só uma lista
 * de itens individuais para triagem, cada um com seu tipo explícito — os
 * dois KPIs de contagem continuam sempre separados
 * (getVerificacoesAceiteVencidas/getFollowupsComerciaisVencidos, nunca
 * somados).
 *
 * Ordenação (correção de 2026-09-01, Seção 7.5 — 4 níveis, cada um só decide
 * empate do anterior): 1) maior atraso; 2) estágio mais avançado na régua
 * oficial (rankEstagioPendencia); 3) prioridade (Alta > Média > Baixa >
 * Descartar > sem prioridade); 4) registro mais antigo primeiro (`created_at`
 * ascendente — quem espera há mais tempo no cadastro, entre iguais nos 3
 * critérios acima).
 */
export function getPendenciasCriticas<
  T extends ContatoParaVerificacao & {
    id: string;
    nome: string;
    empresa_id: string | null;
    prioridade?: string | null;
    created_at?: string | null;
  },
>(contatos: T[], limite = 10): PendenciaCritica[] {
  const aceite = getVerificacoesAceiteVencidas(contatos).map((c): PendenciaCritica => ({
    id: c.id,
    nome: c.nome,
    empresaId: c.empresa_id,
    status: c.status,
    tipo: "aceite",
    diasUteisAtraso: c.proximo_followup ? diasDeAtraso(c.proximo_followup) : 0,
    prioridade: c.prioridade ?? null,
    createdAt: c.created_at ?? null,
  }));
  const followup = getFollowupsComerciaisVencidos(contatos).map((c): PendenciaCritica => ({
    id: c.id,
    nome: c.nome,
    empresaId: c.empresa_id,
    status: c.status,
    tipo: "followup",
    diasUteisAtraso: c.proximo_followup ? diasDeAtraso(c.proximo_followup) : 0,
    prioridade: c.prioridade ?? null,
    createdAt: c.created_at ?? null,
  }));
  return [...aceite, ...followup]
    .sort((a, b) => {
      if (b.diasUteisAtraso !== a.diasUteisAtraso) return b.diasUteisAtraso - a.diasUteisAtraso;
      const rankEstagio = rankEstagioPendencia(b.status) - rankEstagioPendencia(a.status);
      if (rankEstagio !== 0) return rankEstagio;
      const rankPrioridade =
        rankPrioridadePendencia(a.prioridade) - rankPrioridadePendencia(b.prioridade);
      if (rankPrioridade !== 0) return rankPrioridade;
      if (!a.createdAt || !b.createdAt) return 0;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    })
    .slice(0, limite);
}
