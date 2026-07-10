import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/EmptyState";
import { ListPagination } from "@/components/ListPagination";
import { PriorityBadge } from "@/components/StatusBadge";
import { ExternalLink, Copy, Check, CheckCircle2, X, CalendarClock } from "lucide-react";
import { toast } from "sonner";
import {
  STATUS_SEM_ATIVIDADE, hojeISO, diasDeAtraso, somarDias,
  getTipoAtividadeContato, getProximaAcaoContato, DESCRICAO_ATIVIDADE, type TipoAtividade,
  isAtividadeHoje, isAtividadeAtrasada, isAtividadeFutura, getResumoAtividades,
  getRotuloReagendarCadencia, calcularProximoFollowupPorStatus, isTarefaSemAtividade,
  type NaturezaAtividade,
} from "@/lib/crm/atividades";
import { STATUS_NEGOCIO_EM_ABERTO } from "@/lib/crm/negocios";
import { gerarMensagensSugeridasContato } from "@/lib/crm/mensagens";
import { formatDateBR } from "@/lib/crm/format";
import { fetchAllRows } from "@/lib/crm/fetchAll";

const PAGE_SIZE = 25;

type AtividadesSearch = {
  view?: string; tipo?: string; acao?: string; prioridade?: string; responsavel?: string; empresaId?: string;
};

export const Route = createFileRoute("/atividades")({
  component: AtividadesPage,
  validateSearch: (search: Record<string, unknown>): AtividadesSearch => ({
    view: typeof search.view === "string" ? search.view : undefined,
    tipo: typeof search.tipo === "string" ? search.tipo : undefined,
    acao: typeof search.acao === "string" ? search.acao : undefined,
    prioridade: typeof search.prioridade === "string" ? search.prioridade : undefined,
    responsavel: typeof search.responsavel === "string" ? search.responsavel : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
  }),
});

// ---------------------------------------------------------------------------
// Dimensão 1: janela de data (hoje / atrasadas / futuras / todas) — controla
// QUAIS linhas aparecem, nunca mistura hoje com atrasada (Parte 1 do pedido).
// ---------------------------------------------------------------------------
type ViewJanela = "todas" | "hoje" | "atrasadas" | "futuras";
const VIEWS_JANELA: { key: ViewJanela; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "hoje", label: "Hoje" },
  { key: "atrasadas", label: "Atrasadas" },
  { key: "futuras", label: "Futuras" },
];
const VIEW_JANELA_KEYS = new Set<string>(VIEWS_JANELA.map((v) => v.key));
function isViewJanela(v: string | undefined): v is ViewJanela {
  return !!v && VIEW_JANELA_KEYS.has(v);
}

// ---------------------------------------------------------------------------
// Dimensão 2: natureza da operação — nunca misturar contato/tarefa/oportunidade
// numa tabela só (Parte 2 do pedido). Cada natureza tem suas próprias colunas.
// ---------------------------------------------------------------------------
type Natureza = "abordagens" | "tarefas" | "oportunidades";
const NATUREZAS: { key: Natureza; label: string }[] = [
  { key: "abordagens", label: "Abordagens" },
  { key: "tarefas", label: "Tarefas comerciais" },
  { key: "oportunidades", label: "Oportunidades e negociações" },
];

type AcaoAbordagem = "todas" | "enviar_convite" | "enviar_primeira_mensagem" | "enviar_segunda_mensagem" | "ultima_verificacao";
const ACOES_ABORDAGEM: { key: AcaoAbordagem; label: string }[] = [
  { key: "todas", label: "Todas as ações" },
  { key: "enviar_convite", label: "Enviar convite" },
  { key: "enviar_primeira_mensagem", label: "Enviar primeira mensagem" },
  { key: "enviar_segunda_mensagem", label: "Enviar segunda mensagem" },
  { key: "ultima_verificacao", label: "Última verificação" },
];
const ACAO_KEYS = new Set<string>(ACOES_ABORDAGEM.map((a) => a.key));

const RANK_PRIORIDADE: Record<string, number> = { Alta: 0, Média: 1, Baixa: 2, Descartar: 3 };
function rankPrioridade(p: string | null): number {
  return RANK_PRIORIDADE[p ?? ""] ?? 4;
}

/** Base comum a toda linha (de qualquer natureza) para ordenação e badge de prazo. */
type LinhaBase = {
  dataPrevista: string | null;
  prioridade: string | null;
  responsavelNome: string;
  empresaNome: string;
  tipoOrdem: string;
  responsavelId: string | null;
  empresaId: string | null;
};

