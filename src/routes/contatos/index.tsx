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
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import {
  InlineText,
  InlineSelect,
  InlineBadgeSelect,
  InlineMultiSelect,
} from "@/components/InlineEdit";
import { ListPagination } from "@/components/ListPagination";
import { BulkActionBar } from "@/components/BulkActionBar";
import { ActivityBadge } from "@/components/ActivityBadge";
import { toast } from "sonner";
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  Copy,
  AlertTriangle,
  X,
  MessageSquare,
  ExternalLink,
  Filter,
} from "lucide-react";
import {
  AREAS,
  SENIORIDADES,
  PRIORIDADE_CONTATO,
  STATUS_CONTATO,
  CANAIS_CONVERSA,
} from "@/lib/crm/constants";
import { classificarAreaContato, classificarSenioridadeContato } from "@/lib/crm/classify";
import { STATUS_CONVERSA_ATIVA, STATUS_ENCERRADO } from "@/lib/crm/situacao";
import { gerarMensagensSugeridasContato } from "@/lib/crm/mensagens";
import { sanitizeSearchText, escapeIlike } from "@/lib/crm/format";
import {
  STATUS_SEM_ATIVIDADE,
  hojeISO,
  aplicarRegraFollowupPorStatus,
  getTipoAtividadeContato,
  getDescricaoAtividadeContato,
  diasDeAtraso,
  getProximoContatoParaAbordagem,
  isFollowupVencido,
  isFollowupHoje,
} from "@/lib/crm/atividades";
import { ContatoDialog } from "./ContatoDialog";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import {
  FilterableColumnHeader,
  SelectFilterList,
  ActiveFilterChip,
  ClickableCellValue,
} from "@/components/FilterableColumnHeader";
import {
  FOLLOWUP_PRESETS,
  getIntervaloFollowupPreset,
  type FollowupPreset,
} from "@/lib/crm/atividades";

// Fonte única de verdade dos filtros de Contatos — tudo aqui vive na URL (via
// validateSearch/navigate), nunca duplicado num useState paralelo. Cabeçalhos
// acionáveis, chips e os selects do Card de filtros do topo leem/escrevem
// exatamente estes mesmos campos (ver setFiltro em ContatosPage).
export type ContatosSearch = {
  status?: string; // pode ser lista "a,b" (links do Dashboard) ou valor único (Card/cabeçalho)
  prioridade?: string;
  empresaId?: string;
  area?: string;
  nivel?: string; // senioridade
  responsavelId?: string;
  canal?: string;
  linkedin?: "com" | "sem";
  followup?: FollowupPreset;
  followupDe?: string;
  followupAte?: string;
  q?: string; // busca textual — sincronizada com debounce, não a cada tecla
  view?: string;
};

const FOLLOWUP_PRESET_VALUES = new Set(FOLLOWUP_PRESETS.map((p) => p.value));

export const Route = createFileRoute("/contatos/")({
  component: ContatosPage,
  validateSearch: (search: Record<string, unknown>): ContatosSearch => ({
    status: typeof search.status === "string" ? search.status : undefined,
    prioridade: typeof search.prioridade === "string" ? search.prioridade : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    area: typeof search.area === "string" ? search.area : undefined,
    nivel: typeof search.nivel === "string" ? search.nivel : undefined,
    responsavelId: typeof search.responsavelId === "string" ? search.responsavelId : undefined,
    canal: typeof search.canal === "string" ? search.canal : undefined,
    linkedin: search.linkedin === "com" || search.linkedin === "sem" ? search.linkedin : undefined,
    followup:
      typeof search.followup === "string" &&
      FOLLOWUP_PRESET_VALUES.has(search.followup as FollowupPreset)
        ? (search.followup as FollowupPreset)
        : undefined,
    followupDe: typeof search.followupDe === "string" ? search.followupDe : undefined,
    followupAte: typeof search.followupAte === "string" ? search.followupAte : undefined,
    q: typeof search.q === "string" ? search.q : undefined,
    view: typeof search.view === "string" ? search.view : undefined,
  }),
});

const PAGE_SIZE_OPTIONS = [25, 50, 100];
const DEFAULT_PAGE_SIZE = 50;

