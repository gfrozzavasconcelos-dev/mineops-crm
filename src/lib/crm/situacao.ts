// ---------------------------------------------------------------------------
// Régua oficial de Status de abordagem e normalização de status antigos/
// variações do Notion/CSV para essa régua — ver STATUS_CONTATO em constants.ts.
// Fonte única de verdade; não duplicar este mapeamento.
//
// REESTRUTURAÇÃO DE PONTA A PONTA DA RÉGUA COMERCIAL (2026-08-08). Substitui a
// régua linear anterior (Não abordado → Convite enviado → Conectado → Abordado
// → Respondeu/Em conversa → Apresentação enviada → Perdido) por uma régua com
// DOIS CAMINHOS COMERCIAIS a partir de "Conectado", nunca obrigatoriamente
// sequenciais:
//
//   Não conectado → Convite enviado → Conectado
//                                        │
//                        ┌───────────────┴───────────────┐
//                        │                                │
//                  Em nutrição                    Em agendamento
//                        │                                │
//                        └─→ Apresentação enviada ─┘   Agendado
//                            (cadência 7+7, igual         │
//                             a Em agendamento)       Em proposta
//                                                          │
//                                                   Ganho ou Perdido
//
// "Em nutrição" e "Em agendamento" são dois caminhos DIFERENTES — um contato
// pode ir direto de "Conectado" para "Em agendamento" sem nunca passar por
// "Em nutrição" (abordagem direta), ou pode nutrir e só depois agendar.
//
// DIVERGÊNCIA DELIBERADA em relação à lista de 9 status pedida: "Convite
// enviado" foi MANTIDO como status oficial próprio (entre "Não conectado" e
// "Conectado"), apesar de não aparecer na lista pedida. Motivo arquitetural:
// a regra "Verificações sem aceite" (verificacoesAceite.ts,
// `contatos.verificacoes_convite`/`verificacao_convite_em`, migration já
// aplicada) depende inteiramente de existir um status distinto para "convite
// enviado, aguardando aceite" — sem ele, a verificação de aceite do convite de
// conexão deixaria de ter onde operar. Volumetria real (2026-08-08): 469
// contatos (14,8% da base) estão em "Convite enviado" hoje — eliminar o
// status também apagaria essa distinção operacional para uma fração grande e
// real da base. Resultado: 9 status oficiais.
//
// "Apresentação enviada" REMOVIDO como status oficial/selecionável em
// 2026-08-11 (execução consolidada da frente de cadência de verificação de
// aceite) — passa a ser só leitura de compatibilidade (ver
// STATUS_ABORDAGEM_ALIASES, agora dobrado em "Em agendamento": os dois
// sempre compartilharam a MESMA cadência 7+7 — DIAS_CADENCIA_AGENDAMENTO em
// atividades.ts — e o mesmo teto de verificação de aceite, então fundir para
// lá não perde nenhuma regra ativa. Continua reconhecido em toda função de
// CLASSIFICAÇÃO por status atual (isConversaAtiva, isComunicacaoAtivaEnviada,
// getTipoAtividadeContato, getRotuloVerificacaoAceite, cadência,
// getTransicoesValidasStatus como ORIGEM) — só deixou de ser OFERECIDO como
// destino de uma transição nova. Nenhum backfill/UPDATE em dado real; contato
// existente com esse literal continua funcionando sem quebrar.
// ---------------------------------------------------------------------------

export const STATUS_ABORDAGEM_OFICIAIS = [
  "Não conectado",
  "Convite enviado",
  "Conectado",
  "Em nutrição",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Perdido",
  "Ganho",
] as const;
export type StatusAbordagem = (typeof STATUS_ABORDAGEM_OFICIAIS)[number];

/**
 * Opções para um <Select> de status que precisa exibir o VALOR ATUAL do
 * registro, mesmo quando esse valor é uma grafia legada fora da régua oficial
 * (ex.: "1º MENSAGEM ENVIADA" em contato real ainda não normalizado — ver
 * STATUS_ABORDAGEM_ALIASES). Sem isso, o componente Select renderiza em
 * branco (nenhum item bate o valor), escondendo o status real do operador.
 *
 * O legado aparece SÓ quando já é o valor do registro — nunca como opção nova
 * oferecida para outro contato (mantém "status antigo não é opção nova").
 */
export function getOpcoesStatusComLegado(valorAtual: string | null | undefined): readonly string[] {
  if (!valorAtual || (STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes(valorAtual)) {
    return STATUS_ABORDAGEM_OFICIAIS;
  }
  return [...STATUS_ABORDAGEM_OFICIAIS, valorAtual];
}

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
  "retornar_depois",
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
  retornar_depois: "Retornar depois",
  outro: "Outro",
};

/**
 * Motivo (não status) que exige uma data de follow-up — a oportunidade foi
 * encerrada AGORA, mas o próprio lead pediu/indicou reavaliação futura. A UI
 * (MotivoPerdaDialog) exige a data antes de permitir confirmar; reaproveita o
 * campo `proximo_followup` já existente em contatos/oportunidades/negócios —
 * nenhuma coluna nova.
 */
