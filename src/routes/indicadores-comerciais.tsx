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
  isEmConversa,
  STATUS_EM_CONVERSA,
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABEL,
  type MotivoPerda,
} from "@/lib/crm/situacao";
import {
  getVerificacoesAceiteVencidas,
  getFollowupsComerciaisVencidos,
  contatoEhVerificacaoAceite,
  estaNaCategoriaEspecialVerificacao,
} from "@/lib/crm/verificacoesAceite";
import { isOportunidadeAtiva } from "@/lib/crm/oportunidades";
import { proximaAcaoNegocio, isNegocioAtivo } from "@/lib/crm/negocios";
import {
  agruparHistoricoPorContato,
  calcularFunilCompleto,
  calcularTempoPorEtapa,
  calcularCicloComercialMedio,
  calcularHistoricoPorPeriodo,
  calcularContatosAbordados,
  calcularOrigemAcumuladaEtapa,
  contarEventosComerciais,
  calcularTaxaPercentual,
  EVENTOS_ABORDAGEM,
  EVENTOS_RESPOSTA,
  contatoAlcancouAbordagemBI,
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
  comSelectVerificacoesAceite,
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
  verificacoes_convite?: number | null;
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
type InteracaoRow = { contato_id: string; empresa_id: string | null; tipo: string; data: string };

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
    isRefetching: contatosRefetching,
    refetch: refetchContatos,
  } = useQuery({
    queryKey: ["indicadores-contatos"],
    queryFn: () =>
      fetchAllRows<ContatoIndicador>(
        "contatos",
        comSelectVerificacoesAceite(comSelectServicosProdutos(
          "id,nome,empresa_id,status,data_primeira_abordagem,proximo_followup,cargo,linkedin,linkedin_normalizado,email,telefone,area,senioridade,responsavel_id,fonte,created_at,perda_motivos",
        )),
      ),
  });

  const {
    data: oportunidades = [],
    isLoading: opsLoading,
    isError: opsError,
    isRefetching: opsRefetching,
    refetch: refetchOps,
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
    isRefetching: negociosRefetching,
    refetch: refetchNegocios,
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

  // Abordagens/Respostas (Seção 2 da auditoria) — best-effort como o histórico
  // de transições acima: `interacoes` já existe e já é 100% real/automática
  // (data do evento, nunca updated_at — ver registrarInteracao.ts), mas nunca
  // deve travar a página se a tabela/coluna não estiver disponível neste
  // ambiente.
  const { data: interacoes = [] } = useQuery({
    queryKey: ["indicadores-interacoes"],
    queryFn: async () => {
      try {
        return await fetchAllRows<InteracaoRow>("interacoes", "contato_id,empresa_id,tipo,data");
      } catch (error) {
        if (import.meta.env.DEV)
          console.warn(
            "[indicadores] interações indisponíveis (best-effort):",
            (error as Error).message,
          );
        return [] as InteracaoRow[];
      }
    },
  });

  const { data: empresasRevisao = [], isLoading: empresasRevisaoLoading } =
    useEmpresasParaRevisao();

  const isLoading = contatosLoading || opsLoading || negociosLoading;
  const isError = contatosError || opsError || negociosError;
  const isRefetching = contatosRefetching || opsRefetching || negociosRefetching;
  const refetchTudo = () => {
    refetchContatos();
    refetchOps();
    refetchNegocios();
  };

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
  const interacoesEscopo =
    visao === "empresa" && empresaSelecionada
      ? interacoes.filter((i) => i.empresa_id === empresaSelecionada.id)
      : interacoes;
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
            <SelectTrigger className="w-48" aria-label="Filtrar por período">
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
              <SelectTrigger className="w-56" aria-label="Selecionar empresa">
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
          Erro ao carregar indicadores.{" "}
          <button
            type="button"
            disabled={isRefetching}
            onClick={() => refetchTudo()}
            className="underline hover:no-underline disabled:opacity-50"
          >
            {isRefetching ? "Tentando…" : "Tentar novamente"}
          </button>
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
          interacoes={interacoesEscopo}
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
          historico={historicoEscopo}
          responsaveis={responsaveis}
        />
      )}

      {aba === "qualidade" && (
        <AbaQualidadeDados
          contatos={contatos}
          contatosLoading={contatosLoading}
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
  interacoes,
  desde,
  ate,
  periodoLabel,
  contextoLabel,
}: {
  contatos: ContatoIndicador[];
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
  historico: HistoricoRow[];
  interacoes: InteracaoRow[];
  desde: Date;
  ate: Date;
  periodoLabel: string;
  contextoLabel: string;
}) {
  const oportunidadesAbertas = useMemo(
    () => oportunidades.filter((o) => isOportunidadeAtiva(o.etapa)).length,
    [oportunidades],
  );
  const negociosAndamento = useMemo(
    () => negocios.filter((n) => isNegocioAtivo(n.status)).length,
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

  // Sequências construídas do histórico COMPLETO (nunca pré-filtrado por
  // período — auditoria de 2026-08-13: filtrar as transições antes de montar
  // a sequência fragmenta a trajetória real do contato, perdendo a entrada ou
  // a saída de uma etapa sempre que uma delas cai fora do período). O status
  // VIVO de `contatos` sobrescreve o status inferido só do histórico (ver
  // agruparHistoricoPorContato) — cobre o caso de uma transição não
  // registrada (ver relatório da auditoria, Seção "Integridade histórica").
  const statusAtualReal = useMemo(
    () => new Map(contatos.map((c) => [c.id, c.status])),
    [contatos],
  );
  const sequencias = useMemo(
    () => agruparHistoricoPorContato(historico, statusAtualReal),
    [historico, statusAtualReal],
  );
  const sequenciasPorContato = useMemo(
    () => new Map(sequencias.map((s) => [s.contatoId, s])),
    [sequencias],
  );
  // "Contatos abordados" (Controle BI, regra de 2026-08-13): chegou a "Em
  // nutrição" ou etapa posterior. O evento temporal relevante é a PRIMEIRA
  // transição real para lá — nunca `created_at` do contato (um contato
  // cadastrado há meses que só entrou em nutrição nos últimos 30 dias CONTA
  // nos últimos 30 dias). `semDataConhecida` nunca é somado ao KPI — contatos
  // sem histórico que permita saber a data ficam de fora do número do
  // período (nunca inventamos a data), mas aparecem no aviso abaixo, nunca
  // desaparecem em silêncio.
  const abordagem = useMemo(
    () => calcularContatosAbordados(contatos, sequenciasPorContato, desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  // Taxa geral: DECOUPLED do KPI acima de propósito — mistura-se sempre a
  // mesma dimensão temporal nos dois lados de uma taxa (Seção 2 da auditoria:
  // "percentuais não podem ser calculados sobre populações incompatíveis").
  // `oportunidades.length` é uma contagem TOTAL, sem filtro de período (a
  // tabela `oportunidades` não tem uma data de criação neste select) — por
  // isso o denominador também precisa ser o total histórico de abordados
  // (`abordagem.totalSnapshot`), nunca o recorte do período (`abordagem.noPeriodo`).
  // Ambos os lados desta taxa são, deliberadamente, "desde sempre".
  const taxaConversaoGeral =
    abordagem.totalSnapshot > 0 ? (oportunidades.length / abordagem.totalSnapshot) * 100 : 0;

  // Abordagens/Respostas (Seção 2 da auditoria) — Nível A puro: evento e
  // timestamp já são 100% reais, direto de `interacoes.data` (nunca
  // `updated_at`). Conta OCORRÊNCIAS (atividade), não contatos únicos — ver
  // contarEventosComerciais em indicadores.ts.
  const periodoFiltroInteracoes = useMemo(() => ({ desde, ate }), [desde, ate]);
  const abordagensRealizadas = useMemo(
    () => contarEventosComerciais(interacoes, EVENTOS_ABORDAGEM, periodoFiltroInteracoes),
    [interacoes, periodoFiltroInteracoes],
  );
  const respostasRecebidas = useMemo(
    () => contarEventosComerciais(interacoes, EVENTOS_RESPOSTA, periodoFiltroInteracoes),
    [interacoes, periodoFiltroInteracoes],
  );
  const taxaResposta = calcularTaxaPercentual(respostasRecebidas, abordagensRealizadas);

  const temHistorico = historico.length > 0;
  // Evolução comercial — ÚNICA série da Visão Geral: contatos que entraram em
  // estágio avançado do funil (STATUS_EM_CONVERSA — a mesma régua estrita do card
  // "Em conversa" do Dashboard) por dia, no período. Substitui os 3 cards de
  // "Histórico por período" que existiam antes (Reunião realizada/Apresentação
  // enviada/Oportunidade criada) — os dois primeiros mediam status LEGADOS sem
  // nenhuma transição nova possível sob a régua vigente. `calcularHistoricoPorPeriodo`
  // já filtra pelo período internamente — nunca passar um histórico pré-filtrado
  // aqui (faria o mesmo filtro duas vezes, sem ganho e com risco de divergir).
  const evolucao = useMemo(
    () =>
      calcularHistoricoPorPeriodo(
        historico,
        [...STATUS_EM_CONVERSA],
        desde,
        ate,
      ),
    [historico, desde, ate],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Visão geral {contextoLabel} · {periodoLabel}
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
          <Kpi
            label="Contatos abordados"
            value={abordagem.noPeriodo}
            hint="Entraram em nutrição ou etapa posterior no período"
          />
          <Kpi label="Oportunidades abertas" value={oportunidadesAbertas} tone="accent" />
          <Kpi label="Negócios em andamento" value={negociosAndamento} tone="accent" />
          <Kpi label="Oportunidades ganhas" value={oportunidadesGanhas} tone="success" />
          <Kpi label="Negócios ganhos" value={negociosGanhos} tone="success" />
          <Kpi
            label="Taxa geral de conversão"
            value={`${taxaConversaoGeral.toFixed(1)}%`}
            hint="Sobre o total histórico de abordados, não só o período"
          />
        </div>
        {abordagem.semDataConhecida > 0 && (
          <p className="text-xs text-muted-foreground mt-2">
            + {abordagem.semDataConhecida} contato(s) já abordado(s) sem histórico suficiente para
            saber quando — não entram no número acima (nunca inventamos a data).
          </p>
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Abordagem e relacionamento — atividade real de interações {periodoLabel}
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          <Kpi
            label="Abordagens realizadas"
            value={abordagensRealizadas}
            hint="Ocorrências registradas em Interações, nunca contatos únicos"
          />
          <Kpi label="Respostas recebidas" value={respostasRecebidas} />
          <Kpi
            label="Taxa de resposta"
            value={taxaResposta !== null ? `${taxaResposta.toFixed(1)}%` : "—"}
            hint="Razão de eventos no período, não conversão por contato"
          />
        </div>
        {interacoes.length === 0 && (
          <p className="text-xs text-muted-foreground mt-2">
            Nenhuma interação registrada ainda — estes KPIs ficam automaticamente corretos conforme
            Convite/Apresentação/Resposta passam a ser registrados em Interações (nunca dependem de
            atualização manual).
          </p>
        )}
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

  // Sequências do histórico COMPLETO (nunca pré-filtrado por período — ver
  // justificativa em AbaVisaoGeral). Status vivo sobrescreve o inferido só do
  // histórico. O filtro de período entra DENTRO de cada cálculo (cohort por
  // data de ENTRADA na etapa — auditoria de 2026-08-13), nunca cortando o
  // histórico por fora: só assim "entrou dentro do período, saiu fora dele"
  // continua contando como conversão real, e "entrou antes do período" não
  // aparece como se fosse origem deste período.
  const temHistorico = historico.length > 0;
  const statusAtualReal = useMemo(
    () => new Map(contatos.map((c) => [c.id, c.status])),
    [contatos],
  );
  const sequencias = useMemo(
    () => agruparHistoricoPorContato(historico, statusAtualReal),
    [historico, statusAtualReal],
  );
  const periodoFiltro = useMemo(() => ({ desde, ate }), [desde, ate]);
  const funil = useMemo(
    () => calcularFunilCompleto(sequencias, PARES_FUNIL_CONTATO, periodoFiltro),
    [sequencias, periodoFiltro],
  );
  const tempos = useMemo(
    () => calcularTempoPorEtapa(sequencias, periodoFiltro),
    [sequencias, periodoFiltro],
  );
  const ciclo = useMemo(
    () => calcularCicloComercialMedio(sequencias, periodoFiltro),
    [sequencias, periodoFiltro],
  );

  // Estoque acumulado por etapa (Nível A/B + inferência Nível C — nunca uma
  // data inventada, ver ESTAGIOS_GARANTIDOS em indicadores.ts) — SEMPRE
  // snapshot global, nunca filtrado por período: responde "quantos já
  // alcançaram esta etapa alguma vez", nunca "quantos entraram no período"
  // (isso já é `origem`/coorte, na tabela do funil abaixo). Reconstrói o gap
  // descrito na Seção 18 da auditoria (contatos comprovadamente avançados
  // sem uma linha de histórico específica da transição).
  const sequenciasPorContato = useMemo(
    () => new Map(sequencias.map((s) => [s.contatoId, s])),
    [sequencias],
  );
  const acumuladoPorEtapa = useMemo(() => {
    const etapas = new Set<string>();
    PARES_FUNIL_CONTATO.forEach(([de, para]) => {
      etapas.add(de);
      etapas.add(para);
    });
    return new Map(
      Array.from(etapas).map((etapa) => [
        etapa,
        calcularOrigemAcumuladaEtapa(contatos, sequenciasPorContato, etapa),
      ]),
    );
  }, [contatos, sequenciasPorContato]);

  // Prospecção — cadência de aceite de convite (pré-conexão). Nunca soma com
  // follow-up comercial (Seção 6 da auditoria — ver verificacoesAceite.ts).
  const convitesAcumulados = acumuladoPorEtapa.get("Convite enviado")?.total ?? 0;
  const aceitesAcumulados = acumuladoPorEtapa.get("Conectado")?.total ?? 0;
  const taxaAceite = calcularTaxaPercentual(aceitesAcumulados, convitesAcumulados);
  // Só a família CONVITE ("Convite enviado"/"Não aceitou") — nunca
  // "Em agendamento"/"Apresentação enviada" aqui: essas são PÓS-conexão
  // (só existem depois de "Conectado"), logo são follow-up comercial, mesmo
  // reaproveitando o mesmo contador `verificacoes_convite` na persistência
  // (decisão de schema, nunca de categoria de negócio — ver
  // contatoEhVerificacaoAceite em verificacoesAceite.ts).
  const naCadenciaAceite = useMemo(
    () =>
      contatos.filter(
        (c) =>
          contatoEhVerificacaoAceite(c) &&
          !estaNaCategoriaEspecialVerificacao(c.verificacoes_convite ?? 0, c.status),
      ),
    [contatos],
  );
  const verificacoesAceiteVencidasFunil = useMemo(
    () => getVerificacoesAceiteVencidas(contatos),
    [contatos],
  );
  const verificacoesAceitePrevistas = Math.max(
    0,
    naCadenciaAceite.length - verificacoesAceiteVencidasFunil.length,
  );
  const verificacoesSemAceite = useMemo(
    () =>
      contatos.filter(
        (c) =>
          contatoEhVerificacaoAceite(c) &&
          estaNaCategoriaEspecialVerificacao(c.verificacoes_convite ?? 0, c.status),
      ).length,
    [contatos],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Prospecção — cadência de aceite de conexão (sempre estoque atual, nunca filtrado por
          período)
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
          <Kpi
            label="Convites enviados (acumulado)"
            value={convitesAcumulados}
            hint="Histórico real + inferência de checkpoint obrigatório"
          />
          <Kpi
            label="Aceites (acumulado)"
            value={aceitesAcumulados}
            hint="Chegaram a Conectado ou etapa posterior"
          />
          <Kpi label="Taxa de aceite" value={taxaAceite !== null ? `${taxaAceite.toFixed(1)}%` : "—"} />
          <Kpi label="Verificações previstas" value={verificacoesAceitePrevistas} />
          <Kpi
            label="Verificações vencidas"
            value={verificacoesAceiteVencidasFunil.length}
            tone={verificacoesAceiteVencidasFunil.length > 0 ? "destructive" : "default"}
          />
          <Kpi label="Verificações sem aceite" value={verificacoesSemAceite} />
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Cadência de aceite (pré-conexão) — nunca soma com follow-up comercial (relacionamento
          pós-conexão, aba Operação). "Acumulado" inclui contatos sem uma linha de histórico
          específica da transição cujo status atual comprova deterministicamente a passagem (nunca
          uma data inventada).
        </p>
      </section>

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
                    <th className="p-3">Origem (coorte do período)</th>
                    <th className="p-3">Convertidos</th>
                    <th className="p-3">Percentual</th>
                    <th className="p-3">Perdas</th>
                    <th className="p-3">Acumulado (estoque total)</th>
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
                      {/* Percentual de um denominador zero não é "0% de conversão" — é
                          "sem contato nesta etapa no período", nunca a mesma coisa
                          (Seção 14 da auditoria: 0 real vs. dado não calculável). */}
                      <td className="p-3">{f.origem > 0 ? `${f.percentual.toFixed(1)}%` : "—"}</td>
                      <td className="p-3">{f.perdas}</td>
                      {/* Nunca a mesma coisa que "Origem": aqui é ESTOQUE acumulado (quantos já
                          alcançaram `de` alguma vez, sem filtro de período), com a inferência
                          Nível C separada (ver Prospecção acima e ESTAGIOS_GARANTIDOS em
                          indicadores.ts). */}
                      <td className="p-3 text-muted-foreground">
                        {acumuladoPorEtapa.get(f.de)?.total ?? 0}
                        {(acumuladoPorEtapa.get(f.de)?.inferidoNivelC ?? 0) > 0 && (
                          <span className="text-xs">
                            {" "}
                            ({acumuladoPorEtapa.get(f.de)?.comprovado} com histórico + {" "}
                            {acumuladoPorEtapa.get(f.de)?.inferidoNivelC} inferido)
                          </span>
                        )}
                      </td>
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
        {/* `tempos` (não `temHistorico`) decide o estado vazio aqui: desde o
            alinhamento ao modelo comercial vigente, calcularTempoPorEtapa
            (indicadores.ts) filtra fora qualquer status fora da régua oficial
            atual (STATUS_ABORDAGEM_OFICIAIS) — um histórico que só tenha
            transições da régua ANTIGA (pré-reestruturação de 2026-08-08/11)
            teria `temHistorico=true` mas `tempos=[]`, o que renderizaria uma
            tabela com cabeçalho e nenhuma linha em vez do estado vazio real. */}
        {tempos.length > 0 ? (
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
                .filter((n) => isNegocioAtivo(n.status))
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
  // Verificação de aceite de conexão (prospecção/pré-relacionamento) NUNCA soma
  // com follow-up comercial (relacionamento pós-conexão) — regra de negócio
  // obrigatória (auditoria de BI, 2026-08-14): um atraso na cadência de aceite
  // é "verificação de aceite vencida", nunca "follow-up comercial vencido".
  const verificacoesAceiteVencidas = useMemo(() => getVerificacoesAceiteVencidas(contatos), [contatos]);
  const followupsComerciaisVencidos = useMemo(() => getFollowupsComerciaisVencidos(contatos), [contatos]);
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
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <Kpi
            label="Verificações de aceite vencidas"
            value={verificacoesAceiteVencidas.length}
            tone={verificacoesAceiteVencidas.length > 0 ? "destructive" : "default"}
          />
          <Kpi
            label="Follow-ups comerciais vencidos"
            value={followupsComerciaisVencidos.length}
            tone={followupsComerciaisVencidos.length > 0 ? "destructive" : "default"}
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
        <p className="text-xs text-muted-foreground mt-2">
          Verificação de aceite (prospecção/pré-conexão) e follow-up comercial (relacionamento
          pós-conexão) são cadências distintas — nunca somadas na mesma métrica.
        </p>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <ListaDrillDown
          titulo="Verificações de aceite vencidas"
          itens={verificacoesAceiteVencidas.map((c) => ({
            id: c.id,
            texto: `${c.nome} · ${c.status}${c.proximo_followup ? ` · vencia em ${formatDateBR(c.proximo_followup)}` : ""}`,
          }))}
          vazio="Nenhuma verificação de aceite vencida."
          to="/contatos"
        />
        <ListaDrillDown
          titulo="Follow-ups comerciais vencidos"
          itens={followupsComerciaisVencidos.map((c) => ({
            id: c.id,
            texto: `${c.nome} · ${c.status}${c.proximo_followup ? ` · vencia em ${formatDateBR(c.proximo_followup)}` : ""}`,
          }))}
          vazio="Nenhum follow-up comercial vencido."
          to="/contatos"
        />
      </div>
      <ListaDrillDown
        titulo="Oportunidades sem responsável"
        itens={oportunidadesSemResponsavel.map((o) => ({
          id: o.id,
          texto: `${o.etapa} · ${formatMoeda(o.valor_estimado ?? 0)}`,
        }))}
        vazio="Todas as oportunidades têm responsável."
        to="/oportunidades"
      />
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
  historico,
  responsaveis,
}: {
  contatos: ContatoIndicador[];
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
  historico: HistoricoRow[];
  responsaveis: Responsavel[];
}) {
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );
  // Mesma régua de "abordado" do Controle BI (indicadores.ts) — nunca
  // `isContatoIniciado` (mais ampla, "saiu de Não conectado") aqui: misturaria
  // "cadastrado"/"convite enviado" com "abordado" na mesma coluna (Seção 6 da
  // auditoria). Snapshot (sem filtro de período — esta aba não filtra por
  // período por desenho), mas ainda usa o histórico real para decidir
  // corretamente contatos "Perdido" que chegaram a ser abordados antes.
  const sequenciasPorContato = useMemo(() => {
    const statusAtualReal = new Map(contatos.map((c) => [c.id, c.status]));
    return new Map(
      agruparHistoricoPorContato(historico, statusAtualReal).map((s) => [s.contatoId, s]),
    );
  }, [historico, contatos]);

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
      if (contatoAlcancouAbordagemBI(c.status, sequenciasPorContato.get(c.id)?.eventos)) {
        linha.abordados++;
      }
      if (isEmConversa(c.status)) linha.emConversa++;
      if (c.status === "Perdido") linha.perdidos++;
      linhas.set(chave, linha);
    }
    return Array.from(linhas.values()).sort((a, b) => b.abordados - a.abordados);
  }, [contatos, respMap, sequenciasPorContato]);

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
  contatosLoading,
  empresas,
  empresasLoading,
}: {
  contatos: ContatoIndicador[];
  contatosLoading: boolean;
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
          {contatosLoading ? (
            <Kpi label="Contatos duplicados" value="…" />
          ) : (
            <Link to="/duplicados" className="block">
              <Kpi
                label="Contatos duplicados"
                value={resumoContatos.contatosEnvolvidos}
                tone={resumoContatos.contatosEnvolvidos > 0 ? "destructive" : "default"}
                clicavel
              />
            </Link>
          )}
          {contatosLoading ? (
            <Kpi label="Grupos de contatos" value="…" />
          ) : (
            <Link to="/duplicados" className="block">
              <Kpi label="Grupos de contatos" value={resumoContatos.grupos} clicavel />
            </Link>
          )}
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

      {!contatosLoading && resumoContatos.grupos > 0 && (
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
      description={`Esta seção depende do histórico real de mudança de status (não do status atual isolado), e ainda não existe NENHUMA transição registrada — nem em "${periodoLabel}", nem em qualquer período anterior. Os números aparecem aqui conforme o histórico for se acumulando.`}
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
