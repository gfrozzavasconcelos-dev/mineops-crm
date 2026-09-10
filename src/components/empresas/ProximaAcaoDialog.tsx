import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PRIORIDADE_EMPRESA } from "@/lib/crm/constants";

export type ProximaAcaoFormValues = {
  descricao: string;
  contato_id: string | null;
  proximo_contato_sugerido_id: string | null;
  data_prevista: string | null;
  hora: string | null;
  responsavel_id: string | null;
  prioridade: string;
  observacoes: string | null;
};

const VALORES_VAZIOS: ProximaAcaoFormValues = {
  descricao: "",
  contato_id: null,
  proximo_contato_sugerido_id: null,
  data_prevista: null,
  hora: null,
  responsavel_id: null,
  prioridade: "Média",
  observacoes: null,
};

/**
 * Criar/editar/reagendar a próxima ação comercial MANUAL de uma empresa
 * (tabela proxima_acao_empresa) — mesmo padrão de dialog controlado usado por
 * MotivoPerdaDialog: o componente só coleta/valida o formulário, quem chama
 * decide o que fazer com o valor confirmado (insert/update reais).
 */
export function ProximaAcaoDialog({
  open,
  onCancel,
  onConfirm,
  pending,
  valorInicial,
  contatos,
  responsaveis,
  modoReagendar = false,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: (valores: ProximaAcaoFormValues) => void;
  pending?: boolean;
  valorInicial?: Partial<ProximaAcaoFormValues>;
  contatos: { id: string; nome: string }[];
  responsaveis: { id: string; nome: string }[];
  /** true = reabertura via botão "Reagendar" — pede nova data, título muda. */
  modoReagendar?: boolean;
}) {
  const [valores, setValores] = useState<ProximaAcaoFormValues>(VALORES_VAZIOS);

  // Recarrega o formulário sempre que o dialog abre — nunca mantém rascunho de
  // uma edição anterior/cancelada quando reaberto para outra ação.
  useEffect(() => {
    if (open) setValores({ ...VALORES_VAZIOS, ...valorInicial });
  }, [open, valorInicial]);

  const valido = valores.descricao.trim().length > 0 && (!modoReagendar || !!valores.data_prevista);

  function fechar() {
    onCancel();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) fechar();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {modoReagendar
              ? "Reagendar próxima ação"
              : valorInicial
                ? "Editar próxima ação"
                : "Nova próxima ação"}
          </DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label htmlFor="proxima-acao-descricao">Descrição da ação *</Label>
            <Textarea
              id="proxima-acao-descricao"
              autoFocus
              rows={2}
              value={valores.descricao}
              onChange={(e) => setValores({ ...valores, descricao: e.target.value })}
              placeholder="Ex.: Ligar para o contato e propor reunião de diagnóstico."
            />
          </div>
          <div>
            <Label id="proxima-acao-contato-label">Contato associado</Label>
            <Select
              value={valores.contato_id ?? "none"}
              onValueChange={(v) => setValores({ ...valores, contato_id: v === "none" ? null : v })}
            >
              <SelectTrigger aria-labelledby="proxima-acao-contato-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Nenhum</SelectItem>
                {contatos.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label id="proxima-acao-proximo-contato-label">Próximo contato sugerido</Label>
            <Select
              value={valores.proximo_contato_sugerido_id ?? "none"}
              onValueChange={(v) =>
                setValores({ ...valores, proximo_contato_sugerido_id: v === "none" ? null : v })
              }
            >
              <SelectTrigger aria-labelledby="proxima-acao-proximo-contato-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Nenhum</SelectItem>
                {contatos.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="proxima-acao-data">Data prevista{modoReagendar ? " *" : ""}</Label>
            <Input
              id="proxima-acao-data"
              type="date"
              value={valores.data_prevista ?? ""}
              onChange={(e) => setValores({ ...valores, data_prevista: e.target.value || null })}
            />
          </div>
          <div>
            <Label htmlFor="proxima-acao-hora">Hora (opcional)</Label>
            <Input
              id="proxima-acao-hora"
              type="time"
              value={valores.hora ?? ""}
              onChange={(e) => setValores({ ...valores, hora: e.target.value || null })}
            />
          </div>
          <div>
            <Label id="proxima-acao-responsavel-label">Responsável</Label>
            <Select
              value={valores.responsavel_id ?? "none"}
              onValueChange={(v) =>
                setValores({ ...valores, responsavel_id: v === "none" ? null : v })
              }
            >
              <SelectTrigger aria-labelledby="proxima-acao-responsavel-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sem responsável</SelectItem>
                {responsaveis.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label id="proxima-acao-prioridade-label">Prioridade</Label>
            <Select
              value={valores.prioridade}
              onValueChange={(v) => setValores({ ...valores, prioridade: v })}
            >
              <SelectTrigger aria-labelledby="proxima-acao-prioridade-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORIDADE_EMPRESA.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <Label htmlFor="proxima-acao-observacoes">Observações</Label>
            <Textarea
              id="proxima-acao-observacoes"
              rows={2}
              value={valores.observacoes ?? ""}
              onChange={(e) => setValores({ ...valores, observacoes: e.target.value || null })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={fechar}>
            Cancelar
          </Button>
          <Button
            disabled={!valido || pending}
            onClick={() => onConfirm({ ...valores, descricao: valores.descricao.trim() })}
          >
            {pending ? "Salvando…" : modoReagendar ? "Reagendar" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
