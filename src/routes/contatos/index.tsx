import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { InlineText, InlineSelect, InlineBadgeSelect, InlineMultiSelect } from "@/components/InlineEdit";
import { ListPagination } from "@/components/ListPagination";
import { BulkActionBar } from "@/components/BulkActionBar";
import { ActivityBadge } from "@/components/ActivityBadge";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search, Copy, AlertTriangle, X, MessageSquare, ExternalLink } from "lucide-react";
import {
  AREAS, SENIORIDADES, PRIORIDADE_CONTATO, STATUS_CONTATO, CANAIS_CONVERSA,
} from "@/lib/crm/constants";
import { classificarAreaContato, classificarSenioridadeContato } from "@/lib/crm/classify";
import { STATUS_CONVERSA_ATIVA, STATUS_ENCERRADO } from "@/lib/crm/situacao";
import { gerarMensagensSugeridasContato } from "@/lib/crm/mensagens";
import {
  STATUS_SEM_ATIVIDADE, hojeISO, aplicarRegraFollowupPorStatus, getTipoAtividadeContato,
  getDescricaoAtividadeContato, diasDeAtraso, getProximoContatoParaAbordagem,
  isFollowupVencido, isFollowupHoje,
} from "@/lib/crm/atividades";
import { ContatoDialog } from "./ContatoDialog";

export const Route = createFileRoute("/contatos/")({
  component: ContatosPage,
  validateSearch: (search: Record<string, unknown>): { status?: string; prioridade?: string; empresaId?: string; view?: string } => ({
    status: typeof search.status === "string" ? search.status : undefined,
    prioridade: typeof search.prioridade === "string" ? search.prioridade : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    view: typeof search.view === "string" ? search.view : undefined,
  }),
});

const PAGE_SIZE_OPTIONS = [25, 50, 100];
const DEFAULT_PAGE_SIZE = 50;

type View =
  | "todos" | "atividades-hoje" | "prioridade-alta" | "alta-prioridade-sem-abordagem" | "nao-abordados" | "convite-enviado" | "abordados"
  | "conversa-ativa" | "oportunidade-criada" | "reuniao-agendada" | "apresentacao-enviada"
  | "followup-necessario" | "encerrados" | "sem-interesse";

const VIEWS: { key: View; label: string }[] = [
  { key: "todos", label: "Geral" },
  { key: "atividades-hoje", label: "Atividades de hoje" },
  { key: "prioridade-alta", label: "Alta prioridade" },
  { key: "alta-prioridade-sem-abordagem", label: "Alta prioridade sem abordagem" },
  { key: "nao-abordados", label: "Não abordados" },
  { key: "convite-enviado", label: "Convite enviado" },
  { key: "abordados", label: "Abordados" },
  { key: "conversa-ativa", label: "Em conversa ativa" },
  { key: "oportunidade-criada", label: "Oportunidade criada" },
  { key: "reuniao-agendada", label: "Reunião agendada" },
  { key: "apresentacao-enviada", label: "Apresentação enviada" },
  { key: "followup-necessario", label: "Follow-up necessário" },
  { key: "encerrados", label: "Encerrados" },
  { key: "sem-interesse", label: "Sem interesse" },
];
const VIEW_KEYS: string[] = VIEWS.map((v) => v.key);

export type Contato = {
  id: string; nome: string; empresa_id: string | null; cargo: string;
  area: string | null; senioridade: string | null; linkedin: string | null;
  email: string | null; telefone: string | null; pais: string | null;
  idioma: string | null; prioridade: string; status: string;
  canal_principal: string | null; data_primeira_abordagem: string | null;
  data_ultima_interacao: string | null; proximo_followup: string | null;
  responsavel_id: string | null; observacoes: string | null;
  tags: string[] | null; fonte: string | null; canais_conversa: string[] | null;
};
export type Empresa = { id: string; nome: string };
export type Responsavel = { id: string; nome: string; ativo?: boolean };

const EMPTY: Partial<Contato> = {
  nome: "", cargo: "", status: "Não abordado", prioridade: "Média", pais: "Brasil", idioma: "Português",
};

/** Remove vírgulas/parênteses (delimitadores do filtro or() do PostgREST) do texto livre de busca. */
function sanitizeSearchText(v: string): string {
  return v.replace(/[,()]/g, " ").trim();
}
/** Escapa os curingas do ILIKE (%, _) para que a busca trate o texto como literal. */
function escapeIlike(v: string): string {
  return v.replace(/[%_]/g, "\\$&");
}

