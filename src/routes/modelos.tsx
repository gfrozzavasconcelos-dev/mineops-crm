import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { toast } from "sonner";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { Plus, Copy } from "lucide-react";
import { TIPO_MODELO, CANAIS } from "@/lib/crm/constants";
import { mensagemErroAmigavel } from "@/lib/crm/format";

export const Route = createFileRoute("/modelos")({ component: ModelosPage });

type Modelo = {
  id: string;
  nome: string;
  tipo: string | null;
  canal: string | null;
  idioma: string | null;
  texto: string;
  variaveis: string[] | null;
};

const VARIAVEIS = [
  "{{nome}}",
  "{{empresa}}",
  "{{cargo}}",
  "{{area}}",
  "{{responsavel}}",
  "{{link_reuniao}}",
];
const EMPTY: Partial<Modelo> = {
  nome: "",
  tipo: "Convite LinkedIn",
  canal: "LinkedIn",
  idioma: "Português",
  texto: "",
};

function ModelosPage() {
  const qc = useQueryClient();
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Modelo> | null>(null);
  const [toDelete, setToDelete] = useState<Modelo | null>(null);

  const {
    data: modelos = [],
    isLoading: modelosLoading,
    isError: modelosError,
  } = useQuery({
    queryKey: ["modelos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelos_mensagem")
        .select("id,nome,tipo,canal,idioma,texto,variaveis")
        .order("nome");
      if (error) throw error;
      return data as Modelo[];
    },
  });

  const saveMut = useMutation({
    mutationFn: async (p: Partial<Modelo>) => {
      if (!p.nome?.trim() || !p.texto?.trim()) throw new Error("Nome e texto são obrigatórios");
      if (p.id) {
        const { error } = await supabase
          .from("modelos_mensagem")
          .update(p as never)
          .eq("id", p.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("modelos_mensagem").insert(p as never);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["modelos"] });
      toast.success("Modelo salvo");
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar o modelo de mensagem.")),
  });
  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("modelos_mensagem").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["modelos"] }),
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir o modelo de mensagem.")),
  });

  return (
    <PageShell>
      <PageHeader
        title="Modelos de mensagem"
        description="Reaproveite textos de LinkedIn, e-mail e follow-up."
        actions={
          <Dialog
            open={openDlg}
            onOpenChange={(o) => {
              setOpenDlg(o);
              if (!o) setEditing(null);
            }}
          >
            <DialogTrigger asChild>
              <Button onClick={() => setEditing({ ...EMPTY })}>
                <Plus className="h-4 w-4 mr-1" />
                Novo modelo
              </Button>
            </DialogTrigger>
            <ModeloDialog
              value={editing}
              onChange={setEditing}
              onSubmit={() => editing && saveMut.mutate(editing)}
              saving={saveMut.isPending}
            />
          </Dialog>
        }
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {modelos.map((m) => (
          <Card key={m.id}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{m.nome}</div>
                  <div className="text-xs text-muted-foreground">
                    {m.tipo} · {m.canal} · {m.idioma}
                  </div>
                </div>
                <div className="flex gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Copiar texto de ${m.nome}`}
                    onClick={() => {
                      navigator.clipboard.writeText(m.texto);
                      toast.success("Copiado");
                    }}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                  <RowActionsMenu
                    label={m.nome}
                    onEdit={() => {
                      setEditing(m);
                      setOpenDlg(true);
                    }}
                    onDelete={() => setToDelete(m)}
                  />
                </div>
              </div>
              <pre className="mt-3 text-sm whitespace-pre-wrap bg-muted/50 rounded p-3 max-h-40 overflow-y-auto">
                {m.texto}
              </pre>
            </CardContent>
          </Card>
        ))}
        {modelosLoading && <div className="text-muted-foreground">Carregando…</div>}
        {!modelosLoading && modelosError && (
          <div className="text-destructive">
            Erro ao carregar modelos — tente atualizar a página.
          </div>
        )}
        {/* isLoading precisa vir antes desta checagem (achado da auditoria global) — sem
            ele, "Nenhum modelo cadastrado" aparecia por um instante a cada carregamento,
            já que `modelos` começa como [] antes da resposta chegar. */}
        {!modelosLoading && !modelosError && modelos.length === 0 && (
          <div className="text-muted-foreground">Nenhum modelo cadastrado.</div>
        )}
      </div>

      <AlertDialog
        open={!!toDelete}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover modelo?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete ? `"${toDelete.nome}" será removido permanentemente.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={delMut.isPending}
              onClick={() => {
                if (toDelete) delMut.mutate(toDelete.id, { onSuccess: () => setToDelete(null) });
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

function ModeloDialog({
  value,
  onChange,
  onSubmit,
  saving,
}: {
  value: Partial<Modelo> | null;
  onChange: (v: Partial<Modelo> | null) => void;
  onSubmit: () => void;
  saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Modelo, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{value.id ? "Editar modelo" : "Novo modelo"}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Label htmlFor="modelo-nome">Nome *</Label>
          <Input
            id="modelo-nome"
            value={value.nome ?? ""}
            onChange={(e) => set("nome", e.target.value)}
          />
        </div>
        <div>
          <Label id="modelo-tipo-label">Tipo</Label>
          <Select value={value.tipo ?? ""} onValueChange={(v) => set("tipo", v)}>
            <SelectTrigger aria-labelledby="modelo-tipo-label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIPO_MODELO.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label id="modelo-canal-label">Canal</Label>
          <Select value={value.canal ?? ""} onValueChange={(v) => set("canal", v)}>
            <SelectTrigger aria-labelledby="modelo-canal-label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CANAIS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="modelo-idioma">Idioma</Label>
          <Input
            id="modelo-idioma"
            value={value.idioma ?? ""}
            onChange={(e) => set("idioma", e.target.value)}
          />
        </div>
        <div className="col-span-2">
          <Label htmlFor="modelo-texto">Texto *</Label>
          <Textarea
            id="modelo-texto"
            rows={8}
            value={value.texto ?? ""}
            onChange={(e) => set("texto", e.target.value)}
          />
          <div className="text-xs text-muted-foreground mt-1">Variáveis: {VARIAVEIS.join(" ")}</div>
        </div>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>
          {saving ? "Salvando…" : "Salvar"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
