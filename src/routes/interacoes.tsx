import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ListPagination } from "@/components/ListPagination";
import { BulkActionBar } from "@/components/BulkActionBar";
import { EmptyState } from "@/components/EmptyState";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search, MessageSquareText } from "lucide-react";
import { CANAIS, TIPO_INTERACAO, RESULTADO_INTERACAO } from "@/lib/crm/constants";
import { formatDateBR } from "@/lib/crm/format";
import { ContatoCombobox } from "@/components/ContatoCombobox";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";

export const Route = createFileRoute("/interacoes")({ component: InteracoesPage });

const PAGE_SIZE = 20;

type Interacao = {
  id: string; contato_id: string | null; empresa_id: string | null;
  data: string; canal: string | null; tipo: string | null; resumo: string | null;
  resultado: string | null; proxima_acao: string | null; proximo_followup: string | null;
  responsavel_id: string | null;
  /** Embed via FK interacoes.contato_id -> contatos.id — evita carregar a base inteira
   * de contatos só para exibir/buscar o nome na listagem (Rodada 4, Parte 1). */
  contato: { id: string; nome: string; linkedin: string | null } | null;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string; ativo?: boolean };

const EMPTY: Partial<Interacao> = { data: new Date().toISOString().slice(0, 16), canal: "LinkedIn", tipo: "Mensagem LinkedIn" };

