import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ListPagination } from "@/components/ListPagination";
import { BulkActionBar } from "@/components/BulkActionBar";
import { EmptyState } from "@/components/EmptyState";
import { ActivityBadge } from "@/components/ActivityBadge";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { formatDateBR } from "@/lib/crm/format";
import { toast } from "sonner";
import { Plus, Pencil, Check, Trash2, CheckCircle2 } from "lucide-react";
import { TIPO_TAREFA, STATUS_TAREFA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import { fetchAllRows } from "@/lib/crm/fetchAll";

export const Route = createFileRoute("/tarefas")({
  component: TarefasPage,
  validateSearch: (search: Record<string, unknown>): { view?: string } => ({
    view: typeof search.view === "string" ? search.view : undefined,
  }),
});

const PAGE_SIZE = 20;

type Tarefa = {
  id: string; titulo: string; tipo: string | null; contato_id: string | null;
  empresa_id: string | null; data_vencimento: string | null; prioridade: string;
  status: string; observacoes: string | null; concluida_em: string | null;
  responsavel_id: string | null;
};
type Contato = { id: string; nome: string; empresa_id: string | null };
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string; ativo?: boolean };

const EMPTY: Partial<Tarefa> = { titulo: "", tipo: "Fazer follow-up", prioridade: "Média", status: "Aberta" };

type TarefaView = "todas" | "hoje-atrasadas" | "atrasadas" | "hoje" | "futuras" | "concluidas";
const VIEWS: { key: TarefaView; label: string }[] = [
  { key: "hoje-atrasadas", label: "Hoje e atrasadas" },
  { key: "atrasadas", label: "Atrasadas" },
  { key: "hoje", label: "Hoje" },
  { key: "futuras", label: "Futuras" },
  { key: "concluidas", label: "Concluídas" },
  { key: "todas", label: "Todas" },
];
const VIEW_KEYS: string[] = VIEWS.map((v) => v.key);

function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Dias corridos entre o vencimento e hoje — positivo quando já venceu. */
function diasDeAtraso(dataVencimento: string): number {
  const [y1, m1, d1] = dataVencimento.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = hojeISO().split("-").map(Number);
  const ms = Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1);
  return Math.round(ms / 86400000);
}

