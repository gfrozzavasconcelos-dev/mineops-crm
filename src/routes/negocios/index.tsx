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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusBadge } from "@/components/StatusBadge";
import { ListPagination } from "@/components/ListPagination";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search, X } from "lucide-react";
import { STATUS_NEGOCIO, TIPO_VENDA, PERIODO_CONTRATADO, MOEDAS } from "@/lib/crm/constants";
import { formatDateBR, formatMoeda } from "@/lib/crm/format";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  NEGOCIO_VIEWS, type NegocioView, isNegocioView, matchesNegocioView,
  STATUS_NEGOCIO_PROPOSTA_ENVIADA, STATUS_NEGOCIO_EM_NEGOCIACAO, STATUS_NEGOCIO_EM_ABERTO,
} from "@/lib/crm/negocios";

type NegociosSearch = {
  view?: NegocioView; empresaId?: string; status?: string; responsavel?: string;
  tipoVenda?: string; criarNovo?: string;
};

export const Route = createFileRoute("/negocios/")({
  component: NegociosPage,
  validateSearch: (search: Record<string, unknown>): NegociosSearch => ({
    view: isNegocioView(search.view as string) ? (search.view as NegocioView) : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    status: typeof search.status === "string" ? search.status : undefined,
    responsavel: typeof search.responsavel === "string" ? search.responsavel : undefined,
    tipoVenda: typeof search.tipoVenda === "string" ? search.tipoVenda : undefined,
    // Valor "sim" (em vez de "1"/true) de propósito: o parser de query string do
    // TanStack Router faz JSON.parse dos valores, então "1"/"true" viram number/boolean
    // e disparam um redirect de canonicalização — uma palavra não numérica evita isso.
    criarNovo: search.criarNovo === "sim" ? "sim" : undefined,
  }),
});

const PAGE_SIZE = 20;

type Negocio = {
  id: string; nome: string; empresa_id: string | null; responsavel_id: string | null;
  status: string; produto: string; tipo_venda: string | null;
  quantidade_licencas: number | null; tipo_licenca: string | null;
  periodo_contratado: string | null; duracao_meses: number | null;
  valor_licenca: number | null; valor_total: number | null; moeda: string;
  inclui_suporte: boolean; inclui_treinamento: boolean; inclui_consultoria: boolean;
  data_envio_proposta: string | null; data_prevista_fechamento: string | null;
  proximo_followup: string | null; probabilidade: number | null;
  observacoes: string | null; link_proposta: string | null; motivo_perda: string | null;
};
type NegocioForm = Partial<Negocio> & { contatoIds?: string[] };
type Empresa = { id: string; nome: string };
type Contato = { id: string; nome: string; empresa_id: string | null };
type Responsavel = { id: string; nome: string };
type NegocioContato = { negocio_id: string; contato_id: string };

const EMPTY: NegocioForm = {
  nome: "", status: "Proposta em preparação", produto: "SIMUL8", moeda: "BRL",
  probabilidade: 20, inclui_suporte: false, inclui_treinamento: false, inclui_consultoria: false,
  contatoIds: [],
};