function ContatosPage() {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const [busca, setBusca] = useState("");
  const [buscaDebounced, setBuscaDebounced] = useState("");
  const [fEmpresa, setFEmpresa] = useState(() => search.empresaId ?? "all");
  const [fStatus, setFStatus] = useState("all");
  const [fPrio, setFPrio] = useState("all");
  const [fArea, setFArea] = useState("all");
  const [fSen, setFSen] = useState("all");
  const [fResp, setFResp] = useState("all");
  const [fCanal, setFCanal] = useState("all");
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Contato> | null>(null);
  const [toDelete, setToDelete] = useState<Contato | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [view, setView] = useState<View>(() => (search.view && VIEW_KEYS.includes(search.view) ? (search.view as View) : "todos"));

  useEffect(() => {
    const next: View = search.view && VIEW_KEYS.includes(search.view) ? (search.view as View) : "todos";
    setView((prev) => (prev === next ? prev : next));
  }, [search.view]);

  // Busca com debounce: evita 1 requisição ao Supabase por tecla digitada.
  useEffect(() => {
    const t = setTimeout(() => setBuscaDebounced(busca), 300);
    return () => clearTimeout(t);
  }, [busca]);

  // Qualquer alteração de filtro/aba volta para a página 1.
  useEffect(() => {
    setPage(1);
  }, [buscaDebounced, fEmpresa, fStatus, fPrio, fArea, fSen, fResp, fCanal, view, search.status, search.prioridade]);

  const { data: empresas = [] } = useQuery({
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

  const empresaMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);
  const urlStatusList = useMemo(
    () => (search.status ? search.status.split(",").map((s) => s.trim()) : null),
    [search.status],
  );
  const buscaSan = useMemo(() => sanitizeSearchText(buscaDebounced), [buscaDebounced]);
  // Empresas cujo nome bate com a busca — usado para incluir contatos pela empresa no filtro server-side.
  const empresaIdsDaBusca = useMemo(() => {
    if (!buscaSan) return [];
    const q = buscaSan.toLowerCase();
    return empresas.filter((e) => e.nome.toLowerCase().includes(q)).map((e) => e.id);
  }, [buscaSan, empresas]);

  const queryFiltros = {
    page, pageSize, buscaSan, empresaIdsDaBusca, fEmpresa, fStatus, fPrio, fArea, fSen, fResp, fCanal, view,
    urlStatusList, searchPrioridade: search.prioridade ?? null,
  };

  const { data: contatosResult, isLoading, isError } = useQuery({
    queryKey: ["contatos", "page", queryFiltros],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = supabase.from("contatos").select("*", { count: "exact" });

      if (buscaSan) {
        const pattern = `%${escapeIlike(buscaSan)}%`;
        const orParts = [`nome.ilike.${pattern}`, `cargo.ilike.${pattern}`, `email.ilike.${pattern}`];
        if (empresaIdsDaBusca.length > 0) orParts.push(`empresa_id.in.(${empresaIdsDaBusca.join(",")})`);
        q = q.or(orParts.join(","));
      }
      if (fEmpresa !== "all") q = q.eq("empresa_id", fEmpresa);
      if (fStatus !== "all") q = q.eq("status", fStatus);
      if (fPrio !== "all") q = q.eq("prioridade", fPrio);
      if (fArea !== "all") q = q.eq("area", fArea);
      if (fSen !== "all") q = q.eq("senioridade", fSen);
      if (fResp !== "all") q = q.eq("responsavel_id", fResp);
      if (urlStatusList) q = q.in("status", urlStatusList);
      if (search.prioridade) q = q.eq("prioridade", search.prioridade);

      if (fCanal !== "all") q = q.contains("canais_conversa", [fCanal]);

      switch (view) {
        // View legada (hoje + atrasada combinadas) — mantida só como atalho secundário
        // dentro de Contatos. A régua oficial para separar hoje/atrasada mora em
        // /atividades (isAtividadeHoje/isAtividadeAtrasada, atividades.ts).
        case "atividades-hoje":
          q = q.not("proximo_followup", "is", null).lte("proximo_followup", hojeISO())
            .not("status", "in", `(${STATUS_SEM_ATIVIDADE.map((s) => `"${s}"`).join(",")})`);
          break;
        case "prioridade-alta": q = q.eq("prioridade", "Alta"); break;
        case "alta-prioridade-sem-abordagem": q = q.eq("prioridade", "Alta").eq("status", "Não abordado"); break;
        case "nao-abordados": q = q.eq("status", "Não abordado"); break;
        case "convite-enviado": q = q.eq("status", "Convite enviado"); break;
        case "abordados": q = q.neq("status", "Não abordado"); break;
        case "conversa-ativa": q = q.in("status", STATUS_CONVERSA_ATIVA); break;
        case "oportunidade-criada": q = q.eq("status", "Oportunidade criada"); break;
        case "reuniao-agendada": q = q.eq("status", "Reunião agendada"); break;
        case "apresentacao-enviada": q = q.eq("status", "Apresentação enviada"); break;
        case "followup-necessario": q = q.eq("status", "Follow-up necessário"); break;
        case "encerrados": q = q.in("status", STATUS_ENCERRADO); break;
        case "sem-interesse": q = q.eq("status", "Sem interesse"); break;
      }

      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      // Em "Atividades de hoje", mostra os follow-ups mais atrasados primeiro.
      if (view === "atividades-hoje") q = q.order("proximo_followup").order("nome");
      else q = q.order("nome").order("id");
      const { data, error, count } = await q.range(from, to);
      if (error) throw error;
      return { rows: data as Contato[], count: count ?? 0 };
    },
  });

  // useMemo em vez de "?? []" direto — sem isso, cada render cria um array novo
  // (mesmo com os mesmos dados), invalidando o useMemo de pagedIds abaixo a cada
  // renderização em vez de só quando contatosResult realmente muda.
  const contatosPage = useMemo(() => contatosResult?.rows ?? [], [contatosResult]);
  const totalCount = contatosResult?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Corrige a página se um filtro reduziu o total abaixo da página atual.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [totalPages, page]);

  // "Próximo contato sugerido" (item 7): só busca contatos "Não abordado" das empresas
  // que aparecem na página atual de "Atividades de hoje" — nunca a base inteira.
  const empresaIdsPagina = useMemo(
    () => Array.from(new Set(contatosPage.map((c) => c.empresa_id).filter((id): id is string => !!id))),
    [contatosPage],
  );
  const { data: naoAbordadosPorEmpresa = {} } = useQuery({
    queryKey: ["contatos-nao-abordados-por-empresa", empresaIdsPagina],
    enabled: view === "atividades-hoje" && empresaIdsPagina.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome,empresa_id,status,prioridade,senioridade,area,linkedin,cargo")
        .eq("status", "Não abordado")
        .in("empresa_id", empresaIdsPagina);
      if (error) throw error;
      const porEmpresa: Record<string, typeof data> = {};
      for (const c of data ?? []) {
        const key = c.empresa_id as string;
        (porEmpresa[key] ??= []).push(c);
      }
      return porEmpresa;
    },
  });

  const { data: semEmpresaCount = 0 } = useQuery({
    queryKey: ["contatos-sem-empresa-count"],
    queryFn: async () => {
      const { count, error } = await supabase.from("contatos").select("id", { count: "exact", head: true }).is("empresa_id", null);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const { data: atividadeVencidaCount = 0 } = useQuery({
    queryKey: ["contatos-atividade-vencida-count"],
    queryFn: async () => {
      // Mesma régua de getAtividadesVencidas() (atividades.ts): proximo_followup
      // no passado, excluindo status sem atividade prevista (Sem interesse, Sem
      // fit, Perdido, Cliente) — bate com a aba "Vencidas" da central de atividades.
      const { count, error } = await supabase
        .from("contatos")
        .select("id", { count: "exact", head: true })
        .not("proximo_followup", "is", null)
        .lt("proximo_followup", hojeISO())
        .not("status", "in", `(${STATUS_SEM_ATIVIDADE.map((s) => `"${s}"`).join(",")})`);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const pagedIds = useMemo(() => contatosPage.map((c) => c.id), [contatosPage]);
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
    mutationFn: async (payload: Partial<Contato>) => {
      if (!payload.nome?.trim()) throw new Error("Nome é obrigatório");
      if (!payload.cargo?.trim()) throw new Error("Cargo é obrigatório");
      if (!payload.empresa_id) throw new Error("Empresa é obrigatória");
      const area = payload.area?.trim()
        || classificarAreaContato({ cargo: payload.cargo, senioridade: payload.senioridade });
      const senioridade = payload.senioridade?.trim()
        || classificarSenioridadeContato({ cargo: payload.cargo, areaOriginal: area, observacoes: payload.observacoes });
      const clean = { ...payload, nome: payload.nome.trim(), cargo: payload.cargo.trim(), area, senioridade };
      if (payload.id) {
        const { error } = await supabase.from("contatos").update(clean as never).eq("id", payload.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("contatos").insert(clean as never);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["contatos-sem-empresa-count"] });
      qc.invalidateQueries({ queryKey: ["contatos-atividade-vencida-count"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Contato salvo");
      setOpenDlg(false); setEditing(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const fieldMut = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Contato> }) => {
      const { error } = await supabase.from("contatos").update(patch as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["contatos-sem-empresa-count"] });
      qc.invalidateQueries({ queryKey: ["contatos-atividade-vencida-count"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Salvo");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("contatos").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["contatos-sem-empresa-count"] });
      qc.invalidateQueries({ queryKey: ["contatos-atividade-vencida-count"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Contato removido");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("contatos").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["contatos-sem-empresa-count"] });
      qc.invalidateQueries({ queryKey: ["contatos-atividade-vencida-count"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Contatos removidos");
      setSelected(new Set());
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const isAtividadesView = view === "atividades-hoje";
  const colSpanTabela = isAtividadesView ? 11 : 9;

  function copyList() {
    const rows = contatosPage.map((c) => {
      const emp = empresaMap[c.empresa_id ?? ""] ?? "";
      return `${emp} | ${c.nome} | ${c.cargo} | ${c.linkedin ?? ""} | ${c.status} | ${c.prioridade}`;
    });
    const text = ["Empresa | Nome | Cargo | LinkedIn | Status | Prioridade", ...rows].join("\n");
    navigator.clipboard.writeText(text);
    toast.success(`${contatosPage.length} contatos copiados (página atual)`);
  }

  return (
    <PageShell>
      <PageHeader
        title={view === "alta-prioridade-sem-abordagem" ? "Contatos de alta prioridade sem abordagem" : "Contatos"}
        description={
          isLoading
            ? "Carregando contatos…"
            : isError
              ? "Erro ao carregar contatos — tente atualizar a página."
              : view === "alta-prioridade-sem-abordagem"
                ? "Funcionários prioritários que ainda não receberam primeira abordagem."
                : `${totalCount.toLocaleString("pt-BR")} contatos · ${contatosPage.length} exibidos`
        }
        actions={
          <>
            <Button variant="outline" onClick={copyList} title="Copia apenas os contatos da página atual">
              <Copy className="h-4 w-4 mr-1" /> Copiar página atual
            </Button>
            <Dialog open={openDlg} onOpenChange={(o) => { setOpenDlg(o); if (!o) setEditing(null); }}>
              <DialogTrigger asChild>
                <Button onClick={() => setEditing({ ...EMPTY })}><Plus className="h-4 w-4 mr-1" /> Novo contato</Button>
              </DialogTrigger>
              <ContatoDialog value={editing} onChange={setEditing} empresas={empresas} responsaveis={responsaveis} onSubmit={() => editing && saveMut.mutate(editing)} saving={saveMut.isPending} />
            </Dialog>
          </>
        }
      />

      {(search.status || search.prioridade) && (
        <div className="flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-md border bg-accent/10 text-sm">
          <span>
            Filtro do Dashboard:{" "}
            {[
              search.prioridade ? `Prioridade = ${search.prioridade}` : null,
              search.status ? `Status = ${search.status.split(",").join(" ou ")}` : null,
            ].filter(Boolean).join(" · ")}
          </span>
          <Button variant="ghost" size="sm" onClick={() => navigate({ search: (prev) => ({ ...prev, status: undefined, prioridade: undefined }) })}>
            <X className="h-4 w-4 mr-1" /> Limpar filtro
          </Button>
        </div>
      )}

      {(fEmpresa !== "all" || view !== "todos") && (
        <div className="flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-md border bg-accent/10 text-sm">
          <span>
            {[
              fEmpresa !== "all" ? `Filtrando empresa: ${empresaMap[fEmpresa] ?? "—"}` : null,
              view !== "todos" ? `Situação: ${VIEWS.find((v) => v.key === view)?.label}` : null,
            ].filter(Boolean).join(" · ")}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setFEmpresa("all");
              setView("todos");
              navigate({ search: (prev) => ({ ...prev, empresaId: undefined, view: undefined }) });
            }}
          >
            <X className="h-4 w-4 mr-1" /> Limpar filtros
          </Button>
        </div>
      )}

      {(semEmpresaCount > 0 || atividadeVencidaCount > 0) && (
        <div className="flex flex-wrap gap-2 mb-3">
          {semEmpresaCount > 0 && (
            <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-md bg-warning/15 text-warning-foreground border border-warning/40">
              <AlertTriangle className="h-4 w-4" /> {semEmpresaCount} contato(s) sem empresa vinculada
            </div>
          )}
          {atividadeVencidaCount > 0 && (
            <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-md bg-destructive/10 text-destructive border border-destructive/30">
              <AlertTriangle className="h-4 w-4" /> {atividadeVencidaCount} contato(s) com atividade atrasada
            </div>
          )}
        </div>
      )}

      <Tabs value={view} onValueChange={(v) => setView(v as View)} className="mb-3">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          {VIEWS.map((v) => <TabsTrigger key={v.key} value={v.key}>{v.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      <Card className="p-2.5 mb-3">
        <div className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-9 gap-2">
          <div className="relative md:col-span-2 lg:col-span-2">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Buscar nome, cargo, empresa…" className="pl-8" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Select value={fEmpresa} onValueChange={setFEmpresa}>
            <SelectTrigger><SelectValue placeholder="Empresa" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas empresas</SelectItem>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fStatus} onValueChange={setFStatus}>
            <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos status</SelectItem>{STATUS_CONTATO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fPrio} onValueChange={setFPrio}>
            <SelectTrigger><SelectValue placeholder="Prioridade" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas</SelectItem>{PRIORIDADE_CONTATO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fArea} onValueChange={setFArea}>
            <SelectTrigger><SelectValue placeholder="Área" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas áreas</SelectItem>{AREAS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fSen} onValueChange={setFSen}>
            <SelectTrigger><SelectValue placeholder="Senioridade" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas</SelectItem>{SENIORIDADES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fResp} onValueChange={setFResp}>
            <SelectTrigger><SelectValue placeholder="Responsável" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos responsáveis</SelectItem>{responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fCanal} onValueChange={setFCanal}>
            <SelectTrigger><SelectValue placeholder="Canal" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os canais</SelectItem>
              {CANAIS_CONVERSA.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </Card>

      <BulkActionBar
        count={selected.size}
        label="contato"
        onClear={() => setSelected(new Set())}
        onDeleteConfirmed={() => bulkDelMut.mutate(Array.from(selected))}
      />

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8"><Checkbox checked={allPagedSelected} onCheckedChange={toggleAll} /></TableHead>
              <TableHead>Contato</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Cargo / Área</TableHead>
              <TableHead>Status</TableHead>
              {isAtividadesView && <TableHead>Atividade</TableHead>}
              <TableHead>Prioridade</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead>Próx. follow-up</TableHead>
              {isAtividadesView && <TableHead>Atraso</TableHead>}
              <TableHead className="w-32"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={colSpanTabela} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {isError && <TableRow><TableCell colSpan={colSpanTabela} className="text-center text-destructive py-8">Erro ao carregar contatos — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && totalCount === 0 && <TableRow><TableCell colSpan={colSpanTabela} className="text-center text-muted-foreground py-8">Nenhum contato encontrado.</TableCell></TableRow>}
            {contatosPage.map((c) => {
              const vencido = isFollowupVencido(c);
              const hojeAtividade = isFollowupHoje(c);
              return (
                <TableRow key={c.id}>
                  <TableCell><Checkbox checked={selected.has(c.id)} onCheckedChange={() => toggleOne(c.id)} /></TableCell>
                  <TableCell>
                    <Link to="/contatos/$id" params={{ id: c.id }} className="font-medium hover:underline hover:text-accent">{c.nome}</Link>
                    {c.linkedin && <div><a href={c.linkedin} target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">LinkedIn</a></div>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {c.empresa_id && empresaMap[c.empresa_id]
                      ? <Link to="/empresas/$id" params={{ id: c.empresa_id }} className="hover:underline hover:text-accent">{empresaMap[c.empresa_id]}</Link>
                      : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className="text-sm">
                    <div>{c.cargo}</div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground -ml-1.5">
                      <InlineSelect
                        value={c.area ?? ""}
                        placeholder="Área"
                        options={AREAS.map((a) => ({ value: a, label: a }))}
                        onSave={(v) => fieldMut.mutate({ id: c.id, patch: { area: v } })}
                      />
                      <span>·</span>
                      <span title={c.senioridade ? undefined : "Senioridade sugerida automaticamente a partir do cargo — clique para ajustar"}>
                        <InlineSelect
                          value={c.senioridade || classificarSenioridadeContato({ cargo: c.cargo, areaOriginal: c.area, observacoes: c.observacoes })}
                          placeholder="Senioridade"
                          options={SENIORIDADES.map((s) => ({ value: s, label: s }))}
                          onSave={(v) => fieldMut.mutate({ id: c.id, patch: { senioridade: v } })}
                        />
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1 items-start">
                      <InlineBadgeSelect
                        value={c.status}
                        options={STATUS_CONTATO}
                        renderBadge={(v) => <StatusBadge value={v} />}
                        onSave={(v) => fieldMut.mutate({ id: c.id, patch: aplicarRegraFollowupPorStatus(c, v) })}
                      />
                      <InlineMultiSelect
                        value={c.canais_conversa ?? []}
                        options={CANAIS_CONVERSA}
                        align="start"
                        onSave={(v) => fieldMut.mutate({ id: c.id, patch: { canais_conversa: v } })}
                      />
                    </div>
                  </TableCell>
                  {isAtividadesView && (
                    <TableCell className="text-sm max-w-[220px]">
                      <div>{getDescricaoAtividadeContato(c)}</div>
                      {getTipoAtividadeContato(c) === "ultima_verificacao" && isFollowupVencido(c) && (() => {
                        const proximo = getProximoContatoParaAbordagem(naoAbordadosPorEmpresa[c.empresa_id ?? ""] ?? []);
                        return proximo ? (
                          <div className="text-xs text-muted-foreground mt-0.5">Próximo contato sugerido: {proximo.nome}</div>
                        ) : null;
                      })()}
                    </TableCell>
                  )}
                  <TableCell>
                    <InlineBadgeSelect
                      value={c.prioridade}
                      options={PRIORIDADE_CONTATO}
                      renderBadge={(v) => <PriorityBadge value={v} />}
                      onSave={(v) => fieldMut.mutate({ id: c.id, patch: { prioridade: v } })}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <InlineSelect
                      value={c.responsavel_id ?? "none"}
                      options={[{ value: "none", label: "—" }, ...responsaveis.map((r) => ({ value: r.id, label: r.nome }))]}
                      onSave={(v) => fieldMut.mutate({ id: c.id, patch: { responsavel_id: v === "none" ? null : v } })}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <div className="flex items-center gap-1.5">
                      <InlineText
                        type="date"
                        value={c.proximo_followup}
                        valueClassName={vencido ? "text-destructive font-medium" : ""}
                        onSave={(v) => fieldMut.mutate({ id: c.id, patch: { proximo_followup: v || null } })}
                      />
                      {!isAtividadesView && <ActivityBadge vencido={vencido} hoje={hojeAtividade} />}
                    </div>
                  </TableCell>
                  {isAtividadesView && (
                    <TableCell className="text-sm">
                      <ActivityBadge
                        vencido={vencido}
                        hoje={hojeAtividade}
                        dias={vencido && c.proximo_followup ? diasDeAtraso(c.proximo_followup) : undefined}
                      />
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      {c.linkedin && (
                        <Button size="icon" variant="ghost" asChild title="Abrir LinkedIn">
                          <a href={c.linkedin} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /></a>
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon" variant="ghost" title="Copiar mensagem sugerida"><MessageSquare className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => {
                              const msg = gerarMensagensSugeridasContato({
                                nome: c.nome, idioma: c.idioma, pais: c.pais,
                                empresa: c.empresa_id ? empresaMap[c.empresa_id] : null, observacoes: c.observacoes, cargo: c.cargo,
                              });
                              navigator.clipboard.writeText(msg.mensagemConexao);
                              toast.success("Mensagem de conexão copiada");
                            }}
                          >
                            Copiar mensagem de conexão
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              const msg = gerarMensagensSugeridasContato({
                                nome: c.nome, idioma: c.idioma, pais: c.pais,
                                empresa: c.empresa_id ? empresaMap[c.empresa_id] : null, observacoes: c.observacoes, cargo: c.cargo,
                              });
                              navigator.clipboard.writeText(msg.mensagemPrimeiroContato);
                              toast.success("Mensagem de primeiro contato copiada");
                            }}
                          >
                            Copiar primeiro contato
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Button size="icon" variant="ghost" onClick={() => { setEditing(c); setOpenDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => setToDelete(c)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <ListPagination
          page={page}
          totalPages={totalPages}
          totalItems={totalCount}
          pageSize={pageSize}
          onPageChange={setPage}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </Card>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover contato?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete ? `"${toDelete.nome}" será removido permanentemente, junto com o histórico de interações registradas para ele.` : ""}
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
