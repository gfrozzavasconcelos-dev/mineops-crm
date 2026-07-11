// ---------------------------------------------------------------------------
// Fonte única de verdade para a central de "Atividades comerciais" — a rotina
// diária de ações a executar (cadência de abordagem, follow-ups, tarefas,
// reuniões, propostas). Usada por Dashboard, Contatos, Empresa, Tarefas e pela
// página /atividades. Não duplicar estas regras em outro lugar.
//
// Cadência oficial de abordagem (4 etapas, cada uma com prazo próprio):
//   Convite enviado     → +2 dias  → próxima atividade: Enviar primeira mensagem
//   1º MENSAGEM ENVIADA → +7 dias  → próxima atividade: Enviar segunda mensagem
//   2º MENSAGEM ENVIADA → +7 dias  → próxima atividade: Última verificação
//   Última verificação (vencida, sem resposta) → recomenda mover para "Perdido"
//
// Decisão de escopo (documentada por pedido explícito do usuário nesta tarefa):
// "Conexão aceita" continua NÃO reintroduzido como status — "Convite enviado"
// cobre convite + conexão aceita como um único estágio ("Verificar aceite da
// conexão e enviar primeira mensagem").
//
// Decisão de nomenclatura para "Lost/Fechado/Sem resposta" (contato sem retorno
// após a última verificação): o CRM já tem o status "Perdido" na régua oficial de
// Contatos (STATUS_CONTATO/STATUS_ABORDAGEM_OFICIAIS), distinto de "Perdida" em
// Negócios. Não existe "Lost" nem "Fechado Perdido" na régua atual, e criar
// "Sem resposta" duplicaria um conceito que "Perdido" já cobre para contato. Por
// isso a recomendação usa "Perdido" — sem criar um status novo (evita duplicar
// valores existentes, ver Escopo 5/10 do pedido original).
//
// "1º MENSAGEM ENVIADA"/"2º MENSAGEM ENVIADA" (renomeados de "Mensagem enviada"/
// "Segunda mensagem enviada" em tarefa posterior — grafias antigas continuam
// reconhecidas como alias de leitura em situacao.ts, nunca como opção nova) fazem
// parte da régua oficial (STATUS_CONTATO em constants.ts, STATUS_ABORDAGEM_OFICIAIS
// em situacao.ts) sem migration — a coluna `contatos.status` é TEXT livre, sem
// CHECK constraint.
// ---------------------------------------------------------------------------

import { isContatoEmConversaAtiva, STATUS_ENCERRADO } from "./situacao";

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
};

/**
 * Status que não geram mais atividade comercial prevista. Inclui "Cliente" além
 * dos status encerrados de situacao.ts — um cliente fechado não entra na rotina
 * diária de follow-up, mesmo não sendo "encerrado" nas demais réguas do CRM.
 */
export const STATUS_SEM_ATIVIDADE = [...STATUS_ENCERRADO, "Cliente"] as const;

export function isContatoSemAtividade(status: string): boolean {
  return (STATUS_SEM_ATIVIDADE as readonly string[]).includes(status);
}

/** Data de hoje em "YYYY-MM-DD" (fuso local) — mesmo formato das colunas DATE do Supabase. */
export function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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

/** Dias corridos entre uma data prevista e hoje — positivo quando já venceu (atrasado há N dias). */
export function diasDeAtraso(dataPrevista: string): number {
  const [y1, m1, d1] = apenasData(dataPrevista).split("-").map(Number);
  const [y2, m2, d2] = hojeISO().split("-").map(Number);
  const ms = Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1);
  return Math.round(ms / 86400000);
}

export function isFollowupHoje(contato: { proximo_followup?: string | null }): boolean {
  if (!contato.proximo_followup) return false;
  return apenasData(contato.proximo_followup) === hojeISO();
}

export function isFollowupVencido(contato: { proximo_followup?: string | null }): boolean {
  if (!contato.proximo_followup) return false;
  return apenasData(contato.proximo_followup) < hojeISO();
}

