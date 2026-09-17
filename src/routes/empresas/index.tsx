import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  sanitizeSearchText,
  escapeIlike,
  getLinkedinHref,
  mensagemErroAmigavel,
} from "@/lib/crm/format";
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
import { Checkbox } from "@/components/ui/checkbox";
import { ViewSelector } from "@/components/ViewSelector";
import { StatusBadge, PriorityBadge, NegocioResumoBadge } from "@/components/StatusBadge";
import { InlineText, InlineSelect, InlineBadgeSelect } from "@/components/InlineEdit";
import { ListPagination } from "@/components/ListPagination";
import { DataTableShell, DataTableScrollArea } from "@/components/DataTableShell";
import { BulkActionBar } from "@/components/BulkActionBar";
import { EmptyState } from "@/components/EmptyState";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { toast } from "sonner";
import { Plus, Building2 } from "lucide-react";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import { usePendingKeys } from "@/hooks/usePendingKeys";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { SEGMENTOS, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import {
  contatosStats,
  statusComercialEmpresa,
  type StatusAbordagem,
  VIEWS_EMPRESA_COM_AGREGACAO,
  resolverIdsPorViewAgregada,
  resolverIdsPorStatusContato,
  resolverIdsEmpresasSemAbordagemAtual,
  resolverIdsEmpresasSemAgendamentoAtual,
  resolverIdsEmpresasSemConexao,
  isEmpresaNaoMapeada,
  STATUS_ABORDAGEM_OFICIAIS,
} from "@/lib/crm/situacao";
import {
  agruparHistoricoPorContato,
  filtrarContatosQueAlcancaramEtapa,
} from "@/lib/crm/indicadores";
import { useHistoricoTransicoesDeContatos } from "@/hooks/useHistoricoTransicoes";
import { getSituacaoNegociosEmpresa } from "@/lib/crm/negocios";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { invalidarCacheEmpresas } from "@/lib/crm/cacheKeys";
import { EmpresaFormDialog } from "./-EmpresaDialog";
import { FilterableColumnHeader, MultiSelectFilterList } from "@/components/FilterableColumnHeader";
import { ActiveFiltersRow } from "@/components/ActiveFilters";
import { parseListaFiltro, serializarListaFiltro, alternarValorLista } from "@/lib/crm/filtros";
import { EMPRESAS_VIEWS, isEmpresaView, type EmpresaView } from "@/lib/crm/views";

// Fonte única de verdade dos filtros de Empresas — mesmo padrão de Contatos
// (tudo na URL via validateSearch/navigate, nenhum useState paralelo). Os
// selects do Card do topo e os cabeçalhos acionáveis leem/escrevem exatamente
// estes campos (ver setFiltro em EmpresasPage).
export type EmpresasSearch = {
  segmento?: string;
  prioridade?: string;
  responsavelId?: string;
  /** Status REAL de Contato (STATUS_ABORDAGEM_OFICIAIS, situacao.ts) — filtro
   * cumulativo (OR): empresa com pelo menos um contato em qualquer um dos
   * status selecionados. Substitui as antigas views genéricas "Abordagem em
   * andamento"/"Sem abordagem"/"Com conversa ativa"/etc. (removidas em
   * 2026-09-12, a pedido explícito do usuário) — nunca uma segunda lista de
   * status hardcoded, sempre os mesmos 9 status oficiais. */
  statusContato?: string;
  q?: string;
  view?: string;
};

export const Route = createFileRoute("/empresas/")({
  component: EmpresasPage,
  validateSearch: (search: Record<string, unknown>): EmpresasSearch => ({
    segmento: typeof search.segmento === "string" ? search.segmento : undefined,
    prioridade: typeof search.prioridade === "string" ? search.prioridade : undefined,
    responsavelId: typeof search.responsavelId === "string" ? search.responsavelId : undefined,
    statusContato: typeof search.statusContato === "string" ? search.statusContato : undefined,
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

/** Título/subtítulo contextual das views vindas de cards do Dashboard (Parte 7 do pedido) — texto exato, não o genérico "Filtro: X".
 * "abordagem-em-andamento"/"conversa-ativa"/"sem-conversa-ativa" removidas
 * (2026-09-12) e continuam removidas: eram os agrupamentos genéricos por trás
 * dessas views — ver comentário em views.ts. "sem-abordagem"/"sem-conexao"/
 * "sem-agendamento" foram removidas no mesmo momento mas REINTRODUZIDAS em
 * 2026-09-16 com semântica precisa (isEmpresaSemAbordagemAtual/
 * isEmpresaSemAgendamentoAtual/isEmpresaSemConexao, situacao.ts) — textos
 * abaixo descrevem exatamente essa regra, nunca a antiga generalização. */
const VIEW_CONTEXTUAL: Partial<Record<View, { title: string; subtitle: string }>> = {
  "sem-contatos": {
    title: "Empresas sem contatos",
    subtitle: "Empresas cadastradas sem funcionários associados.",
  },
  "nao-mapeadas": {
    title: "Empresas não mapeadas",
    subtitle: 'Empresas cujo status "Mapeada" ainda não foi marcado.',
  },
  "sem-abordagem": {
    title: "Empresas sem abordagem",
    subtitle: 'Empresas em que nenhum contato está HOJE com o status "Em nutrição".',
  },
  "sem-conexao": {
    title: "Empresas sem conexão",
    subtitle:
      "Empresas em que nenhum contato está conectado hoje nem há evidência histórica de conexão alcançada antes de uma perda.",
  },
  "sem-agendamento": {
    title: "Empresas sem agendamento",
    subtitle: 'Empresas em que nenhum contato está HOJE com o status "Em agendamento".',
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
  // Segmento/Prioridade/Responsável são filtros CUMULATIVOS: a URL
  // guarda uma lista separada por vírgula e cada campo combina suas opções como OU
  // (Rodada 8, Parte 1 do pedido) — mesmo modelo de contatos/index.tsx.
  const fSegmentoList = useMemo(() => parseListaFiltro(search.segmento), [search.segmento]);
  const fPrioridadeList = useMemo(() => parseListaFiltro(search.prioridade), [search.prioridade]);
  const fRespList = useMemo(() => parseListaFiltro(search.responsavelId), [search.responsavelId]);
  // Status REAL de Contato (STATUS_ABORDAGEM_OFICIAIS) — mesmo padrão
  // cumulativo dos demais campos acima, resolvido via resolverIdsPorStatusContato
  // (situacao.ts) mais abaixo, já que depende de agregação de contatos (sem
  // coluna própria em `empresas`, ver mesmo racional de idsDaViewAgregada).
  const fStatusContatoList = useMemo(
    () => parseListaFiltro(search.statusContato),
    [search.statusContato],
  );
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
    search.segmento,
    search.prioridade,
    search.responsavelId,
    search.statusContato,
    view,
  ]);

  const { data: responsaveis = [] } = useResponsaveis();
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
    // `parallelCount` (auditoria de performance transversal): sem filtro,
    // sempre a tabela inteira (4.298 linhas hoje, 5 páginas) — mesmo critério
    // já aplicado em Contatos/Atividades/Dashboard.
    //
    // SELECT ENXUTO (auditoria de performance, 2026-09-05 — medido ao vivo):
    // esta query trazia 6 colunas (`status,prioridade,proximo_followup,
    // empresa_id` + as 2 de verificação de aceite) das 4.298 linhas, mas
    // `ContatoMin` (o tipo desta tela) só tem `empresa_id` e `status`, e os
    // três únicos consumidores — `contatosStats`, `statusComercialEmpresa` e
    // `resolverIdsPorViewAgregada` — leem SOMENTE `status`. As outras 4
    // colunas eram baixadas e descartadas em toda visita a /empresas
    // (~60% do payload desta query). Nenhum outro `useQuery` DEFINE a chave
    // ["dashboard","contatos"] (os demais pontos só a invalidam — ver
    // cacheKeys.ts), então estreitar aqui não deixa nenhuma tela herdando
    // linhas incompletas do cache: é exatamente o risco descrito no comentário
    // acima, e ele não se aplica quando só existe UM produtor da chave.
    //
    // `staleTime` (mesma auditoria): sem ele o default é 0, então TODA entrada
    // em /empresas rebaixava as 4.298 linhas outra vez (5 requests; a mais
    // lenta medida em ~2,8s) — inclusive só ao voltar da página de uma
    // empresa. 2min é a mesma janela já usada pelo dataset compacto de
    // /contatos; as mutações continuam invalidando explicitamente
    // (invalidarCacheContatos), e `staleTime` nunca bloqueia invalidação — só
    // evita o refetch automático por remontagem.
    staleTime: 2 * 60_000,
    queryFn: () =>
      fetchAllRows<ContatoMin>("contatos", "empresa_id,status", undefined, {
        parallelCount: true,
      }),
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
  // Universo de ids de empresa — buscado sempre que a view ativa é a única
  // agregada que resta ("sem-contatos"): precisa saber quais empresas não têm
  // NENHUMA linha em `contatosPorEmpresa`. select("id") é a mesma técnica já
  // usada no Dashboard para contagens leves — nunca as demais colunas da empresa.
  const { data: todosEmpresaIds = [], isLoading: todosEmpresaIdsLoading } = useQuery({
    queryKey: ["empresas-ids"],
    // fetchAllRows (auditoria de métricas, 2026-09-02): `.select()` puro sem
    // `.range()` trunca em 1000 linhas (teto padrão do PostgREST) — mesma
    // classe de bug já corrigida nas outras consultas desta página (linhas
    // acima). Universo incompleto de ids faria "sem-contatos" sub-contar
    // empresas reais acima de 1000 linhas.
    queryFn: async () => (await fetchAllRows<{ id: string }>("empresas", "id")).map((e) => e.id),
    enabled: viewPrecisaAgregacao,
  });
  const agregacaoCarregando =
    viewPrecisaAgregacao && (contatosStatusLoading || todosEmpresaIdsLoading);
  // null enquanto a agregação ainda não carregou (evita filtrar com uma lista de
  // ids vazia/incompleta por 1 render e mostrar "0 resultados" à toa); resolvida
  // via resolverIdsPorViewAgregada (situacao.ts).
  const idsDaViewAgregada = useMemo(() => {
    if (!viewPrecisaAgregacao || agregacaoCarregando) return null;
    return resolverIdsPorViewAgregada(view, contatosPorEmpresa, todosEmpresaIds);
  }, [viewPrecisaAgregacao, agregacaoCarregando, view, contatosPorEmpresa, todosEmpresaIds]);

  // Filtro "Status do contato" (multisseleção sobre STATUS_ABORDAGEM_OFICIAIS,
  // ver cabeçalho da coluna "Status" abaixo — antiga "Situação", renomeada
  // visualmente em 2026-09-16, mesma implementação) e views "sem-abordagem"/
  // "sem-conexao"/"sem-agendamento" (2026-09-16, REINTRODUZIDAS com semântica
  // precisa — ver VIEW_CONTEXTUAL acima e situacao.ts) — drill-down exato dos
  // 3 cards equivalentes do Dashboard (routes/index.tsx): as duas telas
  // chamam as MESMAS funções de situacao.ts sobre os dados que cada uma já
  // carrega, nunca uma segunda regra.
  //
  // "Não conectado" (opção do filtro "Status", antiga "Situação") e a view "sem-conexao" são a
  // ÚNICA parte deste bloco que precisa de evidência HISTÓRICA de conexão
  // (bug real corrigido em 2026-09-16, decisão explícita do usuário):
  // `isEmpresaSemConexao` (situacao.ts) não é `contato.status === "Não
  // conectado"` isolado — uma empresa com um contato "Não conectado" e outro
  // claramente conectado NUNCA deve aparecer aqui. As demais 8 opções do
  // filtro e as views "sem-abordagem"/"sem-agendamento" são estado ATUAL puro,
  // resolvido só com `contatosPorEmpresa` (já carregado incondicionalmente).
  const statusContatoAtivo = fStatusContatoList.length > 0;
  const statusContatoIncluiNaoConectado = fStatusContatoList.includes("Não conectado");
  // Busca ESTREITADA (só contatos "Perdido", só quando realmente precisa),
  // mesmo princípio de useHistoricoTransicoesDeContatos (auditoria de
  // 2026-09-10, ver hook).
  const precisaEvidenciaHistoricaDeConexao =
    view === "sem-conexao" || statusContatoIncluiNaoConectado;
  const { data: perdidosComEmpresa = [], isLoading: perdidosComEmpresaLoading } = useQuery({
    queryKey: ["empresas", "perdidos-para-conexao"],
    enabled: precisaEvidenciaHistoricaDeConexao,
    queryFn: () =>
      fetchAllRows<{ id: string; empresa_id: string | null }>("contatos", "id,empresa_id", (q) =>
        q.eq("status", "Perdido"),
      ),
  });
  const idsContatosPerdidos = useMemo(
    () => (precisaEvidenciaHistoricaDeConexao ? perdidosComEmpresa.map((c) => c.id) : []),
    [precisaEvidenciaHistoricaDeConexao, perdidosComEmpresa],
  );
  const historicoPerdidosQ = useHistoricoTransicoesDeContatos(idsContatosPerdidos);
  const conexaoHistoricaCarregando =
    precisaEvidenciaHistoricaDeConexao &&
    (perdidosComEmpresaLoading || historicoPerdidosQ.isLoading);
  // Ids de empresa com pelo menos 1 contato "Perdido" cujo histórico real
  // prova conexão alcançada ANTES da perda — mesma técnica de
  // routes/index.tsx (empresaIdsComEvidenciaHistoricaDeConexao), reaproveitada
  // aqui, nunca duplicada como uma segunda régua independente. Consumida
  // tanto pela view "sem-conexao" (idsPorEstadoAtualEmpresa) quanto pela opção
  // "Não conectado" do filtro "Status" (idsPorStatusContato, abaixo).
  const empresaIdsComEvidenciaHistoricaDeConexao = useMemo(() => {
    if (!precisaEvidenciaHistoricaDeConexao || conexaoHistoricaCarregando) return null;
    const statusAtualReal = new Map(perdidosComEmpresa.map((c) => [c.id, "Perdido"]));
    const sequencias = new Map(
      agruparHistoricoPorContato(historicoPerdidosQ.data ?? [], statusAtualReal).map((s) => [
        s.contatoId,
        s,
      ]),
    );
    const idsContatoConectaram = new Set(
      filtrarContatosQueAlcancaramEtapa(
        perdidosComEmpresa.map((c) => ({ id: c.id, status: "Perdido" })),
        sequencias,
        "Conectado",
      )
        .filter((item) => item.comprovado)
        .map((item) => item.contato.id),
    );
    const ids = new Set<string>();
    for (const c of perdidosComEmpresa) {
      if (c.empresa_id && idsContatoConectaram.has(c.id)) ids.add(c.empresa_id);
    }
    return ids;
  }, [
    precisaEvidenciaHistoricaDeConexao,
    conexaoHistoricaCarregando,
    perdidosComEmpresa,
    historicoPerdidosQ.data,
  ]);

  const idsPorStatusContato = useMemo(() => {
    if (!statusContatoAtivo || contatosStatusLoading) return null;
    if (statusContatoIncluiNaoConectado && empresaIdsComEvidenciaHistoricaDeConexao === null) {
      return null;
    }
    return resolverIdsPorStatusContato(
      fStatusContatoList,
      contatosPorEmpresa,
      empresaIdsComEvidenciaHistoricaDeConexao ?? undefined,
    );
  }, [
    statusContatoAtivo,
    contatosStatusLoading,
    fStatusContatoList,
    contatosPorEmpresa,
    statusContatoIncluiNaoConectado,
    empresaIdsComEvidenciaHistoricaDeConexao,
  ]);

  const viewPrecisaEstadoAtualEmpresa =
    view === "sem-abordagem" || view === "sem-agendamento" || view === "sem-conexao";
  const idsPorEstadoAtualEmpresa = useMemo(() => {
    if (contatosStatusLoading) return null;
    if (view === "sem-abordagem") return resolverIdsEmpresasSemAbordagemAtual(contatosPorEmpresa);
    if (view === "sem-agendamento")
      return resolverIdsEmpresasSemAgendamentoAtual(contatosPorEmpresa);
    if (view === "sem-conexao") {
      if (empresaIdsComEvidenciaHistoricaDeConexao === null) return null;
      return resolverIdsEmpresasSemConexao(
        contatosPorEmpresa,
        empresaIdsComEvidenciaHistoricaDeConexao,
      );
    }
    return null;
  }, [view, contatosStatusLoading, contatosPorEmpresa, empresaIdsComEvidenciaHistoricaDeConexao]);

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
    fSegmentoList.length === 0 &&
    fPrioridadeList.length === 0 &&
    fRespList.length === 0 &&
    fStatusContatoList.length === 0;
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
    // Status REAL de Contato — filtro cumulativo independente da `view`
    // (pode combinar com "geral", "prioridade-alta" etc., mesmo padrão dos
    // demais campos acima). idsPorStatusContato não é null aqui (query só
    // fica enabled quando resolvido) nem vazio (tratado no early-return de
    // cada queryFn abaixo).
    if (statusContatoAtivo) q = q.in("id", idsPorStatusContato as string[]);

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
      case "sem-contatos":
        // idsDaViewAgregada não é null aqui (query só fica enabled quando resolvido)
        // nem vazio (tratado no early-return de cada queryFn abaixo).
        q = q.in("id", idsDaViewAgregada as string[]);
        break;
      case "sem-abordagem":
      case "sem-conexao":
      case "sem-agendamento":
        // idsPorEstadoAtualEmpresa não é null aqui (query só fica enabled quando
        // resolvido) nem vazio (tratado no early-return de cada queryFn abaixo) —
        // mesma população que os 3 cards equivalentes do Dashboard contam.
        q = q.in("id", idsPorEstadoAtualEmpresa as string[]);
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
    fSegmentoList,
    fPrioridadeList,
    fRespList,
    fStatusContatoList,
    view,
    idsDaViewAgregada,
    idsPorStatusContato,
    idsPorEstadoAtualEmpresa,
  };
  const empresasQueryEnabled =
    (!viewPrecisaAgregacao || idsDaViewAgregada !== null) &&
    (!statusContatoAtivo || idsPorStatusContato !== null) &&
    (!viewPrecisaEstadoAtualEmpresa || idsPorEstadoAtualEmpresa !== null);
  const listaVaziaPorFiltroAgregado =
    (viewPrecisaAgregacao && idsDaViewAgregada !== null && idsDaViewAgregada.length === 0) ||
    (statusContatoAtivo && idsPorStatusContato !== null && idsPorStatusContato.length === 0) ||
    (viewPrecisaEstadoAtualEmpresa &&
      idsPorEstadoAtualEmpresa !== null &&
      idsPorEstadoAtualEmpresa.length === 0);

  // Contagem separada da busca de linhas — recalcula só quando os FILTROS mudam,
  // nunca ao virar de página (achado da auditoria de performance: count:"exact"
  // embutido na query paginada recontava a tabela a cada .range() novo, mesmo o
  // total não tendo mudado). `head: true` nunca transfere linhas, só o número.
  const { data: total = 0, isLoading: totalLoading } = useQuery({
    queryKey: ["empresas", "total", filtrosSemPagina],
    placeholderData: keepPreviousData,
    // staleTime curto — mesmo achado/racional de contatos/index.tsx (auditoria
    // de performance, 2026-09-03): overhead de transporte domina o tempo de
    // cada request neste ambiente, não o processamento no Postgres. Evita
    // refazer a busca ao revisitar a mesma combinação de filtros em poucos
    // segundos (ex.: abrir uma empresa e voltar), sem deixar dado "antigo"
    // visível por muito tempo nem bloquear invalidação explícita de mutation.
    staleTime: 15_000,
    enabled: empresasQueryEnabled,
    queryFn: async ({ signal }) => {
      if (listaVaziaPorFiltroAgregado) return 0;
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
    // Mesmo staleTime curto e mesmo racional da query de total acima.
    staleTime: 15_000,
    // Filtros agregados (view "sem-contatos" ou status do contato) só podem
    // resolver a query quando os ids já foram calculados (não-null) — evita
    // disparar a busca paginada com um filtro incompleto (e mostrar "0
    // resultados" por 1 frame) enquanto a agregação de contatos ainda está
    // carregando.
    enabled: empresasQueryEnabled,
    queryFn: async ({ signal }) => {
      // Lista vazia = nenhuma empresa casa — responde sem round-trip ao
      // Supabase (evita ambiguidade de .in("id", []) no PostgREST).
      if (listaVaziaPorFiltroAgregado) return [] as Empresa[];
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

  // idsPorStatusContato === null cobre tanto "contatosStatus ainda carregando"
  // quanto, quando "Não conectado" está selecionado, "evidência histórica de
  // conexão ainda carregando" — mesmo padrão de estadoAtualEmpresaCarregando.
  const statusContatoCarregando = statusContatoAtivo && idsPorStatusContato === null;
  const estadoAtualEmpresaCarregando =
    viewPrecisaEstadoAtualEmpresa && idsPorEstadoAtualEmpresa === null;
  const isLoading =
    empresasLoading ||
    totalLoading ||
    agregacaoCarregando ||
    statusContatoCarregando ||
    estadoAtualEmpresaCarregando;

  // Coluna "Status" (renomeada de "Situação" em 2026-09-16 — a antiga coluna
  // "Status", empresas.status/STATUS_EMPRESA com valores como "Não iniciada",
  // saiu da tabela por não agregar informação operacional útil; nome interno
  // da variável NÃO foi alterado, só o rótulo visual) — status canônico mais
  // avançado entre os contatos vinculados (statusComercialEmpresa,
  // situacao.ts — substitui `classificarSituacaoEmpresa`/"EM CONVERSA"/"EM
  // ABORDAGEM"/"SEM ABORDAGEM", removidas em tarefa anterior: fechamento da
  // taxonomia canônica de 2026-09-04, nunca mais um vocabulário próprio
  // divergente do status literal). Não é um campo salvo na empresa, então não
  // é editável aqui. Calculada só para a página atual (≤ PAGE_SIZE linhas) —
  // nunca para a base inteira.
  const situacaoContatosPorEmpresa = useMemo(() => {
    const map: Record<string, StatusAbordagem | "sem_contatos"> = {};
    empresasPage.forEach((e) => {
      map[e.id] = statusComercialEmpresa(contatosPorEmpresa[e.id] ?? []);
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
    // Snapshot/rollback só DESTA linha (bug real corrigido, 2026-08-27 —
    // auditoria sistêmica, mesmo padrão de contatos/index.tsx): a versão
    // anterior tirava snapshot/rollback do ARRAY inteiro da página — duas
    // edições em empresas diferentes em voo ao mesmo tempo podiam se
    // atropelar se uma delas falhasse.
    onMutate: async ({ id, patch }) => {
      const chavePagina = ["empresas", "page", queryFiltros] as const;
      const linhaAnterior =
        qc.getQueryData<Empresa[]>(chavePagina)?.find((e) => e.id === id) ?? null;
      qc.setQueryData<Empresa[]>(chavePagina, (old) =>
        old?.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      );
      return { id, linhaAnterior, chavePagina };
    },
    onError: (e: Error, _vars, context) => {
      if (context?.linhaAnterior) {
        const linhaAnterior = context.linhaAnterior;
        qc.setQueryData<Empresa[]>(context.chavePagina, (old) =>
          old?.map((emp) => (emp.id === context.id ? linhaAnterior : emp)),
        );
      }
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a alteração."));
    },
    onSuccess: () => {
      // Só o conjunto de EMPRESAS — este arquivo não grava em
      // contatos/tarefas/oportunidades/negocios.
      invalidarCacheEmpresas(qc);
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
    onSuccess: () => {
      invalidarCacheEmpresas(qc);
      toast.success("Empresa removida");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir a empresa.")),
  });

  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("empresas").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheEmpresas(qc);
      toast.success("Empresas removidas");
      setSelected(new Set());
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir as empresas selecionadas.")),
  });

  // Chips de filtro ativo — mesma fonte de verdade (search/URL) usada pelos
  // cabeçalhos e pelo Card do topo. Mesmo padrão de Contatos/index.tsx.
  const chips = useMemo(() => {
    const list: { key: string; label: string; onRemove: () => void }[] = [];
    // Cada opção selecionada de um campo cumulativo é o SEU PRÓPRIO chip — removível
    // individualmente, sem afetar as demais opções do mesmo campo (Parte 1 do pedido).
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
    fStatusContatoList.forEach((v) =>
      list.push({
        key: `status-contato-${v}`,
        label: `Status do contato: ${v}`,
        onRemove: () => toggleFiltroLista("statusContato", fStatusContatoList, v),
      }),
    );
    // Chip de "view" removido: o próprio ViewSelector já mostra a visão ativa
    // no botão ("Visão: X") — um chip repetiria a mesma informação (achado da
    // limpeza de interface). "Limpar todos" continua voltando view para geral.
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fSegmentoList, fPrioridadeList, fRespList, fStatusContatoList, view, respMap]);

  function limparTodosFiltros() {
    setFiltro({
      segmento: undefined,
      prioridade: undefined,
      responsavelId: undefined,
      statusContato: undefined,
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

      <ActiveFiltersRow className="mb-3" filtros={chips} onClearAll={limparTodosFiltros} />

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
        onDeleteConfirmed={(onDone) =>
          bulkDelMut.mutate(Array.from(selected), { onSuccess: onDone })
        }
        isPending={bulkDelMut.isPending}
      />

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
                <TableHead>Empresa</TableHead>
                {/* Progressive disclosure por largura real do container (redesign
                  "Precision Enterprise" — Empresas): Empresa, Status, Negócios,
                  Responsável e Ações são o núcleo de account management desta
                  grade e nunca escondem. Segmento/País-UF/Prioridade/Mapeada
                  entram progressivamente em containers mais largos (mesmo
                  idioma de contatos/index.tsx — @container do PageShell,
                  nunca media query nem redução de fonte). */}
                <TableHead className="hidden @[1500px]:table-cell">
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
                <TableHead className="hidden @[1250px]:table-cell">País/UF</TableHead>
                <TableHead className="hidden @[1400px]:table-cell">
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
                {/* Antigo header "Situação" (2026-09-16, decisão explícita do
                    usuário: a antiga coluna "Status" — empresas.status, valores
                    tipo "Não iniciada" — saiu da tabela por não agregar
                    informação operacional útil; esta coluna assume o nome
                    visual "Status". A implementação (fStatusContatoList/
                    resolverIdsPorStatusContato/statusComercialEmpresa) é
                    EXATAMENTE a mesma — só o rótulo mudou, nenhuma regra nova).
                    `empresas.status` continua existindo (editável em
                    EmpresaFormDialog/$id.tsx) — só deixou de ter coluna própria
                    nesta tabela. */}
                <TableHead>
                  <FilterableColumnHeader
                    label="Status"
                    active={fStatusContatoList.length > 0}
                    onClear={() => setFiltro({ statusContato: undefined })}
                  >
                    {() => (
                      <MultiSelectFilterList
                        values={fStatusContatoList}
                        options={STATUS_ABORDAGEM_OFICIAIS.map((s) => ({ value: s, label: s }))}
                        onToggle={(v) => toggleFiltroLista("statusContato", fStatusContatoList, v)}
                      />
                    )}
                  </FilterableColumnHeader>
                </TableHead>
                <TableHead>Negócios</TableHead>
                <TableHead className="text-center hidden @[1100px]:table-cell">Mapeada</TableHead>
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
                <TableHead className="w-24">
                  <span className="sr-only">Ações</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={10} className="text-center text-muted-foreground py-8">
                    Carregando…
                  </TableCell>
                </TableRow>
              )}
              {isError && (
                <TableRow>
                  <TableCell colSpan={10} className="text-center text-destructive py-8">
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
                  <TableCell colSpan={10}>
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
                    <TableCell className="text-sm hidden @[1500px]:table-cell">
                      <InlineSelect
                        value={e.segmento ?? ""}
                        options={SEGMENTOS.map((s) => ({ value: s, label: s }))}
                        disabled={salvandoCampo.has(`${e.id}:segmento`)}
                        ariaLabel={`Alterar segmento de ${e.nome}`}
                        onSave={(v) => salvarCampo(e.id, "segmento", { segmento: v })}
                      />
                    </TableCell>
                    <TableCell className="text-sm hidden @[1250px]:table-cell">
                      <InlineText
                        value={[e.pais, e.estado].filter(Boolean).join(" / ") || null}
                        placeholder="—"
                        disabled={salvandoCampo.has(`${e.id}:pais_estado`)}
                        onSave={(v) => {
                          const [pais, estado] = v.split("/").map((s) => s.trim());
                          salvarCampo(e.id, "pais_estado", {
                            pais: pais || null,
                            estado: estado || null,
                          });
                        }}
                      />
                    </TableCell>
                    <TableCell className="hidden @[1400px]:table-cell">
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
                      <span title="Status canônico mais avançado entre os contatos vinculados a esta empresa — não é editável diretamente.">
                        {(() => {
                          const v = situacaoContatosPorEmpresa[e.id] ?? "sem_contatos";
                          return <StatusBadge value={v === "sem_contatos" ? "Sem contatos" : v} />;
                        })()}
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
                              Sem negócio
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
                    <TableCell className="text-center hidden @[1100px]:table-cell">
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
                        onSave={(v) =>
                          salvarCampo(e.id, "responsavel_id", {
                            responsavel_id: v === "none" ? null : v,
                          })
                        }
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
            <AlertDialogTitle>Remover empresa?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete
                ? `"${toDelete.nome}" será removida permanentemente. Contatos, interações, tarefas, oportunidades e negócios vinculados ficarão sem empresa associada.`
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
