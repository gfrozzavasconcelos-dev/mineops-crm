import { ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { type SortDirection } from "@/lib/crm/ordenacao";

export type { SortDirection };
export { proximoEstadoOrdenacao } from "@/lib/crm/ordenacao";

/**
 * Cabeçalho de coluna ordenável — ordena sobre os dados já carregados na
 * página atual (nunca dispara uma nova consulta), com ciclo nenhuma -> asc ->
 * desc -> nenhuma (permite desfazer). Nunca combina ordenação com filtro ou
 * abertura de registro no mesmo elemento clicável.
 */
export function SortableHeader({
  label,
  active,
  direction,
  onSort,
  className,
}: {
  label: string;
  active: boolean;
  direction: SortDirection;
  onSort: () => void;
  className?: string;
}) {
  return (
    <TableHead
      className={cn("select-none", className)}
      aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={onSort}
        title={`Ordenar por ${label}`}
        aria-label={`Ordenar por ${label}${active ? (direction === "asc" ? ", crescente" : ", decrescente") : ""}`}
        className="inline-flex items-center gap-1 -mx-1.5 px-1.5 py-0.5 rounded hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
      >
        <span className={cn(active && "text-accent font-semibold")}>{label}</span>
        {active ? (
          direction === "asc" ? (
            <ArrowUp className="h-3 w-3 shrink-0 text-accent" />
          ) : (
            <ArrowDown className="h-3 w-3 shrink-0 text-accent" />
          )
        ) : (
          <ArrowUpDown className="h-3 w-3 shrink-0 opacity-40" />
        )}
      </button>
    </TableHead>
  );
}
