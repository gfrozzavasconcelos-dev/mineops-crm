import { toast } from "sonner";
import {
  diasDeAtraso,
  isAtividadeHoje,
  isAtividadeAtrasada,
  isAtividadeFutura,
} from "@/lib/crm/atividades";
import type {
  LinhaBase,
  AbordagemLinha,
  TarefaLinha,
  OportunidadeLinha,
} from "@/hooks/useAtividadesData";

/**
 * Helpers de ordenação/filtro/exibição compartilhados entre a central completa
 * (`/atividades`) e as visões dedicadas (`/atividades-hoje`, `/atividades-atrasadas`)
 * — extraídos para não duplicar a mesma lógica em 3 arquivos (Rodada 5).
 */

const RANK_PRIORIDADE: Record<string, number> = { Alta: 0, Média: 1, Baixa: 2, Descartar: 3 };
function rankPrioridade(p: string | null): number {
  return RANK_PRIORIDADE[p ?? ""] ?? 4;
}

export type ViewJanela = "todas" | "hoje" | "atrasadas" | "futuras";

/**
 * Ordem: na janela "hoje" → prioridade alta, tipo de ação, responsável, empresa.
 * Nas demais janelas → atrasada primeiro, maior atraso primeiro, data mais antiga
 * primeiro, prioridade alta, responsável, empresa (Parte 9 do pedido original).
 */
export function compararLinhas(a: LinhaBase, b: LinhaBase, viewJanela: ViewJanela): number {
  if (viewJanela === "hoje") {
    const pa = rankPrioridade(a.prioridade),
      pb = rankPrioridade(b.prioridade);
    if (pa !== pb) return pa - pb;
    if (a.tipoOrdem !== b.tipoOrdem) return a.tipoOrdem.localeCompare(b.tipoOrdem);
    if (a.responsavelNome !== b.responsavelNome)
      return a.responsavelNome.localeCompare(b.responsavelNome);
    return a.empresaNome.localeCompare(b.empresaNome);
  }
  const atrasadaA = isAtividadeAtrasada(a);
  const atrasadaB = isAtividadeAtrasada(b);
  if (atrasadaA !== atrasadaB) return atrasadaA ? -1 : 1;
  if (atrasadaA && a.dataPrevista && b.dataPrevista) {
    const diff = diasDeAtraso(a.dataPrevista) - diasDeAtraso(b.dataPrevista);
    if (diff !== 0) return -diff;
  }
  if (a.dataPrevista !== b.dataPrevista) {
    if (!a.dataPrevista) return 1;
    if (!b.dataPrevista) return -1;
    return a.dataPrevista < b.dataPrevista ? -1 : 1;
  }
  const pa = rankPrioridade(a.prioridade),
    pb = rankPrioridade(b.prioridade);
  if (pa !== pb) return pa - pb;
  if (a.responsavelNome !== b.responsavelNome)
    return a.responsavelNome.localeCompare(b.responsavelNome);
  return a.empresaNome.localeCompare(b.empresaNome);
}

export function filtrarPorJanela<T extends { dataPrevista: string | null }>(
  linhas: T[],
  viewJanela: ViewJanela,
): T[] {
  if (viewJanela === "hoje") return linhas.filter((a) => isAtividadeHoje(a));
  if (viewJanela === "atrasadas") return linhas.filter((a) => isAtividadeAtrasada(a));
  if (viewJanela === "futuras") return linhas.filter((a) => isAtividadeFutura(a));
  return linhas;
}

/**
 * Ordenação clicável por coluna (Seção 4 do pedido) — só entra em ação quando
 * o usuário clica um cabeçalho ordenável; sem seleção, `compararLinhas` (ordem
 * padrão já existente) continua no comando. Filtro sempre restringe primeiro;
 * isto só reorganiza o conjunto já filtrado, nunca decide o que aparece.
 * "Contato" só existe na tabela de Abordagens — `contatoNomeDe` é opcional
 * porque Tarefas/Oportunidades não têm essa coluna.
 */