function InteracoesPage() {
  const qc = useQueryClient();
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Interacao> | null>(null);
  const [toDelete, setToDelete] = useState<Interacao | null>(null);
  const [busca, setBusca] = useState("");
  const [fCanal, setFCanal] = useState("all");
  const [fResp, setFResp] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const { data: interacoes = [], isLoading, isError } = useQuery({
    queryKey: ["interacoes"],
    queryFn: async ({ signal }) => {
      // Embed do contato vinculado (só id+nome) via FK — Rodada 4 removeu o fetch
      // completo de ~2.866 contatos que só existia para exibir/buscar este nome aqui.
      const { data, error } = await supabase
        .from("interacoes")
        .select("*, contato:contatos(id,nome,linkedin)")
        .abortSignal(signal)
        .order("data", { ascending: false });
      if (error) throw error;
      return data as unknown as Interacao[];
    },
  });
  const { data: empresas = [] } = useQuery({
    // Chave compartilhada com Contatos/Negócios — mesmo select (id+nome). Era
    // "empresas-min2" (chave duplicada, mesmo formato) até esta correção.
    queryKey: ["empresas-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id,nome").order("nome");
      if (error) throw error;
      return data as Empresa[];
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
  const empMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const filtered = useMemo(() => interacoes.filter((i) => {
    if (fCanal !== "all" && i.canal !== fCanal) return false;
    if (fResp !== "all" && i.responsavel_id !== fResp) return false;
    if (busca) {
      const q = busca.toLowerCase();
      const emp = empMap[i.empresa_id ?? ""] ?? "";
      const hay = [i.contato?.nome ?? "", emp, i.resumo ?? "", i.tipo ?? ""].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }), [interacoes, fCanal, fResp, busca, empMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  );
  const pagedIds = useMemo(() => paged.map((i) => i.id), [paged]);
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

  const saveMut = useMutation({
    mutationFn: async (p: Partial<Interacao>) => {
      // O preenchimento automático de empresa_id a partir do contato agora acontece
      // no momento da seleção, dentro do InteracaoDialog (ver onChange do
      // ContatoCombobox) — não há mais o mapa de contatos aqui para repetir a regra.
      const { contato: _contato, ...payload } = p;
      if (p.id) {
        const { error } = await supabase.from("interacoes").update(payload as never).eq("id", p.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("interacoes").insert(payload as never);
        if (error) throw error;
        // atualiza data_ultima_interacao / proximo_followup do contato
        if (payload.contato_id) {
          await supabase.from("contatos").update({
            data_ultima_interacao: new Date(payload.data ?? new Date()).toISOString().slice(0, 10),
            proximo_followup: payload.proximo_followup ?? null,
          }).eq("id", payload.contato_id);
        }
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["interacoes"] });
      qc.invalidateQueries({ queryKey: ["contatos"] });
      // Dashboard não consulta a tabela interacoes — mas registrar uma interação nova
      // atualiza data_ultima_interacao/proximo_followup do CONTATO (acima), que sim
      // alimenta "Atividades de hoje/atrasadas" — por isso invalida "contatos", não o
      // prefixo inteiro (ver nota em contatos/index.tsx).
      qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
      toast.success("Interação registrada");
      setOpenDlg(false); setEditing(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("interacoes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["interacoes"] }); toast.success("Interação removida"); },
  });

  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("interacoes").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["interacoes"] });
      toast.success("Interações removidas");
      setSelected(new Set());
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <PageShell>
      <PageHeader title="Interações" description={
        isLoading
          ? "Carregando interações…"
          : isError
            ? "Erro ao carregar interações — tente atualizar a página."
            : `${interacoes.length} interações · ${filtered.length} exibidas`
      }
        actions={
          <Dialog open={openDlg} onOpenChange={(o) => { setOpenDlg(o); if (!o) setEditing(null); }}>
            <DialogTrigger asChild>
              <Button onClick={() => setEditing({ ...EMPTY })}><Plus className="h-4 w-4 mr-1" />Nova interação</Button>
            </DialogTrigger>
            <InteracaoDialog value={editing} onChange={setEditing} empresas={empresas} responsaveis={responsaveis} onSubmit={() => editing && saveMut.mutate(editing)} saving={saveMut.isPending} />
          </Dialog>
        } />
      <Card className="p-2.5 mb-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <div className="relative md:col-span-2">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Buscar…" className="pl-8" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Select value={fCanal} onValueChange={setFCanal}>
            <SelectTrigger><SelectValue placeholder="Canal" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos canais</SelectItem>{CANAIS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fResp} onValueChange={setFResp}>
            <SelectTrigger><SelectValue placeholder="Responsável" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos responsáveis</SelectItem>{responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </Card>

      <BulkActionBar
        count={selected.size}
        label="interação"
        onClear={() => setSelected(new Set())}
        onDeleteConfirmed={() => bulkDelMut.mutate(Array.from(selected))}
      />

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8"><Checkbox checked={allPagedSelected} onCheckedChange={toggleAll} /></TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Contato</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Canal / Tipo</TableHead>
              <TableHead>Resumo</TableHead>
              <TableHead>Resultado</TableHead>
              <TableHead>Próx. follow-up</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead className="w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {isError && <TableRow><TableCell colSpan={10} className="text-center text-destructive py-8">Erro ao carregar interações — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && filtered.length === 0 && (
              <TableRow><TableCell colSpan={10}>
                <EmptyState
                  icon={MessageSquareText}
                  title="Nenhuma interação registrada."
                  description="Registre conversas, reuniões, respostas e follow-ups para manter o histórico comercial."
                  action={
                    <Button size="sm" onClick={() => { setEditing({ ...EMPTY }); setOpenDlg(true); }}>
                      <Plus className="h-4 w-4 mr-1" /> Nova interação
                    </Button>
                  }
                />
              </TableCell></TableRow>
            )}
            {paged.map((i) => (
              <TableRow key={i.id}>
                <TableCell><Checkbox checked={selected.has(i.id)} onCheckedChange={() => toggleOne(i.id)} /></TableCell>
                <TableCell className="text-sm">{new Date(i.data).toLocaleDateString("pt-BR")}</TableCell>
                <TableCell className="text-sm">
                  {i.contato ? <ContatoNomeLinkedin id={i.contato.id} nome={i.contato.nome} linkedin={i.contato.linkedin} /> : "—"}
                </TableCell>
                <TableCell className="text-sm">
                  {i.empresa_id && empMap[i.empresa_id]
                    ? <Link to="/empresas/$id" params={{ id: i.empresa_id }} className="hover:underline hover:text-accent">{empMap[i.empresa_id]}</Link>
                    : "—"}
                </TableCell>
                <TableCell className="text-sm">{i.canal} · {i.tipo}</TableCell>
                <TableCell className="text-sm max-w-xs truncate" title={i.resumo ?? undefined}>{i.resumo ?? "—"}</TableCell>
                <TableCell className="text-sm">{i.resultado ?? "—"}</TableCell>
                <TableCell className="text-sm">{formatDateBR(i.proximo_followup)}</TableCell>
                <TableCell className="text-sm">{respMap[i.responsavel_id ?? ""] ?? "—"}</TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
                    <Button size="icon" variant="ghost" onClick={() => { setEditing(i); setOpenDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => setToDelete(i)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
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
            <AlertDialogTitle>Remover interação?</AlertDialogTitle>
            <AlertDialogDescription>Este registro de interação será removido permanentemente.</AlertDialogDescription>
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

function InteracaoDialog({
  value, onChange, empresas, responsaveis, onSubmit, saving,
}: {
  value: Partial<Interacao> | null;
  onChange: (v: Partial<Interacao> | null) => void;
  empresas: Empresa[]; responsaveis: Responsavel[];
  onSubmit: () => void; saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Interacao, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{value.id ? "Editar interação" : "Nova interação"}</DialogTitle></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Contato</Label>
          <ContatoCombobox
            value={value.contato_id}
            placeholder="Buscar contato…"
            onChange={(c) => {
              // "Auto pelo contato": só preenche a empresa se ela ainda não tiver sido
              // escolhida manualmente — mesma regra que antes rodava em saveMut, agora
              // aplicada no momento da seleção (o combobox já traz o empresa_id junto).
              const next: Partial<Interacao> = { ...value, contato_id: c?.id ?? null };
              if (c && !value.empresa_id) next.empresa_id = c.empresa_id;
              onChange(next);
            }}
          />
        </div>
        <div>
          <Label>Empresa</Label>
          <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
            <SelectTrigger><SelectValue placeholder="Auto pelo contato" /></SelectTrigger>
            <SelectContent>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Data</Label><Input type="datetime-local" value={value.data?.slice(0,16) ?? ""} onChange={(e) => set("data", e.target.value)} /></div>
        <div>
          <Label>Canal</Label>
          <Select value={value.canal ?? ""} onValueChange={(v) => set("canal", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{CANAIS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Tipo</Label>
          <Select value={value.tipo ?? ""} onValueChange={(v) => set("tipo", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{TIPO_INTERACAO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Resultado</Label>
          <Select value={value.resultado ?? ""} onValueChange={(v) => set("resultado", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{RESULTADO_INTERACAO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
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
        <div className="col-span-2"><Label>Resumo</Label><Textarea rows={3} value={value.resumo ?? ""} onChange={(e) => set("resumo", e.target.value)} /></div>
        <div className="col-span-2"><Label>Próxima ação</Label><Input value={value.proxima_acao ?? ""} onChange={(e) => set("proxima_acao", e.target.value)} /></div>
        <div><Label>Próximo follow-up</Label><Input type="date" value={value.proximo_followup ?? ""} onChange={(e) => set("proximo_followup", e.target.value || null)} /></div>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}