export function motivoExigeFollowup(motivos: readonly string[] | null | undefined): boolean {
  return !!motivos?.includes("retornar_depois" as MotivoPerda);
}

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
  // "Não abordado" (nome anterior) renomeado comercialmente para "Não
  // conectado" nesta tarefa (reestruturação de ponta a ponta, 2026-08-08) —
  // mesmo significado (estágio inicial da prospecção, nenhuma conexão
  // comercial estabelecida ainda), só o rótulo mudou. `contatos.status` é
  // TEXT livre, sem CHECK — renomear aqui não exige migration nem backfill;
  // dado real gravado como "Não abordado" continua reconhecido por este alias.
  "Não conectado": [
    "Não conectado",
    "Não abordado",
    "Não iniciado",
    "Iniciado",
    "A iniciar",
    "Sem abordagem",
    "Não abordado/iniciado",
  ],
  // "Convite enviado" MANTIDO como status oficial (ver nota de divergência no
  // topo do arquivo — arquitetura de Verificações sem aceite depende dele).
  // "Conectado" volta a ser status oficial próprio (decisão que substitui a
  // nota anterior aqui, que normalizava "Conectado"/"Conexão aceita" para
  // "Convite enviado" — ver alias dedicado abaixo). "Convite enviado" nunca
  // deve virar "1º MENSAGEM ENVIADA" diretamente (bug corrigido em tarefa anterior).
  //
  // "Não aceitou" nunca foi reintroduzido como status oficial (removido em
  // 2026-08-07) — significa convite AINDA sem aceite, não implica evidência de
  // comunicação enviada, então funde para "Convite enviado" (mesmo estágio:
  // convite pendente), nunca para "Conectado" (que significa aceite confirmado
  // — o oposto).
  "Convite enviado": [
    "Convite enviado",
    "Convite enviado/conectado",
    "Convites enviados",
    "Não aceitou",
    "Nao aceitou",
    "Convite não aceito",
    "Convite recusado",
    "Ainda não aceitou",
  ],
  // "Conectado" = aceitou a conexão do LinkedIn, ainda sem mensagem enviada.
  // Continua oficial e sem discussão pendente (confirmado nesta tarefa).
  Conectado: ["Conectado", "Conexão aceita", "Convite aceito", "Conectado aguardando mensagem"],
  // "Em nutrição" (nome comercial novo) substitui "Abordado" (que por sua vez
  // já fundia "1º/2º MENSAGEM ENVIADA") — comunicação comercial mais passiva e
  // progressiva (material, artigo, case, convite para webinar/evento — nunca a
  // cadência agressiva 7+7, exclusiva de Em agendamento/Apresentação enviada).
  // Volumetria real (2026-08-08): 116 contatos em "Abordado" — nenhum backfill
  // aplicado, leitura normaliza para "Em nutrição".
  //
  // "Respondeu"/"Em conversa" eram status oficiais próprios até esta tarefa (8
  // e 0 contatos reais) — DELIBERADAMENTE NÃO entram em nenhum alias: o status
  // isolado não diz se o lead está sendo nutrido ou já indo para agendamento
  // (mapeamento AMBÍGUO, não inequívoco). Continuam reconhecidos como "conversa
  // ativa"/"comunicação enviada" nas listas de classificação abaixo (leitura
  // correta do dado real), mas `normalizarStatusAbordagem` os trata como
  // desconhecidos (cai no fallback) — nunca inventar a etapa nova certa para
  // eles. Ver docs/claude/contatos-e-cadencia.md, tabela de compatibilidade:
  // recomenda revisão manual dos 8 contatos reais.
  "Em nutrição": [
    "Em nutrição",
    "Abordado",
    "1º MENSAGEM ENVIADA",
    "Mensagem enviada",
    "Enviado",
    "Mensagem enviada LinkedIn",
    "Mensagens enviadas",
    "2º MENSAGEM ENVIADA",
    "Segunda mensagem enviada",
    "2a mensagem enviada",
    "Segunda mensagem",
    "Follow-up de mensagem enviado",
    "E-mail enviado",
    "Email enviado",
    "Follow-up necessário",
    "Follow-up necessario",
    "Follow up necessario",
    "Follow up",
    "Follow-up",
  ],
  // "Em agendamento" (novo) — reunião proposta, aguardando confirmação da
  // agenda. "Apresentação enviada" (status oficial até 2026-08-11, removido
  // como opção nova nesta tarefa — ver nota no topo do arquivo) funde para
  // aqui: sempre compartilhou a MESMA cadência 7+7 e o mesmo teto de
  // verificação de aceite, então não perde nenhuma regra ativa ao normalizar
  // como o mesmo estágio comercial.
  "Em agendamento": ["Em agendamento", "Apresentação enviada", "Apresentacao enviada"],
  // "Agendado" (novo) — reunião efetivamente marcada. "Reunião agendada"
  // (status legado extinto em 2026-08-07, 0 contatos reais na época) é
  // mapeamento INEQUÍVOCO para este status, conforme pedido explícito desta
  // tarefa.
  Agendado: ["Agendado", "Reunião agendada", "Reuniao agendada"],
  // "Em proposta" (novo) — proposta comercial apresentada, aguardando decisão.
  // "Reunião realizada" e "Oportunidade criada" (status legados extintos em
  // 2026-08-07, 0 contatos reais) mapeados aqui por INFERÊNCIA razoável (não
  // confirmada explicitamente no pedido) — depois de uma reunião realizada ou
  // de uma oportunidade criada, o próximo passo comercial típico é a proposta.
  "Em proposta": ["Em proposta", "Reunião realizada", "Reuniao realizada", "Oportunidade criada"],
  // "Sem interesse" e "Sem fit" deixaram de ser status oficiais (agora são
  // MOTIVOS estruturados de "Perdido" — ver MOTIVOS_PERDA) — qualquer dado
  // antigo/CSV com esses valores (ou variações) normaliza para "Perdido" a
  // partir de agora, nunca mais como opção nova. O motivo específico
  // (sem_fit/sem_interesse) só é recuperável via backfill dedicado, não por
  // esta normalização de leitura (que só resolve o status, não o motivo).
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
  // "Ganho" (novo) — cliente/negócio efetivamente fechado, fase de pós-venda.
  // "Cliente" (status legado do CRM antes da remoção de status obsoletos de
  // 2026-08-07, 0 contatos reais) é mapeamento INEQUÍVOCO: representava
  // exatamente fechamento comercial confirmado, mesma semântica de "Ganho".
  // Corrige uma imprecisão da tarefa anterior, que havia fundido "Cliente"/
  // "Ganho" dentro de "Abordado" por falta, na época, de um status positivo de
  // fechamento dedicado — agora existe, e é o destino correto.
  Ganho: ["Ganho", "Cliente", "Fechado — Ganho", "Fechado - Ganho"],
};

const STATUS_ABORDAGEM_MAP = new Map<string, StatusAbordagem>();
for (const [oficial, variantes] of Object.entries(STATUS_ABORDAGEM_ALIASES)) {
  for (const v of variantes)
    STATUS_ABORDAGEM_MAP.set(normalizarChave(v), oficial as StatusAbordagem);
}

/**
 * Normaliza um status de abordagem antigo/variação (Notion, CSV, dado legado) para
 * um dos status oficiais. Nunca lança erro; valor vazio ou desconhecido cai no
 * fallback "Não conectado" (nunca perde o contato, nunca quebra a tela).
 */
export function normalizarStatusAbordagem(status: string | null | undefined): StatusAbordagem {
  if (!status) return "Não conectado";
  const chave = normalizarChave(status);
  if (!chave) return "Não conectado";
  return STATUS_ABORDAGEM_MAP.get(chave) ?? "Não conectado";
}

/**
 * true se o valor bate com algum alias conhecido — usado para relatar (sem quebrar)
 * quando um status caiu no fallback "Não conectado" por ser desconhecido, em vez de
 * já significar "não conectado" de fato.
 */
export function isStatusAbordagemReconhecido(status: string | null | undefined): boolean {
  if (!status) return false;
  const chave = normalizarChave(status);
  return chave !== "" && STATUS_ABORDAGEM_MAP.has(chave);
}

/**
 * Fonte ÚNICA de "conversa ativa" — usada pelo card "Responderam", pelo card
 * "Em conversa ativa" do Dashboard, pela página dedicada /em-conversa e pela
 * página da Empresa (agruparContatosEmpresa). Nenhum outro lugar deve comparar strings de status
 * para decidir "conversa ativa" — sempre importar isConversaAtiva/esta lista.
 *
 * Recalibrada na reestruturação de ponta a ponta (2026-08-08): os 3 status
 * oficiais que já implicam engajamento ativo (os dois estágios de
 * agendamento e proposta em curso) + os literais legados que ainda podem
 * existir em dado real ("Apresentação enviada" — status oficial até
 * 2026-08-11 — "Respondeu"/"Em conversa" — status oficiais próprios até a
 * reestruturação, 8 e 0 contatos reais — e os extintos "E-mail enviado"/
 * "Follow-up necessário"/"Reunião agendada"/"Reunião realizada"/
 * "Oportunidade criada" de 2026-08-07), preservados aqui só como leitura de
 * compatibilidade — nunca oferecidos como status novo.
 * "Em nutrição" fica de fora de propósito: é comunicação deliberadamente mais
 * passiva (ver seção 6 da tarefa), não "conversa ativa".
 */
export const STATUS_CONVERSA_ATIVA = [
  "Em agendamento",
  "Agendado",
  "Em proposta",
  // Legado — leitura de compatibilidade, nunca opção nova.
  "Apresentação enviada",
  "Respondeu",
  "Em conversa",
  "E-mail enviado",
  "Follow-up necessário",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
] as const;