export type CampoOrdenavel = "contato" | "empresa" | "dataPrevista" | "prioridade" | "responsavel";
export type Ordenacao = { campo: CampoOrdenavel; direcao: "asc" | "desc" } | null;

export function ordenarLinhas<T extends LinhaBase>(
  linhas: T[],
  ordenacao: Ordenacao,
  contatoNomeDe?: (linha: T) => string,
): T[] {
  if (!ordenacao) return linhas;
  const mult = ordenacao.direcao === "asc" ? 1 : -1;
  return [...linhas].sort((a, b) => {
    switch (ordenacao.campo) {
      case "contato":
        return contatoNomeDe ? mult * contatoNomeDe(a).localeCompare(contatoNomeDe(b)) : 0;
      case "empresa":
        return mult * a.empresaNome.localeCompare(b.empresaNome);
      case "prioridade":
        return mult * (rankPrioridade(a.prioridade) - rankPrioridade(b.prioridade));
      case "responsavel":
        return mult * a.responsavelNome.localeCompare(b.responsavelNome);
      case "dataPrevista":
      default: {
        // Sem data sempre por último, nas duas direções — nunca inverte com a
        // troca de asc/desc (não é um "valor" comparável, é ausência de dado).
        if (a.dataPrevista === b.dataPrevista) return 0;
        if (!a.dataPrevista) return 1;
        if (!b.dataPrevista) return -1;
        return mult * (a.dataPrevista < b.dataPrevista ? -1 : 1);
      }
    }
  });
}

/**
 * Filtros COMUNS às 3 naturezas (abordagens/tarefas/oportunidades) — só campos
 * que existem em `LinhaBase`. Empresa/Responsável/Prioridade são cumulativos
 * (seleção múltipla, lógica OU dentro do mesmo campo — vazio = todos, nunca
 * filtra); combinam entre si e com os demais filtros por AND (Seção 3 do
 * pedido). `somentePrioridadeAlta` é o toggle já existente antes desta tarefa —
 * mantido funcionando junto com o novo filtro de prioridade multi-seleção
 * (podem coexistir sem contradição: o toggle é só um atalho para "Alta").
 */
export type FiltrosComuns = {
  somentePrioridadeAlta: boolean;
  responsaveis: string[];
  empresas: string[];
  prioridades: string[];
  dataDe: string;
  dataAte: string;
};

export const FILTROS_COMUNS_VAZIO: FiltrosComuns = {
  somentePrioridadeAlta: false,
  responsaveis: [],
  empresas: [],
  prioridades: [],
  dataDe: "",
  dataAte: "",
};

export function aplicarFiltrosComuns<T extends LinhaBase>(linhas: T[], opts: FiltrosComuns): T[] {
  return linhas.filter((l) => {
    if (opts.somentePrioridadeAlta && l.prioridade !== "Alta") return false;
    if (opts.prioridades.length > 0 && !opts.prioridades.includes(l.prioridade ?? "")) return false;
    if (opts.responsaveis.length > 0 && !opts.responsaveis.includes(l.responsavelId ?? "none"))
      return false;
    if (opts.empresas.length > 0 && !opts.empresas.includes(l.empresaId ?? "none")) return false;
    if (opts.dataDe && (!l.dataPrevista || l.dataPrevista < opts.dataDe)) return false;
    if (opts.dataAte && (!l.dataPrevista || l.dataPrevista > opts.dataAte)) return false;
    return true;
  });
}

/**
 * Normaliza texto para busca: remove acentos (NFD), baixa a caixa, colapsa
 * espaços — mesma técnica já usada em vários pontos do CRM (ex.:
 * normalizeNomeChave em dedupe.ts), replicada aqui em vez de importar de um
 * módulo de entidade só para isto (busca é um conceito de UI, não de dedup).
 */
