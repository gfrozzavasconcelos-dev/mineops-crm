import { type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/**
 * Painel de "Filtros adicionais" — só deve existir em páginas com pelo menos
 * um critério sem equivalente em coluna clicável, card ou aba (auditoria de
 * interface executiva). Quem chama controla o rascunho dos campos (draft) e
 * só grava no estado real (URL) ao clicar Aplicar — evita disparar 1 consulta
 * por campo alterado dentro do painel.
 *
 * Contrato do open/close: ao abrir, quem chama deve sincronizar o draft a
 * partir do estado atual (para "Cancelar" simplesmente descartar o draft sem
 * nenhum efeito). Este componente nunca guarda o valor dos filtros, só a
 * casca de UI/acessibilidade.
 */
export function OptionalFilters({
  open,
  onOpenChange,
  activeCount,
  onApply,
  onClear,
  children,
  label = "Filtros adicionais",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeCount: number;
  onApply: () => void;
  onClear: () => void;
  children: ReactNode;
  label?: string;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {label}
          {activeCount > 0 && (
            <span className="inline-flex items-center justify-center h-5 min-w-5 px-1 rounded-full bg-accent text-accent-foreground text-xs font-medium">
              {activeCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-3">
        <div className="flex flex-col gap-3">{children}</div>
        <div className="flex items-center justify-between mt-3 pt-3 border-t">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onClear();
              onOpenChange(false);
            }}
            disabled={activeCount === 0}
          >
            Limpar
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onApply();
                onOpenChange(false);
              }}
            >
              Aplicar
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
