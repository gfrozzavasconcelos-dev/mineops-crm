// ---------------------------------------------------------------------------
// Régua oficial de Status de abordagem e normalização de status antigos/
// variações do Notion/CSV para essa régua — ver STATUS_CONTATO em constants.ts.
// Fonte única de verdade; não duplicar este mapeamento.
//
// "Convite enviado" é o status oficial para convite/conexão de LinkedIn enviado
// (substitui o extinto "Conectado"). "1º MENSAGEM ENVIADA" só deve ser usado quando
// uma mensagem de fato foi enviada — os dois são "abordado", mas nenhum dos dois
// é "conversa ativa".
//
// "1º MENSAGEM ENVIADA"/"2º MENSAGEM ENVIADA" renomeados nesta tarefa (antes
// "Mensagem enviada"/"Segunda mensagem enviada") — as grafias antigas continuam
// reconhecidas como alias de LEITURA abaixo (dado legado, CSV antigo, banco ainda
// não migrado), mas nunca aparecem como opção nova em nenhum select/botão.
// ---------------------------------------------------------------------------

export const STATUS_ABORDAGEM_OFICIAIS = [
  "Não abordado", "Convite enviado", "1º MENSAGEM ENVIADA", "2º MENSAGEM ENVIADA", "Respondeu", "Em conversa", "E-mail enviado",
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
  // deve virar "1º MENSAGEM ENVIADA" (esse foi o bug corrigido em tarefa anterior).
  "Convite enviado": [
    "Convite enviado", "Conectado", "Conexão aceita", "Convite enviado/conectado",
    "Convite aceito", "Conectado aguardando mensagem", "Convites enviados",
  ],
  // "Mensagem enviada" é a grafia ANTIGA deste status (renomeado nesta tarefa) —
  // mantida como alias de leitura para dado legado/CSV antigo, nunca como opção nova.
  "1º MENSAGEM ENVIADA": ["1º MENSAGEM ENVIADA", "Mensagem enviada", "Enviado", "Mensagem enviada LinkedIn", "Mensagens enviadas"],
  // "Segunda mensagem enviada" é a grafia ANTIGA (idem acima).
  "2º MENSAGEM ENVIADA": [
    "2º MENSAGEM ENVIADA", "Segunda mensagem enviada", "2a mensagem enviada", "Segunda mensagem", "Follow-up de mensagem enviado",
  ],
  "Respondeu": ["Respondeu", "Respondido", "Respondeu LinkedIn"],
  // Status oficial próprio (antes era só um alias mapeado para "Respondeu" —
  // corrigido nesta tarefa: "Em conversa" agora é seu próprio status, nunca mais
  // normalizado para outro).
  "Em conversa": ["Em conversa"],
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

/**
 * Exportadas para uso em filtros server-side (ex.: .in("status", STATUS_CONVERSA_ATIVA)).
 * Usada pelo card/página "Responderam" do Dashboard — regra própria, distinta da
 * régua de "Em conversa" (isContatoEmConversa, mais abaixo), que também considera
 * vínculo a negócio ativo e inclui "Cliente".
 */
export const STATUS_CONVERSA_ATIVA = [
  "Respondeu", "Em conversa", "E-mail enviado", "Apresentação enviada", "Follow-up necessário",
  "Reunião agendada", "Reunião realizada", "Oportunidade criada",
] as const;

/**
 * Status negativos/encerramento de CONTATO — fonte central única (não espalhar esta
 * lista pelo projeto). Sempre prevalece sobre qualquer outra condição de "em
 * conversa" (mesmo com histórico de resposta ou negócio ativo vinculado).
 */
export const STATUS_ENCERRADO = ["Sem interesse", "Sem fit", "Perdido"] as const;

/**
 * "Mensagens enviadas" (card do Dashboard e visão dedicada /mensagens-enviadas)
 * conta tudo que já avançou além de "Convite enviado" — um convite/conexão de
 * LinkedIn aceito ainda não significa que uma mensagem foi enviada.
 */
export const STATUS_MENSAGEM_OU_ALEM = [
  "1º MENSAGEM ENVIADA", "Respondeu", "E-mail enviado", "Apresentação enviada",
  "Follow-up necessário", "Reunião agendada", "Reunião realizada", "Oportunidade criada",
  "Sem interesse", "Sem fit", "Perdido", "Cliente",
] as const;

/**
 * Status de CONTATO que comprovam resposta/conversa EXPLÍCITA — deliberadamente
 * restrito a só estes 2 (revisão que corrigiu uma versão anterior desta régua, que
 * incluía indevidamente estágios comerciais avançados como "Reunião agendada",
 * "Oportunidade criada", "Cliente" e vínculo a negócio/oportunidade ativos, mesmo
 * sem o contato ter respondido). "E-mail enviado"/"Follow-up necessário" também
 * ficam de fora: nenhum dos dois comprova por si só que o contato respondeu (fazem
 * parte de STATUS_CONVERSA_ATIVA, uma régua diferente, usada só por "Responderam").
 * Usada por isContatoEmConversa() abaixo.
 */
export const STATUS_INDICA_RESPOSTA_EXPLICITA = ["Em conversa", "Respondeu"] as const;

export function isAbordado(status: string): boolean {
  return status !== "Não abordado";
}

export function isConversaAtiva(status: string): boolean {
  return (STATUS_CONVERSA_ATIVA as readonly string[]).includes(status);
}

export function isEncerrado(status: string): boolean {
  return (STATUS_ENCERRADO as readonly string[]).includes(status);
}

/**
 * Regra CENTRAL de "Em conversa" — única fonte usada pelo card "Em conversa ativa",
 * pela página dedicada /em-conversa, pelos indicadores de empresa com/sem conversa
 * ativa e por qualquer outro local que dependa dessa classificação (não duplicar
 * esta lógica em outro arquivo).
 *
 * Um contato só é "em conversa" quando o PRÓPRIO status comprova resposta/conversa
 * real (STATUS_INDICA_RESPOSTA_EXPLICITA: "Em conversa" ou "Respondeu"). Nunca por
 * inferência: vínculo a negócio ativo, vínculo a oportunidade, estágio comercial
 * avançado ("Reunião agendada", "Oportunidade criada", "Proposta enviada", "Em
 * negociação", "Cliente" etc.) NÃO fazem um contato entrar aqui sozinhos — esses
 * estágios continuam existindo e visíveis na tabela, só não alimentam este
 * indicador (revisão que corrigiu uma versão anterior desta função). Um status
 * negativo do próprio contato sempre vence. Esta função NUNCA altera
 * `contato.status` — só classifica; o estágio detalhado continua intacto na tabela.
 */
export function isContatoEmConversa(contato: { status: string }): boolean {
  if (isEncerrado(contato.status)) return false;
  return (STATUS_INDICA_RESPOSTA_EXPLICITA as readonly string[]).includes(contato.status);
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
 * (ex.: "Convite enviado", "1º MENSAGEM ENVIADA").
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
 * Empresa em conversa ativa: usa a mesma regra central isContatoEmConversa() para
 * cada contato vinculado — nenhuma régua divergente para empresas. Não considera o
 * campo `status` da empresa nem vínculo a negócio/oportunidade (ver situacaoEmpresa(),
 * régua diferente usada para o badge de "situação da abordagem").
 */
export function isEmpresaEmConversaAtiva(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.some((c) => isContatoEmConversa(c));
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
