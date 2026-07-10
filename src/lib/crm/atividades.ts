// ---------------------------------------------------------------------------
// Fonte única de verdade para a rotina diária de atividades comerciais
// (follow-ups a fazer hoje/vencidos) — usada por Dashboard, Contatos e Empresa.
// Não duplicar estas regras em outro lugar.
//
// Decisão de escopo: o fluxo comercial pedido descreve "Conexão aceita" como uma
// etapa própria entre "Convite enviado" e "Mensagem enviada". A régua oficial de
// status do CRM (constants.ts/situacao.ts) descontinuou "Conexão aceita" como
// status final — ele é normalizado para "Convite enviado" (normalizarStatusAbordagem).
// Por decisão do usuário, este módulo NÃO reintroduz "Conexão aceita": o status
// "Convite enviado" cobre convite enviado + conexão aceita como um único estágio,
// com atividade "Verificar aceite da conexão e enviar primeira mensagem". Ao
// enviar a mensagem de fato, o usuário muda o status direto para "Mensagem
// enviada" (que já dispara a régua de follow-up de 7 dias).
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

function apenasData(v: string): string {
  return v.slice(0, 10);
}

function somarDias(dataISO: string, dias: number): string {
  const [y, m, d] = dataISO.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Dias corridos entre o follow-up e hoje — positivo quando já venceu (atrasado há N dias). */
export function diasDeAtraso(proximoFollowup: string): number {
  const [y1, m1, d1] = apenasData(proximoFollowup).split("-").map(Number);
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
export function calcularProximoFollowupPorStatus(status: string, dataBase: string = hojeISO()): string | null {
  if (status === "Convite enviado") return somarDias(dataBase, 2);
  if (status === "Mensagem enviada") return somarDias(dataBase, 7);
  return null;
}

export type PatchRegraFollowup = {
  status: string;
  proximo_followup?: string;
  data_primeira_abordagem?: string;
};

/**
 * Monta o patch a salvar quando o status de um contato muda: aplica a régua de
 * follow-up (Convite enviado → hoje + 2 dias, Mensagem enviada → hoje + 7 dias) e
 * preenche data_primeira_abordagem na primeira vez que o contato deixa de ser
 * "Não abordado". Para os demais status, proximo_followup não é alterado (fica
 * como já estava, podendo ser ajustado manualmente).
 */
export function aplicarRegraFollowupPorStatus(
  contato: { data_primeira_abordagem?: string | null },
  novoStatus: string,
): PatchRegraFollowup {
  const hoje = hojeISO();
  const patch: PatchRegraFollowup = { status: novoStatus };

  const novoFollowup = calcularProximoFollowupPorStatus(novoStatus, hoje);
  if (novoFollowup) patch.proximo_followup = novoFollowup;

  if (novoStatus !== "Não abordado" && !contato.data_primeira_abordagem) {
    patch.data_primeira_abordagem = hoje;
  }

  return patch;
}

export type TipoAtividade =
  | "verificar_aceite_conexao"
  | "verificar_resposta"
  | "dar_continuidade_conversa"
  | "reagendar_followup"
  | "encerrar_sem_resposta";

const DESCRICAO_ATIVIDADE: Record<TipoAtividade, string> = {
  verificar_aceite_conexao: "Verificar aceite da conexão e enviar primeira mensagem",
  verificar_resposta: "Verificar se respondeu",
  dar_continuidade_conversa: "Dar continuidade à conversa",
  reagendar_followup: "Reagendar follow-up",
  encerrar_sem_resposta: "Encerrar sem resposta e abordar próximo contato",
};

/**
 * Tipo de atividade recomendada para o contato, com base no status atual e em se o
 * follow-up já venceu. null quando não há atividade prevista (contato "Não
 * abordado" sem follow-up definido, ou já encerrado/Cliente).
 */
export function getTipoAtividadeContato(contato: ContatoParaAtividade): TipoAtividade | null {
  if (isContatoSemAtividade(contato.status)) return null;
  if (contato.status === "Convite enviado") return "verificar_aceite_conexao";
  if (contato.status === "Mensagem enviada") {
    return isFollowupVencido(contato) ? "encerrar_sem_resposta" : "verificar_resposta";
  }
  if (contato.status === "Follow-up necessário") return "reagendar_followup";
  if (isContatoEmConversaAtiva(contato)) return "dar_continuidade_conversa";
  return null;
}

export function getDescricaoAtividadeContato(contato: ContatoParaAtividade): string {
  const tipo = getTipoAtividadeContato(contato);
  return tipo ? DESCRICAO_ATIVIDADE[tipo] : "Sem atividade prevista";
}

/**
 * Ação comercial recomendada para a página individual do contato — cobre o ciclo
 * inteiro (inclusive "Não abordado" e status encerrados/Cliente), ao contrário de
 * getDescricaoAtividadeContato(), que só cobre contatos já abordados e ainda ativos
 * (usada na régua de "Atividades de hoje", onde "Não abordado" não entra de propósito).
 */
export function getProximaAcaoContato(contato: ContatoParaAtividade): string {
  if (contato.status === "Não abordado") return "Enviar convite de conexão.";
  if (contato.status === "Cliente") return "Contato já é cliente — sem ação de prospecção pendente.";
  if (isContatoSemAtividade(contato.status)) return "Contato encerrado — sem ação pendente.";
  return getDescricaoAtividadeContato(contato);
}

/** Contatos com follow-up previsto para hoje (exclui status sem atividade, ex.: Cliente). */
export function getAtividadesDoDia<T extends ContatoParaAtividade>(contatos: T[]): T[] {
  return contatos.filter((c) => !isContatoSemAtividade(c.status) && isFollowupHoje(c));
}

/** Contatos com follow-up vencido (exclui status sem atividade). */
export function getAtividadesVencidas<T extends ContatoParaAtividade>(contatos: T[]): T[] {
  return contatos.filter((c) => !isContatoSemAtividade(c.status) && isFollowupVencido(c));
}

/** União de hoje + vencidas — mesma régua usada no card "Atividades de hoje" e na view /contatos?view=atividades-hoje. */
export function getAtividadesHojeEVencidas<T extends ContatoParaAtividade>(contatos: T[]): T[] {
  return contatos.filter((c) => !isContatoSemAtividade(c.status) && (isFollowupHoje(c) || isFollowupVencido(c)));
}

export type ResumoAtividadesDashboard = {
  total: number;
  hoje: number;
  vencidas: number;
};

/**
 * Resumo usado pelo card "Atividades de hoje" do Dashboard. Recebe `empresas` para
 * manter a mesma assinatura usada pelos demais indicadores agregados do Dashboard
 * (ex.: getIndicadoresEmpresa) — não usado no cálculo atual (só depende de contatos).
 */
export function getResumoAtividadesDashboard<T extends ContatoParaAtividade>(
  contatos: T[],
  _empresas: { id: string }[] = [],
): ResumoAtividadesDashboard {
  const hoje = getAtividadesDoDia(contatos).length;
  const vencidas = getAtividadesVencidas(contatos).length;
  return { total: hoje + vencidas, hoje, vencidas };
}

// Ordem de prioridade — índice menor = mais prioritário. Valor ausente/fora da lista vai para o final.
const RANK_SENIORIDADE = ["Diretor", "Head", "Superintendente", "Gerente", "Coordenador", "Especialista"];
const RANK_AREA = ["Operações", "Melhoria Contínua/Excelência Operacional", "Planejamento", "Projetos"];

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
export function getProximoContatoParaAbordagem<T extends ContatoParaAtividade>(contatosDaEmpresa: T[]): T | null {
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