function TarefasPage() {
  const qc = useQueryClient();
  const search = Route.useSearch();
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Tarefa> | null>(null);
  const [toDelete, setToDelete] = useState<Tarefa | null>(null);
  const [view, setView] = useState<TarefaView>(() => (search.view && VIEW_KEYS.includes(search.view) ? (search.view as TarefaView) : "hoje-atrasadas"));

  useEffect(() => {
    const next: TarefaView = search.view && VIEW_KEYS.includes(search.view) ? (search.view as TarefaView) : "hoje-atrasadas";
    setView((prev) => (prev === next ? prev : next));
  }, [search.view]);

  const [fEmpresa, setFEmpresa] = useState("all");
  const [fPrioridade, setFPrioridade] = useState("all");
  const [fResp, setFResp] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const { data: tarefas = [], isLoading, isError } = useQuery({
    queryKey: ["tarefas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("tarefas").select("*").order("data_vencimento", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return data as Tarefa[];
    },
  });
  const { data: contatos = [] } = useQuery({
    // Chave compartilhada de propósito com Interações/Negócios — mesmo select
    // (id+nome+empresa_id), então o cache pode ser reaproveitado entre essas telas
    // com segurança. Nunca usar esta chave para um select com colunas diferentes.
    queryKey: ["contatos-dropdown-com-empresa"],
    // fetchAllRows pagina em lotes de 1000 — select direto sem range ficaria
    // truncado no limite padrão do PostgREST (a base já tem quase 3000 contatos).
    queryFn: async () => {
      const rows = await fetchAllRows<Contato>("contatos", "id,nome,empresa_id");
      return rows.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
  });
  const { data: empresas = [] } = useQuery({
    // Chave compartilhada com Contatos/Negócios — mesmo select (id+nome). Era
    // "empresas-min2" (chave duplicada, mesmo formato) até esta correção.
    queryKey: ["empresas-min"],
    queryFn: async () => {
      const { data } = await supabase.from("empresas").select("id,nome").order("nome");
      return (data ?? []) as Empresa[];
    },
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => {
      const { data, error } = await supabase.from("responsaveis").select("id,nome,ativo").order("nome");
      if (error) throw error;
      return data as Responsavel[];
    },
  });
  const cMap = useMemo(() => Object.fromEntries(contatos.map((c) => [c.id, c.nome])), [contatos]);
  const eMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const rMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const hoje = hojeISO();
  const withFlags = useMemo(() => tarefas.map((t) => {
    const concluida = t.status === "Concluída" || t.status === "Cancelada";
    const vencida = !concluida && !!t.data_vencimento && t.data_vencimento.slice(0, 10) < hoje;
    const ehHoje = !concluida && t.data_vencimento?.slice(0, 10) === hoje;
    const futura = !concluida && !!t.data_vencimento && t.data_vencimento.slice(0, 10) > hoje;
    return { ...t, _vencida: vencida, _hoje: ehHoje, _futura: futura, _concluida: t.status === "Concluída" };
  }), [tarefas, hoje]);

  const metricas = useMemo(() => ({
    total: tarefas.length,
    hoje: withFlags.filter((t) => t._hoje).length,
    atrasadas: withFlags.filter((t) => t._vencida).length,
    concluidas: withFlags.filter((t) => t._concluida).length,
  }), [tarefas, withFlags]);

  const porView = useMemo(() => withFlags.filter((t) => {
    switch (view) {
      case "hoje-atrasadas": return t._hoje || t._vencida;
      case "atrasadas": return t._vencida;
      case "hoje": return t._hoje;
      case "futuras": return t._futura;
      case "concluidas": return t._concluida;
      default: return true;
    }
  }), [withFlags, view]);

  const filtered = useMemo(() => porView.filter((t) => {
    if (fEmpresa !== "all" && t.empresa_id !== fEmpresa) return false;
    if (fPrioridade !== "all" && t.prioridade !== fPrioridade) return false;
    if (fResp !== "all" && t.responsavel_id !== fResp) return false;
    return true;
  }), [porView, fEmpresa, fPrioridade, fResp]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pagedIds = paged.map((t) => t.id);
  const allPagedSelected = pagedIds.length > 0 && pagedIds.every((id) => selected.has(id));
  const toggleAll = () => setSelected((prev) => {
    const next = new Set(prev);
    if (allPagedSelected) pagedIds.forEach((id) => next.delete(id));
    else pagedIds.forEach((id) => next.add(id));
    return next;
  });
  const toggleOne = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  useEffect(() => setPage(1), [view, fEmpresa, fPrioridade, fResp]);

  const saveMut = useMutation({
    mutationFn: async (p: Partial<Tarefa>) => {
      if (!p.titulo?.trim()) throw new Error("Título é obrigatório");
      if (p.id) {
        const { error } = await supabase.from("tarefas").update(p as never).eq("id", p.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("tarefas").insert(p as never);
        if (error) throw error;
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["tarefas"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); toast.success("Tarefa salva"); setOpenDlg(false); setEditing(null); },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggleMut = useMutation({
    mutationFn: async (t: Tarefa) => {
      const done = t.status !== "Concluída";
      const { error } = await supabase.from("tarefas").update({
        status: done ? "Concluída" : "Aberta",
        concluida_em: done ? new Date().toISOString() : null,
      }).eq("id", t.id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["tarefas"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); },
  });
  const delMut = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("tarefas").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tarefas"] }),
  });
  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("tarefas").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tarefas"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Tarefas removidas");
      setSelected(new Set());
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <PageShell>
      <PageHeader title="Tarefas" description={
        isLoading
          ? "Carregando tarefas…"
          : isError
            ? "Erro ao carregar tarefas — tente atualizar a página."
            : undefined
      }
        actions={
          <Dialog open={openDlg} onOpenChange={(o) => { setOpenDlg(o); if (!o) setEditing(null); }}>
            <DialogTrigger asChild>
              <Button onClick={() => setEditing({ ...EMPTY })}><Plus className="h-4 w-4 mr-1" />Nova tarefa</Button>
            </DialogTrigger>
            <TarefaDialog value={editing} onChange={setEditing} contatos={contatos} empresas={empresas} responsaveis={responsaveis} onSubmit={() => editing && saveMut.mutate(editing)} saving={saveMut.isPending} />
          </Dialog>
        } />

      {!isLoading && !isError && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
          <MetricChip label="Total" value={metricas.total} />
          <MetricChip label="Para hoje" value={metricas.hoje} tone="accent" />
          <MetricChip label="Atrasadas" value={metricas.atrasadas} tone={metricas.atrasadas > 0 ? "destructive" : "default"} />
          <MetricChip label="Concluídas" value={metricas.concluidas} tone="success" />
        </div>
      )}

      <Tabs value={view} onValueChange={(v) => setView(v as TarefaView)} className="mb-3">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          {VIEWS.map((v) => <TabsTrigger key={v.key} value={v.key}>{v.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      <Card className="p-2.5 mb-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <Select value={fEmpresa} onValueChange={setFEmpresa}>
            <SelectTrigger><SelectValue placeholder="Empresa" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas empresas</SelectItem>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fPrioridade} onValueChange={setFPrioridade}>
            <SelectTrigger><SelectValue placeholder="Prioridade" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas prioridades</SelectItem>{PRIORIDADE_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fResp} onValueChange={setFResp}>
            <SelectTrigger><SelectValue placeholder="Responsável" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos responsáveis</SelectItem>{responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </Card>

      <BulkActionBar
        count={selected.size}
        label="tarefa"
        onClear={() => setSelected(new Set())}
        onDeleteConfirmed={() => bulkDelMut.mutate(Array.from(selected))}
      />

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8"><Checkbox checked={allPagedSelected} onCheckedChange={toggleAll} /></TableHead>
              <TableHead className="w-10"></TableHead>
              <TableHead>Tarefa</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Contato / Empresa</TableHead>
              <TableHead>Vencimento</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Prioridade</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead className="w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {isError && <TableRow><TableCell colSpan={10} className="text-center text-destructive py-8">Erro ao carregar tarefas — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && filtered.length === 0 && (
              <TableRow><TableCell colSpan={10}>
                <EmptyState
                  icon={CheckCircle2}
                  title={view === "concluidas" ? "Nenhuma tarefa concluída ainda." : "Nenhuma tarefa pendente."}
                  description={view === "concluidas" ? undefined : "Você está em dia com as atividades comerciais."}
                />
              </TableCell></TableRow>
            )}
            {paged.map((t) => (
              <TableRow key={t.id} className={t._vencida ? "bg-destructive/5" : ""}>
                <TableCell><Checkbox checked={selected.has(t.id)} onCheckedChange={() => toggleOne(t.id)} /></TableCell>
                <TableCell>
                  <Button size="icon" variant="ghost" onClick={() => toggleMut.mutate(t)} title={t.status === "Concluída" ? "Reabrir tarefa" : "Concluir tarefa"}>
                    <Check className={`h-4 w-4 ${t.status === "Concluída" ? "text-success" : "text-muted-foreground"}`} />
                  </Button>
                </TableCell>
                <TableCell className={t.status === "Concluída" ? "line-through text-muted-foreground" : "font-medium"}>{t.titulo}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{t.tipo ?? "—"}</TableCell>
                <TableCell className="text-sm">
                  <div>{cMap[t.contato_id ?? ""] ?? "—"}</div>
                  <div className="text-xs text-muted-foreground">
                    {t.empresa_id && eMap[t.empresa_id]
                      ? <Link to="/empresas/$id" params={{ id: t.empresa_id }} className="hover:underline hover:text-accent">{eMap[t.empresa_id]}</Link>
                      : ""}
                  </div>
                </TableCell>
                <TableCell className="text-sm">
                  <div className={t._vencida ? "text-destructive font-medium" : ""}>{formatDateBR(t.data_vencimento)}</div>
                  <ActivityBadge vencido={t._vencida} hoje={t._hoje} dias={t._vencida && t.data_vencimento ? diasDeAtraso(t.data_vencimento) : undefined} />
                </TableCell>
                <TableCell><StatusBadge value={t.status} /></TableCell>
                <TableCell><PriorityBadge value={t.prioridade} /></TableCell>
                <TableCell className="text-sm">{rMap[t.responsavel_id ?? ""] ?? "—"}</TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
                    <Button size="icon" variant="ghost" onClick={() => { setEditing(t); setOpenDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => setToDelete(t)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination page={safePage} totalPages={totalPages} totalItems={filtered.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </Card>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover tarefa?</AlertDialogTitle>
            <AlertDialogDescription>{toDelete ? `"${toDelete.titulo}" será removida permanentemente.` : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (toDelete) delMut.mutate(toDelete.id); setToDelete(null); }}>Remover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

function MetricChip({ label, value, tone }: { label: string; value: number; tone?: "accent" | "destructive" | "success" | "default" }) {
  const toneClass = tone === "accent" ? "text-accent" : tone === "destructive" ? "text-destructive" : tone === "success" ? "text-success" : "text-primary";
  return (
    <Card className="h-full">
      <CardContent className="p-3">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`text-xl font-semibold mt-0.5 ${toneClass}`}>{value}</div>
      </CardContent>
    </Card>
  );
}

function TarefaDialog({
  value, onChange, contatos, empresas, responsaveis, onSubmit, saving,
}: {
  value: Partial<Tarefa> | null;
  onChange: (v: Partial<Tarefa> | null) => void;
  contatos: Contato[]; empresas: Empresa[]; responsaveis: Responsavel[];
  onSubmit: () => void; saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Tarefa, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <DialogContent className="max-w-xl">
      <DialogHeader><DialogTitle>{value.id ? "Editar tarefa" : "Nova tarefa"}</DialogTitle></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Label>Título *</Label><Input value={value.titulo ?? ""} onChange={(e) => set("titulo", e.target.value)} /></div>
        <div>
          <Label>Tipo</Label>
          <Select value={value.tipo ?? ""} onValueChange={(v) => set("tipo", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{TIPO_TAREFA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Vencimento</Label><Input type="date" value={value.data_vencimento ?? ""} onChange={(e) => set("data_vencimento", e.target.value || null)} /></div>
        <div>
          <Label>Contato</Label>
          <Select value={value.contato_id ?? ""} onValueChange={(v) => set("contato_id", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{contatos.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Empresa</Label>
          <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Prioridade</Label>
          <Select value={value.prioridade ?? "Média"} onValueChange={(v) => set("prioridade", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{PRIORIDADE_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Status</Label>
          <Select value={value.status ?? "Aberta"} onValueChange={(v) => set("status", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_TAREFA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Responsável comercial</Label>
          <Select value={value.responsavel_id ?? "none"} onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem responsável</SelectItem>
              {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2"><Label>Observações</Label><Textarea rows={2} value={value.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} /></div>
      </div>
      <DialogFooter><Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button></DialogFooter>
    </DialogContent>
  );
}