/**
 * Ordem: fora da view "hoje" → atrasada primeiro, maior atraso primeiro, data mais
 * antiga primeiro, prioridade alta, responsável, empresa. Na view "hoje" → prioridade
 * alta, tipo de ação, responsável, empresa (Parte 9 do pedido).
 */
function compararLinhas(a: LinhaBase, b: LinhaBase, viewJanela: ViewJanela): number {
  if (viewJanela === "hoje") {
    const pa = rankPrioridade(a.prioridade), pb = rankPrioridade(b.prioridade);
    if (pa !== pb) return pa - pb;
    if (a.tipoOrdem !== b.tipoOrdem) return a.tipoOrdem.localeCompare(b.tipoOrdem);
    if (a.responsavelNome !== b.responsavelNome) return a.responsavelNome.localeCompare(b.responsavelNome);
    return a.empresaNome.localeCompare(b.empresaNome);
  }
  const atrasadaA = isAtividadeAtrasada(a);
  const atrasadaB = isAtividadeAtrasada(b);
  if (atrasadaA !== atrasadaB) return atrasadaA ? -1 : 1;
  if (atrasadaA && a.dataPrevista && b.dataPrevista) {
    const diff = diasDeAtraso(a.dataPrevista) - diasDeAtraso(b.dataPrevista);
    if (diff !== 0) return -diff;
  }
  if (a.dataPrevista !== b.dataPrevista) {
    if (!a.dataPrevista) return 1;
    if (!b.dataPrevista) return -1;
    return a.dataPrevista < b.dataPrevista ? -1 : 1;
  }
  const pa = rankPrioridade(a.prioridade), pb = rankPrioridade(b.prioridade);
  if (pa !== pb) return pa - pb;
  if (a.responsavelNome !== b.responsavelNome) return a.responsavelNome.localeCompare(b.responsavelNome);
  return a.empresaNome.localeCompare(b.empresaNome);
}

function filtrarPorJanela<T extends { dataPrevista: string | null }>(linhas: T[], viewJanela: ViewJanela): T[] {
  if (viewJanela === "hoje") return linhas.filter(isAtividadeHoje);
  if (viewJanela === "atrasadas") return linhas.filter(isAtividadeAtrasada);
  if (viewJanela === "futuras") return linhas.filter(isAtividadeFutura);
  return linhas;
}

function aplicarFiltrosComuns<T extends LinhaBase>(
  linhas: T[],
  opts: { somentePrioridadeAlta: boolean; responsavel: string; empresaId: string },
): T[] {
  return linhas.filter((l) => {
    if (opts.somentePrioridadeAlta && l.prioridade !== "Alta") return false;
    if (opts.responsavel !== "all" && l.responsavelId !== opts.responsavel) return false;
    if (opts.empresaId !== "all" && l.empresaId !== opts.empresaId) return false;
    return true;
  });
}

/** Badge de prazo com o texto exato pedido para /atividades — "Hoje" / "Atrasada há Xd". Não reaproveita ActivityBadge (usado em Contatos/Tarefas com "Atrasado", masculino). */
function PrazoBadge({ dataPrevista }: { dataPrevista: string | null }) {
  if (!dataPrevista) return null;
  if (isAtividadeAtrasada({ dataPrevista })) {
    return (
      <span className="text-xs px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-medium whitespace-nowrap">
        Atrasada há {diasDeAtraso(dataPrevista)}d
      </span>
    );
  }
  if (isAtividadeHoje({ dataPrevista })) {
    return (
      <span className="text-xs px-1.5 py-0.5 rounded bg-accent/15 text-accent font-medium whitespace-nowrap">
        Hoje
      </span>
    );
  }
  return null;
}

function copiarTexto(texto: string, label: string) {
  navigator.clipboard.writeText(texto);
  toast.success(`${label} copiada`);
}

// --- Linhas de cada natureza -------------------------------------------------

type ContatoRow = {
  id: string; nome: string; empresa_id: string | null; cargo: string; area: string | null;
  senioridade: string | null; status: string; prioridade: string; proximo_followup: string | null;
  linkedin: string | null; responsavel_id: string | null; data_primeira_abordagem: string | null;
  idioma: string | null; pais: string | null; observacoes: string | null;
};
type TarefaRow = {
  id: string; titulo: string; tipo: string | null; contato_id: string | null; empresa_id: string | null;
  data_vencimento: string | null; prioridade: string; status: string; responsavel_id: string | null;
};
type OportunidadeRow = {
  id: string; nome: string; empresa_id: string | null; contato_id: string | null; etapa: string;
  data_prevista_fechamento: string | null; proxima_acao: string | null; responsavel_id: string | null;
};
type NegocioRow = {
  id: string; nome: string; empresa_id: string | null; status: string; valor_total: number | null;
  probabilidade: number | null; proximo_followup: string | null; responsavel_id: string | null;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };
