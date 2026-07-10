// ---------------------------------------------------------------------------
// Régua oficial de Status de abordagem e normalização de status antigos/
// variações do Notion/CSV para essa régua — ver STATUS_CONTATO em constants.ts.
// Fonte única de verdade; não duplicar este mapeamento.
//
// "Convite enviado" é o status oficial para convite/conexão de LinkedIn enviado
// (substitui o extinto "Conectado"). "Mensagem enviada" só deve ser usado quando
// uma mensagem de fato foi enviada — os dois são "abordado", mas nenhum dos dois
// é "conversa ativa".
// ---------------------------------------------------------------------------

export const STATUS_ABORDAGEM_OFICIAIS = [
  "Não abordado", "Convite enviado", "Mensagem enviada", "Segunda mensagem enviada", "Respondeu", "E-mail enviado",
  "Apresentação enviada", "Follow-up necessário", "Reunião agendada", "Reunião realizada",
  "Oportunidade criada", "Sem interesse", "Sem fit", "Perdido", "Cliente",
] as const;
export type StatusAbordagem = (typeof STATUS_ABORDAGEM_OFICIAIS)[number];

function normalizarChave(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const STATUS_ABORDAGEM_ALIASES: Record<StatusAbordagem, string[]> = {
  "Não abordado": [
    "Não abordado", "Não iniciado", "Iniciado", "A iniciar", "Sem abordagem", "Não abordado/iniciado",
  ],
  // "Conectado" (nome antigo) e variações de convite/conexão do LinkedIn — nunca
  // deve virar "Mensagem enviada" (esse foi o bug corrigido nesta tarefa).
  "Convite enviado": [
    "Convite enviado", "Conectado", "Conexão aceita", "Convite enviado/conectado",
    "Convite aceito", "Conectado aguardando mensagem", "Convites enviados",
  ],
  "Mensagem enviada": ["Mensagem enviada", "Enviado", "Mensagem enviada LinkedIn", "Mensagens enviadas"],
  "Segunda mensagem enviada": ["Segunda mensagem enviada", "2a mensagem enviada", "Segunda mensagem", "Follow-up de mensagem enviado"],
  // "Em conversa" é resíduo do modelo simplificado anterior — mapeado para
  // "Respondeu" (estágio inicial de conversa ativa) para não deixar contato órfão.
  "Respondeu": ["Respondeu", "Respondido", "Respondeu LinkedIn", "Em conversa"],
  "E-mail enviado": ["E-mail enviado", "Email enviado"],
  "Apresentação enviada": ["Apresentação enviada", "Apresentacao enviada"],
  "Follow-up necessário": [
    "Follow-up necessário", "Follow-up necessario", "Follow up necessario", "Follow up", "Follow-up",
  ],
  "Reunião agendada": ["Reunião agendada", "Reuniao agendada"],
  "Reunião realizada": ["Reunião realizada", "Reuniao realizada"],
  "Oportunidade criada": ["Oportunidade criada"],
  "Sem interesse": [
    "Sem interesse", "Não tem interesse", "Não têm interesse", "Não possui interesse", "Não demonstrou interesse",
  ],
  "Sem fit": ["Sem fit", "Fora do perfil", "Sem aderência", "Sem sinergia"],
  "Perdido": ["Perdido", "Fechado — Perdido", "Fechado - Perdido", "Cliente recusou", "Oportunidade perdida"],
  "Cliente": ["Cliente", "Ganho", "Fechado — Ganho", "Fechado - Ganho"],
};

const STATUS_ABORDAGEM_MAP = new Map<string, StatusAbordagem>();
for (const [oficial, variantes] of Object.entries(STATUS_ABORDAGEM_ALIASES)) {
  for (const v of variantes) STATUS_ABORDAGEM_MAP.set(normalizarChave(v), oficial as StatusAbordagem);
}

/**
 * Normaliza um status de abordagem antigo/variação (Notion, CSV, dado legado) para
 * um dos status oficiais. Nunca lança erro; valor vazio ou desconhecido cai no
 * fallback "Não abordado" (nunca perde o contato, nunca quebra a tela).
 */
export function normalizarStatusAbordagem(status: string | null | undefined): StatusAbordagem {
  if (!status) return "Não abordado";
  const chave = normalizarChave(status);
  if (!chave) return "Não abordado";
  return STATUS_ABORDAGEM_MAP.get(chave) ?? "Não abordado";
}

/**
 * true se o valor bate com algum alias conhecido — usado para relatar (sem quebrar)
 * quando um status caiu no fallback "Não abordado" por ser desconhecido, em vez de
 * já significar "não abordado" de fato.
 */
export function isStatusAbordagemReconhecido(status: string | null | undefined): boolean {
  if (!status) return false;
  const chave = normalizarChave(status);
  return chave !== "" && STATUS_ABORDAGEM_MAP.has(chave);
}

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

const ACAO_RECOMENDADA: Record<SituacaoEmpresa, string> = {
  sem_contatos: "Cadastrar ou importar contatos prioritários.",
  sem_abordagem: "Selecionar contato prioritário para primeira abordagem.",
  // "abordagem_iniciada" tem duas variações (Convite enviado vs Mensagem enviada)
  // tratadas à parte em getProximaAcaoEmpresa(); este texto é o fallback genérico.
  abordagem_iniciada: "Acompanhar resposta ou realizar follow-up.",
  conversa_ativa: "Avançar conversa comercial.",
  oportunidade_aberta: "Avançar negociação.",
  encerrada: "Revisar fit ou encerrar abordagem.",
};

/**
 * "Situação da abordagem" é um indicador calculado, independente do campo
 * manual `status` da empresa (que reflete decisão comercial, não abordagem).
 * Prioridade: oportunidade_aberta (algum contato "Oportunidade criada") >
 * conversa_ativa (algum outro status de conversa ativa) > encerrada
 * (todos abordados encerrados) > abordagem_iniciada (fallback).
 */
export function situacaoEmpresa(
  contatosDaEmpresa: { status: string }[],
  // Mantido por compatibilidade de assinatura com os call-sites existentes — não é
  // usado nesta régua, que depende só do status dos contatos.
  _oportunidadesDaEmpresa: { etapa: string }[] = [],
): SituacaoEmpresa {
  if (contatosDaEmpresa.length === 0) return "sem_contatos";

  const abordados = contatosDaEmpresa.filter((c) => isAbordado(c.status));
  if (abordados.length === 0) return "sem_abordagem";

  if (contatosDaEmpresa.some((c) => c.status === "Oportunidade criada")) return "oportunidade_aberta";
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
 * (ex.: "Convite enviado", "Mensagem enviada").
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
 * Empresa em conversa ativa: baseada SOMENTE no status dos contatos vinculados
 * (Respondeu, E-mail enviado, Apresentação enviada, Follow-up necessário, Reunião
 * agendada, Reunião realizada ou Oportunidade criada). Não considera o campo
 * `status` da empresa nem a tabela `oportunidades` (ver situacaoEmpresa(), régua
 * diferente usada para o badge de "situação da abordagem").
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

/**
 * Próxima ação recomendada para a empresa. Segue a régua de situacaoEmpresa(), com um
 * refinamento em "abordagem_iniciada": prioriza orientar sobre o contato "Convite
 * enviado" (aceitou conexão, ainda sem mensagem) antes do genérico "Mensagem
 * enviada" (aguardando resposta).
 */
export function getProximaAcaoEmpresa(
  contatosDaEmpresa: { status: string }[],
  oportunidadesDaEmpresa: { etapa: string }[] = [],
): string {
  const situacao = situacaoEmpresa(contatosDaEmpresa, oportunidadesDaEmpresa);
  if (situacao === "abordagem_iniciada") {
    if (contatosDaEmpresa.some((c) => c.status === "Convite enviado")) {
      return "Enviar primeira mensagem ao contato que aceitou o convite.";
    }
    return "Acompanhar resposta ou realizar follow-up.";
  }
  return ACAO_RECOMENDADA[situacao];
}
