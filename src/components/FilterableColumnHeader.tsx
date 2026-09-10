import { useEffect, useState, type ReactNode } from "react";
import { Filter, X, Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Padrão único de cabeçalho de coluna acionável, usado em Contatos e Empresas
 * (fonte única de verdade: quem chama passa `active`/`onClear` derivados do
 * MESMO estado que já alimenta os filtros do topo — este componente nunca cria
 * estado próprio de filtro, só a casca de UI/acessibilidade do popover).
 *
 * Acessibilidade: PopoverPrimitive (Radix) já cuida de foco/Escape/clique fora/
 * retorno de foco ao gatilho — não duplicar essa lógica aqui.
 */
export function FilterableColumnHeader({
  label,
  active,
  onClear,
  children,
  className,
}: {
  label: string;
  active: boolean;
  onClear: () => void;
  /** Render prop: recebe `close()` para o conteúdo poder fechar o popover ao aplicar um valor. */
  children: (close: () => void) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  // `children` é uma RENDER PROP e era invocada em TODO render deste
  // cabeçalho, mesmo com o popover fechado — construindo a lista de opções
  // inteira só para descartar (auditoria de performance, 2026-09-05: em
  // /contatos são 8 cabeçalhos filtráveis, e o de Empresa sozinho monta 98
  // opções; `PopoverContent` não vai para o DOM fechado, mas os elementos
  // React já tinham sido criados como argumento dele). Agora o corpo só é
  // construído quando o popover está aberto — e continua montado durante a
  // animação de saída (`data-[state=closed]:animate-out` em ui/popover.tsx),
  // para o conteúdo não sumir antes de o popover terminar de fechar.
  const [corpoMontado, setCorpoMontado] = useState(false);
  useEffect(() => {
    if (open) {
      setCorpoMontado(true);
      return;
    }
    const t = setTimeout(() => setCorpoMontado(false), 250);
    return () => clearTimeout(t);
  }, [open]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Filtrar por ${label}${active ? " (filtro ativo)" : ""}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={cn(
            "inline-flex items-center gap-1 -mx-1.5 px-1.5 py-0.5 rounded hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active && "text-accent font-semibold",
            className,
          )}
        >
          <span>{label}</span>
          <Filter
            className={cn("h-3 w-3 shrink-0", active ? "fill-current text-accent" : "opacity-40")}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2">
        {corpoMontado && children(close)}
        {active && (
          <div className="mt-2 pt-2 border-t">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start text-muted-foreground"
              onClick={() => {
                onClear();
                close();
              }}
            >
              <X className="h-3.5 w-3.5 mr-1" /> Limpar filtro
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Lista de opções de seleção única — corpo reutilizável do popover para todo filtro do tipo "seleção" (status, prioridade, área, segmento, responsável etc.). */
export function SelectFilterList({
  options,
  value,
  onSelect,
}: {
  options: { value: string; label: string }[];
  value: string;
  onSelect: (v: string) => void;
}) {
  return (
    <div
      role="listbox"
      aria-label="Opções de filtro"
      className="flex flex-col max-h-72 overflow-y-auto"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="option"
          aria-selected={value === o.value}
          onClick={() => onSelect(o.value)}
          className={cn(
            "text-left text-sm px-2 py-1.5 rounded hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === o.value && "bg-accent/15 text-accent font-medium",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Lista de opções de seleção múltipla — variante cumulativa de `SelectFilterList`:
 * várias opções marcadas no mesmo campo combinam como OU (ex.: Área = Operações OU
 * Planejamento). Nunca fecha o popover ao marcar/desmarcar — permite escolher várias
 * opções antes de fechar (Escape/clique fora, já tratado pelo Popover/Radix).
 */
export function MultiSelectFilterList({
  options,
  values,
  onToggle,
}: {
  options: { value: string; label: string }[];
  values: string[];
  onToggle: (v: string) => void;
}) {
  return (
    <div
      role="listbox"
      aria-multiselectable="true"
      aria-label="Opções de filtro (seleção múltipla)"
      className="flex flex-col max-h-72 overflow-y-auto"
    >
      {options.map((o) => {
        const checked = values.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            role="option"
            aria-selected={checked}
            onClick={() => onToggle(o.value)}
            className={cn(
              "flex items-center gap-2 text-left text-sm px-2 py-1.5 rounded hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              checked && "text-accent font-medium",
            )}
          >
            <span
              className={cn(
                "h-3.5 w-3.5 shrink-0 rounded-sm border flex items-center justify-center",
                checked
                  ? "bg-accent border-accent text-accent-foreground"
                  : "border-muted-foreground/40",
              )}
            >
              {checked && <Check className="h-2.5 w-2.5" />}
            </span>
            <span className="truncate">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Chip compacto de filtro ativo — mesmo visual em Contatos e Empresas. */
export function ActiveFilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      title={`Remover filtro: ${label}`}
      className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-accent/10 text-accent border border-accent/30 hover:bg-accent/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
      <X className="h-3 w-3" />
    </button>
  );
}

/** Valor de célula clicável (aplica filtro) sem parecer link de navegação nem atrapalhar seleção de texto/outros botões da linha. */
export function ClickableCellValue({
  children,
  onClick,
  title,
  className,
}: {
  children: ReactNode;
  onClick: () => void;
  title?: string;
  /** Ex.: "truncate max-w-[260px]" — célula encolhe para uma linha só, estilo Excel (2026-08-22). */
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "block text-left hover:bg-muted rounded px-1 py-0.5 -mx-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {children}
    </button>
  );
}