type ContatoMin = { id: string; nome: string; empresa_id: string | null };

type AbordagemLinha = LinhaBase & {
  contatoId: string; contatoNome: string; cargo: string | null; area: string | null;
  statusCadencia: string; tipo: TipoAtividade; acaoRecomendada: string;
  rotuloReagendar: string | null; linkedin: string | null;
};

type TarefaLinha = LinhaBase & {
  id: string; titulo: string; tipo: string | null; contatoId: string | null; contatoNome: string | null;
  status: string;
};

type OportunidadeLinha = LinhaBase & {
  id: string; origem: "oportunidade" | "negocio"; nome: string; etapaOuStatus: string;
  valor: number | null; probabilidade: number | null; proximoPasso: string | null;
};

const ETAPAS_REUNIAO = ["Reunião agendada"];
const ETAPAS_PROPOSTA_NEGOCIACAO = ["Proposta solicitada", "Proposta enviada", "Negociação"];

function AtividadesPage() {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();

  const [viewJanela, setViewJanela] = useState<ViewJanela>(() => (isViewJanela(search.view) ? search.view : "todas"));
  const [natureza, setNatureza] = useState<Natureza>("abordagens");
  const [acao, setAcao] = useState<AcaoAbordagem>(() => (search.acao && ACAO_KEYS.has(search.acao) ? (search.acao as AcaoAbordagem) : "todas"));
  const [somentePrioridadeAlta, setSomentePrioridadeAlta] = useState(search.prioridade === "alta");
  const [fResponsavel, setFResponsavel] = useState(search.responsavel ?? "all");
  const [fEmpresa, setFEmpresa] = useState(search.empresaId ?? "all");

  useEffect(() => {
    setViewJanela(isViewJanela(search.view) ? search.view : "todas");
    setAcao(search.acao && ACAO_KEYS.has(search.acao) ? (search.acao as AcaoAbordagem) : "todas");
    setSomentePrioridadeAlta(search.prioridade === "alta");
    setFResponsavel(search.responsavel ?? "all");
    setFEmpresa(search.empresaId ?? "all");
  }, [search.view, search.acao, search.prioridade, search.responsavel, search.empresaId]);

  const changeViewJanela = (v: ViewJanela) => {
    setViewJanela(v);
    navigate({ search: (prev) => ({ ...prev, view: v === "todas" ? undefined : v }) });
  };
  const changeAcao = (v: AcaoAbordagem) => {
    setAcao(v);
    navigate({ search: (prev) => ({ ...prev, acao: v === "todas" ? undefined : v }) });
  };
  const changePrioridadeAlta = (v: boolean) => {
    setSomentePrioridadeAlta(v);
    navigate({ search: (prev) => ({ ...prev, prioridade: v ? "alta" : undefined }) });
  };
  const changeResponsavel = (v: string) => {
    setFResponsavel(v);
    navigate({ search: (prev) => ({ ...prev, responsavel: v === "all" ? undefined : v }) });
  };
  const changeEmpresa = (v: string) => {
    setFEmpresa(v);
    navigate({ search: (prev) => ({ ...prev, empresaId: v === "all" ? undefined : v }) });
  };

  const limparFiltros = () => {
    setViewJanela("todas");
    setAcao("todas");
    setSomentePrioridadeAlta(false);
    setFResponsavel("all");
    setFEmpresa("all");
    navigate({ search: {} });
  };

  const filtroAtivo = viewJanela !== "todas" || acao !== "todas" || somentePrioridadeAlta || fResponsavel !== "all" || fEmpresa !== "all";

  // fetchAllRows pagina em lotes de 1000 — um select direto ficaria truncado no
  // limite padrão do PostgREST assim que a base de contatos passasse de 1000 linhas,
  // escondendo silenciosamente atividades reais de hoje/atrasadas que caíssem depois
  // da linha 1000. Sem filtro server-side (mesmo padrão do Dashboard) — o que é
  // "pendente" é decidido client-side, nos useMemo que montam cada seção abaixo.
  const { data: contatosTodos = [], isLoading: lC, isError: eC } = useQuery({
    queryKey: ["atividades", "contatos"],
    queryFn: () => fetchAllRows<ContatoRow>(
      "contatos",
      "id,nome,empresa_id,cargo,area,senioridade,status,prioridade,proximo_followup,linkedin,responsavel_id,data_primeira_abordagem,idioma,pais,observacoes",
    ),
  });
  const { data: tarefasTodas = [], isLoading: lT, isError: eT } = useQuery({
    queryKey: ["atividades", "tarefas"],
    queryFn: () => fetchAllRows<TarefaRow>(
      "tarefas",
      "id,titulo,tipo,contato_id,empresa_id,data_vencimento,prioridade,status,responsavel_id",
    ),
  });
  const { data: oportunidadesTodas = [], isLoading: lO, isError: eO } = useQuery({
    queryKey: ["atividades", "oportunidades"],
    queryFn: () => fetchAllRows<OportunidadeRow>(
      "oportunidades",
      "id,nome,empresa_id,contato_id,etapa,data_prevista_fechamento,proxima_acao,responsavel_id",
    ),
  });
  const { data: negociosTodos = [], isLoading: lN, isError: eN } = useQuery({
    queryKey: ["atividades", "negocios"],
    queryFn: () => fetchAllRows<NegocioRow>(
      "negocios",
      "id,nome,empresa_id,status,valor_total,probabilidade,proximo_followup,responsavel_id",
    ),
  });

  const contatos = useMemo(
    () => contatosTodos.filter((c) => !(STATUS_SEM_ATIVIDADE as readonly string[]).includes(c.status)),
    [contatosTodos],
  );
  const tarefas = useMemo(() => tarefasTodas.filter((t) => !isTarefaSemAtividade(t.status)), [tarefasTodas]);
  const oportunidades = useMemo(
    () => oportunidadesTodas.filter((o) => [...ETAPAS_REUNIAO, ...ETAPAS_PROPOSTA_NEGOCIACAO].includes(o.etapa)),
    [oportunidadesTodas],
  );
  const negocios = useMemo(
    () => negociosTodos.filter((n) => (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(n.status)),
    [negociosTodos],
  );
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const { data: contatosMin = [] } = useQuery({
    queryKey: ["contatos-dropdown-com-empresa"],
    queryFn: () => fetchAllRows<ContatoMin>("contatos", "id,nome,empresa_id"),
  });

  const isLoading = lC || lT || lO || lN;
  const isError = eC || eT || eO || eN;
  const empresaMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);
  const contatoMap = useMemo(() => Object.fromEntries(contatosMin.map((c) => [c.id, c.nome])), [contatosMin]);

  const contatoMensagem = useMemo(() => new Map(
    contatos.map((c) => [c.id, gerarMensagensSugeridasContato({
      nome: c.nome, idioma: c.idioma, pais: c.pais,
      empresa: c.empresa_id ? empresaMap[c.empresa_id] : null, observacoes: c.observacoes, cargo: c.cargo,
    })]),
  ), [contatos, empresaMap]);

  const abordagensRows: AbordagemLinha[] = useMemo(() => contatos.reduce<AbordagemLinha[]>((acc, c) => {
    const tipo = getTipoAtividadeContato(c);
    if (!tipo) return acc;
    acc.push({
      contatoId: c.id, contatoNome: c.nome, cargo: c.cargo, area: c.area,
      statusCadencia: c.status, tipo, acaoRecomendada: getProximaAcaoContato(c),
      rotuloReagendar: getRotuloReagendarCadencia(c.status),
      linkedin: c.linkedin,
      dataPrevista: c.proximo_followup, prioridade: c.prioridade,
      responsavelId: c.responsavel_id, responsavelNome: respMap[c.responsavel_id ?? ""] ?? "—",
      empresaId: c.empresa_id, empresaNome: c.empresa_id ? empresaMap[c.empresa_id] ?? "—" : "—",
      tipoOrdem: DESCRICAO_ATIVIDADE[tipo],
    });
    return acc;
  }, []), [contatos, empresaMap, respMap]);

  const tarefasRows: TarefaLinha[] = useMemo(() => tarefas.map((t) => ({
    id: t.id, titulo: t.titulo, tipo: t.tipo, contatoId: t.contato_id,
    contatoNome: t.contato_id ? contatoMap[t.contato_id] ?? null : null, status: t.status,
    dataPrevista: t.data_vencimento, prioridade: t.prioridade,
    responsavelId: t.responsavel_id, responsavelNome: respMap[t.responsavel_id ?? ""] ?? "—",
    empresaId: t.empresa_id, empresaNome: t.empresa_id ? empresaMap[t.empresa_id] ?? "—" : "—",
    tipoOrdem: t.tipo ?? "Tarefa",
  })), [tarefas, empresaMap, respMap, contatoMap]);

  const oportunidadesRows: OportunidadeLinha[] = useMemo(() => {
    const doOportunidades: OportunidadeLinha[] = oportunidades.map((o) => ({
      id: o.id, origem: "oportunidade", nome: o.nome, etapaOuStatus: o.etapa,
      valor: null, probabilidade: null, proximoPasso: o.proxima_acao,
      dataPrevista: o.data_prevista_fechamento, prioridade: null,
      responsavelId: o.responsavel_id, responsavelNome: respMap[o.responsavel_id ?? ""] ?? "—",
      empresaId: o.empresa_id, empresaNome: o.empresa_id ? empresaMap[o.empresa_id] ?? "—" : "—",
      tipoOrdem: o.etapa,
    }));
    const doNegocios: OportunidadeLinha[] = negocios.map((n) => ({
      id: n.id, origem: "negocio", nome: n.nome, etapaOuStatus: n.status,
      valor: n.valor_total, probabilidade: n.probabilidade, proximoPasso: null,
      dataPrevista: n.proximo_followup, prioridade: null,
      responsavelId: n.responsavel_id, responsavelNome: respMap[n.responsavel_id ?? ""] ?? "—",
      empresaId: n.empresa_id, empresaNome: n.empresa_id ? empresaMap[n.empresa_id] ?? "—" : "—",
      tipoOrdem: n.status,
    }));
    return [...doOportunidades, ...doNegocios];
  }, [oportunidades, negocios, empresaMap, respMap]);

  // Resumo global (não afetado pelos filtros de UI) — mesma régua usada pelo Dashboard,
  // garante que os totais aqui sempre batam com os cards que trazem o usuário até aqui.
  const resumoGlobal = useMemo(() => getResumoAtividades([
    ...abordagensRows.map((a) => ({ dataPrevista: a.dataPrevista, natureza: "abordagem" as NaturezaAtividade })),
    ...tarefasRows.map((t) => ({ dataPrevista: t.dataPrevista, natureza: "tarefa" as NaturezaAtividade })),
    ...oportunidadesRows.map((o) => ({ dataPrevista: o.dataPrevista, natureza: "oportunidade" as NaturezaAtividade })),
  ]), [abordagensRows, tarefasRows, oportunidadesRows]);

  const filtrosComuns = { somentePrioridadeAlta, responsavel: fResponsavel, empresaId: fEmpresa };

  const abordagensNaJanela = useMemo(() => filtrarPorJanela(abordagensRows, viewJanela), [abordagensRows, viewJanela]);
  const tarefasNaJanela = useMemo(() => filtrarPorJanela(tarefasRows, viewJanela), [tarefasRows, viewJanela]);
  const oportunidadesNaJanela = useMemo(() => filtrarPorJanela(oportunidadesRows, viewJanela), [oportunidadesRows, viewJanela]);

  const abordagensExibidas = useMemo(() => {
    const base = acao === "todas" ? abordagensNaJanela : abordagensNaJanela.filter((a) => a.tipo === acao);
    return aplicarFiltrosComuns(base, filtrosComuns).sort((a, b) => compararLinhas(a, b, viewJanela));
  }, [abordagensNaJanela, acao, somentePrioridadeAlta, fResponsavel, fEmpresa, viewJanela]);

  const tarefasExibidas = useMemo(
    () => aplicarFiltrosComuns(tarefasNaJanela, filtrosComuns).sort((a, b) => compararLinhas(a, b, viewJanela)),
    [tarefasNaJanela, somentePrioridadeAlta, fResponsavel, fEmpresa, viewJanela],
  );
  const oportunidadesExibidas = useMemo(
    () => aplicarFiltrosComuns(oportunidadesNaJanela, filtrosComuns).sort((a, b) => compararLinhas(a, b, viewJanela)),
    [oportunidadesNaJanela, somentePrioridadeAlta, fResponsavel, fEmpresa, viewJanela],
  );

  // Paginação client-side por natureza — evita renderizar milhares de linhas de uma vez
  // (a base de contatos já passa de 2 mil; ver fetchAllRows acima).
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [natureza, viewJanela, acao, somentePrioridadeAlta, fResponsavel, fEmpresa]);
  const totalNatureza = natureza === "abordagens" ? abordagensExibidas.length : natureza === "tarefas" ? tarefasExibidas.length : oportunidadesExibidas.length;
  const totalPaginas = Math.max(1, Math.ceil(totalNatureza / PAGE_SIZE));
  const abordagensPagina = useMemo(() => abordagensExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [abordagensExibidas, page]);
  const tarefasPagina = useMemo(() => tarefasExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [tarefasExibidas, page]);
  const oportunidadesPagina = useMemo(() => oportunidadesExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [oportunidadesExibidas, page]);

  const reagendarContatoMut = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const novaData = calcularProximoFollowupPorStatus(status);
      const { error } = await supabase.from("contatos").update({ proximo_followup: novaData }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["atividades"] });
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Follow-up reagendado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const reagendarTarefaMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("tarefas").update({ data_vencimento: somarDias(hojeISO(), 1) }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["atividades"] });
      qc.invalidateQueries({ queryKey: ["tarefas"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Tarefa reagendada");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const concluirTarefaMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("tarefas").update({ status: "Concluída", concluida_em: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["atividades"] });
      qc.invalidateQueries({ queryKey: ["tarefas"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Tarefa concluída");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const { title, subtitle } = useMemo(() => {
    if (viewJanela === "hoje") return { title: "Atividades de hoje", subtitle: "Ações comerciais previstas para hoje." };
    if (viewJanela === "atrasadas") return { title: "Atividades atrasadas", subtitle: "Ações comerciais com prazo anterior a hoje e ainda pendentes." };
    if (viewJanela === "futuras") return { title: "Atividades futuras", subtitle: "Ações comerciais previstas para depois de hoje." };
    return { title: "Atividades comerciais", subtitle: "Central de ações comerciais por tipo de operação." };
  }, [viewJanela]);

  function EstadoVazioSecao({ natureza }: { natureza: Natureza }) {
    if (viewJanela === "hoje") {
      return <EmptyState icon={CheckCircle2} title="Nenhuma atividade prevista para hoje." description="Não há ações comerciais programadas para hoje." />;
    }
    if (viewJanela === "atrasadas") {
      return <EmptyState icon={CheckCircle2} title="Nenhuma atividade atrasada." description="Todas as ações comerciais pendentes estão dentro do prazo." />;
    }
    if (natureza === "abordagens") {
      return <EmptyState icon={CheckCircle2} title="Nenhuma abordagem pendente." description="Não há funcionários aguardando ação comercial neste filtro." />;
    }
    if (natureza === "tarefas") {
      return <EmptyState icon={CheckCircle2} title="Nenhuma tarefa pendente." description="As tarefas comerciais estão em dia." />;
    }
    return <EmptyState icon={CheckCircle2} title="Nenhuma oportunidade com ação pendente." description="As oportunidades não possuem próximos passos pendentes neste filtro." />;
  }

  const mostrarColunaAtraso = viewJanela === "atrasadas";

  return (
    <PageShell>
      <PageHeader
        title={title}
        description={isLoading ? "Carregando atividades…" : isError ? "Erro ao carregar atividades — tente atualizar a página." : subtitle}
      />

      {filtroAtivo && (
        <div className="flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-md border bg-accent/10 text-sm">
          <span>
            Filtro aplicado:{" "}
            {[
              viewJanela !== "todas" ? `Janela = ${VIEWS_JANELA.find((v) => v.key === viewJanela)?.label}` : null,
              acao !== "todas" ? `Ação = ${ACOES_ABORDAGEM.find((a) => a.key === acao)?.label}` : null,
              somentePrioridadeAlta ? "Só prioridade alta" : null,
              fResponsavel !== "all" ? `Responsável = ${respMap[fResponsavel] ?? "—"}` : null,
              fEmpresa !== "all" ? `Empresa = ${empresaMap[fEmpresa] ?? "—"}` : null,
            ].filter(Boolean).join(" · ")}
            {" · "}{resumoGlobal.totalHoje} hoje · {resumoGlobal.totalAtrasadas} atrasadas
          </span>
          <Button variant="ghost" size="sm" onClick={limparFiltros}>
            <X className="h-4 w-4 mr-1" /> Limpar filtro
          </Button>
        </div>
      )}

      <Tabs value={viewJanela} onValueChange={(v) => changeViewJanela(v as ViewJanela)} className="mb-2">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          {VIEWS_JANELA.map((v) => (
            <TabsTrigger key={v.key} value={v.key}>
              {v.label}
              {v.key === "hoje" && ` (${resumoGlobal.totalHoje})`}
              {v.key === "atrasadas" && ` (${resumoGlobal.totalAtrasadas})`}
              {v.key === "futuras" && ` (${resumoGlobal.totalFuturas})`}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card className="p-2.5 mb-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <Button
            variant={somentePrioridadeAlta ? "default" : "outline"}
            onClick={() => changePrioridadeAlta(!somentePrioridadeAlta)}
          >
            Alta prioridade
          </Button>
          <Select value={fResponsavel} onValueChange={changeResponsavel}>
            <SelectTrigger><SelectValue placeholder="Responsável" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os responsáveis</SelectItem>
              {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={fEmpresa} onValueChange={changeEmpresa}>
            <SelectTrigger><SelectValue placeholder="Empresa" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as empresas</SelectItem>
              {empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </Card>

      <Tabs value={natureza} onValueChange={(v) => setNatureza(v as Natureza)} className="mb-3">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          <TabsTrigger value="abordagens">Abordagens ({abordagensExibidas.length})</TabsTrigger>
          <TabsTrigger value="tarefas">Tarefas comerciais ({tarefasExibidas.length})</TabsTrigger>
          <TabsTrigger value="oportunidades">Oportunidades e negociações ({oportunidadesExibidas.length})</TabsTrigger>
        </TabsList>
      </Tabs>

      {natureza === "abordagens" && (
        <>
          <Tabs value={acao} onValueChange={(v) => changeAcao(v as AcaoAbordagem)} className="mb-3">
            <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
              {ACOES_ABORDAGEM.map((a) => <TabsTrigger key={a.key} value={a.key}>{a.label}</TabsTrigger>)}
            </TabsList>
          </Tabs>

          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Funcionário</TableHead>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Cargo / Área</TableHead>
                  <TableHead>Status da cadência</TableHead>
                  <TableHead>Próxima ação</TableHead>
                  <TableHead>Data prevista</TableHead>
                  {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                  <TableHead>Prioridade</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead className="w-32">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
                {isError && <TableRow><TableCell colSpan={10} className="text-center text-destructive py-8">Erro ao carregar atividades — tente atualizar a página.</TableCell></TableRow>}
                {!isLoading && !isError && abordagensExibidas.length === 0 && (
                  <TableRow><TableCell colSpan={10}><EstadoVazioSecao natureza="abordagens" /></TableCell></TableRow>
                )}
                {abordagensPagina.map((a) => {
                  const mensagens = contatoMensagem.get(a.contatoId);
                  const copiarRelevante = a.tipo === "enviar_convite" ? { label: "Copiar mensagem de conexão", texto: mensagens?.mensagemConexao }
                    : a.tipo === "enviar_primeira_mensagem" ? { label: "Copiar primeira mensagem", texto: mensagens?.mensagemPrimeiroContato }
                    : null;
                  const podeReagendar = a.rotuloReagendar && isAtividadeAtrasada(a);
                  return (
                    <TableRow key={a.contatoId}>
                      <TableCell className="text-sm">
                        <Link to="/contatos/$id" params={{ id: a.contatoId }} className="hover:underline hover:text-accent font-medium">{a.contatoNome}</Link>
                      </TableCell>
                      <TableCell className="text-sm">
                        {a.empresaId ? <Link to="/empresas/$id" params={{ id: a.empresaId }} className="hover:underline hover:text-accent">{a.empresaNome}</Link> : "—"}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{[a.cargo, a.area].filter(Boolean).join(" · ") || "—"}</TableCell>
                      <TableCell className="text-sm">{a.statusCadencia}</TableCell>
                      <TableCell className="text-sm max-w-[220px]" title={a.acaoRecomendada}>{a.acaoRecomendada}</TableCell>
                      <TableCell className="text-sm">{a.dataPrevista ? formatDateBR(a.dataPrevista) : "—"}</TableCell>
                      {mostrarColunaAtraso && <TableCell><PrazoBadge dataPrevista={a.dataPrevista} /></TableCell>}
                      <TableCell>{a.prioridade ? <PriorityBadge value={a.prioridade} /> : <span className="text-muted-foreground text-sm">—</span>}</TableCell>
                      <TableCell className="text-sm">{a.responsavelNome}</TableCell>
                      <TableCell>
                        <div className="flex gap-1 justify-end flex-wrap">
                          {a.linkedin && (
                            <Button size="icon" variant="ghost" asChild title="Abrir LinkedIn">
                              <a href={a.linkedin} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /></a>
                            </Button>
                          )}
                          {copiarRelevante?.texto && (
                            <Button size="icon" variant="ghost" title={copiarRelevante.label} onClick={() => copiarTexto(copiarRelevante.texto!, copiarRelevante.label)}>
                              <Copy className="h-4 w-4" />
                            </Button>
                          )}
                          {podeReagendar && (
                            <Button size="icon" variant="ghost" title={a.rotuloReagendar!} onClick={() => reagendarContatoMut.mutate({ id: a.contatoId, status: a.statusCadencia })}>
                              <CalendarClock className="h-4 w-4 text-warning-foreground" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <ListPagination page={page} totalPages={totalPaginas} totalItems={abordagensExibidas.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </Card>
        </>
      )}

      {natureza === "tarefas" && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tarefa</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Empresa relacionada</TableHead>
                <TableHead>Contato relacionado</TableHead>
                <TableHead>Vencimento</TableHead>
                {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                <TableHead>Prioridade</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead className="w-28">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={10} className="text-center text-destructive py-8">Erro ao carregar atividades — tente atualizar a página.</TableCell></TableRow>}
              {!isLoading && !isError && tarefasExibidas.length === 0 && (
                <TableRow><TableCell colSpan={10}><EstadoVazioSecao natureza="tarefas" /></TableCell></TableRow>
              )}
              {tarefasPagina.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="text-sm font-medium">{t.titulo}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{t.tipo ?? "—"}</TableCell>
                  <TableCell className="text-sm">
                    {t.empresaId ? <Link to="/empresas/$id" params={{ id: t.empresaId }} className="hover:underline hover:text-accent">{t.empresaNome}</Link> : "—"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {t.contatoId ? <Link to="/contatos/$id" params={{ id: t.contatoId }} className="hover:underline hover:text-accent">{t.contatoNome ?? "Abrir contato"}</Link> : "—"}
                  </TableCell>
                  <TableCell className="text-sm">{t.dataPrevista ? formatDateBR(t.dataPrevista) : "—"}</TableCell>
                  {mostrarColunaAtraso && <TableCell><PrazoBadge dataPrevista={t.dataPrevista} /></TableCell>}
                  <TableCell>{t.prioridade ? <PriorityBadge value={t.prioridade} /> : <span className="text-muted-foreground text-sm">—</span>}</TableCell>
                  <TableCell className="text-sm">{t.status}</TableCell>
                  <TableCell className="text-sm">{t.responsavelNome}</TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button size="icon" variant="ghost" title="Marcar concluída" onClick={() => concluirTarefaMut.mutate(t.id)}>
                        <Check className="h-4 w-4 text-success" />
                      </Button>
                      {isAtividadeAtrasada(t) && (
                        <Button size="icon" variant="ghost" title="Reagendar +1 dia" onClick={() => reagendarTarefaMut.mutate(t.id)}>
                          <CalendarClock className="h-4 w-4 text-warning-foreground" />
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" asChild title="Editar em Tarefas">
                        <Link to="/tarefas"><ExternalLink className="h-4 w-4" /></Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPagination page={page} totalPages={totalPaginas} totalItems={tarefasExibidas.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
        </Card>
      )}

      {natureza === "oportunidades" && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Oportunidade / Negócio</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Etapa / Status</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Probabilidade</TableHead>
                <TableHead>Próximo passo</TableHead>
                <TableHead>Próximo follow-up</TableHead>
                {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                <TableHead>Responsável</TableHead>
                <TableHead className="w-40">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={10} className="text-center text-destructive py-8">Erro ao carregar atividades — tente atualizar a página.</TableCell></TableRow>}
              {!isLoading && !isError && oportunidadesExibidas.length === 0 && (
                <TableRow><TableCell colSpan={10}><EstadoVazioSecao natureza="oportunidades" /></TableCell></TableRow>
              )}
              {oportunidadesPagina.map((o) => (
                <TableRow key={`${o.origem}:${o.id}`}>
                  <TableCell className="text-sm font-medium">{o.nome}</TableCell>
                  <TableCell className="text-sm">
                    {o.empresaId ? <Link to="/empresas/$id" params={{ id: o.empresaId }} className="hover:underline hover:text-accent">{o.empresaNome}</Link> : "—"}
                  </TableCell>
                  <TableCell className="text-sm">{o.etapaOuStatus}</TableCell>
                  <TableCell className="text-sm">{o.valor != null ? o.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }) : "—"}</TableCell>
                  <TableCell className="text-sm">{o.probabilidade != null ? `${o.probabilidade}%` : "—"}</TableCell>
                  <TableCell className="text-sm max-w-[200px]" title={o.proximoPasso ?? undefined}>{o.proximoPasso ?? "—"}</TableCell>
                  <TableCell className="text-sm">{o.dataPrevista ? formatDateBR(o.dataPrevista) : "—"}</TableCell>
                  {mostrarColunaAtraso && <TableCell><PrazoBadge dataPrevista={o.dataPrevista} /></TableCell>}
                  <TableCell className="text-sm">{o.responsavelNome}</TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end flex-wrap">
                      {o.origem === "negocio" ? (
                        <Button size="sm" variant="ghost" asChild><Link to="/negocios/$id" params={{ id: o.id }}>Abrir negócio</Link></Button>
                      ) : (
                        <Button size="sm" variant="ghost" asChild><Link to="/oportunidades">Abrir oportunidade</Link></Button>
                      )}
                      <Button size="sm" variant="ghost" asChild><Link to="/interacoes">Registrar interação</Link></Button>
                      <Button size="sm" variant="ghost" asChild><Link to="/tarefas">Criar tarefa</Link></Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPagination page={page} totalPages={totalPaginas} totalItems={oportunidadesExibidas.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
        </Card>
      )}
    </PageShell>
  );
}