/**
 * Qualquer status (oficial atual OU legado) que só faz sentido existir DEPOIS
 * de "Conectado" — usado pelo Controle BI (indicadores.ts,
 * `filtrarContatosQueAlcancaramEtapa`) para decidir "este contato aceitou a
 * conexão em algum momento?" a partir de uma linha de histórico, mesmo
 * quando o literal exato "Conectado" nunca aparece nela. Achado real
 * (2026-08-20): um contato cujo histórico só tem "Convite enviado" -> "Em
 * conversa" (status LEGADO, pré-reestruturação) -> "Respondeu" -> "Perdido"
 * claramente aceitou a conexão (não dá pra "responder"/estar "em conversa"
 * sem antes ter conectado) — mas o literal "Conectado" nunca foi gravado.
 * Diferente de STATUS_CONVERSA_ATIVA (que decide "conversa ativa AGORA", um
 * conceito de status ATUAL): aqui qualquer OCORRÊNCIA passada already vale
 * como prova, mesmo que o status atual já tenha mudado para "Perdido" depois.
 * "Em nutrição"/"Ganho" entram aqui (diferente de STATUS_CONVERSA_ATIVA, que
 * os exclui de propósito por não serem "conversa ativa") porque o objetivo
 * aqui é só "passou por Conectado", não "está em conversa ativa hoje".
 */
export const STATUS_IMPLICAM_CONECTADO = new Set<string>([
  "Conectado",
  "Em nutrição",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Ganho",
  ...STATUS_CONVERSA_ATIVA,
]);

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
 * também usada para "Contatos já abordados" na página da Empresa — ver
 * agruparContatosEmpresa) conta tudo que já avançou além de "Convite
 * enviado"/"Conectado"/"Não aceitou" — um convite/conexão de LinkedIn aceito
 * ainda não significa que uma mensagem foi enviada. Inclui os dois valores
 * legados "1º/2º MENSAGEM ENVIADA" (fundidos em "Abordado" — ver
 * STATUS_ABORDAGEM_ALIASES) para nenhum contato real desaparecer da contagem
 * antes de eventual normalização de dado.
 */
export const STATUS_MENSAGEM_OU_ALEM = [
  "Em nutrição",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Ganho",
  // Legado — leitura de compatibilidade, nunca opção nova.
  "Apresentação enviada",
  "Abordado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "Respondeu",
  "Em conversa",
  "E-mail enviado",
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
 * Contato que SAIU de "Não conectado" — ou seja, alguma ação já foi tomada
 * (convite, conexão, mensagem...). NÃO significa abordagem comercial.
 *
 * Renomeado de `isAbordado` na correção conceitual de 2026-08-04: o nome antigo
 * afirmava "abordado" para quem só recebeu convite de conexão, e era essa a
 * conflação central do modelo antigo. Para "foi abordado comercialmente?" use
 * `isAbordagemComercialConfirmada` — nunca esta função.
 */
export function isContatoIniciado(status: string): boolean {
  return status !== "Não conectado";
}

// ---------------------------------------------------------------------------
// ABORDAGEM — régua BINÁRIA (reestruturação de status/abordagem/cadência).
//
// Substitui a régua ternária anterior (confirmada/indeterminada/sem —
// "decisão D9", vigente até esta tarefa). A classificação ternária exigia
// PROVA de convite comercial objetivo; a nova é mais simples e operacional:
//
//   UM CONTATO É ABORDADO QUANDO EXISTE EVIDÊNCIA DE COMUNICAÇÃO ATIVA
//   ENVIADA PELA EC AO CONTATO (mensagem, apresentação, e-mail, follow-up,
//   ou qualquer status/interação que objetivamente comprove isso).
//
// NÃO é abordagem: contato ainda não trabalhado, convite de conexão enviado,
// ou aceite da conexão sem nenhuma comunicação posterior. Não existe mais
// categoria "indeterminada" — o caso sem prova cai em "não abordado" (nunca
// inventar abordagem que o dado não sustenta, mas também nunca manter uma
// terceira gaveta só para dizer "não sei").
//
// "Perdido" fica de fora de STATUS_COMUNICACAO_ATIVA_ENVIADA de propósito: o
// status é alcançável a partir de QUALQUER etapa (inclusive direto de "Convite
// enviado", sem nenhuma comunicação), então por si só não prova comunicação —
// mesma razão pela qual já não entra em STATUS_COM_CONEXAO (modeloComercial.ts).
// ---------------------------------------------------------------------------

/** Ver isComunicacaoAtivaEnviada — fonte única do binário "abordado". */
export const STATUS_COMUNICACAO_ATIVA_ENVIADA = [
  "Em nutrição",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Ganho",
  // Legado — grafias/status antigos fundidos nos oficiais acima (ver
  // STATUS_ABORDAGEM_ALIASES), mantidos aqui como leitura de compatibilidade
  // para dado real ainda não normalizado (nenhum backfill aplicado).
  "Apresentação enviada",
  "Abordado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "E-mail enviado",
  "Follow-up necessário",
  "Respondeu",
  "Em conversa",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
] as const;

/**
 * Predicado CANÔNICO de abordagem — fonte única para Dashboard, Contatos,
 * Empresas, Jornada Comercial e extensão. Não duplicar esta lógica em nenhum
 * desses lugares; sempre importar esta função (ou as constantes derivadas
 * dela abaixo).
 */
export function isComunicacaoAtivaEnviada(status: string): boolean {
  return (STATUS_COMUNICACAO_ATIVA_ENVIADA as readonly string[]).includes(status);
}

/**
 * Universo de "conectados" (Seção 5): quem aceitou a conexão, com ou sem
 * comunicação posterior. Requisito mínimo: Conectado + Abordado (e tudo que
 * vem depois de Abordado já implica conexão).
 */
export function isContatoConectadoOuAbordado(status: string): boolean {
  return status === "Conectado" || isComunicacaoAtivaEnviada(status);
}

/**
 * "Sem abordagem comercial" (Seção 6, definição corrigida): contato JÁ
 * CONECTADO e SEM nenhuma evidência de comunicação ativa enviada pela EC.
 * Não convidado e convite pendente de aceite NÃO entram — só quem já está no
 * universo de conectados.
 */
export function isSemAbordagemComercial(status: string): boolean {
  return isContatoConectadoOuAbordado(status) && !isComunicacaoAtivaEnviada(status);
}

/**
 * Derivada, nunca digitada à mão — para o link da tela filtrar exatamente o
 * mesmo conjunto que o card conta (contador = filtro = lista, Seção 6).
 */
export const STATUS_SEM_ABORDAGEM_COMERCIAL =
  STATUS_ABORDAGEM_OFICIAIS.filter(isSemAbordagemComercial);

/**
 * Complemento amplo de STATUS_COMUNICACAO_ATIVA_ENVIADA — inclui também quem
 * nunca foi convidado (diferente de STATUS_SEM_ABORDAGEM_COMERCIAL, que exige
 * conectado). Usado pelo card "Ainda não abordados" da página da Empresa
 * (isContatoAindaNaoAbordado), nunca escrito à mão em outro lugar.
 */
export const STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA = STATUS_ABORDAGEM_OFICIAIS.filter(
  (s) => !isComunicacaoAtivaEnviada(s),
);

/**
 * Proposta comercial OBJETIVA (reunião, oportunidade, cliente) — uso interno,
 * só para o marco "abordagem direta" de modeloComercial.ts, que é mais
 * específico que o binário público acima (reunião não é só "abordado", é
 * abordagem já avançada). Não expor como indicador de tela — para isso use
 * isComunicacaoAtivaEnviada.
 *
 * "Agendado"/"Em proposta"/"Ganho" são os equivalentes OFICIAIS desde a
 * reestruturação de ponta a ponta (2026-08-08); os 4 valores legados
 * (Reunião agendada/realizada, Oportunidade criada, Cliente) não são status
 * oficiais desde a remoção de status obsoletos (2026-08-07) — permanecem só
 * como leitura de dado legado (0 contatos reais na remoção); nunca gravados/
 * oferecidos como opção nova.
 */
export const STATUS_PROPOSTA_COMERCIAL_OBJETIVA = [
  "Agendado",
  "Em proposta",
  "Ganho",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
] as const;

export function isPropostaComercialObjetiva(status: string): boolean {
  return (STATUS_PROPOSTA_COMERCIAL_OBJETIVA as readonly string[]).includes(status);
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
    case "Ganho":
    case "Cliente":
      return "Cliente";
    case "Perdido":
      return "Encerrado";
    case "Em proposta":
    case "Oportunidade criada":
      return "Convertido em oportunidade";
    case "Agendado":
    case "Reunião agendada":
      return "Reunião agendada";
    case "Reunião realizada":
      // D9 não tem "Reunião realizada": depois da reunião o contato está sendo
      // qualificado.
      return "Em qualificação";
    case "Em agendamento":
    case "Em nutrição":
      // Comunicação comercial já em curso, mas ainda sem marco D9 mais
      // específico — mesmo tratamento que "Abordado" (legado) sempre teve.
      return "Abordado";
    case "Respondeu":
    case "Em conversa":
      // D3: migram para "Em conversa"; a existência de abordagem comercial
      // permanece indeterminada.
      return "Em conversa";
    default:
      // Não conectado, Convite enviado, Conectado, Abordado (legado),
      // Apresentação enviada (default histórico, não alterado nesta tarefa).
      return "Sem abordagem comercial";
  }
}

