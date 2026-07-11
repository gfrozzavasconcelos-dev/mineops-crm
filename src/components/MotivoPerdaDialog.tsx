import { useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { isMotivoPerdaValido } from "@/lib/crm/situacao";

/**
 * Gate obrigatório antes de qualquer contato/oportunidade/negócio mudar para
 * status/etapa de perda ("Perdido"/"Perdida") — bloqueia texto vazio ou só
 * espaços, e só chama onConfirm (que deve fazer a mutação real) com o texto já
 * validado (trim, não vazio). Reutilizar este componente em qualquer tela que
 * precise desse gate, em vez de duplicar a lógica de validação.
 */
export function MotivoPerdaDialog({ open, onCancel, onConfirm, pending, entidade = "registro" }: {
  open: boolean;
  onCancel: () => void;
  onConfirm: (motivo: string) => void;
  pending?: boolean;
  entidade?: string;
}) {
  const [motivo, setMotivo] = useState("");
  const valido = isMotivoPerdaValido(motivo);

  function fechar() {
    setMotivo("");
    onCancel();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Motivo da perda</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          Descreva por que este {entidade} está sendo marcado como perdido. A justificativa é obrigatória.
        </p>
        <Textarea
          autoFocus
          rows={4}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Ex.: Optou por concorrente, orçamento cancelado, sem retorno após várias tentativas…"
        />
        <DialogFooter>
          <Button variant="ghost" onClick={fechar}>Cancelar</Button>
          <Button
            disabled={!valido || pending}
            onClick={() => { const v = motivo.trim(); setMotivo(""); onConfirm(v); }}
          >
            {pending ? "Salvando…" : "Confirmar perda"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
