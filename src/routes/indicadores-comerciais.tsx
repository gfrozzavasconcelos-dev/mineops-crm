import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/EmptyState";
import { Building2, History, ShieldCheck } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  contatosStats,
  isContatoIniciado,
  isEncerrado,
  isEmConversa,
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABEL,
  type MotivoPerda,
} from "@/lib/crm/situacao";
import { isFollowupVencido, getAtividadesVencidas } from "@/lib/crm/atividades";
import { isOportunidadeAtiva } from "@/lib/crm/oportunidades";
import { proximaAcaoNegocio } from "@/lib/crm/negocios";
import {
  agruparHistoricoPorContato,
  calcularFunilCompleto,
  calcularTempoPorEtapa,
  calcularCicloComercialMedio,
  calcularHistoricoPorPeriodo,
  contarTotalPerdidosUnicos,
  contarPerdasPorMotivo,
  contarOportunidadesPerdidasUnicas,
  contarOportunidadesPerdidasPorMotivo,
  contarNegociosPerdidosUnicos,
  contarNegociosPerdidosPorMotivo,
  PARES_FUNIL_CONTATO,
  type TransicaoStatus,
} from "@/lib/crm/indicadores";
import {
  detectarDuplicados,
  resumirDuplicados,
  type ContatoDuplicavel,
} from "@/lib/crm/duplicados";
import {
  detectarDuplicadosEmpresas,
  resumirDuplicadosEmpresas,
} from "@/lib/crm/duplicadosEmpresas";
import { useEmpresasParaRevisao } from "@/hooks/useEmpresasParaRevisao";
import { normalizarArrayServicosProduto } from "@/lib/crm/constants";
import {
  comSelectServicosProdutos,
  comSelectPrazoNegocios,
  PRAZO_OPORTUNIDADES_DISPONIVEL,
} from "@/lib/crm/schemaFlags";
import { formatDateBR, formatMoeda } from "@/lib/crm/format";

type Periodo = "7" | "30" | "90" | "ano" | "personalizado";
type Visao = "geral" | "empresa";
type Aba = "geral" | "funil" | "operacao" | "desempenho" | "qualidade";
const PERIODOS: Periodo[] = ["7", "30", "90", "ano", "personalizado"];
const ABAS: Aba[] = ["geral", "funil", "operacao", "desempenho", "qualidade"];
const ABA_LABEL: Record<Aba, string> = {
  geral: "Visão geral",
  funil: "Funil & Conversão",
  operacao: "Operação",
  desempenho: "Desempenho",
  qualidade: "Qualidade dos dados",
};
// Nível de módulo (nunca muda) — mesmo cuidado de antes (react-hooks/exhaustive-deps).
// "Reunião realizada" e "Oportunidade criada"(status de contato) removidos da série de
// evolução na reestruturação de 2026-08-12 (redundância confirmada pelo diretor
// comercial): os dois medem status de contato EXTINTOS/legados desde a remoção de
// status obsoletos e a reestruturação de ponta a ponta — o histórico real não
// acumula novas transições para eles, então a série ficava achatada em zero em
// qualquer período recente, sem nenhum ganho analítico. A série de evolução agora
// mede STATUS_EM_CONVERSA (situacao.ts) — a MESMA régua estrita e atual do card
// "Em conversa" do Dashboard —, a única marca temporal que continua acontecendo de
// verdade sob a régua de status vigente.

export const Route = createFileRoute("/indicadores-comerciais")({
  component: IndicadoresPage,
  validateSearch: (search: Record<string, unknown>): IndicadoresSearch => ({
    aba: ABAS.includes(search.aba as Aba) ? (search.aba as Aba) : undefined,
    periodo: PERIODOS.includes(search.periodo as Periodo) ? (search.periodo as Periodo) : undefined,
    visao: search.visao === "empresa" ? "empresa" : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    desde: typeof search.desde === "string" ? search.desde : undefined,
    ate: typeof search.ate === "string" ? search.ate : undefined,
  }),
});

type IndicadoresSearch = {
  aba?: Aba;
  periodo?: Periodo;
  visao?: Visao;
  empresaId?: string;
  desde?: string;
  ate?: string;
};

type ContatoIndicador = {
  id: string;
  nome: string;
  empresa_id: string | null;
  status: string;
  data_primeira_abordagem: string | null;
  proximo_followup: string | null;
  // Campos abaixo só existem no select desta página por causa das abas
  // Operação/Desempenho/Qualidade dos dados — nenhum é usado em Visão Geral/Funil.
  cargo: string | null;
  linkedin: string | null;
  linkedin_normalizado: string | null;
  email: string | null;
  telefone: string | null;
  area: string | null;
  senioridade: string | null;
  responsavel_id: string | null;
  fonte: string | null;
  created_at: string | null;
  perda_motivos: string[] | null;
  servicos_produtos?: string[];
};
type OportunidadeIndicador = {
  id: string;
  empresa_id: string | null;
  etapa: string;
  valor_estimado: number | null;
  responsavel_id: string | null;
  perda_motivos: string[] | null;
};
type NegocioIndicador = {
  id: string;
  empresa_id: string | null;
  status: string;
  valor_total: number | null;
  perda_motivos: string[] | null;
  proxima_acao?: string | null;
  proximo_followup: string | null;
  prioridade?: string | null;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };
