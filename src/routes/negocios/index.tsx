import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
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
import { StatusBadge } from "@/components/StatusBadge";
import { ListPagination } from "@/components/ListPagination";
import { DataTableShell, DataTableScrollArea } from "@/components/DataTableShell";
import { EmptyState } from "@/components/EmptyState";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { toast } from "sonner";
import { Plus, X, Handshake } from "lucide-react";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import { isPerdaMotivosValido } from "@/lib/crm/situacao";
import {
  protegerPatchPerdaMotivos,
  protegerPatchPrazoNegocios,
  PRAZO_OPORTUNIDADES_DISPONIVEL,
} from "@/lib/crm/schemaFlags";
import { STATUS_NEGOCIO, TIPO_VENDA, PERIODO_CONTRATADO, MOEDAS } from "@/lib/crm/constants";
import { invalidarCacheNegocios } from "@/lib/crm/cacheKeys";
import {
  formatDateBR,
  formatMoeda,
  sanitizeSearchText,
  escapeIlike,
  mensagemErroAmigavel,
} from "@/lib/crm/format";
import {
  NEGOCIO_VIEWS,
  type NegocioView,
  isNegocioView,
  statusPermitidosPorView,
  calcularStatsNegocios,
  validarPrazoNegocio,
  normalizarStatusNegocio,
} from "@/lib/crm/negocios";
import {
  QUERY_KEY_NEGOCIO_CONTATOS,
  queryKeyNegocioContatosPorPagina,
  substituirVinculosNegocioContato,
} from "@/lib/crm/negocioContatos";
import { NegocioDialog } from "./-NegocioDialog";
import { OptionalFilters } from "@/components/OptionalFilters";
import { ActiveFilterChip } from "@/components/FilterableColumnHeader";

type NegociosSearch = {
  view?: NegocioView;
  empresaId?: string;
  status?: string;
  responsavel?: string;
  tipoVenda?: string;
  criarNovo?: string;
  // Pré-preenchimento vindo de "Registrar Negócio" numa Oportunidade Ganha
  // (/oportunidades) — nunca um vínculo persistido (schema atual de `negocios`
  // não tem `oportunidade_id`, ver relatório da reestruturação de Pipeline),
  // só copia os valores reais da oportunidade de origem para o diálogo de
  // criação no instante do clique. Nome do parâmetro (nomeSugerido/
  // valorSugerido) deixa essa natureza explícita — nunca confundir com um
  // campo do banco.
  nomeSugerido?: string;
  valorSugerido?: string;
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
    nomeSugerido: typeof search.nomeSugerido === "string" ? search.nomeSugerido : undefined,
    valorSugerido: typeof search.valorSugerido === "string" ? search.valorSugerido : undefined,
  }),
});

const PAGE_SIZE = 20;

export type Negocio = {
  id: string;
  nome: string;
  empresa_id: string | null;
  responsavel_id: string | null;
  status: string;
  produto: string;
  tipo_venda: string | null;
  quantidade_licencas: number | null;
  tipo_licenca: string | null;
  periodo_contratado: string | null;
  duracao_meses: number | null;
  valor_licenca: number | null;
  valor_total: number | null;
  moeda: string;
  inclui_suporte: boolean;
  inclui_treinamento: boolean;
  inclui_consultoria: boolean;
  // data_envio_proposta/data_prevista_fechamento/probabilidade continuam colunas
  // reais no banco (não removidas — ver relatório da reestruturação de
  // Pipeline), mas deixaram de ser conceito CENTRAL de Negócio (pré-venda,
  // hoje pertence só a Oportunidade) — por isso saíram do tipo usado pela UI
  // de Negócio. `data_envio_proposta`/`data_prevista_fechamento` continuam
  // lidas por negocios/$id.tsx só como histórico legado, se presentes.
  proximo_followup: string | null;
  observacoes: string | null;
  link_proposta: string | null;
  motivo_perda: string | null;
  perda_motivos: string[] | null;
  /** Texto da próxima ação e prioridade — migration 20260713110000 aplicada
   * em 2026-07-14. Guardados por PRAZO_OPORTUNIDADES_DISPONIVEL mesmo assim (defensivo). */
  proxima_acao?: string | null;
  prioridade?: string | null;
};
export type NegocioForm = Partial<Negocio> & { contatoIds?: string[] };
export type Empresa = { id: string; nome: string };
export type Responsavel = { id: string; nome: string };
type NegocioContato = {
  negocio_id: string;
  contato: { id: string; nome: string; linkedin: string | null } | null;
};

