import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import { MultiSelectFilterList } from "@/components/FilterableColumnHeader";
import { ActiveFiltersRow } from "@/components/ActiveFilters";
import { PriorityBadge } from "@/components/StatusBadge";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { getLinkedinHref } from "@/lib/crm/format";
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import { ConflitoEmpresaDialog } from "@/components/ConflitoEmpresaDialog";
import { AbrirLinkedinsButton } from "@/components/atividades/AbrirLinkedinsButton";
import { useConflitoEmpresaEmAgendamento } from "@/hooks/useConflitoEmpresaEmAgendamento";
import { ChevronDown, ChevronRight, Filter, LayoutGrid, Linkedin, List, X } from "lucide-react";
import { STATUS_ABORDAGEM_OFICIAIS } from "@/lib/crm/situacao";
import {
  SERVICOS_PRODUTOS_CONTATO,
  normalizarArrayServicosProduto,
  AREAS,
  SENIORIDADES,
} from "@/lib/crm/constants";
import { protegerPatchServicosProduto } from "@/lib/crm/schemaFlags";
import { parseListaFiltro, serializarListaFiltro, alternarValorLista } from "@/lib/crm/filtros";
import {
  getProximaAcaoContato,
  aplicarRegraFollowupPorStatus,
  hojeISO,
  apenasData,
} from "@/lib/crm/atividades";
import {
  ORDENACOES_LEADS,
  LABEL_ORDENACAO_LEADS,
  CATEGORIAS_ATENCAO_LEADS,
  type OrdenacaoLeads,
  type CategoriaAtencaoLeads,
} from "@/lib/crm/leadsPipeline";
import {
  useLeadsResumoData,
  useColunasLeads,
  useLeadsCardExtras,
  useMoverStatusLead,
  FILTROS_LEADS_VAZIO,
  filtrosLeadsAtivos,
  TAMANHO_PAGINA_COLUNA,
  type FiltrosLeads,
  type LeadCardRow,
  type ColunaLeadState,
} from "@/hooks/useLeadsPipeline";

type Modo = "pipeline" | "lista";
const MODOS: Modo[] = ["pipeline", "lista"];

type LeadsSearch = {
  modo?: Modo;
  busca?: string;
  responsavelId?: string;
  produto?: string;
  empresaId?: string;
  area?: string;
  nivel?: string;
  etapa?: string;
  atencao?: CategoriaAtencaoLeads;
  ordenacao?: OrdenacaoLeads;
};