export function isConversaAtiva(status: string): boolean {
  return (STATUS_CONVERSA_ATIVA as readonly string[]).includes(status);
}

/**
 * "Em agendamento" (card do Dashboard e do Controle BI — renomeado de "Em
 * conversa" e RESTRITO em 2026-08-20, a pedido explícito do usuário):
 * ESTRITAMENTE o status oficial "Em agendamento", nunca mais "Agendado"/"Em
 * proposta" juntos (essa era a régua anterior, "Em conversa" — os dois
 * agora têm cards/telas separados: "Em proposta" ganhou card próprio no
 * Controle BI). SEM nenhum legado ("Apresentação enviada", "Respondeu", "Em
 * conversa" antigo, "E-mail enviado" etc. NÃO contam aqui, mesmo contando em
 * STATUS_CONVERSA_ATIVA/isConversaAtiva). Distinta de propósito de
 * isConversaAtiva (mais ampla, usada por "Responderam", /responderam, pelo
 * badge "Em conversa ativa" de contatos/$id.tsx, pelos indicadores de
 * empresa e por /contatos?view=conversa-ativa — nenhum desses lugares foi
 * alterado por esta redefinição). Único outro consumidor desta régua mais
 * estrita: /em-conversa (destino do card do Dashboard, URL mantida por
 * estabilidade de link apesar do rótulo mudar) — precisa usar a MESMA
 * lista, nunca uma cópia, para o clique no card nunca divergir do que a
 * lista mostra.
 */
export const STATUS_EM_AGENDAMENTO = ["Em agendamento"] as const;

