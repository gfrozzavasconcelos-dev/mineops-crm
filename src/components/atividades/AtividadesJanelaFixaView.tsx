import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/EmptyState";
import { ListPagination } from "@/components/ListPagination";
import { PriorityBadge, StatusBadge } from "@/components/StatusBadge";
import { InlineBadgeSelect } from "@/components/InlineEdit";
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import { ConflitoEmpresaDialog } from "@/components/ConflitoEmpresaDialog";
import { useConflitoEmpresaEmAgendamento } from "@/hooks/useConflitoEmpresaEmAgendamento";
import { AbrirLinkedinsButton } from "./AbrirLinkedinsButton";
import {
  Search,
  ExternalLink,
  Copy,
  Check,
  CheckCircle2,
  CalendarClock,
  UserX,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import {
  isAtividadeAtrasada,
  getTransicoesValidasStatus,
  aplicarRegraFollowupPorStatus,
  podeReagendarCadencia,
} from "@/lib/crm/atividades";
import { formatDateBR, getLinkedinHref, formatarContatosResumo } from "@/lib/crm/format";
import { useAtividadesData } from "@/hooks/useAtividadesData";
import { usePendingKeys } from "@/hooks/usePendingKeys";
import {
  verificacaoAceiteDevida,
  getRotuloVerificacaoAceiteComPrazo,
  getMaxVerificacoesAceite,
} from "@/lib/crm/verificacoesAceite";
import { VERIFICACOES_ACEITE_DISPONIVEL } from "@/lib/crm/schemaFlags";
import { PageShell, PageHeader } from "@/components/PageShell";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { TaskLink } from "@/components/tarefas/TaskLink";
import { JornadaCelula } from "@/components/comercial/JornadaCelula";
import { useModeloComercialPagina } from "@/hooks/useModeloComercialPagina";
import {
  compararLinhas,
  filtrarPorJanela,
  aplicarFiltrosComuns,
  PrazoBadge,
  copiarTexto,
  FILTROS_COMUNS_VAZIO,
  FILTROS_ABORDAGEM_VAZIO,
  normalizarBusca,
  PLACEHOLDER_BUSCA_ATIVIDADES,
  buscaBateAbordagem,
  buscaBateTarefa,
  buscaBateOportunidade,
  aplicarFiltrosAbordagem,
  ordenarLinhas,
  type FiltrosComuns,
  type FiltrosAbordagem,
  type Ordenacao,
  type CampoOrdenavel,
} from "./atividadesHelpers";
import {
  FilterableColumnHeader,
  SelectFilterList,
  MultiSelectFilterList,
  ActiveFilterChip,
} from "@/components/FilterableColumnHeader";
import { AREAS, PRIORIDADE_CONTATO, STATUS_CONTATO } from "@/lib/crm/constants";

const PAGE_SIZE = 25;

type Natureza = "abordagens" | "tarefas" | "oportunidades";

type AcaoAbordagem =
  | "todas"
  | "enviar_convite"
  | "verificar_aceite"
  | "enviar_primeira_mensagem"
  | "verificar_resposta_apresentacao";
const ACOES_ABORDAGEM: { key: AcaoAbordagem; label: string }[] = [
  { key: "todas", label: "Todas as ações" },
  { key: "enviar_convite", label: "Enviar convite" },
  { key: "verificar_aceite", label: "Verificar aceite da conexão" },
  { key: "enviar_primeira_mensagem", label: "Enviar primeira mensagem" },
  { key: "verificar_resposta_apresentacao", label: "Verificar resposta da apresentação" },
];

const TEXTOS: Record<
  "hoje" | "atrasadas",
  { title: string; subtitle: string; empty: { title: string; description: string } }
> = {
  hoje: {
    title: "Atividades de hoje",
    subtitle: "Ações comerciais previstas para hoje.",
    empty: {
      title: "Nenhuma atividade prevista para hoje.",
      description: "Não há ações comerciais programadas para a data atual.",
    },
  },
  atrasadas: {
    title: "Atividades atrasadas",
    subtitle: "Ações comerciais com prazo anterior a hoje e ainda pendentes.",
    empty: {
      title: "Nenhuma atividade atrasada.",
      description: "Todas as ações comerciais pendentes estão dentro do prazo.",
    },
  },
};

/**
 * Visão executiva dedicada de uma janela fixa de Atividades (hoje ou atrasadas),
 * aberta a partir dos cards do Dashboard. Reaproveita os dados e a régua oficial de
 * `useAtividadesData` (mesma fonte da central completa `/atividades`), mas não exibe
 * abas de outras janelas, banner "Filtro aplicado" nem "Limpar filtro" — a janela é
 * fixa pela própria rota, não um filtro que o usuário aplicou (Rodada 5).
 */
export function AtividadesJanelaFixaView({ janela }: { janela: "hoje" | "atrasadas" }) {
  const [natureza, setNatureza] = useState<Natureza>("abordagens");
  const [acao, setAcao] = useState<AcaoAbordagem>("todas");
  const [busca, setBusca] = useState("");
  const [comuns, setComuns] = useState<FiltrosComuns>(FILTROS_COMUNS_VAZIO);
  const [fAbordagem, setFAbordagem] = useState<FiltrosAbordagem>(FILTROS_ABORDAGEM_VAZIO);
  const [ordenacao, setOrdenacao] = useState<Ordenacao>(null);
  // "Tipo" só se aplica à aba Oportunidades e negociações — distingue as duas
  // origens que essa aba mistura (oportunidades vs. negocios, ver OportunidadeLinha.origem).
  const [fTipo, setFTipo] = useState<"all" | "oportunidade" | "negocio">("all");
  const [page, setPage] = useState(1);
  const [perdaPendente, setPerdaPendente] = useState<{
    contatoId: string;
    statusAtual: string;
    dataPrimeiraAbordagem: string | null;
    empresaId: string | null;
  } | null>(null);
  const conflitoEmpresa = useConflitoEmpresaEmAgendamento();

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
    alterarStatusCadenciaMut,
    reagendarTarefaMut,
    concluirTarefaMut,
    registrarVerificacaoAceiteMut,
  } = useAtividadesData();

  // Estado de salvamento por CONTATO+AÇÃO (nunca a mutation inteira) — antes,
  // `alterarStatusCadenciaMut.isPending`/`registrarVerificacaoAceiteMut.isPending`
  // desabilitavam a mesma célula/botão em TODAS as linhas visíveis enquanto
  // qualquer uma estivesse salvando (mesma correção de contatos/index.tsx).
  const salvandoPorContato = usePendingKeys();

  function mudarStatusCadencia(
    a: {
      contatoId: string;
      statusCadencia: string;
      dataPrimeiraAbordagem: string | null;
      empresaId: string | null;
    },
    novoStatus: string,
  ) {
    if (novoStatus === a.statusCadencia) return;
    if (novoStatus === "Perdido") {
      setPerdaPendente({
        contatoId: a.contatoId,
        statusAtual: a.statusCadencia,
        dataPrimeiraAbordagem: a.dataPrimeiraAbordagem,
        empresaId: a.empresaId,
      });
      return;
    }
    conflitoEmpresa.solicitarTransicao(
      { contatoId: a.contatoId, empresaId: a.empresaId, novoStatus },
      () => {
        const chave = `${a.contatoId}:status`;
        salvandoPorContato.add(chave);
        alterarStatusCadenciaMut.mutate(
          {
            id: a.contatoId,
            patch: aplicarRegraFollowupPorStatus(
              { status: a.statusCadencia, data_primeira_abordagem: a.dataPrimeiraAbordagem },
              novoStatus,
            ),
            historico: { statusAnterior: a.statusCadencia, empresaId: a.empresaId ?? null },
          },
          { onSettled: () => salvandoPorContato.remove(chave) },
        );
      },
    );
  }

  const buscaNorm = useMemo(() => normalizarBusca(busca), [busca]);

  const abordagensNaJanela = useMemo(
    () => filtrarPorJanela(abordagensRows, janela),
    [abordagensRows, janela],
  );
  const tarefasNaJanela = useMemo(
    () => filtrarPorJanela(tarefasRows, janela),
    [tarefasRows, janela],
  );
  const oportunidadesNaJanela = useMemo(
    () => filtrarPorJanela(oportunidadesRows, janela),
    [oportunidadesRows, janela],
  );

  // Contadores "N total · M exibidos" (Seção 5) — total é o conjunto da janela
  // antes de qualquer filtro/busca do usuário (nunca o total real armazenado é
  // alterado, só o que aparece na tela).
  const abordagensTotalJanela = abordagensNaJanela.length;
  const tarefasTotalJanela = tarefasNaJanela.length;
  const oportunidadesTotalJanela = oportunidadesNaJanela.length;

  const abordagensExibidas = useMemo(() => {
    const porAcao =
      acao === "todas" ? abordagensNaJanela : abordagensNaJanela.filter((a) => a.tipo === acao);
    const porBusca = buscaNorm ? porAcao.filter((a) => buscaBateAbordagem(a, buscaNorm)) : porAcao;
    const porComuns = aplicarFiltrosComuns(porBusca, comuns);
    const porColuna = aplicarFiltrosAbordagem(porComuns, fAbordagem);
    const ordenada = ordenacao
      ? ordenarLinhas(porColuna, ordenacao, (a) => a.contatoNome)
      : [...porColuna].sort((a, b) => compararLinhas(a, b, janela));
    return ordenada;
  }, [abordagensNaJanela, acao, buscaNorm, comuns, fAbordagem, ordenacao, janela]);

  const tarefasExibidas = useMemo(() => {
    const porBusca = buscaNorm
      ? tarefasNaJanela.filter((t) => buscaBateTarefa(t, buscaNorm))
      : tarefasNaJanela;
    const porComuns = aplicarFiltrosComuns(porBusca, comuns);
    const ordenada = ordenacao
      ? ordenarLinhas(porComuns, ordenacao)
      : [...porComuns].sort((a, b) => compararLinhas(a, b, janela));
    return ordenada;
  }, [tarefasNaJanela, buscaNorm, comuns, ordenacao, janela]);

  const oportunidadesExibidas = useMemo(() => {
    const base =
      fTipo === "all"
        ? oportunidadesNaJanela
        : oportunidadesNaJanela.filter((o) => o.origem === fTipo);
    const porBusca = buscaNorm ? base.filter((o) => buscaBateOportunidade(o, buscaNorm)) : base;
    const porComuns = aplicarFiltrosComuns(porBusca, comuns);
    const ordenada = ordenacao
      ? ordenarLinhas(porComuns, ordenacao)
      : [...porComuns].sort((a, b) => compararLinhas(a, b, janela));
    return ordenada;
  }, [oportunidadesNaJanela, fTipo, buscaNorm, comuns, ordenacao, janela]);
  // Oportunidades/negócios ativos sem próxima ação/data (nunca aparecem em Hoje
  // nem Atrasadas — não têm data para julgar isso — mas também nunca podem
  // simplesmente desaparecer: contamos aqui para avisar, em vez de esconder).
  const oportunidadesSemData = useMemo(
    () =>
      aplicarFiltrosComuns(
        oportunidadesRows.filter((o) => !o.dataPrevista),
        comuns,
      ),
    [oportunidadesRows, comuns],
  );

  const filtrosAtivos =
    Boolean(busca) ||
    comuns.somentePrioridadeAlta ||
    comuns.responsaveis.length > 0 ||
    comuns.empresas.length > 0 ||
    comuns.prioridades.length > 0 ||
    Boolean(comuns.dataDe) ||
    Boolean(comuns.dataAte) ||
    Boolean(fAbordagem.contato) ||
    Boolean(fAbordagem.cargoArea) ||
    fAbordagem.areas.length > 0 ||
    fAbordagem.status.length > 0 ||
    fAbordagem.acoes.length > 0;

  function limparTodosOsFiltros() {
    setBusca("");
    setComuns(FILTROS_COMUNS_VAZIO);
    setFAbordagem(FILTROS_ABORDAGEM_VAZIO);
  }

  function alternarOrdenacao(campo: CampoOrdenavel) {
    setOrdenacao((atual) => {
      if (!atual || atual.campo !== campo) return { campo, direcao: "asc" };
      if (atual.direcao === "asc") return { campo, direcao: "desc" };
      return null;
    });
  }

  useEffect(() => {
    setPage(1);
  }, [natureza, acao, fTipo, busca, comuns, fAbordagem, ordenacao]);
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

  // Jornada comercial das linhas VISÍVEIS (a página, não a lista filtrada
  // inteira): uma consulta de interações por lote via useModeloComercialPagina,
  // nunca uma por linha. Só a aba ativa entra — trocar de aba troca o lote.
  //
  // Tarefa só ganha jornada quando tem EXATAMENTE UM contato: com dois ou mais,
  // qualquer jornada exibida seria a de um deles apresentada como se fosse a da
  // tarefa. Com zero, não há a quem atribuir.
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

  // "Abrir LinkedIns" (Seção 11) — sempre o conjunto FILTRADO da natureza ativa
  // (nunca só a página visível), com a mesma lógica de extração de contatos
  // por tipo de linha (abordagem: 1 por linha; tarefa: 0+ via t.contatos;
  // oportunidade: nenhum contato direto nesta visão, lista sempre vazia).
  const contatosParaLinkedin = useMemo(() => {
    if (natureza === "abordagens") {
      return abordagensExibidas.map((a) => ({
        id: a.contatoId,
        nome: a.contatoNome,
        linkedin: a.linkedin,
      }));
    }
    if (natureza === "tarefas") {
      return tarefasExibidas.flatMap((t) =>
        t.contatos.map((c) => ({ id: c.id, nome: c.nome, linkedin: c.linkedin })),
      );
    }
    return [];
  }, [natureza, abordagensExibidas, tarefasExibidas]);

  const textos = TEXTOS[janela];
  const mostrarColunaAtraso = janela === "atrasadas";

  function EstadoVazioSecao() {
    return (
      <EmptyState
        icon={CheckCircle2}
        title={textos.empty.title}
        description={textos.empty.description}
      />
    );
  }

  /** Seta de ordenação — só aparece na coluna que está de fato ordenando. */
  function IconeOrdenacao({ campo }: { campo: CampoOrdenavel }) {
    if (!ordenacao || ordenacao.campo !== campo) return null;
    return ordenacao.direcao === "asc" ? (
      <ArrowUp className="h-3 w-3" />
    ) : (
      <ArrowDown className="h-3 w-3" />
    );
  }

  /** Cabeçalho ordenável (sem filtro próprio) — clique alterna asc/desc/nenhum. */
  function ThOrdenavel({ campo, children }: { campo: CampoOrdenavel; children: ReactNode }) {
    return (
      <TableHead>
        <button
          type="button"
          onClick={() => alternarOrdenacao(campo)}
          aria-label={`Ordenar por ${children}`}
          className="inline-flex items-center gap-1 hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
        >
          <span>{children}</span>
          <IconeOrdenacao campo={campo} />
        </button>
      </TableHead>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title={textos.title}
        description={
          isLoading
            ? "Carregando atividades…"
            : isError
              ? "Erro ao carregar atividades — tente atualizar a página."
              : textos.subtitle
        }
        actions={<VoltarDashboardButton />}
      />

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

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative max-w-sm w-full">
          <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder={PLACEHOLDER_BUSCA_ATIVIDADES}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label={PLACEHOLDER_BUSCA_ATIVIDADES}
          />
        </div>
        <Button
          variant={comuns.somentePrioridadeAlta ? "default" : "outline"}
          onClick={() =>
            setComuns((f) => ({ ...f, somentePrioridadeAlta: !f.somentePrioridadeAlta }))
          }
        >
          Alta prioridade
        </Button>
        {(natureza === "abordagens" || natureza === "tarefas" || natureza === "oportunidades") && (
          <AbrirLinkedinsButton contatos={contatosParaLinkedin} />
        )}
        {filtrosAtivos && (
          <Button
            variant="ghost"
            size="sm"
            onClick={limparTodosOsFiltros}
            aria-label="Limpar todos os filtros"
          >
            Limpar todos
          </Button>
        )}
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {filtrosAtivos
            ? `${natureza === "abordagens" ? abordagensTotalJanela : natureza === "tarefas" ? tarefasTotalJanela : oportunidadesTotalJanela} total · ${totalNatureza} exibidos`
            : `${totalNatureza} no total`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        {comuns.empresas.map((id) => (
          <ActiveFilterChip
            key={id}
            label={`Empresa: ${empresas.find((e) => e.id === id)?.nome ?? "—"}`}
            onRemove={() =>
              setComuns((f) => ({ ...f, empresas: f.empresas.filter((v) => v !== id) }))
            }
          />
        ))}
        {comuns.responsaveis.map((id) => (
          <ActiveFilterChip
            key={id}
            label={`Responsável: ${id === "none" ? "Sem responsável" : (responsaveis.find((r) => r.id === id)?.nome ?? "—")}`}
            onRemove={() =>
              setComuns((f) => ({ ...f, responsaveis: f.responsaveis.filter((v) => v !== id) }))
            }
          />
        ))}
        {comuns.prioridades.map((p) => (
          <ActiveFilterChip
            key={p}
            label={`Prioridade: ${p}`}
            onRemove={() =>
              setComuns((f) => ({ ...f, prioridades: f.prioridades.filter((v) => v !== p) }))
            }
          />
        ))}
        {(comuns.dataDe || comuns.dataAte) && (
          <ActiveFilterChip
            label={`Data prevista: ${comuns.dataDe || "…"} a ${comuns.dataAte || "…"}`}
            onRemove={() => setComuns((f) => ({ ...f, dataDe: "", dataAte: "" }))}
          />
        )}
        {fAbordagem.areas.map((a) => (
          <ActiveFilterChip
            key={a}
            label={`Área: ${a}`}
            onRemove={() => setFAbordagem((f) => ({ ...f, areas: f.areas.filter((v) => v !== a) }))}
          />
        ))}
        {fAbordagem.status.map((s) => (
          <ActiveFilterChip
            key={s}
            label={`Status: ${s}`}
            onRemove={() =>
              setFAbordagem((f) => ({ ...f, status: f.status.filter((v) => v !== s) }))
            }
          />
        ))}
        {fAbordagem.acoes.map((a) => (
          <ActiveFilterChip
            key={a}
            label={`Ação: ${ACOES_ABORDAGEM.find((x) => x.key === a)?.label ?? a}`}
            onRemove={() => setFAbordagem((f) => ({ ...f, acoes: f.acoes.filter((v) => v !== a) }))}
          />
        ))}
      </div>

      {natureza === "abordagens" && (
        <>
          <Tabs value={acao} onValueChange={(v) => setAcao(v as AcaoAbordagem)} className="mb-3">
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
                  <TableHead>
                    <div className="flex items-center gap-1">
                      <FilterableColumnHeader
                        label="Contato"
                        active={Boolean(fAbordagem.contato)}
                        onClear={() => setFAbordagem((f) => ({ ...f, contato: "" }))}
                      >
                        {() => (
                          <Input
                            autoFocus
                            placeholder="Nome do contato…"
                            value={fAbordagem.contato}
                            onChange={(e) =>
                              setFAbordagem((f) => ({ ...f, contato: e.target.value }))
                            }
                            className="h-8 text-sm"
                          />
                        )}
                      </FilterableColumnHeader>
                      <button
                        type="button"
                        onClick={() => alternarOrdenacao("contato")}
                        aria-label="Ordenar por Contato"
                        className="hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                      >
                        <IconeOrdenacao campo="contato" />
                      </button>
                    </div>
                  </TableHead>
                  <TableHead>
                    <div className="flex items-center gap-1">
                      <FilterableColumnHeader
                        label="Empresa"
                        active={comuns.empresas.length > 0}
                        onClear={() => setComuns((f) => ({ ...f, empresas: [] }))}
                      >
                        {() => (
                          <MultiSelectFilterList
                            values={comuns.empresas}
                            options={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                            onToggle={(v) =>
                              setComuns((f) => ({
                                ...f,
                                empresas: f.empresas.includes(v)
                                  ? f.empresas.filter((x) => x !== v)
                                  : [...f.empresas, v],
                              }))
                            }
                          />
                        )}
                      </FilterableColumnHeader>
                      <button
                        type="button"
                        onClick={() => alternarOrdenacao("empresa")}
                        aria-label="Ordenar por Empresa"
                        className="hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                      >
                        <IconeOrdenacao campo="empresa" />
                      </button>
                    </div>
                  </TableHead>
                  <TableHead>
                    <FilterableColumnHeader
                      label="Cargo / Área"
                      active={Boolean(fAbordagem.cargoArea) || fAbordagem.areas.length > 0}
                      onClear={() => setFAbordagem((f) => ({ ...f, cargoArea: "", areas: [] }))}
                    >
                      {() => (
                        <div className="flex flex-col gap-2">
                          <Input
                            autoFocus
                            placeholder="Cargo…"
                            value={fAbordagem.cargoArea}
                            onChange={(e) =>
                              setFAbordagem((f) => ({ ...f, cargoArea: e.target.value }))
                            }
                            className="h-8 text-sm"
                          />
                          <MultiSelectFilterList
                            values={fAbordagem.areas}
                            options={AREAS.map((a) => ({ value: a, label: a }))}
                            onToggle={(v) =>
                              setFAbordagem((f) => ({
                                ...f,
                                areas: f.areas.includes(v)
                                  ? f.areas.filter((x) => x !== v)
                                  : [...f.areas, v],
                              }))
                            }
                          />
                        </div>
                      )}
                    </FilterableColumnHeader>
                  </TableHead>
                  <TableHead>
                    <FilterableColumnHeader
                      label="Status da cadência"
                      active={fAbordagem.status.length > 0}
                      onClear={() => setFAbordagem((f) => ({ ...f, status: [] }))}
                    >
                      {() => (
                        <MultiSelectFilterList
                          values={fAbordagem.status}
                          options={STATUS_CONTATO.map((s) => ({ value: s, label: s }))}
                          onToggle={(v) =>
                            setFAbordagem((f) => ({
                              ...f,
                              status: f.status.includes(v)
                                ? f.status.filter((x) => x !== v)
                                : [...f.status, v],
                            }))
                          }
                        />
                      )}
                    </FilterableColumnHeader>
                  </TableHead>
                  <TableHead>
                    <FilterableColumnHeader
                      label="Próxima ação"
                      active={fAbordagem.acoes.length > 0}
                      onClear={() => setFAbordagem((f) => ({ ...f, acoes: [] }))}
                    >
                      {() => (
                        <MultiSelectFilterList
                          values={fAbordagem.acoes}
                          options={ACOES_ABORDAGEM.filter((a) => a.key !== "todas").map((a) => ({
                            value: a.key,
                            label: a.label,
                          }))}
                          onToggle={(v) =>
                            setFAbordagem((f) => ({
                              ...f,
                              acoes: f.acoes.includes(v)
                                ? f.acoes.filter((x) => x !== v)
                                : [...f.acoes, v],
                            }))
                          }
                        />
                      )}
                    </FilterableColumnHeader>
                  </TableHead>
                  <TableHead>
                    <div className="flex items-center gap-2">
                      <FilterableColumnHeader
                        label="Data prevista"
                        active={Boolean(comuns.dataDe) || Boolean(comuns.dataAte)}
                        onClear={() => setComuns((f) => ({ ...f, dataDe: "", dataAte: "" }))}
                      >
                        {() => (
                          <div className="flex flex-col gap-1.5">
                            <label className="text-xs text-muted-foreground" htmlFor="ativ-data-de">
                              De
                            </label>
                            <Input
                              id="ativ-data-de"
                              type="date"
                              className="h-8 text-sm"
                              value={comuns.dataDe}
                              onChange={(e) => setComuns((f) => ({ ...f, dataDe: e.target.value }))}
                            />
                            <label
                              className="text-xs text-muted-foreground"
                              htmlFor="ativ-data-ate"
                            >
                              Até
                            </label>
                            <Input
                              id="ativ-data-ate"
                              type="date"
                              className="h-8 text-sm"
                              value={comuns.dataAte}
                              onChange={(e) =>
                                setComuns((f) => ({ ...f, dataAte: e.target.value }))
                              }
                            />
                          </div>
                        )}
                      </FilterableColumnHeader>
                      <button
                        type="button"
                        onClick={() => alternarOrdenacao("dataPrevista")}
                        aria-label="Ordenar por Data prevista"
                        className="hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                      >
                        <IconeOrdenacao campo="dataPrevista" />
                      </button>
                    </div>
                  </TableHead>
                  {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                  {/* Só leitura: o que já aconteceu com o contato, sem sair da
                      lista de trabalho. Não é filtrável — a jornada é derivada
                      das interações da PÁGINA, então um filtro por ela pareceria
                      varrer a base e varreria só a página. */}
                  <TableHead>Jornada</TableHead>
                  <TableHead>
                    <div className="flex items-center gap-1">
                      <FilterableColumnHeader
                        label="Prioridade"
                        active={comuns.prioridades.length > 0}
                        onClear={() => setComuns((f) => ({ ...f, prioridades: [] }))}
                      >
                        {() => (
                          <MultiSelectFilterList
                            values={comuns.prioridades}
                            options={PRIORIDADE_CONTATO.map((p) => ({ value: p, label: p }))}
                            onToggle={(v) =>
                              setComuns((f) => ({
                                ...f,
                                prioridades: f.prioridades.includes(v)
                                  ? f.prioridades.filter((x) => x !== v)
                                  : [...f.prioridades, v],
                              }))
                            }
                          />
                        )}
                      </FilterableColumnHeader>
                      <button
                        type="button"
                        onClick={() => alternarOrdenacao("prioridade")}
                        aria-label="Ordenar por Prioridade"
                        className="hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                      >
                        <IconeOrdenacao campo="prioridade" />
                      </button>
                    </div>
                  </TableHead>
                  <TableHead>
                    <div className="flex items-center gap-1">
                      <FilterableColumnHeader
                        label="Responsável"
                        active={comuns.responsaveis.length > 0}
                        onClear={() => setComuns((f) => ({ ...f, responsaveis: [] }))}
                      >
                        {() => (
                          <MultiSelectFilterList
                            values={comuns.responsaveis}
                            options={[
                              { value: "none", label: "Sem responsável" },
                              ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                            ]}
                            onToggle={(v) =>
                              setComuns((f) => ({
                                ...f,
                                responsaveis: f.responsaveis.includes(v)
                                  ? f.responsaveis.filter((x) => x !== v)
                                  : [...f.responsaveis, v],
                              }))
                            }
                          />
                        )}
                      </FilterableColumnHeader>
                      <button
                        type="button"
                        onClick={() => alternarOrdenacao("responsavel")}
                        aria-label="Ordenar por Responsável"
                        className="hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                      >
                        <IconeOrdenacao campo="responsavel" />
                      </button>
                    </div>
                  </TableHead>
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
                      <EstadoVazioSecao />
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
                  // Ação explícita "ainda sem retorno" (conta verificação — nunca o
                  // reagendamento simples abaixo) — duas famílias elegíveis (ver
                  // STATUS_ELEGIVEIS_VERIFICACAO_ACEITE): convite (Convite enviado/
                  // Não aceitou) e agendamento (Em agendamento/Apresentação
                  // enviada), nunca para "Em nutrição", e só quando a flag estiver
                  // ativa (com a flag false, esta condição é sempre false e a linha
                  // se comporta EXATAMENTE como antes desta tarefa: só o botão de
                  // reagendar simples). `verificacaoAceiteDevida` é a REGRA CENTRAL
                  // ÚNICA (auditoria de 2026-09-03) — a mesma que a extensão passa
                  // a usar em todo entrypoint (manual e automático), nunca duas
                  // réguas de data divergentes.
                  const podeVerificarAceite =
                    VERIFICACOES_ACEITE_DISPONIVEL &&
                    verificacaoAceiteDevida({
                      status: a.statusCadencia,
                      verificacoes_convite: a.verificacoesConvite,
                      proximo_followup: a.dataPrevista,
                    });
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
                        {(() => {
                          const texto = [a.cargo, a.area].filter(Boolean).join(" · ");
                          // `line-clamp` só recorta visualmente (CSS) — o nó de
                          // texto completo continua no DOM, então leitor de
                          // tela sempre lê o conteúdo inteiro, sem depender de
                          // foco (revisão desta auditoria: `tabIndex={0}` foi
                          // removido — texto passivo/informativo não deve virar
                          // parada de Tab só para expor o `title` ao teclado;
                          // numa lista de até ~388 linhas isso criaria
                          // dezenas/centenas de paradas sem nenhuma ação
                          // associada, mais custo de navegação do que ganho.
                          // `title` continua servindo o mouse via hover, igual
                          // ao resto do app).
                          return texto ? (
                            <span className="line-clamp-2 max-w-[280px]" title={texto}>
                              {texto}
                            </span>
                          ) : (
                            "—"
                          );
                        })()}
                      </TableCell>
                      <TableCell className="text-sm">
                        <InlineBadgeSelect
                          value={a.statusCadencia}
                          options={getTransicoesValidasStatus(a.statusCadencia)}
                          renderBadge={(v) => <StatusBadge value={v} />}
                          disabled={salvandoPorContato.has(`${a.contatoId}:status`)}
                          onSave={(v) => mudarStatusCadencia(a, v)}
                        />
                      </TableCell>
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
                <ThOrdenavel campo="empresa">Empresa relacionada</ThOrdenavel>
                <TableHead>Contato relacionado</TableHead>
                {/* Só quando a tarefa tem exatamente um contato — ver
                    contatosParaJornada. */}
                <TableHead>Jornada</TableHead>
                <ThOrdenavel campo="dataPrevista">Vencimento</ThOrdenavel>
                {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                <ThOrdenavel campo="prioridade">Prioridade</ThOrdenavel>
                <TableHead>Status</TableHead>
                <ThOrdenavel campo="responsavel">Responsável</ThOrdenavel>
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
                    <EstadoVazioSecao />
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
          {oportunidadesSemData.length > 0 && (
            <div className="mb-3 text-sm rounded-md border border-warning/40 bg-warning/10 text-warning-foreground px-3 py-2">
              {oportunidadesSemData.length} oportunidade(s)/negócio(s) ativo(s) sem próxima ação
              definida — não aparecem em {janela === "hoje" ? "Hoje" : "Atrasadas"} porque não têm
              data, mas continuam pendentes de acompanhamento.
            </div>
          )}
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Oportunidade / Negócio</TableHead>
                  <ThOrdenavel campo="empresa">Empresa</ThOrdenavel>
                  <TableHead>Etapa / Status</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead>Probabilidade</TableHead>
                  <TableHead>Próximo passo</TableHead>
                  <ThOrdenavel campo="dataPrevista">Próximo follow-up</ThOrdenavel>
                  {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                  <ThOrdenavel campo="responsavel">Responsável</ThOrdenavel>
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
                      <EstadoVazioSecao />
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

      <MotivoPerdaDialog
        open={!!perdaPendente}
        pending={alterarStatusCadenciaMut.isPending}
        entidade="contato"
        onCancel={() => setPerdaPendente(null)}
        onConfirm={(motivos, observacao, followupData) => {
          if (!perdaPendente) return;
          // Só fecha no onSuccess (achado da auditoria global).
          alterarStatusCadenciaMut.mutate(
            {
              id: perdaPendente.contatoId,
              patch: {
                ...aplicarRegraFollowupPorStatus(
                  {
                    status: perdaPendente.statusAtual,
                    data_primeira_abordagem: perdaPendente.dataPrimeiraAbordagem,
                  },
                  "Perdido",
                ),
                perda_motivos: motivos,
                motivo_perda: observacao,
                // Depois de aplicarRegraFollowupPorStatus de propósito — "Perdido"
                // não tem cadência automática, então a regra limparia o campo;
                // "Retornar depois" precisa da data explícita sobrevivendo a isso.
                ...(followupData !== undefined ? { proximo_followup: followupData } : {}),
              },
              historico: {
                statusAnterior: perdaPendente.statusAtual,
                empresaId: perdaPendente.empresaId,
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
