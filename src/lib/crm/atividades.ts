// ---------------------------------------------------------------------------
// Fonte única de verdade para a central de "Atividades comerciais" — a rotina
// diária de ações a executar (cadência de abordagem, follow-ups, tarefas,
// reuniões, propostas). Usada por Dashboard, Contatos, Empresa, Tarefas e pela
// página /atividades. Não duplicar estas regras em outro lugar.
//
// Cadência oficial de abordagem, desde a reestruturação de ponta a ponta da
// régua comercial (2026-08-08):
//   Convite enviado                     → +2 dias → verificar aceite
//   Conectado                           → +2 dias → enviar primeira mensagem
//     (regra adicionada em 2026-08-20, a pedido explícito do usuário: dá
//     tempo antes de cobrar a abordagem, mas garante que o contato reapareça
//     em Atividades para mover para "Em nutrição" — nunca fica esquecido
//     "Conectado" indefinidamente)
//   Em agendamento / Apresentação enviada → +7 dias, depois +7 dias (2 ciclos,
//     MESMA config — ver DIAS_CADENCIA_AGENDAMENTO) → verificar confirmação/resposta
//   2ª verificação vencida sem retorno → contato sai para a categoria
//     "Verificações sem aceite" (verificacoesAceite.ts) — NUNCA move
//     automaticamente para "Perdido"; decisão comercial manual.
// "Em nutrição" (comunicação mais passiva — material, artigo, case, convite
// para webinar) NUNCA gera cadência automática — só marca que houve contato.
//
// "Conexão aceita" continua NÃO reintroduzido como status PRÓPRIO distinto de
// "Conectado" — o status oficial já se chama "Conectado" (régua vigente desde
// antes desta tarefa); a decisão histórica era sobre não criar um TERCEIRO
// status só para o momento exato do aceite.
//
// Decisão de nomenclatura para "Lost/Fechado/Sem resposta" (contato sem retorno
// após a última verificação): o CRM já tem o status "Perdido" na régua oficial de
// Contatos (STATUS_CONTATO/STATUS_ABORDAGEM_OFICIAIS), distinto de "Perdida" em
// Negócios. Não existe "Lost" nem "Fechado Perdido" na régua atual, e criar
// "Sem resposta" duplicaria um conceito que "Perdido" já cobre para contato. Por
// isso a recomendação usa "Perdido" — sem criar um status novo.
//
// "Em nutrição" (substitui comercialmente "Abordado", que por sua vez fundia
// "1º/2º MENSAGEM ENVIADA", extintos — grafias antigas continuam reconhecidas
// como alias de leitura em situacao.ts, nunca como opção nova) faz parte da
// régua oficial (STATUS_CONTATO em constants.ts, STATUS_ABORDAGEM_OFICIAIS em
// situacao.ts) sem migration — a coluna `contatos.status` é TEXT livre, sem
// CHECK constraint.
// ---------------------------------------------------------------------------

import {
  isContatoEmConversaAtiva,
  isContatoIniciado,
  STATUS_ENCERRADO,
  STATUS_ABORDAGEM_OFICIAIS,
  STATUS_CONVERSA_ATIVA,
} from "./situacao";

/** Contato mínimo aceito por este módulo — Dashboard usa uma projeção enxuta; Contatos/Empresa usam o tipo completo. */
export type ContatoParaAtividade = {
  status: string;
  proximo_followup?: string | null;
  data_primeira_abordagem?: string | null;
  prioridade?: string | null;
  senioridade?: string | null;
  area?: string | null;
  linkedin?: string | null;
  cargo?: string | null;
  nome?: string | null;
  empresa_id?: string | null;
  /** Verificações de aceite de convite já registradas — este módulo não decide
   * nada a partir dela (é conceito de verificacoesAceite.ts), só carrega o
   * campo para quem monta o objeto não precisar de dois tipos divergentes. */
  verificacoes_convite?: number | null;
};

/**
 * Status que não geram mais atividade comercial prevista. Inclui "Ganho" (e o
 * legado "Cliente") além dos status encerrados de situacao.ts — um contato
 * fechado (ganho ou perdido) não entra na rotina diária de follow-up, mesmo
 * não sendo "encerrado" nas demais réguas do CRM.
 */
export const STATUS_SEM_ATIVIDADE = [...STATUS_ENCERRADO, "Ganho", "Cliente"] as const;

export function isContatoSemAtividade(status: string): boolean {
  return (STATUS_SEM_ATIVIDADE as readonly string[]).includes(status);
}

/**
 * Dia de calendário LOCAL de um instante (`Date`), em "YYYY-MM-DD" — getters
 * locais (`getFullYear`/`getMonth`/`getDate`), nunca `toISOString()`: converter
 * um instante real para UTC antes de extrair o dia desloca a data perto da
 * meia-noite em fuso negativo (Brasil, UTC-3) — mesma classe de bug corrigida
 * em `data_ultima_interacao` (2026-08-13), aqui generalizada para qualquer
 * timestamp real (ex.: `historico_transicoes_status.data_transicao`) que
 * precise ser agrupado pelo dia em que aconteceu NO FUSO DE QUEM OPERA o CRM,
 * não pelo dia em UTC.
 */
export function diaLocalDeData(data: Date): string {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
}

/** Data de hoje em "YYYY-MM-DD" (fuso local) — mesmo formato das colunas DATE do Supabase. */
export function hojeISO(): string {
  return diaLocalDeData(new Date());
}

export function apenasData(v: string): string {
  return v.slice(0, 10);
}

