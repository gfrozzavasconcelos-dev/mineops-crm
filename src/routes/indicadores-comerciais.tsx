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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/EmptyState";
import { cn } from "@/lib/utils";
import { Building2, History, ShieldCheck } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABEL,
  isStatusAbordagemReconhecido,
  isConversaAtiva,
  type MotivoPerda,
} from "@/lib/crm/situacao";
import { explicarClassificacaoCargo } from "@/lib/crm/explicarClassificacaoCargo";
import {
  getVerificacoesAceiteVencidas,
  getFollowupsComerciaisVencidos,
  contatoEhVerificacaoAceite,
  estaNaCategoriaEspecialVerificacao,
  medianaDiasUteisAtraso,
  getPendenciasCriticas,
} from "@/lib/crm/verificacoesAceite";
import { contatoAtivoSemProximaAcao } from "@/lib/crm/atividades";
import { isOportunidadeAtiva } from "@/lib/crm/oportunidades";
import { proximaAcaoNegocio, isNegocioAtivo } from "@/lib/crm/negocios";
import {
  agruparHistoricoPorContato,
  calcularFunilCompleto,
  calcularFunilAcumulado,
  calcularOrigemAcumuladaEtapa,
  calcularEntradasEtapaNoPeriodo,
  calcularTaxaPercentual,
  calcularResolucoesCadencia,
  calcularMedianaAtrasoResolucaoCadencia,
  calcularEvolucaoResolucaoCadencia,
  contarPerdasPorMotivo,
  contarOportunidadesPerdidasUnicas,
  contarOportunidadesPerdidasPorMotivo,
  contarNegociosPerdidosUnicos,
  contarNegociosPerdidosPorMotivo,
  PARES_FUNIL_CONTATO,
  type TransicaoStatus,
} from "@/lib/crm/indicadores";
import {
  TIPOS_EVENTO_EXECUCAO_CADENCIA,
  TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA,
  TIPO_EVENTO_FOLLOWUP_REAGENDADO,
  classificarPontualidadeExecucao,
  calcularInicioHistoricoConfiavel,
} from "@/lib/crm/execucaoCadencia";
import {
  detectarDuplicados,
  resumirDuplicadosPorNivel,
  type ContatoDuplicavel,
} from "@/lib/crm/duplicados";
import {
  detectarDuplicadosEmpresas,
  resumirDuplicadosEmpresasPorNivel,
} from "@/lib/crm/duplicadosEmpresas";
import { useEmpresasParaRevisao } from "@/hooks/useEmpresasParaRevisao";
import {
  comSelectPrazoOportunidades,
  comSelectPrazoNegocios,
  comSelectVerificacoesAceite,
  PRAZO_OPORTUNIDADES_DISPONIVEL,
} from "@/lib/crm/schemaFlags";
import { formatMoeda } from "@/lib/crm/format";

