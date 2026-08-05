// ---------------------------------------------------------------------------
// ORIGEM DO LEAD — prospecção ativa da EC Projetos vs. lead recebido pelo PRM
// da Minitab vs. outras origens.
//
// SEM MIGRATION: a origem já é estruturada em `contatos.fonte` (coluna `text`
// existente, usada no cadastro, na importação CSV — coluna "Fonte" — e no CSV
// gerado pela extensão de scraping). Só faltava um valor canônico para o PRM e
// predicados centralizados; criar coluna nova aqui seria duplicar dado.
//
// A regra vive aqui, nunca no componente: o selo visual só REPRESENTA a origem.
// ---------------------------------------------------------------------------

import { FONTE_PRM_MINITAB, FONTES_PROSPECCAO_ATIVA } from "./constants";

function normalizar(valor: string | null | undefined): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Grafias aceitas para "lead recebido pelo PRM da Minitab".
 *
 * Existe porque o valor pode chegar de importação antiga, digitação manual ou
 * planilha — e um lead de parceiro classificado como "Outro" por causa de um
 * acento perdido some do indicador de conversão por origem.
 */
const ALIASES_PRM = [
  FONTE_PRM_MINITAB,
  "prm minitab",
  "minitab prm",
  "prm da minitab",
  "minitab",
  "prm",
  "partner minitab",
  "lead minitab",
].map(normalizar);

const PRM = new Set(ALIASES_PRM);

/** true quando a origem indica lead recebido pelo PRM da Minitab. */
export function isLeadPrmMinitab(fonte: string | null | undefined): boolean {
  const chave = normalizar(fonte);
  return chave !== "" && PRM.has(chave);
}

/**
 * true quando a origem é prospecção ATIVA da EC Projetos (LinkedIn, pesquisa
 * manual, base interna, evento, site). "Indicação" e "Outro" ficam de fora de
 * propósito: não são prospecção nossa nem lead de parceiro, e somá-los a
 * qualquer um dos dois lados distorceria a conversão por origem.
 */
export function isProspeccaoAtiva(fonte: string | null | undefined): boolean {
  const chave = normalizar(fonte);
  if (chave === "") return false;
  if (isLeadPrmMinitab(fonte)) return false;
  return FONTES_PROSPECCAO_ATIVA.map(normalizar).includes(chave);
}

export type ClassificacaoOrigem = "prm_minitab" | "prospeccao_ativa" | "outra" | "sem_origem";

/** Classificação exaustiva e mutuamente exclusiva — base dos indicadores por origem. */
export function classificarOrigem(fonte: string | null | undefined): ClassificacaoOrigem {
  if (!normalizar(fonte)) return "sem_origem";
  if (isLeadPrmMinitab(fonte)) return "prm_minitab";
  if (isProspeccaoAtiva(fonte)) return "prospeccao_ativa";
  return "outra";
}

export const LABEL_ORIGEM: Record<ClassificacaoOrigem, string> = {
  prm_minitab: "Lead recebido pelo PRM da Minitab",
  prospeccao_ativa: "Prospecção ativa da EC Projetos",
  outra: "Outra origem",
  sem_origem: "Origem não informada",
};