/** proximo_followup calculado a partir do novo status — null quando o status não define regra automática. */
export function calcularProximoFollowupPorStatus(
  status: string,
  dataBase: string = hojeISO(),
): string | null {
  if (status === "Convite enviado") return somarDias(dataBase, 2);
  if (status === "1º MENSAGEM ENVIADA") return somarDias(dataBase, 7);
  if (status === "2º MENSAGEM ENVIADA") return somarDias(dataBase, 7);
  return null;
}

/** Status que fazem parte da cadência automática de cobrança (têm proximo_followup calculado por calcularProximoFollowupPorStatus). */
export const STATUS_COM_CADENCIA_AUTOMATICA = [
  "Convite enviado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
];

/**
 * Rótulo do botão de reagendamento manual quando uma etapa da cadência automática
 * está atrasada e ainda não avançou (ex.: convite não aceito, mensagem sem resposta).
 * Mantém o status atual — só empurra proximo_followup para frente, tirando o contato
 * de "Atividades atrasadas" sem fingir que ele avançou de etapa (Parte 4 do pedido).
 * null quando o status não pertence à cadência automática (não faz sentido reagendar).
 */
export function getRotuloReagendarCadencia(status: string): string | null {
  if (status === "Convite enviado") return "Ainda não aceitou — reagendar +2 dias";
  if (status === "1º MENSAGEM ENVIADA") return "Ainda sem resposta — reagendar +7 dias";
  if (status === "2º MENSAGEM ENVIADA") return "Ainda sem resposta — reagendar +7 dias";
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
      return { de: null, ate: somarDias(hoje, -1) };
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
 * automática (Convite enviado → +2 dias, 1º MENSAGEM ENVIADA → +7 dias, 2º
 * MENSAGEM ENVIADA → +7 dias) e preenche data_primeira_abordagem na primeira vez
 * que o contato deixa de ser "Não abordado".
 *
 * Se o novo status SAI da cadência automática (ex.: contato respondeu, virou
 * Reunião agendada, ou foi encerrado) e o status ANTERIOR estava na cadência,
 * limpa proximo_followup em vez de deixar a data herdada da etapa anterior —
 * a partir daí o follow-up passa a ser manual/por tarefa (Escopo 6 do pedido).
 * Nos demais casos (troca entre dois status fora da cadência), o campo não é
 * tocado, preservando qualquer data definida manualmente pelo usuário.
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

  if (novoStatus !== "Não abordado" && !contato.data_primeira_abordagem) {
    patch.data_primeira_abordagem = hoje;
  }

  return patch;
}

export type TipoAtividade =
  | "enviar_convite"
  | "enviar_primeira_mensagem"
  | "enviar_segunda_mensagem"
  | "ultima_verificacao"
  | "dar_continuidade_conversa"
  | "reagendar_followup"
  | "tarefa_comercial"
  | "reuniao"
  | "proposta_negociacao"
  | "outros";

