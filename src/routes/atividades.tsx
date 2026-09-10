import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/EmptyState";
import { ListPagination } from "@/components/ListPagination";
import { PriorityBadge } from "@/components/StatusBadge";
import { ExternalLink, Copy, Check, CheckCircle2, CalendarClock, UserX } from "lucide-react";
import { isAtividadeAtrasada, isAtividadeHoje, podeReagendarCadencia } from "@/lib/crm/atividades";
import { formatDateBR, getLinkedinHref, formatarContatosResumo } from "@/lib/crm/format";
import { useAtividadesData } from "@/hooks/useAtividadesData";
import { usePendingKeys } from "@/hooks/usePendingKeys";
import { VERIFICACOES_ACEITE_DISPONIVEL } from "@/lib/crm/schemaFlags";
import {
  podeRegistrarVerificacaoAceite,
  getRotuloVerificacaoAceiteComPrazo,
  getMaxVerificacoesAceite,
} from "@/lib/crm/verificacoesAceite";
import { PageShell, PageHeader } from "@/components/PageShell";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { TaskLink } from "@/components/tarefas/TaskLink";
import { JornadaCelula } from "@/components/comercial/JornadaCelula";
import { useModeloComercialPagina } from "@/hooks/useModeloComercialPagina";
import {
  type ViewJanela,
  compararLinhas,
  filtrarPorJanela,
  aplicarFiltrosComuns,
  PrazoBadge,
  copiarTexto,
} from "@/components/atividades/atividadesHelpers";
import { OptionalFilters } from "@/components/OptionalFilters";
import { ActiveFiltersRow, type ActiveFilterItem } from "@/components/ActiveFilters";
import { FilterToolbar, FilterToolbarGroup } from "@/components/FilterToolbar";
import { Label } from "@/components/ui/label";

const PAGE_SIZE = 25;

type AtividadesSearch = {
  view?: string;
  tipo?: string;
  acao?: string;
  prioridade?: string;
  responsavel?: string;
  empresaId?: string;
  /** Drill-down exato de Indicadores Comerciais ("Follow-ups comerciais
   * vencidos" — auditoria de 2026-08-31): exclui `tipo === "verificar_aceite"`
   * das abordagens exibidas, sem precisar de um segundo valor de `acao` que
   * signifique "todas menos uma". Nunca combinado com `acao` (o card de
   * origem usa um ou outro, nunca os dois). */
  excluirAceite?: boolean;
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
    excluirAceite: search.excluirAceite === true || search.excluirAceite === "1" ? true : undefined,
  }),
});

// ---------------------------------------------------------------------------
// Dimensão 1: janela de data (hoje / atrasadas / futuras / todas) — controla
// QUAIS linhas aparecem, nunca mistura hoje com atrasada (Parte 1 do pedido).
// ---------------------------------------------------------------------------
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

type AcaoAbordagem =
  | "todas"
  | "enviar_convite"
  | "verificar_aceite"
  | "enviar_primeira_mensagem"
  | "verificar_resposta_apresentacao";
const ACOES_ABORDAGEM: { key: AcaoAbordagem; label: string }[] = [
  { key: "todas", label: "Todas as ações" },
  { key: "enviar_convite", label: "Enviar convite" },
  // Adicionada para o drill-down exato de "Verificações de aceite vencidas"
  // (Indicadores Comerciais, auditoria de 2026-08-31) — mesmo valor de
  // AbordagemLinha.tipo já usado por getTipoAtividadeContato (atividades.ts),
  // nunca uma segunda régua.
  { key: "verificar_aceite", label: "Verificar aceite" },
  { key: "enviar_primeira_mensagem", label: "Enviar primeira mensagem" },
  { key: "verificar_resposta_apresentacao", label: "Verificar resposta da apresentação" },
];
const ACAO_KEYS = new Set<string>(ACOES_ABORDAGEM.map((a) => a.key));