function NegociosPage() {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const [busca, setBusca] = useState("");
  const [fEmpresa, setFEmpresa] = useState(search.empresaId ?? "all");
  const [fResp, setFResp] = useState(search.responsavel ?? "all");
  const [fStatus, setFStatus] = useState(search.status ?? "all");
  const [fTipoVenda, setFTipoVenda] = useState(search.tipoVenda ?? "all");
  const [view, setView] = useState<NegocioView>(search.view ?? "todos");
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<NegocioForm | null>(null);
  const [toDelete, setToDelete] = useState<Negocio | null>(null);
  const [page, setPage] = useState(1);

  // Reage a navegações que alterem a URL (cards clicados, links vindos de /empresas) —
  // não reescreve a URL a cada mudança manual de filtro, então os selects funcionam
  // como filtros locais combinados com o que veio pela URL (Escopo 9/11).
  useEffect(() => {
    setView(search.view ?? "todos");
    setFEmpresa(search.empresaId ?? "all");
    setFStatus(search.status ?? "all");
    setFResp(search.responsavel ?? "all");
    setFTipoVenda(search.tipoVenda ?? "all");
    setPage(1);
  }, [search.view, search.empresaId, search.status, search.responsavel, search.tipoVenda]);

  const { data: negocios = [], isLoading, isError } = useQuery({
    queryKey: ["negocios"],
    queryFn: async () => {
      const { data, error } = await supabase.from("negocios").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data as Negocio[];
    },
  });
  const { data: negocioContatos = [] } = useQuery({
    queryKey: ["negocios-contatos"],
    queryFn: async () => {
      const { data, error } = await supabase.from("negocios_contatos").select("negocio_id,contato_id");
      if (error) throw error;
      return data as NegocioContato[];
    },
  });
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: contatos = [] } = useQuery({
    queryKey: ["contatos-min-empresa"],
    // fetchAllRows pagina em lotes de 1000 — select direto sem range ficaria
    // truncado no limite padrão do PostgREST (a base já tem quase 3000 contatos).
    queryFn: async () => {
      const rows = await fetchAllRows<Contato>("contatos", "id,nome,empresa_id");
      return rows.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });

  const empresaMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const contatoMap = useMemo(() => Object.fromEntries(contatos.map((c) => [c.id, c.nome])), [contatos]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);
  const contatosPorNegocio = useMemo(() => {
    const map: Record<string, string[]> = {};
    negocioContatos.forEach((nc) => {
      if (!map[nc.negocio_id]) map[nc.negocio_id] = [];
      map[nc.negocio_id].push(nc.contato_id);
    });
    return map;
  }, [negocioContatos]);

  // Abre o dialog de criação já com a empresa pré-selecionada quando acessado via
  // /negocios?criarNovo=sim&empresaId=<id> (link "Novo negócio" a partir da página da empresa).
  useEffect(() => {
    if (search.criarNovo === "sim") {
      setEditing({ ...EMPTY, empresa_id: search.empresaId });
      setOpenDlg(true);
    }
  }, [search.criarNovo]);

  // Filtros manuais (busca, empresa, responsável, status, tipo de venda) — combinam com
  // a `view` dos cards, mas não fazem parte dela (Escopo 10/11).
  const baseFiltered = useMemo(() => negocios.filter((n) => {
    if (busca && !n.nome.toLowerCase().includes(busca.toLowerCase())) return false;
    if (fEmpresa !== "all" && n.empresa_id !== fEmpresa) return false;
    if (fResp !== "all" && n.responsavel_id !== fResp) return false;
    if (fStatus !== "all" && n.status !== fStatus) return false;
    if (fTipoVenda !== "all" && n.tipo_venda !== fTipoVenda) return false;
    return true;
  }), [negocios, busca, fEmpresa, fResp, fStatus, fTipoVenda]);

  const filtered = useMemo(
    () => baseFiltered.filter((n) => matchesNegocioView(n, view)),
    [baseFiltered, view],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(() => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), [filtered, safePage]);

  // Cards refletem a base filtrada pelos filtros manuais, exceto a própria `view` sendo
  // clicada — assim os contadores batem com "e se eu clicar neste card agora".
  const stats = useMemo(() => {
    const sum = (arr: Negocio[]) => arr.reduce((s, n) => s + Number(n.valor_total ?? 0), 0);
    const enviadas = baseFiltered.filter((n) => (STATUS_NEGOCIO_PROPOSTA_ENVIADA as readonly string[]).includes(n.status));
    const emNegociacao = baseFiltered.filter((n) => (STATUS_NEGOCIO_EM_NEGOCIACAO as readonly string[]).includes(n.status));
    const ganhos = baseFiltered.filter((n) => n.status === "Ganha");
    const perdidos = baseFiltered.filter((n) => n.status === "Perdida");
    const abertos = baseFiltered.filter((n) => (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(n.status));
    const valorPonderado = abertos.reduce((s, n) => s + Number(n.valor_total ?? 0) * (Number(n.probabilidade ?? 0) / 100), 0);
    return {
      enviadas: { count: enviadas.length, valor: sum(enviadas) },
      emNegociacao: { count: emNegociacao.length, valor: sum(emNegociacao) },
      ganhos: { count: ganhos.length, valor: sum(ganhos) },
      perdidos: { count: perdidos.length, valor: sum(perdidos) },
      valorAberto: sum(abertos),
      valorPonderado,
    };
  }, [baseFiltered]);

  const temFiltroAtivo = view !== "todos" || !!search.empresaId;
  const limparFiltros = () => {
    setBusca("");
    navigate({ search: {} });
  };

  const saveMut = useMutation({
    mutationFn: async (payload: NegocioForm) => {
      if (!payload.nome?.trim()) throw new Error("Nome do negócio é obrigatório");
      const { contatoIds, ...rest } = payload;
      const clean = { ...rest, nome: rest.nome!.trim() };
      let negocioId = payload.id;
      if (negocioId) {
        const { error } = await supabase.from("negocios").update(clean as never).eq("id", negocioId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("negocios").insert(clean as never).select("id").single();
        if (error) throw error;
        negocioId = (data as { id: string }).id;
      }
      await supabase.from("negocios_contatos").delete().eq("negocio_id", negocioId);
      if (contatoIds && contatoIds.length > 0) {
        const rows = contatoIds.map((contato_id) => ({ negocio_id: negocioId, contato_id }));
        const { error } = await supabase.from("negocios_contatos").insert(rows as never);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["negocios"] });
      qc.invalidateQueries({ queryKey: ["negocios-contatos"] });
      toast.success("Negócio salvo");
      setOpenDlg(false); setEditing(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("negocios").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["negocios"] }); toast.success("Negócio removido"); },
    onError: (e: Error) => toast.error(e.message),
  });

  function openEdit(n: Negocio) {
    setEditing({ ...n, contatoIds: contatosPorNegocio[n.id] ?? [] });
    setOpenDlg(true);
  }

  return (
    <PageShell>
      <PageHeader
        title="Negócios"
        description={
          isLoading
            ? "Carregando negócios…"
            : isError
              ? "Erro ao carregar negócios — tente atualizar a página."
              : `${negocios.length} negócios · ${filtered.length} exibidos`
        }
        actions={
          <Dialog open={openDlg} onOpenChange={(o) => { setOpenDlg(o); if (!o) setEditing(null); }}>
            <DialogTrigger asChild>
              <Button onClick={() => setEditing({ ...EMPTY })}><Plus className="h-4 w-4 mr-1" /> Novo negócio</Button>
            </DialogTrigger>
            <NegocioDialog
              value={editing}
              onChange={setEditing}
              empresas={empresas}
              contatos={contatos}
              responsaveis={responsaveis}
              onSubmit={() => editing && saveMut.mutate(editing)}
              saving={saveMut.isPending}
            />
          </Dialog>
        }
      />

      {temFiltroAtivo && (
        <div className="flex items-center gap-2 text-sm mb-4 text-muted-foreground">
          <span>
            Filtro:{" "}
            <span className="font-medium text-foreground">
              {[
                view !== "todos" ? NEGOCIO_VIEWS.find((v) => v.key === view)?.label : null,
                search.empresaId ? `Empresa: ${empresaMap[search.empresaId] ?? "—"}` : null,
              ].filter(Boolean).join(" · ")}
            </span>
          </span>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={limparFiltros}>
            <X className="h-3 w-3 mr-1" /> Limpar filtros
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        <Indicator label="Propostas enviadas" value={stats.enviadas.count} hint={formatMoeda(stats.enviadas.valor)} view="propostas-enviadas" currentView={view} />
        <Indicator label="Em negociação" value={stats.emNegociacao.count} hint={formatMoeda(stats.emNegociacao.valor)} view="em-negociacao" currentView={view} />
        <Indicator label="Ganhos" value={stats.ganhos.count} hint={formatMoeda(stats.ganhos.valor)} tone="success" view="ganhos" currentView={view} />
        <Indicator label="Perdidos" value={stats.perdidos.count} hint={formatMoeda(stats.perdidos.valor)} tone="destructive" view="perdidos" currentView={view} />
        <Indicator label="Valor em aberto" value={formatMoeda(stats.valorAberto)} view="valor-em-aberto" currentView={view} />
        <Indicator label="Valor ponderado" value={formatMoeda(stats.valorPonderado)} view="valor-ponderado" currentView={view} />
      </div>

      <Card className="p-3 mb-4">
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-2">
          <div className="relative lg:col-span-1">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Buscar negócio…" className="pl-8" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Select value={fEmpresa} onValueChange={setFEmpresa}>
            <SelectTrigger><SelectValue placeholder="Empresa" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas empresas</SelectItem>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fStatus} onValueChange={setFStatus}>
            <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos status</SelectItem>{STATUS_NEGOCIO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fTipoVenda} onValueChange={setFTipoVenda}>
            <SelectTrigger><SelectValue placeholder="Tipo de venda" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos tipos</SelectItem>{TIPO_VENDA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fResp} onValueChange={setFResp}>
            <SelectTrigger><SelectValue placeholder="Responsável" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos responsáveis</SelectItem>{responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Negócio</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Contatos envolvidos</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Valor</TableHead>
              <TableHead>Licenças</TableHead>
              <TableHead>Tempo de uso</TableHead>
              <TableHead>Envio</TableHead>
              <TableHead>Próx. follow-up</TableHead>
              <TableHead>Prob.</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead className="w-20"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={12} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {isError && <TableRow><TableCell colSpan={12} className="text-center text-destructive py-8">Erro ao carregar negócios — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && filtered.length === 0 && <TableRow><TableCell colSpan={12} className="text-center text-muted-foreground py-8">Nenhum negócio encontrado.</TableCell></TableRow>}
            {paged.map((n) => {
              const vencido = n.proximo_followup && new Date(n.proximo_followup) < new Date();
              const contatoIds = contatosPorNegocio[n.id] ?? [];
              return (
                <TableRow key={n.id}>
                  <TableCell>
                    <Link to="/negocios/$id" params={{ id: n.id }} className="font-medium hover:underline hover:text-accent">{n.nome}</Link>
                    {n.tipo_venda && <div className="text-xs text-muted-foreground">{n.tipo_venda}</div>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {n.empresa_id && empresaMap[n.empresa_id]
                      ? <Link to="/empresas/$id" params={{ id: n.empresa_id }} className="hover:underline hover:text-accent">{empresaMap[n.empresa_id]}</Link>
                      : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {contatoIds.length === 0
                      ? <span className="text-muted-foreground">—</span>
                      : contatoIds.map((cid, i) => (
                          <span key={cid}>
                            {i > 0 && ", "}
                            <Link to="/contatos/$id" params={{ id: cid }} className="hover:underline hover:text-accent">{contatoMap[cid] ?? "—"}</Link>
                          </span>
                        ))}
                  </TableCell>
                  <TableCell><StatusBadge value={n.status} /></TableCell>
                  <TableCell className="text-sm">{formatMoeda(n.valor_total, n.moeda)}</TableCell>
                  <TableCell className="text-sm">{n.quantidade_licencas ?? "—"}{n.tipo_licenca ? ` · ${n.tipo_licenca}` : ""}</TableCell>
                  <TableCell className="text-sm">{n.duracao_meses ? `${n.duracao_meses} meses` : "—"}{n.periodo_contratado ? ` · ${n.periodo_contratado}` : ""}</TableCell>
                  <TableCell className="text-sm">{formatDateBR(n.data_envio_proposta)}</TableCell>
                  <TableCell className={`text-sm ${vencido ? "text-destructive font-medium" : ""}`}>{formatDateBR(n.proximo_followup)}</TableCell>
                  <TableCell className="text-sm">{n.probabilidade != null ? `${n.probabilidade}%` : "—"}</TableCell>
                  <TableCell className="text-sm">{respMap[n.responsavel_id ?? ""] ?? "—"}</TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button size="icon" variant="ghost" onClick={() => openEdit(n)}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => setToDelete(n)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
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
            <AlertDialogTitle>Remover negócio?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete ? `"${toDelete.nome}" será removido permanentemente.` : ""}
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

function Indicator({ label, value, hint, tone, view, currentView }: {
  label: string; value: number | string; hint?: string; tone?: "success" | "destructive";
  view?: NegocioView; currentView?: NegocioView;
}) {
  const toneClass = tone === "success" ? "text-success" : tone === "destructive" ? "text-destructive" : "text-primary";
  const ativo = !!view && view === currentView;
  const card = (
    <Card className={view ? `transition-colors hover:border-accent hover:shadow-sm cursor-pointer h-full ${ativo ? "border-accent ring-1 ring-accent/40" : ""}` : "h-full"}>
      <CardContent className="p-4">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`text-xl font-semibold mt-1 ${toneClass}`}>{value}</div>
        {hint && <div className="text-xs text-muted-foreground mt-0.5">{hint}</div>}
      </CardContent>
    </Card>
  );
  if (!view) return card;
  return (
    <Link
      to="/negocios"
      search={(prev) => ({ ...prev, view: ativo ? undefined : view })}
      className="block"
      title={ativo ? "Clique para remover o filtro" : "Clique para filtrar"}
    >
      {card}
    </Link>
  );
}

function NegocioDialog({
  value, onChange, empresas, contatos, responsaveis, onSubmit, saving,
}: {
  value: NegocioForm | null;
  onChange: (v: NegocioForm | null) => void;
  empresas: Empresa[];
  contatos: Contato[];
  responsaveis: Responsavel[];
  onSubmit: () => void;
  saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof NegocioForm, v: unknown) => onChange({ ...value, [k]: v });
  const contatosDaEmpresa = value.empresa_id ? contatos.filter((c) => c.empresa_id === value.empresa_id) : contatos;
  const contatoIds = value.contatoIds ?? [];
  const toggleContato = (id: string) => {
    const next = contatoIds.includes(id) ? contatoIds.filter((c) => c !== id) : [...contatoIds, id];
    set("contatoIds", next);
  };

  return (
    <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{value.id ? "Editar negócio" : "Novo negócio"}</DialogTitle></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Label>Nome do negócio *</Label><Input value={value.nome ?? ""} onChange={(e) => set("nome", e.target.value)} /></div>
        <div>
          <Label>Empresa</Label>
          <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Status</Label>
          <Select value={value.status ?? "Proposta em preparação"} onValueChange={(v) => set("status", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_NEGOCIO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="col-span-2">
          <Label>Contatos envolvidos</Label>
          <div className="border rounded-md p-2 max-h-32 overflow-y-auto space-y-1">
            {contatosDaEmpresa.length === 0 && <div className="text-xs text-muted-foreground">Nenhum contato disponível.</div>}
            {contatosDaEmpresa.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={contatoIds.includes(c.id)} onCheckedChange={() => toggleContato(c.id)} />
                {c.nome}
              </label>
            ))}
          </div>
        </div>
        <div>
          <Label>Tipo de venda</Label>
          <Select value={value.tipo_venda ?? ""} onValueChange={(v) => set("tipo_venda", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{TIPO_VENDA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Tipo de licença/plano</Label><Input value={value.tipo_licenca ?? ""} onChange={(e) => set("tipo_licenca", e.target.value)} /></div>
        <div><Label>Quantidade de licenças</Label><Input type="number" min={0} value={value.quantidade_licencas ?? ""} onChange={(e) => set("quantidade_licencas", e.target.value ? Number(e.target.value) : null)} /></div>
        <div className="flex gap-2">
          <div className="flex-1">
            <Label>Período contratado</Label>
            <Select value={value.periodo_contratado ?? ""} onValueChange={(v) => set("periodo_contratado", v)}>
              <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
              <SelectContent>{PERIODO_CONTRATADO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="w-28">
            <Label>Duração (meses)</Label>
            <Input type="number" min={0} value={value.duracao_meses ?? ""} onChange={(e) => set("duracao_meses", e.target.value ? Number(e.target.value) : null)} />
          </div>
        </div>
        <div><Label>Valor por licença</Label><Input type="number" min={0} value={value.valor_licenca ?? ""} onChange={(e) => set("valor_licenca", e.target.value ? Number(e.target.value) : null)} /></div>
        <div className="flex gap-2">
          <div className="flex-1">
            <Label>Valor total da proposta</Label>
            <Input type="number" min={0} value={value.valor_total ?? ""} onChange={(e) => set("valor_total", e.target.value ? Number(e.target.value) : null)} />
          </div>
          <div className="w-24">
            <Label>Moeda</Label>
            <Select value={value.moeda ?? "BRL"} onValueChange={(v) => set("moeda", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{MOEDAS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <div><Label>Probabilidade de fechamento (%)</Label><Input type="number" min={0} max={100} value={value.probabilidade ?? ""} onChange={(e) => set("probabilidade", e.target.value ? Number(e.target.value) : null)} /></div>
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
        <div><Label>Data de envio da proposta</Label><Input type="date" value={value.data_envio_proposta ?? ""} onChange={(e) => set("data_envio_proposta", e.target.value || null)} /></div>
        <div><Label>Previsão de fechamento</Label><Input type="date" value={value.data_prevista_fechamento ?? ""} onChange={(e) => set("data_prevista_fechamento", e.target.value || null)} /></div>
        <div><Label>Próximo follow-up</Label><Input type="date" value={value.proximo_followup ?? ""} onChange={(e) => set("proximo_followup", e.target.value || null)} /></div>
        <div><Label>Link da proposta</Label><Input value={value.link_proposta ?? ""} onChange={(e) => set("link_proposta", e.target.value)} placeholder="https://…" /></div>
        <div className="col-span-2 flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={!!value.inclui_suporte} onCheckedChange={(c) => set("inclui_suporte", !!c)} /> Inclui suporte
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={!!value.inclui_treinamento} onCheckedChange={(c) => set("inclui_treinamento", !!c)} /> Inclui treinamento
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={!!value.inclui_consultoria} onCheckedChange={(c) => set("inclui_consultoria", !!c)} /> Inclui consultoria/modelagem
          </label>
        </div>
        {value.status === "Perdida" && (
          <div className="col-span-2"><Label>Motivo da perda</Label><Input value={value.motivo_perda ?? ""} onChange={(e) => set("motivo_perda", e.target.value)} /></div>
        )}
        <div className="col-span-2"><Label>Observações</Label><Textarea rows={3} value={value.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} /></div>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}