type View =
  | "todos"
  | "atividades-hoje"
  | "prioridade-alta"
  | "alta-prioridade-sem-abordagem"
  | "nao-abordados"
  | "convite-enviado"
  | "abordados"
  | "conversa-ativa"
  | "oportunidade-criada"
  | "reuniao-agendada"
  | "apresentacao-enviada"
  | "followup-necessario"
  | "encerrados"
  | "sem-interesse";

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
  id: string;
  nome: string;
  empresa_id: string | null;
  cargo: string;
  area: string | null;
  senioridade: string | null;
  linkedin: string | null;
  email: string | null;
  telefone: string | null;
  pais: string | null;
  idioma: string | null;
  prioridade: string;
  status: string;
  canal_principal: string | null;
  data_primeira_abordagem: string | null;
  data_ultima_interacao: string | null;
  proximo_followup: string | null;
  responsavel_id: string | null;
  observacoes: string | null;
  tags: string[] | null;
  fonte: string | null;
  canais_conversa: string[] | null;
};
export type Empresa = { id: string; nome: string };
export type Responsavel = { id: string; nome: string; ativo?: boolean };

const EMPTY: Partial<Contato> = {
  nome: "",
  cargo: "",
  status: "Não abordado",
  prioridade: "Média",
  pais: "Brasil",
  idioma: "Português",
};

/** Corpo do popover do cabeçalho "Próx. follow-up" — presets + intervalo
 * personalizado. Único lugar que monta essa UI (Contatos é a única tela com
 * uma coluna própria de follow-up por contato — Empresas não tem essa coluna). */
function FollowupFilterContent({
  value,
  de,
  ate,
  onSelect,
  onCustomRange,
}: {
  value?: FollowupPreset;
  de?: string;
  ate?: string;
  onSelect: (preset: FollowupPreset | undefined) => void;
  onCustomRange: (de: string, ate: string) => void;
}) {
  const [customDe, setCustomDe] = useState(de ?? "");
  const [customAte, setCustomAte] = useState(ate ?? "");
  return (
    <div className="flex flex-col gap-2">
      <SelectFilterList
        value={value ?? "all"}
        options={[
          { value: "all", label: "Todos" },
          ...FOLLOWUP_PRESETS.map((p) => ({ value: p.value, label: p.label })),
        ]}
        onSelect={(v) => onSelect(v === "all" ? undefined : (v as FollowupPreset))}
      />
      {value === "personalizado" && (
        <div className="flex flex-col gap-1.5 pt-2 border-t">
          <label className="text-xs text-muted-foreground" htmlFor="followup-de-input">
            De
          </label>
          <Input
            id="followup-de-input"
            type="date"
            value={customDe}
            onChange={(e) => setCustomDe(e.target.value)}
            className="h-8 text-sm"
          />
          <label className="text-xs text-muted-foreground" htmlFor="followup-ate-input">
            Até
          </label>
          <Input
            id="followup-ate-input"
            type="date"
            value={customAte}
            onChange={(e) => setCustomAte(e.target.value)}
            className="h-8 text-sm"
          />
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (customDe || customAte) onCustomRange(customDe, customAte);
            }}
          >
            Aplicar intervalo
          </Button>
        </div>
      )}
    </div>
  );
}

