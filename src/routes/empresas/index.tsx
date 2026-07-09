import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusBadge, PriorityBadge, SituacaoBadge, NegocioResumoBadge } from "@/components/StatusBadge";
import { InlineText, InlineSelect, InlineBadgeSelect } from "@/components/InlineEdit";
import { ListPagination } from "@/components/ListPagination";
import { BulkActionBar } from "@/components/BulkActionBar";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import {
  SEGMENTOS, COMMODITIES, STATUS_EMPRESA, PRIORIDADE_EMPRESA,
} from "@/lib/crm/constants";
import {
  situacaoEmpresa, contatosStats, type SituacaoEmpresa,
  isEmpresaEmConversaAtiva, isEmpresaSemConversaAtiva, isEmpresaSemContatos, isEmpresaSemAbordagem,
} from "@/lib/crm/situacao";
import { getSituacaoNegociosEmpresa } from "@/lib/crm/negocios";
import { fetchAllRows } from "@/lib/crm/fetchAll";

export const Route = createFileRoute("/empresas/")({
  component: EmpresasPage,
  validateSearch: (search: Record<string, unknown>): { view?: string } => ({
    view: typeof search.view === "string" ? search.view : undefined,
  }),
});

const PAGE_SIZE = 20;

type Empresa = {
  id: string; nome: string; pais: string | null; estado: string | null;
  segmento: string | null; commodity: string | null; tipo_operacao: string | null;
  porte: string | null; website: string | null; linkedin: string | null;
  status: string; prioridade: string; observacoes: string | null;
  responsavel_id: string | null; created_at: string; updated_at: string;
};
type Responsavel = { id: string; nome: string; ativo?: boolean };
type ContatoMin = { id: string; empresa_id: string | null; status: string };
type OportunidadeMin = { id: string; empresa_id: string | null; etapa: string };
type NegocioMin = { id: string; empresa_id: string | null; status: string; valor_total: number | null };

const EMPTY: Partial<Empresa> = {
  nome: "", pais: "Brasil", status: "Não iniciada", prioridade: "Média",
};

type View =
  | "geral" | "prioridade-alta" | "em-mapeamento" | "abordagem-iniciada" | "em-relacionamento"
  | "oportunidade-aberta" | "cliente" | "sem-fit" | "sem-abordagem" | "sem-contatos" | "sem-conversa-ativa" | "conversa-ativa";

const VIEWS: { key: View; label: string }[] = [
  { key: "geral", label: "Geral" },
  { key: "prioridade-alta", label: "Prioridade alta" },
  { key: "sem-abordagem", label: "Sem abordagem" },
  { key: "em-mapeamento", label: "Em mapeamento" },
  { key: "abordagem-iniciada", label: "Abordagem iniciada" },
  { key: "em-relacionamento", label: "Em relacionamento" },
  { key: "oportunidade-aberta", label: "Oportunidade aberta" },
  { key: "cliente", label: "Cliente" },
  { key: "sem-fit", label: "Sem fit" },
  { key: "sem-contatos", label: "Sem contatos cadastrados" },
  { key: "sem-conversa-ativa", label: "Sem conversa ativa" },
  { key: "conversa-ativa", label: "Com conversa ativa" },
];
const VIEW_KEYS = new Set<string>(VIEWS.map((v) => v.key));
function isView(v: string | undefined): v is View {
  return !!v && VIEW_KEYS.has(v);
}

