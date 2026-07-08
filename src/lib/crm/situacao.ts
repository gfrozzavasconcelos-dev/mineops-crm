/** Exportadas para uso em filtros server-side (ex.: .in("status", STATUS_CONVERSA_ATIVA)). */
export const STATUS_CONVERSA_ATIVA = [
  "Respondeu", "E-mail enviado", "Apresentação enviada", "Follow-up necessário",
  "Reunião agendada", "Reunião realizada", "Oportunidade criada",
] as const;

export const STATUS_ENCERRADO = ["Sem interesse", "Sem fit", "Perdido"] as const;

export function isAbordado(status: string): boolean {
  return status !== "Não abordado";
}

export function isConversaAtiva(status: string): boolean {
  return (STATUS_CONVERSA_ATIVA as readonly string[]).includes(status);
}

export function isEncerrado(status: string): boolean {
  return (STATUS_ENCERRADO as readonly string[]).includes(status);
}

export type SituacaoEmpresa =
  | "sem_contatos"
  | "sem_abordagem"
  | "abordagem_iniciada"
  | "conversa_ativa"
  | "oportunidade_aberta"
  | "encerrada";

export const SITUACAO_LABEL: Record<SituacaoEmpresa, string> = {
  sem_contatos: "Sem contatos",
  sem_abordagem: "Sem abordagem",
  abordagem_iniciada: "Abordagem iniciada",
  conversa_ativa: "Conversa ativa",
  oportunidade_aberta: "Oportunidade aberta",
  encerrada: "Encerrada / sem fit",
};

export const ACAO_RECOMENDADA: Record<SituacaoEmpresa, string> = {
  sem_contatos: "Cadastrar ou importar contatos desta empresa.",
  sem_abordagem: "Selecionar contato prioritário para primeira abordagem.",
  abordagem_iniciada: "Tentar novo contato ou fazer follow-up.",
  conversa_ativa: "Manter acompanhamento e registrar próxima ação.",
  oportunidade_aberta: "Acompanhar oportunidade comercial.",
  encerrada: "Avaliar nova abordagem com outro decisor ou pausar empresa.",
};

/**
 * "Situação da abordagem" é um indicador calculado, independente do campo
 * manual `status` da empresa (que reflete decisão comercial, não abordagem).
 */
export function situacaoEmpresa(
  contatosDaEmpresa: { status: string }[],
  oportunidadesDaEmpresa: { etapa: string }[] = [],
): SituacaoEmpresa {
  if (contatosDaEmpresa.length === 0) return "sem_contatos";

  const abordados = contatosDaEmpresa.filter((c) => isAbordado(c.status));
  if (abordados.length === 0) return "sem_abordagem";

  const temOportunidadeAberta =
    contatosDaEmpresa.some((c) => c.status === "Oportunidade criada") ||
    oportunidadesDaEmpresa.some((o) => !["Ganho", "Perdido"].includes(o.etapa));
  if (temOportunidadeAberta) return "oportunidade_aberta";

  if (contatosDaEmpresa.some((c) => isConversaAtiva(c.status))) return "conversa_ativa";

  const todosEncerrados = abordados.every((c) => isEncerrado(c.status));
  if (todosEncerrados) return "encerrada";

  return "abordagem_iniciada";
}

export function temConversaAtiva(situacao: SituacaoEmpresa): boolean {
  return situacao === "conversa_ativa" || situacao === "oportunidade_aberta";
}

export function contatosStats(contatosDaEmpresa: { status: string }[]) {
  const total = contatosDaEmpresa.length;
  const abordados = contatosDaEmpresa.filter((c) => isAbordado(c.status)).length;
  return {
    total,
    abordados,
    naoAbordados: total - abordados,
    conversaAtiva: contatosDaEmpresa.filter((c) => isConversaAtiva(c.status)).length,
    encerrados: contatosDaEmpresa.filter((c) => isEncerrado(c.status)).length,
  };
}
