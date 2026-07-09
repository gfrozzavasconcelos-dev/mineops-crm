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

/** Régua oficial de status de abordagem do CRM (mesma lista de situacao.ts). */
const STATUS_OFICIAIS = [
  "Não abordado",
  "Convite enviado",
  "Mensagem enviada",
  "Respondeu",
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

/**
 * Dias a somar à data de hoje para calcular proximo_followup, por status.
 * "limpar" = zera o campo. null = não mexer automaticamente (Não abordado).
 *
 * Adaptado da régua de follow-up pedida originalmente para a extensão (que
 * usava um vocabulário próprio, com "Conectado", "Em conversa", "Proposta
 * enviada" etc.) para a régua oficial do CRM, decidido com o usuário nesta
 * tarefa. Status oficiais sem equivalente 1:1 na régua original ganharam um
 * prazo por analogia de estágio (ver README da extensão, seção "Régua de
 * follow-up"):
 * - E-mail enviado / Apresentação enviada: mesmo prazo de "Mensagem enviada" (7d).
 * - Follow-up necessário: mesmo prazo de "Respondeu" (3d) — é literalmente o
 *   estágio que pede reengajamento rápido.
 * - Reunião realizada / Oportunidade criada: mesmo prazo de "Em negociação"
 *   do vocabulário original (5d) — fase ativa de negociação.
 */
const FOLLOWUP_DIAS_POR_STATUS = {
  "Não abordado": null,
  "Convite enviado": 7,
  "Mensagem enviada": 7,
  Respondeu: 3,
  "E-mail enviado": 7,
  "Apresentação enviada": 7,
  "Follow-up necessário": 3,
  "Reunião agendada": 1,
  "Reunião realizada": 5,
  "Oportunidade criada": 5,
  "Sem interesse": "limpar",
  "Sem fit": "limpar",
  Perdido: "limpar",
  Cliente: "limpar",
};

/**
 * Mesma regra do CRM principal (situacao.ts: isAbordado) — qualquer status
 * diferente de "Não abordado" conta como abordagem comercial já iniciada.
 */
function statusIndicaAbordagem(status) {
  return status !== "Não abordado";
}

/**
 * Retorna: undefined (não incluir no PATCH — não mexer no campo), null (limpar
 * o campo) ou uma data "YYYY-MM-DD" (novo valor de proximo_followup).
 */
function calcularProximoFollowup(status) {
  const regra = FOLLOWUP_DIAS_POR_STATUS[status];
  if (regra === undefined || regra === null) return undefined;
  if (regra === "limpar") return null;
  const base = new Date();
  base.setUTCDate(base.getUTCDate() + regra);
  return base.toISOString().slice(0, 10);
}

function hojeISO() {
  return new Date().toISOString().slice(0, 10);
}
