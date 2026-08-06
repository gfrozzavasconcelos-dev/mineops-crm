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
  "Não abordado",
  "Convite enviado",
  "Conectado",
  "Não aceitou",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "Respondeu",
  "Em conversa",
  "E-mail enviado",
  "Apresentação enviada",
  "Follow-up necessário",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Perdido",
  "Cliente",
] as const;
export type StatusAbordagem = (typeof STATUS_ABORDAGEM_OFICIAIS)[number];

/**
 * Motivos estruturados da perda de um contato/oportunidade/negócio (checkboxes do
 * MotivoPerdaDialog — seleção múltipla). "Sem fit", "Sem interesse" e "Sem resposta"
 * deixaram de ser STATUS de contato nesta tarefa — passam a ser MOTIVOS de "Perdido"
 * (motivo estruturado, não texto livre). O campo de observação complementar
 * continua sendo a coluna já existente `motivo_perda` (texto livre) — não criamos
 * uma coluna nova só para isso, reaproveitando o que já existe.
 */
export const MOTIVOS_PERDA = [
  "sem_fit",
  "sem_interesse",
  "sem_resposta",
  "concorrente",
  "orcamento_cancelado",
  "projeto_suspenso",
  "saiu_da_empresa",
  "nao_e_decisor",
  "solucao_interna",
  "outro",
] as const;
export type MotivoPerda = (typeof MOTIVOS_PERDA)[number];

export const MOTIVO_PERDA_LABEL: Record<MotivoPerda, string> = {
  sem_fit: "Sem fit",
  sem_interesse: "Sem interesse",
  sem_resposta: "Sem resposta",
  concorrente: "Optou por concorrente",
  orcamento_cancelado: "Orçamento cancelado ou indisponível",
  projeto_suspenso: "Projeto suspenso ou adiado",
  saiu_da_empresa: "Contato deixou a empresa",
  nao_e_decisor: "Não é o decisor",
  solucao_interna: "Solução desenvolvida internamente",
  outro: "Outro",
};

/**
 * Valida a seleção de motivos estruturados de perda — exige pelo menos 1 marcado,
 * entre os valores oficiais de MOTIVOS_PERDA (nunca aceita texto livre no lugar de
 * um motivo estruturado). Fonte única, usada pelo MotivoPerdaDialog e por qualquer
 * formulário que edite perda_motivos diretamente.
 */
export function isPerdaMotivosValido(motivos: readonly string[] | null | undefined): boolean {
  if (!motivos || motivos.length === 0) return false;
  return motivos.every((m) => (MOTIVOS_PERDA as readonly string[]).includes(m));
}

