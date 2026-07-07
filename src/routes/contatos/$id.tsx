import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, Pencil } from "lucide-react";
import { toast } from "sonner";
import { STATUS_CONTATO, PRIORIDADE_CONTATO, AREAS, SENIORIDADES } from "@/lib/crm/constants";
import { isAbordado, isConversaAtiva } from "@/lib/crm/situacao";
import { formatDateBR, isValidEmail, isValidUrl } from "@/lib/crm/format";

export const Route = createFileRoute("/contatos/$id")({
  component: ContatoDetailPage,
});

type Contato = {
  id: string; nome: string; empresa_id: string | null; cargo: string;
  area: string | null; senioridade: string | null; linkedin: string | null;
  email: string | null; telefone: string | null; pais: string | null;
  idioma: string | null; prioridade: string; status: string;
  canal_principal: string | null; fonte: string | null;
  data_primeira_abordagem: string | null; data_ultima_interacao: string | null;
  proximo_followup: string | null; responsavel_id: string | null;
  observacoes: string | null;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };
type Interacao = { id: string; data: string; canal: string | null; tipo: string | null; resumo: string | null; resultado: string | null };
type Tarefa = { id: string; titulo: string; status: string; data_vencimento: string | null };

function ContatoDetailPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const [openEdit, setOpenEdit] = useState(false);
  const [edit, setEdit] = useState<Partial<Contato> | null>(null);

  const { data: contato, isLoading } = useQuery({
    queryKey: ["contato", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("contatos").select("*").eq("id", id).single();
      if (error) throw error;
      return data as Contato;
    },
  });
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const { data: interacoes = [] } = useQuery({
    queryKey: ["interacoes-por-contato", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("interacoes").select("id,data,canal,tipo,resumo,resultado").eq("contato_id", id).order("data", { ascending: false });
      if (error) throw error;
      return data as Interacao[];
    },
  });
  const { data: tarefas = [] } = useQuery({
    queryKey: ["tarefas-por-contato", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("tarefas").select("id,titulo,status,data_vencimento").eq("contato_id", id);
      if (error) throw error;
      return data as Tarefa[];
    },
  });

  const empresaMap = Object.fromEntries(empresas.map((e) => [e.id, e.nome]));
  const respMap = Object.fromEntries(responsaveis.map((r) => [r.id, r.nome]));

  const saveMut = useMutation({
    mutationFn: async (payload: Partial<Contato>) => {
      const { error } = await supabase.from("contatos").update({
        status: payload.status, prioridade: payload.prioridade,
        responsavel_id: payload.responsavel_id, proximo_followup: payload.proximo_followup || null,
        observacoes: payload.observacoes,
      } as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contato", id] });
      qc.invalidateQueries({ queryKey: ["contatos"] });
      toast.success("Contato atualizado");
      setOpenEdit(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const fieldMut = useMutation({
    mutationFn: async (patch: Partial<Contato>) => {
      const { error } = await supabase.from("contatos").update(patch as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contato", id] });
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Salvo");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading || !contato) {
    return <PageShell><div className="text-muted-foreground">Carregando…</div></PageShell>;
  }

  const vencido = contato.proximo_followup && new Date(contato.proximo_followup) < new Date();

  return (
    <PageShell>
      <div className="flex items-center gap-2 mb-1 flex-wrap">
        <Button variant="ghost" size="icon" asChild><Link to="/contatos"><ArrowLeft className="h-4 w-4" /></Link></Button>
        <h1 className="text-xl font-semibold">{contato.nome}</h1>
        <StatusBadge value={contato.status} />
        <PriorityBadge value={contato.prioridade} />
        <Badge variant="outline" className={isAbordado(contato.status) ? "bg-success/15 text-success border-success/30" : "bg-secondary text-secondary-foreground"}>
          {isAbordado(contato.status) ? "Abordado" : "Não abordado"}
        </Badge>
        {isConversaAtiva(contato.status) && (
          <Badge variant="outline" className="bg-warning/15 text-warning-foreground border-warning/40">Em conversa ativa</Badge>
        )}
        <Dialog open={openEdit} onOpenChange={(o) => { setOpenEdit(o); if (o) setEdit(contato); }}>
          <DialogTrigger asChild>
            <Button variant="ghost" size="icon" className="ml-auto"><Pencil className="h-4 w-4" /></Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Editar abordagem</DialogTitle></DialogHeader>
            {edit && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Status da abordagem</Label>
                  <Select value={edit.status ?? ""} onValueChange={(v) => setEdit({ ...edit, status: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{STATUS_CONTATO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Prioridade</Label>
                  <Select value={edit.prioridade ?? ""} onValueChange={(v) => setEdit({ ...edit, prioridade: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{PRIORIDADE_CONTATO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Responsável comercial</Label>
                  <Select value={edit.responsavel_id ?? "none"} onValueChange={(v) => setEdit({ ...edit, responsavel_id: v === "none" ? null : v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem responsável</SelectItem>
                      {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div><Label>Próximo follow-up</Label><Input type="date" value={edit.proximo_followup ?? ""} onChange={(e) => setEdit({ ...edit, proximo_followup: e.target.value })} /></div>
                <div className="col-span-2">
                  <Label>Observações</Label>
                  <Textarea rows={3} value={edit.observacoes ?? ""} onChange={(e) => setEdit({ ...edit, observacoes: e.target.value })} />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button onClick={() => edit && saveMut.mutate(edit)} disabled={saveMut.isPending}>
                {saveMut.isPending ? "Salvando…" : "Salvar"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Dados principais</CardTitle></CardHeader>
          <CardContent className="text-sm space-y-2">
            <Field label="Empresa">
              <InlineSelect
                value={contato.empresa_id ?? ""}
                placeholder="Selecionar"
                options={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                onSave={(v) => fieldMut.mutate({ empresa_id: v })}
              />
            </Field>
            <Field label="Cargo">
              <InlineText
                value={contato.cargo}
                onSave={(v) => {
                  if (!v.trim()) { toast.error("Cargo não pode ficar vazio"); return; }
                  fieldMut.mutate({ cargo: v.trim() });
                }}
              />
            </Field>
            <Field label="Área">
              <InlineSelect
                value={contato.area ?? ""}
                placeholder="Selecionar"
                options={AREAS.map((a) => ({ value: a, label: a }))}
                onSave={(v) => fieldMut.mutate({ area: v })}
              />
            </Field>
            <Field label="Senioridade">
              <InlineSelect
                value={contato.senioridade ?? ""}
                placeholder="Selecionar"
                options={SENIORIDADES.map((s) => ({ value: s, label: s }))}
                onSave={(v) => fieldMut.mutate({ senioridade: v })}
              />
            </Field>
            <Field label="LinkedIn">
              <InlineText
                value={contato.linkedin}
                placeholder="—"
                onSave={(v) => {
                  const trimmed = v.trim();
                  if (trimmed && !isValidUrl(trimmed)) { toast.error("LinkedIn deve ser uma URL válida (ex: https://linkedin.com/in/...)"); return; }
                  fieldMut.mutate({ linkedin: trimmed || null });
                }}
              />
            </Field>
            <Field label="E-mail">
              <InlineText
                value={contato.email}
                placeholder="—"
                onSave={(v) => {
                  const trimmed = v.trim();
                  if (trimmed && !isValidEmail(trimmed)) { toast.error("E-mail em formato inválido"); return; }
                  fieldMut.mutate({ email: trimmed || null });
                }}
              />
            </Field>
            <Field label="Telefone">
              <InlineText value={contato.telefone} placeholder="—" onSave={(v) => fieldMut.mutate({ telefone: v.trim() || null })} />
            </Field>
            <Field label="Responsável">
              <InlineSelect
                value={contato.responsavel_id ?? "none"}
                options={[{ value: "none", label: "Sem responsável" }, ...responsaveis.map((r) => ({ value: r.id, label: r.nome }))]}
                onSave={(v) => fieldMut.mutate({ responsavel_id: v === "none" ? null : v })}
              />
            </Field>
            <Field label="1ª abordagem">
              <InlineText type="date" value={contato.data_primeira_abordagem} onSave={(v) => fieldMut.mutate({ data_primeira_abordagem: v || null })} />
            </Field>
            <Field label="Última interação">
              <InlineText type="date" value={contato.data_ultima_interacao} onSave={(v) => fieldMut.mutate({ data_ultima_interacao: v || null })} />
            </Field>
            <Field label="Próximo follow-up">
              <InlineText
                type="date"
                value={contato.proximo_followup}
                valueClassName={vencido ? "text-destructive font-medium" : ""}
                onSave={(v) => fieldMut.mutate({ proximo_followup: v || null })}
              />
            </Field>
            <Field label="Status da abordagem">
              <InlineSelect
                value={contato.status}
                options={STATUS_CONTATO.map((s) => ({ value: s, label: s }))}
                onSave={(v) => fieldMut.mutate({ status: v })}
              />
            </Field>
            <Field label="Prioridade">
              <InlineSelect
                value={contato.prioridade}
                options={PRIORIDADE_CONTATO.map((s) => ({ value: s, label: s }))}
                onSave={(v) => fieldMut.mutate({ prioridade: v })}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Observações</CardTitle></CardHeader>
          <CardContent className="text-sm">
            <InlineTextarea value={contato.observacoes} onSave={(v) => fieldMut.mutate({ observacoes: v || null })} />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader><CardTitle className="text-base">Interações registradas</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {interacoes.length === 0 && <div className="text-sm text-muted-foreground">Nenhuma interação registrada.</div>}
          {interacoes.map((i) => (
            <div key={i.id} className="border rounded-md p-2 text-sm">
              <div className="flex justify-between">
                <span className="font-medium">{i.canal} · {i.tipo}</span>
                <span className="text-muted-foreground">{new Date(i.data).toLocaleDateString("pt-BR")}</span>
              </div>
              {i.resumo && <div className="text-muted-foreground mt-1">{i.resumo}</div>}
              {i.resultado && <div className="text-xs text-muted-foreground mt-1">Resultado: {i.resultado}</div>}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader><CardTitle className="text-base">Tarefas vinculadas</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {tarefas.length === 0 && <div className="text-sm text-muted-foreground">Nenhuma tarefa vinculada.</div>}
          {tarefas.map((t) => (
            <div key={t.id} className="flex items-center justify-between border rounded-md p-2 text-sm">
              <span>{t.titulo}</span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{formatDateBR(t.data_vencimento)}</span>
                <StatusBadge value={t.status} />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </PageShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between items-center gap-4 border-b pb-1.5 last:border-0 last:pb-0">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="text-right min-w-0">{children}</span>
    </div>
  );
}

/** Campo de texto/data editável com clique — exibe como leitura normal, vira input ao clicar. */
function InlineText({ value, onSave, placeholder = "—", type = "text", valueClassName = "" }: {
  value: string | null; onSave: (v: string) => void; placeholder?: string;
  type?: "text" | "date"; valueClassName?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  useEffect(() => { setDraft(value ?? ""); }, [value]);

  if (editing) {
    return (
      <Input
        autoFocus
        type={type}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { setEditing(false); if (draft !== (value ?? "")) onSave(draft); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { setDraft(value ?? ""); setEditing(false); }
        }}
        className="h-7 text-sm w-44 ml-auto"
      />
    );
  }
  const display = type === "date" ? formatDateBR(value) : (value || placeholder);
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={`text-right hover:bg-muted rounded px-1.5 py-0.5 -mx-1.5 cursor-text transition-colors ${!value ? "text-muted-foreground" : ""} ${valueClassName}`}
    >
      {display}
    </button>
  );
}

/** Select editável inline com aparência discreta (sem borda) até o usuário interagir. */
function InlineSelect({ value, onSave, options, placeholder }: {
  value: string; onSave: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string;
}) {
  return (
    <Select value={value} onValueChange={onSave}>
      <SelectTrigger className="h-7 w-auto border-none shadow-none bg-transparent hover:bg-muted px-1.5 -mx-1.5 text-sm gap-1 justify-end [&>span]:text-right">
        <SelectValue placeholder={placeholder ?? "—"} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** Observações: clique para editar em textarea; "Salvar"/"Cancelar" discretos. */
function InlineTextarea({ value, onSave }: { value: string | null; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  useEffect(() => { setDraft(value ?? ""); }, [value]);

  if (editing) {
    return (
      <div className="space-y-2">
        <Textarea autoFocus rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="flex gap-2">
          <Button size="sm" onClick={() => { onSave(draft.trim()); setEditing(false); }}>Salvar</Button>
          <Button size="sm" variant="ghost" onClick={() => { setDraft(value ?? ""); setEditing(false); }}>Cancelar</Button>
        </div>
      </div>
    );
  }
  return (
    <div
      onClick={() => setEditing(true)}
      className="cursor-text hover:bg-muted/50 rounded p-1.5 -m-1.5 whitespace-pre-wrap min-h-[2em] transition-colors"
    >
      {value ? value : <span className="text-muted-foreground">Clique para adicionar observações</span>}
    </div>
  );
}