type Periodo = "7" | "30" | "90" | "ano" | "personalizado" | "todo";
type Visao = "geral" | "empresa";
// "Visão geral"/"Desempenho" removidas (pedido explícito de 2026-08-22): a
// primeira duplicava, em resumo, o que já existe em detalhe em Funil &
// Conversão; a segunda tinha só 3 dimensões reais (responsável, serviço,
// motivo de perda) — a única realmente usada (motivo de perda) migrou para
// Funil & Conversão junto dos outros números de perda, as outras duas
// (responsável, serviço) foram removidas junto com a aba.
type Aba = "funil" | "operacao" | "qualidade";
const PERIODOS: Periodo[] = ["7", "30", "90", "ano", "personalizado", "todo"];
const ABAS: Aba[] = ["funil", "operacao", "qualidade"];
const ABA_LABEL: Record<Aba, string> = {
  funil: "Funil & Conversão",
  operacao: "Qualidade da Operação",
  qualidade: "Qualidade dos dados",
};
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
  // Qualidade da Operação/Qualidade dos dados — nenhum é usado em Funil & Conversão.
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
  verificacoes_convite?: number | null;
};
type OportunidadeIndicador = {
  id: string;
  empresa_id: string | null;
  etapa: string;
  valor_estimado: number | null;
  responsavel_id: string | null;
  perda_motivos: string[] | null;
  proximo_followup: string | null;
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
type HistoricoRow = TransicaoStatus & { empresa_id: string | null };
type ExecucaoCadenciaRow = {
  id: string;
  contato_id: string;
  empresa_id: string | null;
  tipo: string;
  data: string;
  prazo_anterior: string | null;
};

/** 2000-01-01: bem antes de qualquer dado real do CRM — limite inferior de "Todo o período", nunca uma data mágica tipo epoch (1970) que confundiria com "sem data". */
const INICIO_TODO_O_PERIODO = new Date(2000, 0, 1);

function resolverPeriodo(
  periodo: Periodo,
  desdeParam?: string,
  ateParam?: string,
): { desde: Date; ate: Date; label: string } {
  const ate = ateParam ? new Date(ateParam) : new Date();
  if (periodo === "todo") {
    return { desde: INICIO_TODO_O_PERIODO, ate, label: "Todo o período" };
  }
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
  const aba = search.aba ?? "funil";
  // Default "Todo o período" (2026-08-22, pedido explícito) — abrir a página
  // já filtrada nos últimos 30 dias escondia a maior parte da base por
  // padrão; quem quiser um recorte menor escolhe explicitamente no seletor.
  const periodo = search.periodo ?? "todo";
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
        comSelectVerificacoesAceite(
          "id,nome,empresa_id,status,data_primeira_abordagem,proximo_followup,cargo,linkedin,linkedin_normalizado,email,telefone,area,senioridade,responsavel_id,fonte,created_at,perda_motivos",
        ),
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
      // `proximo_followup` via comSelectPrazoOportunidades — mesmo padrão de
      // proteção de schema de `comSelectPrazoNegocios` abaixo, nunca a coluna
      // hardcoded direto na string (PRAZO_OPORTUNIDADES_DISPONIVEL já é `true`
      // hoje, mas a proteção evita quebrar o SELECT se algum dia voltar a `false`).
      fetchAllRows<OportunidadeIndicador>(
        "oportunidades",
        comSelectPrazoOportunidades(
          "id,empresa_id,etapa,valor_estimado,responsavel_id,perda_motivos",
        ),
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
    // de colunas extras (perda_motivos/proxima_acao/prioridade) para Qualidade da
    // Operação/Qualidade dos dados. "negocios-min" (empresas/index.tsx) continua com
    // o select mínimo original — duas chaves diferentes evitam a corrida onde a página que monta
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

  // GAP corrigido nesta auditoria (P1 "erro real vira 'sem dados' em
  // silêncio"): o try/catch anterior aqui ENGOLIA qualquer falha de leitura
  // (RLS, rede, timeout) e devolvia `[]` — para o React Query isso é SUCESSO
  // com resultado vazio, `isError` nunca fica `true`, e o log só existia em
  // DEV (produção ficava muda). Removido: a query agora deixa o erro
  // propagar de verdade, como toda outra query desta página — `historicoErro`
  // abaixo mostra estado de erro explícito (nunca "0%"/"sem dados" como se a
  // consulta tivesse funcionado), com retry, no bloco que realmente depende
  // desse dado (Funil & Conversão) — mesmo padrão já usado pelo Dashboard
  // (historicoFalhou, src/routes/index.tsx).
  const {
    data: historico = [],
    isError: historicoError,
    isRefetching: historicoRefetching,
    refetch: refetchHistorico,
  } = useQuery({
    queryKey: ["indicadores-historico"],
    queryFn: () =>
      fetchAllRows<HistoricoRow>(
        "historico_transicoes_status",
        "contato_id,empresa_id,status_anterior,status_novo,data_transicao",
        (q) => q.order("data_transicao", { ascending: true }),
      ),
  });

  // Disciplina operacional (fechamento de 2026-08-25) — execuções REAIS de
  // cadência (verificação de aceite/reagendamento), registradas a partir
  // dessa data em `interacoes` (ver execucaoCadencia.ts). Mesma correção do
  // histórico acima — nunca mais engole erro de leitura como "sem dados".
  const {
    data: execucoesCadencia = [],
    isError: execucoesCadenciaError,
    isRefetching: execucoesCadenciaRefetching,
    refetch: refetchExecucoesCadencia,
  } = useQuery({
    queryKey: ["indicadores-execucoes-cadencia"],
    queryFn: () =>
      fetchAllRows<ExecucaoCadenciaRow>(
        "interacoes",
        "id,contato_id,empresa_id,tipo,data,prazo_anterior",
        (q) => q.in("tipo", [...TIPOS_EVENTO_EXECUCAO_CADENCIA]).order("data", { ascending: true }),
      ),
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
  const execucoesCadenciaEscopo =
    visao === "empresa" && empresaSelecionada
      ? execucoesCadencia.filter((e) => e.empresa_id === empresaSelecionada.id)
      : execucoesCadencia;
  const contextoLabel =
    visao === "empresa" && empresaSelecionada ? `em ${empresaSelecionada.nome}` : "em todo o CRM";

  const bloqueadoPorEmpresa = visao === "empresa" && !empresaSelecionada && aba !== "qualidade";

  return (
    <PageShell>
      <PageHeader
        title="Indicadores Comerciais"
        description="BI comercial do SIMUL8 — funil de conversão, qualidade da operação e qualidade dos dados."
      />

      <Tabs
        value={aba}
        onValueChange={(v) => setFiltro({ aba: v === "funil" ? undefined : (v as Aba) })}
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
              <SelectItem value="todo">Todo o período</SelectItem>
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
          Esta aba sempre mostra a base inteira — o período e a empresa selecionados acima não
          afetam estes números.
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

      {!isLoading && !isError && !bloqueadoPorEmpresa && aba === "funil" && (
        <>
          {historicoError ? (
            <div className="text-destructive text-sm px-3 py-2 rounded-md bg-destructive/10 border border-destructive/30 mb-3 flex items-center gap-2">
              <span className="flex-1">
                Não foi possível carregar o histórico de transições — o funil de conversão depende
                dele. Nunca mostrado como "sem dados"/0%: os números desta aba ficam indisponíveis
                até a consulta funcionar de novo.
              </span>
              <button
                type="button"
                disabled={historicoRefetching}
                onClick={() => refetchHistorico()}
                className="underline hover:no-underline disabled:opacity-50 shrink-0"
              >
                {historicoRefetching ? "Tentando…" : "Tentar novamente"}
              </button>
            </div>
          ) : (
            <AbaFunilConversao
              contatos={contatosEscopo}
              oportunidades={oportunidadesEscopo}
              negocios={negociosEscopo}
              historico={historicoEscopo}
              desde={desde}
              ate={ate}
              periodoLabel={periodoLabel}
              contextoLabel={contextoLabel}
              empresaId={search.empresaId}
              todoOPeriodo={periodo === "todo"}
            />
          )}
        </>
      )}

      {!isLoading && !isError && !bloqueadoPorEmpresa && aba === "operacao" && (
        <>
          {historicoError || execucoesCadenciaError ? (
            <div className="text-destructive text-sm px-3 py-2 rounded-md bg-destructive/10 border border-destructive/30 mb-3 flex items-center gap-2">
              <span className="flex-1">
                Não foi possível carregar{" "}
                {[
                  historicoError && "o histórico de transições",
                  execucoesCadenciaError && "a execução de cadência",
                ]
                  .filter(Boolean)
                  .join(" nem ")}{" "}
                — a Qualidade da Operação depende desses dados. Nunca mostrado como "sem dados"/0%:
                os números desta aba ficam indisponíveis até a consulta funcionar de novo.
              </span>
              <button
                type="button"
                disabled={historicoRefetching || execucoesCadenciaRefetching}
                onClick={() => {
                  if (historicoError) refetchHistorico();
                  if (execucoesCadenciaError) refetchExecucoesCadencia();
                }}
                className="underline hover:no-underline disabled:opacity-50 shrink-0"
              >
                {historicoRefetching || execucoesCadenciaRefetching
                  ? "Tentando…"
                  : "Tentar novamente"}
              </button>
            </div>
          ) : (
            <AbaOperacao
              contatos={contatosEscopo}
              historico={historicoEscopo}
              execucoesCadencia={execucoesCadenciaEscopo}
              empresas={empresas}
              empresaId={search.empresaId}
              desde={desde}
              ate={ate}
              periodoLabel={periodoLabel}
            />
          )}
        </>
      )}

      {aba === "qualidade" && (
        <AbaQualidadeDados
          contatos={contatos}
          contatosLoading={contatosLoading}
          empresas={empresasRevisao}
          empresasLoading={empresasRevisaoLoading}
          oportunidades={oportunidades}
          oportunidadesLoading={opsLoading}
          negocios={negocios}
          negociosLoading={negociosLoading}
        />
      )}
    </PageShell>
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
  empresaId,
  todoOPeriodo,
}: {
  contatos: ContatoIndicador[];
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
  historico: HistoricoRow[];
  desde: Date;
  ate: Date;
  periodoLabel: string;
  contextoLabel: string;
  /** "Por empresa" no seletor do topo — repassado aos drill-downs de "Convites enviados"/"Aceites" para abrirem já no mesmo escopo. */
  empresaId?: string;
  /** "Todo o período" selecionado — troca "Origem"/"Convertidos" da tabela do funil para o mesmo estoque acumulado (comprovado + inferido) da coluna "Acumulado", em vez da coorte datada (ver calcularFunilAcumulado). */
  todoOPeriodo: boolean;
}) {
  // Sequências do histórico COMPLETO (nunca pré-filtrado por período). Status
  // vivo sobrescreve o inferido só do histórico. O filtro de período entra DENTRO
  // de cada cálculo (cohort por
  // data de ENTRADA na etapa — auditoria de 2026-08-13), nunca cortando o
  // histórico por fora: só assim "entrou dentro do período, saiu fora dele"
  // continua contando como conversão real, e "entrou antes do período" não
  // aparece como se fosse origem deste período.
  const temHistorico = historico.length > 0;
  const statusAtualReal = useMemo(() => new Map(contatos.map((c) => [c.id, c.status])), [contatos]);
  const sequencias = useMemo(
    () => agruparHistoricoPorContato(historico, statusAtualReal),
    [historico, statusAtualReal],
  );
  const sequenciasPorContato = useMemo(
    () => new Map(sequencias.map((s) => [s.contatoId, s])),
    [sequencias],
  );
  // "Em agendamento"/"Em proposta"/"Contatos perdidos" (achado real de
  // 2026-08-20): o cabeçalho da seção já dizia "· {periodoLabel}", mas os 3
  // cards contavam sempre o ESTOQUE ATUAL (status vivo), ignorando
  // `desde`/`ate` por completo — o filtro de período nunca chegava até eles.
  // Corrigido para a mesma régua DATADA de `calcularContatosAbordados`
  // (Visão Geral): só conta no período quem tem PASSAGEM REAL comprovada por
  // aquela etapa dentro de [desde, ate] — `semDataConhecida` nunca some em
  // silêncio (aviso abaixo da grade).
  const emNutricaoPeriodo = useMemo(
    () => calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Em nutrição", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  const emAgendamentoPeriodo = useMemo(
    () =>
      calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Em agendamento", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  const emPropostaPeriodo = useMemo(
    () => calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Em proposta", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  const perdidosPeriodo = useMemo(
    () => calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Perdido", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  // "Oportunidades perdidas"/"Negócios perdidos" continuam ESTOQUE ATUAL,
  // nunca filtrado por período: `oportunidades`/`negocios` não têm uma
  // coluna de DATA da perda (só `updated_at`, que muda por qualquer edição,
  // não seria uma data confiável do evento) — sem uma linha de histórico
  // própria para essas 2 tabelas (como `historico_transicoes_status` tem
  // para contatos), não há como saber QUANDO a perda aconteceu sem inventar
  // a data. Rótulo do card deixa isso explícito (nunca finge respeitar o
  // período selecionado).
  const oportunidadesPerdidas = useMemo(
    () => contarOportunidadesPerdidasUnicas(oportunidades),
    [oportunidades],
  );
  const negociosPerdidos = useMemo(() => contarNegociosPerdidosUnicos(negocios), [negocios]);
  // Motivos de perda (movidos da extinta aba "Desempenho", 2026-08-22, pedido
  // explícito) — por entidade, NUNCA somados entre si (contato/oportunidade/
  // negócio são populações distintas, mesmo princípio das 3 contagens de
  // perda acima). Sempre estoque atual, nunca filtrado por período — mesma
  // razão de oportunidadesPerdidas/negociosPerdidos acima.
  const perdasContatos = useMemo(() => contarPerdasPorMotivo(contatos), [contatos]);
  const perdasOportunidades = useMemo(
    () => contarOportunidadesPerdidasPorMotivo(oportunidades),
    [oportunidades],
  );
  const perdasNegocios = useMemo(() => contarNegociosPerdidosPorMotivo(negocios), [negocios]);

  const periodoFiltro = useMemo(() => ({ desde, ate }), [desde, ate]);
  const funil = useMemo(
    () =>
      todoOPeriodo
        ? calcularFunilAcumulado(contatos, sequencias, sequenciasPorContato, PARES_FUNIL_CONTATO)
        : calcularFunilCompleto(sequencias, PARES_FUNIL_CONTATO, periodoFiltro),
    [todoOPeriodo, contatos, sequencias, sequenciasPorContato, periodoFiltro],
  );
  // Estoque acumulado por etapa (Nível A/B + inferência Nível C — nunca uma
  // data inventada, ver ESTAGIOS_GARANTIDOS em indicadores.ts) — SEMPRE
  // snapshot global, nunca filtrado por período: responde "quantos já
  // alcançaram esta etapa alguma vez", nunca "quantos entraram no período"
  // (isso já é `origem`/coorte, na tabela do funil abaixo). Reconstrói o gap
  // descrito na Seção 18 da auditoria (contatos comprovadamente avançados
  // sem uma linha de histórico específica da transição).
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
          Prospecção — cadência de aceite de conexão
        </h2>
        <KpiRow cols="grid-cols-2 md:grid-cols-4">
          <Link to="/prospeccao-convites" search={{ empresaId }} className="block">
            <Kpi
              label="Convites enviados"
              value={convitesAcumulados}
              hint="Conta também quem foi perdido depois de receber o convite"
              clicavel
            />
          </Link>
          <Link to="/prospeccao-aceites" search={{ empresaId }} className="block">
            <Kpi
              label="Aceites"
              value={aceitesAcumulados}
              hint="Contatos que aceitaram a conexão, mesmo os perdidos depois disso"
              clicavel
            />
          </Link>
          <Kpi
            label="Taxa de aceite"
            value={taxaAceite !== null ? `${taxaAceite.toFixed(1)}%` : "—"}
          />
          <Kpi label="Verificações sem aceite" value={verificacoesSemAceite} />
        </KpiRow>
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none hover:text-foreground">
            Como essa cadência é contada?
          </summary>
          <div className="mt-1.5 space-y-1.5">
            <p>Mostra quantos contatos já receberam um convite de conexão e quantos aceitaram.</p>
            <p>
              Um contato é contado assim que passa por essa etapa — mesmo que hoje já esteja mais
              adiante no funil ou tenha sido perdido depois.
            </p>
            <p>
              <strong className="text-foreground">Importante:</strong> este é o total acumulado do
              CRM inteiro, então não muda quando você altera o período. Também é uma cadência
              separada do follow-up comercial (que aparece na aba Qualidade da Operação) — os dois
              nunca são somados.
            </p>
          </div>
        </details>
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Estágio do funil {contextoLabel} · {periodoLabel}
        </h2>
        <KpiRow cols="grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
          <Link
            to="/estagio-funil"
            search={
              todoOPeriodo
                ? { etapa: "Em nutrição", empresaId }
                : {
                    etapa: "Em nutrição",
                    desde: desde.toISOString(),
                    ate: ate.toISOString(),
                    empresaId,
                  }
            }
            className="block"
          >
            <Kpi
              label="Em nutrição"
              value={todoOPeriodo ? emNutricaoPeriodo.totalSnapshot : emNutricaoPeriodo.noPeriodo}
              tone="accent"
              hint={
                todoOPeriodo
                  ? "Contatos que já chegaram a esta etapa, mesmo sem uma data exata registrada"
                  : "Contatos que chegaram a esta etapa dentro do período selecionado"
              }
              clicavel
            />
          </Link>
          <Link
            to="/estagio-funil"
            search={
              todoOPeriodo
                ? { etapa: "Em agendamento", empresaId }
                : {
                    etapa: "Em agendamento",
                    desde: desde.toISOString(),
                    ate: ate.toISOString(),
                    empresaId,
                  }
            }
            className="block"
          >
            <Kpi
              label="Em agendamento"
              value={
                todoOPeriodo ? emAgendamentoPeriodo.totalSnapshot : emAgendamentoPeriodo.noPeriodo
              }
              tone="accent"
              hint={
                todoOPeriodo
                  ? "Contatos que já chegaram a esta etapa, mesmo sem uma data exata registrada"
                  : "Contatos que chegaram a esta etapa dentro do período selecionado"
              }
              clicavel
            />
          </Link>
          <Link
            to="/estagio-funil"
            search={
              todoOPeriodo
                ? { etapa: "Em proposta", empresaId }
                : {
                    etapa: "Em proposta",
                    desde: desde.toISOString(),
                    ate: ate.toISOString(),
                    empresaId,
                  }
            }
            className="block"
          >
            <Kpi
              label="Em proposta"
              value={todoOPeriodo ? emPropostaPeriodo.totalSnapshot : emPropostaPeriodo.noPeriodo}
              tone="accent"
              hint={
                todoOPeriodo
                  ? "Contatos que já chegaram a esta etapa, mesmo sem uma data exata registrada"
                  : "Contatos que chegaram a esta etapa dentro do período selecionado"
              }
              clicavel
            />
          </Link>
          <Link
            to="/estagio-funil"
            search={
              todoOPeriodo
                ? { etapa: "Perdido", empresaId }
                : {
                    etapa: "Perdido",
                    desde: desde.toISOString(),
                    ate: ate.toISOString(),
                    empresaId,
                  }
            }
            className="block"
          >
            <Kpi
              label="Contatos perdidos"
              value={todoOPeriodo ? perdidosPeriodo.totalSnapshot : perdidosPeriodo.noPeriodo}
              tone={
                (todoOPeriodo ? perdidosPeriodo.totalSnapshot : perdidosPeriodo.noPeriodo) > 0
                  ? "destructive"
                  : "default"
              }
              hint={
                todoOPeriodo
                  ? "Contatos com status 'Perdido' hoje, mesmo sem uma data exata da perda"
                  : "Contatos perdidos dentro do período selecionado"
              }
              clicavel
            />
          </Link>
          <a href="#motivos-perda" className="block">
            <Kpi
              label="Oportunidades perdidas"
              value={oportunidadesPerdidas}
              tone={oportunidadesPerdidas > 0 ? "destructive" : "default"}
              hint="Não muda com o período: este dado não tem uma data de perda registrada"
              clicavel
            />
          </a>
          <a href="#motivos-perda" className="block">
            <Kpi
              label="Negócios perdidos"
              value={negociosPerdidos}
              tone={negociosPerdidos > 0 ? "destructive" : "default"}
              hint="Não muda com o período: este dado não tem uma data de perda registrada"
              clicavel
            />
          </a>
        </KpiRow>
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none hover:text-foreground">
            Como essas contagens são feitas?
          </summary>
          <div className="mt-1.5 space-y-1.5">
            <p>
              Contato, oportunidade e negócio perdidos são contados separadamente — e nunca devem
              ser somados.
            </p>
            <p>
              Cada card abre a lista exata por trás do número. Em "Em nutrição", "Em agendamento",
              "Em proposta" e "Contatos perdidos": com "Todo o período" a lista traz todos os que já
              chegaram lá, mesmo sem uma data exata; com um período específico, só quem chegou
              dentro dele. Para o histórico completo de perdidos, com filtros de motivo, responsável
              e follow-up, use a página /perdidos.
            </p>
            <p>
              <strong className="text-foreground">Importante:</strong> "Oportunidades perdidas" e
              "Negócios perdidos" funcionam diferente — essas duas tabelas não guardam a data em que
              a perda aconteceu, então os números sempre mostram o total atual, mesmo quando você
              muda o período.
            </p>
          </div>
        </details>
        {!todoOPeriodo &&
          (emNutricaoPeriodo.semDataConhecida > 0 ||
            emAgendamentoPeriodo.semDataConhecida > 0 ||
            emPropostaPeriodo.semDataConhecida > 0 ||
            perdidosPeriodo.semDataConhecida > 0) && (
            <p className="text-xs text-muted-foreground mt-1">
              + {emNutricaoPeriodo.semDataConhecida} em "Em nutrição",{" "}
              {emAgendamentoPeriodo.semDataConhecida} em "Em agendamento",{" "}
              {emPropostaPeriodo.semDataConhecida} em "Em proposta" e{" "}
              {perdidosPeriodo.semDataConhecida} em "Perdido" que já chegaram à etapa, mas sem uma
              data exata de quando isso aconteceu — por isso não entram nesta contagem por período
              (em "Todo o período" eles aparecem normalmente).
            </p>
          )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Funil de etapas da cadência comercial
        </h2>
        {todoOPeriodo && (
          <p className="text-xs text-muted-foreground mb-2">
            Com "Todo o período" selecionado, as colunas "Origem" e "Convertidos" mostram o mesmo
            total acumulado da coluna "Acumulado" — não uma coorte de um período específico. Por
            isso "Convertidos" sempre é igual ao "Acumulado" da etapa seguinte.
          </p>
        )}
        {temHistorico ? (
          <Card>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="p-3">Etapa</th>
                    <th className="p-3">
                      {todoOPeriodo ? "Origem (estoque total)" : "Origem (coorte do período)"}
                    </th>
                    <th className="p-3">Convertidos</th>
                    <th className="p-3">Percentual</th>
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
                      {/* Nunca a mesma coisa que "Origem" quando há um período real (coorte
                          datada); em "Todo o período" as duas colunas convergem de propósito
                          (mesma régua de estoque — ver calcularFunilAcumulado em indicadores.ts). */}
                      <td className="p-3 text-muted-foreground">
                        {acumuladoPorEtapa.get(f.de)?.total ?? 0}
                        {(acumuladoPorEtapa.get(f.de)?.inferidoNivelC ?? 0) > 0 && (
                          <span
                            className="text-xs"
                            title="Com histórico: existe um registro real da passagem por esta etapa. Inferido: não há esse registro, mas o status atual do contato garante que ele passou por aqui."
                          >
                            {" "}
                            ({acumuladoPorEtapa.get(f.de)?.comprovado} com histórico +{" "}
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
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Valor em negócios</h2>
        <KpiRow cols="grid-cols-2 md:grid-cols-3">
          <Kpi
            label="Valor em aberto"
            value={formatMoeda(
              negocios
                .filter((n) => isNegocioAtivo(n.status))
                .reduce((s, n) => s + (n.valor_total ?? 0), 0),
            )}
            hint="Não muda com o período: soma todos os negócios ativos, não é filtrado pelo período selecionado"
          />
          <Kpi
            label="Valor ganho"
            value={formatMoeda(
              negocios
                .filter((n) => n.status === "Ganha")
                .reduce((s, n) => s + (n.valor_total ?? 0), 0),
            )}
            tone="success"
            hint="Não muda com o período: soma todos os negócios ganhos, não é filtrado pelo período selecionado"
          />
          <Kpi
            label="Valor perdido"
            value={formatMoeda(
              negocios
                .filter((n) => n.status === "Perdida")
                .reduce((s, n) => s + (n.valor_total ?? 0), 0),
            )}
            hint="Não muda com o período: soma todos os negócios perdidos, não é filtrado pelo período selecionado"
          />
        </KpiRow>
      </section>

      {/* Sempre renderiza (nunca condicionado a ter algum item) — os cards
          "Oportunidades perdidas"/"Negócios perdidos" acima apontam para esta
          âncora; se ela só existisse com dado, o clique no card zerado não
          levaria a lugar nenhum (link morto). CardMotivosPerda já mostra seu
          próprio estado vazio quando não há motivo registrado. */}
      <section id="motivos-perda">
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Motivos de perda — nunca somados entre entidades
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <CardMotivosPerda titulo="Contatos" porMotivo={perdasContatos} linkTo="/perdidos" />
          <CardMotivosPerda titulo="Oportunidades" porMotivo={perdasOportunidades} />
          <CardMotivosPerda titulo="Negócios" porMotivo={perdasNegocios} />
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// QUALIDADE DA OPERAÇÃO — reformulada em 2026-08-25 e CORRIGIDA no mesmo dia
// (2ª reavaliação): a versão anterior apresentava
// `calcularResolucoesCadencia` (transição de status vs. janela máxima da
// cadência) como se fosse "execução no prazo pelo responsável". Não é —
// `historico_transicoes_status` comprova QUANDO O STATUS MUDOU, nunca quando
// o responsável de fato verificou/executou uma ação (a próxima transição
// pode depender inteiramente do prospect responder, não de o responsável ter
// feito algo). Por isso este indicador foi rebaixado a SINAL SECUNDÁRIO
// ("Velocidade de progressão de etapa", abaixo) e nenhum texto da aba atribui
// pontualidade individual a partir dele.
//
// Para medir execução de verdade, este mesmo ciclo ativou um mecanismo NOVO
// e PROSPECTIVO: `reagendarContatoMut`/`registrarVerificacaoAceiteMut`
// (useAtividadesData.ts) e os handlers equivalentes da LinkedIn Profile
// Extension passaram a registrar, em `interacoes` (tipo
// "verificacao_aceite_executada"/"followup_reagendado", ver
// src/lib/crm/execucaoCadencia.ts), o instante REAL em que o responsável
// executou a ação, o prazo que valia antes (via encadeamento com o evento
// anterior do mesmo contato) e o novo prazo, quando houver. Esse histórico é
// novo a partir de 25/08/2026 — nenhum dado retroativo foi inventado. Um KPI
// de cumprimento por responsável só deve ser exibido quando esse histórico
// novo acumular volume suficiente (ver relatório da tarefa).
//
// Bloco "Velocidade de progressão de etapa" (abaixo) RESPEITA o período
// selecionado — mede o que progrediu nele. Os demais blocos (saúde
// operacional atual, estagnação) continuam estado ATUAL, ignorando o
// período — princípio inalterado desde a versão anterior.
//
// LIMITAÇÃO que continua real (ver calcularResolucoesCadencia): a métrica
// mede velocidade de progressão da etapa (mudança de status), nunca a
// execução individual — o tempo de resposta do prospect entra nessa conta,
// sem como isolar. Para as cadências de 2 verificações, assume que a 1ª
// ocorreu no prazo (limite conservador).
//
// Cobertura ("sem próxima ação") e Continuidade ("estagnados") reaproveitam
// diretamente a régua/histórico já usados por Funil & Conversão — nenhuma
// régua nova de negócio "escondida" aqui, só composição de funções já
// existentes em src/lib/crm.
// ---------------------------------------------------------------------------

/** Rótulo curto de um ponto de calcularEvolucaoResolucaoCadencia — "YYYY-MM-DD" (segunda da semana) vira "dd/mm", "YYYY-MM" vira "mm/aa". */
function formatarRotuloPeriodoCadencia(periodo: string, granularidade: "semana" | "mes"): string {
  if (granularidade === "mes") {
    const [ano, mes] = periodo.split("-");
    return `${mes}/${ano.slice(2)}`;
  }
  const [, mes, dia] = periodo.split("-");
  return `${dia}/${mes}`;
}

function AbaOperacao({
  contatos,
  historico,
  execucoesCadencia,
  empresas,
  empresaId,
  desde,
  ate,
  periodoLabel,
}: {
  contatos: ContatoIndicador[];
  historico: HistoricoRow[];
  /** Execuções REAIS de cadência (verificação de aceite/reagendamento) — ver execucaoCadencia.ts. */
  execucoesCadencia: ExecucaoCadenciaRow[];
  empresas: Empresa[];
  /** "Por empresa" no seletor do topo — repassado ao link "Ver todas as atividades atrasadas". */
  empresaId?: string;
  /** Período selecionado no topo — afeta "Velocidade de progressão de etapa" e "Disciplina operacional" (ver cabeçalho de cada seção). */
  desde: Date;
  ate: Date;
  periodoLabel: string;
}) {
  const empresaNomePorId = useMemo(() => new Map(empresas.map((e) => [e.id, e.nome])), [empresas]);

  // Verificação de aceite de conexão (prospecção/pré-relacionamento) NUNCA soma
  // com follow-up comercial (relacionamento pós-conexão) — regra de negócio
  // obrigatória (auditoria de BI, 2026-08-14): um atraso na cadência de aceite
  // é "verificação de aceite vencida", nunca "follow-up comercial vencido".
  const verificacoesAceiteVencidas = useMemo(
    () => getVerificacoesAceiteVencidas(contatos),
    [contatos],
  );
  const followupsComerciaisVencidos = useMemo(
    () => getFollowupsComerciaisVencidos(contatos),
    [contatos],
  );
  // Mediana (não média) dos dias ÚTEIS de atraso — só do follow-up comercial,
  // nunca somado a verificação de aceite (mesma régua acima).
  const medianaAtrasoFollowup = useMemo(
    () => medianaDiasUteisAtraso(followupsComerciaisVencidos),
    [followupsComerciaisVencidos],
  );
  const semProximaAcao = useMemo(() => contatos.filter(contatoAtivoSemProximaAcao), [contatos]);
  // Ranking único de triagem (nunca uma contagem/percentual combinado — ver
  // getPendenciasCriticas): cada item traz seu `tipo` explícito.
  const pendenciasCriticas = useMemo(() => getPendenciasCriticas(contatos, 10), [contatos]);

  // Continuidade: contatos em CONVERSA ATIVA (Em agendamento/Agendado/Em
  // proposta/legados — situacao.ts) parados há mais tempo desde a última
  // transição REAL para o status atual. Sem threshold fixo (nunca definido
  // pelo produto) — ranking neutro, nunca uma contagem "N estagnados".
  const statusAtualReal = useMemo(() => new Map(contatos.map((c) => [c.id, c.status])), [contatos]);
  const sequencias = useMemo(
    () => agruparHistoricoPorContato(historico, statusAtualReal),
    [historico, statusAtualReal],
  );
  const sequenciaPorContato = useMemo(
    () => new Map(sequencias.map((s) => [s.contatoId, s])),
    [sequencias],
  );

  // Velocidade de progressão de etapa — sinal SECUNDÁRIO (ver cabeçalho da
  // seção): calcularResolucoesCadencia usa só eventos reais de
  // historico_transicoes_status, cohort pela data de SAÍDA (mesma semântica
  // de calcularHistoricoPorPeriodo do Funil & Conversão). Nunca chamar isso
  // de "execução no prazo" na UI — é progressão de status, não ação do
  // responsável.
  const resolucoesCadencia = useMemo(
    () => calcularResolucoesCadencia(sequencias, { desde, ate }),
    [sequencias, desde, ate],
  );
  const taxaProgressaoDentroDaJanela = calcularTaxaPercentual(
    resolucoesCadencia.filter((r) => r.dentroDaJanela).length,
    resolucoesCadencia.length,
  );
  const medianaAtrasoCadencia = useMemo(
    () => calcularMedianaAtrasoResolucaoCadencia(resolucoesCadencia),
    [resolucoesCadencia],
  );
  // Semanal para período curto/médio, mensal para período longo (Bloco 3 do
  // pedido) — decidido pelo tamanho do próprio período selecionado.
  const granularidadeCadencia =
    (ate.getTime() - desde.getTime()) / 86_400_000 <= 95 ? "semana" : "mes";
  const evolucaoCadencia = useMemo(
    () => calcularEvolucaoResolucaoCadencia(resolucoesCadencia, granularidadeCadencia),
    [resolucoesCadencia, granularidadeCadencia],
  );
  const { topParados, semDataDeEntrada } = useMemo(() => {
    const agora = Date.now();
    const comData: {
      id: string;
      nome: string;
      empresaId: string | null;
      status: string;
      diasParado: number;
    }[] = [];
    let semData = 0;
    for (const c of contatos) {
      if (!isConversaAtiva(c.status)) continue;
      const seq = sequenciaPorContato.get(c.id);
      const ultimoEvento = seq?.eventos[seq.eventos.length - 1];
      // Só confia na data quando o último evento REGISTRADO bate com o status
      // vivo — historico_transicoes_status é só-acréscimo e tem gaps de
      // escrita conhecidos (ver agruparHistoricoPorContato); sem esta
      // checagem, uma transição antiga entraria como se fosse a entrada no
      // status atual.
      if (!ultimoEvento || ultimoEvento.status !== c.status) {
        semData++;
        continue;
      }
      const diasParado = Math.floor((agora - new Date(ultimoEvento.data).getTime()) / 86_400_000);
      comData.push({
        id: c.id,
        nome: c.nome,
        empresaId: c.empresa_id,
        status: c.status,
        diasParado,
      });
    }
    comData.sort((a, b) => b.diasParado - a.diasParado);
    return { topParados: comData.slice(0, 5), semDataDeEntrada: semData };
  }, [contatos, sequenciaPorContato]);

  const searchAtrasadas = { view: "atrasadas", empresaId };

  // Disciplina operacional (fechamento de 2026-08-25) — SÓ sobre execuções
  // REAIS registradas por execucaoCadencia.ts, nunca inferidas. Respeita o
  // período selecionado, igual à Velocidade de progressão acima. Verificação
  // de aceite e follow-up NUNCA se misturam num único número (mesma regra de
  // negócio de getVerificacoesAceiteVencidas/getFollowupsComerciaisVencidos
  // acima) — cada família tem sua própria pontualidade.
  const execucoesNoPeriodo = useMemo(
    () =>
      execucoesCadencia.filter((e) => e.data >= desde.toISOString() && e.data <= ate.toISOString()),
    [execucoesCadencia, desde, ate],
  );
  const resumirDisciplina = (tipo: string) => {
    const rows = execucoesNoPeriodo.filter((e) => e.tipo === tipo);
    let antecipada = 0,
      noPrazo = 0,
      atrasada = 0,
      semPrazoComparavel = 0;
    for (const r of rows) {
      const pontualidade = classificarPontualidadeExecucao({
        prazoAnterior: r.prazo_anterior,
        dataExecucaoISO: r.data,
      });
      if (pontualidade === "antecipada") antecipada++;
      else if (pontualidade === "no_prazo") noPrazo++;
      else if (pontualidade === "atrasada") atrasada++;
      else semPrazoComparavel++;
    }
    const comparaveis = antecipada + noPrazo + atrasada;
    return {
      n: rows.length,
      comparaveis,
      atrasada,
      semPrazoComparavel,
      taxaNoPrazo: calcularTaxaPercentual(antecipada + noPrazo, comparaveis),
    };
  };
  // Custo desprezível (filtro + laço sobre execucoesNoPeriodo, já pequeno) —
  // sem useMemo de propósito, para não precisar de resumirDisciplina como
  // dependência estável.
  const disciplinaVerificacaoAceite = resumirDisciplina(TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA);
  const disciplinaFollowup = resumirDisciplina(TIPO_EVENTO_FOLLOWUP_REAGENDADO);
  // Derivado do próprio dado (nunca uma data hardcoded, ver Seção 13 do
  // pedido) — sobre TODO o histórico já capturado (não só o período
  // selecionado): responde "desde quando existe este mecanismo", um fato
  // independente do filtro de período escolhido na tela.
  const inicioHistoricoConfiavel = useMemo(
    () => calcularInicioHistoricoConfiavel(execucoesCadencia),
    [execucoesCadencia],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Saúde operacional atual — posição de hoje
        </h2>
        <KpiRow cols="grid-cols-1 md:grid-cols-2 lg:grid-cols-4">
          <Link to="/atividades" search={searchAtrasadas} className="block">
            <Kpi
              label="Follow-ups comerciais vencidos"
              value={followupsComerciaisVencidos.length}
              tone={followupsComerciaisVencidos.length > 0 ? "destructive" : "default"}
              hint="Pós-conexão · ver em Atividades"
              clicavel
            />
          </Link>
          <Kpi
            label="Atraso mediano (follow-up)"
            value={
              medianaAtrasoFollowup !== null
                ? `${medianaAtrasoFollowup} dia${medianaAtrasoFollowup === 1 ? "" : "s"} útil(eis)`
                : "—"
            }
            hint={
              medianaAtrasoFollowup === null
                ? "Nenhum follow-up vencido agora"
                : "Mediana dos vencidos agora"
            }
          />
          <Kpi
            label="Contatos ativos sem próxima ação"
            value={semProximaAcao.length}
            tone={semProximaAcao.length > 0 ? "destructive" : "default"}
            hint="Deveriam seguir sendo trabalhados, mas sem cadência definida"
          />
          <Link to="/atividades" search={searchAtrasadas} className="block">
            <Kpi
              label="Verificações de aceite vencidas"
              value={verificacoesAceiteVencidas.length}
              tone={verificacoesAceiteVencidas.length > 0 ? "destructive" : "default"}
              hint="Pré-conexão · nunca somado ao follow-up"
              clicavel
            />
          </Link>
        </KpiRow>
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Velocidade de progressão de etapa · {periodoLabel}
        </h2>
        {resolucoesCadencia.length === 0 ? (
          <Card>
            <CardContent className="py-4 text-xs text-muted-foreground leading-relaxed">
              Nenhuma transição de status ocorreu neste período — sem base para calcular a
              velocidade de progressão. Isso é diferente de "0%": significa que ainda não há eventos
              suficientes no histórico de transições dentro do período selecionado.
            </CardContent>
          </Card>
        ) : (
          <>
            <KpiRow cols="grid-cols-1 md:grid-cols-2">
              <Kpi
                label="Etapas resolvidas dentro da janela esperada"
                value={
                  taxaProgressaoDentroDaJanela !== null
                    ? `${taxaProgressaoDentroDaJanela.toFixed(1)}%`
                    : "—"
                }
                hint={`${resolucoesCadencia.length} transição(ões) de status no período`}
              />
              <Kpi
                label="Mediana de dias além da janela"
                value={
                  medianaAtrasoCadencia !== null
                    ? `${medianaAtrasoCadencia} dia${medianaAtrasoCadencia === 1 ? "" : "s"} útil(eis)`
                    : "—"
                }
                hint={
                  medianaAtrasoCadencia === null
                    ? "Nenhuma etapa ultrapassou a janela"
                    : "Mediana só das que ultrapassaram"
                }
              />
            </KpiRow>
            <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
              Indicador secundário/diagnóstico: usa transições reais de status
              (historico_transicoes_status) comparadas à janela máxima que a cadência automática
              concede — mede a VELOCIDADE com que a etapa progride, não a execução individual do
              responsável (o tempo de resposta do prospect entra nessa conta, sem como isolar). Para
              a execução individual (quem de fato verificou/reagendou, e se foi no prazo), ver
              "Disciplina operacional" abaixo. Para convite e agendamento (2 verificações), a janela
              assume que a 1ª ocorreu dentro do prazo — é um limite conservador, nunca finge que uma
              progressão lenta foi rápida.
            </p>
          </>
        )}
      </section>

      {evolucaoCadencia.length > 0 && (
        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-2">
            Evolução da progressão dentro da janela esperada (
            {granularidadeCadencia === "semana" ? "semanal" : "mensal"})
          </h2>
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-end gap-2 h-24">
                {evolucaoCadencia.map((p) => (
                  <div
                    key={p.periodo}
                    className="flex-1 flex flex-col items-center gap-1"
                    title={`${p.periodo}: ${p.taxa !== null ? p.taxa.toFixed(0) : "—"}% (${p.dentroDaJanela}/${p.total})`}
                  >
                    <div className="w-full flex items-end h-16 bg-muted rounded-sm overflow-hidden">
                      <div className="w-full bg-accent" style={{ height: `${p.taxa ?? 0}%` }} />
                    </div>
                    <span className="text-[10px] text-muted-foreground">
                      {formatarRotuloPeriodoCadencia(p.periodo, granularidadeCadencia)}
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Disciplina operacional · {periodoLabel}
        </h2>
        {execucoesNoPeriodo.length === 0 ? (
          <Card>
            <CardContent className="py-4 text-xs text-muted-foreground leading-relaxed">
              Dados históricos insuficientes neste período. Este indicador mede a EXECUÇÃO
              individual (quem verificou/reagendou e se foi antes, dentro ou depois do prazo
              vigente) a partir de um histórico novo, ativado em 25/08/2026 — nenhum dado anterior a
              essa instrumentação foi ou será reconstruído.
              {inicioHistoricoConfiavel &&
                ` Histórico disponível desde ${new Date(inicioHistoricoConfiavel).toLocaleDateString("pt-BR")}, fora do período selecionado.`}
            </CardContent>
          </Card>
        ) : (
          <>
            <KpiRow cols="grid-cols-1 md:grid-cols-2">
              <Kpi
                label="Verificações de aceite no prazo"
                value={
                  disciplinaVerificacaoAceite.comparaveis > 0
                    ? `${disciplinaVerificacaoAceite.taxaNoPrazo!.toFixed(1)}%`
                    : "—"
                }
                hint={
                  disciplinaVerificacaoAceite.n === 0
                    ? "Nenhuma verificação executada no período"
                    : disciplinaVerificacaoAceite.comparaveis === 0
                      ? `${disciplinaVerificacaoAceite.n} execução(ões), nenhuma com prazo anterior conhecido para comparar`
                      : `${disciplinaVerificacaoAceite.comparaveis} comparável(eis) de ${disciplinaVerificacaoAceite.n} execução(ões)${disciplinaVerificacaoAceite.semPrazoComparavel > 0 ? ` · ${disciplinaVerificacaoAceite.semPrazoComparavel} sem prazo anterior conhecido` : ""}`
                }
              />
              <Kpi
                label="Follow-ups reagendados no prazo"
                value={
                  disciplinaFollowup.comparaveis > 0
                    ? `${disciplinaFollowup.taxaNoPrazo!.toFixed(1)}%`
                    : "—"
                }
                hint={
                  disciplinaFollowup.n === 0
                    ? "Nenhum reagendamento executado no período"
                    : disciplinaFollowup.comparaveis === 0
                      ? `${disciplinaFollowup.n} execução(ões), nenhuma com prazo anterior conhecido para comparar`
                      : `${disciplinaFollowup.comparaveis} comparável(eis) de ${disciplinaFollowup.n} execução(ões)${disciplinaFollowup.semPrazoComparavel > 0 ? ` · ${disciplinaFollowup.semPrazoComparavel} sem prazo anterior conhecido` : ""}`
                }
              />
            </KpiRow>
            <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
              Verificação de aceite (pré-conexão) e follow-up comercial (pós-conexão) nunca se
              misturam num único número — mesma regra do resto da aba. "No prazo" inclui execuções
              antecipadas; nenhum limiar mínimo de amostra oculta o indicador — o "n" acima é sempre
              exibido junto com o percentual.
              {inicioHistoricoConfiavel &&
                ` Histórico confiável desde ${new Date(inicioHistoricoConfiavel).toLocaleDateString("pt-BR")} (instrumentação nova, sem reconstrução retroativa).`}
            </p>
          </>
        )}
      </section>

      {topParados.length > 0 && (
        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-2">
            Contatos em conversa ativa parados há mais tempo
          </h2>
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contato</TableHead>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Dias sem mudar de etapa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {topParados.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="text-sm">
                      <Link
                        to="/contatos/$id"
                        params={{ id: c.id }}
                        className="hover:underline hover:text-accent"
                      >
                        {c.nome}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">
                      {c.empresaId ? (empresaNomePorId.get(c.empresaId) ?? "—") : "—"}
                    </TableCell>
                    <TableCell className="text-sm">{c.status}</TableCell>
                    <TableCell className="text-sm">{c.diasParado}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <p className="text-xs text-muted-foreground mt-2">
            Sem limiar fixo (nenhum definido pelo produto até agora) — apenas ordenação por tempo
            parado, entre "Em agendamento"/"Agendado"/"Em proposta". Decidir a partir de que ponto
            isso vira um problema é uma decisão de produto ainda em aberto.
            {semDataDeEntrada > 0 &&
              ` + ${semDataDeEntrada} contato(s) em conversa ativa sem uma transição registrada que bata com o status atual — sem data confiável de quando entraram nele, por isso não entram neste ranking.`}
          </p>
        </section>
      )}

      <section>
        <div className="flex items-center justify-between mb-2 gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            Pendências críticas — maior atraso primeiro
          </h2>
          <Link
            to="/atividades"
            search={searchAtrasadas}
            className="text-xs underline hover:text-accent shrink-0"
          >
            Ver todas as atividades atrasadas
          </Link>
        </div>
        <Card>
          {pendenciasCriticas.length === 0 ? (
            <CardContent className="py-4 text-xs text-muted-foreground">
              Nenhuma pendência vencida agora.
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contato</TableHead>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Tipo de pendência</TableHead>
                  <TableHead>Dias úteis de atraso</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendenciasCriticas.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="text-sm">
                      <Link
                        to="/contatos/$id"
                        params={{ id: p.id }}
                        className="hover:underline hover:text-accent"
                      >
                        {p.nome}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">
                      {p.empresaId ? (empresaNomePorId.get(p.empresaId) ?? "—") : "—"}
                    </TableCell>
                    <TableCell className="text-sm">{p.status}</TableCell>
                    <TableCell className="text-sm">
                      {p.tipo === "aceite" ? "Verificação de aceite" : "Follow-up comercial"}
                    </TableCell>
                    <TableCell className="text-sm">{p.diasUteisAtraso}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
        <p className="text-xs text-muted-foreground mt-2">
          Verificação de aceite (antes da conexão) e follow-up comercial (depois da conexão) são
          cadências diferentes — aparecem juntas aqui só para triagem (cada linha traz o tipo),
          nunca somadas num total único.
        </p>
      </section>
    </div>
  );
}

/**
 * Card de motivos de perda — barra proporcional por motivo, ordenada do maior
 * para o menor (substitui a antiga tabela plana da aba "Desempenho", removida
 * em 2026-08-22 a pedido explícito: "simples, intuitiva, dinâmica"). A
 * largura da barra é sempre relativa à SOMA das ocorrências deste card
 * (nunca ao maior motivo isolado) — lê-se direto como "45% das perdas de
 * Contatos foram por X", sem precisar comparar contra outro card.
 *
 * `total` aqui é soma de OCORRÊNCIAS por motivo, não contagem única de
 * registros perdidos — um registro com 2 motivos marcados soma 1 em cada
 * (mesma régua de contarPerdasPorMotivo/contarOportunidadesPerdidasPorMotivo/
 * contarNegociosPerdidosPorMotivo, nunca uma segunda). Por isso o cabeçalho
 * diz "ocorrência(s)", nunca "perdido(s)" — não é a mesma pergunta.
 */
function CardMotivosPerda({
  titulo,
  porMotivo,
  linkTo,
}: {
  titulo: string;
  porMotivo: Record<MotivoPerda, number>;
  linkTo?: string;
}) {
  const entradas = MOTIVOS_PERDA.map((motivo) => ({ motivo, total: porMotivo[motivo] ?? 0 }))
    .filter((e) => e.total > 0)
    .sort((a, b) => b.total - a.total);
  const total = entradas.reduce((s, e) => s + e.total, 0);

  const conteudo = (
    <Card
      className={
        linkTo
          ? "h-full transition-colors hover:border-accent hover:shadow-sm cursor-pointer"
          : "h-full"
      }
    >
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center justify-between">
          <span>{titulo}</span>
          <span className="text-xs text-muted-foreground font-normal">
            {total} ocorrência{total === 1 ? "" : "s"}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2.5">
        {entradas.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhum motivo registrado.</p>
        ) : (
          entradas.map((e) => (
            <div key={e.motivo}>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-muted-foreground">{MOTIVO_PERDA_LABEL[e.motivo]}</span>
                <span className="font-medium">{e.total}</span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-destructive/70"
                  style={{ width: `${(e.total / total) * 100}%` }}
                />
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );

  return linkTo ? (
    <Link to={linkTo} className="block">
      {conteudo}
    </Link>
  ) : (
    conteudo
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
  oportunidades,
  oportunidadesLoading,
  negocios,
  negociosLoading,
}: {
  contatos: ContatoIndicador[];
  contatosLoading: boolean;
  empresas: import("@/lib/crm/duplicadosEmpresas").EmpresaDuplicavel[];
  empresasLoading: boolean;
  oportunidades: OportunidadeIndicador[];
  oportunidadesLoading: boolean;
  negocios: NegocioIndicador[];
  negociosLoading: boolean;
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
  const porNivelContatos = useMemo(
    () => resumirDuplicadosPorNivel(detectarDuplicados(contatosDuplicaveis)),
    [contatosDuplicaveis],
  );
  const porNivelEmpresas = useMemo(
    () => resumirDuplicadosEmpresasPorNivel(detectarDuplicadosEmpresas(empresas)),
    [empresas],
  );
  const nenhumaDuplicidade =
    !contatosLoading &&
    !empresasLoading &&
    porNivelContatos.confirmado.grupos + porNivelContatos.possivel.grupos === 0 &&
    porNivelEmpresas.confirmado.grupos + porNivelEmpresas.possivel.grupos === 0;

  // "Cargo incompatível com SIMUL8" — reaproveita `explicarClassificacaoCargo`
  // (mesma régua do preview de importação, `precisaRevisaoComercial` — nunca
  // uma segunda lista de palavras-chave): só cargos de função de suporte sem
  // relação com a operação (RH, Jurídico, Financeiro, Contábil, Comunicação,
  // Marketing, ESG/HSE puro, administrativo, estagiário, trainee — ver
  // classify.ts, lista DESCARTAR). Deliberadamente conservador — nunca marca
  // um cargo técnico/operacional só por baixa confiança de área, então não
  // "sujam a métrica com coisa boba" (pedido explícito de 2026-08-22).
  const contatosCargoIncompativel = useMemo(
    () => contatos.filter((c) => explicarClassificacaoCargo(c.cargo).precisaRevisaoComercial),
    [contatos],
  );
  // "Status não reconhecido" — contato cujo `status` bruto não bate nenhum
  // alias oficial (normalizarStatusAbordagem cai no fallback "Não conectado"
  // em TODO cálculo do CRM, silenciosamente — ver isStatusAbordagemReconhecido
  // em situacao.ts). Sinal de correção real (dado legado/erro de import),
  // nunca visível em nenhum outro lugar do BI até esta tarefa.
  const contatosStatusNaoReconhecido = useMemo(
    () => contatos.filter((c) => !isStatusAbordagemReconhecido(c.status)),
    [contatos],
  );

  // "Contatos perdidos"/"Contatos sem responsável" (2026-08-22, pedido
  // explícito): saíram do Dashboard — resumo executivo, não investigação —
  // e migraram para Qualidade dos dados, que é a aba de auditoria da base
  // inteira. Mesmas réguas exatas dos antigos cards do Dashboard
  // (dashboard-contatos-parity.test.ts documentava a paridade; a régua em si
  // não mudou, só o local onde é exibida).
  const contatosPerdidos = useMemo(
    () => contatos.filter((c) => c.status === "Perdido"),
    [contatos],
  );
  const contatosSemResponsavel = useMemo(
    () => contatos.filter((c) => !c.responsavel_id),
    [contatos],
  );

  // "Oportunidades sem follow-up"/"Negócios sem próxima ação" (movidos de
  // Operação nesta tarefa, 2026-08-22, pedido explícito): não são itens de
  // ação com prazo vencido (isso é Operação) — são um problema de COMPLETUDE
  // do dado (o campo de follow-up nunca foi preenchido), então pertencem aqui.
  // Escopados a etapa/status ATIVO de propósito: uma oportunidade/negócio já
  // encerrado (Ganho/Perdido) não precisa de follow-up nenhum — contá-lo
  // inflaria a métrica com registros que não representam falta real de dado
  // (mesmo raciocínio de isOportunidadeAtiva/isNegocioAtivo já usado no resto
  // desta página). Sempre estoque atual, nunca filtrado por período/empresa
  // — mesma régua desta aba inteira (ver "sempre global" no topo).
  const oportunidadesSemFollowup = useMemo(
    () => oportunidades.filter((o) => isOportunidadeAtiva(o.etapa) && !o.proximo_followup),
    [oportunidades],
  );
  const negociosSemProximaAcao = useMemo(
    () =>
      negocios.filter(
        (n) =>
          isNegocioAtivo(n.status) &&
          proximaAcaoNegocio(n, PRAZO_OPORTUNIDADES_DISPONIVEL).dataPrevista === null,
      ),
    [negocios],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Duplicidades</h2>
        <p className="text-xs text-muted-foreground mb-2">
          Confirmados têm evidência forte de duplicidade (mesmo LinkedIn, e-mail, telefone ou
          domínio). Possíveis têm evidência parcial e exigem revisão humana antes de qualquer
          decisão. Esta tela é só de revisão — nada é mesclado ou excluído automaticamente aqui;
          cada card abre direto no grupo correspondente em /duplicados.
        </p>
        <KpiRow cols="grid-cols-2 md:grid-cols-4">
          {contatosLoading ? (
            <Kpi label="Contatos duplicados" value="…" />
          ) : (
            <Link to="/duplicados" search={{ nivel: "confirmado" }} className="block">
              <Kpi
                label="Contatos duplicados"
                value={porNivelContatos.confirmado.contatosEnvolvidos}
                tone={
                  porNivelContatos.confirmado.contatosEnvolvidos > 0 ? "destructive" : "default"
                }
                clicavel
              />
            </Link>
          )}
          {empresasLoading ? (
            <Kpi label="Empresas duplicadas" value="…" />
          ) : (
            <Link
              to="/duplicados"
              search={{ aba: "empresas", nivel: "confirmado" }}
              className="block"
            >
              <Kpi
                label="Empresas duplicadas"
                value={porNivelEmpresas.confirmado.empresasEnvolvidas}
                tone={
                  porNivelEmpresas.confirmado.empresasEnvolvidas > 0 ? "destructive" : "default"
                }
                clicavel
              />
            </Link>
          )}
          {contatosLoading ? (
            <Kpi label="Possíveis contatos duplicados" value="…" />
          ) : (
            <Link to="/duplicados" search={{ nivel: "possivel" }} className="block">
              <Kpi
                label="Possíveis contatos duplicados"
                value={porNivelContatos.possivel.contatosEnvolvidos}
                tone={porNivelContatos.possivel.contatosEnvolvidos > 0 ? "destructive" : "default"}
                hint="Soma provável + possível — precisa de revisão humana"
                clicavel
              />
            </Link>
          )}
          {empresasLoading ? (
            <Kpi label="Possíveis empresas duplicadas" value="…" />
          ) : (
            <Link
              to="/duplicados"
              search={{ aba: "empresas", nivel: "possivel" }}
              className="block"
            >
              <Kpi
                label="Possíveis empresas duplicadas"
                value={porNivelEmpresas.possivel.empresasEnvolvidas}
                tone={porNivelEmpresas.possivel.empresasEnvolvidas > 0 ? "destructive" : "default"}
                hint="Soma provável + ambíguo + possível — precisa de revisão humana"
                clicavel
              />
            </Link>
          )}
        </KpiRow>
        {nenhumaDuplicidade && (
          <EmptyState
            icon={ShieldCheck}
            title="Nenhuma duplicidade detectada."
            description="A régua de deduplicação não encontrou grupos suspeitos na base atual."
          />
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Follow-up pendente</h2>
        <p className="text-xs text-muted-foreground mb-2">
          Oportunidades e negócios ainda em aberto sem um próximo passo agendado. Os já Ganhos ou
          Perdidos não entram aqui — eles não precisam mais de follow-up.
        </p>
        {oportunidadesLoading || negociosLoading ? (
          <p className="text-xs text-muted-foreground">Carregando…</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <ListaDrillDown
              titulo="Oportunidades sem follow-up"
              itens={oportunidadesSemFollowup.map((o) => ({
                id: o.id,
                texto: `${o.etapa} · ${formatMoeda(o.valor_estimado ?? 0)}`,
              }))}
              vazio="Todas as oportunidades em aberto têm follow-up programado."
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
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Cobertura e responsabilidade
        </h2>
        <p className="text-xs text-muted-foreground mb-2">
          Contatos perdidos e contatos sem responsável comercial definido — dois sinais que merecem
          revisão.
        </p>
        {contatosLoading ? (
          <p className="text-xs text-muted-foreground">Carregando…</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <ListaDrillDown
              titulo="Contatos perdidos"
              itens={contatosPerdidos.map((c) => ({ id: c.id, texto: c.nome }))}
              vazio="Nenhum contato perdido na base."
              to="/perdidos"
            />
            <ListaDrillDown
              titulo="Contatos sem responsável"
              itens={contatosSemResponsavel.map((c) => ({ id: c.id, texto: c.nome }))}
              vazio="Todo contato tem um responsável atribuído."
              to="/sem-responsavel"
            />
          </div>
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Consistência de cadastro</h2>
        <p className="text-xs text-muted-foreground mb-2">
          Cargos que parecem não ter relação com a operação comercial do SIMUL8 (RH, Financeiro,
          Jurídico, Marketing, Administrativo) e contatos com um status que não existe na lista
          oficial. Esses últimos são tratados como "Não conectado" em todos os cálculos do CRM,
          então vale a pena corrigi-los.
        </p>
        {contatosLoading ? (
          <p className="text-xs text-muted-foreground">Carregando…</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <ListaDrillDown
              titulo="Cargo incompatível com SIMUL8"
              itens={contatosCargoIncompativel.map((c) => ({
                id: c.id,
                texto: `${c.nome} · ${c.cargo}`,
              }))}
              vazio="Nenhum contato com cargo fora do perfil comercial do SIMUL8."
              to="/contatos"
            />
            <ListaDrillDown
              titulo="Status não reconhecido"
              itens={contatosStatusNaoReconhecido.map((c) => ({
                id: c.id,
                texto: `${c.nome} · "${c.status}"`,
              }))}
              vazio="Todo status gravado bate com um status oficial reconhecido."
              to="/contatos"
            />
          </div>
        )}
      </section>
    </div>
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
      description={`Esta tabela depende do histórico de mudanças de status, e ainda não há nenhuma transição registrada — nem em "${periodoLabel}", nem antes disso. Os números vão aparecer aqui conforme o histórico for sendo criado.`}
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
  // Célula sem borda/sombra própria (redesign "Precision Enterprise",
  // 2026-08-23) — antes cada Kpi era um <Card> individual; agrupados em
  // KpiRow (superfície única com divisores), igual ao mesmo achado já
  // corrigido no Dashboard (KpiSection/KpiCard, src/routes/index.tsx).
  return (
    <div
      className={cn("h-full p-3", clicavel && "cursor-pointer transition-colors hover:bg-muted/60")}
    >
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 text-xl font-semibold leading-7", toneClass)}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Superfície única (Card com divisores) para um grupo de Kpi — mesma técnica
 * de KpiSection do Dashboard (src/routes/index.tsx), aplicada aqui para os
 * mesmos grupos de métricas simples desta página. Não envolve ListaDrillDown/
 * CardMotivosPerda — esses já são painéis de conteúdo próprios, distintos de
 * uma métrica simples, e continuam como cards individuais de propósito. */
function KpiRow({ cols, children }: { cols: string; children: ReactNode }) {
  return (
    <Card className="overflow-hidden py-0">
      <div className={cn("grid divide-x divide-y divide-border sm:divide-y-0", cols)}>
        {children}
      </div>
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
