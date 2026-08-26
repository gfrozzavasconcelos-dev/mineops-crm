import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeSearchText, escapeIlike, getLinkedinHref, mensagemErroAmigavel } from "@/lib/crm/format";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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
import { ViewSelector } from "@/components/ViewSelector";
import {
  StatusBadge,
  PriorityBadge,
  SituacaoContatosBadge,
  NegocioResumoBadge,
} from "@/components/StatusBadge";
import { InlineText, InlineSelect, InlineBadgeSelect } from "@/components/InlineEdit";
import { ListPagination } from "@/components/ListPagination";
import { BulkActionBar } from "@/components/BulkActionBar";
import { EmptyState } from "@/components/EmptyState";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { toast } from "sonner";
import { Plus, X, Building2 } from "lucide-react";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import { usePendingKeys } from "@/hooks/usePendingKeys";
import { SEGMENTOS, STATUS_EMPRESA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import {
  contatosStats,
  classificarSituacaoEmpresa,
  type SituacaoContatosEmpresa,
  VIEWS_EMPRESA_COM_AGREGACAO,
  resolverIdsPorViewAgregada,
  isEmpresaNaoMapeada,
} from "@/lib/crm/situacao";
import { getSituacaoNegociosEmpresa } from "@/lib/crm/negocios";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { comSelectVerificacoesAceite } from "@/lib/crm/schemaFlags";
import { EmpresaFormDialog } from "./-EmpresaDialog";
import {
  FilterableColumnHeader,
  MultiSelectFilterList,
  ActiveFilterChip,
} from "@/components/FilterableColumnHeader";
import { parseListaFiltro, serializarListaFiltro, alternarValorLista } from "@/lib/crm/filtros";
import { EMPRESAS_VIEWS, isEmpresaView, type EmpresaView } from "@/lib/crm/views";

// Fonte única de verdade dos filtros de Empresas — mesmo padrão de Contatos
// (tudo na URL via validateSearch/navigate, nenhum useState paralelo). Os
// selects do Card do topo e os cabeçalhos acionáveis leem/escrevem exatamente
// estes campos (ver setFiltro em EmpresasPage).
export type EmpresasSearch = {
  status?: string;
  segmento?: string;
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
  tipo_operacao: string | null;
  porte: string | null;
  website: string | null;
  linkedin: string | null;
  status: string;
  prioridade: string;
  observacoes: string | null;
  responsavel_id: string | null;
  mapeada: boolean;
};
export type Responsavel = { id: string; nome: string; ativo?: boolean };
type ContatoMin = { empresa_id: string | null; status: string };
type NegocioMin = {
  id: string;
  empresa_id: string | null;
  status: string;
  valor_total: number | null;
};

type View = EmpresaView;
const VIEWS = EMPRESAS_VIEWS;
const isView = isEmpresaView;

/** Título/subtítulo contextual das views vindas de cards do Dashboard (Parte 7 do pedido) — texto exato, não o genérico "Filtro: X". */
const VIEW_CONTEXTUAL: Partial<Record<View, { title: string; subtitle: string }>> = {
  "abordagem-em-andamento": {
    title: "Empresas — abordagem em andamento",
    subtitle:
      "Empresas com pelo menos um contato em abordagem em andamento — mensagem enviada, aguardando avanço.",
  },
  "sem-abordagem": {
    title: "Sem abordagem",
    subtitle: "Empresas com contatos mapeados em que nenhum deles tem qualquer evidência de comunicação ativa enviada pela EC.",
  },
  "sem-contatos": {
    title: "Empresas sem contatos",
    subtitle: "Empresas cadastradas sem funcionários associados.",
  },
  "conversa-ativa": {
    title: "Empresas em conversa ativa",
    subtitle: "Empresas com pelo menos um contato em conversa comercial ativa.",
  },
  "sem-conversa-ativa": {
    title: "Empresas sem conversa ativa",
    subtitle: "Empresas sem nenhum contato em conversa comercial ativa no momento.",
  },
  "sem-conexao": {
    title: "Empresas sem conexão",
    subtitle:
      "Empresas com contatos mapeados em que nenhum deles aceitou a conexão ainda.",
  },
  "sem-agendamento": {
    title: "Empresas sem agendamento",
    subtitle: "Empresas com contatos mapeados em que nenhum deles está no status \"Em agendamento\".",
  },
  "nao-mapeadas": {
    title: "Empresas não mapeadas",
    subtitle: 'Empresas cujo status "Mapeada" ainda não foi marcado.',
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
  /** Alterna um valor num campo de filtro cumulativo (mesmo campo = OU) e grava de
   * volta na URL — mesmo padrão de contatos/index.tsx. */
  function toggleFiltroLista(campo: keyof EmpresasSearch, atual: string[], valor: string) {
    setFiltro({ [campo]: serializarListaFiltro(alternarValorLista(atual, valor)) });
  }
  // Status/Segmento/Prioridade/Responsável são filtros CUMULATIVOS: a URL
  // guarda uma lista separada por vírgula e cada campo combina suas opções como OU
  // (Rodada 8, Parte 1 do pedido) — mesmo modelo de contatos/index.tsx.
  const fStatusList = useMemo(() => parseListaFiltro(search.status), [search.status]);
  const fSegmentoList = useMemo(() => parseListaFiltro(search.segmento), [search.segmento]);
  const fPrioridadeList = useMemo(() => parseListaFiltro(search.prioridade), [search.prioridade]);
  const fRespList = useMemo(() => parseListaFiltro(search.responsavelId), [search.responsavelId]);
  const view: View = isView(search.view) ? search.view : "geral";

  // `q` (URL) é a única fonte de verdade da busca — debounce e estado de
  // digitação vivem isolados dentro de <DebouncedSearchInput>, nunca aqui
  // (achado da auditoria de performance: estado de busca no componente da
  // página re-renderiza a tabela inteira a cada tecla).
  const buscaDebounced = search.q ?? "";

  // "new" = formulário em branco; um objeto = editando essa empresa; null =
  // fechado. Estado do RASCUNHO do formulário (cada tecla digitada) vive só
  // dentro de EmpresaFormDialog — aqui só muda ao abrir/fechar (achado de
  // performance de 2026-08-21: "editing" como useState nesta página fazia
  // cada tecla digitada re-renderizar a tabela inteira).
  const [dialogTarget, setDialogTarget] = useState<Empresa | "new" | null>(null);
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
  }, [
    buscaDebounced,
    search.status,
    search.segmento,
    search.prioridade,
    search.responsavelId,
    view,
  ]);

  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => {
      // select "id,nome" (sem "ativo", nunca lido nesta tela) — igual aos ~14
      // outros consumidores de ["responsaveis"] no app. Achado do check-up:
      // como TODOS compartilham a mesma queryKey, quem popular o cache primeiro
      // decide o shape para todo mundo; ter um select divergente aqui era uma
      // armadilha latente (campo `ativo` viraria `undefined` silenciosamente
      // dependendo da ordem de navegação).
      const { data, error } = await supabase
        .from("responsaveis")
        .select("id,nome")
        .order("nome");
      if (error) throw error;
      return data as Responsavel[];
    },
  });
  // Chave ["dashboard","contatos"] preservada por compatibilidade com
  // invalidarCacheContatos()/13 pontos que invalidam por esse nome — mas,
  // desde a agregação server-side do Dashboard (2026-08-26), esta é a ÚNICA
  // tela que ainda usa essa chave/select largo. O Dashboard (src/routes/
  // index.tsx) passou a ter sua PRÓPRIA chave (["dashboard","contatos-status"],
  // select id+status) porque a agregação foi para dentro de
  // dashboard_kpis_agregados — reaproveitar a MESMA chave aqui com um select
  // mais estreito faria esta tela herdar linhas sem prioridade/
  // proximo_followup/empresa_id/verificações (TanStack Query dedupe só pela
  // chave, nunca pelo select — mesma classe de bug já documentada em
  // useResponsavelAtual). "todos os contatos com status" continua necessário
  // aqui para os indicadores por linha + resolução das views sem-abordagem/
  // sem-contatos/sem-conversa-ativa/conversa-ativa (dependem do conjunto de
  // contatos de cada empresa, sem coluna/RPC própria para isso). NUNCA usado
  // para paginar Empresas: a tabela `empresas` em si é buscada só na query
  // paginada abaixo, com .range() real.
  const { data: contatosStatus = [], isLoading: contatosStatusLoading } = useQuery({
    queryKey: ["dashboard", "contatos"],
    queryFn: () =>
      fetchAllRows<ContatoMin>(
        "contatos",
        comSelectVerificacoesAceite("status,prioridade,proximo_followup,empresa_id"),
      ),
  });
  // Indicador de Negócios/Propostas usa EXCLUSIVAMENTE a tabela `negocios` — não confundir
  // com `oportunidades` (avanço comercial inicial, entidade separada).
  const { data: negociosMin = [] } = useQuery({
    queryKey: ["negocios-min"],
    queryFn: () => fetchAllRows<NegocioMin>("negocios", "id,empresa_id,status,valor_total"),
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
  const negociosPorEmpresa = useMemo(() => {
    const map: Record<string, NegocioMin[]> = {};
    negociosMin.forEach((n) => {
      if (!n.empresa_id) return;
      (map[n.empresa_id] ??= []).push(n);
    });
    return map;
  }, [negociosMin]);

  const viewPrecisaAgregacao = VIEWS_EMPRESA_COM_AGREGACAO.has(view);
  // Universo de ids de empresa — buscado sempre que a view ativa é uma das
  // agregadas. Necessário não só para "sem-contatos", mas para QUALQUER view
  // cujo predicado já classifique uma empresa sem nenhum contato como
  // pertencente a ela (ex.: "sem-abordagem" — ver correção em
  // resolverIdsPorViewAgregada, situacao.ts): sem o universo completo de ids,
  // essas empresas nunca apareceriam como chave em `contatosPorEmpresa` e a
  // listagem ficaria com uma contagem menor que o card do Dashboard. select("id")
  // é a mesma técnica já usada no Dashboard para contagens leves — nunca as
  // demais colunas da empresa.
  const { data: todosEmpresaIds = [], isLoading: todosEmpresaIdsLoading } = useQuery({
    queryKey: ["empresas-ids"],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id");
      if (error) throw error;
      return (data ?? []).map((e) => e.id as string);
    },
    enabled: viewPrecisaAgregacao,
  });
  const agregacaoCarregando =
    viewPrecisaAgregacao && (contatosStatusLoading || todosEmpresaIdsLoading);
  // null enquanto a agregação ainda não carregou (evita filtrar com uma lista de
  // ids vazia/incompleta por 1 render e mostrar "0 resultados" à toa); resolvida
  // via resolverIdsPorViewAgregada (situacao.ts) — mesmas regras de negócio de
  // sempre (isEmpresaSemAbordagem/isEmpresaSemContatos/...), só que devolvendo
  // ids em vez de um boolean por empresa, para virar um .in() na query server-side.
  const idsDaViewAgregada = useMemo(() => {
    if (!viewPrecisaAgregacao || agregacaoCarregando) return null;
    return resolverIdsPorViewAgregada(view, contatosPorEmpresa, todosEmpresaIds);
  }, [viewPrecisaAgregacao, agregacaoCarregando, view, contatosPorEmpresa, todosEmpresaIds]);

  const buscaSan = useMemo(() => sanitizeSearchText(buscaDebounced), [buscaDebounced]);

  // Total geral (sem nenhum filtro) — só para o texto "N empresas cadastradas"
  // da view "geral". Quando não há filtro ativo, esse total já é exatamente
  // igual ao `total` filtrado abaixo (mesma query, mesmo resultado) — nesses
  // casos a query fica `enabled: false` e reaproveitamos `total`, evitando
  // repetir a mesma requisição HEAD duas vezes (achado da auditoria de
  // performance). Só busca separado quando view="geral" tem filtro ativo,
  // caso em que os dois números realmente divergem.
  const semFiltrosAtivos =
    !buscaSan &&
    fStatusList.length === 0 &&
    fSegmentoList.length === 0 &&
    fPrioridadeList.length === 0 &&
    fRespList.length === 0;
  const { data: totalEmpresasCadastradas = 0 } = useQuery({
    queryKey: ["empresas-total-count"],
    enabled: view === "geral" && !semFiltrosAtivos,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("empresas")
        .select("id", { count: "exact", head: true });
      if (error) throw error;
      return count ?? 0;
    },
  });

  // Aplica os filtros de WHERE (busca, status, segmento, prioridade,
  // responsável, view) — compartilhado pela contagem e pela busca de linhas,
  // para as duas nunca divergirem sobre o que é "resultado".
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function aplicarFiltrosEmpresas(q: any) {
    if (buscaSan) q = q.ilike("nome", `%${escapeIlike(buscaSan)}%`);
    // Filtros cumulativos — várias opções no MESMO campo combinam como OU (.in()),
    // nunca substituem umas às outras.
    if (fStatusList.length > 0) q = q.in("status", fStatusList);
    if (fSegmentoList.length > 0) q = q.in("segmento", fSegmentoList);
    if (fPrioridadeList.length > 0) q = q.in("prioridade", fPrioridadeList);
    if (fRespList.length > 0) {
      const idsReais = fRespList.filter((v) => v !== "none");
      const semResp = fRespList.includes("none");
      if (semResp && idsReais.length > 0)
        q = q.or(`responsavel_id.is.null,responsavel_id.in.(${idsReais.join(",")})`);
      else if (semResp) q = q.is("responsavel_id", null);
      else q = q.in("responsavel_id", idsReais);
    }

    switch (view) {
      case "prioridade-alta":
        q = q.eq("prioridade", "Alta");
        break;
      case "em-mapeamento":
        q = q.eq("status", "Em mapeamento");
        break;
      case "abordagem-iniciada":
        q = q.eq("status", "Abordagem iniciada");
        break;
      case "em-relacionamento":
        q = q.eq("status", "Em relacionamento");
        break;
      case "oportunidade-aberta":
        q = q.eq("status", "Oportunidade aberta");
        break;
      case "cliente":
        q = q.eq("status", "Cliente");
        break;
      case "sem-fit":
        q = q.eq("status", "Sem fit");
        break;
      case "sem-abordagem":
      case "sem-contatos":
      case "sem-conversa-ativa":
      case "conversa-ativa":
      case "abordagem-em-andamento":
      case "sem-conexao":
      case "sem-agendamento":
        // idsDaViewAgregada não é null aqui (query só fica enabled quando resolvido)
        // nem vazio (tratado no early-return de cada queryFn abaixo).
        q = q.in("id", idsDaViewAgregada as string[]);
        break;
      case "nao-mapeadas":
        // Coluna própria de empresas (não depende de contatos) — filtro direto,
        // sem agregação. NOT NULL DEFAULT false no banco, mas o .or() também
        // cobre um eventual null defensivamente (isEmpresaNaoMapeada, situacao.ts).
        q = q.or("mapeada.is.null,mapeada.eq.false");
        break;
    }
    return q;
  }

  const filtrosSemPagina = {
    buscaSan,
    fStatusList,
    fSegmentoList,
    fPrioridadeList,
    fRespList,
    view,
    idsDaViewAgregada,
  };
  const empresasQueryEnabled = !viewPrecisaAgregacao || idsDaViewAgregada !== null;
  const listaVaziaPorViewAgregada =
    viewPrecisaAgregacao && idsDaViewAgregada !== null && idsDaViewAgregada.length === 0;

  // Contagem separada da busca de linhas — recalcula só quando os FILTROS mudam,
  // nunca ao virar de página (achado da auditoria de performance: count:"exact"
  // embutido na query paginada recontava a tabela a cada .range() novo, mesmo o
  // total não tendo mudado). `head: true` nunca transfere linhas, só o número.
  const { data: total = 0, isLoading: totalLoading } = useQuery({
    queryKey: ["empresas", "total", filtrosSemPagina],
    placeholderData: keepPreviousData,
    enabled: empresasQueryEnabled,
    queryFn: async ({ signal }) => {
      if (listaVaziaPorViewAgregada) return 0;
      const q = aplicarFiltrosEmpresas(
        supabase.from("empresas").select("id", { count: "exact", head: true }).abortSignal(signal),
      );
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  });

  const queryFiltros = { page, ...filtrosSemPagina };

  const {
    data: empresasPage = [],
    isLoading: empresasLoading,
    isError,
    isRefetching: empresasRefetching,
    refetch: refetchEmpresas,
  } = useQuery({
    queryKey: ["empresas", "page", queryFiltros],
    placeholderData: keepPreviousData,
    // Views agregadas só podem resolver a query quando idsDaViewAgregada já foi
    // calculado (não-null) — evita disparar a busca paginada com um filtro
    // incompleto (e mostrar "0 resultados" por 1 frame) enquanto a agregação
    // de contatos ainda está carregando.
    enabled: empresasQueryEnabled,
    queryFn: async ({ signal }) => {
      // Views agregadas com lista vazia = nenhuma empresa casa — responde sem
      // round-trip ao Supabase (evita ambiguidade de .in("id", []) no PostgREST).
      if (listaVaziaPorViewAgregada) return [] as Empresa[];
      // select() explícito (não "*"): created_at/updated_at não são lidos em nenhum
      // lugar desta tela nem do EmpresaDialog — todas as demais colunas são exibidas,
      // filtradas ou editadas.
      const q = aplicarFiltrosEmpresas(
        supabase
          .from("empresas")
          .select(
            "id,nome,pais,estado,segmento,tipo_operacao,porte,website,linkedin,status,prioridade,observacoes,responsavel_id,mapeada",
          )
          .abortSignal(signal),
      );

      const from = (page - 1) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await q.order("nome").order("id").range(from, to);
      if (error) throw error;
      return data as Empresa[];
    },
  });

  const isLoading = empresasLoading || totalLoading || agregacaoCarregando;

  // Coluna "Situação" — calculada exclusivamente a partir dos mesmos grupos de
  // contato que alimentam os cards da página individual da Empresa (ver
  // classificarSituacaoEmpresa em situacao.ts: reusa isEmpresaEmConversaAtiva/
  // isEmpresaComAbordagemEmAndamento, nunca o campo `status` da própria empresa).
  // Não é um campo salvo na empresa, então não é editável aqui. Calculada só
  // para a página atual (≤ PAGE_SIZE linhas) — nunca para a base inteira.
  const situacaoContatosPorEmpresa = useMemo(() => {
    const map: Record<string, SituacaoContatosEmpresa> = {};
    empresasPage.forEach((e) => {
      map[e.id] = classificarSituacaoEmpresa(contatosPorEmpresa[e.id] ?? []);
    });
    return map;
  }, [empresasPage, contatosPorEmpresa]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Corrige a página se um filtro reduziu o total abaixo da página atual (mesmo padrão de contatos/index.tsx).
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [totalPages, page]);
  const safePage = Math.min(page, totalPages);
  const paged = empresasPage;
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

  const fieldMut = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Empresa> }) => {
      const { error } = await supabase
        .from("empresas")
        .update(patch as never)
        .eq("id", id);
      if (error) throw error;
    },
    // Update OTIMISTA (mesmo padrão de contatos/index.tsx, 2026-08-22, pedido
    // explícito): sem isto, todo dropdown inline (segmento/status/prioridade/
    // responsável/mapeada) só refletia a troca depois de um round-trip
    // completo (grava -> invalida -> refetch) — em rede lenta parecia
    // "travar"/"não registrar na hora" a cada clique. A linha muda na hora do
    // clique; onSuccess continua invalidando por trás para eventual
    // consistência (nunca finge que o servidor confirmou antes de confirmar).
    onMutate: async ({ id, patch }) => {
      const chavePagina = ["empresas", "page", queryFiltros] as const;
      const anterior = qc.getQueryData<Empresa[]>(chavePagina);
      qc.setQueryData<Empresa[]>(chavePagina, (old) =>
        old?.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      );
      return { anterior, chavePagina };
    },
    onError: (e: Error, _vars, context) => {
      if (context?.anterior) qc.setQueryData(context.chavePagina, context.anterior);
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a alteração."));
    },
    onSuccess: (_data, { id }) => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      // Só invalida "empresas" — este arquivo só grava na tabela empresas, não em
      // contatos/tarefas/oportunidades/negocios (ver mesma nota em contatos/index.tsx).
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
      // Ver comentário equivalente em EmpresaFormDialog (-EmpresaDialog.tsx).
      qc.invalidateQueries({ queryKey: ["empresa", id] });
      toast.success("Salvo");
    },
  });

  // Mesmo padrão de contatos/index.tsx (achado da auditoria global): antes,
  // fieldMut.isPending desabilitava a mesma célula em TODAS as linhas enquanto
  // qualquer uma estivesse salvando — editar o Segmento da empresa A travava
  // momentaneamente o Status da empresa B.
  const salvandoCampo = usePendingKeys();
  function salvarCampo(empresaId: string, campo: string, patch: Partial<Empresa>) {
    const chave = `${empresaId}:${campo}`;
    salvandoCampo.add(chave);
    fieldMut.mutate({ id: empresaId, patch }, { onSettled: () => salvandoCampo.remove(chave) });
  }

  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("empresas").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      // Só invalida "empresas" — este arquivo só grava na tabela empresas, não em
      // contatos/tarefas/oportunidades/negocios (ver mesma nota em contatos/index.tsx).
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
      qc.invalidateQueries({ queryKey: ["empresas-total-count"] });
      qc.invalidateQueries({ queryKey: ["empresas-ids"] });
      qc.invalidateQueries({ queryKey: ["empresa", id] });
      toast.success("Empresa removida");
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível excluir a empresa.")),
  });

  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("empresas").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: (_data, ids) => {
      qc.invalidateQueries({ queryKey: ["empresas"] });
      // Só invalida "empresas" — este arquivo só grava na tabela empresas, não em
      // contatos/tarefas/oportunidades/negocios (ver mesma nota em contatos/index.tsx).
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
      qc.invalidateQueries({ queryKey: ["empresas-total-count"] });
      qc.invalidateQueries({ queryKey: ["empresas-ids"] });
      ids.forEach((id) => qc.invalidateQueries({ queryKey: ["empresa", id] }));
      toast.success("Empresas removidas");
      setSelected(new Set());
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível excluir as empresas selecionadas.")),
  });

  // Chips de filtro ativo — mesma fonte de verdade (search/URL) usada pelos
  // cabeçalhos e pelo Card do topo. Mesmo padrão de Contatos/index.tsx.
  const chips = useMemo(() => {
    const list: { key: string; label: string; onRemove: () => void }[] = [];
    // Cada opção selecionada de um campo cumulativo é o SEU PRÓPRIO chip — removível
    // individualmente, sem afetar as demais opções do mesmo campo (Parte 1 do pedido).
    fStatusList.forEach((v) =>
      list.push({
        key: `status-${v}`,
        label: `Status: ${v}`,
        onRemove: () => toggleFiltroLista("status", fStatusList, v),
      }),
    );
    fSegmentoList.forEach((v) =>
      list.push({
        key: `segmento-${v}`,
        label: `Segmento: ${v}`,
        onRemove: () => toggleFiltroLista("segmento", fSegmentoList, v),
      }),
    );
    fPrioridadeList.forEach((v) =>
      list.push({
        key: `prioridade-${v}`,
        label: `Prioridade: ${v}`,
        onRemove: () => toggleFiltroLista("prioridade", fPrioridadeList, v),
      }),
    );
    fRespList.forEach((v) =>
      list.push({
        key: `resp-${v}`,
        label: `Responsável: ${v === "none" ? "Sem responsável" : (respMap[v] ?? "—")}`,
        onRemove: () => toggleFiltroLista("responsavelId", fRespList, v),
      }),
    );
    // Chip de "view" removido: o próprio ViewSelector já mostra a visão ativa
    // no botão ("Visão: X") — um chip repetiria a mesma informação (achado da
    // limpeza de interface). "Limpar todos" continua voltando view para geral.
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fStatusList, fSegmentoList, fPrioridadeList, fRespList, view, respMap]);

  function limparTodosFiltros() {
    setFiltro({
      status: undefined,
      segmento: undefined,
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
                ? `${VIEW_CONTEXTUAL[view]!.subtitle} · ${total} exibidas`
                : view === "geral"
                  ? `${semFiltrosAtivos ? total : totalEmpresasCadastradas} empresas cadastradas · ${total} exibidas`
                  : `Filtro: ${VIEWS.find((v) => v.key === view)?.label} · ${total} exibidas`
        }
        actions={
          <>
            <Button onClick={() => setDialogTarget("new")}>
              <Plus className="h-4 w-4 mr-1" /> Nova empresa
            </Button>
            <EmpresaFormDialog
              target={dialogTarget}
              onOpenChange={(o) => {
                if (!o) setDialogTarget(null);
              }}
              responsaveis={responsaveis}
            />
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

      <div className="mb-4">
        <ViewSelector views={VIEWS} value={view} onChange={changeView} />
      </div>

      {/* Status/Segmento/Prioridade/Responsável saíram da faixa fixa: já são
          filtráveis pelo cabeçalho de cada coluna (FilterableColumnHeader, abaixo)
          e aparecem como chip quando ativos — manter aqui era uma duplicação exata
          do mesmo estado (achado da auditoria de interface executiva). */}
      <div className="mb-4 max-w-sm">
        <DebouncedSearchInput
          placeholder="Buscar empresa…"
          value={buscaDebounced}
          onDebouncedChange={(v) => setFiltro({ q: v.trim() ? v : undefined })}
        />
      </div>

      <BulkActionBar
        count={selected.size}
        label="empresa"
        onClear={() => setSelected(new Set())}
        onDeleteConfirmed={(onDone) => bulkDelMut.mutate(Array.from(selected), { onSuccess: onDone })}
        isPending={bulkDelMut.isPending}
      />

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <Checkbox checked={allPagedSelected} aria-label="Selecionar todas" onCheckedChange={toggleAll} />
              </TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Segmento"
                  active={fSegmentoList.length > 0}
                  onClear={() => setFiltro({ segmento: undefined })}
                >
                  {() => (
                    <MultiSelectFilterList
                      values={fSegmentoList}
                      options={SEGMENTOS.map((s) => ({ value: s, label: s }))}
                      onToggle={(v) => toggleFiltroLista("segmento", fSegmentoList, v)}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>País/UF</TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Status"
                  active={fStatusList.length > 0}
                  onClear={() => setFiltro({ status: undefined })}
                >
                  {() => (
                    <MultiSelectFilterList
                      values={fStatusList}
                      options={STATUS_EMPRESA.map((s) => ({ value: s, label: s }))}
                      onToggle={(v) => toggleFiltroLista("status", fStatusList, v)}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Prioridade"
                  active={fPrioridadeList.length > 0}
                  onClear={() => setFiltro({ prioridade: undefined })}
                >
                  {() => (
                    <MultiSelectFilterList
                      values={fPrioridadeList}
                      options={PRIORIDADE_EMPRESA.map((p) => ({ value: p, label: p }))}
                      onToggle={(v) => toggleFiltroLista("prioridade", fPrioridadeList, v)}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead>Situação</TableHead>
              <TableHead>Negócios</TableHead>
              <TableHead className="text-center">Mapeada</TableHead>
              <TableHead>
                <FilterableColumnHeader
                  label="Responsável"
                  active={fRespList.length > 0}
                  onClear={() => setFiltro({ responsavelId: undefined })}
                >
                  {() => (
                    <MultiSelectFilterList
                      values={fRespList}
                      options={[
                        { value: "none", label: "Sem responsável" },
                        ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                      ]}
                      onToggle={(v) => toggleFiltroLista("responsavelId", fRespList, v)}
                    />
                  )}
                </FilterableColumnHeader>
              </TableHead>
              <TableHead className="w-24"><span className="sr-only">Ações</span></TableHead>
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
                  Erro ao carregar empresas.{" "}
                  <button
                    type="button"
                    disabled={empresasRefetching}
                    onClick={() => refetchEmpresas()}
                    className="underline hover:no-underline disabled:opacity-50"
                  >
                    {empresasRefetching ? "Tentando…" : "Tentar novamente"}
                  </button>
                </TableCell>
              </TableRow>
            )}
            {!isLoading && !isError && total === 0 && (
              <TableRow>
                <TableCell colSpan={11}>
                  <EmptyState
                    icon={Building2}
                    title="Nenhuma empresa encontrada."
                    description="Ajuste os filtros ou cadastre uma nova empresa."
                  />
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
                      aria-label={`Selecionar ${e.nome}`}
                      onCheckedChange={() => toggleOne(e.id)}
                    />
                  </TableCell>
                  <TableCell className="max-w-[220px]">
                    <Link
                      to="/empresas/$id"
                      params={{ id: e.id }}
                      title={e.nome}
                      className="block truncate font-medium hover:underline hover:text-accent"
                    >
                      {e.nome}
                    </Link>
                    <div className="text-xs text-muted-foreground truncate">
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
                    {getLinkedinHref(e.linkedin) && (
                      <a
                        href={getLinkedinHref(e.linkedin)!}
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
                      disabled={salvandoCampo.has(`${e.id}:segmento`)}
                      ariaLabel={`Alterar segmento de ${e.nome}`}
                      onSave={(v) => salvarCampo(e.id, "segmento", { segmento: v })}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <InlineText
                      value={[e.pais, e.estado].filter(Boolean).join(" / ") || null}
                      placeholder="—"
                      disabled={salvandoCampo.has(`${e.id}:pais_estado`)}
                      onSave={(v) => {
                        const [pais, estado] = v.split("/").map((s) => s.trim());
                        salvarCampo(e.id, "pais_estado", { pais: pais || null, estado: estado || null });
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <InlineBadgeSelect
                      value={e.status}
                      options={STATUS_EMPRESA}
                      renderBadge={(v) => <StatusBadge value={v} />}
                      disabled={salvandoCampo.has(`${e.id}:status`)}
                      ariaLabel={`Alterar status de ${e.nome}`}
                      onSave={(v) => salvarCampo(e.id, "status", { status: v })}
                    />
                  </TableCell>
                  <TableCell>
                    <InlineBadgeSelect
                      value={e.prioridade}
                      options={PRIORIDADE_EMPRESA}
                      renderBadge={(v) => <PriorityBadge value={v} />}
                      disabled={salvandoCampo.has(`${e.id}:prioridade`)}
                      ariaLabel={`Alterar prioridade de ${e.nome}`}
                      onSave={(v) => salvarCampo(e.id, "prioridade", { prioridade: v })}
                    />
                  </TableCell>
                  <TableCell>
                    <span title="Situação calculada automaticamente a partir dos contatos vinculados (mesma classificação dos cards da página da empresa) — não é editável diretamente.">
                      <SituacaoContatosBadge
                        value={situacaoContatosPorEmpresa[e.id] ?? "SEM ABORDAGEM"}
                      />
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
                  <TableCell className="text-center">
                    <Checkbox
                      checked={!isEmpresaNaoMapeada(e)}
                      title="Marcar/desmarcar como mapeada"
                      aria-label={`Marcar/desmarcar ${e.nome} como mapeada`}
                      disabled={salvandoCampo.has(`${e.id}:mapeada`)}
                      onCheckedChange={(c) => salvarCampo(e.id, "mapeada", { mapeada: !!c })}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <InlineSelect
                      value={e.responsavel_id ?? "none"}
                      options={[
                        { value: "none", label: "—" },
                        ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                      ]}
                      ariaLabel={`Alterar responsável de ${e.nome}`}
                      disabled={salvandoCampo.has(`${e.id}:responsavel_id`)}
                      onSave={(v) => salvarCampo(e.id, "responsavel_id", { responsavel_id: v === "none" ? null : v })}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <RowActionsMenu
                        label={e.nome}
                        onEdit={() => setDialogTarget(e)}
                        onDelete={() => setToDelete(e)}
                      />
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
          totalItems={total}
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
              disabled={delMut.isPending}
              onClick={() => {
                // Só fecha no onSuccess (achado da auditoria global).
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
