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
import { mensagemConflitoEmpresa, type ContatoConflitoEmpresa } from "@/lib/crm/conflitoEmpresa";

/**
 * Aviso (nunca bloqueio) de "outro contato desta empresa já está em
 * `novoStatus`" — ver useConflitoEmpresaEmAgendamento, que é quem decide
 * QUANDO abrir este diálogo. Componente puro de apresentação: reutilizado
 * pelos mesmos 6 pontos de entrada que hoje mudam o status de um contato para
 * "Em agendamento" (contatos/index.tsx, contatos/$id.tsx, empresas/$id.tsx,
 * leads.tsx, AtividadesJanelaFixaView.tsx), nunca uma cópia por tela.
 *
 * "Cancelar" nunca persiste nada (nenhuma transição, histórico, cadência ou
 * follow-up) — mesmo contrato de MotivoPerdaDialog. "Continuar mesmo assim"
 * segue o fluxo normal de transição, sem nenhuma exceção especial de dados.
 */
export function ConflitoEmpresaDialog({
  open,
  conflito,
  novoStatus,
  onCancel,
  onConfirm,
  pending,
}: {
  open: boolean;
  conflito: ContatoConflitoEmpresa | null;
  novoStatus: string;
  onCancel: () => void;
  onConfirm: () => void;
  pending?: boolean;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Outro contato desta empresa já está em &quot;{novoStatus}&quot;
          </AlertDialogTitle>
          <AlertDialogDescription>
            {conflito ? mensagemConflitoEmpresa(conflito, novoStatus) : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} onClick={onCancel}>
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={onConfirm}>
            Continuar mesmo assim
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