function ContatosPage() {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();

  // Fonte única de verdade dos filtros: tudo lido de `search` (URL). Nenhum
  // useState paralelo de filtro — cabeçalhos acionáveis, chips e os selects do
  // Card do topo chamam sempre este mesmo setFiltro (achado da auditoria: a
  // versão anterior tinha fEmpresa/fStatus/fPrio/fArea/fSen/fResp/fCanal como
  // estado local duplicado, nunca sincronizado com a URL).
  function setFiltro(patch: Partial<ContatosSearch>) {
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  }
  const fEmpresa = search.empresaId ?? "all";
  const fStatus = search.status && !search.status.includes(",") ? search.status : "all";
  const fPrio = search.prioridade ?? "all";
  const fArea = search.area ?? "all";
  const fSen = search.nivel ?? "all";
  const fResp = search.responsavelId ?? "all";
  const fCanal = search.canal ?? "all";
  const view: View =
    search.view && VIEW_KEYS.includes(search.view) ? (search.view as View) : "todos";

  // Campo de busca: estado local só para digitação responsiva; o valor
  // debounced é o que efetivamente vira filtro (via setFiltro -> URL) e o que
  // a query usa — não é um segundo filtro paralelo, é o eco local do mesmo `q`.
  const [busca, setBusca] = useState(search.q ?? "");
  const [buscaDebounced, setBuscaDebounced] = useState(search.q ?? "");
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Contato> | null>(null);
  const [toDelete, setToDelete] = useState<Contato | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Busca com debounce (300ms): evita 1 requisição ao Supabase por tecla
  // digitada; só então propaga para a URL (fonte única, compartilhável).
  useEffect(() => {
    const t = setTimeout(() => {
      setBuscaDebounced(busca);
      setFiltro({ q: busca.trim() ? busca : undefined });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca]);

  // Refresh/navegação direta por URL: se `q` mudar por fora da digitação
  // (back/forward, link compartilhado), reflete no campo local.
  useEffect(() => {
    setBusca(search.q ?? "");
    setBuscaDebounced(search.q ?? "");
  }, [search.q]);

  // Qualquer alteração de filtro/aba volta para a página 1.
  useEffect(() => {
    setPage(1);
  }, [
    buscaDebounced,
    fEmpresa,
    fStatus,
    fPrio,
    fArea,
    fSen,
    fResp,
    fCanal,
    view,
    search.linkedin,
    search.followup,
    search.followupDe,
    search.followupAte,
  ]);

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
      const { data, error } = await supabase
        .from("responsaveis")
        .select("id,nome,ativo")
        .order("nome");
      if (error) throw error;
      return data as Responsavel[];
    },
  });

  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );
  // Fonte única para o filtro de status: `search.status` cobre tanto valor único
  // (Card/cabeçalho) quanto lista "a,b" (links do Dashboard) — nunca duas
  // condições .eq()/.in() concorrentes para o mesmo campo (achado da auditoria).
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
    page,
    pageSize,
    buscaSan,
    empresaIdsDaBusca,
    fEmpresa,
    fPrio,
    fArea,
    fSen,
    fResp,
    fCanal,
    view,
    urlStatusList,
    linkedin: search.linkedin ?? null,
    followup: search.followup ?? null,
    followupDe: search.followupDe ?? null,
    followupAte: search.followupAte ?? null,
  };

  const {
    data: contatosResult,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["contatos", "page", queryFiltros],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      let q = supabase.from("contatos").select("*", { count: "exact" }).abortSignal(signal);

      if (buscaSan) {
        const pattern = `%${escapeIlike(buscaSan)}%`;
        const orParts = [
          `nome.ilike.${pattern}`,
          `cargo.ilike.${pattern}`,
          `email.ilike.${pattern}`,
        ];
        if (empresaIdsDaBusca.length > 0)
          orParts.push(`empresa_id.in.(${empresaIdsDaBusca.join(",")})`);
        q = q.or(orParts.join(","));
      }
      if (fEmpresa !== "all") q = q.eq("empresa_id", fEmpresa);
      if (fArea !== "all") q = q.eq("area", fArea);
      if (fSen !== "all") q = q.eq("senioridade", fSen);
      if (fResp === "none") q = q.is("responsavel_id", null);
      else if (fResp !== "all") q = q.eq("responsavel_id", fResp);
      if (urlStatusList) {
        if (urlStatusList.length === 1) q = q.eq("status", urlStatusList[0]);
        else q = q.in("status", urlStatusList);
      }
      if (fPrio !== "all") q = q.eq("prioridade", fPrio);

      if (fCanal !== "all") q = q.contains("canais_conversa", [fCanal]);

      if (search.linkedin === "com") q = q.not("linkedin", "is", null);
      else if (search.linkedin === "sem") q = q.is("linkedin", null);

      // Follow-up: intervalo real (gte/lte, fuso local) via a mesma régua de
      // presets usada pelo cabeçalho da coluna (getIntervaloFollowupPreset) —
      // nunca um segundo cálculo divergente de data.
      if (search.followup === "sem") {
        q = q.is("proximo_followup", null);
      } else if (search.followup === "personalizado") {
        if (search.followupDe) q = q.gte("proximo_followup", search.followupDe);
        if (search.followupAte) q = q.lte("proximo_followup", search.followupAte);
      } else if (search.followup) {
        const { de, ate } = getIntervaloFollowupPreset(search.followup);
        if (de) q = q.gte("proximo_followup", de);
        if (ate) q = q.lte("proximo_followup", ate);
      }

      switch (view) {
        // View legada (hoje + atrasada combinadas) — mantida só como atalho secundário
        // dentro de Contatos. A régua oficial para separar hoje/atrasada mora em
        // /atividades (isAtividadeHoje/isAtividadeAtrasada, atividades.ts).
        case "atividades-hoje":
          q = q
            .not("proximo_followup", "is", null)
            .lte("proximo_followup", hojeISO())
            .not("status", "in", `(${STATUS_SEM_ATIVIDADE.map((s) => `"${s}"`).join(",")})`);
          break;
        case "prioridade-alta":
          q = q.eq("prioridade", "Alta");
          break;
        case "alta-prioridade-sem-abordagem":
          q = q.eq("prioridade", "Alta").eq("status", "Não abordado");
          break;
        case "nao-abordados":
          q = q.eq("status", "Não abordado");
          break;
        case "convite-enviado":
          q = q.eq("status", "Convite enviado");
          break;
        case "abordados":
          q = q.neq("status", "Não abordado");
          break;
        case "conversa-ativa":
          q = q.in("status", STATUS_CONVERSA_ATIVA);
          break;
        case "oportunidade-criada":
          q = q.eq("status", "Oportunidade criada");
          break;
        case "reuniao-agendada":
          q = q.eq("status", "Reunião agendada");
          break;
        case "apresentacao-enviada":
          q = q.eq("status", "Apresentação enviada");
          break;
        case "followup-necessario":
          q = q.eq("status", "Follow-up necessário");
          break;
        case "encerrados":
          q = q.in("status", STATUS_ENCERRADO);
          break;
        case "sem-interesse":
          q = q.eq("status", "Sem interesse");
          break;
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
    () =>
      Array.from(new Set(contatosPage.map((c) => c.empresa_id).filter((id): id is string => !!id))),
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
      const { count, error } = await supabase
        .from("contatos")
        .select("id", { count: "exact", head: true })
        .is("empresa_id", null);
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
    mutationFn: async (payload: Partial<Contato>) => {
      if (!payload.nome?.trim()) throw new Error("Nome é obrigatório");
      if (!payload.cargo?.trim()) throw new Error("Cargo é obrigatório");
      if (!payload.empresa_id) throw new Error("Empresa é obrigatória");
      const area =
        payload.area?.trim() ||
        classificarAreaContato({ cargo: payload.cargo, senioridade: payload.senioridade });
      const senioridade =
        payload.senioridade?.trim() ||
        classificarSenioridadeContato({
          cargo: payload.cargo,
          areaOriginal: area,
          observacoes: payload.observacoes,
        });
      const clean = {
        ...payload,
        nome: payload.nome.trim(),
        cargo: payload.cargo.trim(),
        area,
        senioridade,
      };
      if (payload.id) {
        const { error } = await supabase
          .from("contatos")
          .update(clean as never)
          .eq("id", payload.id);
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
      // Só invalida a entidade que este arquivo altera (contatos) — o Dashboard tem
      // 5 consultas independentes sob o prefixo "dashboard" (empresas/contatos/tarefas/
      // oportunidades/negocios); invalidar o prefixo inteiro aqui forçaria as outras 4
      // a recarregar sem necessidade, mesmo elas não tendo mudado (achado desta auditoria).
      qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
      toast.success("Contato salvo");
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const fieldMut = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Contato> }) => {
      const { error } = await supabase
        .from("contatos")
        .update(patch as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["contatos-sem-empresa-count"] });
      qc.invalidateQueries({ queryKey: ["contatos-atividade-vencida-count"] });
      // Só invalida a entidade que este arquivo altera (contatos) — o Dashboard tem
      // 5 consultas independentes sob o prefixo "dashboard" (empresas/contatos/tarefas/
      // oportunidades/negocios); invalidar o prefixo inteiro aqui forçaria as outras 4
      // a recarregar sem necessidade, mesmo elas não tendo mudado (achado desta auditoria).
      qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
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
      // Só invalida a entidade que este arquivo altera (contatos) — o Dashboard tem
      // 5 consultas independentes sob o prefixo "dashboard" (empresas/contatos/tarefas/
      // oportunidades/negocios); invalidar o prefixo inteiro aqui forçaria as outras 4
      // a recarregar sem necessidade, mesmo elas não tendo mudado (achado desta auditoria).
      qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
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
      // Só invalida a entidade que este arquivo altera (contatos) — o Dashboard tem
      // 5 consultas independentes sob o prefixo "dashboard" (empresas/contatos/tarefas/
      // oportunidades/negocios); invalidar o prefixo inteiro aqui forçaria as outras 4
      // a recarregar sem necessidade, mesmo elas não tendo mudado (achado desta auditoria).
      qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
      toast.success("Contatos removidos");
      setSelected(new Set());
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const isAtividadesView = view === "atividades-hoje";
  const colSpanTabela = isAtividadesView ? 11 : 9;

  // Chips de filtro ativo — uma única lista derivada da MESMA fonte de verdade
  // (search/URL) usada pelos cabeçalhos e pelo Card do topo. Substitui os dois
  // banners ad hoc que existiam antes (achado da auditoria: "Filtro do
  // Dashboard" e "Filtrando empresa" eram blocos JSX distintos e divergentes
  // para o mesmo conceito de "filtro ativo").
  const chips = useMemo(() => {
    const list: { key: string; label: string; onRemove: () => void }[] = [];
    if (search.prioridade)
      list.push({
        key: "prioridade",
        label: `Prioridade: ${search.prioridade}`,
        onRemove: () => setFiltro({ prioridade: undefined }),
      });
    if (search.status)
      list.push({
        key: "status",
        label: `Status: ${search.status.split(",").join(" ou ")}`,
        onRemove: () => setFiltro({ status: undefined }),
      });
    if (fEmpresa !== "all")
      list.push({
        key: "empresa",
        label: `Empresa: ${empresaMap[fEmpresa] ?? "—"}`,
        onRemove: () => setFiltro({ empresaId: undefined }),
      });
    if (fArea !== "all")
      list.push({
        key: "area",
        label: `Área: ${fArea}`,
        onRemove: () => setFiltro({ area: undefined }),
      });
    if (fSen !== "all")
      list.push({
        key: "nivel",
        label: `Nível: ${fSen}`,
        onRemove: () => setFiltro({ nivel: undefined }),
      });
    if (fResp !== "all")
      list.push({
        key: "resp",
        label: `Responsável: ${fResp === "none" ? "Sem responsável" : (respMap[fResp] ?? "—")}`,
        onRemove: () => setFiltro({ responsavelId: undefined }),
      });
    if (fCanal !== "all")
      list.push({
        key: "canal",
        label: `Canal: ${fCanal}`,
        onRemove: () => setFiltro({ canal: undefined }),
      });
    if (search.linkedin)
      list.push({
        key: "linkedin",
        label: search.linkedin === "com" ? "Com LinkedIn" : "Sem LinkedIn",
        onRemove: () => setFiltro({ linkedin: undefined }),
      });
    if (search.followup) {
      const presetLabel =
        FOLLOWUP_PRESETS.find((p) => p.value === search.followup)?.label ?? search.followup;
      list.push({
        key: "followup",
        label: `Follow-up: ${presetLabel}`,
        onRemove: () =>
          setFiltro({ followup: undefined, followupDe: undefined, followupAte: undefined }),
      });
    }
    if (view !== "todos")
      list.push({
        key: "view",
        label: `Situação: ${VIEWS.find((v) => v.key === view)?.label}`,
        onRemove: () => setFiltro({ view: undefined }),
      });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    search.prioridade,
    search.status,
    fEmpresa,
    fArea,
    fSen,
    fResp,
    fCanal,
    search.linkedin,
    search.followup,
    view,
    empresaMap,
    respMap,
  ]);

  function limparTodosFiltros() {
    setFiltro({
      status: undefined,
      prioridade: undefined,
      empresaId: undefined,
      area: undefined,
      nivel: undefined,
      responsavelId: undefined,
      canal: undefined,
      linkedin: undefined,
      followup: undefined,
      followupDe: undefined,
      followupAte: undefined,
      view: undefined,
    });
  }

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
        title={
          view === "alta-prioridade-sem-abordagem"
            ? "Contatos de alta prioridade sem abordagem"
            : "Contatos"
        }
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
            <Button
              variant="outline"
              onClick={copyList}
              title="Copia apenas os contatos da página atual"
            >
              <Copy className="h-4 w-4 mr-1" /> Copiar página atual
            </Button>
            <Dialog
              open={openDlg}
              onOpenChange={(o) => {
                setOpenDlg(o);
                if (!o) setEditing(null);
              }}
            >
              <DialogTrigger asChild>
                <Button onClick={() => setEditing({ ...EMPTY })}>
                  <Plus className="h-4 w-4 mr-1" /> Novo contato
                </Button>
              </DialogTrigger>
              <ContatoDialog
                value={editing}
                onChange={setEditing}
                empresas={empresas}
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

      {(semEmpresaCount > 0 || atividadeVencidaCount > 0) && (
        <div className="flex flex-wrap gap-2 mb-3">
          {semEmpresaCount > 0 && (
            <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-md bg-warning/15 text-warning-foreground border border-warning/40">
              <AlertTriangle className="h-4 w-4" /> {semEmpresaCount} contato(s) sem empresa
              vinculada
            </div>
          )}
          {atividadeVencidaCount > 0 && (
            <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-md bg-destructive/10 text-destructive border border-destructive/30">
              <AlertTriangle className="h-4 w-4" /> {atividadeVencidaCount} contato(s) com atividade
              atrasada
            </div>
          )}
        </div>
      )}

      <Tabs
        value={view}
        onValueChange={(v) => setFiltro({ view: v === "todos" ? undefined : v })}
        className="mb-3"
      >
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          {VIEWS.map((v) => (
            <TabsTrigger key={v.key} value={v.key}>
              {v.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card className="p-2.5 mb-3">
        <div className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-9 gap-2">
          <div className="relative md:col-span-2 lg:col-span-2">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar nome, cargo, empresa…"
              className="pl-8"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <Select
            value={fEmpresa}
            onValueChange={(v) => setFiltro({ empresaId: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Empresa" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas empresas</SelectItem>
              {empresas.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={fStatus}
            onValueChange={(v) => setFiltro({ status: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos status</SelectItem>
              {STATUS_CONTATO.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={fPrio}
            onValueChange={(v) => setFiltro({ prioridade: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Prioridade" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              {PRIORIDADE_CONTATO.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={fArea}
            onValueChange={(v) => setFiltro({ area: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Área" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas áreas</SelectItem>
              {AREAS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={fSen}
            onValueChange={(v) => setFiltro({ nivel: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Senioridade" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              {SENIORIDADES.map((s) => (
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
          <Select
            value={fCanal}
            onValueChange={(v) => setFiltro({ canal: v === "all" ? undefined : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Canal" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os canais</SelectItem>
              {CANAIS_CONVERSA.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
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
              <TableHead className="w-8">
                <Checkbox checked={allPagedSelected} onCheckedChange={toggleAll} />
              </TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Contato"
                  active={Boolean(search.linkedin)}
                  onClear={() => setFiltro({ linkedin: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={search.linkedin ?? "all"}
                      options={[
                        { value: "all", label: "Todos" },
                        { value: "com", label: "Com LinkedIn" },
                        { value: "sem", label: "Sem LinkedIn" },
                      ]}
                      onSelect={(v) => {
                        setFiltro({ linkedin: v === "all" ? undefined : (v as "com" | "sem") });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Empresa"
                  active={fEmpresa !== "all"}
                  onClear={() => setFiltro({ empresaId: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fEmpresa}
                      options={[
                        { value: "all", label: "Todas empresas" },
                        ...empresas.map((e) => ({ value: e.id, label: e.nome })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ empresaId: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Cargo / Área"
                  active={fArea !== "all"}
                  onClear={() => setFiltro({ area: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fArea}
                      options={[
                        { value: "all", label: "Todas áreas" },
                        ...AREAS.map((a) => ({ value: a, label: a })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ area: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Status"
                  active={Boolean(search.status)}
                  onClear={() => setFiltro({ status: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fStatus}
                      options={[
                        { value: "all", label: "Todos status" },
                        ...STATUS_CONTATO.map((s) => ({ value: s, label: s })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ status: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              {isAtividadesView && <TableHead>Atividade</TableHead>}
              <TableHead>
                <FilterableColumnHeader
                  label="Prioridade"
                  active={fPrio !== "all"}
                  onClear={() => setFiltro({ prioridade: undefined })}
                >
                  {(close) => (
                    <SelectFilterList
                      value={fPrio}
                      options={[
                        { value: "all", label: "Todas" },
                        ...PRIORIDADE_CONTATO.map((p) => ({ value: p, label: p })),
                      ]}
                      onSelect={(v) => {
                        setFiltro({ prioridade: v === "all" ? undefined : v });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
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
              <TableHead>
                <FilterableColumnHeader
                  label="Próx. follow-up"
                  active={Boolean(search.followup)}
                  onClear={() =>
                    setFiltro({
                      followup: undefined,
                      followupDe: undefined,
                      followupAte: undefined,
                    })
                  }
                >
                  {(close) => (
                    <FollowupFilterContent
                      value={search.followup}
                      de={search.followupDe}
                      ate={search.followupAte}
                      onSelect={(preset) => {
                        setFiltro({
                          followup: preset,
                          followupDe: undefined,
                          followupAte: undefined,
                        });
                        if (preset !== "personalizado") close();
                      }}
                      onCustomRange={(de, ate) => {
                        setFiltro({ followup: "personalizado", followupDe: de, followupAte: ate });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              {isAtividadesView && <TableHead>Atraso</TableHead>}
              <TableHead className="w-32"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell
                  colSpan={colSpanTabela}
                  className="text-center text-muted-foreground py-8"
                >
                  Carregando…
                </TableCell>
              </TableRow>
            )}
            {isError && (
              <TableRow>
                <TableCell colSpan={colSpanTabela} className="text-center text-destructive py-8">
                  Erro ao carregar contatos — tente atualizar a página.
                </TableCell>
              </TableRow>
            )}
            {!isLoading && !isError && totalCount === 0 && (
              <TableRow>
                <TableCell
                  colSpan={colSpanTabela}
                  className="text-center text-muted-foreground py-8"
                >
                  Nenhum contato encontrado.
                </TableCell>
              </TableRow>
            )}
            {contatosPage.map((c) => {
              const vencido = isFollowupVencido(c);
              const hojeAtividade = isFollowupHoje(c);
              return (
                <TableRow key={c.id}>
                  <TableCell>
                    <Checkbox
                      checked={selected.has(c.id)}
                      onCheckedChange={() => toggleOne(c.id)}
                    />
                  </TableCell>
                  <TableCell>
                    <ContatoNomeLinkedin id={c.id} nome={c.nome} linkedin={c.linkedin} />
                  </TableCell>
                  <TableCell className="text-sm">
                    {c.empresa_id && empresaMap[c.empresa_id] ? (
                      <div className="flex items-center gap-1">
                        <Link
                          to="/empresas/$id"
                          params={{ id: c.empresa_id }}
                          className="hover:underline hover:text-accent"
                        >
                          {empresaMap[c.empresa_id]}
                        </Link>
                        <button
                          type="button"
                          title={`Filtrar contatos de ${empresaMap[c.empresa_id]}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFiltro({ empresaId: c.empresa_id ?? undefined });
                          }}
                          className="text-muted-foreground hover:text-accent shrink-0"
                        >
                          <Filter className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    <ClickableCellValue
                      title="Buscar por este cargo"
                      onClick={() => setBusca(c.cargo)}
                    >
                      {c.cargo}
                    </ClickableCellValue>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground -ml-1.5">
                      <InlineSelect
                        value={c.area ?? ""}
                        placeholder="Área"
                        options={AREAS.map((a) => ({ value: a, label: a }))}
                        onSave={(v) => fieldMut.mutate({ id: c.id, patch: { area: v } })}
                      />
                      <span>·</span>
                      <span
                        title={
                          c.senioridade
                            ? undefined
                            : "Senioridade sugerida automaticamente a partir do cargo — clique para ajustar"
                        }
                      >
                        <InlineSelect
                          value={
                            c.senioridade ||
                            classificarSenioridadeContato({
                              cargo: c.cargo,
                              areaOriginal: c.area,
                              observacoes: c.observacoes,
                            })
                          }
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
                        onSave={(v) =>
                          fieldMut.mutate({ id: c.id, patch: aplicarRegraFollowupPorStatus(c, v) })
                        }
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
                      {getTipoAtividadeContato(c) === "ultima_verificacao" &&
                        isFollowupVencido(c) &&
                        (() => {
                          const proximo = getProximoContatoParaAbordagem(
                            naoAbordadosPorEmpresa[c.empresa_id ?? ""] ?? [],
                          );
                          return proximo ? (
                            <div className="text-xs text-muted-foreground mt-0.5">
                              Próximo contato sugerido: {proximo.nome}
                            </div>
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
                      options={[
                        { value: "none", label: "—" },
                        ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                      ]}
                      onSave={(v) =>
                        fieldMut.mutate({
                          id: c.id,
                          patch: { responsavel_id: v === "none" ? null : v },
                        })
                      }
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <div className="flex items-center gap-1.5">
                      <InlineText
                        type="date"
                        value={c.proximo_followup}
                        valueClassName={vencido ? "text-destructive font-medium" : ""}
                        onSave={(v) =>
                          fieldMut.mutate({ id: c.id, patch: { proximo_followup: v || null } })
                        }
                      />
                      {!isAtividadesView && (
                        <ActivityBadge vencido={vencido} hoje={hojeAtividade} />
                      )}
                    </div>
                  </TableCell>
                  {isAtividadesView && (
                    <TableCell className="text-sm">
                      <ActivityBadge
                        vencido={vencido}
                        hoje={hojeAtividade}
                        dias={
                          vencido && c.proximo_followup
                            ? diasDeAtraso(c.proximo_followup)
                            : undefined
                        }
                      />
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      {c.linkedin && (
                        <Button size="icon" variant="ghost" asChild title="Abrir LinkedIn">
                          <a href={c.linkedin} target="_blank" rel="noreferrer">
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon" variant="ghost" title="Copiar mensagem sugerida">
                            <MessageSquare className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => {
                              const msg = gerarMensagensSugeridasContato({
                                nome: c.nome,
                                idioma: c.idioma,
                                pais: c.pais,
                                empresa: c.empresa_id ? empresaMap[c.empresa_id] : null,
                                observacoes: c.observacoes,
                                cargo: c.cargo,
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
                                nome: c.nome,
                                idioma: c.idioma,
                                pais: c.pais,
                                empresa: c.empresa_id ? empresaMap[c.empresa_id] : null,
                                observacoes: c.observacoes,
                                cargo: c.cargo,
                              });
                              navigator.clipboard.writeText(msg.mensagemPrimeiroContato);
                              toast.success("Mensagem de primeiro contato copiada");
                            }}
                          >
                            Copiar primeiro contato
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          setEditing(c);
                          setOpenDlg(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" onClick={() => setToDelete(c)}>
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
          page={page}
          totalPages={totalPages}
          totalItems={totalCount}
          pageSize={pageSize}
          onPageChange={setPage}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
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
            <AlertDialogTitle>Remover contato?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete
                ? `"${toDelete.nome}" será removido permanentemente, junto com o histórico de interações registradas para ele.`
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