/** Rótulo curto por categoria — usado como "tipo de atividade" e como label das abas de filtro. */
export const DESCRICAO_ATIVIDADE: Record<TipoAtividade, string> = {
  enviar_convite: "Enviar convite",
  enviar_primeira_mensagem: "Enviar primeira mensagem",
  enviar_segunda_mensagem: "Enviar segunda mensagem",
  ultima_verificacao: "Última verificação",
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
 * (contato já encerrado/Cliente).
 */
export function getTipoAtividadeContato(contato: ContatoParaAtividade): TipoAtividade | null {
  if (isContatoSemAtividade(contato.status)) return null;
  if (contato.status === "Não abordado") return "enviar_convite";
  if (contato.status === "Convite enviado") return "enviar_primeira_mensagem";
  if (contato.status === "1º MENSAGEM ENVIADA") return "enviar_segunda_mensagem";
  if (contato.status === "2º MENSAGEM ENVIADA") return "ultima_verificacao";
  if (contato.status === "Follow-up necessário") return "reagendar_followup";
  if (isContatoEmConversaAtiva(contato)) return "dar_continuidade_conversa";
  return null;
}

export function getDescricaoAtividadeContato(contato: ContatoParaAtividade): string {
  const tipo = getTipoAtividadeContato(contato);
  return tipo ? DESCRICAO_ATIVIDADE[tipo] : "Sem atividade prevista";
}

/**
 * Ação comercial recomendada para a página individual do contato e para a central
 * de atividades — cobre o ciclo inteiro (inclusive "Não abordado" e status
 * encerrados/Cliente), com o texto mais detalhado de cada etapa da cadência.
 */
export function getProximaAcaoContato(contato: ContatoParaAtividade): string {
  if (contato.status === "Não abordado") return "Enviar convite de conexão.";
  if (contato.status === "Cliente")
    return "Contato já é cliente — sem ação de prospecção pendente.";
  if (isContatoSemAtividade(contato.status)) return "Contato encerrado — sem ação pendente.";
  if (contato.status === "Convite enviado")
    return "Verificar aceite da conexão e enviar primeira mensagem.";
  if (contato.status === "2º MENSAGEM ENVIADA") {
    return isFollowupVencido(contato)
      ? 'Verificar se respondeu à segunda mensagem. Sem retorno? Considere mover para "Perdido".'
      : "Aguardar o prazo para a última verificação.";
  }
  return `${getDescricaoAtividadeContato(contato)}.`;
}

/** Contatos com atividade prevista para hoje (exclui status sem atividade, ex.: Cliente). */
export function getAtividadesDoDia<T extends ContatoParaAtividade>(contatos: T[]): T[] {
  return contatos.filter((c) => !isContatoSemAtividade(c.status) && isFollowupHoje(c));
}

/** Contatos com atividade vencida (exclui status sem atividade). */
export function getAtividadesVencidas<T extends ContatoParaAtividade>(contatos: T[]): T[] {
  return contatos.filter((c) => !isContatoSemAtividade(c.status) && isFollowupVencido(c));
}

/** Tarefa mínima aceita por este módulo — mesmas colunas já usadas na tela de Tarefas. */
export type TarefaParaAtividade = {
  status: string;
  data_vencimento: string | null;
};

export function isTarefaSemAtividade(status: string): boolean {
  return status === "Concluída" || status === "Cancelada";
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

export function isAtividadeHoje(a: AtividadeComData): boolean {
  return !!a.dataPrevista && apenasData(a.dataPrevista) === hojeISO();
}

export function isAtividadeAtrasada(a: AtividadeComData): boolean {
  return !!a.dataPrevista && apenasData(a.dataPrevista) < hojeISO();
}

export function isAtividadeFutura(a: AtividadeComData): boolean {
  return !!a.dataPrevista && apenasData(a.dataPrevista) > hojeISO();
}

/** Só as atividades (de qualquer natureza) com data_prevista === hoje. Nunca inclui atrasadas. */
export function getAtividadesHoje<T extends AtividadeComData>(atividades: T[]): T[] {
  return atividades.filter(isAtividadeHoje);
}

/** Só as atividades (de qualquer natureza) com data_prevista < hoje. Nunca inclui as de hoje. */
export function getAtividadesAtrasadas<T extends AtividadeComData>(atividades: T[]): T[] {
  return atividades.filter(isAtividadeAtrasada);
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
): ResumoAtividades {
  return {
    totalHoje: atividades.filter(isAtividadeHoje).length,
    totalAtrasadas: atividades.filter(isAtividadeAtrasada).length,
    totalFuturas: atividades.filter(isAtividadeFutura).length,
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
 * "Não abordado". Prioriza, nesta ordem: prioridade Alta > senioridade sênior/
 * operacional > área operacional > LinkedIn preenchido > cargo preenchido. Apenas
 * recomenda — nunca altera dados automaticamente (ver item 7 do pedido original).
 */
export function getProximoContatoParaAbordagem<T extends ContatoParaAtividade>(
  contatosDaEmpresa: T[],
): T | null {
  const candidatos = contatosDaEmpresa.filter((c) => c.status === "Não abordado");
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
