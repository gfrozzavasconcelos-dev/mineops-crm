import { useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { MOTIVOS_PERDA, MOTIVO_PERDA_LABEL, isPerdaMotivosValido, type MotivoPerda } from "@/lib/crm/situacao";

/**
 * Gate obrigatório antes de qualquer contato/oportunidade/negócio mudar para
 * status/etapa de perda ("Perdido"/"Perdida") — exige pelo menos 1 motivo
 * estruturado marcado (checkboxes, sempre a partir da lista oficial MOTIVOS_PERDA,
 * nunca texto livre no lugar do motivo) e permite complementar com uma observação
 * opcional. Reutilizar este componente em qualquer tela que precise desse gate, em
 * vez de duplicar a lógica de validação/seleção.
 *
 * Cancelar ou fechar pelo X nunca altera o status nem salva nada — só reseta o
 * estado local do próprio diálogo.
 */
export function MotivoPerdaDialog({ open, onCancel, onConfirm, pending, entidade = "registro" }: {
  open: boolean;
  onCancel: () => void;
  onConfirm: (motivos: MotivoPerda[], observacao: string | null) => void;
  pending?: boolean;
  entidade?: string;
}) {
  const [motivos, setMotivos] = useState<MotivoPerda[]>([]);
  const [observacao, setObservacao] = useState("");
  const valido = isPerdaMotivosValido(motivos);

  function fechar() {
    setMotivos([]);
    setObservacao("");
    onCancel();
  }

  function toggle(m: MotivoPerda) {
    setMotivos((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Motivo da perda</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          Selecione um ou mais motivos e, quando necessário, complemente com uma observação.
        </p>
        <div className="space-y-2">
          {MOTIVOS_PERDA.map((m) => (
            <label key={m} className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={motivos.includes(m)} onCheckedChange={() => toggle(m)} />
              {MOTIVO_PERDA_LABEL[m]}
            </label>
          ))}
        </div>
        <Textarea
          rows={3}
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
          placeholder="Ex.: Não respondeu após três tentativas; contato indicou outro responsável; projeto adiado para o próximo exercício..."
        />
        <DialogFooter>
          <Button variant="ghost" onClick={fechar}>Cancelar</Button>
          <Button
            disabled={!valido || pending}
            onClick={() => {
              const obs = observacao.trim();
              const m = motivos;
              setMotivos([]);
              setObservacao("");
              onConfirm(m, obs || null);
            }}
          >
            {pending ? "Salvando…" : "Confirmar perda"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
