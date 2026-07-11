import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  StatusBadge,
  PriorityBadge,
  SituacaoBadge,
  NegocioResumoBadge,
} from "@/components/StatusBadge";
import { InlineText, InlineSelect, InlineBadgeSelect } from "@/components/InlineEdit";
import { ListPagination } from "@/components/ListPagination";
import { BulkActionBar } from "@/components/BulkActionBar";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search, X } from "lucide-react";
import { SEGMENTOS, COMMODITIES, STATUS_EMPRESA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import {
  situacaoEmpresa,
  contatosStats,
  type SituacaoEmpresa,
  isEmpresaEmConversaAtiva,
  isEmpresaSemConversaAtiva,
  isEmpresaSemContatos,
  isEmpresaSemAbordagem,
} from "@/lib/crm/situacao";
import { getSituacaoNegociosEmpresa } from "@/lib/crm/negocios";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { EmpresaDialog } from "./EmpresaDialog";
import {
  FilterableColumnHeader,
  SelectFilterList,
  ActiveFilterChip,
} from "@/components/FilterableColumnHeader";

// Fonte única de verdade dos filtros de Empresas — mesmo padrão de Contatos
// (tudo na URL via validateSearch/navigate, nenhum useState paralelo). Os
// selects do Card do topo e os cabeçalhos acionáveis leem/escrevem exatamente
// estes campos (ver setFiltro em EmpresasPage).
export type EmpresasSearch = {
  status?: string;
  segmento?: string;
  commodity?: string;
  prioridade?: string;
  responsavelId?: string;
  q?: string;
  view?: string;
};

export const Route = createFileRoute("/empresas/")({
  component: EmpresasPage,
  validateSearch: (search: Record<string, unknown>): EmpresasSearch => ({
    status: typeof search.status === "string" ? search.status : undefined,
    segmento: typeof search.segmento === "string" ? search.segmento : undefined,
    commodity: typeof search.commodity === "string" ? search.commodity : undefined,
    prioridade: typeof search.prioridade === "string" ? search.prioridade : undefined,
    responsavelId: typeof search.responsavelId === "string" ? search.responsavelId : undefined,
    q: typeof search.q === "string" ? search.q : undefined,
    view: typeof search.view === "string" ? search.view : undefined,
  }),
});

const PAGE_SIZE = 20;

export type Empresa = {
  id: string;
  nome: string;
  pais: string | null;
  estado: string | null;
  segmento: string | null;
  commodity: string | null;
  tipo_operacao: string | null;
  porte: string | null;
  website: string | null;
  linkedin: string | null;
  status: string;
  prioridade: string;
  observacoes: string | null;
  responsavel_id: string | null;
};
export type Responsavel = { id: string; nome: string; ativo?: boolean };
type ContatoMin = { empresa_id: string | null; status: string };
type OportunidadeMin = { id: string; empresa_id: string | null; etapa: string };
type NegocioMin = {
  id: string;
  empresa_id: string | null;
  status: string;
  valor_total: number | null;
};

const EMPTY: Partial<Empresa> = {
  nome: "",
  pais: "Brasil",
  status: "Não iniciada",
  prioridade: "Média",
};

type View =
  | "geral"
  | "prioridade-alta"
  | "em-mapeamento"
  | "abordagem-iniciada"
  | "em-relacionamento"
  | "oportunidade-aberta"
  | "cliente"
  | "sem-fit"
  | "sem-abordagem"
  | "sem-contatos"
  | "sem-conversa-ativa"
  | "conversa-ativa";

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

/** Título/subtítulo contextual das views vindas de cards do Dashboard (Parte 7 do pedido) — texto exato, não o genérico "Filtro: X". */
const VIEW_CONTEXTUAL: Partial<Record<View, { title: string; subtitle: string }>> = {
  "sem-abordagem": {
    title: "Empresas sem abordagem",
    subtitle: "Empresas com contatos cadastrados, mas nenhum contato abordado.",
  },
  "sem-contatos": {
    title: "Empresas sem contatos",
    subtitle: "Empresas cadastradas sem funcionários associados.",
  },
  "conversa-ativa": {
    title: "Empresas em conversa ativa",
    subtitle: "Empresas com pelo menos um contato em conversa comercial ativa.",
  },
};

function EmpresasPage() {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();

  // Fonte única de verdade dos filtros (mesmo padrão de Contatos): tudo lido
  // de `search` (URL), nenhum useState paralelo. Achado da auditoria: a
  // versão anterior tinha fStatus/fSegmento/fPrioridade/fResp como estado
  // local nunca sincronizado com a URL (refresh/link perdia o filtro).
  function setFiltro(patch: Partial<EmpresasSearch>) {
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  }
  const fStatus = search.status ?? "all";
  const fSegmento = search.segmento ?? "all";
  const fCommodity = search.commodity ?? "all";
  const fPrioridade = search.prioridade ?? "all";
  const fResp = search.responsavelId ?? "all";
  const view: View = isView(search.view) ? search.view : "geral";

  // Campo de busca: estado local só para digitação responsiva; o valor
  // debounced propaga para a URL (fonte única, compartilhável) — filtragem
  // em si continua client-side (dataset pequeno, decisão já documentada em
  // docs/diagnostico-performance-arquitetura-crm.md), então o debounce aqui
  // evita escrever na URL a cada tecla, não uma requisição ao Supabase.
  const [busca, setBusca] = useState(search.q ?? "");
  const [buscaDebounced, setBuscaDebounced] = useState(search.q ?? "");
  useEffect(() => {
    const t = setTimeout(() => {
      setBuscaDebounced(busca);
      setFiltro({ q: busca.trim() ? busca : undefined });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca]);
  useEffect(() => {
    setBusca(search.q ?? "");
    setBuscaDebounced(search.q ?? "");
  }, [search.q]);

  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Empresa> | null>(null);
  const [toDelete, setToDelete] = useState<Empresa | null>(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const changeView = (v: View) => {
    setPage(1);
    setFiltro({ view: v === "geral" ? undefined : v });
  };

  // Qualquer alteração de filtro volta para a página 1.
  useEffect(() => {
    setPage(1);
  }, [buscaDebounced, fStatus, fSegmento, fCommodity, fPrioridade, fResp, view]);

  const {
    data: empresas = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["empresas"],
    queryFn: async ({ signal }) => {
      // select() explícito (não "*"): created_at/updated_at não são lidos em nenhum
      // lugar desta tela nem do EmpresaDialog — todas as demais colunas são exibidas,
      // filtradas ou editadas (achado desta auditoria).
      const { data, error } = await supabase
        .from("empresas")
        .select(
          "id,nome,pais,estado,segmento,commodity,tipo_operacao,porte,website,linkedin,status,prioridade,observacoes,responsavel_id",
        )
        .order("nome")
        .abortSignal(signal);
      if (error) throw error;
      return data as Empresa[];
    },
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("responsaveis")
        .select("id,nome,ativo")
        .order("nome");
      if (error) throw error;
      return data as Responsavel[];
    },
  });
  // Mesma chave e mesmo select do Dashboard (src/routes/index.tsx) de propósito:
  // as duas telas precisam de "todos os contatos com status" para agregações
  // client-side, então compartilham uma única busca em cache em vez de cada
  // uma paginar a tabela inteira de novo (ver docs/diagnostico-performance-
  // arquitetura-crm.md, achado #4). Colunas extra (prioridade, proximo_followup)
  // não usadas aqui não têm custo relevante e mantêm as duas telas em sincronia.
  const { data: contatosStatus = [] } = useQuery({
    queryKey: ["dashboard", "contatos"],
    queryFn: () =>
      fetchAllRows<ContatoMin>("contatos", "status,prioridade,proximo_followup,empresa_id"),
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
      const { data, error } = await supabase
        .from("negocios")
        .select("id,empresa_id,status,valor_total");
      if (error) throw error;
      return data as NegocioMin[];
    },
  });
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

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
      map[e.id] = situacaoEmpresa(
        contatosPorEmpresa[e.id] ?? [],
        oportunidadesPorEmpresa[e.id] ?? [],
      );
    });
    return map;
  }, [empresas, contatosPorEmpresa, oportunidadesPorEmpresa]);

  const filtered = useMemo(() => {
    return empresas.filter((e) => {
      if (buscaDebounced && !e.nome.toLowerCase().includes(buscaDebounced.toLowerCase()))
        return false;
      if (fStatus !== "all" && e.status !== fStatus) return false;
      if (fSegmento !== "all" && e.segmento !== fSegmento) return false;
      if (fCommodity !== "all" && e.commodity !== fCommodity) return false;
      if (fPrioridade !== "all" && e.prioridade !== fPrioridade) return false;
      if (fResp === "none" && e.responsavel_id !== null) return false;
      else if (fResp !== "all" && fResp !== "none" && e.responsavel_id !== fResp) return false;
      const contatosDaEmpresa = contatosPorEmpresa[e.id] ?? [];
      const situacao = situacaoPorEmpresa[e.id];
      switch (view) {
        case "prioridade-alta":
          if (e.prioridade !== "Alta") return false;
          break;
        case "sem-abordagem":
          if (!isEmpresaSemAbordagem(contatosDaEmpresa)) return false;
          break;
        case "em-mapeamento":
          if (e.status !== "Em mapeamento") return false;
          break;
        case "abordagem-iniciada":
          if (e.status !== "Abordagem iniciada") return false;
          break;
        case "em-relacionamento":
          if (e.status !== "Em relacionamento") return false;
          break;
        case "oportunidade-aberta":
          if (e.status !== "Oportunidade aberta") return false;
          break;
        case "cliente":
          if (e.status !== "Cliente") return false;
          break;
        case "sem-fit":
          if (e.status !== "Sem fit") return false;
          break;
        case "sem-contatos":
          if (!isEmpresaSemContatos(contatosDaEmpresa)) return false;
          break;
        // Regra central isContatoEmConversa() (situacao.ts): status de resposta/conversa
        // explícita do próprio contato, nunca a situação "oportunidade aberta" nem
        // vínculo com negócio/oportunidade — ver isEmpresaEmConversaAtiva/isEmpresaSemConversaAtiva.
        case "sem-conversa-ativa":
          if (!isEmpresaSemConversaAtiva(contatosDaEmpresa)) return false;
          break;
        case "conversa-ativa":
          if (!isEmpresaEmConversaAtiva(contatosDaEmpresa)) return false;
          break;
      }
      return true;
    });
  }, [
    empresas,
    buscaDebounced,
    fStatus,
    fSegmento,
    fCommodity,
    fPrioridade,
    fResp,
    view,
    situacaoPorEmpresa,
    contatosPorEmpresa,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  );
  const pagedIds = useMemo(() => paged.map((e) => e.id), [paged]);
  const allPagedSelected = pagedIds.length > 0 && pagedIds.every((id) => selected.has(id));
  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPagedSelected) pagedIds.forEach((id) => next.delete(id));
      else pagedIds.forEach((id) => next.add(id));
      return next;
    });
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const saveMut = useMutation({
    mutationFn: async (payload: Partial<Empresa>) => {
      if (!payload.nome?.trim()) throw new Error("Nome da empresa é obrigatório");
      const clean = { ...payload, nome: payload.nome.trim() };
      if (payload.id) {
        const { error } = await supabase
          .from("empresas")
          .update(clean as never)
          .eq("id", payload.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("empresas").insert(clean as never);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      // Só invalida "empresas" — este arquivo só grava na tabela empresas, não em
      // contatos/tarefas/oportunidades/negocios (ver mesma nota em contatos/index.tsx).
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
      toast.success("Empresa salva");
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const fieldMut = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Empresa> }) => {
      const { error } = await supabase
        .from("empresas")
        .update(patch as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      // Só invalida "empresas" — este arquivo só grava na tabela empresas, não em
      // contatos/tarefas/oportunidades/negocios (ver mesma nota em contatos/index.tsx).
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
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
      // Só invalida "empresas" — este arquivo só grava na tabela empresas, não em
      // contatos/tarefas/oportunidades/negocios (ver mesma nota em contatos/index.tsx).
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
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
      // Só invalida "empresas" — este arquivo só grava na tabela empresas, não em
      // contatos/tarefas/oportunidades/negocios (ver mesma nota em contatos/index.tsx).
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
      toast.success("Empresas removidas");
      setSelected(new Set());
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Chips de filtro ativo — mesma fonte de verdade (search/URL) usada pelos
  // cabeçalhos e pelo Card do topo. Mesmo padrão de Contatos/index.tsx.
  const chips = useMemo(() => {
    const list: { key: string; label: string; onRemove: () => void }[] = [];
    if (fStatus !== "all")
      list.push({
        key: "status",
        label: `Status: ${fStatus}`,
        onRemove: () => setFiltro({ status: undefined }),
      });
    if (fSegmento !== "all")
      list.push({
        key: "segmento",
        label: `Segmento: ${fSegmento}`,
        onRemove: () => setFiltro({ segmento: undefined }),
      });
    if (fCommodity !== "all")
      list.push({
        key: "commodity",
        label: `Commodity: ${fCommodity}`,
        onRemove: () => setFiltro({ commodity: undefined }),
      });
    if (fPrioridade !== "all")
      list.push({
        key: "prioridade",
        label: `Prioridade: ${fPrioridade}`,
        onRemove: () => setFiltro({ prioridade: undefined }),
      });
    if (fResp !== "all")
      list.push({
        key: "resp",
        label: `Responsável: ${fResp === "none" ? "Sem responsável" : (respMap[fResp] ?? "—")}`,
        onRemove: () => setFiltro({ responsavelId: undefined }),
      });
    if (view !== "geral")
      list.push({
        key: "view",
        label: `Situação: ${VIEWS.find((v) => v.key === view)?.label}`,
        onRemove: () => changeView("geral"),
      });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fStatus, fSegmento, fCommodity, fPrioridade, fResp, view, respMap]);

  function limparTodosFiltros() {
    setFiltro({
      status: undefined,
      segmento: undefined,
      commodity: undefined,
      prioridade: undefined,
      responsavelId: undefined,
      view: undefined,
    });
  }

  return (
    <PageShell>
      <PageHeader
        title={VIEW_CONTEXTUAL[view]?.title ?? "Empresas"}
        description={
          isLoading
            ? "Carregando empresas…"
            : isError
              ? "Erro ao carregar empresas — tente atualizar a página."
              : VIEW_CONTEXTUAL[view]
                ? `${VIEW_CONTEXTUAL[view]!.subtitle} · ${filtered.length} exibidas`
                : view === "geral"
                  ? `${empresas.length} empresas cadastradas · ${filtered.length} exibidas`
                  : `Filtro: ${VIEWS.find((v) => v.key === view)?.label} · ${filtered.length} exibidas`
        }
        actions={
          <>
            <Dialog
              open={openDlg}
              onOpenChange={(o) => {
                setOpenDlg(o);
                if (!o) setEditing(null);
              }}
            >
              <DialogTrigger asChild>
                <Button onClick={() => setEditing({ ...EMPTY })}>
                  <Plus className="h-4 w-4 mr-1" /> Nova empresa
                </Button>
              </DialogTrigger>
              <EmpresaDialog
                value={editing}
                onChange={setEditing}
                responsaveis={responsaveis}
                onSubmit={() => editing && saveMut.mutate(editing)}
                saving={saveMut.isPending}
              />
            </Dialog>
          </>
        }
      />

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {chips.map((c) => (
            <ActiveFilterChip key={c.key} label={c.label} onRemove={c.onRemove} />
          ))}
          <Button variant="ghost" size="sm" onClick={limparTodosFiltros}>
            <X className="h-4 w-4 mr-1" /> Limpar todos
          </Button>
        </div>
      )}

      <Tabs value={view} onValueChange={(v) => changeView(v as View)} className="mb-4">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          {VIEWS.map((v) => (
            <TabsTrigger key={v.key} value={v.key}>
              {v.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card className="p-3 mb-4">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-2">
          <div className="relative md:col-span-2">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar empresa…"
              className="pl-8"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <Select
            value={fStatus}
            onValueChange={(v) => setFiltro({ status: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              {STATUS_EMPRESA.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={fSegmento}
            onValueChange={(v) => setFiltro({ segmento: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Segmento" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os segmentos</SelectItem>
              {SEGMENTOS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={fPrioridade}
            onValueChange={(v) => setFiltro({ prioridade: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Prioridade" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              {PRIORIDADE_EMPRESA.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={fResp}
            onValueChange={(v) => setFiltro({ responsavelId: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Responsável" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos responsáveis</SelectItem>
              <SelectItem value="none">Sem responsável</SelectItem>
              {responsaveis.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.nome}
                </SelectItem>
              ))}
            </SelectContent>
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
              <TableHead className="w-8">
                <Checkbox checked={allPagedSelected} onCheckedChange={toggleAll} />
              </TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Segmento"
                  active={fSegmento !== "all"}
                  onClear={() => setFiltro({ segmento: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fSegmento}
                      options={[
                        { value: "all", label: "Todos os segmentos" },
                        ...SEGMENTOS.map((s) => ({ value: s, label: s })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ segmento: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Commodity"
                  active={fCommodity !== "all"}
                  onClear={() => setFiltro({ commodity: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fCommodity}
                      options={[
                        { value: "all", label: "Todas as commodities" },
                        ...COMMODITIES.map((s) => ({ value: s, label: s })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ commodity: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>País/UF</TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Status"
                  active={fStatus !== "all"}
                  onClear={() => setFiltro({ status: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fStatus}
                      options={[
                        { value: "all", label: "Todos os status" },
                        ...STATUS_EMPRESA.map((s) => ({ value: s, label: s })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ status: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Prioridade"
                  active={fPrioridade !== "all"}
                  onClear={() => setFiltro({ prioridade: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fPrioridade}
                      options={[
                        { value: "all", label: "Todas" },
                        ...PRIORIDADE_EMPRESA.map((p) => ({ value: p, label: p })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ prioridade: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>Situação da abordagem</TableHead>
              <TableHead>Negócios</TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Responsável"
                  active={fResp !== "all"}
                  onClear={() => setFiltro({ responsavelId: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fResp}
                      options={[
                        { value: "all", label: "Todos responsáveis" },
                        { value: "none", label: "Sem responsável" },
                        ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ responsavelId: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead className="w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={11} className="text-center text-muted-foreground py-8">
                  Carregando…
                </TableCell>
              </TableRow>
            )}
            {isError && (
              <TableRow>
                <TableCell colSpan={11} className="text-center text-destructive py-8">
                  Erro ao carregar empresas — tente atualizar a página.
                </TableCell>
              </TableRow>
            )}
            {!isLoading && !isError && filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={11} className="text-center text-muted-foreground py-8">
                  Nenhuma empresa encontrada.
                </TableCell>
              </TableRow>
            )}
            {paged.map((e) => {
              const stats = contatosStats(contatosPorEmpresa[e.id] ?? []);
              return (
                <TableRow key={e.id}>
                  <TableCell>
                    <Checkbox
                      checked={selected.has(e.id)}
                      onCheckedChange={() => toggleOne(e.id)}
                    />
                  </TableCell>
                  <TableCell>
                    <Link
                      to="/empresas/$id"
                      params={{ id: e.id }}
                      className="font-medium hover:underline hover:text-accent"
                    >
                      {e.nome}
                    </Link>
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
                    {e.linkedin && (
                      <a
                        href={e.linkedin}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-accent hover:underline"
                      >
                        LinkedIn
                      </a>
                    )}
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
                        fieldMut.mutate({
                          id: e.id,
                          patch: { pais: pais || null, estado: estado || null },
                        });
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
                      const situacaoNegocios = getSituacaoNegociosEmpresa(
                        negociosPorEmpresa[e.id] ?? [],
                      );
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
                        <Link
                          to="/negocios"
                          search={{ empresaId: e.id }}
                          title="Ver negócios desta empresa"
                        >
                          <NegocioResumoBadge situacao={situacaoNegocios} />
                        </Link>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="text-sm">
                    <InlineSelect
                      value={e.responsavel_id ?? "none"}
                      options={[
                        { value: "none", label: "—" },
                        ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                      ]}
                      onSave={(v) =>
                        fieldMut.mutate({
                          id: e.id,
                          patch: { responsavel_id: v === "none" ? null : v },
                        })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          setEditing(e);
                          setOpenDlg(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" onClick={() => setToDelete(e)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </Card>

      <AlertDialog
        open={!!toDelete}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover empresa?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete
                ? `"${toDelete.nome}" será removida permanentemente. Contatos, interações, tarefas e oportunidades vinculados ficarão sem empresa associada.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (toDelete) delMut.mutate(toDelete.id);
                setToDelete(null);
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