const EMPTY: NegocioForm = {
  nome: "",
  status: "Ativo",
  produto: "SIMUL8",
  moeda: "BRL",
  inclui_suporte: false,
  inclui_treinamento: false,
  inclui_consultoria: false,
  contatoIds: [],
  // "Média" por padrão (mesmo default da coluna no banco) — removido pelo
  // protegerPatchPrazoNegocios enquanto a flag for false, sem efeito.
  prioridade: "Média",
};

function NegociosPage() {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const [fEmpresa, setFEmpresa] = useState(search.empresaId ?? "all");
  const [fResp, setFResp] = useState(search.responsavel ?? "all");
  const [fStatus, setFStatus] = useState(search.status ?? "all");
  const [fTipoVenda, setFTipoVenda] = useState(search.tipoVenda ?? "all");
  const [view, setView] = useState<NegocioView>(search.view ?? "todos");
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<NegocioForm | null>(null);
  const [toDelete, setToDelete] = useState<Negocio | null>(null);
  const [page, setPage] = useState(1);
  // Rascunho do painel "Filtros adicionais" — só grava em fEmpresa/fStatus/
  // fTipoVenda/fResp ao Aplicar (mesmo estado local de sempre, só reposicionado).
  const [optFiltersOpen, setOptFiltersOpen] = useState(false);
  const [draftEmpresa, setDraftEmpresa] = useState(fEmpresa);
  const [draftStatus, setDraftStatus] = useState(fStatus);
  const [draftTipoVenda, setDraftTipoVenda] = useState(fTipoVenda);
  const [draftResp, setDraftResp] = useState(fResp);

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

  // Digitação isolada em <DebouncedSearchInput> (nunca aqui — achado da
  // auditoria de performance: estado de busca no componente da página
  // re-renderiza a tabela inteira a cada tecla). `buscaDebounced` é o valor
  // já confirmado; não é sincronizado com a URL (mesmo comportamento de antes).
  const [buscaDebounced, setBuscaDebounced] = useState("");
  const buscaSan = useMemo(() => sanitizeSearchText(buscaDebounced), [buscaDebounced]);

  const { data: empresas = [] } = useEmpresasMin();
  const { data: responsaveis = [] } = useResponsaveis();
  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  // Total geral (sem nenhum filtro) — só para o texto "N negócios" do
  // cabeçalho. Achado real da auditoria sistêmica (2026-08-27, mesmo padrão
  // já corrigido em empresas/index.tsx): com `view === "todos"` e nenhum
  // filtro manual ativo, este total é EXATAMENTE igual ao `total` filtrado
  // (mesma query, mesmo resultado) — buscar os dois repetia a mesma
  // requisição HEAD duas vezes. Nesses casos a query fica `enabled: false` e
  // reaproveita `total`; só busca separado quando algum filtro realmente
  // reduz `total` abaixo do total geral.
  const semFiltrosAtivos =
    !buscaSan && fEmpresa === "all" && fResp === "all" && fStatus === "all" && fTipoVenda === "all";
  const { data: totalNegociosCadastrados = 0 } = useQuery({
    queryKey: ["negocios-total-count"],
    enabled: view === "todos" && !semFiltrosAtivos,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("negocios")
        .select("id", { count: "exact", head: true });
      if (error) throw error;
      return count ?? 0;
    },
  });

  // Abre o dialog de criação já com a empresa pré-selecionada quando acessado via
  // /negocios?criarNovo=sim&empresaId=<id> (link "Novo negócio" a partir da página da empresa).
  useEffect(() => {
    if (search.criarNovo === "sim") {
      setEditing({
        ...EMPTY,
        empresa_id: search.empresaId,
        // Vindo de "Registrar Negócio" numa Oportunidade Ganha — só prefill,
        // nunca um vínculo persistido (ver comentário de NegociosSearch acima).
        ...(search.nomeSugerido ? { nome: search.nomeSugerido } : {}),
        ...(search.valorSugerido ? { valor_total: Number(search.valorSugerido) || null } : {}),
      });
      setOpenDlg(true);
      // Limpa os parâmetros assim que consumidos (achado desta auditoria — bug
      // real corrigido): sem isso, fechar o diálogo sem salvar e voltar a
      // esta mesma URL (botão Voltar, link compartilhado, nova aba) reabria
      // o diálogo sozinho, sem nenhuma ação do usuário.
      navigate({
        search: (prev) => ({
          ...prev,
          criarNovo: undefined,
          nomeSugerido: undefined,
          valorSugerido: undefined,
        }),
        replace: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.criarNovo, search.empresaId, search.nomeSugerido, search.valorSugerido]);

  // Filtros manuais (busca, empresa, responsável, status, tipo de venda) — aplicados no
  // SERVIDOR tanto na query paginada (+ view) quanto na de stats (sem view, ver abaixo).
  useEffect(() => {
    setPage(1);
  }, [buscaDebounced, fEmpresa, fResp, fStatus, fTipoVenda, view]);

  const filtrosManuais = { buscaSan, fEmpresa, fResp, fStatus, fTipoVenda };

  // Cards refletem a base filtrada pelos filtros manuais, exceto a própria `view` sendo
  // clicada — assim os contadores batem com "e se eu clicar neste card agora". Só 3
  // colunas (status/valor_total/probabilidade) — nunca a linha inteira, nunca a tabela
  // toda: mesma técnica de agregação em app usada para as views agregadas de Empresas
  // (não há SUM/aggregate no PostgREST sem RPC/migration).
  const { data: stats = calcularStatsNegocios([]), isLoading: statsLoading } = useQuery({
    queryKey: ["negocios-stats", filtrosManuais],
    queryFn: async () => {
      // fetchAllRows (achado da auditoria global): a busca direta sem .range()
      // truncava silenciosamente em 1000 linhas (limite padrão do PostgREST) —
      // os totais dos cards (soma/contagem por status) ficariam incorretos sem
      // aviso caso o conjunto filtrado de negócios um dia passe desse volume.
      const rows = await fetchAllRows<{ status: string; valor_total: number | null }>(
        "negocios",
        "status,valor_total",
        (q) => {
          if (buscaSan) q = q.ilike("nome", `%${escapeIlike(buscaSan)}%`);
          if (fEmpresa !== "all") q = q.eq("empresa_id", fEmpresa);
          if (fResp !== "all") q = q.eq("responsavel_id", fResp);
          if (fStatus !== "all") q = q.eq("status", fStatus);
          if (fTipoVenda !== "all") q = q.eq("tipo_venda", fTipoVenda);
          return q;
        },
      );
      return calcularStatsNegocios(rows);
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function aplicarFiltrosNegocios(q: any) {
    if (buscaSan) q = q.ilike("nome", `%${escapeIlike(buscaSan)}%`);
    if (fEmpresa !== "all") q = q.eq("empresa_id", fEmpresa);
    if (fResp !== "all") q = q.eq("responsavel_id", fResp);
    if (fStatus !== "all") q = q.eq("status", fStatus);
    if (fTipoVenda !== "all") q = q.eq("tipo_venda", fTipoVenda);
    const statusDaView = statusPermitidosPorView(view);
    if (statusDaView) q = q.in("status", statusDaView as string[]);
    return q;
  }

  const queryFiltrosTotal = { ...filtrosManuais, view };

  // Total FILTRADO (filtros manuais + view) separado da busca de linhas —
  // recalcula só quando os filtros mudam, nunca ao virar de página (achado da
  // auditoria de performance).
  const { data: total = 0, isLoading: totalLoading } = useQuery({
    queryKey: ["negocios", "total", queryFiltrosTotal],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const q = aplicarFiltrosNegocios(
        supabase.from("negocios").select("id", { count: "exact", head: true }).abortSignal(signal),
      );
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  });

  const queryFiltros = { page, ...queryFiltrosTotal };

  const {
    data: paged = [],
    isLoading: negociosLoading,
    isError,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ["negocios", "page", queryFiltros],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      // Colunas explícitas (achado da auditoria global): evita trafegar
      // colunas futuras não usadas pela UI e mantém o padrão já usado no
      // resto do arquivo/detalhe. Precisa cobrir 1:1 o tipo Negocio acima.
      const q = aplicarFiltrosNegocios(
        supabase
          .from("negocios")
          .select(
            "id,nome,empresa_id,responsavel_id,status,produto,tipo_venda,quantidade_licencas,tipo_licenca,periodo_contratado,duracao_meses,valor_licenca,valor_total,moeda,inclui_suporte,inclui_treinamento,inclui_consultoria,proximo_followup,observacoes,link_proposta,motivo_perda,perda_motivos,proxima_acao,prioridade,created_at",
          )
          .abortSignal(signal),
      );

      const from = (page - 1) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await q.order("created_at", { ascending: false }).range(from, to);
      if (error) throw error;
      return data as Negocio[];
    },
  });

  const isLoading = negociosLoading || totalLoading || statsLoading;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Corrige a página se um filtro reduziu o total abaixo da página atual.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [totalPages, page]);
  const safePage = Math.min(page, totalPages);

  // Ids da página atual — a busca de "Contatos envolvidos" abaixo é limitada a eles
  // (.in()), nunca a tabela negocios_contatos inteira.
  const negocioIdsPagina = useMemo(() => paged.map((n) => n.id), [paged]);
  const { data: negocioContatos = [], isFetching: negocioContatosFetching } = useQuery({
    queryKey: queryKeyNegocioContatosPorPagina(negocioIdsPagina),
    enabled: negocioIdsPagina.length > 0,
    queryFn: async () => {
      // Embed via FK negocios_contatos.contato_id -> contatos.id — evita carregar a
      // base inteira de contatos só para exibir o nome na coluna "Contatos envolvidos".
      const { data, error } = await supabase
        .from("negocios_contatos")
        .select("negocio_id, contato:contatos(id,nome,linkedin)")
        .in("negocio_id", negocioIdsPagina);
      if (error) throw error;
      return data as unknown as NegocioContato[];
    },
  });
  const contatosPorNegocio = useMemo(() => {
    const map: Record<string, { id: string; nome: string; linkedin: string | null }[]> = {};
    negocioContatos.forEach((nc) => {
      if (!nc.contato) return;
      (map[nc.negocio_id] ??= []).push(nc.contato);
    });
    return map;
  }, [negocioContatos]);

  const temFiltroAtivo = view !== "todos" || !!search.empresaId;
  const limparFiltros = () => {
    setBuscaDebounced("");
    navigate({ search: {} });
  };

  const saveMut = useMutation({
    mutationFn: async (payload: NegocioForm) => {
      if (!payload.nome?.trim()) throw new Error("Nome do negócio é obrigatório");
      // Auditoria de métricas (2026-09-02): comparava só o literal legado
      // "Perdida" — a régua atual (STATUS_NEGOCIO_ALIASES, negocios.ts) já
      // normaliza "Perdida" para "Encerrado" e o formulário (getOpcoesStatusNegocioComLegado)
      // só oferece "Encerrado" como destino novo — salvar um negócio como
      // "Encerrado" pelo fluxo real nunca disparava esta validação, deixando
      // um negócio encerrado sem motivo de perda registrado.
      // normalizarStatusNegocio cobre os dois literais (legado e atual) com
      // a mesma régua usada no resto do CRM, nunca uma segunda comparação.
      if (
        normalizarStatusNegocio(payload.status) === "Encerrado" &&
        !isPerdaMotivosValido(payload.perda_motivos)
      ) {
        throw new Error("Selecione ao menos um motivo da perda antes de salvar.");
      }
      // Validação de prazo só roda quando a migration está aplicada — antes disso
      // os campos nem existem no formulário/banco.
      if (PRAZO_OPORTUNIDADES_DISPONIVEL) {
        const erroPrazo = validarPrazoNegocio({
          status: payload.status ?? "",
          proxima_acao: payload.proxima_acao,
          proximo_followup: payload.proximo_followup,
          prioridade: payload.prioridade,
        });
        if (erroPrazo) throw new Error(erroPrazo);
      }
      const { contatoIds, ...rest } = payload;
      // Mesmo padrão já usado para nome/e-mail em contatos/index.tsx e para
      // estes 4 campos no editor inline de negocios/$id.tsx (`v || null`) —
      // sem isso, string vazia digitada e apagada no diálogo ficava gravada
      // como "" em vez de null (achado da auditoria global). Nunca converte
      // ausência (undefined, campo não tocado) em vazio nem o contrário.
      const clean = protegerPatchPrazoNegocios(
        protegerPatchPerdaMotivos({
          ...rest,
          nome: rest.nome!.trim(),
          link_proposta: rest.link_proposta || null,
          proxima_acao: rest.proxima_acao || null,
          motivo_perda: rest.motivo_perda || null,
          observacoes: rest.observacoes || null,
        }),
      );
      let negocioId = payload.id;
      if (negocioId) {
        // GAP real corrigido (2ª auditoria desta tarefa): este diálogo geral
        // de edição ("Novo/Editar negócio") tem um Select de Status sempre
        // habilitado — salvar por aqui mudava `status` (inclusive para/de
        // "Perdida") com um .update() direto, sem CAS nem histórico, furando
        // a mesma RPC que negocios/$id.tsx:fieldMut já usa. Mesmo padrão: se
        // o status mudou, separa a transição atômica (RPC) do resto do
        // patch (campos comuns, sem CAS/histórico — nunca foram transição).
        const atual = paged.find((n) => n.id === negocioId);
        const { status, motivo_perda, perda_motivos, ...camposComuns } = clean as Record<
          string,
          unknown
        > & { status?: string };
        if (atual && status !== undefined && status !== atual.status) {
          const atualizarPerda = motivo_perda !== undefined || perda_motivos !== undefined;
          const { data, error } = await supabase.rpc("crm_transicao_status_negocio", {
            p_negocio_id: negocioId,
            p_status_anterior: atual.status,
            p_status_novo: status as string,
            p_atualizar_perda: atualizarPerda,
            p_motivo_perda: (motivo_perda as string | null | undefined) ?? undefined,
            p_perda_motivos: (perda_motivos as string[] | undefined) ?? undefined,
            p_empresa_id: atual.empresa_id ?? undefined,
            p_responsavel_id: atual.responsavel_id ?? undefined,
            p_origem_alteracao: "pagina_negocio",
          });
          if (error) throw error;
          if (!(data as { ok?: boolean } | null)?.ok) {
            throw new Error(
              "Este negócio já foi atualizado por outra ação — atualize a tela antes de tentar de novo.",
            );
          }
          if (Object.keys(camposComuns).length > 0) {
            const { error: erroResto } = await supabase
              .from("negocios")
              .update(camposComuns as never)
              .eq("id", negocioId);
            if (erroResto) throw erroResto;
          }
        } else {
          const { error } = await supabase
            .from("negocios")
            .update(clean as never)
            .eq("id", negocioId);
          if (error) throw error;
        }
      } else {
        // GAP corrigido (2ª auditoria de histórico operacional, 2026-08-25/26,
        // mesmo achado simétrico já corrigido para Oportunidade): criação
        // nunca registrava o status inicial em historico_transicoes_negocio.
        // Best-effort (nunca bloqueia o cadastro já confirmado): criação não
        // tem CAS-worthy race, então é um INSERT direto, não a RPC.
        const { data, error } = await supabase
          .from("negocios")
          .insert(clean as never)
          .select("id")
          .single();
        if (error) throw error;
        negocioId = (data as { id: string }).id;
        if (negocioId && (clean as { status?: string }).status) {
          const { error: erroHistorico } = await supabase
            .from("historico_transicoes_negocio")
            .insert({
              negocio_id: negocioId,
              empresa_id: (clean as { empresa_id?: string | null }).empresa_id ?? null,
              status_anterior: null,
              status_novo: (clean as { status: string }).status,
              responsavel_id: (clean as { responsavel_id?: string | null }).responsavel_id ?? null,
              origem_alteracao: "pagina_negocio",
            } as never);
          if (erroHistorico)
            console.error(
              "[historico_transicoes_negocio] falha ao registrar status inicial (não bloqueante)",
              erroHistorico,
            );
        }
      }
      await substituirVinculosNegocioContato(supabase, negocioId, contatoIds ?? []);
    },
    onSuccess: () => {
      // Escreve `negocios`, `negocios_contatos` e `historico_transicoes_negocio`
      // — todos cobertos pelo conjunto único.
      invalidarCacheNegocios(qc);
      toast.success("Negócio salvo");
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar o negócio.")),
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("negocios").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheNegocios(qc);
      toast.success("Negócio removido");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir o negócio.")),
  });

  function openEdit(n: Negocio) {
    setEditing({ ...n, contatoIds: (contatosPorNegocio[n.id] ?? []).map((c) => c.id) });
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
              : `${semFiltrosAtivos ? total : totalNegociosCadastrados} negócios · ${total} exibidos`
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
                <Plus className="h-4 w-4 mr-1" /> Novo negócio
              </Button>
            </DialogTrigger>
            <NegocioDialog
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

      {temFiltroAtivo && (
        <div className="flex items-center gap-2 text-sm mb-4 text-muted-foreground">
          <span>
            Filtro:{" "}
            <span className="font-medium text-foreground">
              {[
                view !== "todos" ? NEGOCIO_VIEWS.find((v) => v.key === view)?.label : null,
                search.empresaId ? `Empresa: ${empresaMap[search.empresaId] ?? "—"}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={limparFiltros}>
            <X className="h-3 w-3 mr-1" /> Limpar filtros
          </Button>
        </div>
      )}

      {/* "…" enquanto statsLoading — nunca "0" (achado da auditoria de 2026-08-13:
          "0" ali por 1 frame lê como "nenhum negócio nesta categoria", não como
          "ainda carregando"; mesmo padrão já usado em AbaQualidadeDados). */}
      <div className="grid grid-cols-2 @lg:grid-cols-4 gap-2 mb-3">
        <Indicator
          label="Ativos"
          value={statsLoading ? "…" : stats.ativos.count}
          hint={statsLoading ? undefined : formatMoeda(stats.ativos.valor)}
          tone="success"
          view="ativos"
          currentView={view}
        />
        <Indicator
          label="Em renovação"
          value={statsLoading ? "…" : stats.emRenovacao.count}
          hint={statsLoading ? undefined : formatMoeda(stats.emRenovacao.valor)}
          view="em-renovacao"
          currentView={view}
        />
        <Indicator
          label="Encerrados"
          value={statsLoading ? "…" : stats.encerrados.count}
          hint={statsLoading ? undefined : formatMoeda(stats.encerrados.valor)}
          tone="destructive"
          view="encerrados"
          currentView={view}
        />
        <Indicator
          label="Valor contratado"
          value={statsLoading ? "…" : formatMoeda(stats.valorContratado)}
        />
      </div>

      {/* Empresa/Status/TipoVenda/Responsável não têm equivalente completo nos 6
          indicadores (que cobrem só recortes curados de status) — ficam em
          "Filtros adicionais", preservando exatamente o mesmo estado local que já
          existia (fEmpresa/fStatus/fTipoVenda/fResp), sem mudar como sincronizam
          com a URL (auditoria de interface executiva). */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <DebouncedSearchInput
          className="max-w-sm"
          placeholder="Buscar negócio…"
          value={buscaDebounced}
          onDebouncedChange={setBuscaDebounced}
        />
        <OptionalFilters
          open={optFiltersOpen}
          onOpenChange={(o) => {
            if (o) {
              setDraftEmpresa(fEmpresa);
              setDraftStatus(fStatus);
              setDraftTipoVenda(fTipoVenda);
              setDraftResp(fResp);
            }
            setOptFiltersOpen(o);
          }}
          activeCount={[fEmpresa, fStatus, fTipoVenda, fResp].filter((v) => v !== "all").length}
          onApply={() => {
            setFEmpresa(draftEmpresa);
            setFStatus(draftStatus);
            setFTipoVenda(draftTipoVenda);
            setFResp(draftResp);
          }}
          onClear={() => {
            setFEmpresa("all");
            setFStatus("all");
            setFTipoVenda("all");
            setFResp("all");
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-empresa-negocio">Empresa</Label>
            <Select value={draftEmpresa} onValueChange={setDraftEmpresa}>
              <SelectTrigger id="opt-filtro-empresa-negocio">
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
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-status-negocio">Status</Label>
            <Select value={draftStatus} onValueChange={setDraftStatus}>
              <SelectTrigger id="opt-filtro-status-negocio">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos status</SelectItem>
                {STATUS_NEGOCIO.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-tipovenda-negocio">Tipo de venda</Label>
            <Select value={draftTipoVenda} onValueChange={setDraftTipoVenda}>
              <SelectTrigger id="opt-filtro-tipovenda-negocio">
                <SelectValue placeholder="Tipo de venda" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos tipos</SelectItem>
                {TIPO_VENDA.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-resp-negocio">Responsável</Label>
            <Select value={draftResp} onValueChange={setDraftResp}>
              <SelectTrigger id="opt-filtro-resp-negocio">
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
            label={`Empresa: ${empresaMap[fEmpresa] ?? "—"}`}
            onRemove={() => setFEmpresa("all")}
          />
        )}
        {fStatus !== "all" && (
          <ActiveFilterChip label={`Status: ${fStatus}`} onRemove={() => setFStatus("all")} />
        )}
        {fTipoVenda !== "all" && (
          <ActiveFilterChip label={`Tipo: ${fTipoVenda}`} onRemove={() => setFTipoVenda("all")} />
        )}
        {fResp !== "all" && (
          <ActiveFilterChip
            label={`Responsável: ${responsaveis.find((r) => r.id === fResp)?.nome ?? "—"}`}
            onRemove={() => setFResp("all")}
          />
        )}
      </div>

      <DataTableShell>
        <DataTableScrollArea>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Negócio</TableHead>
                <TableHead>Empresa</TableHead>
                {/* Progressive disclosure (achado real, medido com dados
                  representativos via fixture local de verificação — nunca
                  gravado no banco): a única coluna que ainda causava scroll
                  horizontal contido em 1366px era esta, a mais secundária da
                  grade (metadado de apoio, não decisório como Valor/Status/
                  Vigência/Próx. follow-up). Mesmo idioma @container de
                  Contatos/Empresas. */}
                <TableHead className="hidden @[1150px]:table-cell">Contato(s)</TableHead>
                <TableHead>Produto</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Licenças</TableHead>
                <TableHead>Vigência</TableHead>
                <TableHead>Próx. follow-up</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead className="w-20">
                  <span className="sr-only">Ações</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={12} className="text-center text-muted-foreground py-8">
                    Carregando…
                  </TableCell>
                </TableRow>
              )}
              {isError && (
                <TableRow>
                  <TableCell colSpan={12} className="text-center text-destructive py-8">
                    Erro ao carregar negócios.{" "}
                    <button
                      type="button"
                      disabled={isRefetching}
                      onClick={() => refetch()}
                      className="underline hover:no-underline disabled:opacity-50"
                    >
                      {isRefetching ? "Tentando…" : "Tentar novamente"}
                    </button>
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && !isError && total === 0 && (
                <TableRow>
                  <TableCell colSpan={12}>
                    <EmptyState
                      icon={Handshake}
                      title="Nenhum negócio encontrado."
                      description="Crie um negócio quando uma Oportunidade for ganha — Negócio representa contrato/venda fechada, não pré-venda."
                      action={
                        <Button
                          size="sm"
                          onClick={() => {
                            setEditing({ ...EMPTY });
                            setOpenDlg(true);
                          }}
                        >
                          <Plus className="h-4 w-4 mr-1" /> Novo negócio
                        </Button>
                      }
                    />
                  </TableCell>
                </TableRow>
              )}
              {paged.map((n) => {
                const vencido = n.proximo_followup && new Date(n.proximo_followup) < new Date();
                const contatosDoNegocio = contatosPorNegocio[n.id] ?? [];
                return (
                  <TableRow key={n.id}>
                    <TableCell>
                      <div className="max-w-[200px] truncate" title={n.nome}>
                        <Link
                          to="/negocios/$id"
                          params={{ id: n.id }}
                          className="font-medium hover:underline hover:text-accent"
                        >
                          {n.nome}
                        </Link>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {n.empresa_id && empresaMap[n.empresa_id] ? (
                        <Link
                          to="/empresas/$id"
                          params={{ id: n.empresa_id }}
                          className="hover:underline hover:text-accent"
                        >
                          {empresaMap[n.empresa_id]}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell
                      className="text-sm max-w-[200px] truncate hidden @[1150px]:table-cell"
                      title={contatosDoNegocio.map((c) => c.nome).join(", ") || undefined}
                    >
                      {contatosDoNegocio.length === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        contatosDoNegocio.map((c, i) => (
                          <span key={c.id}>
                            {i > 0 && ", "}
                            <Link
                              to="/contatos/$id"
                              params={{ id: c.id }}
                              className="hover:underline hover:text-accent"
                            >
                              {c.nome}
                            </Link>
                          </span>
                        ))
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{n.produto || "—"}</TableCell>
                    <TableCell className="text-sm">{n.tipo_venda || "—"}</TableCell>
                    <TableCell>
                      <StatusBadge value={n.status} />
                    </TableCell>
                    <TableCell className="text-sm">{formatMoeda(n.valor_total, n.moeda)}</TableCell>
                    <TableCell className="text-sm">
                      {n.quantidade_licencas ?? "—"}
                      {n.tipo_licenca ? ` · ${n.tipo_licenca}` : ""}
                    </TableCell>
                    {/* "Vigência" = duração/período contratados — colunas de data absoluta
                      (início/vencimento) exigem `data_inicio` em `negocios`, que não
                      existe no schema atual (gap identificado e documentado no relatório
                      da reestruturação de Pipeline; migration proposta, não aplicada). */}
                    <TableCell className="text-sm">
                      {n.duracao_meses
                        ? `${n.duracao_meses} ${n.duracao_meses === 1 ? "mês" : "meses"}`
                        : "—"}
                      {n.periodo_contratado ? ` · ${n.periodo_contratado}` : ""}
                    </TableCell>
                    <TableCell
                      className={`text-sm ${vencido ? "text-destructive font-medium" : ""}`}
                    >
                      {formatDateBR(n.proximo_followup)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {respMap[n.responsavel_id ?? ""] ?? "—"}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <RowActionsMenu
                          label={n.nome}
                          onEdit={() => openEdit(n)}
                          editDisabled={negocioContatosFetching}
                          onDelete={() => setToDelete(n)}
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
            <AlertDialogTitle>Remover negócio?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete ? `"${toDelete.nome}" será removido permanentemente.` : ""}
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

function Indicator({
  label,
  value,
  hint,
  tone,
  view,
  currentView,
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: "success" | "destructive";
  view?: NegocioView;
  currentView?: NegocioView;
}) {
  const toneClass =
    tone === "success"
      ? "text-success"
      : tone === "destructive"
        ? "text-destructive"
        : "text-primary";
  const ativo = !!view && view === currentView;
  const card = (
    <Card
      className={
        view
          ? `transition-colors hover:border-accent hover:shadow-sm cursor-pointer h-full ${ativo ? "border-accent ring-1 ring-accent/40" : ""}`
          : "h-full"
      }
    >
      <CardContent className="p-3">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`text-lg font-semibold mt-0.5 ${toneClass}`}>{value}</div>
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