function AtividadesPage() {
  const navigate = Route.useNavigate();
  const search = Route.useSearch();

  const [viewJanela, setViewJanela] = useState<ViewJanela>(() =>
    isViewJanela(search.view) ? search.view : "todas",
  );
  const [natureza, setNatureza] = useState<Natureza>("abordagens");
  const [acao, setAcao] = useState<AcaoAbordagem>(() =>
    search.acao && ACAO_KEYS.has(search.acao) ? (search.acao as AcaoAbordagem) : "todas",
  );
  const [somentePrioridadeAlta, setSomentePrioridadeAlta] = useState(search.prioridade === "alta");
  const [fResponsavel, setFResponsavel] = useState(search.responsavel ?? "all");
  const [fEmpresa, setFEmpresa] = useState(search.empresaId ?? "all");
  // "Tipo" só se aplica à aba Oportunidades e negociações — distingue as duas
  // origens que essa aba mistura (oportunidades vs. negocios).
  const [fTipo, setFTipo] = useState<"all" | "oportunidade" | "negocio">("all");
  // Rascunho do painel "Filtros adicionais" — só chama changeResponsavel/changeEmpresa
  // (que já gravam na URL) ao clicar Aplicar.
  const [optFiltersOpen, setOptFiltersOpen] = useState(false);
  const [draftResponsavel, setDraftResponsavel] = useState(fResponsavel);
  const [draftEmpresa, setDraftEmpresa] = useState(fEmpresa);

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

  // Drill-down exato de "Follow-ups comerciais vencidos" (Indicadores
  // Comerciais) — nunca um estado local (é só-leitura da URL, o card de
  // origem sempre define o valor, nunca um toggle nesta tela).
  const excluirAceite = search.excluirAceite === true;

  const filtroAtivo =
    viewJanela !== "todas" ||
    acao !== "todas" ||
    excluirAceite ||
    somentePrioridadeAlta ||
    fResponsavel !== "all" ||
    fEmpresa !== "all";

  const {
    isLoading,
    isError,
    empresas,
    responsaveis,
    empresaMap,
    respMap,
    abordagensRows,
    tarefasRows,
    oportunidadesRows,
    contatoMensagem,
    resumoGlobal,
    reagendarContatoMut,
    reagendarTarefaMut,
    concluirTarefaMut,
    registrarVerificacaoAceiteMut,
  } = useAtividadesData();
  const salvandoPorContato = usePendingKeys();

  // Esta página (central completa) continua com seleção única de
  // responsável/empresa via URL — só adapta para o formato compartilhado de
  // FiltrosComuns (agora multi-seleção, usado pelas visões dedicadas de
  // Hoje/Atrasadas). "all" sempre vira lista vazia (nenhum filtro).
  //
  // `useMemo` (auditoria técnica, 2026-09-10): este objeto era recriado a cada
  // render, então os 4 `useMemo` que filtram/ordenam as listas abaixo NÃO
  // podiam depender dele sem perder a memoização — dependiam das primitivas
  // (`somentePrioridadeAlta`/`fResponsavel`/`fEmpresa`) e o
  // react-hooks/exhaustive-deps acusava dependência faltante nos 4. O
  // comportamento estava correto (as primitivas determinam o objeto por
  // completo), mas o grafo de dependências mentia. Memoizando aqui, os memos
  // abaixo passam a declarar `filtrosComuns` de verdade: mesma memoização,
  // dependência honesta, 4 avisos a menos.
  const filtrosComuns = useMemo(
    () => ({
      somentePrioridadeAlta,
      responsaveis: fResponsavel === "all" ? [] : [fResponsavel],
      empresas: fEmpresa === "all" ? [] : [fEmpresa],
      prioridades: [],
      dataDe: "",
      dataAte: "",
    }),
    [somentePrioridadeAlta, fResponsavel, fEmpresa],
  );

  const abordagensNaJanela = useMemo(
    () => filtrarPorJanela(abordagensRows, viewJanela),
    [abordagensRows, viewJanela],
  );
  const tarefasNaJanela = useMemo(
    () => filtrarPorJanela(tarefasRows, viewJanela),
    [tarefasRows, viewJanela],
  );
  const oportunidadesNaJanela = useMemo(
    () => filtrarPorJanela(oportunidadesRows, viewJanela),
    [oportunidadesRows, viewJanela],
  );

  const abordagensExibidas = useMemo(() => {
    let base =
      acao === "todas" ? abordagensNaJanela : abordagensNaJanela.filter((a) => a.tipo === acao);
    if (excluirAceite) base = base.filter((a) => a.tipo !== "verificar_aceite");
    return aplicarFiltrosComuns(base, filtrosComuns).sort((a, b) =>
      compararLinhas(a, b, viewJanela),
    );
  }, [abordagensNaJanela, acao, excluirAceite, filtrosComuns, viewJanela]);

  const tarefasExibidas = useMemo(
    () =>
      aplicarFiltrosComuns(tarefasNaJanela, filtrosComuns).sort((a, b) =>
        compararLinhas(a, b, viewJanela),
      ),
    [tarefasNaJanela, filtrosComuns, viewJanela],
  );
  const oportunidadesExibidas = useMemo(() => {
    const base =
      fTipo === "all"
        ? oportunidadesNaJanela
        : oportunidadesNaJanela.filter((o) => o.origem === fTipo);
    return aplicarFiltrosComuns(base, filtrosComuns).sort((a, b) =>
      compararLinhas(a, b, viewJanela),
    );
  }, [oportunidadesNaJanela, fTipo, filtrosComuns, viewJanela]);
  // Oportunidades/negócios ativos sem próxima ação/data — nunca aparecem nas
  // janelas "hoje"/"atrasadas"/"futuras" (não têm data para julgar isso), mas
  // nunca podem simplesmente desaparecer sem aviso (só na aba "todas" já
  // aparecem normalmente, com "—" na coluna de data).
  const oportunidadesSemData = useMemo(
    () =>
      aplicarFiltrosComuns(
        oportunidadesRows.filter((o) => !o.dataPrevista),
        filtrosComuns,
      ),
    [oportunidadesRows, filtrosComuns],
  );

  // Paginação client-side por natureza — evita renderizar milhares de linhas de uma vez
  // (a base de contatos já passa de 2 mil; ver fetchAllRows acima).
  const [page, setPage] = useState(1);
  useEffect(() => {
    setPage(1);
  }, [natureza, viewJanela, acao, fTipo, somentePrioridadeAlta, fResponsavel, fEmpresa]);
  const totalNatureza =
    natureza === "abordagens"
      ? abordagensExibidas.length
      : natureza === "tarefas"
        ? tarefasExibidas.length
        : oportunidadesExibidas.length;
  const totalPaginas = Math.max(1, Math.ceil(totalNatureza / PAGE_SIZE));
  const abordagensPagina = useMemo(
    () => abordagensExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [abordagensExibidas, page],
  );
  const tarefasPagina = useMemo(
    () => tarefasExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [tarefasExibidas, page],
  );
  const oportunidadesPagina = useMemo(
    () => oportunidadesExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [oportunidadesExibidas, page],
  );

  // Jornada comercial das linhas VISÍVEIS — mesma régua e mesmo hook das visões
  // dedicadas (/atividades-hoje, /atividades-atrasadas), para as duas telas
  // nunca contarem a mesma jornada de formas diferentes. Uma consulta por lote,
  // nunca uma por linha. Tarefa só tem jornada com EXATAMENTE um contato.
  const contatosParaJornada = useMemo(() => {
    if (natureza === "abordagens") {
      return abordagensPagina.map((a) => ({
        id: a.contatoId,
        status: a.statusCadencia,
        responsavel_id: a.responsavelId,
        proximo_followup: a.dataPrevista,
        verificacoes_convite: a.verificacoesConvite,
      }));
    }
    if (natureza === "tarefas") {
      return tarefasPagina
        .filter((t) => t.contatos.length === 1 && t.contatos[0].status)
        .map((t) => ({
          id: t.contatos[0].id,
          status: t.contatos[0].status as string,
          responsavel_id: t.contatos[0].responsavel_id ?? null,
          proximo_followup: t.contatos[0].proximo_followup ?? null,
        }));
    }
    return [];
  }, [natureza, abordagensPagina, tarefasPagina]);

  const { modeloPorContato, carregandoInteracoes } = useModeloComercialPagina(contatosParaJornada);

  const { title, subtitle } = useMemo(() => {
    if (viewJanela === "hoje")
      return { title: "Atividades de hoje", subtitle: "Ações comerciais previstas para hoje." };
    if (viewJanela === "atrasadas")
      return {
        title: "Atividades atrasadas",
        subtitle: "Ações comerciais com prazo anterior a hoje e ainda pendentes.",
      };
    if (viewJanela === "futuras")
      return {
        title: "Atividades futuras",
        subtitle: "Ações comerciais previstas para depois de hoje.",
      };
    return {
      title: "Atividades comerciais",
      subtitle: "Central de ações comerciais por tipo de operação.",
    };
  }, [viewJanela]);

  function EstadoVazioSecao({ natureza }: { natureza: Natureza }) {
    if (viewJanela === "hoje") {
      return (
        <EmptyState
          icon={CheckCircle2}
          title="Nenhuma atividade prevista para hoje."
          description="Não há ações comerciais programadas para hoje."
        />
      );
    }
    if (viewJanela === "atrasadas") {
      return (
        <EmptyState
          icon={CheckCircle2}
          title="Nenhuma atividade atrasada."
          description="Todas as ações comerciais pendentes estão dentro do prazo."
        />
      );
    }
    if (natureza === "abordagens") {
      return (
        <EmptyState
          icon={CheckCircle2}
          title="Nenhuma abordagem pendente."
          description="Não há funcionários aguardando ação comercial neste filtro."
        />
      );
    }
    if (natureza === "tarefas") {
      return (
        <EmptyState
          icon={CheckCircle2}
          title="Nenhuma tarefa pendente."
          description="As tarefas comerciais estão em dia."
        />
      );
    }
    return (
      <EmptyState
        icon={CheckCircle2}
        title="Nenhuma oportunidade com ação pendente."
        description="As oportunidades não possuem próximos passos pendentes neste filtro."
      />
    );
  }

  const mostrarColunaAtraso = viewJanela === "atrasadas";

  return (
    <PageShell>
      <PageHeader
        title={title}
        description={
          isLoading
            ? "Carregando atividades…"
            : isError
              ? "Erro ao carregar atividades — tente atualizar a página."
              : subtitle
        }
      />

      {/* Nível 1 — JANELA DE TEMPO: segmented control (escolha mutuamente
          exclusiva de quando as atividades acontecem). Contagem já embutida
          no rótulo — nunca repetida depois num banner separado (refatoração
          de hierarquia visual, 2026-09-04). */}
      <Tabs
        value={viewJanela}
        onValueChange={(v) => changeViewJanela(v as ViewJanela)}
        className="mb-2"
      >
        <TabsList variant="segmented" className="flex-wrap">
          {VIEWS_JANELA.map((v) => (
            <TabsTrigger key={v.key} variant="segmented" value={v.key}>
              {v.label}
              {v.key === "hoje" && ` (${resumoGlobal.totalHoje})`}
              {v.key === "atrasadas" && ` (${resumoGlobal.totalAtrasadas})`}
              {v.key === "futuras" && ` (${resumoGlobal.totalFuturas})`}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {/* Nível 2 — TIPO: segmented control (abordagem/tarefa/oportunidade
          nunca aparecem juntas na mesma tabela). */}
      <Tabs value={natureza} onValueChange={(v) => setNatureza(v as Natureza)} className="mb-3">
        <TabsList variant="segmented" className="flex-wrap">
          <TabsTrigger variant="segmented" value="abordagens">
            Abordagens ({abordagensExibidas.length})
          </TabsTrigger>
          <TabsTrigger variant="segmented" value="tarefas">
            Tarefas comerciais ({tarefasExibidas.length})
          </TabsTrigger>
          <TabsTrigger variant="segmented" value="oportunidades">
            Oportunidades e negociações ({oportunidadesExibidas.length})
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* "Alta prioridade" e "Filtros adicionais" são FILTROS, nunca um novo
          nível de navegação — vivem na toolbar de filtros, não em mais uma
          fileira de abas (refatoração de hierarquia visual, 2026-09-04).
          changeResponsavel/changeEmpresa já gravam na URL — o painel só adia
          a chamada para o clique em Aplicar (evita 1 navigate por tecla/
          clique dentro do painel). */}
      <FilterToolbar className="mb-2">
        <FilterToolbarGroup>
          <Button
            variant={somentePrioridadeAlta ? "default" : "outline"}
            onClick={() => changePrioridadeAlta(!somentePrioridadeAlta)}
          >
            Alta prioridade
          </Button>
          <OptionalFilters
            open={optFiltersOpen}
            onOpenChange={(o) => {
              if (o) {
                setDraftResponsavel(fResponsavel);
                setDraftEmpresa(fEmpresa);
              }
              setOptFiltersOpen(o);
            }}
            activeCount={(fResponsavel !== "all" ? 1 : 0) + (fEmpresa !== "all" ? 1 : 0)}
            onApply={() => {
              changeResponsavel(draftResponsavel);
              changeEmpresa(draftEmpresa);
            }}
            onClear={() => {
              changeResponsavel("all");
              changeEmpresa("all");
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="opt-filtro-resp-atividades-hub">Responsável</Label>
              <Select value={draftResponsavel} onValueChange={setDraftResponsavel}>
                <SelectTrigger id="opt-filtro-resp-atividades-hub">
                  <SelectValue placeholder="Responsável" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os responsáveis</SelectItem>
                  {responsaveis.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="opt-filtro-empresa-atividades-hub">Empresa</Label>
              <Select value={draftEmpresa} onValueChange={setDraftEmpresa}>
                <SelectTrigger id="opt-filtro-empresa-atividades-hub">
                  <SelectValue placeholder="Empresa" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as empresas</SelectItem>
                  {empresas.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </OptionalFilters>
        </FilterToolbarGroup>
      </FilterToolbar>

      {/* Filtros ativos — versão compacta (refatoração de hierarquia visual,
          2026-09-04): substitui o banner grande "Filtro aplicado: Janela = X
          · Y hoje · Z atrasadas", que repetia números já visíveis nas abas
          acima. Cada filtro é removível individualmente; "Limpar tudo" some
          por trás de `onClearAll` quando não há nada para limpar. */}
      <ActiveFiltersRow
        className="mb-3"
        onClearAll={filtroAtivo ? limparFiltros : undefined}
        filtros={[
          viewJanela !== "todas"
            ? {
                key: "janela",
                label: VIEWS_JANELA.find((v) => v.key === viewJanela)?.label ?? viewJanela,
                onRemove: () => changeViewJanela("todas"),
              }
            : null,
          acao !== "todas"
            ? {
                key: "acao",
                label: ACOES_ABORDAGEM.find((a) => a.key === acao)?.label ?? acao,
                onRemove: () => changeAcao("todas"),
              }
            : null,
          excluirAceite
            ? {
                key: "excluir-aceite",
                label: "Só follow-up comercial",
                onRemove: () =>
                  navigate({ search: (prev) => ({ ...prev, excluirAceite: undefined }) }),
              }
            : null,
          somentePrioridadeAlta
            ? {
                key: "prioridade-alta",
                label: "Alta prioridade",
                onRemove: () => changePrioridadeAlta(false),
              }
            : null,
          fResponsavel !== "all"
            ? {
                key: "responsavel",
                label: `Responsável: ${respMap[fResponsavel] ?? "—"}`,
                onRemove: () => changeResponsavel("all"),
              }
            : null,
          fEmpresa !== "all"
            ? {
                key: "empresa",
                label: `Empresa: ${empresaMap[fEmpresa] ?? "—"}`,
                onRemove: () => changeEmpresa("all"),
              }
            : null,
        ].filter((f): f is ActiveFilterItem => f !== null)}
      />

      {natureza === "abordagens" && (
        <>
          {/* Nível 3 — AÇÃO: fileira de filtro (variant="filter"), mais leve
              que Janela/Tipo — é a dimensão mais granular e opcional. */}
          <Tabs value={acao} onValueChange={(v) => changeAcao(v as AcaoAbordagem)} className="mb-3">
            <TabsList variant="filter">
              {ACOES_ABORDAGEM.map((a) => (
                <TabsTrigger key={a.key} variant="filter" value={a.key}>
                  {a.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contato</TableHead>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Cargo / Área</TableHead>
                  <TableHead>Status da cadência</TableHead>
                  <TableHead>Próxima ação</TableHead>
                  <TableHead>Data prevista</TableHead>
                  {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                  <TableHead>Jornada</TableHead>
                  <TableHead>Prioridade</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead className="w-32">Ações</TableHead>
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
                      Erro ao carregar atividades — tente atualizar a página.
                    </TableCell>
                  </TableRow>
                )}
                {!isLoading && !isError && abordagensExibidas.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={11}>
                      <EstadoVazioSecao natureza="abordagens" />
                    </TableCell>
                  </TableRow>
                )}
                {abordagensPagina.map((a) => {
                  const mensagens = contatoMensagem.get(a.contatoId);
                  const copiarRelevante =
                    a.tipo === "enviar_convite"
                      ? { label: "Copiar mensagem de conexão", texto: mensagens?.mensagemConexao }
                      : a.tipo === "enviar_primeira_mensagem"
                        ? {
                            label: "Copiar primeira mensagem",
                            texto: mensagens?.mensagemPrimeiroContato,
                          }
                        : null;
                  const podeReagendar = podeReagendarCadencia(a);
                  // Mesma condição de AtividadesJanelaFixaView.tsx (fonte única de
                  // comportamento — ver STATUS_ELEGIVEIS_VERIFICACAO_ACEITE): sem
                  // isto, reagendar por aqui reagendaria a data sem nunca incrementar
                  // `verificacoes_convite`, e a cadência nunca chegaria a "Verificações
                  // sem aceite" para quem só usa a central completa de Atividades.
                  const podeVerificarAceite =
                    VERIFICACOES_ACEITE_DISPONIVEL &&
                    podeRegistrarVerificacaoAceite(a.statusCadencia) &&
                    (isAtividadeHoje(a) || isAtividadeAtrasada(a));
                  return (
                    <TableRow key={a.contatoId}>
                      <TableCell className="text-sm">
                        <ContatoNomeLinkedin
                          id={a.contatoId}
                          nome={a.contatoNome}
                          linkedin={a.linkedin}
                        />
                      </TableCell>
                      <TableCell className="text-sm">
                        {a.empresaId ? (
                          <Link
                            to="/empresas/$id"
                            params={{ id: a.empresaId }}
                            className="hover:underline hover:text-accent"
                          >
                            {a.empresaNome}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {[a.cargo, a.area].filter(Boolean).join(" · ") || "—"}
                      </TableCell>
                      <TableCell className="text-sm">{a.statusCadencia}</TableCell>
                      <TableCell className="text-sm max-w-[220px]" title={a.acaoRecomendada}>
                        {a.acaoRecomendada}
                      </TableCell>
                      <TableCell className="text-sm">
                        {a.dataPrevista ? formatDateBR(a.dataPrevista) : "—"}
                      </TableCell>
                      {mostrarColunaAtraso && (
                        <TableCell>
                          <PrazoBadge dataPrevista={a.dataPrevista} />
                        </TableCell>
                      )}
                      <TableCell>
                        <JornadaCelula
                          modelo={modeloPorContato[a.contatoId]}
                          nomePorResponsavel={respMap}
                          carregando={carregandoInteracoes}
                        />
                      </TableCell>
                      <TableCell>
                        {a.prioridade ? (
                          <PriorityBadge value={a.prioridade} />
                        ) : (
                          <span className="text-muted-foreground text-sm">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{a.responsavelNome}</TableCell>
                      <TableCell>
                        <div className="flex gap-1 justify-end flex-wrap">
                          {getLinkedinHref(a.linkedin) && (
                            <Button
                              size="icon"
                              variant="ghost"
                              asChild
                              title="Abrir LinkedIn"
                              aria-label="Abrir LinkedIn"
                            >
                              <a
                                href={getLinkedinHref(a.linkedin)!}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink className="h-4 w-4" />
                              </a>
                            </Button>
                          )}
                          {copiarRelevante?.texto && (
                            <Button
                              size="icon"
                              variant="ghost"
                              title={copiarRelevante.label}
                              aria-label={copiarRelevante.label}
                              onClick={() =>
                                copiarTexto(copiarRelevante.texto!, copiarRelevante.label)
                              }
                            >
                              <Copy className="h-4 w-4" />
                            </Button>
                          )}
                          {podeVerificarAceite ? (
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={salvandoPorContato.has(`${a.contatoId}:verificacaoAceite`)}
                              title={`${getRotuloVerificacaoAceiteComPrazo(a.statusCadencia, a.verificacoesConvite)} (verificação ${a.verificacoesConvite + 1} de ${getMaxVerificacoesAceite(a.statusCadencia)})`}
                              aria-label={`${getRotuloVerificacaoAceiteComPrazo(a.statusCadencia, a.verificacoesConvite)} (verificação ${a.verificacoesConvite + 1} de ${getMaxVerificacoesAceite(a.statusCadencia)})`}
                              onClick={() => {
                                const chave = `${a.contatoId}:verificacaoAceite`;
                                salvandoPorContato.add(chave);
                                registrarVerificacaoAceiteMut.mutate(
                                  {
                                    id: a.contatoId,
                                    contagemAtual: a.verificacoesConvite,
                                    status: a.statusCadencia,
                                    empresaId: a.empresaId,
                                    responsavelId: a.responsavelId,
                                    prazoAnterior: a.dataPrevista,
                                  },
                                  { onSettled: () => salvandoPorContato.remove(chave) },
                                );
                              }}
                            >
                              <UserX className="h-4 w-4 text-warning-foreground" />
                            </Button>
                          ) : (
                            podeReagendar && (
                              <Button
                                size="icon"
                                variant="ghost"
                                disabled={reagendarContatoMut.isPending}
                                title={a.rotuloReagendar!}
                                aria-label={a.rotuloReagendar!}
                                onClick={() =>
                                  reagendarContatoMut.mutate({
                                    id: a.contatoId,
                                    status: a.statusCadencia,
                                    empresaId: a.empresaId,
                                    responsavelId: a.responsavelId,
                                    prazoAnterior: a.dataPrevista,
                                  })
                                }
                              >
                                <CalendarClock className="h-4 w-4 text-warning-foreground" />
                              </Button>
                            )
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <ListPagination
              page={page}
              totalPages={totalPaginas}
              totalItems={abordagensExibidas.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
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
                <TableHead>Jornada</TableHead>
                <TableHead>Vencimento</TableHead>
                {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                <TableHead>Prioridade</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead className="w-28">Ações</TableHead>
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
                    Erro ao carregar atividades — tente atualizar a página.
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && !isError && tarefasExibidas.length === 0 && (
                <TableRow>
                  <TableCell colSpan={11}>
                    <EstadoVazioSecao natureza="tarefas" />
                  </TableCell>
                </TableRow>
              )}
              {tarefasPagina.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="text-sm font-medium">
                    <TaskLink taskId={t.id} titulo={t.titulo}>
                      {t.titulo}
                    </TaskLink>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{t.tipo ?? "—"}</TableCell>
                  <TableCell className="text-sm">
                    {t.empresaId ? (
                      <Link
                        to="/empresas/$id"
                        params={{ id: t.empresaId }}
                        className="hover:underline hover:text-accent"
                      >
                        {t.empresaNome}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {t.contatos.length === 0 && "—"}
                    {t.contatos.length > 0 && (
                      <div
                        className="flex items-center gap-1 flex-wrap"
                        aria-label={formatarContatosResumo(t.contatos)}
                      >
                        <ContatoNomeLinkedin
                          id={t.contatos[0].id}
                          nome={t.contatos[0].nome}
                          linkedin={t.contatos[0].linkedin}
                        />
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
                  </TableCell>
                  <TableCell>
                    <JornadaCelula
                      modelo={
                        t.contatos.length === 1 ? modeloPorContato[t.contatos[0].id] : undefined
                      }
                      nomePorResponsavel={respMap}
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
                    {t.dataPrevista ? formatDateBR(t.dataPrevista) : "—"}
                  </TableCell>
                  {mostrarColunaAtraso && (
                    <TableCell>
                      <PrazoBadge dataPrevista={t.dataPrevista} />
                    </TableCell>
                  )}
                  <TableCell>
                    {t.prioridade ? (
                      <PriorityBadge value={t.prioridade} />
                    ) : (
                      <span className="text-muted-foreground text-sm">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{t.status}</TableCell>
                  <TableCell className="text-sm">{t.responsavelNome}</TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={concluirTarefaMut.isPending}
                        title="Marcar concluída"
                        aria-label="Marcar concluída"
                        onClick={() => concluirTarefaMut.mutate(t.id)}
                      >
                        <Check className="h-4 w-4 text-success" />
                      </Button>
                      {isAtividadeAtrasada(t) && (
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={reagendarTarefaMut.isPending}
                          title="Reagendar +1 dia"
                          aria-label="Reagendar +1 dia"
                          onClick={() => reagendarTarefaMut.mutate(t.id)}
                        >
                          <CalendarClock className="h-4 w-4 text-warning-foreground" />
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        asChild
                        title="Abrir tarefa"
                        aria-label="Abrir tarefa"
                      >
                        <Link to="/tarefas/$id" params={{ id: t.id }}>
                          <ExternalLink className="h-4 w-4" />
                        </Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPagination
            page={page}
            totalPages={totalPaginas}
            totalItems={tarefasExibidas.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </Card>
      )}

      {natureza === "oportunidades" && (
        <>
          <Tabs value={fTipo} onValueChange={(v) => setFTipo(v as typeof fTipo)} className="mb-3">
            <TabsList variant="filter">
              <TabsTrigger variant="filter" value="all">
                Todos os tipos
              </TabsTrigger>
              <TabsTrigger variant="filter" value="oportunidade">
                Oportunidades
              </TabsTrigger>
              <TabsTrigger variant="filter" value="negocio">
                Negociações
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {oportunidadesSemData.length > 0 && viewJanela !== "todas" && (
            <div className="mb-3 text-sm rounded-md border border-warning/40 bg-warning/10 text-warning-foreground px-3 py-2">
              {oportunidadesSemData.length} oportunidade(s)/negócio(s) ativo(s) sem próxima ação
              definida — não aparecem nesta janela porque não têm data, mas continuam pendentes de
              acompanhamento. Veja a aba "Todas".
            </div>
          )}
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
                      Erro ao carregar atividades — tente atualizar a página.
                    </TableCell>
                  </TableRow>
                )}
                {!isLoading && !isError && oportunidadesExibidas.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10}>
                      <EstadoVazioSecao natureza="oportunidades" />
                    </TableCell>
                  </TableRow>
                )}
                {oportunidadesPagina.map((o) => (
                  <TableRow key={`${o.origem}:${o.id}`}>
                    <TableCell className="text-sm font-medium">{o.nome}</TableCell>
                    <TableCell className="text-sm">
                      {o.empresaId ? (
                        <Link
                          to="/empresas/$id"
                          params={{ id: o.empresaId }}
                          className="hover:underline hover:text-accent"
                        >
                          {o.empresaNome}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{o.etapaOuStatus}</TableCell>
                    <TableCell className="text-sm">
                      {o.valor != null
                        ? o.valor.toLocaleString("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                            maximumFractionDigits: 0,
                          })
                        : "—"}
                    </TableCell>
                    <TableCell className="text-sm">
                      {o.probabilidade != null ? `${o.probabilidade}%` : "—"}
                    </TableCell>
                    <TableCell
                      className="text-sm max-w-[200px]"
                      title={o.proximoPasso ?? undefined}
                    >
                      {o.proximoPasso ?? "—"}
                    </TableCell>
                    <TableCell className="text-sm">
                      {o.dataPrevista ? formatDateBR(o.dataPrevista) : "—"}
                    </TableCell>
                    {mostrarColunaAtraso && (
                      <TableCell>
                        <PrazoBadge dataPrevista={o.dataPrevista} />
                      </TableCell>
                    )}
                    <TableCell className="text-sm">{o.responsavelNome}</TableCell>
                    <TableCell>
                      <div className="flex gap-1 justify-end flex-wrap">
                        {o.origem === "negocio" ? (
                          <Button size="sm" variant="ghost" asChild>
                            <Link to="/negocios/$id" params={{ id: o.id }}>
                              Abrir negócio
                            </Link>
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" asChild>
                            <Link to="/oportunidades">Abrir oportunidade</Link>
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" asChild>
                          <Link to="/interacoes">Registrar interação</Link>
                        </Button>
                        <Button size="sm" variant="ghost" asChild>
                          <Link to="/tarefas">Criar tarefa</Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <ListPagination
              page={page}
              totalPages={totalPaginas}
              totalItems={oportunidadesExibidas.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </Card>
        </>
      )}
    </PageShell>
  );
}
