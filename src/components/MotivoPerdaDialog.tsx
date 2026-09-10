import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABEL,
  isPerdaMotivosValido,
  motivoExigeFollowup,
  type MotivoPerda,
} from "@/lib/crm/situacao";

/**
 * Gate obrigatório antes de qualquer contato/oportunidade/negócio mudar para
 * status/etapa de perda ("Perdido"/"Perdida") — exige pelo menos 1 motivo
 * estruturado marcado (checkboxes, sempre a partir da lista oficial MOTIVOS_PERDA,
 * nunca texto livre no lugar do motivo) e permite complementar com uma observação
 * opcional. Reutilizar este componente em qualquer tela que precise desse gate, em
 * vez de duplicar a lógica de validação/seleção.
 *
 * "Retornar depois" (motivo, não status — reestruturação de ponta a ponta,
 * 2026-08-08) exige uma data de follow-up: a oportunidade foi encerrada agora,
 * mas o próprio lead pediu/indicou reavaliação futura. A data reaproveita o
 * campo `proximo_followup` já existente em contatos/oportunidades/negócios —
 * nenhuma coluna nova. `onConfirm` recebe um 3º argumento `followupData`:
 * `undefined` quando o motivo não exige data (não tocar o campo existente),
 * string "YYYY-MM-DD" quando exige (sempre presente — o botão fica desabilitado
 * até a data ser preenchida).
 *
 * Cancelar ou fechar pelo X nunca altera o status nem salva nada — só reseta o
 * estado local do próprio diálogo.
 */
export function MotivoPerdaDialog({
  open,
  onCancel,
  onConfirm,
  pending,
  entidade = "registro",
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: (
    motivos: MotivoPerda[],
    observacao: string | null,
    followupData: string | undefined,
  ) => void;
  pending?: boolean;
  entidade?: string;
}) {
  const [motivos, setMotivos] = useState<MotivoPerda[]>([]);
  const [observacao, setObservacao] = useState("");
  const [dataFollowup, setDataFollowup] = useState("");
  const exigeFollowup = motivoExigeFollowup(motivos);
  const valido = isPerdaMotivosValido(motivos) && (!exigeFollowup || !!dataFollowup);

  // Só limpa o formulário quando o diálogo FECHA de fato (achado da auditoria
  // global — bug real corrigido): antes, o botão "Confirmar perda" limpava
  // `motivos`/`observacao`/`dataFollowup` no mesmo clique, antes de saber se
  // `onConfirm` (mutation assíncrona no chamador) teve sucesso. Se a mutation
  // falhasse e o diálogo permanecesse aberto (todos os consumidores só fecham
  // no `onSuccess`), o usuário perdia tudo que tinha preenchido sem aviso.
  useEffect(() => {
    if (!open) {
      setMotivos([]);
      setObservacao("");
      setDataFollowup("");
    }
  }, [open]);

  function fechar() {
    onCancel();
  }

  function toggle(m: MotivoPerda) {
    setMotivos((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) fechar();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Motivo da perda</DialogTitle>
        </DialogHeader>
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
        {exigeFollowup && (
          <div className="space-y-1 rounded-md border border-warning/40 bg-warning/10 p-2.5">
            <Label htmlFor="motivo-perda-followup" className="text-xs">
              Data de follow-up (obrigatória para "Retornar depois")
            </Label>
            <Input
              id="motivo-perda-followup"
              type="date"
              value={dataFollowup}
              onChange={(e) => setDataFollowup(e.target.value)}
            />
          </div>
        )}
        <Textarea
          rows={3}
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
          placeholder="Ex.: Não respondeu após três tentativas; contato indicou outro responsável; projeto adiado para o próximo exercício..."
        />
        <DialogFooter>
          <Button variant="ghost" onClick={fechar}>
            Cancelar
          </Button>
          <Button
            disabled={!valido || pending}
            onClick={() => {
              const obs = observacao.trim();
              const followup = exigeFollowup ? dataFollowup : undefined;
              onConfirm(motivos, obs || null, followup);
            }}
          >
            {pending ? "Salvando…" : "Confirmar perda"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