export function somarDias(dataISO: string, dias: number): string {
  const [y, m, d] = dataISO.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function diaDaSemana(dataISO: string): number {
  const [y, m, d] = dataISO.split("-").map(Number);
  return new Date(y, m - 1, d).getDay(); // 0 = domingo, 6 = sábado
}

/** true quando a data (YYYY-MM-DD, calendário local) cai em sábado ou domingo. */
export function ehFimDeSemana(dataISO: string): boolean {
  const dia = diaDaSemana(dataISO);
  return dia === 0 || dia === 6;
}

/** true quando a data é um dia útil comercial (segunda a sexta) — complemento de `ehFimDeSemana`. */
export function ehDiaUtilComercial(dataISO: string): boolean {
  return !ehFimDeSemana(dataISO);
}

/**
 * Avança `quantidade` dias ÚTEIS (segunda a sexta) a partir de uma data —
 * sábado/domingo nunca contam, mesmo no meio da contagem (ex.: sexta + 2
 * dias úteis = terça, pulando o fim de semana inteiro). `quantidade` deve ser
 * >= 0 — não implementa retrocesso (não há consumidor real para isso hoje).
 * Complementa `proximoDiaUtil` (que só NORMALIZA uma data já calculada para o
 * próximo dia útil, sem adicionar intervalo) — os dois juntos cobrem a
 * "semântica única reutilizável" de calendário comercial que este módulo
 * centraliza. Nenhum consumidor real hoje precisa de dias-úteis DENTRO do
 * intervalo (as cadências existentes somam dias corridos e só normalizam o
 * pouso final — ver calcularProximoFollowupPorStatus) — esta função existe
 * como primitiva completa e testada, pronta para um consumidor futuro que
 * precise de verdade de "N dias úteis a partir de".
 */
export function adicionarDiasUteis(dataISO: string, quantidade: number): string {
  let cursor = dataISO;
  let restante = quantidade;
  while (restante > 0) {
    cursor = somarDias(cursor, 1);
    if (!ehFimDeSemana(cursor)) restante--;
  }
  return cursor;
}

/**
 * Empurra uma data de fim de semana para a segunda-feira seguinte; dias úteis
 * (segunda a sexta) voltam inalterados. Fonte única da regra de 2026-08-21 (a
 * pedido explícito do usuário): "o CRM não pode contar sábado e domingo como
 * dias a ser contados para fins de atraso, apenas de segunda a sexta-feira" —
 * um prazo que cai num fim de semana só é exigível a partir da segunda.
 */
export function proximoDiaUtil(dataISO: string): string {
  const dia = diaDaSemana(dataISO);
  if (dia !== 0 && dia !== 6) return dataISO;
  return somarDias(dataISO, dia === 6 ? 2 : 1); // sábado -> +2 (segunda); domingo -> +1 (segunda)
}

/**
 * Dia útil mais recente ANTERIOR a uma data — recua sábado/domingo até cair
 * numa segunda-a-sexta. Primitiva de calendário pura; para o LIMITE de
 * "vencido" use `limiteVencidoAte` (abaixo), NUNCA esta função direto.
 */
export function diaUtilAnterior(dataISO: string): string {
  let cursor = somarDias(dataISO, -1);
  while (ehFimDeSemana(cursor)) cursor = somarDias(cursor, -1);
  return cursor;
}

/**
 * Último dia útil MENOR OU IGUAL a uma data — devolve a própria data quando ela
 * já é dia útil, e recua sábado/domingo até a sexta anterior.
 */
export function ultimoDiaUtilAte(dataISO: string): string {
  let cursor = dataISO;
  while (ehFimDeSemana(cursor)) cursor = somarDias(cursor, -1);
  return cursor;
}

/**
 * FONTE ÚNICA do limite superior (inclusive) de "vencido": a maior data D tal
 * que um follow-up/prazo em D já conta como ATRASADO hoje. Todo consumidor que
 * precise expressar "vencido" como FILTRO real (`.lte()` no Supabase, `<=` numa
 * RPC) deriva daqui — nunca reimplementa a régua de fim de semana, e nunca usa
 * `diaUtilAnterior(hoje)` direto.
 *
 * BUG REAL CORRIGIDO (auditoria de fechamento, 2026-09-05 — um sábado): o
 * limite era `diaUtilAnterior(hoje)`, que num SÁBADO devolve a SEXTA. Só que,
 * pela régua canônica por linha (`classificarDataPrevista`), um follow-up de
 * sexta ainda está "hoje" no sábado e no domingo — nenhum dia ÚTIL se passou —
 * e só vira atrasado na segunda. Resultado: nos fins de semana, o filtro
 * server-side e o KPI agregado marcavam como atrasados follow-ups que a régua
 * por linha considerava em dia. Divergência detectada pelo cross-check
 * `filtroCategoriaAtencaoParaStatus × contatoPertenceCategoriaAtencao`
 * (leadsPipeline.test.ts), que passou a falhar quando o dia virou sábado.
 *
 * A correção é aplicar `ultimoDiaUtilAte` ANTES de recuar um dia útil: sábado
 * e domingo passam a se comportar exatamente como a sexta anterior — que é o
 * que "nenhum dia útil se passou desde então" significa. Em qualquer dia útil o
 * resultado é idêntico ao anterior (nada muda de segunda a sexta).
 *
 * A equivalência com `classificarDataPrevista` está travada por teste
 * (atividades.test.ts) varrendo um ano inteiro, dia a dia.
 */
export function limiteVencidoAte(hoje: string = hojeISO()): string {
  return diaUtilAnterior(ultimoDiaUtilAte(hoje));
}

/**
 * Dias ÚTEIS (segunda a sexta) estritamente entre `inicioISO` (exclusivo) e
 * `fimISO` (inclusivo) — sábado/domingo nunca incrementam a contagem, e um
 * `fimISO` que caia num fim de semana nunca soma além do que já valia na
 * sexta-feira anterior (o "relógio" de atraso fica congelado no fim de
 * semana, tanto para a contagem quanto para a transição hoje -> atrasada).
 */
function diasUteisEntre(inicioISO: string, fimISO: string): number {
  if (fimISO <= inicioISO) return 0;
  let cursor = inicioISO;
  let contagem = 0;
  while (cursor < fimISO) {
    cursor = somarDias(cursor, 1);
    if (!ehFimDeSemana(cursor)) contagem++;
  }
  return contagem;
}

export type EstadoDataPrevista = "futura" | "hoje" | "atrasada";

/**
 * Motor único de classificação de uma data prevista contra "hoje", já
 * considerando fins de semana (2026-08-21, a pedido explícito do usuário: "o
 * CRM não pode contar sábado e domingo como dias a ser contados para fins de
 * atraso, apenas de segunda a sexta-feira"). Uma data que cai em sábado/
 * domingo só é exigível a partir da segunda-feira seguinte (proximoDiaUtil),
 * e nenhum sábado/domingo entre a data e hoje soma à contagem de atraso — ex.:
 * um follow-up de sábado continua "hoje" no sábado, no domingo E na segunda,
 * só vira "atrasada" na terça. Fonte única usada por diasDeAtraso/
 * isFollowupHoje/isFollowupVencido/isAtividadeHoje/isAtividadeAtrasada/
 * classificarTarefaPorData/getIntervaloFollowupPreset — nunca duplicar.
 */
function classificarDataPrevista(
  dataISO: string,
  hoje: string,
): { estado: EstadoDataPrevista; diasUteisAtraso: number } {
  if (dataISO > hoje) return { estado: "futura", diasUteisAtraso: 0 };
  const diasUteisAtraso = diasUteisEntre(proximoDiaUtil(dataISO), hoje);
  return { estado: diasUteisAtraso > 0 ? "atrasada" : "hoje", diasUteisAtraso };
}

/**
 * Dias ÚTEIS entre uma data prevista e hoje — positivo quando já venceu
 * (atrasado há N dias). Sábado/domingo nunca contam (ver classificarDataPrevista).
 */
export function diasDeAtraso(dataPrevista: string, hoje: string = hojeISO()): number {
  return classificarDataPrevista(apenasData(dataPrevista), hoje).diasUteisAtraso;
}

export function isFollowupHoje(
  contato: { proximo_followup?: string | null },
  hoje: string = hojeISO(),
): boolean {
  if (!contato.proximo_followup) return false;
  return classificarDataPrevista(apenasData(contato.proximo_followup), hoje).estado === "hoje";
}

export function isFollowupVencido(
  contato: { proximo_followup?: string | null },
  hoje: string = hojeISO(),
): boolean {
  if (!contato.proximo_followup) return false;
  return classificarDataPrevista(apenasData(contato.proximo_followup), hoje).estado === "atrasada";
}

/** Dias até a 1ª verificação de aceite, contados do envio do convite. */
export const DIAS_1A_VERIFICACAO_ACEITE = 2;
/**
 * Dias até a 2ª (e última) verificação de aceite, contados da 1ª.
 *
 * Era 2 e passou a 7 em 2026-08-04 (decisão aprovada). Com +2/+2/+2 a mesma
 * verificação voltava para "atrasadas" três vezes em seis dias — era a origem do
 * volume excessivo de atividades. Depois desta, não existe terceira: ver
 * MAX_VERIFICACOES_ACEITE em verificacoesAceite.ts.
 */
export const DIAS_2A_VERIFICACAO_ACEITE = 7;

/**
 * Dias por ciclo da cadência de "Em agendamento"/"Apresentação enviada" — os
 * dois compartilham EXATAMENTE a mesma configuração (pedido explícito da
 * reestruturação de ponta a ponta, 2026-08-08): dia 0 = entrada no status,
 * +7 dias = 1º follow-up, +7 dias a partir do 1º (não do dia 0 — só se o 1º
 * for de fato executado no prazo) = 2º e ÚLTIMO follow-up. Fonte única —
 * nunca duplicar este número em outro branch/status. Mesmo valor que antes
 * valia só para "Apresentação enviada" (era DIAS_CADENCIA_APRESENTACAO,
 * renomeado aqui por passar a valer também para "Em agendamento").
 */
export const DIAS_CADENCIA_AGENDAMENTO = 7;

/**
 * Dias até "Conectado" reaparecer em Atividades para enviar a primeira
 * mensagem — regra adicionada em 2026-08-20, a pedido explícito do usuário:
 * "toda vez que um contato passar para 'Conectado' ele é agendado para
 * aparecer em atividades depois de dois dias, para que possamos executar
 * abordagem para mover para 'Em nutrição'". Mesmo valor numérico de
 * DIAS_1A_VERIFICACAO_ACEITE por coincidência, nunca reaproveitar essa
 * constante aqui — são conceitos distintos (verificar aceite de convite vs.
 * enviar a primeira mensagem pós-conexão) que podem divergir no futuro.
 */
export const DIAS_CADENCIA_PRIMEIRA_MENSAGEM = 2;

/**
 * proximo_followup calculado a partir do novo status — null quando o status não
 * define regra automática. "Em nutrição" nunca entra — comunicação
 * deliberadamente mais passiva, sem cadência agressiva (Seção 6 da tarefa).
 *
 * "Convite enviado" agenda a 1ª verificação (+2 dias); "Não aceitou" (legado,
 * removido como status oficial em 2026-08-07, mantido aqui só como leitura de
 * dado real que ainda possa existir) agenda a 2ª e ÚLTIMA (+7 dias) — ver
 * verificacoesAceite.ts, régua independente desta. "Conectado" agenda o envio
 * da primeira mensagem (+2 dias, DIAS_CADENCIA_PRIMEIRA_MENSAGEM — regra de
 * 2026-08-20): antes disto, "Conectado" nunca gerava prazo (ficava visível em
 * Atividades imediatamente e para sempre, sem nunca sair de lá sozinho); agora
 * some de "Hoje"/"Atrasadas" por 2 dias e reaparece automaticamente.
 *
 * "Em agendamento" e "Apresentação enviada" compartilham a MESMA config
 * (DIAS_CADENCIA_AGENDAMENTO, +7 dias) — o 1º follow-up é calculado aqui, na
 * entrada do status; o 2º ciclo (+7 dias a partir do 1º) é acionado pela
 * mesma ação explícita "Ainda sem retorno" que já existia para convite/aceite
 * (podeRegistrarVerificacaoAceite, verificacoesAceite.ts — reaproveita
 * `verificacoes_convite`/`verificacao_convite_em`, nenhuma coluna nova).
 */
/**
 * NUNCA normaliza o pouso final para o próximo dia útil aqui (avaliado e
 * descartado na auditoria de 2026-08-30): a classificação de LEITURA
 * (`classificarDataPrevista`) já trata um `proximo_followup` de fim de
 * semana corretamente como "Hoje" até segunda — normalizar também na
 * GERAÇÃO não muda nenhuma classificação real, e quebraria a sincronia com a
 * extensão Chrome (`scripts/cadenciaSync.ts` deriva o número fixo de dias de
 * cada status medindo `calcularProximoFollowupPorStatus` contra uma
 * data-base arbitrária; normalizar o pouso faria esse número variar conforme
 * o dia da semana da base escolhida, e a extensão replica um NÚMERO FIXO de
 * dias corridos — nunca recalcula "próximo dia útil" sozinha). A fonte
 * central de correção continua sendo a leitura, nunca a escrita.
 */
export function calcularProximoFollowupPorStatus(
  status: string,
  dataBase: string = hojeISO(),
): string | null {
  if (status === "Convite enviado") return somarDias(dataBase, DIAS_1A_VERIFICACAO_ACEITE);
  if (status === "Não aceitou") return somarDias(dataBase, DIAS_2A_VERIFICACAO_ACEITE);
  if (status === "Conectado") return somarDias(dataBase, DIAS_CADENCIA_PRIMEIRA_MENSAGEM);
  if (status === "Em agendamento" || status === "Apresentação enviada") {
    return somarDias(dataBase, DIAS_CADENCIA_AGENDAMENTO);
  }
  return null;
}

/**
 * Status que fazem parte da cadência automática de cobrança (têm proximo_followup
 * calculado por calcularProximoFollowupPorStatus — invariante verificada por
 * scripts/cadenciaSync.ts, nunca incluir aqui um status sem branch correspondente).
 *
 * "1º/2º MENSAGEM ENVIADA" (legado, extintos, semanticamente "Em nutrição") NÃO
 * entram aqui de propósito — nunca tiveram cadência sob o novo modelo, então
 * não há data nova para calcular nem (na prática) data antiga para limpar: um
 * contato legado nesses dois status não tem `tipo` em getTipoAtividadeContato,
 * então nunca aparece em Atividades independente do valor de proximo_followup.
 */
export const STATUS_COM_CADENCIA_AUTOMATICA = [
  "Convite enviado",
  "Não aceitou",
  "Conectado",
  "Em agendamento",
  "Apresentação enviada",
];

/**
 * Rótulo do botão de reagendamento manual quando uma etapa da cadência automática
 * está atrasada e ainda não avançou (ex.: convite não aceito, mensagem sem resposta).
 * Mantém o status atual — só empurra proximo_followup para frente, tirando o contato
 * de "Atividades atrasadas" sem fingir que ele avançou de etapa (Parte 4 do pedido).
 * null quando o status não pertence à cadência automática (não faz sentido reagendar).
 *
 * Repetir esta ação (mesmo status de novo) nunca cria uma verificação duplicada:
 * não existe uma linha de "atividade" separada — ela é sempre derivada de
 * status + proximo_followup, então reagendar só recalcula a mesma data a
 * partir de hoje (idempotente por construção).
 */
export function getRotuloReagendarCadencia(status: string): string | null {
  if (status === "Convite enviado") {
    return `Ainda não aceitou — reagendar +${DIAS_1A_VERIFICACAO_ACEITE} dias`;
  }
  if (status === "Não aceitou") {
    return `Ainda não aceitou — reagendar +${DIAS_2A_VERIFICACAO_ACEITE} dias`;
  }
  if (status === "Conectado") {
    return `Ainda sem primeira mensagem — reagendar +${DIAS_CADENCIA_PRIMEIRA_MENSAGEM} dias`;
  }
  if (status === "Em agendamento") {
    return `Ainda sem confirmação da agenda — reagendar +${DIAS_CADENCIA_AGENDAMENTO} dias`;
  }
  if (status === "Apresentação enviada") {
    return `Ainda sem resposta — reagendar +${DIAS_CADENCIA_AGENDAMENTO} dias`;
  }
  return null;
}

/**
 * Régua única de presets de filtro por "próximo follow-up" — usada pelo
 * cabeçalho acionável da coluna (Contatos) para montar o intervalo real
 * (gte/lte, fuso local) enviado ao Supabase. Fonte única: não duplicar este
 * mapeamento em outro componente/tela.
 */
export type FollowupPreset =
  "vencido" | "hoje" | "proximos7" | "proximos30" | "sem" | "personalizado";

export const FOLLOWUP_PRESETS: { value: FollowupPreset; label: string }[] = [
  { value: "vencido", label: "Vencido" },
  { value: "hoje", label: "Hoje" },
  { value: "proximos7", label: "Próximos 7 dias" },
  { value: "proximos30", label: "Próximos 30 dias" },
  { value: "sem", label: "Sem follow-up" },
  { value: "personalizado", label: "Intervalo personalizado" },
];

/**
 * Intervalo [de, ate] (inclusive, "YYYY-MM-DD", fuso LOCAL — nunca UTC) para um
 * preset de follow-up. `null` num dos lados significa "sem limite naquele
 * lado" (ex.: "vencido" não tem `de`). O preset "sem" não usa intervalo (quem
 * chama deve tratar como `proximo_followup IS NULL`) e "personalizado" não
 * calcula nada aqui — o intervalo vem digitado pelo usuário.
 */
export function getIntervaloFollowupPreset(
  preset: FollowupPreset,
  hoje: string = hojeISO(),
): { de: string | null; ate: string | null } {
  switch (preset) {
    case "vencido":
      // Não é "ontem": ver `limiteVencidoAte` — a régua de fim de semana vale
      // tanto para a data do follow-up quanto para o próprio "hoje".
      return { de: null, ate: limiteVencidoAte(hoje) };
    case "hoje":
      return { de: hoje, ate: hoje };
    case "proximos7":
      return { de: hoje, ate: somarDias(hoje, 7) };
    case "proximos30":
      return { de: hoje, ate: somarDias(hoje, 30) };
    default:
      return { de: null, ate: null };
  }
}

export type PatchRegraFollowup = {
  status: string;
  proximo_followup?: string | null;
  data_primeira_abordagem?: string;
};

/**
 * Monta o patch a salvar quando o status de um contato muda: aplica a cadência
 * automática (Convite enviado → +2 dias; Conectado → +2 dias; Em agendamento/
 * Apresentação enviada → +7 dias) e preenche data_primeira_abordagem na
 * primeira vez que o contato deixa de ser "Não conectado". "Em nutrição"
 * NUNCA entra em calcularProximoFollowupPorStatus — não agenda nada.
 *
 * Se o novo status SAI da cadência automática (ex.: contato foi agendado, ou
 * foi encerrado) e o status ANTERIOR estava na cadência, limpa proximo_followup
 * em vez de deixar a data herdada da etapa anterior — a partir daí o follow-up
 * passa a ser manual/por tarefa (Escopo 6 do pedido original). Nos demais casos
 * (troca entre dois status fora da cadência), o campo não é tocado, preservando
 * qualquer data definida manualmente pelo usuário.
 */
export function aplicarRegraFollowupPorStatus(
  contato: { status?: string; data_primeira_abordagem?: string | null },
  novoStatus: string,
): PatchRegraFollowup {
  const hoje = hojeISO();
  const patch: PatchRegraFollowup = { status: novoStatus };

  const novoFollowup = calcularProximoFollowupPorStatus(novoStatus, hoje);
  if (novoFollowup) {
    patch.proximo_followup = novoFollowup;
  } else if (contato.status && STATUS_COM_CADENCIA_AUTOMATICA.includes(contato.status)) {
    patch.proximo_followup = null;
  }

  if (novoStatus !== "Não conectado" && !contato.data_primeira_abordagem) {
    patch.data_primeira_abordagem = hoje;
  }

  return patch;
}

/**
 * Status de fechamento/descarte que qualquer etapa da cadência pode receber (escape
 * hatch). "Perdido" é o único — alcançável a partir de QUALQUER etapa (inclusive
 * direto de "Convite enviado", sem nenhuma comunicação). "Sem interesse"/"Sem fit"
 * deixaram de ser status, agora são motivos estruturados de "Perdido" (ver
 * MOTIVOS_PERDA em situacao.ts). "Ganho" NÃO é um escape hatch universal — só
 * alcançável a partir de "Em proposta" (avanço natural, nunca um salto).
 */
const STATUS_DESCARTE = ["Perdido"];

/**
 * Transições de status oferecidas pela edição inline de "Status da cadência" nas
 * páginas de Atividades de hoje/atrasadas — nunca a lista completa de
 * STATUS_CONTATO, só o que faz sentido a partir da etapa atual (não exibir opções
 * semanticamente incompatíveis com a etapa atual). Sempre inclui o próprio status
 * atual (garante que o Select tenha um valor válido selecionado) e "Perdido"
 * (disponível em qualquer etapa).
 *
 * Régua com DOIS CAMINHOS a partir de "Conectado" (reestruturação de ponta a
 * ponta, 2026-08-08): "Em nutrição" (comunicação passiva) e "Em agendamento"
 * (abordagem direta) não são sequenciais entre si — um contato pode ir de
 * "Conectado" direto para "Em agendamento" sem nunca passar por "Em nutrição".
 *
 * "Apresentação enviada" removida como DESTINO em 2026-08-11 (deixou de ser
 * status oficial/selecionável — ver situacao.ts) — nenhuma linha de `avanco`
 * abaixo oferece mais esse valor. Continua como CHAVE própria (linha
 * "Apresentação enviada" abaixo): um contato legado que já esteja nesse
 * literal continua vendo seu Select preenchido com o próprio valor atual +
 * "Em agendamento" + "Perdido" — nunca em branco, nunca perde a etapa.
 */
export function getTransicoesValidasStatus(statusAtual: string): string[] {
  const avanco: Record<string, string[]> = {
    "Não conectado": ["Convite enviado"],
    "Convite enviado": ["Conectado"],
    // Conectado aceita os dois caminhos comerciais, nunca obrigatoriamente
    // sequenciais entre si (ver cabeçalho da régua em situacao.ts).
    Conectado: ["Em nutrição", "Em agendamento"],
    "Em nutrição": ["Em agendamento"],
    // Legado (status próprio removido em 2026-08-11) — compartilhava a
    // cadência 7+7 de "Em agendamento" e avança para lá quando o lead
    // responde positivamente. Nunca oferecida como destino a partir de outro
    // status (ver "Em nutrição"/"Abordado" acima/abaixo).
    "Apresentação enviada": ["Em agendamento"],
    "Em agendamento": ["Agendado"],
    Agendado: ["Em proposta"],
    "Em proposta": ["Ganho"],
    // Legado — extintos como opção nova, mas o contato pode estar aqui hoje
    // (dado real: 116 em "Abordado", 8 em "Respondeu" — nunca travar quem
    // ainda não foi normalizado). Mesma transição de "Em nutrição".
    Abordado: ["Em agendamento"],
    "1º MENSAGEM ENVIADA": ["Em agendamento"],
    "2º MENSAGEM ENVIADA": ["Em agendamento"],
    "Não aceitou": ["Conectado"],
    Respondeu: ["Em nutrição", "Em agendamento"],
    "Em conversa": ["Em nutrição", "Em agendamento"],
  };
  const opcoes = new Set<string>([statusAtual, ...(avanco[statusAtual] ?? []), ...STATUS_DESCARTE]);
  return Array.from(opcoes);
}

export type TipoAtividade =
  | "enviar_convite"
  | "verificar_aceite"
  | "enviar_primeira_mensagem"
  | "verificar_resposta_apresentacao"
  | "verificar_confirmacao_agendamento"
  | "dar_continuidade_conversa"
  | "reagendar_followup"
  | "tarefa_comercial"
  | "reuniao"
  | "proposta_negociacao"
  | "outros";

/** Rótulo curto por categoria — usado como "tipo de atividade" e como label das abas de filtro. */
export const DESCRICAO_ATIVIDADE: Record<TipoAtividade, string> = {
  enviar_convite: "Enviar convite",
  verificar_aceite: "Verificar aceite da conexão",
  enviar_primeira_mensagem: "Enviar primeira mensagem",
  verificar_resposta_apresentacao: "Verificar resposta da apresentação",
  verificar_confirmacao_agendamento: "Verificar confirmação da agenda",
  dar_continuidade_conversa: "Dar continuidade à conversa",
  reagendar_followup: "Reagendar follow-up",
  tarefa_comercial: "Tarefa comercial",
  reuniao: "Reunião",
  proposta_negociacao: "Proposta / Negociação",
  outros: "Outros",
};

/**
 * Categoria de atividade do contato, com base SOMENTE no status atual (a data —
 * hoje/vencida — é uma propriedade ortogonal, calculada à parte por
 * isFollowupHoje/isFollowupVencido). null quando não há atividade prevista
 * (contato já encerrado/Ganho, ou "Em nutrição" — que nunca gera atividade
 * automática, ver calcularProximoFollowupPorStatus).
 *
 * "Convite enviado" e "Não aceitou" (legado) caem no mesmo tipo
 * "verificar_aceite" (a ação pendente é a mesma: checar se a conexão foi
 * aceita). "Conectado" (aceitou, ainda sem mensagem) assume o tipo
 * "enviar_primeira_mensagem". "Apresentação enviada" e "Em agendamento"
 * compartilham a MESMA cadência (7+7), mas geram tipos de atividade
 * distintos — o texto da ação pendente é diferente (verificar resposta da
 * apresentação vs. verificar confirmação da agenda). "Em nutrição" (e os
 * legados fundidos nela) nunca aparecem aqui: sem proximo_followup
 * automático, nunca entram em Atividades por prazo. "Agendado"/"Em
 * proposta" também não geram atividade automática — permanecem dependentes
 * de decisão comercial manual (Seções 9/10 da tarefa).
 */
export function getTipoAtividadeContato(contato: ContatoParaAtividade): TipoAtividade | null {
  if (isContatoSemAtividade(contato.status)) return null;
  if (contato.status === "Não conectado") return "enviar_convite";
  if (contato.status === "Convite enviado" || contato.status === "Não aceitou")
    return "verificar_aceite";
  if (contato.status === "Conectado") return "enviar_primeira_mensagem";
  if (contato.status === "Apresentação enviada") return "verificar_resposta_apresentacao";
  if (contato.status === "Em agendamento") return "verificar_confirmacao_agendamento";
  if (contato.status === "Follow-up necessário") return "reagendar_followup";
  if (isContatoEmConversaAtiva(contato)) return "dar_continuidade_conversa";
  return null;
}

export function getDescricaoAtividadeContato(contato: ContatoParaAtividade): string {
  const tipo = getTipoAtividadeContato(contato);
  // "Sem próxima ação" (redesign "Precision Enterprise", 2026-09-05 — Seção
  // 7.6): antes "Sem atividade prevista" — mesmo fato, texto mais alinhado ao
  // enquadramento de "próxima ação" usado em toda a UI (ProximaAcaoCard,
  // cards do Kanban de Leads). Ponto único (só esta função produz o texto,
  // nenhum outro lugar duplica a string) — renomear aqui já propaga.
  return tipo ? DESCRICAO_ATIVIDADE[tipo] : "Sem próxima ação";
}

/**
 * Contato JÁ INICIADO (isContatoIniciado — nunca "Não conectado": um lead
 * ainda não abordado não tem cadência nenhuma por desenho, não é uma falha de
 * cobertura, é o estoque normal de prospecção ainda não trabalhado) e
 * comercialmente ATIVO (getTipoAtividadeContato !== null — exclui também
 * encerrado/Ganho/Cliente e "Em nutrição", que por desenho nunca gera prazo
 * automático) mas sem NENHUM `proximo_followup` definido — indicador de
 * COBERTURA (BI "Qualidade da Operação"): diferente de "vencido" (que exige
 * uma data no passado), este é o caso em que a cadência nunca foi agendada
 * para um contato que JÁ está em andamento. Cobre tanto quem deveria ter
 * cadência automática (status em STATUS_COM_CADENCIA_AUTOMATICA, mas por
 * algum motivo ficou sem data — ex.: edição manual de status) quanto quem
 * depende de próxima ação MANUAL ("Agendado"/"Em proposta"/conversa ativa,
 * que nunca geram data sozinhas — ver aplicarRegraFollowupPorStatus) e ainda
 * não recebeu uma.
 */
export function contatoAtivoSemProximaAcao(contato: ContatoParaAtividade): boolean {
  return (
    isContatoIniciado(contato.status) &&
    getTipoAtividadeContato(contato) !== null &&
    !contato.proximo_followup
  );
}

/**
 * Os status (oficiais OU legados) para os quais `contatoAtivoSemProximaAcao`
 * PODE ser verdadeiro — a régua em si continua sendo a função acima; esta
 * lista é só o domínio de status onde `isContatoIniciado &&
 * getTipoAtividadeContato!==null` é possível, testado contra a régua REAL
 * (nunca redigitada à mão). Existe para permitir um DRILL-DOWN exato via
 * filtro real de banco (`.in("status", ...).is("proximo_followup", null)`) —
 * ver `/contatos?view=sem-proxima-acao` (auditoria de Indicadores Comerciais,
 * 2026-08-31) — sem duplicar a regra em SQL.
 *
 * BUG corrigido nesta mesma auditoria (achado em homologação real: KPI
 * "Sem próxima ação" mostrava 286 no card, mas o drill-down batia só 278):
 * a lista candidata testava só os 9 STATUS_ABORDAGEM_OFICIAIS, mas
 * `getTipoAtividadeContato` também reconhece literais LEGADOS que ainda
 * existem em dado real — "Não aceitou" (comparado direto na função) e todo
 * `STATUS_CONVERSA_ATIVA` (que inclui "Respondeu"/"Em conversa"/"E-mail
 * enviado"/"Reunião agendada"/"Reunião realizada"/"Oportunidade criada",
 * cada um com contatos reais na base). Os candidatos agora cobrem as 3
 * listas fechadas que a própria `getTipoAtividadeContato` consulta —
 * qualquer uma delas sozinha sub-contava.
 */
const CANDIDATOS_STATUS_ATIVO_SEM_PROXIMA_ACAO: readonly string[] = [
  ...STATUS_ABORDAGEM_OFICIAIS,
  ...STATUS_CONVERSA_ATIVA,
  "Não aceitou",
];
export const STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL: readonly string[] = [
  ...new Set(
    CANDIDATOS_STATUS_ATIVO_SEM_PROXIMA_ACAO.filter(
      (s) => isContatoIniciado(s) && getTipoAtividadeContato({ status: s }) !== null,
    ),
  ),
];

/**
 * Ação comercial recomendada para a página individual do contato e para a central
 * de atividades — cobre o ciclo inteiro (inclusive "Não conectado" e status
 * encerrados/Ganho), com o texto mais detalhado de cada etapa da cadência.
 */
export function getProximaAcaoContato(contato: ContatoParaAtividade): string {
  if (contato.status === "Não conectado") return "Enviar convite de conexão.";
  if (contato.status === "Ganho" || contato.status === "Cliente")
    return "Contato já é cliente (ganho) — sem ação de prospecção pendente.";
  if (isContatoSemAtividade(contato.status)) return "Contato encerrado — sem ação pendente.";
  if (contato.status === "Convite enviado") return "Verificar se o convite de conexão foi aceito.";
  if (contato.status === "Não aceitou")
    return "Verificar novamente se o convite de conexão foi aceito.";
  if (contato.status === "Conectado") return "Enviar primeira mensagem ao contato.";
  if (contato.status === "Apresentação enviada") {
    return isFollowupVencido(contato)
      ? 'Verificar se respondeu à apresentação. Sem retorno? Considere mover para "Perdido".'
      : "Aguardar o prazo para verificar a resposta da apresentação.";
  }
  if (contato.status === "Em agendamento") {
    return isFollowupVencido(contato)
      ? 'Verificar se a agenda foi confirmada. Sem retorno? Considere mover para "Perdido".'
      : "Aguardar o prazo para verificar a confirmação da agenda.";
  }
  if (contato.status === "Agendado") return "Reunião marcada — preparar e conduzir a reunião.";
  if (contato.status === "Em proposta") return "Acompanhar decisão da proposta enviada.";
  return `${getDescricaoAtividadeContato(contato)}.`;
}

// contatoTemFollowupHoje/contatoTemFollowupVencido/getAtividadesDoDia/
// getAtividadesVencidas MORARAM AQUI e foram movidas para
// src/lib/crm/verificacoesAceite.ts em 2026-08-14: precisam saber também se o
// contato já está em "Verificações sem aceite" (estaNaCategoriaEspecialVerificacao),
// um conceito que este módulo deliberadamente não conhece — ver o cabeçalho
// de verificacoesAceite.ts. Bug real corrigido na mudança: um contato com
// status ainda "Convite enviado"/"Em agendamento" (a verificação NUNCA muda o
// status) mas já no teto de verificações continuava sendo tratado como "tem
// ação pendente" por getTipoAtividadeContato isoladamente, então um
// `proximo_followup` antigo (nunca limpo — a última verificação não reagenda
// de propósito) voltava a aparecer como "Hoje"/"Atrasado" em Contatos/Empresa.

/** Tarefa mínima aceita por este módulo — mesmas colunas já usadas na tela de Tarefas. */
export type TarefaParaAtividade = {
  status: string;
  data_vencimento: string | null;
};

/** Fonte única — reusada também para filtrar tarefas server-side (useAtividadesData). */
export const STATUS_TAREFA_SEM_ATIVIDADE = ["Concluída", "Cancelada"] as const;

export function isTarefaSemAtividade(status: string): boolean {
  return (STATUS_TAREFA_SEM_ATIVIDADE as readonly string[]).includes(status);
}

export type TarefaView = "todas" | "aberto" | "atrasadas" | "hoje" | "futuras" | "concluidas";

export type FlagsTarefa = {
  vencida: boolean;
  hoje: boolean;
  futura: boolean;
  concluida: boolean;
  /**
   * Trabalho em aberto — status não encerrado (não `isTarefaSemAtividade`),
   * INDEPENDENTE de ter data de vencimento. Fonte única da visão padrão
   * "Em aberto" (nunca esconde tarefa futura ou sem data — ver
   * docs/claude/tarefas-e-atividades.md). `vencida`/`hoje`/`futura` sozinhos
   * não bastam para essa visão: uma tarefa aberta SEM `data_vencimento` tem os
   * três `false` (mesmo bit-pattern de uma "Cancelada"), então só `aberta`
   * distingue os dois casos.
   */
  aberta: boolean;
};

/**
 * Classifica uma tarefa por data/status — usada tanto para os flags de exibição
 * de linha (estilo/badge) quanto como especificação do que cada aba de
 * /tarefas deve mostrar (ver tarefaPertenceView), para a página e a query
 * server-side nunca divergirem sobre o que é "hoje"/"atrasada"/"futura"/"aberta".
 *
 * Distinção importante, preservada de uma versão anterior client-side: uma
 * tarefa "Cancelada" NUNCA é vencida/hoje/futura/aberta (mesma exclusão de
 * "Concluída", via isTarefaSemAtividade), mas também não conta como
 * `concluida` — só status exatamente "Concluída" conta para a aba/exibição de
 * concluídas. "Cancelada" só aparece na aba "Todas".
 */
export function classificarTarefaPorData(
  t: { status: string; data_vencimento: string | null },
  hoje: string = hojeISO(),
): FlagsTarefa {
  const inativa = isTarefaSemAtividade(t.status);
  const data = t.data_vencimento ? apenasData(t.data_vencimento) : null;
  const estado = !inativa && data ? classificarDataPrevista(data, hoje).estado : null;
  return {
    vencida: estado === "atrasada",
    hoje: estado === "hoje",
    futura: estado === "futura",
    concluida: t.status === "Concluída",
    aberta: !inativa,
  };
}

/** Nomes exatos das 4 chaves que `classificarTarefaPorData` adiciona a uma linha
 * decorada — nunca colunas reais de `tarefas`. */
const FLAGS_CLIENTE_TAREFA = ["_vencida", "_hoje", "_futura", "_concluida"] as const;

/**
 * Remove de um objeto de tarefa as decorações client-side geradas por
 * `classificarTarefaPorData` (`_vencida`/`_hoje`/`_futura`/`_concluida`) antes de montar
 * o payload de insert/update — nunca deixa esses campos vazarem para o Supabase.
 *
 * Achado ao vivo (Rodada 8, Parte 4): a listagem de Tarefas decora cada linha com esses
 * 4 campos só para estilo (cor/badge), mas o botão Editar passava a linha decorada
 * inteira para o estado do formulário; ao salvar, o payload incluía `_concluida` e o
 * PostgREST rejeitava com "Could not find the '_concluida' column... in the schema
 * cache" — muito provavelmente a origem do erro "tarefas.concluida" relatado.
 */
export function removerFlagsClienteTarefa<T extends Record<string, unknown>>(t: T): T {
  const limpo = { ...t };
  for (const campo of FLAGS_CLIENTE_TAREFA) delete limpo[campo];
  return limpo;
}

/** Se uma tarefa já classificada (classificarTarefaPorData) pertence à aba `view`. */
export function tarefaPertenceView(view: TarefaView, flags: FlagsTarefa): boolean {
  switch (view) {
    case "aberto":
      return flags.aberta;
    case "atrasadas":
      return flags.vencida;
    case "hoje":
      return flags.hoje;
    case "futuras":
      return flags.futura;
    case "concluidas":
      return flags.concluida;
    case "todas":
    default:
      return true;
  }
}

// ---------------------------------------------------------------------------
// Regra única de "hoje" vs. "atrasada" vs. "futura", compartilhada por Dashboard
// e /atividades para QUALQUER natureza de atividade (abordagem de contato, tarefa
// comercial, oportunidade/negócio) — nunca reintroduzir uma função que misture
// hoje + atrasada num total só (a antiga getAtividadesHojeEVencidas/
// getResumoAtividadesDashboard foram removidas por isso; ver Parte 1 do pedido).
// "Hoje" é SOMENTE data_prevista === hoje. "Atrasada" é SOMENTE data_prevista <
// hoje. Uma atividade nunca aparece nas duas ao mesmo tempo.
// ---------------------------------------------------------------------------

export type NaturezaAtividade = "abordagem" | "tarefa" | "oportunidade";

export type AtividadeComData = { dataPrevista: string | null };

export function isAtividadeHoje(a: AtividadeComData, hoje: string = hojeISO()): boolean {
  return (
    !!a.dataPrevista && classificarDataPrevista(apenasData(a.dataPrevista), hoje).estado === "hoje"
  );
}

export function isAtividadeAtrasada(a: AtividadeComData, hoje: string = hojeISO()): boolean {
  return (
    !!a.dataPrevista &&
    classificarDataPrevista(apenasData(a.dataPrevista), hoje).estado === "atrasada"
  );
}

export function isAtividadeFutura(a: AtividadeComData, hoje: string = hojeISO()): boolean {
  return !!a.dataPrevista && apenasData(a.dataPrevista) > hoje;
}

/**
 * Regra única de exibição do botão "reagendar cadência" (ex.: "Ainda não aceitou
 * — reagendar +2 dias") — reusada por /atividades (aba "todas", que mistura
 * hoje/atrasadas/futuras) e pelas janelas fixas /atividades-hoje e
 * /atividades-atrasadas (AtividadesJanelaFixaView). Depende exclusivamente da
 * ETAPA DA CADÊNCIA (rotuloReagendar só é não-nulo para os status com cadência
 * automática — ver getRotuloReagendarCadencia) e de a atividade estar pendente
 * HOJE OU ATRASADA — nunca apenas atrasada, senão o botão nunca aparece em
 * "Atividades de hoje" (bug corrigido nesta tarefa) — e nunca em "futuras", pois
 * o prazo ainda não chegou.
 */
export function podeReagendarCadencia(
  a: AtividadeComData & { rotuloReagendar: string | null },
  hoje: string = hojeISO(),
): boolean {
  return Boolean(a.rotuloReagendar) && (isAtividadeHoje(a, hoje) || isAtividadeAtrasada(a, hoje));
}

export type ResumoAtividades = {
  totalHoje: number;
  totalAtrasadas: number;
  totalFuturas: number;
  totalPendentes: number;
  totalAbordagens: number;
  totalTarefas: number;
  totalOportunidades: number;
};

/**
 * Resumo usado pelo Dashboard e pelo cabeçalho de /atividades. Recebe a lista já
 * filtrada para o que está PENDENTE (contato não encerrado, tarefa não concluída/
 * cancelada, oportunidade/negócio não fechado) — este módulo só separa por data e
 * por natureza, nunca decide o que é "pendente" (isso já veio filtrado do chamador).
 * Oportunidades/negócios sem data_prevista (sem próximo passo definido) contam em
 * totalPendentes/totalOportunidades mas não em totalHoje/totalAtrasadas/totalFuturas
 * — nunca são forçados para uma dessas janelas (Parte 6 do pedido).
 */
export function getResumoAtividades(
  atividades: Array<AtividadeComData & { natureza: NaturezaAtividade }>,
  hoje: string = hojeISO(),
): ResumoAtividades {
  return {
    totalHoje: atividades.filter((a) => isAtividadeHoje(a, hoje)).length,
    totalAtrasadas: atividades.filter((a) => isAtividadeAtrasada(a, hoje)).length,
    totalFuturas: atividades.filter((a) => isAtividadeFutura(a, hoje)).length,
    totalPendentes: atividades.length,
    totalAbordagens: atividades.filter((a) => a.natureza === "abordagem").length,
    totalTarefas: atividades.filter((a) => a.natureza === "tarefa").length,
    totalOportunidades: atividades.filter((a) => a.natureza === "oportunidade").length,
  };
}

// Ordem de prioridade — índice menor = mais prioritário. Valor ausente/fora da lista vai para o final.
const RANK_SENIORIDADE = [
  "Diretor",
  "Head",
  "Superintendente",
  "Gerente",
  "Coordenador",
  "Especialista",
];
const RANK_AREA = [
  "Operações",
  "Melhoria Contínua/Excelência Operacional",
  "Planejamento",
  "Projetos",
];

function rank(lista: string[], valor: string | null | undefined): number {
  if (!valor) return lista.length;
  const i = lista.indexOf(valor);
  return i === -1 ? lista.length : i;
}

/**
 * Próximo contato recomendado para abordagem numa empresa, entre os contatos ainda
 * "Não conectado". Prioriza, nesta ordem: prioridade Alta > senioridade sênior/
 * operacional > área operacional > LinkedIn preenchido > cargo preenchido. Apenas
 * recomenda — nunca altera dados automaticamente (ver item 7 do pedido original).
 */
export function getProximoContatoParaAbordagem<T extends ContatoParaAtividade>(
  contatosDaEmpresa: T[],
): T | null {
  const candidatos = contatosDaEmpresa.filter((c) => c.status === "Não conectado");
  if (candidatos.length === 0) return null;

  const pontuados = candidatos.map((c) => ({
    contato: c,
    chave: [
      c.prioridade === "Alta" ? 0 : 1,
      rank(RANK_SENIORIDADE, c.senioridade),
      rank(RANK_AREA, c.area),
      c.linkedin ? 0 : 1,
      c.cargo ? 0 : 1,
    ],
  }));

  pontuados.sort((a, b) => {
    for (let i = 0; i < a.chave.length; i++) {
      if (a.chave[i] !== b.chave[i]) return a.chave[i] - b.chave[i];
    }
    return 0;
  });

  return pontuados[0].contato;
}
