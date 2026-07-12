// ---------------------------------------------------------------------------
// Funções e constantes compartilhadas entre content.js e background.js.
// Carregado como script clássico nos dois contextos — via content_scripts no
// manifest.json (content.js) e via importScripts() no service worker
// (background.js). Não usar import/export aqui.
//
// Régua de status/prioridade: o bloco marcado abaixo (STATUS_CONTATO:
// GENERATED) é gerado a partir da fonte única real do CRM
// (src/lib/crm/situacao.ts + constants.ts) por scripts/statusSync.ts — nunca
// editar esse trecho à mão. Depois de mudar a régua no CRM, rodar:
//   npm run sync:extension-status
// Um teste (src/lib/crm/statusSync.test.ts) falha se o bloco ficar
// defasado em relação à fonte real.
// ---------------------------------------------------------------------------

/**
 * Aceita somente https://www.linkedin.com/in/<slug> (ou subdomínio linkedin.com),
 * remove query string, hash e barra final, força lowercase. Retorna null para
 * qualquer outra seção do LinkedIn (empresa, feed, jobs, sales, learning,
 * grupos, buscas etc.) — nenhuma delas bate com o padrão /in/<slug> exigido
 * abaixo, então cai no null sem precisar de uma lista de bloqueio separada.
 */
function normalizeLinkedinUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  if (!/^https?:$/.test(url.protocol)) return null;
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;

  const match = url.pathname.match(/^\/in\/([^/]+)\/?$/i);
  if (!match || !match[1]) return null;

  let slug;
  try {
    slug = decodeURIComponent(match[1]).toLowerCase().trim();
  } catch {
    slug = match[1].toLowerCase().trim();
  }
  if (!slug) return null;

  return `https://www.linkedin.com/in/${slug}`;
}

/**
 * Extrai só o slug do perfil (ex.: "joao-silva"), sem protocolo, domínio,
 * query string, fragmento ou barra final — formato exigido pela coluna
 * `contatos.linkedin_normalizado` (ver migration correspondente em
 * supabase/migrations/ e docs/lista-tabelas-colunas-supabase.md). Delega toda
 * a validação para normalizeLinkedinUrl (aceita URL crua OU já normalizada) —
 * retorna null nos mesmos casos em que normalizeLinkedinUrl retorna null.
 *
 * Continua existindo separado de normalizeLinkedinUrl (que retorna a URL
 * completa) porque a coluna `contatos.linkedin` (existente, com índice único
 * em lower(linkedin)) guarda a URL inteira — só linkedin_normalizado guarda
 * o slug puro.
 */
function extrairSlugLinkedin(rawUrlOuNormalizado) {
  const normalizado = normalizeLinkedinUrl(rawUrlOuNormalizado);
  if (!normalizado) return null;
  const match = normalizado.match(/\/in\/([^/]+)\/?$/i);
  return match ? match[1] : null;
}

// STATUS_CONTATO:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/situacao.ts
// (STATUS_ABORDAGEM_OFICIAIS/STATUS_ABORDAGEM_ALIASES) e constants.ts
// (PRIORIDADE_CONTATO), a fonte única real do CRM. Para atualizar, edite
// esses arquivos e rode: npm run sync:extension-status
const STATUS_OFICIAIS = [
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
  "Sem interesse",
  "Sem fit",
  "Perdido",
  "Cliente",
];
const PRIORIDADE_OFICIAIS = [
  "Alta",
  "Média",
  "Baixa",
  "Descartar",
];
const STATUS_ALIASES_NORMALIZACAO = {
  "Não abordado": ["Não abordado","Não iniciado","Iniciado","A iniciar","Sem abordagem","Não abordado/iniciado"],
  "Convite enviado": ["Convite enviado","Convite enviado/conectado","Convites enviados"],
  "Conectado": ["Conectado","Conexão aceita","Convite aceito","Conectado aguardando mensagem"],
  "Não aceitou": ["Não aceitou","Nao aceitou","Convite não aceito","Convite recusado","Ainda não aceitou"],
  "1º MENSAGEM ENVIADA": ["1º MENSAGEM ENVIADA","Mensagem enviada","Enviado","Mensagem enviada LinkedIn","Mensagens enviadas"],
  "2º MENSAGEM ENVIADA": ["2º MENSAGEM ENVIADA","Segunda mensagem enviada","2a mensagem enviada","Segunda mensagem","Follow-up de mensagem enviado"],
  "Respondeu": ["Respondeu","Respondido","Respondeu LinkedIn"],
  "Em conversa": ["Em conversa"],
  "E-mail enviado": ["E-mail enviado","Email enviado"],
  "Apresentação enviada": ["Apresentação enviada","Apresentacao enviada"],
  "Follow-up necessário": ["Follow-up necessário","Follow-up necessario","Follow up necessario","Follow up","Follow-up"],
  "Reunião agendada": ["Reunião agendada","Reuniao agendada"],
  "Reunião realizada": ["Reunião realizada","Reuniao realizada"],
  "Oportunidade criada": ["Oportunidade criada"],
  "Sem interesse": ["Sem interesse","Não tem interesse","Não têm interesse","Não possui interesse","Não demonstrou interesse"],
  "Sem fit": ["Sem fit","Fora do perfil","Sem aderência","Sem sinergia"],
  "Perdido": ["Perdido","Fechado — Perdido","Fechado - Perdido","Cliente recusou","Oportunidade perdida"],
  "Cliente": ["Cliente","Ganho","Fechado — Ganho","Fechado - Ganho"],
};
// STATUS_CONTATO:GENERATED:END

function isStatusOficial(status) {
  return STATUS_OFICIAIS.includes(status);
}