type HistoricoRow = TransicaoStatus & { empresa_id: string | null };

function resolverPeriodo(
  periodo: Periodo,
  desdeParam?: string,
  ateParam?: string,
): { desde: Date; ate: Date; label: string } {
  const ate = ateParam ? new Date(ateParam) : new Date();
  if (periodo === "personalizado" && desdeParam) {
    return { desde: new Date(desdeParam), ate, label: "Período personalizado" };
  }
  if (periodo === "ano") {
    return { desde: new Date(ate.getFullYear(), 0, 1), ate, label: `Ano ${ate.getFullYear()}` };
  }
  const dias = periodo === "7" ? 7 : periodo === "90" ? 90 : 30;
  const desde = new Date(ate.getTime() - dias * 86_400_000);
  return { desde, ate, label: `Últimos ${dias} dias` };
}

function IndicadoresPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const aba = search.aba ?? "geral";
  const periodo = search.periodo ?? "30";
  const visao = search.visao ?? "geral";
  const {
    desde,
    ate,
    label: periodoLabel,
  } = useMemo(
    () => resolverPeriodo(periodo, search.desde, search.ate),
    [periodo, search.desde, search.ate],
  );

  function setFiltro(patch: Partial<IndicadoresSearch>) {
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  }

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () =>
      ((await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[]) ?? [],
  });

  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () =>
      ((await supabase.from("responsaveis").select("id,nome").order("nome"))
        .data as Responsavel[]) ?? [],
  });

  const {
    data: contatos = [],
    isLoading: contatosLoading,
    isError: contatosError,
  } = useQuery({
    queryKey: ["indicadores-contatos"],
    queryFn: () =>
      fetchAllRows<ContatoIndicador>(
        "contatos",
        comSelectServicosProdutos(
          "id,nome,empresa_id,status,data_primeira_abordagem,proximo_followup,cargo,linkedin,linkedin_normalizado,email,telefone,area,senioridade,responsavel_id,fonte,created_at,perda_motivos",
        ),
      ),
  });

  const {
    data: oportunidades = [],
    isLoading: opsLoading,
    isError: opsError,
  } = useQuery({
    queryKey: ["indicadores-oportunidades"],
    queryFn: () =>
      fetchAllRows<OportunidadeIndicador>(
        "oportunidades",
        "id,empresa_id,etapa,valor_estimado,responsavel_id,perda_motivos",
      ),
  });

  const {
    data: negocios = [],
    isLoading: negociosLoading,
    isError: negociosError,
  } = useQuery({
    // Chave PRÓPRIA (indicadores-negocios), não "negocios-min": esta página precisa
    // de colunas extras (perda_motivos/proxima_acao/prioridade) para Operação/
    // Desempenho. "negocios-min" (empresas/index.tsx) continua com o select mínimo
    // original — duas chaves diferentes evitam a corrida onde a página que monta
    // primeiro "vence" e a outra fica sem as colunas que precisa, mesmo achado que
    // motivou originalmente unificar chaves apenas quando o select é byte-idêntico.
    queryKey: ["indicadores-negocios"],
    queryFn: () =>
      // `proximo_followup` nunca é protegido por comSelectPrazoNegocios (já existe no
      // banco desde antes da flag) — precisa entrar direto no select base.
      fetchAllRows<NegocioIndicador>(
        "negocios",
        comSelectPrazoNegocios("id,empresa_id,status,valor_total,perda_motivos,proximo_followup"),
      ),
  });

  const { data: historico = [] } = useQuery({
    queryKey: ["indicadores-historico"],
    queryFn: async () => {
      try {
        return await fetchAllRows<HistoricoRow>(
          "historico_transicoes_status",
          "contato_id,empresa_id,status_anterior,status_novo,data_transicao",
          (q) => q.order("data_transicao", { ascending: true }),
        );
      } catch (error) {
        if (import.meta.env.DEV)
          console.warn(
            "[indicadores] histórico de transições indisponível (best-effort):",
            (error as Error).message,
          );
        return [] as HistoricoRow[];
      }
    },
  });

  const { data: empresasRevisao = [], isLoading: empresasRevisaoLoading } =
    useEmpresasParaRevisao();

  const isLoading = contatosLoading || opsLoading || negociosLoading;
  const isError = contatosError || opsError || negociosError;

  const empresaSelecionada = search.empresaId
    ? empresas.find((e) => e.id === search.empresaId)
    : undefined;

  const contatosEscopo =
    visao === "empresa" && empresaSelecionada
      ? contatos.filter((c) => c.empresa_id === empresaSelecionada.id)
      : contatos;
  const oportunidadesEscopo =
    visao === "empresa" && empresaSelecionada
      ? oportunidades.filter((o) => o.empresa_id === empresaSelecionada.id)
      : oportunidades;
  const negociosEscopo =
    visao === "empresa" && empresaSelecionada
      ? negocios.filter((n) => n.empresa_id === empresaSelecionada.id)
      : negocios;
  const historicoEscopo =
    visao === "empresa" && empresaSelecionada
      ? historico.filter((h) => h.empresa_id === empresaSelecionada.id)
      : historico;
  const contextoLabel =
    visao === "empresa" && empresaSelecionada ? `em ${empresaSelecionada.nome}` : "em todo o CRM";

  const bloqueadoPorEmpresa = visao === "empresa" && !empresaSelecionada && aba !== "qualidade";

  return (
    <PageShell>
      <PageHeader
        title="Indicadores Comerciais"
        description="BI comercial do SIMUL8 — visão executiva, funil, operação, desempenho e qualidade dos dados."
      />

      <Tabs
        value={aba}
        onValueChange={(v) => setFiltro({ aba: v === "geral" ? undefined : (v as Aba) })}
        className="mb-4"
      >
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          {ABAS.map((a) => (
            <TabsTrigger key={a} value={a}>
              {ABA_LABEL[a]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {aba !== "qualidade" && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <Select value={periodo} onValueChange={(v) => setFiltro({ periodo: v as Periodo })}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Últimos 7 dias</SelectItem>
              <SelectItem value="30">Últimos 30 dias</SelectItem>
              <SelectItem value="90">Últimos 90 dias</SelectItem>
              <SelectItem value="ano">Ano atual</SelectItem>
              <SelectItem value="personalizado">Período personalizado</SelectItem>
            </SelectContent>
          </Select>
          {periodo === "personalizado" && (
            <>
              <Input
                type="date"
                className="w-40"
                value={search.desde ?? ""}
                onChange={(e) => setFiltro({ desde: e.target.value || undefined })}
              />
              <Input
                type="date"
                className="w-40"
                value={search.ate ?? ""}
                onChange={(e) => setFiltro({ ate: e.target.value || undefined })}
              />
            </>
          )}
          <Tabs
            value={visao}
            onValueChange={(v) =>
              setFiltro({
                visao: v === "geral" ? undefined : (v as Visao),
                empresaId: v === "geral" ? undefined : search.empresaId,
              })
            }
          >
            <TabsList>
              <TabsTrigger value="geral">Geral do CRM</TabsTrigger>
              <TabsTrigger value="empresa">Por empresa</TabsTrigger>
            </TabsList>
          </Tabs>
          {visao === "empresa" && (
            <Select
              value={search.empresaId ?? ""}
              onValueChange={(v) => setFiltro({ empresaId: v })}
            >
              <SelectTrigger className="w-56">
                <SelectValue placeholder="Selecione a empresa" />
              </SelectTrigger>
              <SelectContent>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {aba === "qualidade" && (
        <p className="text-xs text-muted-foreground mb-4 flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5" />
          Esta aba é sempre global (auditoria da base inteira) — período e empresa selecionados não
          se aplicam aqui.
        </p>
      )}

      {isLoading && <div className="text-muted-foreground">Carregando indicadores…</div>}
      {isError && (
        <div className="text-destructive">
          Erro ao carregar indicadores — tente atualizar a página.
        </div>
      )}

      {!isLoading && !isError && bloqueadoPorEmpresa && (
        <EmptyState
          icon={Building2}
          title="Selecione uma empresa"
          description="Escolha uma empresa no seletor acima para ver os indicadores dela."
        />
      )}

      {!isLoading && !isError && !bloqueadoPorEmpresa && aba === "geral" && (
        <AbaVisaoGeral
          contatos={contatosEscopo}
          oportunidades={oportunidadesEscopo}
          negocios={negociosEscopo}
          historico={historicoEscopo}
          desde={desde}
          ate={ate}
          periodoLabel={periodoLabel}
          contextoLabel={contextoLabel}
        />
      )}

      {!isLoading && !isError && !bloqueadoPorEmpresa && aba === "funil" && (
        <AbaFunilConversao
          contatos={contatosEscopo}
          oportunidades={oportunidadesEscopo}
          negocios={negociosEscopo}
          historico={historicoEscopo}
          desde={desde}
          ate={ate}
          periodoLabel={periodoLabel}
          contextoLabel={contextoLabel}
        />
      )}

      {!isLoading && !isError && !bloqueadoPorEmpresa && aba === "operacao" && (
        <AbaOperacao
          contatos={contatosEscopo}
          oportunidades={oportunidadesEscopo}
          negocios={negociosEscopo}
        />
      )}

      {!isLoading && !isError && !bloqueadoPorEmpresa && aba === "desempenho" && (
        <AbaDesempenho
          contatos={contatosEscopo}
          oportunidades={oportunidadesEscopo}
          negocios={negociosEscopo}
          responsaveis={responsaveis}
        />
      )}

      {aba === "qualidade" && (
        <AbaQualidadeDados
          contatos={contatos}
          empresas={empresasRevisao}
          empresasLoading={empresasRevisaoLoading}
        />
      )}
    </PageShell>
  );
}

// ---------------------------------------------------------------------------
// VISÃO GERAL — "Como está o desempenho comercial neste período?" Curta e
// executiva: só KPIs de topo (nunca funil detalhado, nunca operação, nunca
// duplicidade — cada um tem aba própria) + UM gráfico de tendência.
// ---------------------------------------------------------------------------

function AbaVisaoGeral({
  contatos,
  oportunidades,
  negocios,
  historico,
  desde,
  ate,
  periodoLabel,
  contextoLabel,
}: {
  contatos: ContatoIndicador[];
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
  historico: HistoricoRow[];
  desde: Date;
  ate: Date;
  periodoLabel: string;
  contextoLabel: string;
}) {
  const stats = useMemo(() => contatosStats(contatos), [contatos]);
  const oportunidadesAbertas = useMemo(
    () => oportunidades.filter((o) => isOportunidadeAtiva(o.etapa)).length,
    [oportunidades],
  );
  const negociosAndamento = useMemo(
    () => negocios.filter((n) => !["Ganha", "Perdida"].includes(n.status)).length,
    [negocios],
  );
  const oportunidadesGanhas = useMemo(
    () => oportunidades.filter((o) => o.etapa === "Ganho").length,
    [oportunidades],
  );
  const negociosGanhos = useMemo(
    () => negocios.filter((n) => n.status === "Ganha").length,
    [negocios],
  );
  // Taxa geral: oportunidades geradas sobre contatos já abordados — mesma fórmula
  // de antes, única taxa mostrada aqui (inequivocamente definida: numerador e
  // denominador vêm de fontes reais, nunca estimados).
  const taxaConversaoGeral =
    stats.abordados > 0 ? (oportunidades.length / stats.abordados) * 100 : 0;

  const historicoNoPeriodo = useMemo(
    () =>
      historico.filter((h) => {
        const data = new Date(h.data_transicao);
        return data >= desde && data <= ate;
      }),
    [historico, desde, ate],
  );
  const temHistorico = historicoNoPeriodo.length > 0;
  // Evolução comercial — ÚNICA série da Visão Geral: contatos que entraram em
  // estágio avançado do funil (STATUS_EM_CONVERSA — a mesma régua estrita do card
  // "Em conversa" do Dashboard) por dia, no período. Substitui os 3 cards de
  // "Histórico por período" que existiam antes (Reunião realizada/Apresentação
  // enviada/Oportunidade criada) — os dois primeiros mediam status LEGADOS sem
  // nenhuma transição nova possível sob a régua vigente.
  const evolucao = useMemo(
    () =>
      calcularHistoricoPorPeriodo(
        historicoNoPeriodo,
        ["Em agendamento", "Agendado", "Em proposta"],
        desde,
        ate,
      ),
    [historicoNoPeriodo, desde, ate],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Visão geral {contextoLabel} · {periodoLabel}
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
          <Kpi label="Contatos abordados" value={stats.abordados} />
          <Kpi label="Oportunidades abertas" value={oportunidadesAbertas} tone="accent" />
          <Kpi label="Negócios em andamento" value={negociosAndamento} tone="accent" />
          <Kpi label="Oportunidades ganhas" value={oportunidadesGanhas} tone="success" />
          <Kpi label="Negócios ganhos" value={negociosGanhos} tone="success" />
          <Kpi label="Taxa geral de conversão" value={`${taxaConversaoGeral.toFixed(1)}%`} />
        </div>
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Evolução comercial — contatos em estágio avançado (agendamento/agendado/proposta)
        </h2>
        {temHistorico ? (
          evolucao.length === 0 ? (
            <EmptyState
              icon={History}
              title="Nenhum contato avançou para este estágio no período."
              description={`Sem transições para agendamento/agendado/proposta em "${periodoLabel}".`}
            />
          ) : (
            <Card>
              <CardContent className="p-3">
                <ul className="text-sm space-y-1">
                  {evolucao.map((p) => (
                    <li key={p.data} className="flex justify-between border-b last:border-0 py-1">
                      <span className="text-muted-foreground">{formatDateBR(p.data)}</span>
                      <span className="font-medium">{p.total}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )
        ) : (
          <SemHistoricoSuficiente periodoLabel={periodoLabel} />
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// FUNIL & CONVERSÃO — "Onde estamos convertendo ou perdendo?" Etapas, tempo por
// etapa, ciclo comercial, valor em negócios e as 3 contagens de perda (contato/
// oportunidade/negócio — NUNCA somadas entre si, Objetivo 3/7 da tarefa).
// ---------------------------------------------------------------------------

function AbaFunilConversao({
  contatos,
  oportunidades,
  negocios,
  historico,
  desde,
  ate,
  periodoLabel,
  contextoLabel,
}: {
  contatos: ContatoIndicador[];
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
  historico: HistoricoRow[];
  desde: Date;
  ate: Date;
  periodoLabel: string;
  contextoLabel: string;
}) {
  const stats = useMemo(() => contatosStats(contatos), [contatos]);
  const emConversa = useMemo(
    () => contatos.filter((c) => isEmConversa(c.status)).length,
    [contatos],
  );
  const contatosPerdidos = useMemo(() => contarTotalPerdidosUnicos(contatos), [contatos]);
  const oportunidadesPerdidas = useMemo(
    () => contarOportunidadesPerdidasUnicas(oportunidades),
    [oportunidades],
  );
  const negociosPerdidos = useMemo(() => contarNegociosPerdidosUnicos(negocios), [negocios]);
  const oportunidadesPerdidasLista = useMemo(
    () => oportunidades.filter((o) => o.etapa === "Perdido"),
    [oportunidades],
  );
  const negociosPerdidosLista = useMemo(
    () => negocios.filter((n) => n.status === "Perdida"),
    [negocios],
  );

  const historicoNoPeriodo = useMemo(
    () =>
      historico.filter((h) => {
        const data = new Date(h.data_transicao);
        return data >= desde && data <= ate;
      }),
    [historico, desde, ate],
  );
  const temHistorico = historicoNoPeriodo.length > 0;
  const sequencias = useMemo(
    () => agruparHistoricoPorContato(historicoNoPeriodo),
    [historicoNoPeriodo],
  );
  const funil = useMemo(() => calcularFunilCompleto(sequencias, PARES_FUNIL_CONTATO), [sequencias]);
  const tempos = useMemo(() => calcularTempoPorEtapa(sequencias), [sequencias]);
  const ciclo = useMemo(() => calcularCicloComercialMedio(sequencias), [sequencias]);

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Estágio do funil {contextoLabel} · {periodoLabel}
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
          <Kpi
            label="Em conversa"
            value={emConversa}
            tone="accent"
            hint="Em agendamento, agendado ou em proposta"
          />
          <Kpi
            label="Ciclo comercial médio"
            value={ciclo.media !== null ? `${ciclo.media.toFixed(0)} dias` : "—"}
          />
          <Link to="/perdidos" className="block">
            <Kpi
              label="Contatos perdidos"
              value={contatosPerdidos}
              tone={contatosPerdidos > 0 ? "destructive" : "default"}
              clicavel
            />
          </Link>
          <Kpi
            label="Oportunidades perdidas"
            value={oportunidadesPerdidas}
            tone={oportunidadesPerdidas > 0 ? "destructive" : "default"}
          />
          <Kpi
            label="Negócios perdidos"
            value={negociosPerdidos}
            tone={negociosPerdidos > 0 ? "destructive" : "default"}
          />
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          As 3 contagens de perda nunca são somadas — contato, oportunidade e negócio perdidos são
          entidades distintas. "Contatos perdidos" leva à análise completa em /perdidos.
        </p>
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Funil de contatos — onde as perdas acontecem
        </h2>
        {temHistorico ? (
          <Card>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="p-3">Etapa</th>
                    <th className="p-3">Origem</th>
                    <th className="p-3">Convertidos</th>
                    <th className="p-3">Percentual</th>
                    <th className="p-3">Perdas</th>
                  </tr>
                </thead>
                <tbody>
                  {funil.map((f) => (
                    <tr key={`${f.de}-${f.para}`} className="border-b last:border-0">
                      <td className="p-3">
                        {f.de} → {f.para}
                      </td>
                      <td className="p-3">{f.origem}</td>
                      <td className="p-3">{f.convertidos}</td>
                      <td className="p-3">{f.percentual.toFixed(1)}%</td>
                      <td className="p-3">{f.perdas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ) : (
          <SemHistoricoSuficiente periodoLabel={periodoLabel} />
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Tempo médio por etapa (contatos)
        </h2>
        {temHistorico ? (
          <Card>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="p-3">Etapa</th>
                    <th className="p-3">Média (dias)</th>
                    <th className="p-3">Mediana</th>
                    <th className="p-3">Menor</th>
                    <th className="p-3">Maior</th>
                    <th className="p-3">Concluídos</th>
                    <th className="p-3">Em andamento</th>
                  </tr>
                </thead>
                <tbody>
                  {tempos.map((tp) => (
                    <tr key={tp.status} className="border-b last:border-0">
                      <td className="p-3">{tp.status}</td>
                      <td className="p-3">{tp.media !== null ? tp.media.toFixed(1) : "—"}</td>
                      <td className="p-3">{tp.mediana !== null ? tp.mediana.toFixed(1) : "—"}</td>
                      <td className="p-3">{tp.minimo !== null ? tp.minimo.toFixed(1) : "—"}</td>
                      <td className="p-3">{tp.maximo !== null ? tp.maximo.toFixed(1) : "—"}</td>
                      <td className="p-3">{tp.concluidos}</td>
                      <td className="p-3">{tp.emAndamento}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ) : (
          <SemHistoricoSuficiente periodoLabel={periodoLabel} />
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Valor em negócios</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          <Kpi
            label="Valor em aberto"
            value={formatMoeda(
              negocios
                .filter((n) => !["Ganha", "Perdida"].includes(n.status))
                .reduce((s, n) => s + (n.valor_total ?? 0), 0),
            )}
          />
          <Kpi
            label="Valor ganho"
            value={formatMoeda(
              negocios
                .filter((n) => n.status === "Ganha")
                .reduce((s, n) => s + (n.valor_total ?? 0), 0),
            )}
            tone="success"
          />
          <Kpi
            label="Valor perdido"
            value={formatMoeda(
              negocios
                .filter((n) => n.status === "Perdida")
                .reduce((s, n) => s + (n.valor_total ?? 0), 0),
            )}
          />
        </div>
      </section>

      {(oportunidadesPerdidasLista.length > 0 || negociosPerdidosLista.length > 0) && (
        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-2">
            Drill-down — oportunidades e negócios perdidos
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <ListaDrillDown
              titulo="Oportunidades perdidas"
              itens={oportunidadesPerdidasLista.map((o) => ({
                id: o.id,
                texto: formatMoeda(o.valor_estimado ?? 0),
              }))}
              vazio="Nenhuma oportunidade perdida."
            />
            <ListaDrillDown
              titulo="Negócios perdidos"
              itens={negociosPerdidosLista.map((n) => ({
                id: n.id,
                texto: formatMoeda(n.valor_total ?? 0),
              }))}
              vazio="Nenhum negócio perdido."
            />
          </div>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// OPERAÇÃO — "O que precisa de ação agora?" Follow-ups vencidos, oportunidades
// sem responsável, negócios sem próxima ação. Sempre estado ATUAL (nunca
// filtrado por período — não faz sentido perguntar "vencidos em 30 dias atrás").
// Drill-down é a própria tabela abaixo do KPI (mesmo subconjunto do cálculo,
// nunca uma segunda régua).
// ---------------------------------------------------------------------------

function AbaOperacao({
  contatos,
  oportunidades,
  negocios,
}: {
  contatos: ContatoIndicador[];
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
}) {
  const followupsVencidos = useMemo(() => getAtividadesVencidas(contatos), [contatos]);
  const oportunidadesSemResponsavel = useMemo(
    () => oportunidades.filter((o) => !o.responsavel_id),
    [oportunidades],
  );
  const negociosSemProximaAcao = useMemo(
    () =>
      negocios.filter(
        (n) => proximaAcaoNegocio(n, PRAZO_OPORTUNIDADES_DISPONIVEL).dataPrevista === null,
      ),
    [negocios],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          O que precisa de ação agora
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <Kpi
            label="Follow-ups vencidos (contatos)"
            value={followupsVencidos.length}
            tone={followupsVencidos.length > 0 ? "destructive" : "default"}
          />
          <Kpi
            label="Oportunidades sem responsável"
            value={oportunidadesSemResponsavel.length}
            tone={oportunidadesSemResponsavel.length > 0 ? "destructive" : "default"}
          />
          <Kpi
            label="Negócios sem próxima ação"
            value={negociosSemProximaAcao.length}
            tone={negociosSemProximaAcao.length > 0 ? "destructive" : "default"}
          />
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <ListaDrillDown
          titulo="Contatos com follow-up vencido"
          itens={followupsVencidos.map((c) => ({
            id: c.id,
            texto: `${c.nome} · ${c.status}${c.proximo_followup ? ` · vencia em ${formatDateBR(c.proximo_followup)}` : ""}`,
          }))}
          vazio="Nenhum follow-up vencido."
          to="/contatos"
        />
        <ListaDrillDown
          titulo="Oportunidades sem responsável"
          itens={oportunidadesSemResponsavel.map((o) => ({
            id: o.id,
            texto: `${o.etapa} · ${formatMoeda(o.valor_estimado ?? 0)}`,
          }))}
          vazio="Todas as oportunidades têm responsável."
          to="/oportunidades"
        />
      </div>
      <ListaDrillDown
        titulo="Negócios sem próxima ação"
        itens={negociosSemProximaAcao.map((n) => ({
          id: n.id,
          texto: `${n.status} · ${formatMoeda(n.valor_total ?? 0)}`,
        }))}
        vazio="Todos os negócios em aberto têm próxima ação definida."
        to="/negocios"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// DESEMPENHO — "O que funciona melhor e pior?" Só dimensões que EXISTEM de
// verdade no schema hoje: responsável, serviço/produto e motivo de perda (por
// entidade, nunca somados). Setor/canal/origem/cargo/senioridade não entraram
// nesta rodada — ver relatório final, "pendências reais".
// ---------------------------------------------------------------------------

function AbaDesempenho({
  contatos,
  oportunidades,
  negocios,
  responsaveis,
}: {
  contatos: ContatoIndicador[];
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
  responsaveis: Responsavel[];
}) {
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  const porResponsavel = useMemo(() => {
    const linhas = new Map<
      string,
      { nome: string; abordados: number; emConversa: number; perdidos: number }
    >();
    const chaveDe = (id: string | null) => id ?? "sem_responsavel";
    const nomeDe = (id: string | null) =>
      id ? (respMap[id] ?? "Responsável removido") : "Sem responsável";
    for (const c of contatos) {
      const chave = chaveDe(c.responsavel_id);
      const linha = linhas.get(chave) ?? {
        nome: nomeDe(c.responsavel_id),
        abordados: 0,
        emConversa: 0,
        perdidos: 0,
      };
      if (isContatoIniciado(c.status)) linha.abordados++;
      if (isEmConversa(c.status)) linha.emConversa++;
      if (c.status === "Perdido") linha.perdidos++;
      linhas.set(chave, linha);
    }
    return Array.from(linhas.values()).sort((a, b) => b.abordados - a.abordados);
  }, [contatos, respMap]);

  const porServico = useMemo(() => {
    const contagem = new Map<string, number>();
    for (const c of contatos) {
      for (const s of normalizarArrayServicosProduto(c.servicos_produtos)) {
        contagem.set(s, (contagem.get(s) ?? 0) + 1);
      }
    }
    return Array.from(contagem.entries()).sort(([, a], [, b]) => b - a);
  }, [contatos]);

  const perdasContatos = useMemo(() => contarPerdasPorMotivo(contatos), [contatos]);
  const perdasOportunidades = useMemo(
    () => contarOportunidadesPerdidasPorMotivo(oportunidades),
    [oportunidades],
  );
  const perdasNegocios = useMemo(() => contarNegociosPerdidosPorMotivo(negocios), [negocios]);

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Por responsável (contatos)
        </h2>
        {porResponsavel.length === 0 || porResponsavel.every((l) => l.abordados === 0) ? (
          <EmptyState
            icon={Building2}
            title="Nenhum contato abordado ainda."
            description="Esta tabela aparece conforme os contatos forem sendo abordados."
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="p-3">Responsável</th>
                    <th className="p-3">Abordados</th>
                    <th className="p-3">Em conversa</th>
                    <th className="p-3">Perdidos</th>
                  </tr>
                </thead>
                <tbody>
                  {porResponsavel.map((l) => (
                    <tr key={l.nome} className="border-b last:border-0">
                      <td className="p-3">{l.nome}</td>
                      <td className="p-3">{l.abordados}</td>
                      <td className="p-3">{l.emConversa}</td>
                      <td className="p-3">{l.perdidos}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Por Serviço/Produto (contatos)
        </h2>
        {porServico.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="Nenhum contato com Serviço/Produto marcado."
            description="Esta distribuição aparece conforme os contatos forem classificados."
          />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
            {porServico.map(([servico, total]) => (
              <Kpi key={servico} label={servico} value={total} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Motivos de perda — nunca somados entre entidades
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <TabelaMotivos titulo="Contatos" porMotivo={perdasContatos} />
          <TabelaMotivos titulo="Oportunidades" porMotivo={perdasOportunidades} />
          <TabelaMotivos titulo="Negócios" porMotivo={perdasNegocios} />
        </div>
      </section>
    </div>
  );
}

function TabelaMotivos({
  titulo,
  porMotivo,
}: {
  titulo: string;
  porMotivo: Record<MotivoPerda, number>;
}) {
  const total = Object.values(porMotivo).reduce((a, b) => a + b, 0);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{titulo}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {total === 0 ? (
          <p className="text-xs text-muted-foreground p-3">Nenhum motivo registrado.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {MOTIVOS_PERDA.filter((m) => porMotivo[m] > 0).map((m) => (
                <tr key={m} className="border-b last:border-0">
                  <td className="p-2 text-muted-foreground">{MOTIVO_PERDA_LABEL[m]}</td>
                  <td className="p-2 text-right font-medium">{porMotivo[m]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// QUALIDADE DOS DADOS — "A base está confiável?" Duplicidades, reutilizando
// INTEGRALMENTE as réguas já existentes (dedupe.ts/duplicadosEmpresas.ts, mesmas
// usadas por /duplicados) — nenhum algoritmo paralelo. Sem score arbitrário.
// ---------------------------------------------------------------------------

function AbaQualidadeDados({
  contatos,
  empresas,
  empresasLoading,
}: {
  contatos: ContatoIndicador[];
  empresas: import("@/lib/crm/duplicadosEmpresas").EmpresaDuplicavel[];
  empresasLoading: boolean;
}) {
  const contatosDuplicaveis = useMemo<ContatoDuplicavel[]>(
    () =>
      contatos.map((c) => ({
        id: c.id,
        nome: c.nome,
        cargo: c.cargo,
        linkedin: c.linkedin,
        linkedin_normalizado: c.linkedin_normalizado,
        email: c.email,
        telefone: c.telefone,
        empresa_id: c.empresa_id,
        area: c.area,
        senioridade: c.senioridade,
        status: c.status,
        responsavel_id: c.responsavel_id,
        created_at: c.created_at,
      })),
    [contatos],
  );
  const resumoContatos = useMemo(
    () => resumirDuplicados(detectarDuplicados(contatosDuplicaveis)),
    [contatosDuplicaveis],
  );
  const resumoEmpresas = useMemo(
    () => resumirDuplicadosEmpresas(detectarDuplicadosEmpresas(empresas)),
    [empresas],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Duplicidades — mesma régua de /duplicados, revisão e simulação (nada é mesclado aqui)
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Link to="/duplicados" className="block">
            <Kpi
              label="Contatos duplicados"
              value={resumoContatos.contatosEnvolvidos}
              tone={resumoContatos.contatosEnvolvidos > 0 ? "destructive" : "default"}
              clicavel
            />
          </Link>
          <Link to="/duplicados" className="block">
            <Kpi label="Grupos de contatos" value={resumoContatos.grupos} clicavel />
          </Link>
          {empresasLoading ? (
            <Kpi label="Empresas duplicadas" value="…" />
          ) : (
            <Link to="/duplicados" search={{ aba: "empresas" }} className="block">
              <Kpi
                label="Empresas duplicadas"
                value={resumoEmpresas.empresasEnvolvidas}
                tone={resumoEmpresas.empresasEnvolvidas > 0 ? "destructive" : "default"}
                clicavel
              />
            </Link>
          )}
          {empresasLoading ? (
            <Kpi label="Grupos de empresas" value="…" />
          ) : (
            <Link to="/duplicados" search={{ aba: "empresas" }} className="block">
              <Kpi label="Grupos de empresas" value={resumoEmpresas.grupos} clicavel />
            </Link>
          )}
        </div>
      </section>

      {resumoContatos.grupos > 0 && (
        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-2">
            Contatos duplicados — por classificação
          </h2>
          <ClassificacaoTable porClassificacao={resumoContatos.porClassificacao} />
        </section>
      )}

      {!empresasLoading && resumoEmpresas.grupos > 0 && (
        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-2">
            Empresas duplicadas — por classificação
          </h2>
          <ClassificacaoTable porClassificacao={resumoEmpresas.porClassificacao} />
        </section>
      )}

      {resumoContatos.grupos === 0 && (empresasLoading || resumoEmpresas.grupos === 0) && (
        <EmptyState
          icon={ShieldCheck}
          title="Nenhuma duplicidade detectada."
          description="A régua de deduplicação não encontrou grupos suspeitos na base atual."
        />
      )}

      <p className="text-xs text-muted-foreground">
        Ver detalhe completo (registros que compõem cada grupo, ações de revisão) em{" "}
        <Link to="/duplicados" className="underline hover:text-accent">
          /duplicados
        </Link>
        .
      </p>
    </div>
  );
}

function ClassificacaoTable({ porClassificacao }: { porClassificacao: Record<string, number> }) {
  const entradas = Object.entries(porClassificacao);
  if (entradas.length === 0) return <p className="text-xs text-muted-foreground">Nenhum grupo.</p>;
  return (
    <Card>
      <CardContent className="p-0">
        <table className="w-full text-sm">
          <tbody>
            {entradas.map(([classificacao, total]) => (
              <tr key={classificacao} className="border-b last:border-0">
                <td className="p-2 text-muted-foreground capitalize">{classificacao}</td>
                <td className="p-2 text-right font-medium">{total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Compartilhados
// ---------------------------------------------------------------------------

function SemHistoricoSuficiente({ periodoLabel }: { periodoLabel: string }) {
  return (
    <EmptyState
      icon={History}
      title="Ainda sem dados suficientes para este cálculo."
      description={`Esta seção depende do histórico real de mudança de status (não do status atual isolado). Nenhuma transição foi registrada em "${periodoLabel}" ainda — os números aparecem aqui conforme o histórico for se acumulando.`}
    />
  );
}

function Kpi({
  label,
  value,
  tone,
  hint,
  clicavel,
}: {
  label: string;
  value: ReactNode;
  tone?: "accent" | "destructive" | "success" | "default";
  hint?: string;
  /** true quando o Kpi está envolvido por um <Link> — só adiciona affordance visual, nunca navega por si só. */
  clicavel?: boolean;
}) {
  const toneClass =
    tone === "accent"
      ? "text-accent"
      : tone === "destructive"
        ? "text-destructive"
        : tone === "success"
          ? "text-success"
          : "text-primary";
  return (
    <Card
      className={
        clicavel
          ? "h-full transition-colors hover:border-accent hover:shadow-sm cursor-pointer"
          : "h-full"
      }
    >
      <CardContent className="p-3">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`text-xl font-semibold mt-0.5 ${toneClass}`}>{value}</div>
        {hint && <div className="text-xs text-muted-foreground mt-0.5">{hint}</div>}
      </CardContent>
    </Card>
  );
}

/** Tabela compacta de drill-down — mostra EXATAMENTE os registros do array recebido (nunca uma segunda consulta/régua). */
function ListaDrillDown({
  titulo,
  itens,
  vazio,
  to,
}: {
  titulo: string;
  itens: { id: string; texto: string }[];
  vazio: string;
  to?: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center justify-between">
          <span>{titulo}</span>
          <span className="text-xs text-muted-foreground font-normal">{itens.length}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {itens.length === 0 ? (
          <p className="text-xs text-muted-foreground p-3">{vazio}</p>
        ) : (
          <ul className="text-sm max-h-64 overflow-y-auto">
            {itens.slice(0, 50).map((item) => (
              <li key={item.id} className="border-b last:border-0 p-2 truncate">
                {to ? (
                  <Link to={to} className="hover:text-accent hover:underline">
                    {item.texto}
                  </Link>
                ) : (
                  item.texto
                )}
              </li>
            ))}
            {itens.length > 50 && (
              <li className="p-2 text-xs text-muted-foreground">
                + {itens.length - 50} outro(s) — ver lista completa{" "}
                {to ? (
                  <Link to={to} className="underline hover:text-accent">
                    em {to}
                  </Link>
                ) : null}
                .
              </li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
