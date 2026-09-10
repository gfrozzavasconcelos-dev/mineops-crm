import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { PageShell, PageHeader } from "@/components/PageShell";
import { MetricTile, MetricRow } from "@/components/MetricTile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { ListPagination } from "@/components/ListPagination";
import { DataTableShell, DataTableScrollArea } from "@/components/DataTableShell";
import { BulkActionBar } from "@/components/BulkActionBar";
import { EmptyState } from "@/components/EmptyState";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { FormSection, FormSectionDivider } from "@/components/FormSection";
import { ActivityBadge } from "@/components/ActivityBadge";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { formatDateBR, formatarContatosResumo, mensagemErroAmigavel } from "@/lib/crm/format";
import { toast } from "sonner";
import { Plus, Check, CheckCircle2, X } from "lucide-react";
import { TIPO_TAREFA, STATUS_TAREFA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import { invalidarCacheTarefas } from "@/lib/crm/cacheKeys";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { TaskLink } from "@/components/tarefas/TaskLink";
import { IconeObservacaoTarefa } from "@/components/tarefas/IconeObservacaoTarefa";
import {
  classificarTarefaPorData,
  removerFlagsClienteTarefa,
  hojeISO,
  diasDeAtraso,
  limiteVencidoAte,
} from "@/lib/crm/atividades";
import { OptionalFilters } from "@/components/OptionalFilters";
import { ActiveFilterChip } from "@/components/FilterableColumnHeader";
import {
  SortableHeader,
  proximoEstadoOrdenacao,
  type SortDirection,
} from "@/components/SortableHeader";
import { JornadaCelula } from "@/components/comercial/JornadaCelula";
import { useModeloComercialPagina } from "@/hooks/useModeloComercialPagina";

export const Route = createFileRoute("/tarefas/")({
  component: TarefasPage,
  validateSearch: (search: Record<string, unknown>): { view?: string } => ({
    view: typeof search.view === "string" ? search.view : undefined,
  }),
});

const PAGE_SIZE = 20;

/**
 * `status`/`responsavel_id`/`proximo_followup` vêm no mesmo embed só para a
 * coluna Jornada — sem eles seria preciso uma segunda consulta por página.
 */
type ContatoTarefa = {
  id: string;
  nome: string;
  linkedin: string | null;
  cargo: string | null;
  status?: string | null;
  responsavel_id?: string | null;
  proximo_followup?: string | null;
  fonte?: string | null;
};
type Tarefa = {
  id: string;
  titulo: string;
  tipo: string | null;
  empresa_id: string | null;
  data_vencimento: string | null;
  prioridade: string;
  status: string;
  observacoes: string | null;
  concluida_em: string | null;
  responsavel_id: string | null;
  /** Contatos vinculados via tarefa_contatos (N:N) — uma tarefa pode envolver 0, 1 ou
   * vários contatos. Substitui o antigo `tarefas.contato_id` (singular), que continua
   * existindo no banco por compatibilidade histórica mas não é mais lido/escrito aqui. */
  contatos: ContatoTarefa[];
};
type TarefaRaw = Omit<Tarefa, "contatos"> & {
  tarefa_contatos: { contato: ContatoTarefa | null }[];
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };

const EMPTY: Partial<Tarefa> = {
  titulo: "",
  tipo: "Fazer follow-up",
  prioridade: "Média",
  status: "Aberta",
  empresa_id: null,
  contatos: [],
};
// Ordem de importância comercial (não alfabética) para ordenar as colunas
// Prioridade/Status por clique — mesma lista oficial usada nos selects.
const PRIORIDADE_RANK: Record<string, number> = Object.fromEntries(
  PRIORIDADE_EMPRESA.map((p, i) => [p, i]),
);
const STATUS_RANK: Record<string, number> = Object.fromEntries(STATUS_TAREFA.map((s, i) => [s, i]));

// Reorganização do modelo mental da página (Parte 2 da tarefa): a visão padrão
// passa a ser "trabalho em ABERTO" (aberta/vencida/hoje/futura/sem data — nunca
// só "hoje e atrasadas", que escondia tarefa futura da entrada da página — bug
// real reproduzido: card "Total" mostrava 1 tarefa, a tela dizia "Nenhuma
// tarefa pendente"). "aberto" delega a classificação a tarefaPertenceView/
// classificarTarefaPorData (atividades.ts) via flags.aberta — fonte única,
// nunca duplicada aqui. "Todas" preservada: é a única aba que mostra tarefas
// "Cancelada" (nunca aparecem em "Em aberto" nem em "Concluídas").
type TarefaView = "todas" | "aberto" | "atrasadas" | "hoje" | "futuras" | "concluidas";
const VIEWS: { key: TarefaView; label: string }[] = [
  { key: "aberto", label: "Em aberto" },
  { key: "atrasadas", label: "Atrasadas" },
  { key: "hoje", label: "Hoje" },
  { key: "futuras", label: "Futuras" },
  { key: "concluidas", label: "Concluídas" },
  { key: "todas", label: "Todas" },
];
const VIEW_KEYS: string[] = VIEWS.map((v) => v.key);
const VIEW_PADRAO: TarefaView = "aberto";

/** Mensagem de estado vazio ESPECÍFICA da aba ativa — nunca a mesma frase
 * genérica para todas (bug real: "Nenhuma tarefa pendente" aparecia mesmo
 * quando só a aba "Hoje" estava vazia e havia tarefas futuras abertas). */
const EMPTY_STATE_TITULO_POR_VIEW: Record<TarefaView, string> = {
  aberto: "Nenhuma tarefa em aberto.",
  atrasadas: "Nenhuma tarefa atrasada.",
  hoje: "Nenhuma tarefa vence hoje.",
  futuras: "Nenhuma tarefa futura.",
  concluidas: "Nenhuma tarefa concluída ainda.",
  todas: "Nenhuma tarefa cadastrada.",
};

/** Sentinel de UI para "Sem empresa" nos seletores de Empresa desta página —
 * agrupamento VIRTUAL, nunca persistido. `empresa_id` no banco continua sendo
 * `null` para um contato/tarefa sem empresa; este valor nunca chega ao
 * Supabase (sempre traduzido de volta para `null`/removido do filtro antes de
 * montar o payload ou a query). */
const SEM_EMPRESA = "__sem-empresa__";

function TarefasPage() {
  const qc = useQueryClient();
  const search = Route.useSearch();
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Tarefa> | null>(null);
  const [toDelete, setToDelete] = useState<Tarefa | null>(null);
  const [view, setView] = useState<TarefaView>(() =>
    search.view && VIEW_KEYS.includes(search.view) ? (search.view as TarefaView) : VIEW_PADRAO,
  );

  useEffect(() => {
    const next: TarefaView =
      search.view && VIEW_KEYS.includes(search.view) ? (search.view as TarefaView) : VIEW_PADRAO;
    setView((prev) => (prev === next ? prev : next));
  }, [search.view]);

  const [fEmpresa, setFEmpresa] = useState("all");
  const [fPrioridade, setFPrioridade] = useState("all");
  const [fResp, setFResp] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Rascunho do painel "Filtros adicionais" — Empresa/Prioridade/Responsável não
  // têm equivalente em coluna (ordenar ≠ filtrar por um valor exato) nem em aba.
  const [optFiltersOpen, setOptFiltersOpen] = useState(false);
  const [draftEmpresa, setDraftEmpresa] = useState(fEmpresa);
  const [draftPrioridade, setDraftPrioridade] = useState(fPrioridade);
  const [draftResp, setDraftResp] = useState(fResp);
  // Ordenação por coluna (Vencimento/Status/Prioridade/Responsável) — client-side,
  // só sobre a página atual já carregada (nunca dispara nova consulta); a
  // paginação/ordem do servidor por data_vencimento continua garantindo que cada
  // página traga sempre o mesmo conjunto de linhas.
  const [sortField, setSortField] = useState<
    "data_vencimento" | "status" | "prioridade" | "responsavel_id" | null
  >(null);
  const [sortDir, setSortDir] = useState<SortDirection>(null);
  function handleSort(campo: NonNullable<typeof sortField>) {
    const next = proximoEstadoOrdenacao(campo, sortField, sortDir);
    setSortField(next.campo as typeof sortField);
    setSortDir(next.direcao);
  }

  // useEmpresasMin (auditoria de métricas, 2026-09-02) — fonte única da chave
  // compartilhada ["empresas-min"]. Ver useEmpresasMin.ts.
  const { data: empresas = [] } = useEmpresasMin();
  const { data: responsaveis = [] } = useResponsaveis();
  const eMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const rMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  const hoje = hojeISO();
  // Limite de "vencido" (mesma régua central de classificarDataPrevista/
  // getIntervaloFollowupPreset, atividades.ts — auditoria de 2026-08-30):
  // sábado/domingo nunca contam como atraso, então "atrasada" é
  // `data_vencimento <= vencidoAte` (nunca `< hoje`) e "hoje" é
  // `data_vencimento > vencidoAte E <= hoje` (nunca só `= hoje`, senão uma
  // tarefa prevista para sábado/domingo nunca aparecia em nenhuma das duas
  // categorias).
  const vencidoAte = limiteVencidoAte(hoje);
  const NAO_CONCLUIDA_OU_CANCELADA = '("Concluída","Cancelada")';

  // Chips de métrica (Abertas/Atrasadas/Hoje/Futuras/Concluídas) são SEMPRE
  // globais — nunca refletem fEmpresa/fPrioridade/fResp nem a aba (view) ativa
  // (mesmo comportamento de antes). Cada um é 1 count:"exact"+head:true —
  // nunca transfere linhas, só o número.
  //
  // Semântica de cada card (Parte 2 da tarefa — "Total" era ambíguo, misturava
  // status encerrado com em aberto sem dizer isso): "Abertas" é TODO trabalho
  // não encerrado, independente de ter data (mesma regra de tarefaPertenceView
  // "aberto"/flags.aberta, atividades.ts — nunca duplicada aqui). "Atrasadas"/
  // "Hoje"/"Futuras" são subconjuntos MUTUAMENTE EXCLUSIVOS de "Abertas"
  // (nunca somados a ela) — junto com "abertas sem data_vencimento" (não tem
  // card próprio, mas está incluído em "Abertas"), as 3 primeiras + as sem
  // data fecham exatamente a população de "Abertas".
  const {
    data: metricas = { abertas: 0, hoje: 0, atrasadas: 0, futuras: 0, concluidas: 0 },
    isLoading: metricasLoading,
  } = useQuery({
    queryKey: ["tarefas-metricas", hoje],
    queryFn: async () => {
      const [abertas, porHoje, atrasadas, futuras, concluidas] = await Promise.all([
        supabase
          .from("tarefas")
          .select("id", { count: "exact", head: true })
          .not("status", "in", NAO_CONCLUIDA_OU_CANCELADA),
        supabase
          .from("tarefas")
          .select("id", { count: "exact", head: true })
          .not("status", "in", NAO_CONCLUIDA_OU_CANCELADA)
          .gt("data_vencimento", vencidoAte)
          .lte("data_vencimento", hoje),
        supabase
          .from("tarefas")
          .select("id", { count: "exact", head: true })
          .not("status", "in", NAO_CONCLUIDA_OU_CANCELADA)
          .not("data_vencimento", "is", null)
          .lte("data_vencimento", vencidoAte),
        supabase
          .from("tarefas")
          .select("id", { count: "exact", head: true })
          .not("status", "in", NAO_CONCLUIDA_OU_CANCELADA)
          .gt("data_vencimento", hoje),
        supabase
          .from("tarefas")
          .select("id", { count: "exact", head: true })
          .eq("status", "Concluída"),
      ]);
      for (const r of [abertas, porHoje, atrasadas, futuras, concluidas])
        if (r.error) throw r.error;
      return {
        abertas: abertas.count ?? 0,
        hoje: porHoje.count ?? 0,
        atrasadas: atrasadas.count ?? 0,
        futuras: futuras.count ?? 0,
        concluidas: concluidas.count ?? 0,
      };
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function aplicarFiltrosTarefas(q: any) {
    switch (view) {
      // "aberto": mesma população do card "Abertas" acima — nenhum filtro de
      // data (nunca esconde tarefa futura ou sem data_vencimento da entrada
      // da página — bug real corrigido nesta tarefa).
      case "aberto":
        q = q.not("status", "in", NAO_CONCLUIDA_OU_CANCELADA);
        break;
      case "atrasadas":
        q = q
          .not("status", "in", NAO_CONCLUIDA_OU_CANCELADA)
          .not("data_vencimento", "is", null)
          .lte("data_vencimento", vencidoAte);
        break;
      case "hoje":
        q = q
          .not("status", "in", NAO_CONCLUIDA_OU_CANCELADA)
          .gt("data_vencimento", vencidoAte)
          .lte("data_vencimento", hoje);
        break;
      case "futuras":
        q = q.not("status", "in", NAO_CONCLUIDA_OU_CANCELADA).gt("data_vencimento", hoje);
        break;
      case "concluidas":
        q = q.eq("status", "Concluída");
        break;
      // "todas": nenhum filtro de view.
    }
    if (fEmpresa === SEM_EMPRESA) q = q.is("empresa_id", null);
    else if (fEmpresa !== "all") q = q.eq("empresa_id", fEmpresa);
    if (fPrioridade !== "all") q = q.eq("prioridade", fPrioridade);
    if (fResp !== "all") q = q.eq("responsavel_id", fResp);
    return q;
  }

  const filtrosSemPagina = { view, fEmpresa, fPrioridade, fResp, hoje };

  // Total FILTRADO (view + filtros manuais) separado da busca de linhas —
  // recalcula só quando os filtros mudam, nunca ao virar de página (achado da
  // auditoria de performance). Diferente de "metricas" acima, que é sempre global.
  const { data: total = 0, isLoading: totalLoading } = useQuery({
    queryKey: ["tarefas", "total", filtrosSemPagina],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const q = aplicarFiltrosTarefas(
        supabase.from("tarefas").select("id", { count: "exact", head: true }).abortSignal(signal),
      );
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  });

  const queryFiltros = { page, ...filtrosSemPagina };

  const {
    data: tarefasPage = [],
    isLoading: tarefasLoading,
    isError,
    isRefetching: tarefasRefetching,
    refetch: refetchTarefas,
  } = useQuery({
    queryKey: ["tarefas", "page", queryFiltros],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      // Embed dos contatos vinculados (só id+nome+linkedin+cargo) via tarefa_contatos —
      // nunca carrega a base inteira de contatos só para preencher os nomes na tabela.
      const q = aplicarFiltrosTarefas(
        supabase
          .from("tarefas")
          // Colunas explícitas (achado do check-up: `select("*")` buscava também
          // `contato_id`, coluna legada que não é mais lida/escrita aqui — ver
          // comentário do tipo `Tarefa` acima).
          .select(
            "id,titulo,tipo,empresa_id,data_vencimento,prioridade,status,observacoes,concluida_em,responsavel_id," +
              "tarefa_contatos(contato:contatos(id,nome,linkedin,cargo,status,responsavel_id,proximo_followup,fonte))",
          )
          .abortSignal(signal),
      );

      const from = (page - 1) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await q
        .order("data_vencimento", { ascending: true, nullsFirst: false })
        .range(from, to);
      if (error) throw error;
      return (data as unknown as TarefaRaw[]).map(({ tarefa_contatos, ...t }) => ({
        ...t,
        contatos: tarefa_contatos.map((tc) => tc.contato).filter((c): c is ContatoTarefa => !!c),
      })) as unknown as Tarefa[];
    },
  });

  const isLoading = tarefasLoading || totalLoading || metricasLoading;
  // Flags calculadas só para as linhas visíveis (≤ PAGE_SIZE) — puramente para
  // estilo de linha/badge, nunca para decidir o que entra na página (isso já
  // veio filtrado do servidor acima, com a mesma régua de classificarTarefaPorData).
  const paged = useMemo(
    () =>
      tarefasPage.map((t) => {
        const flags = classificarTarefaPorData(t, hoje);
        return {
          ...t,
          _vencida: flags.vencida,
          _hoje: flags.hoje,
          _futura: flags.futura,
          _concluida: flags.concluida,
        };
      }),
    [tarefasPage, hoje],
  );
  const pagedOrdenada = useMemo(() => {
    if (!sortField) return paged;
    const arr = [...paged];
    const mul = sortDir === "desc" ? -1 : 1;
    arr.sort((a, b) => {
      switch (sortField) {
        case "data_vencimento":
          return mul * (a.data_vencimento ?? "9999").localeCompare(b.data_vencimento ?? "9999");
        case "prioridade":
          return (
            mul * ((PRIORIDADE_RANK[a.prioridade] ?? 99) - (PRIORIDADE_RANK[b.prioridade] ?? 99))
          );
        case "status":
          return mul * ((STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99));
        case "responsavel_id":
          return (
            mul *
            (rMap[a.responsavel_id ?? ""] ?? "").localeCompare(rMap[b.responsavel_id ?? ""] ?? "")
          );
        default:
          return 0;
      }
    });
    return arr;
  }, [paged, sortField, sortDir, rMap]);

  // Jornada comercial só das tarefas VISÍVEIS e só quando há UM contato
  // vinculado: com dois ou mais, exibir a jornada de um deles como se fosse a
  // da tarefa induziria a decisão errada. Uma consulta por página (mesmo hook
  // de Atividades e Alta prioridade), nunca uma por linha.
  const contatosParaJornada = useMemo(
    () =>
      paged
        .filter((t) => t.contatos.length === 1 && t.contatos[0].status)
        .map((t) => ({
          id: t.contatos[0].id,
          status: t.contatos[0].status as string,
          responsavel_id: t.contatos[0].responsavel_id ?? null,
          proximo_followup: t.contatos[0].proximo_followup ?? null,
        })),
    [paged],
  );
  const { modeloPorContato, carregandoInteracoes } = useModeloComercialPagina(contatosParaJornada);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Corrige a página se um filtro reduziu o total abaixo da página atual.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [totalPages, page]);
  const safePage = Math.min(page, totalPages);
  const pagedIds = paged.map((t) => t.id);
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

  useEffect(() => setPage(1), [view, fEmpresa, fPrioridade, fResp]);

  const saveMut = useMutation({
    mutationFn: async (p: Partial<Tarefa>) => {
      if (!p.titulo?.trim()) throw new Error("Título é obrigatório");
      // `contatos` não é uma coluna de `tarefas` — nunca deve ir no payload de
      // insert/update (é exatamente esse tipo de campo inexistente no schema que
      // produz o erro "Could not find the 'X' column... in the schema cache").
      // removerFlagsClienteTarefa é uma 2ª camada de defesa contra as decorações
      // _vencida/_hoje/_futura/_concluida (já descartadas ao entrar no diálogo).
      const { contatos, ...tarefaFields } = removerFlagsClienteTarefa(p);
      const contatoIds = (contatos ?? []).map((c) => c.id);
      let tarefaId = p.id;
      if (tarefaId) {
        // GAP corrigido na mesma auditoria: este diálogo geral ("Nova/Editar
        // tarefa") tem Select de Status sempre habilitado — salvar por aqui
        // mudava status/data_vencimento com um .update() direto, sem CAS nem
        // histórico, furando a mesma RPC que toggleMut já usa. Mesmo padrão:
        // se status OU data_vencimento mudaram, delega a transição (RPC) e
        // dispensa qualquer campo comum extra (este diálogo não edita mais
        // nada fora do que a própria RPC já cobre no patch).
        const atual = paged.find((t) => t.id === tarefaId);
        const statusMudou =
          atual && tarefaFields.status !== undefined && tarefaFields.status !== atual.status;
        const prazoMudou =
          atual &&
          tarefaFields.data_vencimento !== undefined &&
          tarefaFields.data_vencimento !== atual.data_vencimento;
        if (atual && (statusMudou || prazoMudou)) {
          const { data, error } = await supabase.rpc("crm_transicao_tarefa", {
            p_tarefa_id: tarefaId,
            p_patch: tarefaFields as never,
            p_status_anterior: statusMudou ? atual.status : undefined,
            p_status_novo: statusMudou ? tarefaFields.status : undefined,
            p_data_vencimento_anterior: (prazoMudou
              ? (atual.data_vencimento ?? undefined)
              : undefined) as string | undefined,
            p_data_vencimento_nova: prazoMudou
              ? (tarefaFields.data_vencimento ?? undefined)
              : undefined,
            p_empresa_id: atual.empresa_id ?? undefined,
            p_responsavel_id: tarefaFields.responsavel_id ?? atual.responsavel_id ?? undefined,
            p_origem_alteracao: "pagina_tarefas",
          });
          if (error) throw error;
          if (!(data as { ok?: boolean } | null)?.ok) {
            throw new Error(
              "Esta tarefa já foi atualizada por outra ação — atualize a tela antes de tentar de novo.",
            );
          }
        } else {
          const { error } = await supabase
            .from("tarefas")
            .update(tarefaFields as never)
            .eq("id", tarefaId);
          if (error) throw error;
        }
      } else {
        // GAP corrigido (2ª auditoria de histórico operacional, 2026-08-25/26,
        // mesmo achado simétrico já corrigido para Oportunidade/Negócio):
        // criação nunca registrava o status inicial em
        // historico_transicoes_tarefa. O Select de Status do diálogo permite
        // criar já como "Concluída" — vale registrar, nunca só assumir
        // "Aberta". Best-effort: criação não tem CAS-worthy race.
        const { data, error } = await supabase
          .from("tarefas")
          .insert(tarefaFields as never)
          .select("id")
          .single();
        if (error) throw error;
        tarefaId = (data as { id: string }).id;
        if (tarefaId && (tarefaFields as { status?: string }).status) {
          const { error: erroHistorico } = await supabase
            .from("historico_transicoes_tarefa")
            .insert({
              tarefa_id: tarefaId,
              empresa_id: (tarefaFields as { empresa_id?: string | null }).empresa_id ?? null,
              status_anterior: null,
              status_novo: (tarefaFields as { status: string }).status,
              responsavel_id:
                (tarefaFields as { responsavel_id?: string | null }).responsavel_id ?? null,
              origem_alteracao: "pagina_tarefas",
            } as never);
          if (erroHistorico)
            console.error(
              "[historico_transicoes_tarefa] falha ao registrar status inicial (não bloqueante)",
              erroHistorico,
            );
        }
      }
      // Sincroniza tarefa_contatos: apaga tudo e reinsere — mesmo padrão de
      // negocios_contatos (negocios/$id.tsx). Nunca mantém duas fontes conflitantes
      // de verdade para o vínculo tarefa-contato.
      const { error: delErr } = await supabase
        .from("tarefa_contatos")
        .delete()
        .eq("tarefa_id", tarefaId);
      if (delErr) throw delErr;
      if (contatoIds.length > 0) {
        const { error: insErr } = await supabase
          .from("tarefa_contatos")
          .insert(contatoIds.map((contato_id) => ({ tarefa_id: tarefaId, contato_id })) as never);
        if (insErr) throw insErr;
      }
    },
    onSuccess: (_data, p) => {
      // Escreve `tarefas` E `tarefa_contatos` (delete+insert acima) — o
      // conjunto único cobre as duas, incluindo ["atividades","tarefa-contatos"],
      // que nenhuma tela invalidava antes de 2026-09-04.
      invalidarCacheTarefas(qc);
      toast.success("Tarefa salva");
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a tarefa.")),
  });
  // ATÔMICO desde 2026-08-25 (3ª auditoria desta tarefa): delega a
  // crm_transicao_tarefa (migration 20260825240000) — CAS em status + INSERT
  // em historico_transicoes_tarefa numa única transação. `t` já é a linha
  // completa da página (nunca precisa de SELECT prévio, ao contrário da
  // versão de useAtividadesData.ts, que só recebe o id).
  const toggleMut = useMutation({
    mutationFn: async (t: Tarefa) => {
      const done = t.status !== "Concluída";
      const statusNovo = done ? "Concluída" : "Aberta";
      const { data, error } = await supabase.rpc("crm_transicao_tarefa", {
        p_tarefa_id: t.id,
        p_patch: { status: statusNovo, concluida_em: done ? new Date().toISOString() : null },
        p_status_anterior: t.status,
        p_status_novo: statusNovo,
        p_empresa_id: t.empresa_id ?? undefined,
        p_responsavel_id: t.responsavel_id ?? undefined,
        p_origem_alteracao: "pagina_tarefas",
      });
      if (error) throw error;
      if (!(data as { ok?: boolean } | null)?.ok) {
        throw new Error(
          "Esta tarefa já foi atualizada por outra ação — atualize a tela antes de tentar de novo.",
        );
      }
    },
    // Update OTIMISTA (2026-08-22, pedido explícito — mesmo padrão de
    // contatos/empresas/oportunidades): sem cache patch nenhum, o botão de
    // concluir/reabrir só refletia a troca depois do round-trip completo —
    // em rede lenta parecia não responder ao clique. Agora a linha muda de
    // estado na hora do clique; onSuccess continua invalidando por trás.
    onMutate: async (t: Tarefa) => {
      const done = t.status !== "Concluída";
      const chave = ["tarefas", "page", queryFiltros] as const;
      const anterior = qc.getQueryData<Tarefa[]>(chave);
      qc.setQueryData<Tarefa[]>(chave, (old) =>
        old?.map((x) =>
          x.id === t.id
            ? {
                ...x,
                status: done ? "Concluída" : "Aberta",
                concluida_em: done ? new Date().toISOString() : null,
              }
            : x,
        ),
      );
      return { anterior, chave };
    },
    onSuccess: (_data, t) => {
      invalidarCacheTarefas(qc);
      // Faltava feedback aqui (achado da auditoria de 2026-08-13) — a mutation
      // reagia visualmente (linha some/reaparece na lista), mas sem toast a
      // ação nunca era CONFIRMADA — mesmo padrão de bulkDelMut abaixo.
      toast.success(t.status !== "Concluída" ? "Tarefa concluída" : "Tarefa reaberta");
    },
    onError: (e: Error, _vars, context) => {
      if (context?.anterior) qc.setQueryData(context.chave, context.anterior);
      toast.error(mensagemErroAmigavel(e, "Não foi possível atualizar a tarefa."));
    },
  });
  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("tarefas").delete().eq("id", id);
      if (error) throw error;
    },
    // Faltava invalidar o Dashboard aqui — as demais mutations desta tela já fazem
    // isso (achado da auditoria de publicação: exclusão individual deixava a
    // contagem de tarefas do Dashboard desatualizada).
    onSuccess: () => {
      invalidarCacheTarefas(qc);
      toast.success("Tarefa removida");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir a tarefa.")),
  });
  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("tarefas").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheTarefas(qc);
      toast.success("Tarefas removidas");
      setSelected(new Set());
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir as tarefas selecionadas.")),
  });

  return (
    <PageShell>
      <PageHeader
        title="Tarefas"
        description={
          isLoading
            ? "Carregando tarefas…"
            : isError
              ? "Erro ao carregar tarefas — tente atualizar a página."
              : undefined
        }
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
                Nova tarefa
              </Button>
            </DialogTrigger>
            <TarefaDialog
              value={editing}
              onChange={setEditing}
              empresas={empresas}
              responsaveis={responsaveis}
              onSubmit={() => editing && saveMut.mutate(editing)}
              saving={saveMut.isPending}
            />
          </Dialog>
        }
      />

      {/* MetricRow (Card único com divisores) substitui Cards separados — mesma
          redução de "cardização" já aplicada no Dashboard e em Indicadores
          Comerciais (refatoração de design system, 2026-09-04).
          "Total" (Parte 2 da tarefa) virou "Abertas" — nome inequívoco (nunca
          mistura em aberto com concluída); "Futuras" ganhou card próprio (não
          tinha nenhum antes, apesar de já existir como aba). Cada card navega
          para a aba equivalente (mesma semântica do filtro, nunca duplicada). */}
      {!isLoading && !isError && (
        <MetricRow cols="grid-cols-2 @lg:grid-cols-3 @4xl:grid-cols-5">
          <MetricTile
            label="Abertas"
            value={metricas.abertas}
            to="/tarefas"
            search={{ view: "aberto" }}
          />
          <MetricTile
            label="Vencem hoje"
            value={metricas.hoje}
            tone="accent"
            to="/tarefas"
            search={{ view: "hoje" }}
          />
          <MetricTile
            label="Atrasadas"
            value={metricas.atrasadas}
            tone={metricas.atrasadas > 0 ? "destructive" : "default"}
            to="/tarefas"
            search={{ view: "atrasadas" }}
          />
          <MetricTile
            label="Futuras"
            value={metricas.futuras}
            to="/tarefas"
            search={{ view: "futuras" }}
          />
          <MetricTile
            label="Concluídas"
            value={metricas.concluidas}
            tone="success"
            to="/tarefas"
            search={{ view: "concluidas" }}
          />
        </MetricRow>
      )}

      {/* Segmented control — escolha mutuamente exclusiva de janela de tempo. */}
      <Tabs value={view} onValueChange={(v) => setView(v as TarefaView)} className="mb-3 mt-3">
        <TabsList variant="segmented" className="flex-wrap">
          {VIEWS.map((v) => (
            <TabsTrigger key={v.key} variant="segmented" value={v.key}>
              {v.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {/* Empresa/Prioridade/Responsável não têm equivalente em coluna/aba — ordenar
          uma coluna não substitui filtrar por um valor exato (auditoria de
          interface executiva). Ficam em "Filtros adicionais", não removidos. */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <OptionalFilters
          open={optFiltersOpen}
          onOpenChange={(o) => {
            if (o) {
              setDraftEmpresa(fEmpresa);
              setDraftPrioridade(fPrioridade);
              setDraftResp(fResp);
            }
            setOptFiltersOpen(o);
          }}
          activeCount={[fEmpresa, fPrioridade, fResp].filter((v) => v !== "all").length}
          onApply={() => {
            setFEmpresa(draftEmpresa);
            setFPrioridade(draftPrioridade);
            setFResp(draftResp);
          }}
          onClear={() => {
            setFEmpresa("all");
            setFPrioridade("all");
            setFResp("all");
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-empresa-tarefa">Empresa</Label>
            <Select value={draftEmpresa} onValueChange={setDraftEmpresa}>
              <SelectTrigger id="opt-filtro-empresa-tarefa">
                <SelectValue placeholder="Empresa" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas empresas</SelectItem>
                {/* Agrupamento virtual (Parte 1 da tarefa) — nunca uma empresa real no
                    banco; filtra tarefas com empresa_id IS NULL (ver aplicarFiltrosTarefas). */}
                <SelectItem value={SEM_EMPRESA}>Sem empresa</SelectItem>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-prioridade-tarefa">Prioridade</Label>
            <Select value={draftPrioridade} onValueChange={setDraftPrioridade}>
              <SelectTrigger id="opt-filtro-prioridade-tarefa">
                <SelectValue placeholder="Prioridade" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas prioridades</SelectItem>
                {PRIORIDADE_EMPRESA.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-resp-tarefa">Responsável</Label>
            <Select value={draftResp} onValueChange={setDraftResp}>
              <SelectTrigger id="opt-filtro-resp-tarefa">
                <SelectValue placeholder="Responsável" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos responsáveis</SelectItem>
                {responsaveis.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </OptionalFilters>
        {fEmpresa !== "all" && (
          <ActiveFilterChip
            label={`Empresa: ${fEmpresa === SEM_EMPRESA ? "Sem empresa" : (eMap[fEmpresa] ?? "—")}`}
            onRemove={() => setFEmpresa("all")}
          />
        )}
        {fPrioridade !== "all" && (
          <ActiveFilterChip
            label={`Prioridade: ${fPrioridade}`}
            onRemove={() => setFPrioridade("all")}
          />
        )}
        {fResp !== "all" && (
          <ActiveFilterChip
            label={`Responsável: ${rMap[fResp] ?? "—"}`}
            onRemove={() => setFResp("all")}
          />
        )}
      </div>

      <BulkActionBar
        count={selected.size}
        label="tarefa"
        onClear={() => setSelected(new Set())}
        onDeleteConfirmed={(onDone) =>
          bulkDelMut.mutate(Array.from(selected), { onSuccess: onDone })
        }
        isPending={bulkDelMut.isPending}
      />

      {/* DataTableShell (auditoria de consolidação, 2026-09-04): esta grade
          nunca teve o contêiner de rolagem próprio que Contatos/Empresas/
          Negócios já tinham — cabeçalho não grudava ao rolar, e uma lista
          longa de tarefas rolava a PÁGINA inteira em vez de só a tabela.
          Mesmo núcleo compartilhado, mesmo comportamento das outras 3 grades. */}
      <DataTableShell>
        <DataTableScrollArea>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    checked={allPagedSelected}
                    aria-label="Selecionar todas"
                    onCheckedChange={toggleAll}
                  />
                </TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Concluir/Reabrir</span>
                </TableHead>
                <TableHead>Tarefa</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Contato / Empresa</TableHead>
                {/* Só quando a tarefa tem exatamente um contato — ver contatosParaJornada.
                  Progressive disclosure (achado real, medido com dados representativos
                  via fixture local de verificação — nunca gravado no banco): Tarefas
                  prioriza EXECUÇÃO (Seção 17 — o quê/quando/para quem/prioridade/estado);
                  contexto comercial adicional como a Jornada é o mais dispensável em
                  telas estreitas. */}
                <TableHead className="hidden @[1250px]:table-cell">Jornada</TableHead>
                <SortableHeader
                  label="Vencimento"
                  active={sortField === "data_vencimento"}
                  direction={sortField === "data_vencimento" ? sortDir : null}
                  onSort={() => handleSort("data_vencimento")}
                />
                <SortableHeader
                  label="Status"
                  active={sortField === "status"}
                  direction={sortField === "status" ? sortDir : null}
                  onSort={() => handleSort("status")}
                />
                <SortableHeader
                  label="Prioridade"
                  active={sortField === "prioridade"}
                  direction={sortField === "prioridade" ? sortDir : null}
                  onSort={() => handleSort("prioridade")}
                />
                <SortableHeader
                  label="Responsável"
                  active={sortField === "responsavel_id"}
                  direction={sortField === "responsavel_id" ? sortDir : null}
                  onSort={() => handleSort("responsavel_id")}
                />
                <TableHead className="w-24">
                  <span className="sr-only">Ações</span>
                </TableHead>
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
                    Erro ao carregar tarefas.{" "}
                    <button
                      type="button"
                      disabled={tarefasRefetching}
                      onClick={() => refetchTarefas()}
                      className="underline hover:no-underline disabled:opacity-50"
                    >
                      {tarefasRefetching ? "Tentando…" : "Tentar novamente"}
                    </button>
                  </TableCell>
                </TableRow>
              )}
              {/* Mensagem ESPECÍFICA da aba ativa (Parte 2 da tarefa — bug real
                corrigido: "Nenhuma tarefa pendente" aparecia mesmo com a aba
                "Hoje" vazia e tarefas futuras abertas na mesma base). Nunca
                repete a contagem das outras abas aqui — o MetricRow acima já
                mostra Abertas/Atrasadas/Hoje/Futuras/Concluídas lado a lado. */}
              {!isLoading && !isError && total === 0 && (
                <TableRow>
                  <TableCell colSpan={11}>
                    <EmptyState icon={CheckCircle2} title={EMPTY_STATE_TITULO_POR_VIEW[view]} />
                  </TableCell>
                </TableRow>
              )}
              {pagedOrdenada.map((t) => (
                <TableRow key={t.id} className={t._vencida ? "bg-destructive/5" : ""}>
                  <TableCell>
                    <Checkbox
                      checked={selected.has(t.id)}
                      aria-label={`Selecionar ${t.titulo}`}
                      onCheckedChange={() => toggleOne(t.id)}
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={toggleMut.isPending}
                      onClick={() => toggleMut.mutate(t)}
                      title={t.status === "Concluída" ? "Reabrir tarefa" : "Concluir tarefa"}
                      aria-label={t.status === "Concluída" ? "Reabrir tarefa" : "Concluir tarefa"}
                    >
                      <Check
                        className={`h-4 w-4 ${t.status === "Concluída" ? "text-success" : "text-muted-foreground"}`}
                      />
                    </Button>
                  </TableCell>
                  <TableCell
                    className={
                      t.status === "Concluída"
                        ? "line-through text-muted-foreground"
                        : "font-medium"
                    }
                  >
                    <div className="flex items-center gap-1 min-w-0">
                      <div className="max-w-[240px] truncate" title={t.titulo}>
                        <TaskLink taskId={t.id} titulo={t.titulo}>
                          {t.titulo}
                        </TaskLink>
                      </div>
                      <IconeObservacaoTarefa taskId={t.id} observacoes={t.observacoes} />
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{t.tipo ?? "—"}</TableCell>
                  <TableCell className="text-sm">
                    {t.contatos.length === 0 && "—"}
                    {t.contatos.length > 0 && (
                      <div
                        className="flex items-center gap-1 flex-wrap"
                        aria-label={formatarContatosResumo(t.contatos)}
                      >
                        <span
                          className="max-w-[160px] truncate inline-block"
                          title={t.contatos[0].nome}
                        >
                          <ContatoNomeLinkedin
                            id={t.contatos[0].id}
                            nome={t.contatos[0].nome}
                            linkedin={t.contatos[0].linkedin}
                            fonte={t.contatos[0].fonte}
                          />
                        </span>
                        {t.contatos.length > 1 && (
                          <span
                            className="text-xs text-muted-foreground shrink-0"
                            title={t.contatos
                              .slice(1)
                              .map((c) => c.nome)
                              .join(", ")}
                          >
                            +{t.contatos.length - 1}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="text-xs text-muted-foreground">
                      {t.empresa_id && eMap[t.empresa_id] ? (
                        <Link
                          to="/empresas/$id"
                          params={{ id: t.empresa_id }}
                          className="hover:underline hover:text-accent"
                        >
                          {eMap[t.empresa_id]}
                        </Link>
                      ) : t.contatos.length > 0 ? (
                        // Contato sem empresa (Parte 1/3 da tarefa) É um contato válido —
                        // nunca mostrar "—" enganoso quando já existe contato vinculado.
                        "Sem empresa"
                      ) : (
                        ""
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="hidden @[1250px]:table-cell">
                    <JornadaCelula
                      modelo={
                        t.contatos.length === 1 ? modeloPorContato[t.contatos[0].id] : undefined
                      }
                      nomePorResponsavel={rMap}
                      carregando={carregandoInteracoes && t.contatos.length === 1}
                      motivoAusencia={
                        t.contatos.length === 0
                          ? "Tarefa sem contato vinculado"
                          : t.contatos.length > 1
                            ? `Tarefa com ${t.contatos.length} contatos — a jornada é de cada um, não da tarefa`
                            : undefined
                      }
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <div className={t._vencida ? "text-destructive font-medium" : ""}>
                      {formatDateBR(t.data_vencimento)}
                    </div>
                    <ActivityBadge
                      vencido={t._vencida}
                      hoje={t._hoje}
                      dias={
                        t._vencida && t.data_vencimento
                          ? diasDeAtraso(t.data_vencimento)
                          : undefined
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <StatusBadge value={t.status} />
                  </TableCell>
                  <TableCell>
                    <PriorityBadge value={t.prioridade} />
                  </TableCell>
                  <TableCell className="text-sm">{rMap[t.responsavel_id ?? ""] ?? "—"}</TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <RowActionsMenu
                        label={t.titulo}
                        onEdit={() => {
                          setEditing(removerFlagsClienteTarefa(t));
                          setOpenDlg(true);
                        }}
                        onDelete={() => setToDelete(t)}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DataTableScrollArea>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          totalItems={total}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </DataTableShell>

      <AlertDialog
        open={!!toDelete}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover tarefa?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete ? `"${toDelete.titulo}" será removida permanentemente.` : ""}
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

function TarefaDialog({
  value,
  onChange,
  empresas,
  responsaveis,
  onSubmit,
  saving,
}: {
  value: Partial<Tarefa> | null;
  onChange: (v: Partial<Tarefa> | null) => void;
  empresas: Empresa[];
  responsaveis: Responsavel[];
  onSubmit: () => void;
  saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Tarefa, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <DialogContent className="max-w-xl">
      <DialogHeader>
        <DialogTitle>{value.id ? "Editar tarefa" : "Nova tarefa"}</DialogTitle>
      </DialogHeader>
      <div className="space-y-4">
        <FormSection title="Identificação">
          <div className="col-span-2">
            <Label htmlFor="tarefa-titulo">Título *</Label>
            <Input
              id="tarefa-titulo"
              value={value.titulo ?? ""}
              onChange={(e) => set("titulo", e.target.value)}
            />
          </div>
          <div>
            <Label id="tarefa-tipo-label">Tipo</Label>
            <Select value={value.tipo ?? ""} onValueChange={(v) => set("tipo", v)}>
              <SelectTrigger aria-labelledby="tarefa-tipo-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIPO_TAREFA.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="tarefa-vencimento">Vencimento</Label>
            <Input
              id="tarefa-vencimento"
              type="date"
              value={value.data_vencimento ?? ""}
              onChange={(e) => set("data_vencimento", e.target.value || null)}
            />
          </div>
          <div>
            <Label id="tarefa-empresa-label">Empresa</Label>
            {/* "Sem empresa" (Parte 1 da tarefa) é um estado DELIBERADO, não a ausência
                de escolha — value.empresa_id é sempre null OU uma empresa real (nunca
                undefined, ver EMPTY acima), então o Select sempre tem valor definido e
                nunca força escolher uma empresa para poder vincular contatos abaixo. O
                sentinel SEM_EMPRESA nunca é persistido: traduzido de volta para null
                aqui mesmo, na borda do onValueChange. */}
            <Select
              value={value.empresa_id ?? SEM_EMPRESA}
              onValueChange={(v) => set("empresa_id", v === SEM_EMPRESA ? null : v)}
            >
              <SelectTrigger aria-labelledby="tarefa-empresa-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_EMPRESA}>Sem empresa</SelectItem>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <Label id="tarefa-contatos-label">Contatos envolvidos</Label>
            <ContatosEnvolvidosField
              empresaId={value.empresa_id}
              value={value.contatos ?? []}
              onChange={(c) => set("contatos", c)}
              labelledBy="tarefa-contatos-label"
            />
          </div>
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Jornada">
          <div>
            <Label id="tarefa-prioridade-label">Prioridade</Label>
            <Select value={value.prioridade ?? "Média"} onValueChange={(v) => set("prioridade", v)}>
              <SelectTrigger aria-labelledby="tarefa-prioridade-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORIDADE_EMPRESA.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label id="tarefa-status-label">Status</Label>
            <Select value={value.status ?? "Aberta"} onValueChange={(v) => set("status", v)}>
              <SelectTrigger aria-labelledby="tarefa-status-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_TAREFA.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <Label id="tarefa-responsavel-label">Responsável comercial</Label>
            <Select
              value={value.responsavel_id ?? "none"}
              onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}
            >
              <SelectTrigger aria-labelledby="tarefa-responsavel-label">
                <SelectValue placeholder="Selecionar" />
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
          <div className="col-span-2">
            <Label htmlFor="tarefa-observacoes">Observações</Label>
            <Textarea
              id="tarefa-observacoes"
              rows={2}
              value={value.observacoes ?? ""}
              onChange={(e) => set("observacoes", e.target.value)}
            />
          </div>
        </FormSection>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>
          {saving ? "Salvando…" : "Salvar"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/**
 * Multi-seleção de contatos envolvidos numa tarefa, restrita ao GRUPO selecionado
 * no formulário — uma empresa real (`empresa_id = X`) OU "Sem empresa"
 * (`empresa_id IS NULL`, agrupamento virtual de UI, nunca uma empresa fictícia no
 * banco — Parte 1 da tarefa). Busca por nome/cargo é feita no cliente sobre a
 * lista já carregada (mesmo padrão do bloco "Contatos envolvidos" de
 * negocios/$id.tsx, adaptado para seleção múltipla dentro de um diálogo em vez
 * de persistir a cada clique — aqui adaptado outra vez para nunca exigir
 * Empresa: um contato sem empresa continua sendo um contato válido).
 */
function ContatosEnvolvidosField({
  empresaId,
  value,
  onChange,
  labelledBy,
}: {
  /** `null` já significa "Sem empresa" (decisão deliberada — ver Select de
   * Empresa em TarefaDialog, sempre com valor definido), nunca "ainda não
   * escolhido". */
  empresaId: string | null | undefined;
  value: ContatoTarefa[];
  onChange: (next: ContatoTarefa[]) => void;
  labelledBy?: string;
}) {
  const [busca, setBusca] = useState("");
  const empresaIdNormalizado = empresaId ?? null;

  // "Sem empresa" busca contatos com empresa_id IS NULL do mesmo jeito que uma
  // empresa real busca os dela — nunca desabilita o campo nem exige Empresa
  // primeiro. Mesmo teto de 300 já usado para o caso "empresa real" (nunca
  // carrega a base inteira de contatos de uma vez).
  const { data: contatosDoGrupo = [], isLoading } = useQuery({
    queryKey: ["tarefa-dialog-contatos-empresa", empresaIdNormalizado],
    queryFn: async () => {
      const base = supabase.from("contatos").select("id,nome,linkedin,cargo");
      const q = empresaIdNormalizado
        ? base.eq("empresa_id", empresaIdNormalizado)
        : base.is("empresa_id", null);
      const { data, error } = await q.order("nome").limit(300);
      if (error) throw error;
      return data as ContatoTarefa[];
    },
  });

  // Grupo trocado (empresa real -> outra empresa real, empresa real -> "Sem
  // empresa" ou vice-versa): descarta da seleção os contatos que não pertencem
  // mais ao grupo atual — nunca mantém silenciosamente um vínculo com contato
  // de outro grupo (Parte 3 do pedido).
  useEffect(() => {
    if (isLoading) return;
    const idsValidos = new Set(contatosDoGrupo.map((c) => c.id));
    const mantidos = value.filter((c) => idsValidos.has(c.id));
    if (mantidos.length !== value.length) {
      onChange(mantidos);
      toast.info(
        `${value.length - mantidos.length} contato(s) removido(s): não pertencem ao grupo selecionado.`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaIdNormalizado, contatosDoGrupo, isLoading]);

  const termo = busca.trim().toLowerCase();
  const filtrados = termo
    ? contatosDoGrupo.filter(
        (c) =>
          c.nome.toLowerCase().includes(termo) || (c.cargo ?? "").toLowerCase().includes(termo),
      )
    : contatosDoGrupo;
  const selecionadosIds = new Set(value.map((c) => c.id));

  const toggle = (c: ContatoTarefa) => {
    onChange(selecionadosIds.has(c.id) ? value.filter((v) => v.id !== c.id) : [...value, c]);
  };

  return (
    <div className="space-y-1.5">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((c) => (
            <span
              key={c.id}
              className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-accent/10 text-accent border border-accent/30"
            >
              {c.nome}
              <button
                type="button"
                onClick={() => toggle(c)}
                title="Remover"
                aria-label={`Remover ${c.nome}`}
                className="hover:opacity-70"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <Input
        aria-label="Buscar contato por nome ou cargo"
        placeholder="Buscar por nome ou cargo…"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        className="h-8 text-sm"
      />
      <div
        role="group"
        aria-labelledby={labelledBy}
        className="border rounded-md max-h-36 overflow-y-auto"
      >
        {isLoading && <div className="text-xs text-muted-foreground p-2">Carregando contatos…</div>}
        {!isLoading && filtrados.length === 0 && (
          <div className="text-xs text-muted-foreground p-2">
            {empresaIdNormalizado
              ? "Nenhum contato encontrado para esta empresa."
              : "Nenhum contato sem empresa encontrado."}
          </div>
        )}
        {!isLoading &&
          filtrados.map((c) => (
            <label
              key={c.id}
              className="flex items-center gap-2 px-2 py-1.5 text-sm hover:bg-muted cursor-pointer"
            >
              <Checkbox checked={selecionadosIds.has(c.id)} onCheckedChange={() => toggle(c)} />
              <span className="truncate">
                {c.nome}
                {c.cargo && <span className="text-muted-foreground"> · {c.cargo}</span>}
              </span>
            </label>
          ))}
      </div>
    </div>
  );
}
