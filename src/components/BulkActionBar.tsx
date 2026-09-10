import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Trash2, X } from "lucide-react";

export function BulkActionBar({
  count,
  label,
  onClear,
  onDeleteConfirmed,
  isPending,
}: {
  count: number;
  label: string;
  onClear: () => void;
  // Recebe um callback `onDone` — o chamador só deve invocá-lo dentro do
  // onSuccess da própria mutation (achado da auditoria global: antes o
  // diálogo fechava no mesmo clique, antes de saber se a exclusão em lote
  // teve sucesso; um erro de rede/RLS ficava sem o diálogo para dar contexto).
  onDeleteConfirmed: (onDone: () => void) => void;
  // Estado de pending da mutation de exclusão em lote do chamador — sem isso,
  // o diálogo fecha assim que "Excluir" é clicado (antes da mutation
  // terminar) e nada impede reabrir o diálogo e confirmar de novo sobre a
  // MESMA seleção enquanto a exclusão anterior ainda está em voo, arriscando
  // 2 exclusões em lote concorrentes (achado desta auditoria).
  isPending?: boolean;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  if (count === 0) return null;
  return (
    <>
      <div className="flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-md border bg-muted/40 text-sm">
        <span>
          {count} {label}
          {count > 1 ? "s" : ""} selecionado{count > 1 ? "s" : ""}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onClear} disabled={isPending}>
            <X className="h-4 w-4 mr-1" />
            Limpar seleção
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setConfirmOpen(true)}
            disabled={isPending}
          >
            <Trash2 className="h-4 w-4 mr-1" />
            Excluir selecionados
          </Button>
        </div>
      </div>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Excluir {count} {label}
              {count > 1 ? "s" : ""}?
            </AlertDialogTitle>
            <AlertDialogDescription>Esta ação não pode ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={isPending}
              onClick={() => onDeleteConfirmed(() => setConfirmOpen(false))}
            >
              {isPending ? "Excluindo…" : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
