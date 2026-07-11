import { toast } from "sonner";
import { diasDeAtraso, isAtividadeHoje, isAtividadeAtrasada, isAtividadeFutura } from "@/lib/crm/atividades";
import type { LinhaBase } from "@/hooks/useAtividadesData";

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
    const pa = rankPrioridade(a.prioridade), pb = rankPrioridade(b.prioridade);
    if (pa !== pb) return pa - pb;
    if (a.tipoOrdem !== b.tipoOrdem) return a.tipoOrdem.localeCompare(b.tipoOrdem);
    if (a.responsavelNome !== b.responsavelNome) return a.responsavelNome.localeCompare(b.responsavelNome);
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
  const pa = rankPrioridade(a.prioridade), pb = rankPrioridade(b.prioridade);
  if (pa !== pb) return pa - pb;
  if (a.responsavelNome !== b.responsavelNome) return a.responsavelNome.localeCompare(b.responsavelNome);
  return a.empresaNome.localeCompare(b.empresaNome);
}

export function filtrarPorJanela<T extends { dataPrevista: string | null }>(linhas: T[], viewJanela: ViewJanela): T[] {
  if (viewJanela === "hoje") return linhas.filter(isAtividadeHoje);
  if (viewJanela === "atrasadas") return linhas.filter(isAtividadeAtrasada);
  if (viewJanela === "futuras") return linhas.filter(isAtividadeFutura);
  return linhas;
}

export function aplicarFiltrosComuns<T extends LinhaBase>(
  linhas: T[],
  opts: { somentePrioridadeAlta: boolean; responsavel: string; empresaId: string },
): T[] {
  return linhas.filter((l) => {
    if (opts.somentePrioridadeAlta && l.prioridade !== "Alta") return false;
    if (opts.responsavel !== "all" && l.responsavelId !== opts.responsavel) return false;
    if (opts.empresaId !== "all" && l.empresaId !== opts.empresaId) return false;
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
  navigator.clipboard.writeText(texto);
  toast.success(`${label} copiada`);
}
