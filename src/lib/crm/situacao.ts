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

// ---------------------------------------------------------------------------
// API centralizada nomeada por entidade (contato/empresa) — fonte única de
// verdade para os indicadores comerciais usados em Dashboard, Empresas,
// página individual da Empresa e Contatos. Não duplicar estas regras.
// ---------------------------------------------------------------------------

export function isContatoAbordado(contato: { status: string }): boolean {
  return isAbordado(contato.status);
}

export function isContatoNaoAbordado(contato: { status: string }): boolean {
  return !isAbordado(contato.status);
}

export function isContatoEmConversaAtiva(contato: { status: string }): boolean {
  return isConversaAtiva(contato.status);
}

export function isContatoEncerrado(contato: { status: string }): boolean {
  return isEncerrado(contato.status);
}

export type SituacaoContato = "nao_abordado" | "conversa_ativa" | "encerrado" | "abordado";

/**
 * Situação individual do contato. "abordado" cobre estágios intermediários que já
 * tiveram abordagem mas ainda não são conversa ativa nem encerramento
 * (ex.: "Mensagem enviada", "Conexão aceita").
 */
export function getSituacaoContato(contato: { status: string }): SituacaoContato {
  if (isContatoEncerrado(contato)) return "encerrado";
  if (isContatoEmConversaAtiva(contato)) return "conversa_ativa";
  if (isContatoNaoAbordado(contato)) return "nao_abordado";
  return "abordado";
}

/** Alias nomeado de contatosStats() — indicadores agregados de uma empresa a partir de seus contatos. */
export const getIndicadoresEmpresa = contatosStats;

export function isEmpresaSemContatos(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.length === 0;
}

/**
 * Empresa em conversa ativa: baseada SOMENTE no status dos contatos vinculados.
 * Não considera o campo `status` da empresa nem a tabela `oportunidades` — uma
 * oportunidade aberta sem nenhum contato em conversa ativa NÃO torna a empresa
 * "em conversa ativa" (ver situacaoEmpresa(), que é uma régua diferente, usada
 * para o badge de "situação da abordagem" e a próxima ação recomendada).
 */
export function isEmpresaEmConversaAtiva(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.some((c) => isConversaAtiva(c.status));
}

/** Empresa com contatos vinculados, porém nenhum em conversa ativa (empresas sem contato ficam de fora). */
export function isEmpresaSemConversaAtiva(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.length > 0 && !isEmpresaEmConversaAtiva(contatosDaEmpresa);
}

/** Empresa com contatos vinculados, mas nenhum abordado (todos "Não abordado"). Empresas sem contato ficam de fora. */
export function isEmpresaSemAbordagem(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.length > 0 && contatosDaEmpresa.every((c) => !isAbordado(c.status));
}

/** Empresa com pelo menos um contato abordado (status diferente de "Não abordado"). */
export function isEmpresaComContatosAbordados(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.some((c) => isAbordado(c.status));
}

/** Próxima ação recomendada para a empresa, a partir da mesma régua usada pelo badge de situação. */
export function getProximaAcaoEmpresa(
  contatosDaEmpresa: { status: string }[],
  oportunidadesDaEmpresa: { etapa: string }[] = [],
): string {
  return ACAO_RECOMENDADA[situacaoEmpresa(contatosDaEmpresa, oportunidadesDaEmpresa)];
}
