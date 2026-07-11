// ---------------------------------------------------------------------------
// Funções e constantes compartilhadas entre content.js e background.js.
// Carregado como script clássico nos dois contextos — via content_scripts no
// manifest.json (content.js) e via importScripts() no service worker
// (background.js). Não usar import/export aqui.
//
// Régua de status: a MESMA régua oficial já usada pelo CRM principal em
// src/lib/crm/situacao.ts (STATUS_ABORDAGEM_OFICIAIS). Se a régua do CRM
// mudar no futuro, atualizar as duas em conjunto.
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

/** Régua oficial de status de abordagem do CRM (mesma lista de situacao.ts: STATUS_ABORDAGEM_OFICIAIS).
 * "1º MENSAGEM ENVIADA"/"2º MENSAGEM ENVIADA" (antes "Mensagem enviada"/"Segunda
 * mensagem enviada") — nomes antigos nunca oferecidos como opção nova aqui, só
 * reconhecidos para exibição via normalizarStatusParaExibicao() abaixo. */
const STATUS_OFICIAIS = [
  "Não abordado",
  "Convite enviado",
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

function isStatusOficial(status) {
  return STATUS_OFICIAIS.includes(status);
}

/** Régua oficial de prioridade de contato (mesma lista de constants.ts: PRIORIDADE_CONTATO). */
const PRIORIDADE_OFICIAIS = ["Alta", "Média", "Baixa", "Descartar"];

function isPrioridadeOficial(prioridade) {
  return PRIORIDADE_OFICIAIS.includes(prioridade);
}

/**
 * Mapa de leitura para grafias ANTIGAS (renomeadas em tarefa anterior) — usado só
 * para reconhecer/destacar corretamente o status de um contato já salvo no banco
 * ANTES da atualização de dados (Etapa 10 do pedido), nunca para oferecer o nome
 * antigo como opção nova (STATUS_OFICIAIS acima já não os contém).
 */
const STATUS_ALIASES_ANTIGOS = {
  "Mensagem enviada": "1º MENSAGEM ENVIADA",
  "Segunda mensagem enviada": "2º MENSAGEM ENVIADA",
};

/** Resolve o status ATUAL de exibição — se vier uma grafia antiga (banco ainda não
 * migrado), mostra/realça como o nome novo equivalente sem alterar o dado salvo. */
function normalizarStatusParaExibicao(status) {
  return STATUS_ALIASES_ANTIGOS[status] || status;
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