function EmpresasPage() {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const [busca, setBusca] = useState("");
  const [fStatus, setFStatus] = useState<string>("all");
  const [fSegmento, setFSegmento] = useState<string>("all");
  const [fPrioridade, setFPrioridade] = useState<string>("all");
  const [fResp, setFResp] = useState<string>("all");
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Empresa> | null>(null);
  const [toDelete, setToDelete] = useState<Empresa | null>(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [view, setView] = useState<View>(isView(search.view) ? search.view : "geral");

  useEffect(() => {
    if (isView(search.view) && search.view !== view) setView(search.view);
    if (search.view === undefined && view !== "geral") setView("geral");
  }, [search.view]);

  const changeView = (v: View) => {
    setView(v);
    setPage(1);
    navigate({ search: (prev) => ({ ...prev, view: v === "geral" ? undefined : v }) });
  };

  const { data: empresas = [], isLoading, isError } = useQuery({
    queryKey: ["empresas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("*").order("nome");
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
  const { data: contatosStatus = [] } = useQuery({
    queryKey: ["contatos-situacao"],
    queryFn: () => fetchAllRows<ContatoMin>("contatos", "id,empresa_id,status"),
  });
  const { data: oportunidadesMin = [] } = useQuery({
    queryKey: ["oportunidades-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("oportunidades").select("id,empresa_id,etapa");
      if (error) throw error;
      return data as OportunidadeMin[];
    },
  });
  // Indicador de Negócios/Propostas usa EXCLUSIVAMENTE a tabela `negocios` — não confundir
  // com `oportunidades` (avanço comercial inicial, entidade separada).
  const { data: negociosMin = [] } = useQuery({
    queryKey: ["negocios-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("negocios").select("id,empresa_id,status,valor_total");
      if (error) throw error;
      return data as NegocioMin[];
    },
  });
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const contatosPorEmpresa = useMemo(() => {
    const map: Record<string, ContatoMin[]> = {};
    contatosStatus.forEach((c) => {
      if (!c.empresa_id) return;
      (map[c.empresa_id] ??= []).push(c);
    });
    return map;
  }, [contatosStatus]);
  const oportunidadesPorEmpresa = useMemo(() => {
    const map: Record<string, OportunidadeMin[]> = {};
    oportunidadesMin.forEach((o) => {
      if (!o.empresa_id) return;
      (map[o.empresa_id] ??= []).push(o);
    });
    return map;
  }, [oportunidadesMin]);
  const negociosPorEmpresa = useMemo(() => {
    const map: Record<string, NegocioMin[]> = {};
    negociosMin.forEach((n) => {
      if (!n.empresa_id) return;
      (map[n.empresa_id] ??= []).push(n);
    });
    return map;
  }, [negociosMin]);
  // "Situação da abordagem" é sempre calculada a partir dos contatos/oportunidades — não é um
  // campo salvo na empresa, então não deve virar editável (ver situacaoEmpresa em situacao.ts).
  const situacaoPorEmpresa = useMemo(() => {
    const map: Record<string, SituacaoEmpresa> = {};
    empresas.forEach((e) => {
      map[e.id] = situacaoEmpresa(contatosPorEmpresa[e.id] ?? [], oportunidadesPorEmpresa[e.id] ?? []);
    });
    return map;
  }, [empresas, contatosPorEmpresa, oportunidadesPorEmpresa]);

  const filtered = useMemo(() => {
    return empresas.filter((e) => {
      if (busca && !e.nome.toLowerCase().includes(busca.toLowerCase())) return false;
      if (fStatus !== "all" && e.status !== fStatus) return false;
      if (fSegmento !== "all" && e.segmento !== fSegmento) return false;
      if (fPrioridade !== "all" && e.prioridade !== fPrioridade) return false;
      if (fResp !== "all" && e.responsavel_id !== fResp) return false;
      const contatosDaEmpresa = contatosPorEmpresa[e.id] ?? [];
      const situacao = situacaoPorEmpresa[e.id];
      switch (view) {
        case "prioridade-alta": if (e.prioridade !== "Alta") return false; break;
        case "sem-abordagem": if (!isEmpresaSemAbordagem(contatosDaEmpresa)) return false; break;
        case "em-mapeamento": if (e.status !== "Em mapeamento") return false; break;
        case "abordagem-iniciada": if (e.status !== "Abordagem iniciada") return false; break;
        case "em-relacionamento": if (e.status !== "Em relacionamento") return false; break;
        case "oportunidade-aberta": if (e.status !== "Oportunidade aberta") return false; break;
        case "cliente": if (e.status !== "Cliente") return false; break;
        case "sem-fit": if (e.status !== "Sem fit") return false; break;
        case "sem-contatos": if (!isEmpresaSemContatos(contatosDaEmpresa)) return false; break;
        // Regra oficial: conversa ativa depende só do status dos contatos, nunca da situação
        // "oportunidade aberta" — ver isEmpresaEmConversaAtiva/isEmpresaSemConversaAtiva.
        case "sem-conversa-ativa": if (!isEmpresaSemConversaAtiva(contatosDaEmpresa)) return false; break;
        case "conversa-ativa": if (!isEmpresaEmConversaAtiva(contatosDaEmpresa)) return false; break;
      }
      return true;
    });
  }, [empresas, busca, fStatus, fSegmento, fPrioridade, fResp, view, situacaoPorEmpresa, contatosPorEmpresa]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  );
  const pagedIds = useMemo(() => paged.map((e) => e.id), [paged]);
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
    mutationFn: async (payload: Partial<Empresa>) => {
      if (!payload.nome?.trim()) throw new Error("Nome da empresa é obrigatório");
      const clean = { ...payload, nome: payload.nome.trim() };
      if (payload.id) {
        const { error } = await supabase.from("empresas").update(clean as never).eq("id", payload.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("empresas").insert(clean as never);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Empresa salva");
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const fieldMut = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Empresa> }) => {
      const { error } = await supabase.from("empresas").update(patch as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Salvo");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("empresas").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Empresa removida");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("empresas").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Empresas removidas");
      setSelected(new Set());
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <PageShell>
      <PageHeader
        title="Empresas"
        description={
          isLoading
            ? "Carregando empresas…"
            : isError
              ? "Erro ao carregar empresas — tente atualizar a página."
              : view === "geral"
                ? `${empresas.length} empresas cadastradas · ${filtered.length} exibidas`
                : `Filtro: ${VIEWS.find((v) => v.key === view)?.label} · ${filtered.length} exibidas`
        }
        actions={
          <Dialog open={openDlg} onOpenChange={(o) => { setOpenDlg(o); if (!o) setEditing(null); }}>
            <DialogTrigger asChild>
              <Button onClick={() => setEditing({ ...EMPTY })}><Plus className="h-4 w-4 mr-1" /> Nova empresa</Button>
            </DialogTrigger>
            <EmpresaDialog value={editing} onChange={setEditing} responsaveis={responsaveis} onSubmit={() => editing && saveMut.mutate(editing)} saving={saveMut.isPending} />
          </Dialog>
        }
      />

      <Tabs value={view} onValueChange={(v) => changeView(v as View)} className="mb-4">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          {VIEWS.map((v) => <TabsTrigger key={v.key} value={v.key}>{v.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      <Card className="p-3 mb-4">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-2">
          <div className="relative md:col-span-2">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Buscar empresa…" className="pl-8" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Select value={fStatus} onValueChange={setFStatus}>
            <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos os status</SelectItem>{STATUS_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fSegmento} onValueChange={setFSegmento}>
            <SelectTrigger><SelectValue placeholder="Segmento" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos os segmentos</SelectItem>{SEGMENTOS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fPrioridade} onValueChange={setFPrioridade}>
            <SelectTrigger><SelectValue placeholder="Prioridade" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas</SelectItem>{PRIORIDADE_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fResp} onValueChange={setFResp}>
            <SelectTrigger><SelectValue placeholder="Responsável" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos responsáveis</SelectItem>{responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </Card>

      <BulkActionBar
        count={selected.size}
        label="empresa"
        onClear={() => setSelected(new Set())}
        onDeleteConfirmed={() => bulkDelMut.mutate(Array.from(selected))}
      />

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8"><Checkbox checked={allPagedSelected} onCheckedChange={toggleAll} /></TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Segmento</TableHead>
              <TableHead>Commodity</TableHead>
              <TableHead>País/UF</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Prioridade</TableHead>
              <TableHead>Situação da abordagem</TableHead>
              <TableHead>Negócios</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead className="w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={11} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {isError && <TableRow><TableCell colSpan={11} className="text-center text-destructive py-8">Erro ao carregar empresas — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && filtered.length === 0 && <TableRow><TableCell colSpan={11} className="text-center text-muted-foreground py-8">Nenhuma empresa encontrada.</TableCell></TableRow>}
            {paged.map((e) => {
              const stats = contatosStats(contatosPorEmpresa[e.id] ?? []);
              return (
              <TableRow key={e.id}>
                <TableCell><Checkbox checked={selected.has(e.id)} onCheckedChange={() => toggleOne(e.id)} /></TableCell>
                <TableCell>
                  <Link to="/empresas/$id" params={{ id: e.id }} className="font-medium hover:underline hover:text-accent">{e.nome}</Link>
                  <div className="text-xs text-muted-foreground">
                    <Link
                      to="/contatos"
                      search={{ empresaId: e.id, view: "todos" }}
                      className="hover:underline hover:text-accent"
                      title="Ver contatos desta empresa"
                    >
                      {stats.total} contato{stats.total === 1 ? "" : "s"}
                    </Link>
                    {" · "}
                    <Link
                      to="/contatos"
                      search={{ empresaId: e.id, view: "conversa-ativa" }}
                      className="hover:underline hover:text-accent"
                      title="Ver contatos em conversa ativa desta empresa"
                    >
                      {stats.conversaAtiva} em conversa
                    </Link>
                  </div>
                  {e.linkedin && <a href={e.linkedin} target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">LinkedIn</a>}
                </TableCell>
                <TableCell className="text-sm">
                  <InlineSelect
                    value={e.segmento ?? ""}
                    placeholder="Selecionar"
                    options={SEGMENTOS.map((s) => ({ value: s, label: s }))}
                    onSave={(v) => fieldMut.mutate({ id: e.id, patch: { segmento: v } })}
                  />
                </TableCell>
                <TableCell className="text-sm">
                  <InlineSelect
                    value={e.commodity ?? ""}
                    placeholder="Selecionar"
                    options={COMMODITIES.map((s) => ({ value: s, label: s }))}
                    onSave={(v) => fieldMut.mutate({ id: e.id, patch: { commodity: v } })}
                  />
                </TableCell>
                <TableCell className="text-sm">
                  <InlineText
                    value={[e.pais, e.estado].filter(Boolean).join(" / ") || null}
                    placeholder="—"
                    onSave={(v) => {
                      const [pais, estado] = v.split("/").map((s) => s.trim());
                      fieldMut.mutate({ id: e.id, patch: { pais: pais || null, estado: estado || null } });
                    }}
                  />
                </TableCell>
                <TableCell>
                  <InlineBadgeSelect
                    value={e.status}
                    options={STATUS_EMPRESA}
                    renderBadge={(v) => <StatusBadge value={v} />}
                    onSave={(v) => fieldMut.mutate({ id: e.id, patch: { status: v } })}
                  />
                </TableCell>
                <TableCell>
                  <InlineBadgeSelect
                    value={e.prioridade}
                    options={PRIORIDADE_EMPRESA}
                    renderBadge={(v) => <PriorityBadge value={v} />}
                    onSave={(v) => fieldMut.mutate({ id: e.id, patch: { prioridade: v } })}
                  />
                </TableCell>
                <TableCell>
                  <span title="Situação calculada automaticamente a partir dos contatos e oportunidades vinculados — não é editável diretamente.">
                    <SituacaoBadge value={situacaoPorEmpresa[e.id] ?? "sem_contatos"} />
                  </span>
                </TableCell>
                <TableCell>
                  {(() => {
                    const situacaoNegocios = getSituacaoNegociosEmpresa(negociosPorEmpresa[e.id] ?? []);
                    if (situacaoNegocios.qtdNegocios === 0) {
                      return (
                        <Link
                          to="/negocios"
                          search={{ criarNovo: "sim", empresaId: e.id }}
                          className="text-xs text-muted-foreground hover:text-accent hover:underline"
                          title="Criar negócio para esta empresa"
                        >
                          Sem proposta
                        </Link>
                      );
                    }
                    return (
                      <Link to="/negocios" search={{ empresaId: e.id }} title="Ver negócios desta empresa">
                        <NegocioResumoBadge situacao={situacaoNegocios} />
                      </Link>
                    );
                  })()}
                </TableCell>
                <TableCell className="text-sm">
                  <InlineSelect
                    value={e.responsavel_id ?? "none"}
                    options={[{ value: "none", label: "—" }, ...responsaveis.map((r) => ({ value: r.id, label: r.nome }))]}
                    onSave={(v) => fieldMut.mutate({ id: e.id, patch: { responsavel_id: v === "none" ? null : v } })}
                  />
                </TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
                    <Button size="icon" variant="ghost" onClick={() => { setEditing(e); setOpenDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => setToDelete(e)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </div>
                </TableCell>
              </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <ListPagination page={safePage} totalPages={totalPages} totalItems={filtered.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </Card>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover empresa?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete ? `"${toDelete.nome}" será removida permanentemente. Contatos, interações, tarefas e oportunidades vinculados ficarão sem empresa associada.` : ""}
            </AlertDialogDescription>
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

function EmpresaDialog({
  value, onChange, responsaveis, onSubmit, saving,
}: {
  value: Partial<Empresa> | null;
  onChange: (v: Partial<Empresa> | null) => void;
  responsaveis: Responsavel[];
  onSubmit: () => void;
  saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Empresa, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{value.id ? "Editar empresa" : "Nova empresa"}</DialogTitle></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Label>Nome *</Label>
          <Input value={value.nome ?? ""} onChange={(e) => set("nome", e.target.value)} />
        </div>
        <div><Label>País</Label><Input value={value.pais ?? ""} onChange={(e) => set("pais", e.target.value)} /></div>
        <div><Label>Estado/UF</Label><Input value={value.estado ?? ""} onChange={(e) => set("estado", e.target.value)} /></div>
        <div>
          <Label>Segmento</Label>
          <Select value={value.segmento ?? ""} onValueChange={(v) => set("segmento", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{SEGMENTOS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Commodity</Label>
          <Select value={value.commodity ?? ""} onValueChange={(v) => set("commodity", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{COMMODITIES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Tipo de operação</Label><Input value={value.tipo_operacao ?? ""} onChange={(e) => set("tipo_operacao", e.target.value)} /></div>
        <div>
          <Label>Porte</Label>
          <Select value={value.porte ?? ""} onValueChange={(v) => set("porte", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{["Pequena","Média","Grande","Multinacional"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Website</Label><Input value={value.website ?? ""} onChange={(e) => set("website", e.target.value)} /></div>
        <div><Label>LinkedIn</Label><Input value={value.linkedin ?? ""} onChange={(e) => set("linkedin", e.target.value)} /></div>
        <div>
          <Label>Status</Label>
          <Select value={value.status ?? "Não iniciada"} onValueChange={(v) => set("status", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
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
          <Label>Responsável comercial</Label>
          <Select value={value.responsavel_id ?? "none"} onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem responsável</SelectItem>
              {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2">
          <Label>Observações</Label>
          <Textarea rows={3} value={value.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} />
        </div>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}
