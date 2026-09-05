import { ActiveFilterChip } from "@/components/FilterableColumnHeader";
import { cn } from "@/lib/utils";

export type ActiveFilterItem = { key: string; label: string; onRemove: () => void };

/**
 * Fileira compacta de filtros ativos — substitui, quando a informação não é
 * uma mensagem crítica do sistema, o padrão de banner grande ("Filtro
 * aplicado: Janela = Atrasadas · 40 hoje · 33 atrasadas") por uma lista de
 * chips removíveis individualmente (refatoração de design system,
 * 2026-09-04). Cada filtro já removível pelo próprio chip; "Limpar tudo" só
 * aparece quando `onClearAll` é passado.
 *
 * Reaproveita `ActiveFilterChip` (já usado por Contatos/Empresas/Tarefas/
 * Interações/Perdidos) — não recria o chip, só o organiza numa fileira com
 * rótulo e ação de limpar tudo padronizados.
 *
 * NÃO usar para mensagens reais de alerta/erro (isso é `AlertBanner`) — só
 * para representar QUAIS filtros estão aplicados agora.
 */
export function ActiveFiltersRow({
  filtros,
  onClearAll,
  className,
}: {
  filtros: ActiveFilterItem[];
  onClearAll?: () => void;
  className?: string;
}) {
  if (filtros.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <span className="text-xs text-muted-foreground">Filtros ativos:</span>
      {filtros.map((f) => (
        <ActiveFilterChip key={f.key} label={f.label} onRemove={f.onRemove} />
      ))}
      {onClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="ml-1 text-xs text-muted-foreground underline hover:text-accent"
        >
          Limpar tudo
        </button>
      )}
    </div>
  );
}