function normalizarChave(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Exportado (só nesta tarefa) para scripts/statusSync.ts poder ler a fonte
// real e regenerar o bloco equivalente em "LinkedIn Profile Extension/linkedin-utils.js"
// — ver npm run sync:extension-status. Continua sendo a fonte única real;
// nunca editar o bloco gerado na extensão diretamente.
export const STATUS_ABORDAGEM_ALIASES: Record<StatusAbordagem, string[]> = {
  "Não abordado": [
    "Não abordado",
    "Não iniciado",
    "Iniciado",
    "A iniciar",
    "Sem abordagem",
    "Não abordado/iniciado",
  ],
  // "Conectado" volta a ser status oficial próprio nesta tarefa (decisão que
  // substitui a nota anterior aqui, que normalizava "Conectado"/"Conexão aceita"
  // para "Convite enviado" — ver alias dedicado abaixo). "Convite enviado" nunca
  // deve virar "1º MENSAGEM ENVIADA" diretamente (bug corrigido em tarefa anterior).
  "Convite enviado": ["Convite enviado", "Convite enviado/conectado", "Convites enviados"],
  // "Conectado" = aceitou a conexão do LinkedIn, ainda sem mensagem enviada.
  Conectado: ["Conectado", "Conexão aceita", "Convite aceito", "Conectado aguardando mensagem"],
  // "Não aceitou" = verificado e ainda sem aceite até a data da checagem.
  "Não aceitou": [
    "Não aceitou",
    "Nao aceitou",
    "Convite não aceito",
    "Convite recusado",
    "Ainda não aceitou",
  ],
  // "Mensagem enviada" é a grafia ANTIGA deste status (renomeado nesta tarefa) —
  // mantida como alias de leitura para dado legado/CSV antigo, nunca como opção nova.
  "1º MENSAGEM ENVIADA": [
    "1º MENSAGEM ENVIADA",
    "Mensagem enviada",
    "Enviado",
    "Mensagem enviada LinkedIn",
    "Mensagens enviadas",
  ],
  // "Segunda mensagem enviada" é a grafia ANTIGA (idem acima).
  "2º MENSAGEM ENVIADA": [
    "2º MENSAGEM ENVIADA",
    "Segunda mensagem enviada",
    "2a mensagem enviada",
    "Segunda mensagem",
    "Follow-up de mensagem enviado",
  ],
  Respondeu: ["Respondeu", "Respondido", "Respondeu LinkedIn"],
  // Status oficial próprio (antes era só um alias mapeado para "Respondeu" —
  // corrigido nesta tarefa: "Em conversa" agora é seu próprio status, nunca mais
  // normalizado para outro).
  "Em conversa": ["Em conversa"],
  "E-mail enviado": ["E-mail enviado", "Email enviado"],
  "Apresentação enviada": ["Apresentação enviada", "Apresentacao enviada"],
  "Follow-up necessário": [
    "Follow-up necessário",
    "Follow-up necessario",
    "Follow up necessario",
    "Follow up",
    "Follow-up",
  ],
  "Reunião agendada": ["Reunião agendada", "Reuniao agendada"],
  "Reunião realizada": ["Reunião realizada", "Reuniao realizada"],
  "Oportunidade criada": ["Oportunidade criada"],
  // "Sem interesse" e "Sem fit" deixaram de ser status oficiais nesta tarefa (agora
  // são MOTIVOS estruturados de "Perdido" — ver MOTIVOS_PERDA) — qualquer dado antigo/
  // CSV com esses valores (ou variações) normaliza para "Perdido" a partir de agora,
  // nunca mais como opção nova. O motivo específico (sem_fit/sem_interesse) só é
  // recuperável via backfill dedicado (ver scripts/backfill-perdidos-contatos.ts),
  // não por esta normalização de leitura (que só resolve o status, não o motivo).
  Perdido: [
    "Perdido",
    "Fechado — Perdido",
    "Fechado - Perdido",
    "Cliente recusou",
    "Oportunidade perdida",
    "Sem interesse",
    "Não tem interesse",
    "Não têm interesse",
    "Não possui interesse",
    "Não demonstrou interesse",
    "Sem fit",
    "Fora do perfil",
    "Sem aderência",
    "Sem sinergia",
  ],
  Cliente: ["Cliente", "Ganho", "Fechado — Ganho", "Fechado - Ganho"],
};

const STATUS_ABORDAGEM_MAP = new Map<string, StatusAbordagem>();
for (const [oficial, variantes] of Object.entries(STATUS_ABORDAGEM_ALIASES)) {
  for (const v of variantes)
    STATUS_ABORDAGEM_MAP.set(normalizarChave(v), oficial as StatusAbordagem);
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
 * Fonte ÚNICA de "conversa ativa" — usada pelo card "Responderam", pelo card
 * "Em conversa ativa" do Dashboard, pela página dedicada /em-conversa, pelos
 * indicadores de empresa (isEmpresaEmConversaAtiva) e pela página da Empresa
 * (agruparContatosEmpresa). Nenhum outro lugar deve comparar strings de status
 * para decidir "conversa ativa" — sempre importar isConversaAtiva/esta lista.
 *
 * Unificação (correção desta tarefa): existia uma segunda régua, mais estreita
 * (STATUS_INDICA_RESPOSTA_EXPLICITA/isContatoEmConversa, só "Em conversa" e
 * "Respondeu"), usada exclusivamente pelo card "Em conversa ativa" do Dashboard
 * e por /em-conversa — removida. O card do Dashboard passa a contar MAIS
 * contatos do que antes (também Reunião agendada/realizada, Apresentação
 * enviada, E-mail enviado, Follow-up necessário, Oportunidade criada), mudança
 * de comportamento deliberada e pedida explicitamente nesta tarefa, para nunca
 * mais haver duas réguas divergentes de "conversa ativa" no mesmo produto.
 */
export const STATUS_CONVERSA_ATIVA = [
  "Respondeu",
  "Em conversa",
  "E-mail enviado",
  "Apresentação enviada",
  "Follow-up necessário",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
] as const;

/**
 * Status negativos/encerramento de CONTATO — fonte central única (não espalhar esta
 * lista pelo projeto). Sempre prevalece sobre qualquer outra condição de "em
 * conversa" (mesmo com histórico de resposta ou negócio ativo vinculado).
 *
 * "Perdido" é o único status oficial de encerramento por perda desde esta tarefa
 * ("Sem interesse"/"Sem fit" deixaram de ser status — agora são motivos
 * estruturados de "Perdido", ver MOTIVOS_PERDA). "Sem interesse"/"Sem fit" ainda
 * aparecem AQUI só como rede de segurança transitória: contatos existentes que
 * ainda tenham esses valores gravados literalmente em `contatos.status` (dado
 * antigo, antes do backfill de migração — ver scripts/backfill-perdidos-contatos.ts,
 * dry-run preparado, aguardando autorização) continuam sendo tratados como
 * encerrados até o backfill rodar. Depois do backfill aplicado, remover os dois
 * valores legados desta lista (fica só ["Perdido"]).
 */
export const STATUS_ENCERRADO = ["Perdido", "Sem interesse", "Sem fit"] as const;

/**
 * "Mensagens enviadas" (card do Dashboard e visão dedicada /mensagens-enviadas, e
 * também usada nesta tarefa para "Contatos já abordados" na página da Empresa —
 * ver agruparContatosEmpresa) conta tudo que já avançou além de "Convite
 * enviado"/"Conectado"/"Não aceitou" — um convite/conexão de LinkedIn aceito
 * ainda não significa que uma mensagem foi enviada. "2º MENSAGEM ENVIADA" foi
 * adicionada nesta tarefa (lacuna encontrada: a lista já incluía "1º MENSAGEM
 * ENVIADA", mas não a etapa seguinte da mesma cadência — inconsistência corrigida
 * aqui, muda a contagem de "Mensagens enviadas" para contatos hoje em "2º
 * MENSAGEM ENVIADA").
 */
export const STATUS_MENSAGEM_OU_ALEM = [
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "Respondeu",
  // "Em conversa" faltava aqui — mesma lacuna de "2º MENSAGEM ENVIADA" acima,
  // encontrada pela paridade dos cards de contato do Dashboard. Sem ela,
  // "Responderam" (que usa STATUS_CONVERSA_ATIVA, onde "Em conversa" está)
  // podia ficar MAIOR que "Mensagens enviadas" na mesma tela — um número
  // impossível: não se está em conversa sem ter enviado mensagem.
  "Em conversa",
  "E-mail enviado",
  "Apresentação enviada",
  "Follow-up necessário",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Sem interesse",
  "Sem fit",
  "Perdido",
  "Cliente",
] as const;

/**
 * Contato que SAIU de "Não abordado" — ou seja, alguma ação já foi tomada
 * (convite, conexão, mensagem...). NÃO significa abordagem comercial.
 *
 * Renomeado de `isAbordado` na correção conceitual de 2026-08-04: o nome antigo
 * afirmava "abordado" para quem só recebeu convite de conexão, e era essa a
 * conflação central do modelo antigo. Para "foi abordado comercialmente?" use
 * `isAbordagemComercialConfirmada` — nunca esta função.
 */
export function isContatoIniciado(status: string): boolean {
  return status !== "Não abordado";
}

// ---------------------------------------------------------------------------
// ABORDAGEM COMERCIAL — régua conceitual corrigida em 2026-08-04
//
// REGRA FUNDAMENTAL (confirmada pelo negócio): estar conectado não é ter
// recebido mensagem, e receber mensagem de apresentação NÃO é ter sido abordado
// comercialmente. Abordagem comercial exige convite OBJETIVO para reunião,
// conversa, demonstração, diagnóstico ou próximo passo comercial concreto.
//
// Como `contatos.status` é uma coluna única que não registra o TEOR da mensagem,
// o status legado às vezes não permite decidir. Por isso a partição é de TRÊS
// vias, e o caso "não sei" é explícito em vez de virar um "sim" otimista (que
// era o comportamento antigo) ou um "não" que esconde informação.
//
// A partição abaixo é COMPLETA e SEM SOBREPOSIÇÃO sobre STATUS_ABORDAGEM_OFICIAIS
// — garantido por teste.
// ---------------------------------------------------------------------------

/**
 * Abordagem comercial COMPROVADA pelo próprio status: só estados que não
 * existiriam sem um convite objetivo já aceito ou superado.
 */
export const STATUS_ABORDAGEM_COMERCIAL_CONFIRMADA = [
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
] as const;

/**
 * Pode ter havido abordagem comercial, mas o status não prova. Nunca contar como
 * abordado nem como não abordado — é a fila de revisão manual (decisões D2/D3).
 *
 * - "2º MENSAGEM ENVIADA": pode ser retomada da apresentação OU convite objetivo.
 * - "E-mail enviado": não se sabe o teor (D2).
 * - "Respondeu"/"Em conversa": não se sabe a QUE o contato respondeu (D3).
 * - "Follow-up necessário": é lembrete, não etapa.
 * - "Perdido": pode ter sido perdido logo depois da apresentação.
 */
export const STATUS_ABORDAGEM_COMERCIAL_INDETERMINADA = [
  "2º MENSAGEM ENVIADA",
  "E-mail enviado",
  "Respondeu",
  "Em conversa",
  "Follow-up necessário",
  "Perdido",
] as const;

/**
 * Complemento das duas listas acima — derivado, nunca digitado à mão, para que a
 * partição continue completa se a régua mudar.
 *
 * Existe para os LINKS de tela poderem filtrar exatamente o mesmo conjunto que o
 * contador mostra. Sem isso o card dizia um número e o link abria outro conjunto
 * (defeito real encontrado na revisão de 2026-08-05: o card "Ainda não
 * abordados" passou a incluir 1º MENSAGEM/Apresentação enviada, mas o link
 * continuava com a lista antiga de 4 status).
 */
export const STATUS_SEM_ABORDAGEM_COMERCIAL = STATUS_ABORDAGEM_OFICIAIS.filter(
  (s) =>
    !(STATUS_ABORDAGEM_COMERCIAL_CONFIRMADA as readonly string[]).includes(s) &&
    !(STATUS_ABORDAGEM_COMERCIAL_INDETERMINADA as readonly string[]).includes(s),
);

export function isAbordagemComercialConfirmada(status: string): boolean {
  return (STATUS_ABORDAGEM_COMERCIAL_CONFIRMADA as readonly string[]).includes(status);
}

export function isAbordagemComercialIndeterminada(status: string): boolean {
  return (STATUS_ABORDAGEM_COMERCIAL_INDETERMINADA as readonly string[]).includes(status);
}

/**
 * Comprovadamente SEM abordagem comercial — inclui "1º MENSAGEM ENVIADA" e
 * "Apresentação enviada" (decisão D1: apresentação não é abordagem).
 */
export function isSemAbordagemComercial(status: string): boolean {
  return !isAbordagemComercialConfirmada(status) && !isAbordagemComercialIndeterminada(status);
}

/**
 * Régua de SITUAÇÃO COMERCIAL (decisão D9), derivada apenas do status legado.
 *
 * Fase A: derivação por status, porque as colunas dedicadas de conexão/
 * apresentação/abordagem ainda não existem (Fase B). Quando existirem, esta
 * função passa a ler delas — os call-sites não mudam.
 *
 * Nunca afirma abordagem que o dado não comprova: para os status
 * indeterminados, devolve a situação mais conservadora e quem exibe deve
 * consultar `isAbordagemComercialIndeterminada` para sinalizar a dúvida.
 */
export const SITUACOES_COMERCIAIS = [
  "Sem abordagem comercial",
  "Abordado",
  "Em conversa",
  "Em qualificação",
  "Reunião agendada",
  "Convertido em oportunidade",
  "Encerrado",
  "Cliente",
] as const;
export type SituacaoComercial = (typeof SITUACOES_COMERCIAIS)[number];

export function situacaoComercialPorStatus(status: string): SituacaoComercial {
  switch (status) {
    case "Cliente":
      return "Cliente";
    case "Perdido":
      return "Encerrado";
    case "Oportunidade criada":
      return "Convertido em oportunidade";
    case "Reunião agendada":
      return "Reunião agendada";
    case "Reunião realizada":
      // D9 não tem "Reunião realizada": depois da reunião o contato está sendo
      // qualificado.
      return "Em qualificação";
    case "Respondeu":
    case "Em conversa":
      // D3: migram para "Em conversa"; a existência de abordagem comercial
      // permanece indeterminada.
      return "Em conversa";
    default:
      // Não abordado, Convite enviado, Conectado, Não aceitou,
      // 1º/2º MENSAGEM ENVIADA, E-mail enviado, Apresentação enviada,
      // Follow-up necessário.
      return "Sem abordagem comercial";
  }
}

export function isConversaAtiva(status: string): boolean {
  return (STATUS_CONVERSA_ATIVA as readonly string[]).includes(status);
}

export function isEncerrado(status: string): boolean {
  return (STATUS_ENCERRADO as readonly string[]).includes(status);
}

/**
 * Status de EMPRESA (campo `empresas.status`, régua própria STATUS_EMPRESA — não
 * confundir com a Situação derivada dos contatos, classificarSituacaoEmpresa) sem
 * mais ação comercial pendente: "Sem fit" (desfecho negativo) e "Cliente" (desfecho
 * positivo, já convertida). Mesma semântica de isContatoSemAtividade (atividades.ts:
 * STATUS_ENCERRADO + "Cliente"), adaptada à régua própria de empresa — usada para
 * excluir empresas encerradas/convertidas do card "Alta prioridade" (Dashboard),
 * que nunca deve contar registros sem relevância operacional.
 */
export const STATUS_EMPRESA_SEM_ATIVIDADE = ["Sem fit", "Cliente"] as const;

export function isEmpresaSemAtividadeComercial(empresa: { status: string }): boolean {
  return (STATUS_EMPRESA_SEM_ATIVIDADE as readonly string[]).includes(empresa.status);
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

  const abordados = contatosDaEmpresa.filter((c) => isContatoIniciado(c.status));
  if (abordados.length === 0) return "sem_abordagem";

  if (contatosDaEmpresa.some((c) => c.status === "Oportunidade criada"))
    return "oportunidade_aberta";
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
  const abordados = contatosDaEmpresa.filter((c) => isContatoIniciado(c.status)).length;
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
  return isContatoIniciado(contato.status);
}

export function isContatoNaoAbordado(contato: { status: string }): boolean {
  return !isContatoIniciado(contato.status);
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
 * Empresa em conversa ativa: usa a MESMA regra ampla isConversaAtiva()/
 * STATUS_CONVERSA_ATIVA já aplicada no card "Contatos em conversa ativa" da
 * página da Empresa (ver agruparContatosEmpresa) — fonte única, nenhuma régua
 * divergente entre página da Empresa, Dashboard e listagens filtradas.
 *
 * Não considera o campo `status` da empresa nem vínculo a negócio/oportunidade
 * (ver situacaoEmpresa(), régua diferente usada para o badge de "situação da
 * abordagem").
 */
export function isEmpresaEmConversaAtiva(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.some((c) => isConversaAtiva(c.status));
}

/** Empresa com contatos vinculados, porém nenhum em conversa ativa (empresas sem contato ficam de fora). */
export function isEmpresaSemConversaAtiva(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.length > 0 && !isEmpresaEmConversaAtiva(contatosDaEmpresa);
}

/**
 * Empresa com pelo menos um contato em "abordagem em andamento" — mesma
 * classificação centralizada em isContatoComunicacaoEmAndamento (acima), fonte
 * única também usada pelo card "Contatos já abordados — em andamento" da
 * página da Empresa. Conta cada empresa uma única vez mesmo com vários
 * contatos nessa situação (some() é booleano, não soma ocorrências).
 */
export function isEmpresaComAbordagemEmAndamento(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.some((c) => isContatoComunicacaoEmAndamento(c.status));
}

/**
 * Empresa sem nenhum contato em conversa ativa E sem nenhum contato em
 * "abordagem em andamento" — card "Sem abordagem em andamento" do Dashboard.
 *
 * Correção (achado desta tarefa, CRÍTICO): a versão anterior desta função
 * era só `!isEmpresaComAbordagemEmAndamento(contatos)`, sem checar conversa
 * ativa. `isContatoComunicacaoEmAndamento` exclui explicitamente status de
 * conversa ativa (`if (isConversaAtiva(status)) return false;`) — então uma
 * empresa com um contato "Em conversa" tinha `isEmpresaComAbordagemEmAndamento
 * === false` (nenhum contato bate "abordagem em andamento", já que o único
 * contato está em conversa, não nesse estágio) e por isso
 * `isEmpresaSemAbordagemEmAndamento` retornava `true` — uma empresa EM
 * CONVERSA aparecia em "Sem abordagem em andamento" (card e
 * `/empresas?view=sem-abordagem`). Corrigido para espelhar EXATAMENTE a
 * mesma prioridade de classificarSituacaoEmpresa (EM CONVERSA > EM ABORDAGEM
 * > SEM ABORDAGEM) — a view "sem-abordagem" agora contém exatamente as
 * empresas cuja coluna Situação é "SEM ABORDAGEM", nunca "EM CONVERSA" nem
 * "EM ABORDAGEM".
 *
 * Sem exigência de `length > 0`: uma empresa sem nenhum contato cadastrado
 * também não tem, trivialmente, nenhum contato em conversa ativa nem em
 * abordagem em andamento — continua incluída.
 */
export function isEmpresaSemAbordagemEmAndamento(contatosDaEmpresa: { status: string }[]): boolean {
  return (
    !isEmpresaEmConversaAtiva(contatosDaEmpresa) &&
    !isEmpresaComAbordagemEmAndamento(contatosDaEmpresa)
  );
}

/** Empresa com pelo menos um contato abordado (status diferente de "Não abordado"). */
export function isEmpresaComContatosAbordados(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.some((c) => isContatoIniciado(c.status));
}

/**
 * "Empresas não mapeadas" (Dashboard, renomeado nesta tarefa de "Empresas sem
 * contatos") — depende exclusivamente do atributo `empresas.mapeada`, nunca da
 * quantidade de contatos vinculados. Qualquer valor não estritamente `true`
 * (false, null, undefined) conta como "não mapeada" — comportamento seguro
 * para valores nulos, mesmo a coluna sendo NOT NULL DEFAULT false no banco.
 */
export function isEmpresaNaoMapeada(empresa: { mapeada?: boolean | null }): boolean {
  return empresa.mapeada !== true;
}

export const SITUACAO_CONTATOS_VALORES = ["EM CONVERSA", "EM ABORDAGEM", "SEM ABORDAGEM"] as const;
export type SituacaoContatosEmpresa = (typeof SITUACAO_CONTATOS_VALORES)[number];

/**
 * Coluna "Situação" da listagem de Empresas — calculada EXCLUSIVAMENTE a partir
 * dos mesmos grupos de contato que alimentam os cards da página individual da
 * Empresa (agruparContatosEmpresa: "Contatos em conversa ativa" e "Contatos já
 * abordados — em andamento"), nunca do campo `status` da própria empresa. Fonte
 * única — reutiliza isEmpresaEmConversaAtiva/isEmpresaComAbordagemEmAndamento,
 * já usadas pelo Dashboard e pelos filtros de /empresas, para nunca divergir.
 *
 * Prioridade (uma empresa nunca recebe mais de um valor):
 * 1. EM CONVERSA — pelo menos um contato em conversa ativa (mesmo que também
 *    tenha contato em abordagem em andamento).
 * 2. EM ABORDAGEM — sem contato em conversa ativa, mas com pelo menos um
 *    contato em abordagem em andamento.
 * 3. SEM ABORDAGEM — nenhum contato em conversa ativa nem em abordagem em
 *    andamento. Inclui empresa sem nenhum contato, empresa só com contatos
 *    ainda não abordados e empresa só com contatos encerrados/fechados/perdidos.
 */
export function classificarSituacaoEmpresa(
  contatosDaEmpresa: { status: string }[],
): SituacaoContatosEmpresa {
  if (isEmpresaEmConversaAtiva(contatosDaEmpresa)) return "EM CONVERSA";
  if (isEmpresaComAbordagemEmAndamento(contatosDaEmpresa)) return "EM ABORDAGEM";
  return "SEM ABORDAGEM";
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
    // "Conectado" (aceitou a conexão, ainda sem mensagem) tem prioridade sobre o
    // genérico "Convite enviado" (aceite ainda pendente de verificação).
    if (contatosDaEmpresa.some((c) => c.status === "Conectado")) {
      return "Enviar primeira mensagem ao contato que aceitou o convite.";
    }
    if (
      contatosDaEmpresa.some((c) => c.status === "Convite enviado" || c.status === "Não aceitou")
    ) {
      return "Verificar se o convite de conexão foi aceito.";
    }
    return "Acompanhar resposta ou realizar follow-up.";
  }
  return ACAO_RECOMENDADA[situacao];
}

/**
 * Status de CONTATO sem mais atividade comercial prevista — mesmo conceito de
 * STATUS_SEM_ATIVIDADE (atividades.ts), reproduzido aqui (sem importar
 * atividades.ts, que já depende deste arquivo) para evitar import circular.
 * Não duplicar a lista em si: ambas derivam de STATUS_ENCERRADO + "Cliente".
 */
function isContatoSemAtividadeComercial(status: string): boolean {
  return isEncerrado(status) || status === "Cliente";
}

/**
 * "COMUNICAÇÃO em andamento" — o contato já recebeu alguma mensagem
 * (STATUS_MENSAGEM_OU_ALEM), mas ainda não é conversa ativa nem encerramento.
 *
 * ATENÇÃO AO NOME (revisão de 2026-08-05): esta função mede COMUNICAÇÃO, não
 * abordagem comercial. A maioria dos status que ela inclui — "1º MENSAGEM
 * ENVIADA", "2º MENSAGEM ENVIADA", "E-mail enviado" — é apresentação ou
 * indeterminado, nunca abordagem confirmada. O nome antigo
 * (`isContatoComunicacaoEmAndamento`) e os rótulos de tela que diziam "Contatos já
 * abordados — em andamento" afirmavam abordagem que o dado não sustenta.
 *
 * O COMPORTAMENTO é idêntico ao anterior (mesma lista, mesmas exclusões) — só o
 * nome e os rótulos passaram a dizer a verdade. Para "foi abordado
 * comercialmente?" use isAbordagemComercialConfirmada.
 */
export function isContatoComunicacaoEmAndamento(status: string): boolean {
  if (isConversaAtiva(status)) return false;
  if (!(STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(status)) return false;
  return !isContatoSemAtividadeComercial(status);
}

/**
 * Recebeu ALGUMA mensagem (apresentação, follow-up, e-mail...) ou já foi além.
 *
 * Renomeado de `isAbordagemEfetiva` em 2026-08-04: o nome antigo chamava de
 * "abordagem comercial efetiva" o que é, na maioria dos casos, apenas mensagem
 * de apresentação — a conflação que a correção conceitual desfez. A LISTA é a
 * mesma (STATUS_MENSAGEM_OU_ALEM); só o significado do nome foi corrigido.
 *
 * Continua sendo a régua certa para "Mensagens enviadas" (card do Dashboard,
 * /mensagens-enviadas): uma apresentação É uma mensagem enviada. NÃO usar para
 * decidir abordagem comercial.
 */
export function isMensagemEnviadaOuAlem(status: string): boolean {
  return (STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(status);
}

/**
 * Card "Já abordados" — passa a contar SOMENTE abordagem comercial COMPROVADA
 * (decisão D5, correção de 2026-08-04).
 *
 * MUDANÇA DE CONTAGEM DELIBERADA: antes esta função era `isAbordagemEfetiva`,
 * que incluía "1º MENSAGEM ENVIADA", "Apresentação enviada", "E-mail enviado",
 * "Respondeu" e "Em conversa". O número CAI, e cai de propósito — os contadores
 * antigos estavam conceitualmente superestimados. Os casos que o status não
 * permite decidir NÃO voltam para "já abordado": ficam visíveis por
 * isContatoAbordagemIndeterminada, para revisão manual.
 */
export function isContatoJaAbordado(contato: { status: string }): boolean {
  return isAbordagemComercialConfirmada(contato.status);
}

/**
 * Card "Ainda não abordados" — comprovadamente sem abordagem comercial.
 * Inclui quem só está conectado, quem recebeu apresentação e quem recebeu
 * follow-up da apresentação.
 *
 * NÃO é o complemento de isContatoJaAbordado: os status indeterminados não
 * entram em nenhum dos dois (ver isContatoAbordagemIndeterminada). Afirmar
 * "ainda não abordado" para um contato que talvez tenha sido abordado seria o
 * mesmo erro do modelo antigo, só invertido.
 */
export function isContatoAindaNaoAbordado(contato: { status: string }): boolean {
  return isSemAbordagemComercial(contato.status);
}

/** Contato cujo status não permite decidir se houve abordagem comercial — fila de revisão manual. */
export function isContatoAbordagemIndeterminada(contato: { status: string }): boolean {
  return isAbordagemComercialIndeterminada(contato.status);
}

/**
 * Card "Conectados" — status literal "Conectado" (conexão aceita), independente
 * de já ter recebido mensagem ou não. Dimensão própria: um contato "Conectado"
 * sem mensagem conta aqui E em isContatoAindaNaoAbordado ao mesmo tempo — os
 * cards não somam para o total de contatos, cada um mede uma coisa diferente.
 */
export function isContatoConectado(contato: { status: string }): boolean {
  return contato.status === "Conectado";
}

export type GruposContatosEmpresa<T> = {
  naoAbordados: T[];
  conectados: T[];
  abordadosAtivos: T[];
  abordadosEncerrados: T[];
  conversaAtiva: T[];
};

/**
 * Classificação dos contatos de uma empresa nos 5 BLOCOS DE LISTA exibidos na
 * página da Empresa (cada contato aparece numa única lista, para a página não
 * repetir o mesmo contato em duas seções) — fonte única, não duplicar esta
 * lógica em outro componente/página.
 *
 * Os NÚMEROS dos cards do topo da página NÃO usam mais o tamanho destes
 * grupos para "Ainda não abordados"/"Conectados"/"Já abordados" — esses 3
 * cards são dimensões independentes que podem se sobrepor (ver
 * isContatoAindaNaoAbordado/isContatoConectado/isContatoJaAbordado acima;
 * Seção 7/9 da tarefa: um contato "Conectado" sem mensagem conta ao mesmo
 * tempo em "Conectados" E em "Ainda não abordados"). Esta função continua
 * sendo a fonte única só para QUAL BLOCO DE LISTA exibir cada contato — nunca
 * para os contadores desses 3 cards especificamente. "conversaAtiva" nos
 * cards ainda usa exatamente este grupo (sem divergência).
 *
 * Partição COMPLETA e SEM sobreposição de STATUS_ABORDAGEM_OFICIAIS, nesta ordem
 * de prioridade (cada contato cai em exatamente um grupo):
 * 1. conversaAtiva — isConversaAtiva(status) (mesma régua já usada nesta página
 *    antes desta tarefa: Respondeu, Em conversa, E-mail enviado, Apresentação
 *    enviada, Follow-up necessário, Reunião agendada, Reunião realizada,
 *    Oportunidade criada). Sempre prevalece sobre "já abordado".
 * 2. conectados — status === "Conectado" exclusivamente (card próprio; nunca
 *    duplicado em "ainda não abordados" nem em "já abordados").
 * 3. naoAbordados — "Não abordado", "Convite enviado", "Não aceitou": nenhum dos
 *    três teve mensagem enviada.
 * 4/5. abordados (STATUS_MENSAGEM_OU_ALEM, exceto o que já foi para conversaAtiva)
 *    — split em abordadosAtivos (ainda em andamento) vs. abordadosEncerrados
 *    (Sem interesse/Sem fit/Perdido/Cliente), mantendo o mesmo critério "fechado"
 *    usado por isContatoSemAtividade (atividades.ts).
 */
export function agruparContatosEmpresa<T extends { status: string }>(
  contatosDaEmpresa: T[],
): GruposContatosEmpresa<T> {
  const grupos: GruposContatosEmpresa<T> = {
    naoAbordados: [],
    conectados: [],
    abordadosAtivos: [],
    abordadosEncerrados: [],
    conversaAtiva: [],
  };
  for (const c of contatosDaEmpresa) {
    if (isConversaAtiva(c.status)) {
      grupos.conversaAtiva.push(c);
      continue;
    }
    if (c.status === "Conectado") {
      grupos.conectados.push(c);
      continue;
    }
    if (!(STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(c.status)) {
      grupos.naoAbordados.push(c);
      continue;
    }
    if (isContatoComunicacaoEmAndamento(c.status)) grupos.abordadosAtivos.push(c);
    else grupos.abordadosEncerrados.push(c);
  }
  return grupos;
}

// ---------------------------------------------------------------------------
// Views de Empresas baseadas em agregação de contatos (sem-abordagem, sem-
// contatos, sem-conversa-ativa, conversa-ativa) — não existe migration/RPC no
// banco para isso, então a página de Empresas resolve o filtro em duas etapas:
// 1) busca leve de contatos (empresa_id, status) e do universo de ids de
//    empresa; 2) esta função reduz isso a uma LISTA DE IDS; 3) a lista vira
//    `.in("id", ids)` numa query server-side com paginação real (.range()).
// A tabela `empresas` em si NUNCA é buscada por completo — nenhuma regra de
// negócio muda aqui, é exatamente isEmpresaSemAbordagemEmAndamento/
// isEmpresaSemContatos/isEmpresaSemConversaAtiva/isEmpresaEmConversaAtiva/
// isEmpresaComAbordagemEmAndamento já existentes acima, só que devolvendo os
// ids que casam em vez de um boolean por empresa. "nao-mapeadas" NÃO entra
// aqui — depende só de `empresas.mapeada` (coluna própria), filtrada
// diretamente na query paginada (ver aplicarFiltrosEmpresas em empresas/index.tsx),
// sem precisar de agregação de contatos.
// ---------------------------------------------------------------------------

export const VIEWS_EMPRESA_COM_AGREGACAO = new Set([
  "sem-abordagem",
  "sem-contatos",
  "sem-conversa-ativa",
  "conversa-ativa",
  "abordagem-em-andamento",
]);

/**
 * Resolve uma view agregada de Empresas para a lista de ids que casam com ela.
 * `contatosPorEmpresa` deve conter TODOS os contatos agrupados por empresa_id
 * (mesmo mapa usado para os indicadores por linha) — `todosEmpresaIds` é o
 * universo completo de ids de empresa, necessário para "sem-contatos" (única
 * view que precisa saber quais empresas não têm NENHUMA linha em
 * `contatosPorEmpresa`) e, desde a correção abaixo, também para qualquer outra
 * view cujo predicado já classifique uma empresa SEM NENHUM contato como
 * pertencente a ela. Retorna `null` se `view` não for uma das views agregadas
 * (o chamador deve tratar `null` como "não aplicar este filtro").
 *
 * Correção (divergência entre o card do Dashboard e a listagem de /empresas):
 * uma empresa sem nenhum contato NUNCA aparece como chave em
 * `contatosPorEmpresa` — `Object.entries(contatosPorEmpresa)` simplesmente não
 * a visita. O Dashboard soma essa empresa corretamente (usa
 * `contatosPorEmpresa[e.id] ?? []`, iterando sobre TODAS as empresas), então
 * para uma view "de ausência" como "sem-abordagem"
 * (isEmpresaSemAbordagemEmAndamento([]) === true — vacuamente verdadeiro para
 * quem não tem contato nenhum) a listagem ficava 1 empresa a menos que o card.
 * "sem-conversa-ativa" não tinha esse problema porque sua régua exige
 * `length > 0` (empresa sem contato fica de fora das duas métricas de
 * conversa, por decisão de produto já documentada em isEmpresaSemConversaAtiva).
 * A checagem `predicado([])` abaixo generaliza a correção para qualquer view
 * futura com a mesma característica, sem precisar listar nomes de view aqui.
 */
export function resolverIdsPorViewAgregada(
  view: string,
  contatosPorEmpresa: Record<string, { status: string }[]>,
  todosEmpresaIds: string[],
): string[] | null {
  if (!VIEWS_EMPRESA_COM_AGREGACAO.has(view)) return null;

  const comContatos = new Set(Object.keys(contatosPorEmpresa));
  const semNenhumContato = () => todosEmpresaIds.filter((id) => !comContatos.has(id));

  if (view === "sem-contatos") {
    return semNenhumContato();
  }

  const preditos: Record<string, (lista: { status: string }[]) => boolean> = {
    "sem-abordagem": isEmpresaSemAbordagemEmAndamento,
    "sem-conversa-ativa": isEmpresaSemConversaAtiva,
    "conversa-ativa": isEmpresaEmConversaAtiva,
    "abordagem-em-andamento": isEmpresaComAbordagemEmAndamento,
  };
  const predicado = preditos[view];
  const idsComContatoQueCasam = Object.entries(contatosPorEmpresa)
    .filter(([, lista]) => predicado(lista))
    .map(([id]) => id);

  if (!predicado([])) return idsComContatoQueCasam;
  return [...idsComContatoQueCasam, ...semNenhumContato()];
}