export function normalizarBusca(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function algumCampoContem(campos: (string | null | undefined)[], buscaNorm: string): boolean {
  if (!buscaNorm) return true;
  return campos.some((c) => c && normalizarBusca(c).includes(buscaNorm));
}

/** Placeholder único da barra de busca das 3 naturezas — mesmo texto em Hoje e Atrasadas. */
export const PLACEHOLDER_BUSCA_ATIVIDADES =
  "Buscar por contato, empresa, cargo, área ou próxima ação";

export function buscaBateAbordagem(a: AbordagemLinha, buscaNorm: string): boolean {
  return algumCampoContem(
    [a.contatoNome, a.empresaNome, a.cargo, a.area, a.acaoRecomendada, a.responsavelNome],
    buscaNorm,
  );
}

export function buscaBateTarefa(t: TarefaLinha, buscaNorm: string): boolean {
  return algumCampoContem(
    [t.titulo, t.empresaNome, t.responsavelNome, t.tipo, ...t.contatos.map((c) => c.nome)],
    buscaNorm,
  );
}

export function buscaBateOportunidade(o: OportunidadeLinha, buscaNorm: string): boolean {
  return algumCampoContem(
    [o.nome, o.empresaNome, o.etapaOuStatus, o.proximoPasso, o.responsavelNome],
    buscaNorm,
  );
}

/**
 * Filtros exclusivos da tabela de Abordagens (Seção 3 do pedido): Contato e
 * Cargo/Área são texto livre (comparação parcial, sem acento/caixa); Área,
 * Status da cadência e Próxima ação são seleção múltipla cumulativa (OU
 * dentro do campo, AND entre campos — mesma régua de aplicarFiltrosComuns).
 */
export type FiltrosAbordagem = {
  contato: string;
  cargoArea: string;
  areas: string[];
  status: string[];
  acoes: string[];
};

export const FILTROS_ABORDAGEM_VAZIO: FiltrosAbordagem = {
  contato: "",
  cargoArea: "",
  areas: [],
  status: [],
  acoes: [],
};

export function aplicarFiltrosAbordagem(
  linhas: AbordagemLinha[],
  f: FiltrosAbordagem,
): AbordagemLinha[] {
  const contatoNorm = normalizarBusca(f.contato);
  const cargoAreaNorm = normalizarBusca(f.cargoArea);
  return linhas.filter((a) => {
    if (contatoNorm && !normalizarBusca(a.contatoNome).includes(contatoNorm)) return false;
    if (cargoAreaNorm) {
      const bateCargo = a.cargo && normalizarBusca(a.cargo).includes(cargoAreaNorm);
      const bateArea = a.area && normalizarBusca(a.area).includes(cargoAreaNorm);
      if (!bateCargo && !bateArea) return false;
    }
    if (f.areas.length > 0 && !f.areas.includes(a.area ?? "")) return false;
    if (f.status.length > 0 && !f.status.includes(a.statusCadencia)) return false;
    if (f.acoes.length > 0 && !f.acoes.includes(a.tipo)) return false;
    return true;
  });
}

/** Badge de prazo — "Hoje" / "Atrasada há Xd". Não reaproveita ActivityBadge (usado em Contatos/Tarefas com "Atrasado", masculino). */
export function PrazoBadge({ dataPrevista }: { dataPrevista: string | null }) {
  if (!dataPrevista) return null;
  if (isAtividadeAtrasada({ dataPrevista })) {
    return (
      <span className="text-xs px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-medium whitespace-nowrap">
        Atrasada há {diasDeAtraso(dataPrevista)}d
      </span>
    );
  }
  if (isAtividadeHoje({ dataPrevista })) {
    return (
      <span className="text-xs px-1.5 py-0.5 rounded bg-accent/15 text-accent font-medium whitespace-nowrap">
        Hoje
      </span>
    );
  }
  return null;
}

export function copiarTexto(texto: string, label: string) {
  // writeText() é assíncrono e pode rejeitar (permissão negada, contexto
  // inseguro, foco perdido) — sem tratar a promise, o toast de sucesso
  // aparecia mesmo quando a cópia de fato falhava (achado do check-up).
  navigator.clipboard.writeText(texto).then(
    () => toast.success(`${label} copiada`),
    () => toast.error(`Não foi possível copiar ${label.toLowerCase()}`),
  );
}
