import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * Menu "⋯" de ações por linha (redesign "Precision Enterprise", 2026-08-23) —
 * substitui o par de ícones (lápis/lixeira) permanentemente visível em cada
 * linha de tabela por um único gatilho discreto. A ação destrutiva ganha peso
 * visual baixo por padrão (some dentro do menu, só o texto fica em
 * `text-destructive`) em vez de um ícone vermelho sempre à mostra na tela.
 *
 * Genérico o bastante para qualquer tabela (Empresas, Contatos, Negócios,
 * Tarefas...) — cada consumidor só passa os handlers que fizerem sentido
 * (`onEdit`/`onDelete` são opcionais) e pode estender com `extraItems` sem
 * precisar de uma variante nova do componente.
 */
export function RowActionsMenu({
  label,
  onEdit,
  onDelete,
  editDisabled,
  deleteDisabled,
  editLabel = "Editar",
  deleteLabel = "Excluir",
  extraItems,
  triggerClassName,
  iconClassName = "h-4 w-4",
}: {
  /** Nome do registro, usado só no aria-label do gatilho (ex.: "Editar Anglo American"). */
  label: string;
  onEdit?: () => void;
  onDelete?: () => void;
  editDisabled?: boolean;
  deleteDisabled?: boolean;
  editLabel?: string;
  deleteLabel?: string;
  extraItems?: React.ReactNode;
  /** Ex.: "h-7 w-7" para caber num card compacto (kanban) — default é o size="icon" padrão (9x9). */
  triggerClassName?: string;
  iconClassName?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          aria-label={`Mais ações — ${label}`}
          className={cn(triggerClassName)}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal className={iconClassName} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        {onEdit && (
          <DropdownMenuItem onClick={onEdit} disabled={editDisabled}>
            <Pencil className="h-4 w-4" />
            {editLabel}
          </DropdownMenuItem>
        )}
        {extraItems}
        {onDelete && (
          <DropdownMenuItem
            onClick={onDelete}
            disabled={deleteDisabled}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
            {deleteLabel}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