export function isEmAgendamento(status: string): boolean {
  return (STATUS_EM_AGENDAMENTO as readonly string[]).includes(status);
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

// SITUACAO_LABEL removido nesta tarefa (fechamento da taxonomia canônica,
// 2026-09-04): traduzia `situacaoEmpresa()` num vocabulário PRÓPRIO
// ("Conversa ativa", "Abordagem iniciada"...) exibido como um segundo badge
// ("Situação") ao lado do StatusBadge da empresa — a mesma classificação
// comercial dita de duas formas diferentes, podendo divergir do status
// canônico exibido ao lado (ex.: status = "Em nutrição", badge de situação =
// "Abordagem iniciada"). Ver `statusComercialEmpresa` abaixo, que substitui
// o badge por um rótulo derivado do status/cadência canônica. `situacaoEmpresa()`
// continua existindo só como entrada de `getProximaAcaoEmpresa` (texto de
// sugestão, nunca um rótulo de classificação).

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
 * Prioridade: oportunidade_aberta (algum contato "Em proposta", equivalente
 * oficial desde 2026-08-08, ou a grafia legada "Oportunidade criada") >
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

  if (
    contatosDaEmpresa.some((c) => c.status === "Em proposta" || c.status === "Oportunidade criada")
  )
    return "oportunidade_aberta";
  if (contatosDaEmpresa.some((c) => isConversaAtiva(c.status))) return "conversa_ativa";

  const todosEncerrados = abordados.every((c) => isEncerrado(c.status));
  if (todosEncerrados) return "encerrada";

  return "abordagem_iniciada";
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

// isContatoAbordado/isContatoNaoAbordado removidos na auditoria de saneamento
// (2026-09-04): eram wrappers de uma linha sobre `isContatoIniciado(status)`,
// sem NENHUM consumidor (nem UI, nem teste). Quem precisa da regra chama
// `isContatoIniciado` direto — a fonte única continua sendo esta.

export function isContatoEmConversaAtiva(contato: { status: string }): boolean {
  return isConversaAtiva(contato.status);
}

export function isContatoEncerrado(contato: { status: string }): boolean {
  return isEncerrado(contato.status);
}

// getSituacaoContato/SituacaoContato removidos nesta tarefa (fechamento da
// taxonomia canônica, 2026-09-04): zero consumidores reais (nem UI nem
// teste) — era código morto que reproduzia a mesma classificação D9/ternária
// já removida de `classificarSituacaoEmpresa`, nunca chegou a ser usado.

// getIndicadoresEmpresa removido na auditoria de saneamento (2026-09-04): era
// só `export const getIndicadoresEmpresa = contatosStats` — um segundo nome
// para a mesma função, sem consumidor. Dois nomes públicos para a mesma coisa
// é exatamente o tipo de ambiguidade que esta camada não pode ter.

export function isEmpresaSemContatos(contatosDaEmpresa: { status: string }[]): boolean {
  return contatosDaEmpresa.length === 0;
}

// isEmpresaEmConversaAtiva/isEmpresaSemConversaAtiva/isEmpresaComAbordagemEmAndamento
// REMOVIDAS (2026-09-12, a pedido explícito do usuário): eram agrupamentos
// GENÉRICOS que misturavam vários status oficiais de Contato sob um rótulo
// próprio, por trás das views "Abordagem em andamento"/"Com conversa ativa"/
// "Sem conversa ativa" da listagem de Empresas (EMPRESAS_VIEWS, views.ts).
// Continuam removidas — fora do escopo desta tarefa. `agruparContatosEmpresa`
// (grupos da página individual da Empresa) NUNCA as chamou — é construída
// direto sobre isContatoComunicacaoEmAndamento/isConversaAtiva/isEmAgendamento/
// isContatoAbordadoEncerrado, sem alteração.
//
// isEmpresaSemAbordagem/isEmpresaComConexao/isEmpresaSemConexao/
// isEmpresaComAgendamento/isEmpresaSemAgendamento também foram removidas em
// 2026-09-12 pelo mesmo motivo (agrupamento genérico) — mas os 3 cards do
// Dashboard que dependiam delas ("Empresas sem abordagem/conexão/
// agendamento") REINTRODUZEM essa classificação em 2026-09-16 (decisão de
// produto explícita do usuário, que SUBSTITUI a de 2026-09-12 especificamente
// para estes 3 indicadores) — agora com semântica PRECISA e testada, nunca a
// generalização antiga:
//   - `isEmpresaSemAbordagemAtual`/`isEmpresaSemAgendamentoAtual` (abaixo):
//     estado ATUAL sobre um ÚNICO literal de status ("Em nutrição"/"Em
//     agendamento"), nunca histórico de passagem por etapa — resolve
//     `filtrarContatosQueAlcancaramEtapa` ter sido usada indevidamente aqui
//     entre 2026-09-15 e 2026-09-16 (misturava marco histórico com estado
//     operacional atual, o bug que motivou esta reavaliação).
//   - `isEmpresaSemConexao` (abaixo): conceitualmente DIFERENTE — reaproveita
//     `isContatoConectadoOuAbordado` (estado atual) + evidência histórica
//     persistente para contatos hoje "Perdido" (fato que não pode ser apagado
//     por uma regressão de status, mesma classe de correção já aplicada em
//     `derivarModeloComercial`/`STATUS_COM_CONEXAO`, modeloComercial.ts).
// `resolverIdsPorStatusContato` (abaixo) continua servindo o filtro genérico
// de "Status do contato" da listagem — os dois mecanismos coexistem, cada um
// para o seu indicador.

/**
 * FONTE ÚNICA de "empresa possui contato ATUALMENTE no status oficial S"
 * (2026-09-16, decisão de produto explícita do usuário: unifica o filtro
 * "Situação" da listagem de Empresas e os cards "sem abordagem"/"sem
 * agendamento" do Dashboard sob a MESMA comparação, nunca duas leituras
 * independentes do mesmo literal). Conceito: EXISTS contato WHERE
 * contato.empresa_id = empresa.id AND normalizarStatusAbordagem(contato.status)
 * = S. Normaliza o status do contato (mesma função usada por
 * `resolverIdsPorStatusContato`/`statusComercialEmpresa` — nunca uma segunda
 * leitura do literal cru) para que dado legado real (ex.: "Abordado", "1º
 * MENSAGEM ENVIADA" → "Em nutrição"; "Apresentação enviada" → "Em
 * agendamento") conte igual nos dois lugares.
 */
export function empresaPossuiContatoNoStatusAtual(
  contatosDaEmpresa: readonly { status: string }[],
  statusAtual: string,
): boolean {
  return contatosDaEmpresa.some((c) => normalizarStatusAbordagem(c.status) === statusAtual);
}

/**
 * "Empresas sem abordagem" (Dashboard + filtro "Situação"/view "sem-abordagem"
 * da listagem de Empresas) — REGRA DE PRODUTO (2026-09-16, decisão explícita
 * do usuário, substitui qualquer versão anterior baseada em histórico/etapa
 * alcançada). Complemento empresarial EXATO de
 * `empresaPossuiContatoNoStatusAtual(contatos, "Em nutrição")`: condição de
 * ESTADO ATUAL, nunca histórico — um contato que já esteve em "Em nutrição" e
 * hoje está em outro status NÃO conta.
 */
export function isEmpresaSemAbordagemAtual(
  contatosDaEmpresa: readonly { status: string }[],
): boolean {
  // Guarda defensiva (mesmo padrão histórico de isEmpresaSemConexao/
  // isEmpresaComConexao, removidas em 2026-09-12): empresa sem NENHUM contato
  // nunca entra num indicador "sem X" — sem isso, um array vazio faria
  // `.some()` retornar false e a negação virar `true` por vacuidade. Os
  // resolvers do card nunca expõem esse caso (contatosPorEmpresa só tem
  // chave para empresa com contato), mas o filtro "Situação" pode receber um
  // array vazio explícito — a guarda protege os dois chamadores por igual.
  if (contatosDaEmpresa.length === 0) return false;
  return !empresaPossuiContatoNoStatusAtual(contatosDaEmpresa, "Em nutrição");
}

/**
 * "Empresas sem agendamento" (Dashboard + filtro "Situação"/view
 * "sem-agendamento") — complemento empresarial EXATO de
 * `empresaPossuiContatoNoStatusAtual(contatos, "Em agendamento")`.
 * "Agendado"/"Em proposta"/"Ganho" são etapas POSTERIORES na cadência oficial
 * (STATUS_ABORDAGEM_OFICIAIS) e deliberadamente NÃO contam como "Em
 * agendamento" ativo — o objetivo do card é agendamento ATIVO agora, não
 * "já passou por ali alguma vez" (decisão explícita do usuário, 2026-09-16).
 */
export function isEmpresaSemAgendamentoAtual(
  contatosDaEmpresa: readonly { status: string }[],
): boolean {
  // Mesma guarda defensiva de isEmpresaSemAbordagemAtual — ver ali.
  if (contatosDaEmpresa.length === 0) return false;
  return !empresaPossuiContatoNoStatusAtual(contatosDaEmpresa, "Em agendamento");
}

/**
 * "Empresas sem conexão" (Dashboard + listagem de Empresas, view
 * "sem-conexao") — conceitualmente DIFERENTE das duas funções acima: reponde
 * "em quais empresas ainda não existe ninguém que possa ser considerado
 * conectado?". Fonte canônica confirmada no domínio existente (nenhuma nova
 * inventada): `isContatoConectadoOuAbordado` (estado atual — "Conectado" ou
 * qualquer etapa POSTERIOR que só existe depois de conectar, ver
 * STATUS_COMUNICACAO_ATIVA_ENVIADA acima) cobre o caso corrente; para um
 * contato hoje "Perdido" (alcançável a partir de QUALQUER etapa, inclusive
 * sem nunca ter conectado — por isso fica de fora de
 * STATUS_COMUNICACAO_ATIVA_ENVIADA de propósito), o chamador informa se essa
 * EMPRESA já tem evidência histórica persistente de conexão (calculada via
 * `filtrarContatosQueAlcancaramEtapa`/`STATUS_IMPLICAM_CONECTADO`,
 * indicadores.ts — mesma técnica de `derivarModeloComercial`/
 * `STATUS_COM_CONEXAO`, modeloComercial.ts). Recebe esse booleano já resolvido
 * (nunca o histórico bruto) para esta função continuar pura e não depender de
 * indicadores.ts (evita import circular — indicadores.ts já depende deste
 * arquivo).
 *
 * MESMA função usada pela opção "Não conectado" do filtro "Situação"
 * (`resolverIdsPorStatusContato`, abaixo) — por isso o card "Empresas sem
 * conexão" e o filtro "Não conectado" SEMPRE representam exatamente a mesma
 * população (invariante travado em dashboard-empresas-sem-conexao.test.ts).
 * "Não conectado" NUNCA é `contato.status === "Não conectado"` isolado — essa
 * comparação ingênua é o bug que esta função resolve.
 *
 * Limitação conhecida e documentada (não introduzida agora, pré-existente):
 * `isContatoConectadoOuAbordado` não normaliza aliases legados específicos de
 * "Conectado" (ex.: "Conexão aceita"/"Convite aceito") como
 * `normalizarStatusAbordagem` faz — um contato real com um desses literais
 * (não confirmados em volume na base) seria tratado como conectado pelo
 * checkbox "Conectado" (que normaliza) mas não por esta função (que não
 * normaliza, mesmo comportamento de `isContatoConectadoOuAbordado` em todo o
 * resto do domínio). Corrigir isso exigiria alterar uma função largamente
 * consumida (Abordados, Mensagens enviadas, etc.) — fora do escopo desta
 * tarefa; documentado aqui para não ser reintroduzido como bug "novo" depois.
 */
export function isEmpresaSemConexao(
  contatosDaEmpresa: readonly { status: string }[],
  empresaTemEvidenciaHistoricaDeConexao: boolean,
): boolean {
  // Mesma guarda defensiva de isEmpresaSemAbordagemAtual — ver ali.
  if (contatosDaEmpresa.length === 0) return false;
  if (empresaTemEvidenciaHistoricaDeConexao) return false;
  return !contatosDaEmpresa.some((c) => isContatoConectadoOuAbordado(c.status));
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

// Régua linear usada só para "qual status de contato é mais avançado" —
// replicada AQUI a partir da MESMA fonte (STATUS_ABORDAGEM_OFICIAIS, topo
// deste arquivo) que já alimenta `ORDEM_ETAPAS_ABORDAGEM`/`rankEtapa` em
// indicadores.ts (cadência linear confirmada em 2026-09-04): nunca uma ordem
// nova inventada aqui — as duas derivam do mesmo array, sempre em acordo. Não
// importar de indicadores.ts (evita import circular: indicadores.ts já
// importa deste arquivo).
const ORDEM_STATUS_EMPRESA = STATUS_ABORDAGEM_OFICIAIS.filter((s) => s !== "Perdido");

/**
 * Coluna "Situação" da listagem de Empresas e badge da página individual —
 * substitui `classificarSituacaoEmpresa` (removida nesta tarefa, fechamento
 * da taxonomia canônica de 2026-09-04): a régua antiga traduzia os contatos
 * da empresa num vocabulário PRÓPRIO ("EM CONVERSA"/"EM ABORDAGEM"/"SEM
 * ABORDAGEM"), que podia divergir do texto exato do status canônico exibido
 * no badge de Status ao lado (ex.: um contato "Em nutrição" fazia a empresa
 * aparecer como "EM ABORDAGEM", nunca "Em nutrição" literalmente — a mesma
 * classificação dita de duas formas diferentes, violando o princípio de
 * fonte única de status). A REGRA DE PRIORIDADE é a mesma de sempre — dado
 * um conjunto de contatos, decidir qual "representa" a empresa —, só o
 * RÓTULO de saída muda: em vez de inventar uma palavra nova, devolve o
 * PRÓPRIO status oficial (ou normalizado) do contato mais avançado na
 * cadência linear (mesma ordem de `ORDEM_ETAPAS_ABORDAGEM`/`rankEtapa` do
 * funil, indicadores.ts — nunca uma ordem de prioridade nova).
 *
 * "Perdido" só é devolvido quando TODOS os contatos abordados da empresa
 * estão perdidos (nenhum outro sinal de trabalho ativo) — reaproveita a
 * mesma regra geral do CRM de que perder pressupõe abordagem prévia
 * (isContatoJaAbordado): um único contato "Perdido" isolado nunca esconde
 * outro contato mais avançado e ainda ativo na mesma empresa.
 */
export function statusComercialEmpresa(
  contatosDaEmpresa: { status: string }[],
): StatusAbordagem | "sem_contatos" {
  if (contatosDaEmpresa.length === 0) return "sem_contatos";
  let melhorRank = -1;
  let melhorStatus: StatusAbordagem | null = null;
  for (const c of contatosDaEmpresa) {
    const normalizado = normalizarStatusAbordagem(c.status);
    if (normalizado === "Perdido") continue;
    const rank = ORDEM_STATUS_EMPRESA.indexOf(normalizado);
    if (rank > melhorRank) {
      melhorRank = rank;
      melhorStatus = normalizado;
    }
  }
  return melhorStatus ?? "Perdido";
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
 * Não duplicar a lista em si: ambas derivam de STATUS_ENCERRADO + "Ganho"
 * (+ "Cliente", grafia legada do mesmo desfecho positivo).
 */
function isContatoSemAtividadeComercial(status: string): boolean {
  return isEncerrado(status) || status === "Ganho" || status === "Cliente";
}

/**
 * "COMUNICAÇÃO em andamento" — o contato já recebeu alguma mensagem
 * (STATUS_MENSAGEM_OU_ALEM), mas ainda não é conversa ativa nem encerramento.
 *
 * ATENÇÃO AO NOME (revisão de 2026-08-05): esta função mede COMUNICAÇÃO, não
 * necessariamente conversa avançada. A maioria dos status que ela inclui —
 * "Abordado", "E-mail enviado" — é comunicação inicial, não necessariamente
 * conversa em andamento. O nome antigo (`isContatoComunicacaoEmAndamento`) e
 * os rótulos de tela que diziam "Contatos já abordados — em andamento"
 * afirmavam mais do que o dado sustenta.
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
 * Card "Abordados" — conta abordagem pelo binário canônico (Seção 3 da
 * reestruturação de status/abordagem/cadência): existe evidência de
 * comunicação ativa enviada pela EC. Substitui a antiga régua "confirmada"
 * (só reunião/oportunidade/cliente) — não existe mais categoria indeterminada
 * para separar em duas gavetas.
 *
 * "Perdido" SEMPRE conta como já abordado (regra geral do CRM, 2026-08-20, a
 * pedido explícito do usuário): perder um contato pressupõe que ele já foi
 * trabalhado antes (aceite de conexão, envio de convite, alguma abordagem) —
 * não dá pra "perder" quem nunca foi contatado. Antes disto, um "Perdido"
 * sem nenhuma mensagem registrada (ex.: perdido logo após "Convite enviado")
 * caía incorretamente em "ainda não abordado".
 */
export function isContatoJaAbordado(contato: { status: string }): boolean {
  return contato.status === "Perdido" || isComunicacaoAtivaEnviada(contato.status);
}

/**
 * Card "Ainda não abordados" — complemento exato de isContatoJaAbordado
 * (binário, sem categoria indeterminada, nunca uma segunda régua — ver ali
 * para a regra de "Perdido"). Inclui quem nunca foi trabalhado, quem só está
 * conectado e qualquer status legado sem evidência de comunicação.
 */
export function isContatoAindaNaoAbordado(contato: { status: string }): boolean {
  return !isContatoJaAbordado(contato);
}

/**
 * Listas de status para os LINKS dos cards "Abordados"/"Ainda não abordados"
 * da página da Empresa — precisam ser a MESMA régua de isContatoJaAbordado/
 * isContatoAindaNaoAbordado (inclui "Perdido" em "já abordado"), nunca
 * STATUS_COMUNICACAO_ATIVA_ENVIADA/STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA
 * (que documentadamente EXCLUEM "Perdido" de propósito — corretas para o
 * significado mais estreito "teve mensagem confirmada", usado por outros
 * consumidores como o card "Mensagens enviadas"). Sem isto, o número do
 * card e o conjunto que o link abre voltariam a divergir (achado de
 * 2026-08-13 que este arquivo já documentava, ver comentário em
 * empresas/$id.tsx).
 */
export const STATUS_JA_ABORDADO = STATUS_ABORDAGEM_OFICIAIS.filter((s) =>
  isContatoJaAbordado({ status: s }),
);
export const STATUS_AINDA_NAO_ABORDADO = STATUS_ABORDAGEM_OFICIAIS.filter(
  (s) => !isContatoJaAbordado({ status: s }),
);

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
  emAgendamento: T[];
};

/**
 * Card "Encerrados" da página da Empresa — contato já abordado
 * (isContatoJaAbordado) mas SEM trabalho ativo em curso: nem em agendamento,
 * nem conectado aguardando mensagem, nem conversa ativa (literal ou legado).
 * Cobre "Perdido" (sempre, regra geral do CRM de 2026-08-20) e qualquer
 * status de mensagem/além que isContatoComunicacaoEmAndamento não considera
 * "em andamento" (ex.: "Ganho", legados terminais como "Sem interesse"/"Sem
 * fit"/"Cliente"). Mesma condição usada dentro de agruparContatosEmpresa —
 * fonte única para o card e para STATUS_ABORDADO_ENCERRADO (link), nunca
 * reescrita à mão em outro lugar.
 */
export function isContatoAbordadoEncerrado(status: string): boolean {
  if (isEmAgendamento(status)) return false;
  if (status === "Conectado") return false;
  if (status === "Perdido") return true;
  if (isConversaAtiva(status)) return false;
  if (!(STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(status)) return false;
  return !isContatoComunicacaoEmAndamento(status);
}

/**
 * Derivada, nunca digitada à mão — para o link do card "Encerrados" filtrar
 * exatamente o mesmo conjunto que o card conta (mesmo princípio de
 * STATUS_JA_ABORDADO/STATUS_AINDA_NAO_ABORDADO acima).
 */
export const STATUS_ABORDADO_ENCERRADO = STATUS_ABORDAGEM_OFICIAIS.filter(
  isContatoAbordadoEncerrado,
);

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
 * para os contadores desses 3 cards especificamente. "emAgendamento" no card
 * do topo ainda usa exatamente este grupo (sem divergência).
 *
 * Partição COMPLETA e SEM sobreposição de STATUS_ABORDAGEM_OFICIAIS, nesta ordem
 * de prioridade (cada contato cai em exatamente um grupo):
 * 1. emAgendamento — isEmAgendamento(status), ESTRITAMENTE só o literal "Em
 *    agendamento" (renomeado de "conversaAtiva"/isConversaAtiva e RESTRINGIDO
 *    em 2026-08-20, a pedido explícito do usuário — antes também incluía
 *    "Agendado"/"Em proposta"/legado; esses agora caem em abordadosAtivos,
 *    junto com o restante da comunicação em andamento). Sempre prevalece
 *    sobre "já abordado".
 * 2. conectados — status === "Conectado" exclusivamente (card próprio; nunca
 *    duplicado em "ainda não abordados" nem em "já abordados").
 * 3. abordadosEncerrados — "Perdido" SEMPRE cai aqui (regra geral do CRM,
 *    2026-08-20: perder pressupõe abordagem prévia — nunca em "ainda não
 *    abordados", mesmo sem uma mensagem especificamente registrada).
 * 4. naoAbordados — "Não conectado", "Convite enviado": nenhum dos dois teve
 *    mensagem enviada.
 * 5/6. abordados (STATUS_MENSAGEM_OU_ALEM, exceto o que já foi para
 *    emAgendamento) — split em abordadosAtivos (ainda em andamento, agora
 *    incluindo "Agendado"/"Em proposta") vs. abordadosEncerrados (Ganho/Sem
 *    interesse/Sem fit/Cliente legado), mantendo o mesmo critério "fechado"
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
    emAgendamento: [],
  };
  for (const c of contatosDaEmpresa) {
    if (isEmAgendamento(c.status)) {
      grupos.emAgendamento.push(c);
      continue;
    }
    if (c.status === "Conectado") {
      grupos.conectados.push(c);
      continue;
    }
    // isContatoAbordadoEncerrado já cobre "Perdido" (SEMPRE encerrado — regra
    // geral do CRM, 2026-08-20) e os status de mensagem/além que
    // isContatoComunicacaoEmAndamento não considera em andamento (Ganho,
    // legados terminais). Checado ANTES de isConversaAtiva/STATUS_MENSAGEM_OU_ALEM
    // porque ela mesma já exclui conversaAtiva internamente — fonte única,
    // nunca duas réguas divergentes para o mesmo bucket.
    if (isContatoAbordadoEncerrado(c.status)) {
      grupos.abordadosEncerrados.push(c);
      continue;
    }
    // Status que eram "conversaAtiva" (STATUS_CONVERSA_ATIVA, régua AMPLA)
    // antes da restrição de 2026-08-20 mas não são o literal estrito "Em
    // agendamento" (ex.: "Agendado", "Em proposta", "Respondeu"/"Em conversa"
    // legado) continuam sendo trabalho ATIVO em andamento — nunca "encerrado"
    // só por terem saído do bucket restrito.
    if (isConversaAtiva(c.status)) {
      grupos.abordadosAtivos.push(c);
      continue;
    }
    if (!(STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(c.status)) {
      grupos.naoAbordados.push(c);
      continue;
    }
    // Chegou até aqui: está em STATUS_MENSAGEM_OU_ALEM, não é conversaAtiva e
    // isContatoAbordadoEncerrado já disse que não é terminal — só resta ser
    // comunicação em andamento.
    grupos.abordadosAtivos.push(c);
  }
  return grupos;
}

// ---------------------------------------------------------------------------
// Views de Empresas baseadas em agregação de contatos — não existe
// migration/RPC no banco para isso, então a página de Empresas resolve o
// filtro em duas etapas: 1) busca leve de contatos (empresa_id, status) e do
// universo de ids de empresa; 2) esta função reduz isso a uma LISTA DE IDS;
// 3) a lista vira `.in("id", ids)` numa query server-side com paginação real
// (.range()). A tabela `empresas` em si NUNCA é buscada por completo.
//
// Só "sem-contatos" resta aqui (2026-09-12): as demais views agregadas que
// existiam (sem-abordagem, sem-conversa-ativa, conversa-ativa, abordagem-em-
// andamento, sem-conexao, sem-agendamento) foram REMOVIDAS a pedido explícito
// do usuário — eram agrupamentos genéricos que misturavam vários status
// oficiais de Contato sob um rótulo próprio, em vez do status real. Ver
// resolverIdsPorStatusContato logo abaixo, que as substitui com um filtro de
// multisseleção sobre STATUS_ABORDAGEM_OFICIAIS. "nao-mapeadas" continua fora
// daqui — depende só de `empresas.mapeada` (coluna própria), filtrada
// diretamente na query paginada (ver aplicarFiltrosEmpresas em
// empresas/index.tsx), sem precisar de agregação de contatos.
// ---------------------------------------------------------------------------

export const VIEWS_EMPRESA_COM_AGREGACAO = new Set(["sem-contatos"]);

/**
 * Resolve a view agregada "sem-contatos" de Empresas para a lista de ids que
 * casam com ela — empresas ausentes do mapa `contatosPorEmpresa` (nenhuma
 * linha de contato vinculada). Retorna `null` para qualquer outra `view` (o
 * chamador deve tratar `null` como "não aplicar este filtro").
 */
export function resolverIdsPorViewAgregada(
  view: string,
  contatosPorEmpresa: Record<string, { status: string }[]>,
  todosEmpresaIds: string[],
): string[] | null {
  if (!VIEWS_EMPRESA_COM_AGREGACAO.has(view)) return null;
  const comContatos = new Set(Object.keys(contatosPorEmpresa));
  return todosEmpresaIds.filter((id) => !comContatos.has(id));
}

/**
 * Filtro de "Status do contato" da listagem de Empresas (2026-09-12,
 * substitui os agrupamentos genéricos acima; semântica de "Não conectado"
 * corrigida em 2026-09-16, decisão explícita do usuário) — multisseleção
 * sobre os 9 status oficiais de Contato (STATUS_ABORDAGEM_OFICIAIS). Semântica
 * cumulativa (OR entre as opções marcadas), mesmo padrão já usado pelos
 * demais campos desta página (status/segmento/prioridade/responsável, ver
 * aplicarFiltrosEmpresas em empresas/index.tsx) — a empresa aparece se
 * satisfizer QUALQUER uma das opções selecionadas, contada uma única vez.
 *
 * 8 das 9 opções ("Convite enviado", "Conectado", "Em nutrição", "Em
 * agendamento", "Agendado", "Em proposta", "Perdido", "Ganho") são EXISTÊNCIA
 * de status ATUAL — `empresaPossuiContatoNoStatusAtual` (acima), nunca
 * histórico. Diferente das antigas views "sem-X", uma empresa sem nenhum
 * contato nunca pode casar com uma lista de status não vazia, então esse
 * ramo não precisa do universo completo de ids de empresa.
 *
 * "Não conectado" é a EXCEÇÃO deliberada (bug real corrigido nesta tarefa):
 * NÃO significa "existe contato com status literal 'Não conectado'" — isso
 * inflava o filtro com empresas que tinham outro contato claramente
 * conectado (ex.: um "Não conectado" + um "Em nutrição" aparecia errado aqui).
 * Significa `isEmpresaSemConexao` (acima) — a MESMA função do card "Empresas
 * sem conexão" — para que filtro e card representem sempre a mesma população
 * (invariante travado em dashboard-empresas-sem-conexao.test.ts).
 * `idsEmpresaComEvidenciaHistoricaDeConexao` (default vazio) só importa
 * quando "Não conectado" está selecionado — mesmo parâmetro que
 * `resolverIdsEmpresasSemConexao` já recebe, calculado pelo chamador.
 */
export function resolverIdsPorStatusContato(
  statusSelecionados: readonly string[],
  contatosPorEmpresa: Record<string, { status: string }[]>,
  idsEmpresaComEvidenciaHistoricaDeConexao: ReadonlySet<string> = new Set(),
): string[] {
  const selecionados = new Set(statusSelecionados);
  const naoConectadoSelecionado = selecionados.has("Não conectado");
  const statusAtuaisSelecionados = [...selecionados].filter((s) => s !== "Não conectado");
  return Object.entries(contatosPorEmpresa)
    .filter(([empresaId, lista]) => {
      if (statusAtuaisSelecionados.some((s) => empresaPossuiContatoNoStatusAtual(lista, s))) {
        return true;
      }
      return (
        naoConectadoSelecionado &&
        isEmpresaSemConexao(lista, idsEmpresaComEvidenciaHistoricaDeConexao.has(empresaId))
      );
    })
    .map(([id]) => id);
}

// ---------------------------------------------------------------------------
// Resolução de ids de empresa para os 3 cards "Empresas sem abordagem/
// conexão/agendamento" (Dashboard, routes/index.tsx) e para as views
// homônimas da listagem de Empresas (routes/empresas/index.tsx) — MESMA fonte
// para contador e drill-down, por construção (nenhum dos dois lados reimplementa
// a regra: os dois chamam a função abaixo com os dados que já carregam).
// População-base preservada da implementação anterior (RPC
// `dashboard_kpis_agregados`, ver dashboardAgregacao.ts): só entram empresas
// com PELO MENOS 1 contato — `contatosPorEmpresa` já é, por construção (nunca
// tem chave para empresa sem contato), esse universo.
// ---------------------------------------------------------------------------

export function resolverIdsEmpresasSemAbordagemAtual(
  contatosPorEmpresa: Record<string, { status: string }[]>,
): string[] {
  return Object.entries(contatosPorEmpresa)
    .filter(([, contatos]) => isEmpresaSemAbordagemAtual(contatos))
    .map(([id]) => id);
}

export function resolverIdsEmpresasSemAgendamentoAtual(
  contatosPorEmpresa: Record<string, { status: string }[]>,
): string[] {
  return Object.entries(contatosPorEmpresa)
    .filter(([, contatos]) => isEmpresaSemAgendamentoAtual(contatos))
    .map(([id]) => id);
}

/**
 * `idsEmpresaComEvidenciaHistoricaDeConexao` — ids de empresa que já têm, por
 * construção de quem chama, pelo menos 1 contato "Perdido" cujo histórico
 * real prova conexão alcançada antes da perda (ver `isEmpresaSemConexao`
 * acima para a régua completa). Nunca calculado aqui: pertence a
 * indicadores.ts (filtrarContatosQueAlcancaramEtapa/STATUS_IMPLICAM_CONECTADO).
 */
export function resolverIdsEmpresasSemConexao(
  contatosPorEmpresa: Record<string, { status: string }[]>,
  idsEmpresaComEvidenciaHistoricaDeConexao: ReadonlySet<string>,
): string[] {
  return Object.entries(contatosPorEmpresa)
    .filter(([empresaId, contatos]) =>
      isEmpresaSemConexao(contatos, idsEmpresaComEvidenciaHistoricaDeConexao.has(empresaId)),
    )
    .map(([id]) => id);
}

// ---------------------------------------------------------------------------
// Leads (Pipeline → Leads, 2026-08-27) — visão sintética da PROSPECÇÃO de
// Contatos. `/leads` conta cada coluna via 9 queries `count:"exact",
// head:true` server-side (useLeadsPipeline.ts) — nunca precisou de uma
// agregação client-side própria. A função que existia aqui para esse fim
// (`contarContatosPorStatusOficial`) nunca teve consumidor real e foi
// removida na auditoria de métricas de 2026-09-02: era uma implementação
// DUPLICADA, byte-a-byte idêntica em regra, de `contarContatosPorStatusAtual`
// (indicadores.ts) — a que de fato alimenta "Onde os contatos estão hoje" em
// Indicadores Comerciais. Manter as duas vivas arriscava uma delas ficar
// desatualizada em silêncio se a régua de normalização mudasse (mesmo
// princípio de "fonte única" documentado no topo deste arquivo). A cobertura
// de teste (>1000 registros, percentual com denominador real, invariante de
// mover-1-contato) foi portada para indicadores.test.ts junto com a função
// que continua viva.
// ---------------------------------------------------------------------------