export const Route = createFileRoute("/leads")({
  component: LeadsPage,
  validateSearch: (search: Record<string, unknown>): LeadsSearch => ({
    modo: MODOS.includes(search.modo as Modo) ? (search.modo as Modo) : undefined,
    busca: typeof search.busca === "string" ? search.busca : undefined,
    responsavelId: typeof search.responsavelId === "string" ? search.responsavelId : undefined,
    produto: typeof search.produto === "string" ? search.produto : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    area: typeof search.area === "string" ? search.area : undefined,
    nivel: typeof search.nivel === "string" ? search.nivel : undefined,
    etapa: (STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes(search.etapa as string)
      ? (search.etapa as string)
      : undefined,
    atencao: (CATEGORIAS_ATENCAO_LEADS as readonly string[]).includes(search.atencao as string)
      ? (search.atencao as CategoriaAtencaoLeads)
      : undefined,
    ordenacao: (ORDENACOES_LEADS as readonly string[]).includes(search.ordenacao as string)
      ? (search.ordenacao as OrdenacaoLeads)
      : undefined,
  }),
});
type Responsavel = { id: string; nome: string };

/** "há N dias"/"hoje" — presentacional, calendário local (mesmo princípio de
 * hojeISO/apenasData: nunca UTC direto, que desloca perto da meia-noite em
 * fuso negativo). Nunca usada para decidir regra — só para exibir texto. */
function haDiasTexto(dataISO: string | null): string | null {
  if (!dataISO) return null;
  const dias = Math.round(
    (new Date(hojeISO()).getTime() - new Date(apenasData(dataISO)).getTime()) / 86_400_000,
  );
  if (dias <= 0) return "hoje";
  if (dias === 1) return "há 1 dia";
  return `há ${dias} dias`;
}

/** "22d na etapa"/"hoje na etapa" — formato compacto para o card do Kanban
 * (redesign "Precision Enterprise", Seção 7.6): mesma data de `haDiasTexto`,
 * só a apresentação muda — o card precisa disso como metadado rápido de
 * escanear, não como frase completa. */
function diasNaEtapaTexto(dataISO: string | null): string | null {
  if (!dataISO) return null;
  const dias = Math.round(
    (new Date(hojeISO()).getTime() - new Date(apenasData(dataISO)).getTime()) / 86_400_000,
  );
  if (dias <= 0) return "hoje na etapa";
  return `${dias}d na etapa`;
}

/**
 * /leads — Pipeline de prospecção (redesenho de 2026-08-28, substitui o
 * painel estático de 9 cards de contagem). Três modos:
 *
 * PIPELINE (padrão): Kanban operacional pelas 9 etapas oficiais de
 * `contatos.status` (STATUS_ABORDAGEM_OFICIAIS, situacao.ts — nunca uma
 * régua própria; "Em abordagem" nunca existiu nela). Estoque ATUAL, de
 * propósito sem filtro de período: "onde os leads estão HOJE" muda de
 * significado se um período fosse aplicado por cima (mesmo raciocínio já
 * usado por /estagio-funil?etapa=Perdido — estoque atual não é coorte
 * datada) — decisão registrada aqui, não uma omissão.
 *
 * LISTA: reaproveita ContatosDedicatedView (mesmo componente de /perdidos,
 * /em-conversa etc.) sem nenhum critério fixo — nunca uma segunda tabela.
 *
 * ANÁLISE: placeholder — nenhuma métrica nova é inventada sem definição de
 * produto (ver instrução da tarefa).
 */
function LeadsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const modo = search.modo ?? "pipeline";

  function setFiltro(patch: Partial<LeadsSearch>) {
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  }

  const filtros: FiltrosLeads = useMemo(
    () => ({
      busca: search.busca ?? "",
      responsavelIds: parseListaFiltro(search.responsavelId),
      produtos: parseListaFiltro(search.produto),
      empresaIds: parseListaFiltro(search.empresaId),
      areas: parseListaFiltro(search.area),
      senioridades: parseListaFiltro(search.nivel),
    }),
    [
      search.busca,
      search.responsavelId,
      search.produto,
      search.empresaId,
      search.area,
      search.nivel,
    ],
  );
  const ordenacao = search.ordenacao ?? "prioridade";
  const etapaSelecionada = search.etapa;
  const atencaoSelecionada = search.atencao;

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
  const empresaIdsDaBusca = useMemo(() => {
    const termo = filtros.busca.trim().toLowerCase();
    if (!termo) return [];
    return empresas.filter((e) => e.nome.toLowerCase().includes(termo)).map((e) => e.id);
  }, [filtros.busca, empresas]);

  // Resumo + Atenção necessária — SEMPRE sobre a população filtrada inteira
  // (nunca restrita por etapa/atenção selecionada: o resumo/atenção
  // continuam mostrando o universo completo, só o BOARD abaixo é que reage
  // à seleção — mesmo princípio de "limpar seleção facilmente" do pedido).
  // 100% server-side (count: "exact", head: true) — nunca baixa a
  // população para o navegador, ver useLeadsResumoData.
  const {
    data: resumo,
    isLoading: resumoLoading,
    isError: resumoError,
  } = useLeadsResumoData(filtros, empresaIdsDaBusca);
  const contagemPorEtapa = useMemo(
    () =>
      STATUS_ABORDAGEM_OFICIAIS.map((status) => ({
        status,
        total: resumo?.totalPorStatus[status] ?? 0,
      })),
    [resumo],
  );
  const totalLeads = resumo?.total ?? 0;
  const categoriasAtencao = resumo?.atencao ?? [];
  const totalAtencao = categoriasAtencao.reduce((s, c) => s + c.qtd, 0);

  const etapasParaExibir = etapaSelecionada ? [etapaSelecionada] : STATUS_ABORDAGEM_OFICIAIS;

  const [limitesPorColuna, setLimitesPorColuna] = useState<Record<string, number>>({});
  const colunas = useColunasLeads(
    filtros,
    empresaIdsDaBusca,
    limitesPorColuna,
    ordenacao,
    etapasParaExibir,
    atencaoSelecionada,
  );

  // As 9 colunas resolvem em paralelo mas terminam em momentos DIFERENTES
  // (uma requisição de rede cada) — achado de performance (auditoria
  // transversal): sem o gate `todasColunasCarregadas`, `idsVisiveis` mudava a
  // cada coluna que terminava de carregar, e como a query de
  // useLeadsCardExtras é keyada pelo conjunto exato de ids
  // (`idsOrdenados.join(",")`), cada mudança parcial disparava um NOVO par
  // interacoes/historico_transicoes_status — até 9 pares (18 requests) numa
  // única visita a /leads, cada um com uma lista de ids MAIOR que a anterior,
  // em vez do único par final pretendido pelo comentário de
  // useLeadsCardExtras ("nunca... por coluna separadamente"). Represando até
  // todas as colunas terminarem, o board sempre dispara exatamente 1 par.
  const todasColunasCarregadas = colunas.every((c) => !c.isLoading);
  const idsVisiveis = useMemo(
    () => (todasColunasCarregadas ? colunas.flatMap((c) => c.linhas.map((l) => l.id)) : []),
    [colunas, todasColunasCarregadas],
  );
  const extras = useLeadsCardExtras(idsVisiveis);

  const moverMut = useMoverStatusLead();
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<string | null>(null);
  const [perdaPendente, setPerdaPendente] = useState<{ contato: LeadCardRow } | null>(null);
  const conflitoEmpresa = useConflitoEmpresaEmAgendamento();

  function moverParaStatus(contato: LeadCardRow, statusNovo: string) {
    if (statusNovo === contato.status || moverMut.isPending) return;
    if (statusNovo === "Perdido") {
      setPerdaPendente({ contato });
      return;
    }
    conflitoEmpresa.solicitarTransicao(
      { contatoId: contato.id, empresaId: contato.empresa_id, novoStatus: statusNovo },
      () => {
        const patchExtra = aplicarRegraFollowupPorStatus(contato, statusNovo);
        // status já vai em `statusNovo`; não repetir dentro de patchExtra.
        delete (patchExtra as Record<string, unknown>).status;
        moverMut.mutate({ contato, statusNovo, patchExtra });
      },
    );
  }

  const filtrosAtivos = filtrosLeadsAtivos(filtros);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const totalFiltrosAtivos =
    filtros.responsavelIds.length +
    filtros.produtos.length +
    filtros.empresaIds.length +
    filtros.areas.length +
    filtros.senioridades.length;

  // Chips removíveis individualmente — cada valor selecionado de cada
  // dimensão é o seu PRÓPRIO chip (mesmo padrão de contatos/empresas index.tsx,
  // ActiveFiltersRow) — nunca "5 filtros aplicados" genérico.
  const chipsFiltros: { key: string; label: string; onRemove: () => void }[] = useMemo(() => {
    const list: { key: string; label: string; onRemove: () => void }[] = [];
    filtros.responsavelIds.forEach((v) =>
      list.push({
        key: `resp-${v}`,
        label: `Responsável: ${v === "none" ? "Sem responsável" : (respMap[v] ?? "—")}`,
        onRemove: () =>
          setFiltro({
            responsavelId: serializarListaFiltro(alternarValorLista(filtros.responsavelIds, v)),
          }),
      }),
    );
    filtros.produtos.forEach((v) =>
      list.push({
        key: `produto-${v}`,
        label: `Produto: ${v === "none" ? "Sem definição" : v}`,
        onRemove: () =>
          setFiltro({ produto: serializarListaFiltro(alternarValorLista(filtros.produtos, v)) }),
      }),
    );
    filtros.empresaIds.forEach((v) =>
      list.push({
        key: `empresa-${v}`,
        label: `Empresa: ${empresaMap[v] ?? "—"}`,
        onRemove: () =>
          setFiltro({
            empresaId: serializarListaFiltro(alternarValorLista(filtros.empresaIds, v)),
          }),
      }),
    );
    filtros.areas.forEach((v) =>
      list.push({
        key: `area-${v}`,
        label: `Área: ${v}`,
        onRemove: () =>
          setFiltro({ area: serializarListaFiltro(alternarValorLista(filtros.areas, v)) }),
      }),
    );
    filtros.senioridades.forEach((v) =>
      list.push({
        key: `nivel-${v}`,
        label: `Senioridade: ${v}`,
        onRemove: () =>
          setFiltro({
            nivel: serializarListaFiltro(alternarValorLista(filtros.senioridades, v)),
          }),
      }),
    );
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtros, empresaMap, respMap]);

  return (
    <PageShell>
      {modo === "lista" ? (
        <ContatosDedicatedView
          title="Leads"
          description="Todos os contatos da régua de prospecção — mesma base do Pipeline, em formato de lista."
          emptyTitle="Nenhum lead encontrado."
          emptyDescription="Ajuste os filtros ou aguarde novos contatos entrarem na prospecção."
          aplicarCriterio={(q) => q}
          actions={<ModoTabs modo={modo} onChange={(m) => setFiltro({ modo: m })} />}
        />
      ) : (
        <>
          <PageHeader
            title="Leads"
            description={
              resumoLoading
                ? "Carregando…"
                : resumoError
                  ? "Erro ao carregar leads — tente atualizar a página."
                  : `${totalLeads.toLocaleString("pt-BR")} lead${totalLeads === 1 ? "" : "s"} · Gerencie a prospecção e avance contatos pelo pipeline`
            }
            actions={<ModoTabs modo={modo} onChange={(m) => setFiltro({ modo: m })} />}
          />

          {modo === "pipeline" && (
            <div className="flex flex-col gap-3">
              {/* Barra operacional: busca + filtros + ordenação ------------------ */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[220px]">
                  <DebouncedSearchInput
                    value={filtros.busca}
                    onDebouncedChange={(v) => setFiltro({ busca: v || undefined })}
                    placeholder="Buscar por nome do contato ou empresa…"
                  />
                </div>
                {/* Filtros consolidados (redesign "Precision Enterprise",
                    2026-09-05, Seção 7.2): antes eram 4 controles sempre
                    visíveis (Responsável/Produto/Empresa + Filtros de
                    Área/Senioridade) — cada dimensão nova "existia" na
                    toolbar mesmo quando ninguém usava. Agora é 1 popover só,
                    com as 5 dimensões dentro; o estado ativo aparece como
                    chips removíveis abaixo (ActiveFiltersRow), nunca 5
                    botões coloridos permanentes. */}
                <Popover open={filtrosAbertos} onOpenChange={setFiltrosAbertos}>
                  <PopoverTrigger asChild>
                    <Button
                      variant={totalFiltrosAtivos > 0 ? "default" : "outline"}
                      size="sm"
                      className="gap-1.5"
                    >
                      <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                      Filtros
                      {totalFiltrosAtivos > 0 && (
                        <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                          {totalFiltrosAtivos}
                        </Badge>
                      )}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="w-72 p-3 space-y-3 max-h-[min(28rem,70vh)] overflow-y-auto"
                  >
                    <div>
                      <div className="text-xs font-medium text-muted-foreground mb-1">
                        Responsável
                      </div>
                      <MultiSelectFilterList
                        options={[
                          { value: "none", label: "Sem responsável" },
                          ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                        ]}
                        values={filtros.responsavelIds}
                        onToggle={(v) =>
                          setFiltro({
                            responsavelId: serializarListaFiltro(
                              alternarValorLista(filtros.responsavelIds, v),
                            ),
                          })
                        }
                      />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-muted-foreground mb-1">Produto</div>
                      <MultiSelectFilterList
                        options={[
                          { value: "none", label: "Sem definição" },
                          ...SERVICOS_PRODUTOS_CONTATO.map((p) => ({ value: p, label: p })),
                        ]}
                        values={filtros.produtos}
                        onToggle={(v) =>
                          setFiltro({
                            produto: serializarListaFiltro(alternarValorLista(filtros.produtos, v)),
                          })
                        }
                      />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-muted-foreground mb-1">Empresa</div>
                      <MultiSelectFilterList
                        options={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                        values={filtros.empresaIds}
                        onToggle={(v) =>
                          setFiltro({
                            empresaId: serializarListaFiltro(
                              alternarValorLista(filtros.empresaIds, v),
                            ),
                          })
                        }
                      />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-muted-foreground mb-1">Área</div>
                      <MultiSelectFilterList
                        options={AREAS.map((a) => ({ value: a, label: a }))}
                        values={filtros.areas}
                        onToggle={(v) =>
                          setFiltro({
                            area: serializarListaFiltro(alternarValorLista(filtros.areas, v)),
                          })
                        }
                      />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-muted-foreground mb-1">
                        Senioridade
                      </div>
                      <MultiSelectFilterList
                        options={SENIORIDADES.map((s) => ({ value: s, label: s }))}
                        values={filtros.senioridades}
                        onToggle={(v) =>
                          setFiltro({
                            nivel: serializarListaFiltro(
                              alternarValorLista(filtros.senioridades, v),
                            ),
                          })
                        }
                      />
                    </div>
                  </PopoverContent>
                </Popover>
                <div className="ml-auto">
                  <Select
                    value={ordenacao}
                    onValueChange={(v) => setFiltro({ ordenacao: v as OrdenacaoLeads })}
                  >
                    <SelectTrigger className="w-[200px]" aria-label="Ordenar por">
                      <SelectValue placeholder="Ordenar por" />
                    </SelectTrigger>
                    <SelectContent>
                      {ORDENACOES_LEADS.map((o) => (
                        <SelectItem key={o} value={o}>
                          {LABEL_ORDENACAO_LEADS[o]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <ActiveFiltersRow
                filtros={chipsFiltros}
                onClearAll={
                  filtrosAtivos
                    ? () =>
                        navigate({
                          search: (p) => ({
                            ...p,
                            busca: undefined,
                            responsavelId: undefined,
                            produto: undefined,
                            empresaId: undefined,
                            area: undefined,
                            nivel: undefined,
                          }),
                        })
                    : undefined
                }
              />

              {/* Resumo compacto do pipeline -------------------------------------- */}
              <ResumoBar
                contagem={contagemPorEtapa}
                total={totalLeads}
                loading={resumoLoading}
                etapaSelecionada={etapaSelecionada}
                onSelecionar={(etapa) =>
                  setFiltro({ etapa: etapa === etapaSelecionada ? undefined : etapa })
                }
              />

              {/* Atenção necessária ------------------------------------------------ */}
              {!resumoLoading && totalAtencao > 0 && (
                <AtencaoBar
                  categorias={categoriasAtencao}
                  total={totalAtencao}
                  selecionada={atencaoSelecionada}
                  onSelecionar={(cat) =>
                    setFiltro({ atencao: cat === atencaoSelecionada ? undefined : cat })
                  }
                />
              )}

              {/* Kanban -------------------------------------------------------------- */}
              <div className="overflow-x-auto pb-2 -mx-1 px-1">
                <div className="flex gap-3 min-w-max">
                  {colunas.map((coluna) => (
                    <KanbanColumn
                      key={coluna.status}
                      coluna={coluna}
                      largaSozinha={!!etapaSelecionada}
                      empresaMap={empresaMap}
                      respMap={respMap}
                      ultimaInteracaoPorContato={extras.ultimaInteracaoPorContato}
                      dataEntradaEtapa={extras.dataEntradaEtapa}
                      dragId={dragId}
                      dragOver={dragOverStatus === coluna.status}
                      pendingId={moverMut.isPending ? moverMut.variables?.contato.id : undefined}
                      onDragStartCard={setDragId}
                      onDragEndCard={() => {
                        setDragId(null);
                        setDragOverStatus(null);
                      }}
                      onDragOverColuna={() =>
                        setDragOverStatus((cur) => (cur === coluna.status ? cur : coluna.status))
                      }
                      onDragLeaveColuna={() =>
                        setDragOverStatus((cur) => (cur === coluna.status ? null : cur))
                      }
                      onDropColuna={() => {
                        if (dragId) {
                          const origem = colunas
                            .flatMap((c) => c.linhas)
                            .find((l) => l.id === dragId);
                          if (origem) moverParaStatus(origem, coluna.status);
                        }
                        setDragId(null);
                        setDragOverStatus(null);
                      }}
                      onMoverPara={(contato, statusNovo) => moverParaStatus(contato, statusNovo)}
                      onCarregarMais={() =>
                        setLimitesPorColuna((prev) => ({
                          ...prev,
                          [coluna.status]:
                            (prev[coluna.status] ?? TAMANHO_PAGINA_COLUNA) + TAMANHO_PAGINA_COLUNA,
                        }))
                      }
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <MotivoPerdaDialog
        open={!!perdaPendente}
        pending={moverMut.isPending}
        entidade="contato"
        onCancel={() => setPerdaPendente(null)}
        onConfirm={(motivos, observacao, followupData) => {
          if (!perdaPendente) return;
          const patchBase = aplicarRegraFollowupPorStatus(perdaPendente.contato, "Perdido");
          delete (patchBase as Record<string, unknown>).status;
          moverMut.mutate(
            {
              contato: perdaPendente.contato,
              statusNovo: "Perdido",
              patchExtra: {
                ...protegerPatchServicosProduto(patchBase),
                perda_motivos: motivos,
                motivo_perda: observacao,
                ...(followupData !== undefined ? { proximo_followup: followupData } : {}),
              },
            },
            { onSuccess: () => setPerdaPendente(null) },
          );
        }}
      />

      <ConflitoEmpresaDialog
        open={conflitoEmpresa.dialogAberto}
        conflito={conflitoEmpresa.conflitoPendente}
        novoStatus={conflitoEmpresa.novoStatusPendente}
        onCancel={conflitoEmpresa.cancelar}
        onConfirm={conflitoEmpresa.confirmar}
      />
    </PageShell>
  );
}

// ---------------------------------------------------------------------------
// Alternador de modo — Pipeline | Lista
// ---------------------------------------------------------------------------
function ModoTabs({ modo, onChange }: { modo: Modo; onChange: (m: Modo) => void }) {
  return (
    <Tabs value={modo} onValueChange={(v) => onChange(v as Modo)}>
      <TabsList>
        <TabsTrigger value="pipeline" className="gap-1.5">
          <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
          Pipeline
        </TabsTrigger>
        <TabsTrigger value="lista" className="gap-1.5">
          <List className="h-3.5 w-3.5" aria-hidden="true" />
          Lista
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

/** As 2 etapas terminais — nunca fazem parte da progressão "em andamento". */
const ETAPAS_RESULTADO = ["Perdido", "Ganho"] as const;

/**
 * Um "degrau" do resumo — célula clicável com contagem+% pequeno, sem barra
 * de progresso própria (a LEITURA de progressão vem do agrupamento inteiro
 * ficar lado a lado em ordem, nunca de 9 barrinhas competindo por atenção
 * isoladamente — achado do redesign "Precision Enterprise", 2026-09-05,
 * Seção 7.3: "evitar repetir informação que as colunas já mostram sem trazer
 * análise adicional").
 */
function DegrauResumo({
  status,
  qtd,
  pct,
  loading,
  selecionado,
  tone,
  onClick,
}: {
  status: string;
  qtd: number;
  pct: number;
  loading: boolean;
  selecionado: boolean;
  tone: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selecionado}
      aria-label={`Filtrar pipeline por ${status}: ${qtd.toLocaleString("pt-BR")} leads, ${pct.toFixed(0)}%`}
      className={`shrink-0 text-left rounded-md px-2.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        selecionado ? "bg-accent/15 ring-1 ring-accent" : "hover:bg-muted"
      }`}
    >
      <div className={`text-sm font-semibold tabular-nums leading-none ${tone}`}>
        {loading ? "…" : qtd.toLocaleString("pt-BR")}
      </div>
      <div
        className="text-[11px] text-muted-foreground mt-1 whitespace-nowrap max-w-[110px] truncate"
        title={status}
      >
        {status}
      </div>
      <div className="text-[10px] text-muted-foreground/70 tabular-nums mt-0.5">
        {pct.toFixed(0)}%
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Resumo compacto do pipeline — SEPARA progressão ativa de desfecho terminal
// (redesign "Precision Enterprise", 2026-09-05, Seção 7.3): antes, as 9
// etapas oficiais (7 de progressão + Perdido + Ganho) apareciam numa única
// fileira sem distinção, cada uma com sua própria barrinha de progresso —
// "dez pequenas métricas espremidas". "Pipeline ativo" lê como PROGRESSÃO
// (esquerda→direita = mais avançado); "Resultados" é desfecho, uma pergunta
// diferente ("quantos já saíram, bem ou mal"), nunca misturada visualmente
// com a progressão.
// ---------------------------------------------------------------------------
function ResumoBar({
  contagem,
  total,
  loading,
  etapaSelecionada,
  onSelecionar,
}: {
  contagem: { status: string; total: number }[];
  total: number;
  loading: boolean;
  etapaSelecionada: string | undefined;
  onSelecionar: (etapa: string) => void;
}) {
  const pipelineAtivo = contagem.filter(
    (c) => !(ETAPAS_RESULTADO as readonly string[]).includes(c.status),
  );
  const resultados = contagem.filter((c) =>
    (ETAPAS_RESULTADO as readonly string[]).includes(c.status),
  );
  return (
    <Card className="p-2.5">
      <div className="flex items-stretch gap-x-4 gap-y-2 flex-wrap">
        <div className="shrink-0 pr-3 border-r flex flex-col justify-center">
          <div className="text-lg font-semibold tabular-nums leading-none">
            {loading ? "…" : total.toLocaleString("pt-BR")}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">leads</div>
        </div>

        <div className="shrink-0">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
            Pipeline ativo
          </div>
          <div className="flex items-center gap-0.5">
            {pipelineAtivo.map(({ status, total: qtd }, i) => (
              <div key={status} className="flex items-center">
                <DegrauResumo
                  status={status}
                  qtd={qtd}
                  pct={total > 0 ? (qtd / total) * 100 : 0}
                  loading={loading}
                  selecionado={etapaSelecionada === status}
                  tone="text-foreground"
                  onClick={() => onSelecionar(status)}
                />
                {i < pipelineAtivo.length - 1 && (
                  <ChevronRight
                    className="h-3.5 w-3.5 text-muted-foreground/40 shrink-0"
                    aria-hidden="true"
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="shrink-0 border-l pl-4">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
            Resultados
          </div>
          <div className="flex items-center gap-0.5">
            {resultados.map(({ status, total: qtd }) => (
              <DegrauResumo
                key={status}
                status={status}
                qtd={qtd}
                pct={total > 0 ? (qtd / total) * 100 : 0}
                loading={loading}
                selecionado={etapaSelecionada === status}
                tone={status === "Ganho" ? "text-success" : "text-destructive"}
                onClick={() => onSelecionar(status)}
              />
            ))}
          </div>
        </div>

        {etapaSelecionada && (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-1 text-xs text-muted-foreground self-center"
            onClick={() => onSelecionar(etapaSelecionada)}
          >
            <X className="h-3 w-3" aria-hidden="true" />
            Limpar seleção
          </Button>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Atenção necessária — 3 categorias com regra oficial já existente
// (leadsPipeline.ts). Clicável, vira filtro do board.
// ---------------------------------------------------------------------------
function AtencaoBar({
  categorias,
  total,
  selecionada,
  onSelecionar,
}: {
  categorias: { categoria: CategoriaAtencaoLeads; label: string; qtd: number }[];
  total: number;
  selecionada: CategoriaAtencaoLeads | undefined;
  onSelecionar: (cat: CategoriaAtencaoLeads) => void;
}) {
  return (
    <Card className="p-2.5 border-warning/40">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-sm font-medium whitespace-nowrap">Atenção necessária · {total}</span>
        {categorias
          .filter((c) => c.qtd > 0)
          .map((c) => {
            const ativo = selecionada === c.categoria;
            return (
              <button
                key={c.categoria}
                type="button"
                onClick={() => onSelecionar(c.categoria)}
                aria-pressed={ativo}
                className={`text-xs rounded-full border px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  ativo
                    ? "bg-warning/20 border-warning text-warning-foreground"
                    : "bg-warning/10 border-warning/40 text-warning-foreground hover:bg-warning/15"
                }`}
              >
                <span className="font-semibold tabular-nums">{c.qtd}</span> {c.label}
              </button>
            );
          })}
        {selecionada && (
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 text-xs text-muted-foreground"
            onClick={() => onSelecionar(selecionada)}
          >
            <X className="h-3 w-3" aria-hidden="true" />
            Limpar
          </Button>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Coluna do Kanban
// ---------------------------------------------------------------------------
function KanbanColumn({
  coluna,
  largaSozinha,
  empresaMap,
  respMap,
  ultimaInteracaoPorContato,
  dataEntradaEtapa,
  dragId,
  dragOver,
  pendingId,
  onDragStartCard,
  onDragEndCard,
  onDragOverColuna,
  onDragLeaveColuna,
  onDropColuna,
  onMoverPara,
  onCarregarMais,
}: {
  coluna: ColunaLeadState;
  largaSozinha: boolean;
  empresaMap: Record<string, string>;
  respMap: Record<string, string>;
  ultimaInteracaoPorContato: Record<string, string>;
  dataEntradaEtapa: (contatoId: string, statusAtual: string) => string | null;
  dragId: string | null;
  dragOver: boolean;
  pendingId: string | undefined;
  onDragStartCard: (id: string) => void;
  onDragEndCard: () => void;
  onDragOverColuna: () => void;
  onDragLeaveColuna: () => void;
  onDropColuna: () => void;
  onMoverPara: (contato: LeadCardRow, statusNovo: string) => void;
  onCarregarMais: () => void;
}) {
  // A ordem já vem do SERVIDOR (ORDER BY real ou paginação por bucket, ver
  // useLeadsPipeline.ts) — nunca um sort() client-side por cima: reordenar
  // aqui simularia globalidade sobre só a página carregada (achado real da
  // auditoria de 2026-08-28, proibido explicitamente pela tarefa).
  return (
    <Card
      className={`shrink-0 flex flex-col ${largaSozinha ? "w-full" : "w-[280px]"} max-h-[calc(100vh-320px)] transition-colors ${
        dragOver ? "ring-2 ring-accent" : ""
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOverColuna();
      }}
      onDragLeave={onDragLeaveColuna}
      onDrop={(e) => {
        e.preventDefault();
        onDropColuna();
      }}
    >
      <div className="px-3 py-2 border-b shrink-0">
        {/* `items-center` (era `items-baseline`): o trigger de "Abrir
            LinkedIns" ao lado do contador não tem texto, então não há
            baseline com que se alinhar. */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium truncate" title={coluna.status}>
            {coluna.status}
          </span>
          <span className="flex items-center gap-0.5 shrink-0">
            {/* Abertura em lotes de 10 — MESMO componente/lógica das
                Atividades (AbrirLinkedinsButton + linkedinBatch.ts): lote de
                10, dedupe por href, nunca reabre um perfil já aberto na
                mesma operação, ignora quem não tem LinkedIn válido e detecta
                bloqueio de pop-up.

                ESCOPO: os leads já CARREGADOS desta etapa — que é exatamente
                o contrato documentado do componente ("quem chama já aplicou
                busca/filtros"), portanto já respeita busca, filtros, etapa
                selecionada e categoria de Atenção. Não é a etapa inteira de
                propósito: a lista precisa estar pronta ANTES do clique (ver o
                comentário sobre ativação de gesto em AbrirLinkedinsButton), e
                baixar a população para o navegador é justamente o que este
                board evita (ver useLeadsPipeline.ts). "Carregar mais" no pé da
                coluna estende o conjunto e o lote acompanha. */}
            {coluna.linhas.length > 0 && <AbrirLinkedinsButton contatos={coluna.linhas} compacto />}
            <span className="text-xs text-muted-foreground tabular-nums">{coluna.total}</span>
          </span>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-2 min-h-[80px]">
        {coluna.isLoading && coluna.linhas.length === 0 && (
          <div className="space-y-2" aria-label="Carregando coluna" role="status">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-20 rounded-md bg-secondary animate-pulse" />
            ))}
          </div>
        )}
        {coluna.isError && (
          <div className="text-xs text-destructive p-2">Erro ao carregar esta coluna.</div>
        )}
        {!coluna.isLoading && !coluna.isError && coluna.linhas.length === 0 && (
          <div className="text-xs text-muted-foreground p-3 text-center">Nenhum lead aqui.</div>
        )}
        {coluna.linhas.map((c) => (
          <LeadCard
            key={c.id}
            contato={c}
            empresaNome={c.empresa_id ? empresaMap[c.empresa_id] : undefined}
            responsavelNome={c.responsavel_id ? respMap[c.responsavel_id] : undefined}
            ultimaInteracaoEm={ultimaInteracaoPorContato[c.id] ?? null}
            entradaEtapaEm={dataEntradaEtapa(c.id, c.status)}
            arrastando={dragId === c.id}
            pendente={pendingId === c.id}
            onDragStart={() => onDragStartCard(c.id)}
            onDragEnd={onDragEndCard}
            onMoverPara={(status) => onMoverPara(c, status)}
          />
        ))}
        {coluna.temMais && !coluna.isLoading && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs text-muted-foreground"
            onClick={onCarregarMais}
          >
            Carregar mais ({coluna.linhas.length} de {coluna.total})
          </Button>
        )}
        {coluna.isLoading && coluna.linhas.length > 0 && (
          <div className="text-center text-xs text-muted-foreground py-1" role="status">
            Carregando mais…
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Card do lead
// ---------------------------------------------------------------------------
function LeadCard({
  contato,
  empresaNome,
  responsavelNome,
  ultimaInteracaoEm,
  entradaEtapaEm,
  arrastando,
  pendente,
  onDragStart,
  onDragEnd,
  onMoverPara,
}: {
  contato: LeadCardRow;
  empresaNome: string | undefined;
  responsavelNome: string | undefined;
  ultimaInteracaoEm: string | null;
  entradaEtapaEm: string | null;
  arrastando: boolean;
  pendente: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMoverPara: (status: string) => void;
}) {
  const produtos = (
    contato.servicos_produtos ? normalizarArrayServicosProduto(contato.servicos_produtos) : []
  ).join(", ");
  // Validação canônica da URL (format.ts) — mesma usada por Contatos/Empresas.
  // Cálculo trivial e por card já existente: string -> URL, sem estado nem rede.
  const hrefLinkedin = getLinkedinHref(contato.linkedin);
  const proximaAcao = getProximaAcaoContato(contato);
  const semProximaAcao = proximaAcao === "Sem próxima ação.";
  const ultimaInteracaoTexto = haDiasTexto(ultimaInteracaoEm);
  const tempoNaEtapaTexto = diasNaEtapaTexto(entradaEtapaEm);
  // Movimento LIVRE entre as 9 etapas oficiais (nunca restrito a
  // getTransicoesValidasStatus/atividades.ts) — decisão deliberada: aquela
  // régua é específica da edição inline de "Status da cadência" nas páginas
  // de Atividades (nudge sequencial), enquanto o dropdown/Select de Status
  // em contatos/index.tsx — a superfície de edição de status mais usada e
  // mais autoritativa do CRM hoje (5+ pontos de escrita) — já permite
  // qualquer uma das 9 etapas oficiais livremente. Um Kanban existe
  // justamente para corrigir/mover manualmente (ex.: voltar de "Em proposta"
  // para "Em nutrição" sem precisar passar por "Perdido"); restringi-lo à
  // régua sequencial da cadência frustraria esse uso operacional real. A
  // validação real de integridade continua sendo o CAS no servidor (RPC
  // crm_transicao_status_contato), não uma lista de opções no cliente.
  const opcoesDestino = STATUS_ABORDAGEM_OFICIAIS.filter((s) => s !== contato.status);

  return (
    <div
      draggable={!pendente}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`group rounded-md border bg-card p-2.5 text-sm shadow-sm hover:shadow transition-opacity cursor-grab active:cursor-grabbing ${
        arrastando ? "opacity-40" : ""
      } ${pendente ? "opacity-60 pointer-events-none" : ""}`}
    >
      {/* Cabeçalho: nome + prioridade na MESMA linha (redesign "Precision
          Enterprise", Seção 7.6) — prioridade nunca é uma linha própria
          (antes só aparecia, isolada, quando "Alta" — um card "Média"/"Baixa"
          ficava com uma linha vazia reservada). "⋯" só aparece no hover/focus
          — nunca compete com o resto o tempo todo. */}
      <div className="flex items-start justify-between gap-1.5">
        <Link
          to="/contatos/$id"
          params={{ id: contato.id }}
          className="font-medium leading-tight hover:underline hover:text-accent truncate"
          title={contato.nome}
        >
          {contato.nome}
        </Link>
        <div className="flex items-center gap-1 shrink-0">
          {/* Atalho de alta frequência: abre o perfil sem sair do board. Só
              aparece quando há URL VÁLIDA (getLinkedinHref valida protocolo e
              host — nunca `javascript:`/`data:` nem domínio fora do LinkedIn);
              sem link válido nada é renderizado, em vez de um botão morto.
              A URL já vem em `LeadCardRow.linkedin`, então não há requisição
              nem estado por card. Mesmo tratamento discreto do "⋯" ao lado:
              invisível até hover/foco, e sempre visível ao teclado. */}
          {hrefLinkedin && (
            <a
              href={hrefLinkedin}
              target="_blank"
              rel="noopener noreferrer"
              draggable={false}
              onClick={(e) => e.stopPropagation()}
              onDragStart={(e) => e.stopPropagation()}
              className="rounded p-0.5 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:opacity-100"
              aria-label={`Abrir LinkedIn de ${contato.nome} em nova aba`}
              title={`Abrir LinkedIn de ${contato.nome}`}
            >
              <Linkedin className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          <PriorityBadge value={contato.prioridade} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="rounded p-0.5 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:opacity-100"
                aria-label={`Mover ${contato.nome} para outra etapa`}
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {opcoesDestino.map((status) => (
                <DropdownMenuItem key={status} onClick={() => onMoverPara(status)}>
                  Mover para {status}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {empresaNome && (
        <div className="text-muted-foreground text-xs truncate mt-0.5">{empresaNome}</div>
      )}
      {(contato.cargo || produtos) && (
        <div className="text-muted-foreground text-xs truncate">
          {[contato.cargo, produtos].filter(Boolean).join(" · ")}
        </div>
      )}

      {/* Próxima ação — a informação mais importante do card depois do nome,
          por isso o único texto de corpo com peso pleno (text-foreground);
          tudo o resto no card é metadado (text-muted-foreground). "Sem
          próxima ação" ganha o tom de atenção (âmbar) — é um sinal, não uma
          frase neutra igual às outras. */}
      <div
        className={`mt-2 text-xs line-clamp-2 ${semProximaAcao ? "text-warning" : "text-foreground"}`}
        title={proximaAcao}
      >
        {proximaAcao}
      </div>

      <div className="mt-1.5 flex items-center gap-x-2 gap-y-0.5 flex-wrap text-[11px] text-muted-foreground">
        {tempoNaEtapaTexto && <span>{tempoNaEtapaTexto}</span>}
        {tempoNaEtapaTexto && ultimaInteracaoTexto && <span>·</span>}
        {ultimaInteracaoTexto && <span>Última interação {ultimaInteracaoTexto}</span>}
      </div>
      {responsavelNome && (
        <div
          className="mt-1 text-[11px] text-muted-foreground/70 truncate"
          title={`Responsável: ${responsavelNome}`}
        >
          {responsavelNome}
        </div>
      )}
    </div>
  );
}