function isPrioridadeOficial(prioridade) {
  return PRIORIDADE_OFICIAIS.includes(prioridade);
}

// Mesma normalização de chave de situacao.ts (normalizarChave) — remove
// acentos, baixa a caixa, colapsa espaços — para o mapa de aliases abaixo
// reconhecer variações de grafia (não só a grafia antiga exata).
function normalizarChaveStatus(v) {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const STATUS_ALIASES_MAP = new Map();
for (const oficial of Object.keys(STATUS_ALIASES_NORMALIZACAO)) {
  for (const variante of STATUS_ALIASES_NORMALIZACAO[oficial]) {
    STATUS_ALIASES_MAP.set(normalizarChaveStatus(variante), oficial);
  }
}

/**
 * Normaliza um status de contato (qualquer grafia/variação conhecida) para o
 * valor oficial — mesma régua e mesmo fallback de situacao.ts:
 * normalizarStatusAbordagem (valor vazio/desconhecido cai em "Não abordado").
 * Usar quando o valor ainda não é garantidamente um status já validado (ex.:
 * dado importado) — para status já salvo no CRM, ver normalizarStatusParaExibicao.
 */
function normalizarStatusAbordagem(status) {
  if (!status) return "Não abordado";
  const chave = normalizarChaveStatus(status);
  if (!chave) return "Não abordado";
  return STATUS_ALIASES_MAP.get(chave) || "Não abordado";
}

/** Resolve o status ATUAL de exibição de um contato JÁ CADASTRADO no CRM — se vier
 * uma grafia antiga/variação conhecida (banco ainda não migrado), mostra/realça
 * como o nome novo equivalente, SEM alterar o dado salvo. Diferente de
 * normalizarStatusAbordagem: nunca coage um valor desconhecido para "Não
 * abordado" (um status real, só não reconhecido pela lista de aliases, deve
 * continuar aparecendo como está — nunca mentir que o contato "não foi abordado"). */
function normalizarStatusParaExibicao(status) {
  if (!status) return status;
  const chave = normalizarChaveStatus(status);
  return STATUS_ALIASES_MAP.get(chave) || status;
}

/**
 * Mesma regra do CRM principal (situacao.ts: isAbordado) — qualquer status
 * diferente de "Não abordado" conta como abordagem comercial já iniciada.
 */
function statusIndicaAbordagem(status) {
  return status !== "Não abordado";
}

/** "YYYY-MM-DD" de hoje em fuso LOCAL — mesma implementação de atividades.ts (hojeISO).
 * Nunca usar toISOString() aqui: ele converte para UTC e erra a data perto da
 * virada do dia no fuso do usuário (ex.: 22h no Brasil já é o dia seguinte em UTC). */
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Soma dias a uma data "YYYY-MM-DD" em fuso local, sem tocar em nenhum Date externo
 * (o Date criado aqui é local à função). Mesma implementação de atividades.ts (somarDias). */
function somarDias(dataISO, dias) {
  const [y, m, d] = dataISO.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/**
 * Status que fazem parte da cadência automática de cobrança — mesma lista de
 * atividades.ts (STATUS_COM_CADENCIA_AUTOMATICA). Só estes têm proximo_followup
 * calculado automaticamente por dias fixos.
 */
const STATUS_COM_CADENCIA_AUTOMATICA = [
  "Convite enviado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
];

/**
 * proximo_followup calculado a partir do novo status — mesma implementação
 * (e mesmos prazos) de atividades.ts: calcularProximoFollowupPorStatus.
 * null quando o status não define regra automática — a MAIORIA dos status
 * oficiais cai aqui (não é "não mexer": ver aplicarRegraFollowupPorStatus
 * abaixo, que decide o que fazer com esse null).
 */
function calcularProximoFollowupPorStatus(status, dataBaseISO) {
  const base = dataBaseISO || hojeISO();
  if (status === "Convite enviado") return somarDias(base, 2);
  if (status === "1º MENSAGEM ENVIADA") return somarDias(base, 7);
  if (status === "2º MENSAGEM ENVIADA") return somarDias(base, 7);
  return null;
}

/**
 * Mesma decisão de atividades.ts: aplicarRegraFollowupPorStatus. Retorna:
 * - uma data "YYYY-MM-DD": o novo status entrou na cadência automática.
 * - null: o novo status NÃO tem cadência automática, mas o status ANTERIOR
 *   estava nela — limpa o campo em vez de deixar a data da etapa anterior.
 * - undefined: nenhum dos dois casos acima — não mexe no campo (preserva
 *   qualquer data definida manualmente pelo usuário/tarefa).
 */
function aplicarRegraFollowupPorStatus(statusAnterior, novoStatus, dataBaseISO) {
  const novoFollowup = calcularProximoFollowupPorStatus(novoStatus, dataBaseISO);
  if (novoFollowup) return novoFollowup;
  if (statusAnterior && STATUS_COM_CADENCIA_AUTOMATICA.includes(statusAnterior)) return null;
  return undefined;
}

/**
 * Rótulo do botão de reagendamento manual — mesma implementação de
 * atividades.ts: getRotuloReagendarCadencia. Mantém o status atual, só
 * empurra proximo_followup para frente (calculado de novo a partir de hoje).
 * null quando o status não pertence à cadência automática (não faz sentido
 * reagendar — não inventa prazo para status fora da régua oficial).
 */
function getRotuloReagendarCadencia(status) {
  if (status === "Convite enviado") return "Ainda não aceitou — reagendar +2 dias";
  if (status === "1º MENSAGEM ENVIADA") return "Ainda sem resposta — reagendar +7 dias";
  if (status === "2º MENSAGEM ENVIADA") return "Ainda sem resposta — reagendar +7 dias";
  return null;
}
