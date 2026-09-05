import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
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
import { MetricTile, MetricRow } from "@/components/MetricTile";
import { FilterToolbar, FilterToolbarGroup } from "@/components/FilterToolbar";
import { AlertBanner } from "@/components/AlertBanner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Building2, Filter, History, ShieldCheck } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABEL,
  isStatusAbordagemReconhecido,
  isConversaAtiva,
  STATUS_ABORDAGEM_OFICIAIS,
  type MotivoPerda,
} from "@/lib/crm/situacao";
import {
  getVerificacoesAceiteVencidas,
  getFollowupsComerciaisVencidos,
  calcularVerificacoesSemAceiteNoPeriodo,
  medianaDiasUteisAtraso,
  getPendenciasCriticas,
} from "@/lib/crm/verificacoesAceite";
import { contatoAtivoSemProximaAcao } from "@/lib/crm/atividades";
import { isOportunidadeAtiva } from "@/lib/crm/oportunidades";
import { proximaAcaoNegocio, isNegocioAtivo, normalizarStatusNegocio } from "@/lib/crm/negocios";
import {
  agruparHistoricoPorContato,
  calcularConversaoEtapa,
  calcularFunilCompleto,
  calcularOrigemAcumuladaEtapa,
  contarEstoqueAtualPorEtapa,
  calcularFunilEstoqueAtual,
  identificarReversoesDeEtapa,
  calcularEntradasEtapaNoPeriodo,
  calcularPerdidosAtuais,
  calcularTaxaPercentual,
  calcularResolucoesCadencia,
  calcularMedianaAtrasoResolucaoCadencia,
  contarPerdasPorMotivo,
  contarOportunidadesPerdidasUnicas,
  contarOportunidadesPerdidasPorMotivo,
  contarNegociosEncerradosUnicos,
  contarNegociosEncerradosPorMotivo,
  calcularCoberturaHistorico,
  contarContatosPorStatusAtual,
  calcularMedianaDiasEntreEventos,
  calcularTempoPermanenciaPorEtapa,
  formatarDuracaoDias,
  calcularCicloComercialMedio,
  PARES_FUNIL_CONTATO,
  type TransicaoStatus,
  type SequenciaContato,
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
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import {
  comSelectPrazoOportunidades,
  comSelectPrazoNegocios,
  comSelectVerificacoesAceite,
  comSelectServicosProdutos,
  comSelectCorrecaoTransicaoStatus,
  PRAZO_OPORTUNIDADES_DISPONIVEL,
} from "@/lib/crm/schemaFlags";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { MultiSelectFilterList } from "@/components/FilterableColumnHeader";
import { ActiveFiltersRow } from "@/components/ActiveFilters";
import {
  LIMPAR_SEGMENTACAO,
  OPCOES_SEGMENTACAO,
  ROTULO_DIMENSAO,
  alternarSegmentacao,
  chipsSegmentacao,
  contarFiltrosSegmentacaoAtivos,
  filtrarContatosPorSegmentacao,
  haSegmentacaoAtiva,
  lerSegmentacaoDaUrl,
  type SearchSegmentacao,
} from "@/lib/crm/segmentacaoIndicadores";
import { useHistoricoTransicoes } from "@/hooks/useHistoricoTransicoes";
import { formatMoeda } from "@/lib/crm/format";

type Periodo = "7" | "30" | "90" | "ano" | "personalizado" | "todo";
type Visao = "geral" | "empresa";
// "Visão geral"/"Desempenho" removidas (pedido explícito de 2026-08-22): a
// primeira duplicava, em resumo, o que já existe em detalhe em Performance
// Comercial; a segunda tinha só 3 dimensões reais (responsável, serviço,
// motivo de perda) — a única realmente usada (motivo de perda) migrou para
// Performance Comercial junto dos outros números de perda, as outras duas
// (responsável, serviço) foram removidas junto com a aba.
//
// 4 abas (auditoria + reconstrução de 2026-08-31, substitui as 3 anteriores
// "Funil & Conversão"/"Qualidade da Operação"/"Qualidade dos dados"):
// RESUMO (leitura de diretoria em poucos segundos) → PERFORMANCE COMERCIAL
// (estamos convertendo/evoluindo? — antiga "Funil & Conversão", mesmo
// conteúdo, nome mais amplo porque já inclui funil+valor+perdas+velocidade)
// → OPERAÇÃO (o que fazer agora — antiga "Qualidade da Operação", conteúdo
// inalterado) → QUALIDADE DOS DADOS (só integridade cadastral — "Cargo
// incompatível com SIMUL8" removido: é sinal de fit/ICP, não erro cadastral,
// nunca pertenceu aqui; "Contatos perdidos" removido por ser duplicata da
// mesma régua já exibida em Performance/Resumo — nunca duas implementações
// da mesma pergunta).
type Aba = "resumo" | "performance" | "operacao" | "qualidade";
const PERIODOS: Periodo[] = ["7", "30", "90", "ano", "personalizado", "todo"];
const ABAS: Aba[] = ["resumo", "performance", "operacao", "qualidade"];
const ABA_LABEL: Record<Aba, string> = {
  resumo: "Resumo Executivo",
  performance: "Performance Comercial",
  operacao: "Operação",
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
    // Segmentação comercial (2026-09-05) — listas separadas por vírgula, mesmo
    // formato de Contatos/Empresas/Leads (`filtros.ts`). Deep-link preservado.
    servico: typeof search.servico === "string" ? search.servico : undefined,
    setor: typeof search.setor === "string" ? search.setor : undefined,
    area: typeof search.area === "string" ? search.area : undefined,
    senioridade: typeof search.senioridade === "string" ? search.senioridade : undefined,
  }),
});

type IndicadoresSearch = {
  aba?: Aba;
  periodo?: Periodo;
  visao?: Visao;
  empresaId?: string;
  desde?: string;
  ate?: string;
} & SearchSegmentacao;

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
  prioridade: string | null;
  perda_motivos: string[] | null;
  /** Interesse comercial do contato — dimensão do filtro Serviço/Produto. */
  servicos_produtos?: string[] | null;
  verificacoes_convite?: number | null;
  verificacao_convite_em?: string | null;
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

/**
 * Bug real corrigido (2026-08-27, auditoria sistêmica): `new Date("YYYY-MM-DD")`
 * (o literal vindo do `<input type="date">`) é interpretado pelo motor JS como
 * MEIA-NOITE UTC, nunca meia-noite local — em fuso negativo (Brasil, UTC-3),
 * isso adianta a data em ~3h, cortando quase o dia inteiro selecionado como
 * "até" de qualquer cálculo em fuso local. Mesmo padrão de parsing local já
 * usado por `somarDias`/`diaLocalDeData` (atividades.ts) — nunca `new Date(iso)`
 * direto de uma string "YYYY-MM-DD".
 */
function dataLocalDoInputDate(dataISO: string): Date {
  const [y, m, d] = dataISO.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/**
 * Mesmo raciocínio de `dataLocalDoInputDate`, para o limite SUPERIOR: os
 * comparadores reais desta página (`d &gt;= desde &amp;&amp; d &lt;= ate` em
 * indicadores.ts) comparam contra o INSTANTE completo, não só a data — um
 * evento carimbado às 14h do dia "até" escolhido precisa continuar dentro do
 * período. Meia-noite local do dia escolhido excluiria o dia inteiro; fim do
 * dia (23:59:59.999 local) inclui ele por completo.
 */
function fimDoDiaLocal(dataISO: string): Date {
  const data = dataLocalDoInputDate(dataISO);
  data.setHours(23, 59, 59, 999);
  return data;
}

function resolverPeriodo(
  periodo: Periodo,
  desdeParam?: string,
  ateParam?: string,
): { desde: Date; ate: Date; label: string } {
  const ate = ateParam ? fimDoDiaLocal(ateParam) : new Date();
  if (periodo === "todo") {
    return { desde: INICIO_TODO_O_PERIODO, ate, label: "Todo o período" };
  }
  if (periodo === "personalizado" && desdeParam) {
    return { desde: dataLocalDoInputDate(desdeParam), ate, label: "Período personalizado" };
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
  const aba = search.aba ?? "resumo";
  // Default "Últimos 30 dias" (correção de 2026-09-01, pedido explícito —
  // reverte a decisão de 2026-08-22 abaixo). "Todo o período" como padrão
  // fazia toda métrica de FLUXO/CONVERSÃO da tela abrir sem nenhum recorte
  // temporal real — o oposto do que um dashboard executivo deve mostrar por
  // padrão. "Todo o período" continua disponível no seletor para quem quiser
  // o acumulado completo. (Nota histórica preservada: a decisão anterior
  // trocou de "30 dias" para "todo" porque um recorte pequeno escondia a
  // maior parte da base — o trade-off é real dos dois lados; esta reversão é
  // uma escolha explícita do pedido atual, não uma correção de bug.)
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

  // useEmpresasMin (auditoria de métricas, 2026-09-02): fonte ÚNICA da chave
  // ["empresas-min"], compartilhada por ~16 telas — antes cada uma definia
  // sua própria queryFn sob a mesma chave (React Query faz dedupe só pela
  // chave, nunca pelo select), então a proteção contra truncamento em 1000
  // linhas dependia de qual componente montava primeiro. Ver useEmpresasMin.ts.
  const { data: empresas = [] } = useEmpresasMin();

  const {
    data: contatos = [],
    isLoading: contatosLoading,
    isError: contatosError,
    isRefetching: contatosRefetching,
    refetch: refetchContatos,
  } = useQuery({
    queryKey: ["indicadores-contatos"],
    // `staleTime` (auditoria de fechamento, 2026-09-05): varredura COMPLETA de
    // `contatos` (~4.3k linhas) que rodava de novo a cada montagem da tela.
    // Seguro porque `invalidarCacheContatos` (cacheKeys.ts) invalida esta chave
    // em toda escrita de contato — `invalidateQueries` sempre força refetch,
    // independentemente do staleTime.
    staleTime: 2 * 60_000,
    queryFn: () =>
      fetchAllRows<ContatoIndicador>(
        "contatos",
        comSelectServicosProdutos(
          comSelectVerificacoesAceite(
            "id,nome,empresa_id,status,data_primeira_abordagem,proximo_followup,cargo,linkedin,linkedin_normalizado,email,telefone,area,senioridade,responsavel_id,fonte,created_at,prioridade,perda_motivos",
          ),
        ),
      ),
  });

  // Carregamento LAZY por aba (auditoria de 2026-08-31 — correção #5: a
  // versão anterior baixava as 6 consultas de uma vez, em toda abertura da
  // página, mesmo para abas que não usam metade delas). `contatos` continua
  // sempre carregado (as 4 abas dependem dele, de um jeito ou de outro);
  // as demais só disparam quando a aba que as usa está aberta —
  // `enabled` faz o React Query nem montar a query até então, e o cache por
  // queryKey evita rebuscar ao voltar para uma aba já visitada.
  // "qualidade" saiu desta lista (correção de 2026-09-01, Seção 4.4/8): Follow-up
  // pendente de Oportunidades/Negócios mudou de aba (é pendência operacional, não
  // problema de integridade de dado) — Qualidade dos dados não depende mais
  // dessas 2 tabelas. "operacao" entrou porque ela agora renderiza essa seção.
  const precisaOportunidadesNegocios = aba === "performance" || aba === "operacao";
  // "qualidade" também precisa (auditoria de métricas, 2026-09-02) — novo
  // sinal "Reversão de etapa sem evidência de correção" (identificarReversoesDeEtapa)
  // usa `historico_transicoes_status`. Tabela pequena (~1000 linhas hoje),
  // custo desprezível mesmo sempre carregada.
  const precisaHistorico = true;
  const precisaExecucoesCadencia = aba === "operacao";
  const precisaEmpresasRevisao = aba === "qualidade";

  const {
    data: oportunidades = [],
    isLoading: opsLoading,
    isError: opsError,
    isRefetching: opsRefetching,
    refetch: refetchOps,
  } = useQuery({
    queryKey: ["indicadores-oportunidades"],
    enabled: precisaOportunidadesNegocios,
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
    // de colunas extras (perda_motivos/proxima_acao/prioridade) para Operação/
    // Qualidade dos dados. "negocios-min" (empresas/index.tsx) continua com
    // o select mínimo original — duas chaves diferentes evitam a corrida onde a página que monta
    // primeiro "vence" e a outra fica sem as colunas que precisa, mesmo achado que
    // motivou originalmente unificar chaves apenas quando o select é byte-idêntico.
    queryKey: ["indicadores-negocios"],
    enabled: precisaOportunidadesNegocios,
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
  // desse dado (Performance Comercial) — mesmo padrão já usado pelo Dashboard
  // (historicoFalhou, src/routes/index.tsx). Qualidade dos dados nunca usa
  // histórico (duplicidade/cobertura cadastral não dependem dele) — fica
  // fora do carregamento quando só ela está aberta.
  // Mesma varredura do Dashboard e de "Estágio do funil" — fonte única
  // (auditoria de fechamento, 2026-09-05). O `enabled: precisaHistorico` que
  // existia aqui era inócuo (`precisaHistorico` é `const … = true`), então
  // nada é perdido ao passar para o hook compartilhado; ao contrário, quem
  // chegar em Indicadores vindo do Dashboard já encontra o cache quente.
  const {
    data: historico = [],
    isError: historicoError,
    isRefetching: historicoRefetching,
    refetch: refetchHistorico,
  } = useHistoricoTransicoes();

  // Disciplina operacional (fechamento de 2026-08-25) — execuções REAIS de
  // cadência (verificação de aceite/reagendamento), registradas a partir
  // dessa data em `interacoes` (ver execucaoCadencia.ts). Só a aba Operação
  // usa isto — mesma correção do histórico acima, nunca mais engole erro de
  // leitura como "sem dados".
  const {
    data: execucoesCadencia = [],
    isError: execucoesCadenciaError,
    isRefetching: execucoesCadenciaRefetching,
    refetch: refetchExecucoesCadencia,
  } = useQuery({
    queryKey: ["indicadores-execucoes-cadencia"],
    enabled: precisaExecucoesCadencia,
    queryFn: () =>
      fetchAllRows<ExecucaoCadenciaRow>(
        "interacoes",
        "id,contato_id,empresa_id,tipo,data,prazo_anterior",
        (q) => q.in("tipo", [...TIPOS_EVENTO_EXECUCAO_CADENCIA]).order("data", { ascending: true }),
      ),
  });

  const { data: empresasRevisao = [], isLoading: empresasRevisaoLoading } =
    useEmpresasParaRevisao(precisaEmpresasRevisao);

  const isLoading = contatosLoading || opsLoading || negociosLoading;
  const isError = contatosError || opsError || negociosError;
  const isRefetching = contatosRefetching || opsRefetching || negociosRefetching;
  const refetchTudo = () => {
    refetchContatos();
    refetchOps();
    refetchNegocios();
  };

  const [filtrosAbertos, setFiltrosAbertos] = useState(false);

  const empresaSelecionada = search.empresaId
    ? empresas.find((e) => e.id === search.empresaId)
    : undefined;

  // CAMADA A — PERSPECTIVA (Geral × Por empresa). Recorta por empresa, nunca
  // por dimensão comercial. Mantido exatamente como era.
  const contatosPorEmpresa =
    visao === "empresa" && empresaSelecionada
      ? contatos.filter((c) => c.empresa_id === empresaSelecionada.id)
      : contatos;
  const oportunidadesPorEmpresa =
    visao === "empresa" && empresaSelecionada
      ? oportunidades.filter((o) => o.empresa_id === empresaSelecionada.id)
      : oportunidades;
  const negociosPorEmpresa =
    visao === "empresa" && empresaSelecionada
      ? negocios.filter((n) => n.empresa_id === empresaSelecionada.id)
      : negocios;
  const historicoPorEmpresa =
    visao === "empresa" && empresaSelecionada
      ? historico.filter((h) => h.empresa_id === empresaSelecionada.id)
      : historico;
  const execucoesCadenciaPorEmpresa =
    visao === "empresa" && empresaSelecionada
      ? execucoesCadencia.filter((e) => e.empresa_id === empresaSelecionada.id)
      : execucoesCadencia;

  // ---------------------------------------------------------------------
  // CAMADA B — SEGMENTAÇÃO COMERCIAL (Serviço/Produto, Setor, Cargo/Função, Senioridade).
  //
  // Aplicada AQUI, no único ponto por onde todo o BI passa: `contatosEscopo`
  // e companhia são o que as 4 abas recebem. Restringir aqui é o que garante
  // que card, tabela e gráfico da mesma análise vejam o MESMO universo — em
  // vez de cada aba refiltrar por conta própria e divergir.
  //
  // A regra em si (OU dentro da dimensão, E entre dimensões; setor via
  // empresa; cargo/função e senioridade pelas réguas oficiais do CRM) vive em
  // `src/lib/crm/segmentacaoIndicadores.ts` — nunca neste componente.
  //
  // SEM filtro ativo, TODAS as listas abaixo são a MESMA referência das de
  // cima: nenhum `filter`, nenhum array novo, nenhum memo invalidado. Os
  // números de hoje ficam byte a byte iguais aos de antes desta mudança.
  // ---------------------------------------------------------------------
  // Desestruturado ANTES do memo de propósito: as dependências são as quatro
  // strings da URL, não o objeto `search` inteiro — trocar o período ou a aba
  // não pode reconstruir a segmentação (e, em cascata, refiltrar tudo).
  const { servico, setor, area, senioridade } = search;
  const segmentacao = useMemo(
    () => lerSegmentacaoDaUrl({ servico, setor, area, senioridade }),
    [servico, setor, area, senioridade],
  );
  const segmentacaoAtiva = haSegmentacaoAtiva(segmentacao);
  const totalSegmentacaoAtiva = contarFiltrosSegmentacaoAtivos(segmentacao);
  const setorPorEmpresa = useMemo(
    () => new Map(empresas.map((e) => [e.id, e.segmento])),
    [empresas],
  );

  const contatosEscopo = useMemo(
    () => filtrarContatosPorSegmentacao(contatosPorEmpresa, segmentacao, setorPorEmpresa),
    [contatosPorEmpresa, segmentacao, setorPorEmpresa],
  );

  /** Segmentação ativa que não sobrou ninguém — dispara o empty state. */
  const universoVazio = segmentacaoAtiva && contatosEscopo.length === 0;

  // Conjuntos derivados do universo já segmentado — calculados UMA vez e só
  // quando há filtro ativo.
  const idsContatosEscopo = useMemo(
    () => (segmentacaoAtiva ? new Set(contatosEscopo.map((c) => c.id)) : null),
    [segmentacaoAtiva, contatosEscopo],
  );
  const empresasDoEscopo = useMemo(
    () =>
      segmentacaoAtiva
        ? new Set(contatosEscopo.map((c) => c.empresa_id).filter((id): id is string => !!id))
        : null,
    [segmentacaoAtiva, contatosEscopo],
  );

  // Histórico e execuções de cadência são de CONTATO — recortam pelos ids que
  // sobraram, com precisão total.
  const historicoEscopo = useMemo(
    () =>
      idsContatosEscopo
        ? historicoPorEmpresa.filter((h) => h.contato_id && idsContatosEscopo.has(h.contato_id))
        : historicoPorEmpresa,
    [idsContatosEscopo, historicoPorEmpresa],
  );
  const execucoesCadenciaEscopo = useMemo(
    () =>
      idsContatosEscopo
        ? execucoesCadenciaPorEmpresa.filter(
            (e) => e.contato_id && idsContatosEscopo.has(e.contato_id),
          )
        : execucoesCadenciaPorEmpresa,
    [idsContatosEscopo, execucoesCadenciaPorEmpresa],
  );

  // Oportunidade e Negócio são de EMPRESA — não têm cargo nem serviço de
  // contato, então não podem ser recortados por essas dimensões diretamente.
  // Em vez de deixá-los sem filtro (o que faria os cards financeiros falarem
  // de uma população diferente da dos cards de contato, na MESMA tela),
  // recortam pelas EMPRESAS que sobraram no universo segmentado — "as
  // oportunidades/negócios das empresas que têm contatos no segmento
  // selecionado". Um único universo para a tela inteira, e a leitura continua
  // honesta. Sem filtro ativo, nada é recortado.
  const oportunidadesEscopo = useMemo(
    () =>
      empresasDoEscopo
        ? oportunidadesPorEmpresa.filter((o) => o.empresa_id && empresasDoEscopo.has(o.empresa_id))
        : oportunidadesPorEmpresa,
    [empresasDoEscopo, oportunidadesPorEmpresa],
  );
  const negociosEscopo = useMemo(
    () =>
      empresasDoEscopo
        ? negociosPorEmpresa.filter((n) => n.empresa_id && empresasDoEscopo.has(n.empresa_id))
        : negociosPorEmpresa,
    [empresasDoEscopo, negociosPorEmpresa],
  );
  const contextoLabel =
    visao === "empresa" && empresaSelecionada ? `em ${empresaSelecionada.nome}` : "em todo o CRM";

  const bloqueadoPorEmpresa = visao === "empresa" && !empresaSelecionada && aba !== "qualidade";

  // Sequências do histórico — computadas UMA vez aqui (não mais dentro de
  // AbaFunilConversao/AbaPerformance) porque Resumo Executivo e Performance
  // Comercial precisam das duas, e recalcular o mesmo `agruparHistoricoPorContato`
  // duas vezes por render seria trabalho redundante sobre o mesmo array.
  // Status vivo (`statusAtualReal`) sempre sobrescreve o inferido só do
  // histórico — mesmo princípio já documentado em agruparHistoricoPorContato.
  const temHistorico = historicoEscopo.length > 0;
  const statusAtualReal = useMemo(
    () => new Map(contatosEscopo.map((c) => [c.id, c.status])),
    [contatosEscopo],
  );
  const sequencias = useMemo(
    () => agruparHistoricoPorContato(historicoEscopo, statusAtualReal),
    [historicoEscopo, statusAtualReal],
  );
  const sequenciasPorContato = useMemo(
    () => new Map(sequencias.map((s) => [s.contatoId, s])),
    [sequencias],
  );

  return (
    <PageShell>
      <PageHeader
        title="Indicadores Comerciais"
        description="BI comercial do SIMUL8 — situação geral, evolução e conversão, ação necessária e integridade dos dados."
      />

      {/* Navegação PRIMÁRIA entre as 4 grandes seções da página — variant="primary"
          (sublinhado, sem fundo/sombra) para nunca parecer um filtro ou um grupo de
          botões soltos (refatoração de hierarquia visual, 2026-09-04). */}
      <Tabs
        value={aba}
        onValueChange={(v) => setFiltro({ aba: v === "resumo" ? undefined : (v as Aba) })}
        className="mb-4"
      >
        <TabsList variant="primary" className="flex-wrap">
          {ABAS.map((a) => (
            <TabsTrigger key={a} variant="primary" value={a}>
              {ABA_LABEL[a]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {aba !== "qualidade" && (
        // FilterToolbar: agrupa por função (período vs. escopo) — gap menor
        // dentro do grupo, maior entre grupos (refatoração de hierarquia
        // visual, 2026-09-04). "Geral do CRM | Por empresa" é um SEGMENTED
        // CONTROL (escolha mutuamente exclusiva de escopo), nunca a mesma
        // aparência da navegação primária das 4 abas acima.
        <FilterToolbar className="mb-4">
          <FilterToolbarGroup>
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
          </FilterToolbarGroup>
          <FilterToolbarGroup>
            <Tabs
              value={visao}
              onValueChange={(v) =>
                setFiltro({
                  visao: v === "geral" ? undefined : (v as Visao),
                  empresaId: v === "geral" ? undefined : search.empresaId,
                })
              }
            >
              <TabsList variant="segmented">
                <TabsTrigger variant="segmented" value="geral">
                  Geral do CRM
                </TabsTrigger>
                <TabsTrigger variant="segmented" value="empresa">
                  Por empresa
                </TabsTrigger>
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
          </FilterToolbarGroup>

          {/* CAMADA B — SEGMENTAÇÃO COMERCIAL. Um único gatilho compacto, nunca
              três selects soltos disputando espaço com Período e Perspectiva:
              é o mesmo padrão já usado em /leads (Popover "Filtros" + badge
              com a contagem + chips removíveis abaixo). Por ser UM botão, o
              layout não quebra em 1366/1024 — não existe versão separada para
              desktop e mobile, é a mesma implementação e o mesmo estado. */}
          <FilterToolbarGroup className="ml-auto">
            <Popover open={filtrosAbertos} onOpenChange={setFiltrosAbertos}>
              <PopoverTrigger asChild>
                <Button
                  variant={totalSegmentacaoAtiva > 0 ? "default" : "outline"}
                  size="sm"
                  className="gap-1.5"
                  aria-label="Segmentar indicadores por serviço, setor, cargo/função ou senioridade"
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  Filtros
                  {totalSegmentacaoAtiva > 0 && (
                    <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                      {totalSegmentacaoAtiva}
                    </Badge>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-72 p-3 space-y-3 max-h-[min(28rem,70vh)] overflow-y-auto"
              >
                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1">
                    Serviço / Produto
                  </div>
                  <MultiSelectFilterList
                    options={[...OPCOES_SEGMENTACAO.servicos]}
                    values={segmentacao.servicos}
                    onToggle={(v) => setFiltro(alternarSegmentacao(segmentacao, "servicos", v))}
                  />
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1">Setor</div>
                  <p className="text-[11px] leading-snug text-muted-foreground mb-1">
                    Setor da empresa do contato. Contato sem empresa não entra quando este filtro
                    está ativo.
                  </p>
                  <MultiSelectFilterList
                    options={[...OPCOES_SEGMENTACAO.setores]}
                    values={segmentacao.setores}
                    onToggle={(v) => setFiltro(alternarSegmentacao(segmentacao, "setores", v))}
                  />
                </div>
                {/* Cargo/Função e Senioridade são DIMENSÕES DIFERENTES, e o
                    mesmo texto de cargo carrega as duas ("Gerente de
                    Engenharia" = Gerente + Engenharia). Ficam vizinhas no
                    popover justamente para a diferença ser óbvia na hora de
                    escolher. */}
                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1">
                    {ROTULO_DIMENSAO.areas}
                  </div>
                  <p className="text-[11px] leading-snug text-muted-foreground mb-1">
                    Área de atuação do contato — a mesma taxonomia usada no cadastro. O texto do
                    cargo é livre (4.181 variações) e não serve como segmento.
                  </p>
                  <MultiSelectFilterList
                    options={[...OPCOES_SEGMENTACAO.areas]}
                    values={segmentacao.areas}
                    onToggle={(v) => setFiltro(alternarSegmentacao(segmentacao, "areas", v))}
                  />
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1">
                    {ROTULO_DIMENSAO.senioridades}
                  </div>
                  <p className="text-[11px] leading-snug text-muted-foreground mb-1">
                    Nível hierárquico, pela régua oficial do CRM — independe da área.
                  </p>
                  <MultiSelectFilterList
                    options={[...OPCOES_SEGMENTACAO.senioridades]}
                    values={segmentacao.senioridades}
                    onToggle={(v) => setFiltro(alternarSegmentacao(segmentacao, "senioridades", v))}
                  />
                </div>
              </PopoverContent>
            </Popover>
          </FilterToolbarGroup>
        </FilterToolbar>
      )}

      {/* CAMADA C — ESTADO. Só existe quando há algo aplicado (ActiveFiltersRow
          devolve null com a lista vazia), então nunca sobra uma barra vazia.
          Período e Perspectiva NÃO viram chip: são contexto, não segmentação. */}
      {aba !== "qualidade" && (
        <ActiveFiltersRow
          className="mb-4"
          filtros={chipsSegmentacao(segmentacao).map((c) => ({
            key: c.key,
            label: c.label,
            onRemove: () => setFiltro(alternarSegmentacao(segmentacao, c.dimensao, c.valor)),
          }))}
          onClearAll={() => setFiltro(LIMPAR_SEGMENTACAO)}
        />
      )}

      {aba === "qualidade" && (
        <p className="text-xs text-muted-foreground mb-4 flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5" />
          Esta aba sempre mostra a base inteira — período, empresa e os filtros de Serviço/Produto,
          Setor, Cargo/Função e Senioridade não afetam estes números: a auditoria de integridade
          precisa enxergar todo o cadastro, inclusive o que ficaria de fora de um recorte.
        </p>
      )}

      {isLoading && <div className="text-muted-foreground">Carregando indicadores…</div>}
      {isError && (
        <AlertBanner
          tone="destructive"
          className="mb-3"
          action={
            <Button
              size="sm"
              variant="outline"
              disabled={isRefetching}
              onClick={() => refetchTudo()}
            >
              {isRefetching ? "Tentando…" : "Tentar novamente"}
            </Button>
          }
        >
          Erro ao carregar indicadores.
        </AlertBanner>
      )}

      {!isLoading && !isError && bloqueadoPorEmpresa && (
        <EmptyState
          icon={Building2}
          title="Selecione uma empresa"
          description="Escolha uma empresa no seletor acima para ver os indicadores dela."
        />
      )}

      {/* Zero resultados por SEGMENTAÇÃO — nunca um dashboard de zeros que
          parece quebrado. A aba Qualidade fica de fora porque ela analisa a
          base inteira de propósito (ver aviso acima). */}
      {!isLoading &&
        !isError &&
        !bloqueadoPorEmpresa &&
        aba !== "qualidade" &&
        segmentacaoAtiva &&
        contatosEscopo.length === 0 && (
          <EmptyState
            icon={Filter}
            title="Nenhum contato corresponde aos filtros selecionados."
            description="Remova ou troque uma das dimensões (Serviço/Produto, Setor, Cargo/Função ou Senioridade) para voltar a ver indicadores."
            action={
              <Button size="sm" variant="outline" onClick={() => setFiltro(LIMPAR_SEGMENTACAO)}>
                Limpar filtros
              </Button>
            }
          />
        )}

      {!isLoading && !isError && !bloqueadoPorEmpresa && !universoVazio && aba === "resumo" && (
        <>
          {historicoError ? (
            <AlertBanner
              tone="destructive"
              className="mb-3"
              action={
                <Button
                  size="sm"
                  variant="outline"
                  disabled={historicoRefetching}
                  onClick={() => refetchHistorico()}
                >
                  {historicoRefetching ? "Tentando…" : "Tentar novamente"}
                </Button>
              }
            >
              Não foi possível carregar o histórico — o resumo depende dele. Os números ficam
              indisponíveis até funcionar de novo (nunca mostrados como zero).
            </AlertBanner>
          ) : (
            <AbaResumo
              contatos={contatosEscopo}
              sequenciasPorContato={sequenciasPorContato}
              temHistorico={temHistorico}
              desde={desde}
              ate={ate}
              periodoLabel={periodoLabel}
              todoOPeriodo={periodo === "todo"}
              empresaId={search.empresaId}
              onIrParaAba={(a) => setFiltro({ aba: a === "resumo" ? undefined : a })}
            />
          )}
        </>
      )}

      {!isLoading &&
        !isError &&
        !bloqueadoPorEmpresa &&
        !universoVazio &&
        aba === "performance" && (
          <>
            {historicoError ? (
              <AlertBanner
                tone="destructive"
                className="mb-3"
                action={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={historicoRefetching}
                    onClick={() => refetchHistorico()}
                  >
                    {historicoRefetching ? "Tentando…" : "Tentar novamente"}
                  </Button>
                }
              >
                Não foi possível carregar o histórico — a performance comercial depende dele. Os
                números desta aba ficam indisponíveis até funcionar de novo (nunca mostrados como
                zero).
              </AlertBanner>
            ) : (
              <AbaFunilConversao
                contatos={contatosEscopo}
                oportunidades={oportunidadesEscopo}
                negocios={negociosEscopo}
                sequencias={sequencias}
                sequenciasPorContato={sequenciasPorContato}
                temHistorico={temHistorico}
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

      {!isLoading && !isError && !bloqueadoPorEmpresa && !universoVazio && aba === "operacao" && (
        <>
          {historicoError || execucoesCadenciaError ? (
            <AlertBanner
              tone="destructive"
              className="mb-3"
              action={
                <Button
                  size="sm"
                  variant="outline"
                  disabled={historicoRefetching || execucoesCadenciaRefetching}
                  onClick={() => {
                    if (historicoError) refetchHistorico();
                    if (execucoesCadenciaError) refetchExecucoesCadencia();
                  }}
                >
                  {historicoRefetching || execucoesCadenciaRefetching
                    ? "Tentando…"
                    : "Tentar novamente"}
                </Button>
              }
            >
              Não foi possível carregar{" "}
              {[
                historicoError && "o histórico de transições",
                execucoesCadenciaError && "a execução de cadência",
              ]
                .filter(Boolean)
                .join(" nem ")}{" "}
              — a Qualidade da Operação depende desses dados. Nunca mostrado como "sem dados"/0%: os
              números desta aba ficam indisponíveis até a consulta funcionar de novo.
            </AlertBanner>
          ) : (
            <AbaOperacao
              contatos={contatosEscopo}
              historico={historicoEscopo}
              execucoesCadencia={execucoesCadenciaEscopo}
              oportunidades={oportunidadesEscopo}
              negocios={negociosEscopo}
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
          historico={historico}
          historicoError={historicoError}
        />
      )}
    </PageShell>
  );
}

// ---------------------------------------------------------------------------
// RESUMO EXECUTIVO — "O comercial está saudável e onde preciso olhar?"
// (auditoria de 2026-08-31). Deliberadamente CURTO — nunca uma miniatura das
// outras 3 abas: poucos KPIs (só os CONFIRMADOS, nenhum financeiro enquanto
// `oportunidades`/`negocios` estiverem sem volume real — nunca "R$ 0" como
// se fosse valor real), leitura resumida de estágio (estoque, não a tabela
// de conversão completa — isso é Performance), tendência só quando um
// período comparável estiver selecionado (nunca inventada em "Todo o
// período", que não tem "anterior"), "Precisa de atenção" e atalhos para o
// diagnóstico completo nas outras abas.
// ---------------------------------------------------------------------------

/**
 * RESUMO EXECUTIVO — reconstrução de 2026-09-01 (correção da causa-raiz
 * encontrada na auditoria: taxa de aceite e "Convites enviados" divergiam
 * entre Resumo e Performance porque cada aba tinha sua PRÓPRIA fórmula sobre
 * populações diferentes — Resumo usava só contatos com `historico_transicoes_status`
 * (653/4159), Performance usava a coorte completa comprovada+inferida.
 * Nenhuma das duas eram "a errada" isoladamente, mas duas fórmulas para a
 * mesma pergunta nunca podem coexistir — Fonte Única de Verdade).
 *
 * A correção NÃO foi escolher uma das duas fórmulas: foi parar de fazer
 * Resumo responder a mesma pergunta que Performance. Resumo agora só mostra
 * KPIs de natureza ESTOQUE (Carteira ativa, Pendências vencidas, Sem próxima
 * ação — status atual, nunca dependem de período) e FLUXO datado (Novas
 * conexões/Entraram em nutrição/Entraram em agendamento no período — cada um
 * chama `calcularEntradasEtapaNoPeriodo` com EXATAMENTE os mesmos argumentos
 * que Performance usaria para o mesmo par etapa+período, então os dois nunca
 * podem divergir por construção). "Taxa de aceite" (CONVERSÃO) e "Contatos
 * perdidos" saíram desta aba de propósito — conversão mora em Performance
 * (que já tem a régua de coorte auditada e correta, ver AbaFunilConversao),
 * e perda é resultado comercial, não faz parte de uma leitura de "estamos
 * crescendo agora" em poucos segundos.
 */
function AbaResumo({
  contatos,
  sequenciasPorContato,
  temHistorico,
  desde,
  ate,
  periodoLabel,
  todoOPeriodo,
  empresaId,
  onIrParaAba,
}: {
  contatos: ContatoIndicador[];
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>;
  temHistorico: boolean;
  desde: Date;
  ate: Date;
  periodoLabel: string;
  todoOPeriodo: boolean;
  empresaId?: string;
  onIrParaAba: (aba: Aba) => void;
}) {
  const buscaPeriodoDrillDown = todoOPeriodo
    ? { empresaId }
    : { empresaId, desde: desde.toISOString(), ate: ate.toISOString() };

  // ESTOQUE — "Carteira ativa" = base inteira MENOS quem já foi perdido
  // (churn). Inclui Ganho (cliente convertido continua em carteira) — a
  // única exclusão é Perdido, o único desfecho que tira o contato da
  // carteira de verdade. Definição explícita aqui porque é uma DECISÃO, não
  // uma obviedade — ver hint do card.
  const contagemStatusAtual = useMemo(() => contarContatosPorStatusAtual(contatos), [contatos]);
  const carteiraAtiva = contatos.length - (contagemStatusAtual.get("Perdido") ?? 0);

  // FLUXO — cada uma chama a MESMA função, com o MESMO par (contatos,
  // sequenciasPorContato, desde, ate) que Performance usaria para a mesma
  // pergunta — nunca uma segunda fórmula (Fonte Única de Verdade).
  const novasConexoes = useMemo(
    () => calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Conectado", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  const entrouNutricao = useMemo(
    () => calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Em nutrição", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  const entrouAgendamento = useMemo(
    () =>
      calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Em agendamento", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );

  // ESTOQUE OPERACIONAL — mesma régua exata de Operação (getFollowupsComerciaisVencidos/
  // getVerificacoesAceiteVencidas/contatoAtivoSemProximaAcao), nunca reimplementada aqui.
  const followupsVencidos = useMemo(() => getFollowupsComerciaisVencidos(contatos), [contatos]);
  const verificacoesVencidas = useMemo(() => getVerificacoesAceiteVencidas(contatos), [contatos]);
  const semProximaAcao = useMemo(
    () => contatos.filter((c) => contatoAtivoSemProximaAcao(c)),
    [contatos],
  );
  const searchAtrasadas = { view: "atrasadas", empresaId };

  const cobertura = useMemo(
    () => calcularCoberturaHistorico(contatos, sequenciasPorContato),
    [contatos, sequenciasPorContato],
  );

  return (
    <div className="flex flex-col gap-6">
      <MetricRow cols="grid-cols-2 @lg:grid-cols-3 @4xl:grid-cols-6">
        <MetricTile
          label="Carteira ativa"
          value={carteiraAtiva}
          hint="Estoque atual — toda a base exceto quem já foi perdido"
        />
        {/* Integridade de navegação: "Conectado" nunca foi uma etapa
            reconhecida por /estagio-funil (só tinha CONFIG_POR_ETAPA para
            Em nutrição/Em agendamento/Em proposta/Perdido) — este card caía
            em "Link incompleto" ao ser clicado. /prospeccao-aceites já é o
            drill-down correto e mais completo para "Conectado" (cobre
            literais legados que /estagio-funil não conhece). */}
        <Link to="/prospeccao-aceites" search={buscaPeriodoDrillDown} className="block">
          <MetricTile
            label="Novas conexões"
            value={novasConexoes.noPeriodo}
            hint={`${periodoLabel} · evento datado`}
            clicavel
          />
        </Link>
        <Link
          to="/estagio-funil"
          search={{ etapa: "Em nutrição", ...buscaPeriodoDrillDown }}
          className="block"
        >
          <MetricTile
            label="Entraram em nutrição"
            value={entrouNutricao.noPeriodo}
            hint={`${periodoLabel} · evento datado`}
            clicavel
          />
        </Link>
        <Link
          to="/estagio-funil"
          search={{ etapa: "Em agendamento", ...buscaPeriodoDrillDown }}
          className="block"
        >
          <MetricTile
            label="Entraram em agendamento"
            value={entrouAgendamento.noPeriodo}
            hint={`${periodoLabel} · evento datado`}
            clicavel
          />
        </Link>
        <Link to="/atividades" search={searchAtrasadas} className="block">
          <MetricTile
            label="Pendências vencidas"
            value={followupsVencidos.length + verificacoesVencidas.length}
            tone={
              followupsVencidos.length + verificacoesVencidas.length > 0 ? "destructive" : "default"
            }
            hint={`Estoque atual · ${followupsVencidos.length} follow-up + ${verificacoesVencidas.length} aceite`}
            clicavel
          />
        </Link>
        <Link to="/contatos" search={{ view: "sem-proxima-acao" }} className="block">
          <MetricTile
            label="Sem próxima ação"
            value={semProximaAcao.length}
            tone={semProximaAcao.length > 0 ? "destructive" : "default"}
            hint="Estoque atual"
            clicavel
          />
        </Link>
      </MetricRow>
      {!todoOPeriodo &&
        (novasConexoes.semDataConhecida > 0 ||
          entrouNutricao.semDataConhecida > 0 ||
          entrouAgendamento.semDataConhecida > 0) && (
          <p className="text-xs text-muted-foreground -mt-4">
            + {novasConexoes.semDataConhecida} conexão(ões), {entrouNutricao.semDataConhecida}{" "}
            entrada(s) em nutrição e {entrouAgendamento.semDataConhecida} entrada(s) em agendamento
            sem uma data exata de quando aconteceram — não entram nesta contagem por período
            (aparecem em "Todo o período").
          </p>
        )}

      <section>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-medium text-muted-foreground">Onde os contatos estão hoje</h2>
          <button
            type="button"
            onClick={() => onIrParaAba("performance")}
            className="text-xs underline hover:text-accent"
          >
            Ver evolução e conversão em Performance Comercial →
          </button>
        </div>
        <p className="text-xs text-muted-foreground mb-2">
          Cada contato aparece em um único status — a soma sempre bate com o total da carteira (
          {contatos.length}).
        </p>
        <Card>
          <div className="flex items-center gap-4 overflow-x-auto p-3">
            {STATUS_ABORDAGEM_OFICIAIS.map((status) => (
              <div key={status} className="shrink-0 text-center min-w-16">
                <div className="text-lg font-semibold tabular-nums">
                  {contagemStatusAtual.get(status) ?? 0}
                </div>
                <div className="text-[11px] text-muted-foreground truncate max-w-20" title={status}>
                  {status}
                </div>
              </div>
            ))}
          </div>
        </Card>
        {!temHistorico && (
          <p className="text-xs text-muted-foreground mt-2">
            Sem histórico de transições ainda — os KPIs de fluxo acima ("Novas conexões" etc.) ficam
            em 0 até o histórico começar a acumular; o status atual já é confiável desde já.
          </p>
        )}
        {temHistorico && (
          <p className="text-xs text-muted-foreground mt-2">
            Números do período baseados em {cobertura.comHistorico} de {cobertura.total} contatos
            com histórico registrado — os demais só contam no estoque atual acima.
          </p>
        )}
      </section>

      {/* "Contatos ativos sem próxima ação" e "Precisa de atenção" removidos
          daqui (auditoria de redundância, 2026-09-02 e 2026-09-03): as duas
          seções só repetiam, como lista, exatamente os mesmos números já
          mostrados nos cards "Sem próxima ação" e "Pendências vencidas" da
          KpiRow acima (que já traz o detalhamento por tipo no próprio hint —
          "{X} follow-up + {Y} aceite"). Um problema = um bloco principal;
          nenhum resumo concorrente abaixo dele. */}
      <div className="flex justify-end -mt-2">
        <button
          type="button"
          onClick={() => onIrParaAba("operacao")}
          className="text-xs underline hover:text-accent"
        >
          Ver detalhamento das pendências em Operação →
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PERFORMANCE COMERCIAL — "Onde estamos convertendo ou perdendo?" Etapas, tempo por
// etapa, ciclo comercial, valor em negócios e as 3 contagens de perda (contato/
// oportunidade/negócio — NUNCA somadas entre si, Objetivo 3/7 da tarefa).
// ---------------------------------------------------------------------------

function AbaFunilConversao({
  contatos,
  oportunidades,
  negocios,
  sequencias,
  sequenciasPorContato,
  temHistorico,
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
  /** Computadas UMA vez em IndicadoresPage (auditoria de 2026-08-31) — Resumo
   * Executivo e Performance Comercial reusam o MESMO `agruparHistoricoPorContato`,
   * nunca recalculado duas vezes sobre o mesmo array de histórico. */
  sequencias: SequenciaContato[];
  sequenciasPorContato: ReadonlyMap<string, SequenciaContato>;
  temHistorico: boolean;
  desde: Date;
  ate: Date;
  periodoLabel: string;
  contextoLabel: string;
  /** "Por empresa" no seletor do topo — repassado aos drill-downs de "Convites enviados"/"Convites aceitos" para abrirem já no mesmo escopo. */
  empresaId?: string;
  /** "Todo o período" selecionado — o funil passa a ler o ESTOQUE ATUAL (status vivo de `contatos.status`, nunca histórico — ver `calcularFunilEstoqueAtual`/`contarEstoqueAtualPorEtapa`, indicadores.ts) em vez da coorte datada. */
  todoOPeriodo: boolean;
}) {
  // "Contatos perdidos" NÃO usa `calcularEntradasEtapaNoPeriodo` (achado real
  // desta auditoria): essa função é a coorte "já alcançou 'Perdido' alguma
  // vez" — inclui quem foi perdido e depois reativado para "Em nutrição"/
  // "Conectado"/"Não conectado"/etc, contradizendo o próprio texto do card
  // ("Contatos com status 'Perdido' HOJE"). `calcularPerdidosAtuais` é a
  // régua certa: estoque atual (status vivo === "Perdido"), nunca "já foi".
  const perdidosPeriodo = useMemo(
    () => calcularPerdidosAtuais(contatos, sequenciasPorContato, desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  // "Oportunidades perdidas"/"Negócios encerrados" continuam ESTOQUE ATUAL,
  // nunca filtrado por período: `oportunidades`/`negocios` não têm uma
  // coluna de DATA da perda/encerramento (só `updated_at`, que muda por
  // qualquer edição, não seria uma data confiável do evento) — sem uma linha
  // de histórico própria para essas 2 tabelas (como `historico_transicoes_status`
  // tem para contatos), não há como saber QUANDO sem inventar a data. Rótulo
  // do card deixa isso explícito (nunca finge respeitar o período
  // selecionado). "Negócio perdido" deixou de existir como conceito na
  // reestruturação de 2026-08-27 — Negócio só existe pós-venda; o desfecho
  // negativo dele é "Encerrado" (contarNegociosEncerradosUnicos), nunca
  // "perdido" no sentido de venda que não fechou (isso é Oportunidade).
  const oportunidadesPerdidas = useMemo(
    () => contarOportunidadesPerdidasUnicas(oportunidades),
    [oportunidades],
  );
  const negociosEncerrados = useMemo(() => contarNegociosEncerradosUnicos(negocios), [negocios]);
  // Motivos de perda/encerramento (movidos da extinta aba "Desempenho",
  // 2026-08-22, pedido explícito) — por entidade, NUNCA somados entre si
  // (contato/oportunidade/negócio são populações distintas, mesmo princípio
  // das 3 contagens acima). Sempre estoque atual, nunca filtrado por período —
  // mesma razão de oportunidadesPerdidas/negociosEncerrados acima.
  const perdasContatos = useMemo(() => contarPerdasPorMotivo(contatos), [contatos]);
  const perdasOportunidades = useMemo(
    () => contarOportunidadesPerdidasPorMotivo(oportunidades),
    [oportunidades],
  );
  const encerramentosNegocios = useMemo(
    () => contarNegociosEncerradosPorMotivo(negocios),
    [negocios],
  );

  const periodoFiltro = useMemo(() => ({ desde, ate }), [desde, ate]);
  // "Todo o período": REGRA DE NEGÓCIO CONFIRMADA (auditoria de fechamento da
  // cadência, segunda revisão, 2026-09-04) — usa SOMENTE o status ATUAL de
  // cada contato (`calcularFunilEstoqueAtual`/`contarEstoqueAtualPorEtapa`,
  // indicadores.ts), nunca histórico/evento antigo/regressão. Substitui
  // `calcularFunilAcumulado` (removida do código em 2026-09-04, já sem
  // consumidor: inferia por evento histórico real, incl. eventos já
  // regredidos/superados) — causa-raiz de um bug real encontrado
  // nesta auditoria: "Agendado"/"Em proposta" apareciam com contagem > 0
  // mesmo com ZERO contatos atualmente nesses status, porque contava quem um
  // dia teve um evento real de alcançar essas etapas, não quem está lá agora.
  // Período datado continua 100% histórico (coorte "quem entrou em `de`
  // dentro do período") — pergunta genuinamente diferente, nunca misturada.
  const funil = useMemo(
    () =>
      todoOPeriodo
        ? calcularFunilEstoqueAtual(contatos, PARES_FUNIL_CONTATO)
        : calcularFunilCompleto(sequencias, PARES_FUNIL_CONTATO, periodoFiltro),
    [todoOPeriodo, contatos, sequencias, periodoFiltro],
  );
  // Estoque acumulado por etapa. Em "Todo o período" é o MESMO estoque atual
  // que alimenta `funil`; em período datado é o estoque histórico acumulado
  // (Nível A/B + inferência Nível C) — pergunta genuinamente diferente da
  // coorte datada, nunca misturada com ela.
  //
  // Consumidores restantes (2026-09-05): os cards de Convites enviados e
  // Aceites em "Todo o período" (`convitesValor`/`aceitesValor` abaixo). A
  // tabela detalhada do funil, que era a outra consumidora, foi removida a
  // pedido do usuário — por isso o tipo declara só `total`: `comprovado` e
  // `inferidoNivelC` (que a tabela anotava como "N com histórico + M
  // inferido") não são mais lidos por ninguém nesta tela. A função de domínio
  // `calcularOrigemAcumuladaEtapa` continua devolvendo os três, intocada —
  // eles são semântica de domínio, com testes próprios em indicadores.test.ts.
  const acumuladoPorEtapa = useMemo((): Map<string, { total: number }> => {
    if (todoOPeriodo) {
      const contagem = contarEstoqueAtualPorEtapa(contatos);
      return new Map(Array.from(contagem.entries()).map(([etapa, total]) => [etapa, { total }]));
    }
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
  }, [todoOPeriodo, contatos, sequenciasPorContato]);

  // Prospecção — cadência de aceite de convite (pré-conexão). Nunca soma com
  // follow-up comercial (Seção 6 da auditoria — ver verificacoesAceite.ts).
  //
  // `convitesPeriodo`/`aceitesPeriodo` (`.noPeriodo`) SÓ alimentam o modo
  // PERÍODO DATADO abaixo (`convitesValor`/`aceitesValor`) — coorte histórica
  // real de quem entrou em "Convite enviado"/"Conectado" dentro do período
  // selecionado (evento datado, nunca status atual — bug real corrigido na
  // auditoria de 2026-08-28: o filtro `desde`/`ate` não chegava até aqui).
  // "Todo o período" NÃO usa mais este cálculo (ver `convitesValor`/
  // `aceitesValor` abaixo — SOMENTE status atual, auditoria de fechamento da
  // cadência, 2026-09-04, segunda revisão).
  const convitesPeriodo = useMemo(
    () =>
      calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Convite enviado", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  // "Conectado" já inclui quem só tem um literal LEGADO no histórico ("Em
  // conversa"/"Respondeu") que comprova conexão — mesma régua de
  // `filtrarContatosQueAlcancaramEtapa` usada pelo drill-down
  // /prospeccao-aceites, nunca uma segunda.
  const aceitesPeriodo = useMemo(
    () => calcularEntradasEtapaNoPeriodo(contatos, sequenciasPorContato, "Conectado", desde, ate),
    [contatos, sequenciasPorContato, desde, ate],
  );
  // "Todo o período": SOMENTE status atual (mesma fonte de `acumuladoPorEtapa`/
  // `funil` acima — nunca uma segunda contagem, nunca histórico). Período
  // datado continua a coorte histórica de sempre (`calcularEntradasEtapaNoPeriodo`).
  const convitesValor = todoOPeriodo
    ? (acumuladoPorEtapa.get("Convite enviado")?.total ?? 0)
    : convitesPeriodo.noPeriodo;
  const aceitesValor = todoOPeriodo
    ? (acumuladoPorEtapa.get("Conectado")?.total ?? 0)
    : aceitesPeriodo.noPeriodo;
  // Taxa de aceite: NUNCA numerador/denominador de recortes temporais
  // diferentes (auditoria de 2026-08-28) — mas também nunca a simples razão
  // aceitesValor/convitesValor: dois contadores independentemente datados por
  // EVENTO (aceite pode vir de um convite enviado antes do período) não
  // garantem numerador ⊆ denominador, então essa razão poderia passar de
  // 100% por pura diferença de janela temporal — exatamente a inconsistência
  // populacional que a taxa nunca pode ter. Em vez disso, reaproveita a
  // COORTE já calculada em `funil` para o par oficial adjacente ("Convite
  // enviado" -> "Conectado", ver PARES_FUNIL_CONTATO): denominador = quem
  // ENTROU em "Convite enviado" dentro do período; em "Todo o período",
  // denominador/numerador viram o ESTOQUE ATUAL de "Convite enviado"/
  // "Conectado" (status vivo — `calcularFunilEstoqueAtual`, indicadores.ts)
  // — por construção da cadência linear obrigatória, "Conectado" atual é
  // sempre um SUBCONJUNTO de "Convite enviado" atual, nunca > 100%. Nunca uma
  // segunda fórmula: é o MESMO número que já aparece na tabela "Estágio do
  // funil" logo abaixo para esse par.
  const funilConviteAceite = funil.find(
    (f) => f.de === "Convite enviado" && f.para === "Conectado",
  );
  const taxaAceite = funilConviteAceite?.percentual ?? null;
  // Verificações sem aceite: mesma regra de sempre (categoria especial —
  // esgotou o teto de verificações da família convite/agendamento), agora
  // datada pela data REAL da última verificação (`verificacao_convite_em`,
  // já vinha no SELECT desta página via comSelectVerificacoesAceite — zero
  // request nova). Ver calcularVerificacoesSemAceiteNoPeriodo.
  const verificacoesSemAceitePeriodo = useMemo(
    () => calcularVerificacoesSemAceiteNoPeriodo(contatos, desde, ate),
    [contatos, desde, ate],
  );
  const verificacoesSemAceiteValor = todoOPeriodo
    ? verificacoesSemAceitePeriodo.totalSnapshot
    : verificacoesSemAceitePeriodo.noPeriodo;

  const buscaPeriodoDrillDown = todoOPeriodo
    ? { empresaId }
    : { empresaId, desde: desde.toISOString(), ate: ate.toISOString() };
  function buscaEstagioFunil(etapa: string) {
    return todoOPeriodo
      ? { etapa, empresaId }
      : { etapa, desde: desde.toISOString(), ate: ate.toISOString(), empresaId };
  }

  // Funil visual (Seção 6.2) — derivado do MESMO `funil` já calculado, nunca
  // uma segunda contagem: bar[i] = origem do par i (quem entrou em `de`); a
  // última barra = convertidos do último par (quem chegou ao estágio final).
  const etapasFunilVisual = useMemo(() => {
    if (funil.length === 0) return [];
    return [
      ...funil.map((f) => ({ etapa: f.de, valor: f.origem })),
      { etapa: funil[funil.length - 1].para, valor: funil[funil.length - 1].convertidos },
    ];
  }, [funil]);
  const maiorValorFunilVisual = Math.max(1, ...etapasFunilVisual.map((e) => e.valor));
  // Velocidade (Seção 6.4) — só eventos reais datados (Nível A/B), nunca uma
  // data reconstruída a partir do status atual. Escopado ao período
  // selecionado do mesmo jeito que o resto da aba (undefined = todo o
  // histórico, quando "Todo o período" está ativo).
  const periodoVelocidade = todoOPeriodo ? undefined : periodoFiltro;
  const tempoPermanenciaPorEtapa = useMemo(
    () => calcularTempoPermanenciaPorEtapa(sequencias, periodoVelocidade),
    [sequencias, periodoVelocidade],
  );
  const cicloComercial = useMemo(
    () => calcularCicloComercialMedio(sequencias, periodoVelocidade),
    [sequencias, periodoVelocidade],
  );
  const tempoAteAgendamento = useMemo(
    () =>
      calcularMedianaDiasEntreEventos(
        sequencias,
        "Convite enviado",
        "Em agendamento",
        periodoVelocidade,
      ),
    [sequencias, periodoVelocidade],
  );

  const valorContratado = useMemo(
    () =>
      negocios
        .filter((n) => isNegocioAtivo(n.status))
        .reduce((s, n) => s + (n.valor_total ?? 0), 0),
    [negocios],
  );
  const valorEmRenovacao = useMemo(
    () =>
      negocios
        .filter((n) => normalizarStatusNegocio(n.status) === "Em renovação")
        .reduce((s, n) => s + (n.valor_total ?? 0), 0),
    [negocios],
  );
  const valorEncerrado = useMemo(
    () =>
      negocios
        .filter((n) => normalizarStatusNegocio(n.status) === "Encerrado")
        .reduce((s, n) => s + (n.valor_total ?? 0), 0),
    [negocios],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Prospecção — cadência de aceite de conexão {contextoLabel} · {periodoLabel}
        </h2>
        <MetricRow cols="grid-cols-2 @lg:grid-cols-4">
          <Link to="/prospeccao-convites" search={buscaPeriodoDrillDown} className="block">
            <MetricTile
              label={todoOPeriodo ? "Convites Enviados" : "Convites enviados no período"}
              value={convitesValor}
              hint={
                todoOPeriodo
                  ? "Status atual: Convite enviado ou etapa posterior — nunca histórico"
                  : "Conta também quem foi perdido depois — evento datado, não status atual"
              }
              clicavel
            />
          </Link>
          <Link to="/prospeccao-aceites" search={buscaPeriodoDrillDown} className="block">
            <MetricTile
              label={todoOPeriodo ? "Convites aceitos" : "Convites aceitos no período"}
              value={aceitesValor}
              hint={
                todoOPeriodo
                  ? "Status atual: Conectado ou etapa posterior — nunca histórico"
                  : "Conta também quem foi perdido depois — evento datado, não status atual"
              }
              clicavel
            />
          </Link>
          <MetricTile
            label="Taxa de aceite"
            value={taxaAceite !== null ? `${taxaAceite.toFixed(1)}%` : "—"}
            hint={
              todoOPeriodo
                ? "De quem está hoje em Convite enviado ou além, quantos já estão em Conectado ou além"
                : "De quem recebeu convite dentro do período, quantos aceitaram depois (mesmo após o fim do período)"
            }
          />
          <MetricTile
            label="Verificações sem aceite"
            value={verificacoesSemAceiteValor}
            hint={
              todoOPeriodo
                ? "Estoque atual — esgotaram o teto de verificações e ainda não aceitaram"
                : "Cuja última verificação (a que encerrou a cadência) caiu dentro do período"
            }
          />
        </MetricRow>
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none hover:text-foreground">
            Como essa cadência é contada?
          </summary>
          <div className="mt-1.5 space-y-1.5">
            <p>Mostra quantos contatos já receberam um convite de conexão e quantos aceitaram.</p>
            <p>
              <strong className="text-foreground">Todo o período:</strong> conta pelo status ATUAL
              do contato, nunca pelo histórico — a cadência é sequencial (Não conectado → Convite
              enviado → Conectado → Em nutrição → Em agendamento → Agendado → Em proposta) e um
              status posterior sempre prova os anteriores. Um contato hoje em "Em nutrição" conta em
              "Convites Enviados" e "Convites aceitos"; um contato que já foi "Em agendamento" no
              passado mas regrediu hoje para "Convite enviado" conta só em "Convites Enviados" — o
              status atual é sempre a fonte da verdade, nunca um pico histórico.
            </p>
            <p>
              <strong className="text-foreground">Com um período específico selecionado</strong>, a
              régua muda para coorte histórica datada: "Convites enviados"/"Convites aceitos" contam
              quem tem uma DATA REAL desse evento dentro do período (nunca uma data inventada),
              inclusive quem avançou ou foi perdido depois — pergunta diferente de "Todo o período"
              (uma é sobre o AGORA, a outra é sobre um FATO histórico), nunca misturadas.
              "Verificações sem aceite" segue a mesma lógica de período, usando a data real da
              última verificação.
            </p>
            <p>
              <strong className="text-foreground">Taxa de aceite:</strong> não é a razão direta
              entre os dois números acima — é a mesma coorte/estoque já calculado na tabela "Estágio
              do funil" logo abaixo, para o par "Convite enviado → Conectado". Em "Todo o período":
              denominador = status atual "Convite enviado" ou além; numerador = dentre esses, status
              atual "Conectado" ou além — por construção da cadência sequencial, numerador é sempre
              um subconjunto do denominador, nunca passa de 100%.
            </p>
            <p>
              <strong className="text-foreground">Importante:</strong> é uma cadência separada do
              follow-up comercial (que aparece na aba Qualidade da Operação) — os dois nunca são
              somados.
            </p>
          </div>
        </details>
        {!todoOPeriodo &&
          (convitesPeriodo.semDataConhecida > 0 ||
            aceitesPeriodo.semDataConhecida > 0 ||
            verificacoesSemAceitePeriodo.semDataConhecida > 0) && (
            <p className="text-xs text-muted-foreground mt-1">
              + {convitesPeriodo.semDataConhecida} convite(s), {aceitesPeriodo.semDataConhecida}{" "}
              aceite(s) e {verificacoesSemAceitePeriodo.semDataConhecida} verificação(ões) sem uma
              data exata de quando isso aconteceu — por isso não entram nesta contagem por período
              (em "Todo o período" eles aparecem normalmente).
            </p>
          )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Funil de conversão {contextoLabel} · {periodoLabel}
        </h2>
        {temHistorico ? (
          <>
            <Card className="p-4">
              <div className="flex flex-col gap-1">
                {etapasFunilVisual.map((e, i) => {
                  // Integridade de navegação (auditoria sistêmica): "Convite
                  // enviado" e "Conectado" já têm drill-down PRÓPRIO e mais
                  // completo (/prospeccao-convites, /prospeccao-aceites — cobre
                  // literais legados que /estagio-funil não conhece) — mandar
                  // essas duas barras para lá em vez de /estagio-funil?etapa=...,
                  // que nem sequer reconhece esses dois valores (achado real:
                  // clicar nelas caía em "Link incompleto", pois `ETAPAS_VALIDAS`
                  // de estagio-funil.tsx nunca incluiu essas duas etapas — só as
                  // 4 que tinham CONFIG_POR_ETAPA próprio).
                  const barra = (
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className="w-28 shrink-0 truncate text-muted-foreground group-hover:text-foreground"
                        title={e.etapa}
                      >
                        {e.etapa}
                      </span>
                      <div className="flex-1 h-5 bg-muted rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-accent transition-all"
                          style={{ width: `${(e.valor / maiorValorFunilVisual) * 100}%` }}
                        />
                      </div>
                      <span className="w-10 shrink-0 text-right tabular-nums font-medium">
                        {e.valor}
                      </span>
                    </div>
                  );
                  const link =
                    e.etapa === "Convite enviado" ? (
                      <Link
                        to="/prospeccao-convites"
                        search={buscaPeriodoDrillDown}
                        className="block group"
                      >
                        {barra}
                      </Link>
                    ) : e.etapa === "Conectado" ? (
                      <Link
                        to="/prospeccao-aceites"
                        search={buscaPeriodoDrillDown}
                        className="block group"
                      >
                        {barra}
                      </Link>
                    ) : (
                      <Link
                        to="/estagio-funil"
                        search={buscaEstagioFunil(e.etapa)}
                        className="block group"
                      >
                        {barra}
                      </Link>
                    );
                  return (
                    <div key={e.etapa}>
                      {link}
                      {i < funil.length && (
                        <div className="pl-28 py-0.5 text-[11px] flex items-center gap-1 text-muted-foreground">
                          ↓{" "}
                          {funil[i].percentual != null ? `${funil[i].percentual.toFixed(0)}%` : "—"}{" "}
                          converteu para {funil[i].para}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
            <p className="text-xs text-muted-foreground mt-2">
              Cada barra representa uma etapa do funil{" "}
              {todoOPeriodo ? "(estoque acumulado)" : "(coorte do período)"}. A taxa abaixo indica a
              conversão para a etapa seguinte. Clique em uma etapa para ver os contatos
              correspondentes.
            </p>
          </>
        ) : (
          <SemHistoricoSuficiente periodoLabel={periodoLabel} />
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Velocidade {contextoLabel}
        </h2>
        {temHistorico ? (
          <>
            <MetricRow cols="grid-cols-1 @lg:grid-cols-2">
              <MetricTile
                label="Tempo até agendamento"
                value={
                  tempoAteAgendamento.medianaDias !== null
                    ? `${tempoAteAgendamento.medianaDias} dia(s)`
                    : "Sem histórico suficiente"
                }
                hint={
                  tempoAteAgendamento.amostra > 0
                    ? `Mediana · Convite enviado → Em agendamento · ${tempoAteAgendamento.amostra} contato(s)`
                    : "Nenhum contato com os dois eventos datados ainda"
                }
              />
              <MetricTile
                label="Ciclo comercial"
                value={
                  cicloComercial.mediana !== null
                    ? `${Math.round(cicloComercial.mediana)} dia(s)`
                    : "Sem histórico suficiente"
                }
                hint={
                  cicloComercial.quantidade > 0
                    ? `Mediana · primeiro ao último evento real · ${cicloComercial.quantidade} contato(s)`
                    : "Nenhum contato com 2+ eventos reais ainda"
                }
              />
            </MetricRow>
            {tempoPermanenciaPorEtapa.length > 0 && (
              <details className="mt-2 text-xs text-muted-foreground" open>
                <summary className="cursor-pointer select-none hover:text-foreground mb-1">
                  Tempo de permanência por etapa
                </summary>
                <Card>
                  <CardContent className="p-0">
                    {/* Estoque atual ("quantos estão nesta etapa agora") NÃO
                        entra aqui de propósito — é a pergunta do FUNIL, logo
                        acima nesta mesma aba. Esta tabela responde só "quanto
                        tempo leva para atravessar". */}
                    <p className="px-3 pt-3 text-xs text-muted-foreground">
                      Tempo mediano entre a entrada do contato em uma etapa e seu avanço para uma
                      etapa posterior. Considera apenas transições efetivamente concluídas.
                    </p>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="p-3">Etapa</th>
                          <th className="p-3">Tempo mediano</th>
                          <th className="p-3">Contatos que avançaram</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tempoPermanenciaPorEtapa.map((t) => (
                          <tr key={t.etapa} className="border-b last:border-0">
                            <td className="p-3">{t.etapa}</td>
                            <td className="p-3">{formatarDuracaoDias(t.medianaDias)}</td>
                            <td className="p-3">{t.avancaram}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              </details>
            )}
          </>
        ) : (
          <SemHistoricoSuficiente periodoLabel={periodoLabel} />
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Financeiro</h2>
        {/* Reestruturação de 2026-08-27: Negócio deixou de ter um par "em
            aberto/ganho" (só existe DEPOIS de uma Oportunidade ganha — não há
            mais um estágio "ainda não ganho" para Negócio). As 3 métricas
            refletem o CICLO CONTRATUAL (Ativo/Em renovação/Encerrado), nunca
            o par ganho/perdido de pré-venda (isso é de Oportunidade). */}
        {valorContratado === 0 && valorEmRenovacao === 0 && valorEncerrado === 0 ? (
          <EmptyState
            icon={Building2}
            title="Nenhum negócio com valor registrado ainda."
            description="Quando houver negócios ativos, em renovação ou encerrados, o valor de cada categoria aparece aqui."
          />
        ) : (
          <MetricRow cols="grid-cols-2 @lg:grid-cols-3">
            <MetricTile
              label="Valor contratado"
              value={formatMoeda(valorContratado)}
              tone="success"
              hint="Estoque atual — negócios Ativos + Em renovação"
            />
            <MetricTile
              label="Valor em renovação"
              value={formatMoeda(valorEmRenovacao)}
              hint="Estoque atual — não filtrado pelo período"
            />
            <MetricTile
              label="Valor encerrado"
              value={formatMoeda(valorEncerrado)}
              hint="Estoque atual — não filtrado pelo período"
            />
          </MetricRow>
        )}
      </section>

      <ModuloPerdas
        contatosPerdidos={todoOPeriodo ? perdidosPeriodo.totalSnapshot : perdidosPeriodo.noPeriodo}
        contatosPerdidosHint={
          todoOPeriodo
            ? "Estoque atual — status 'Perdido' hoje, mesmo sem data exata da perda"
            : "Perdidos com data real dentro do período selecionado"
        }
        porMotivoContatos={perdasContatos}
        oportunidadesPerdidas={oportunidadesPerdidas}
        porMotivoOportunidades={perdasOportunidades}
        negociosEncerrados={negociosEncerrados}
        porMotivoNegocios={encerramentosNegocios}
      />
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

/**
 * Perdas — módulo único com seletor (Seção 6.5 da auditoria: substitui os 3
 * cards gigantes lado a lado por UMA superfície com abas — Contatos/
 * Oportunidades/Negócios continuam populações independentes, nunca somadas;
 * o seletor só muda QUAL população é exibida por vez, nunca mistura). "Perdido"
 * mora aqui (Performance = resultado comercial), nunca em Qualidade dos Dados.
 */
function ModuloPerdas({
  contatosPerdidos,
  contatosPerdidosHint,
  porMotivoContatos,
  oportunidadesPerdidas,
  porMotivoOportunidades,
  negociosEncerrados,
  porMotivoNegocios,
}: {
  contatosPerdidos: number;
  contatosPerdidosHint: string;
  porMotivoContatos: Record<MotivoPerda, number>;
  oportunidadesPerdidas: number;
  porMotivoOportunidades: Record<MotivoPerda, number>;
  negociosEncerrados: number;
  porMotivoNegocios: Record<MotivoPerda, number>;
}) {
  const [entidade, setEntidade] = useState<"contatos" | "oportunidades" | "negocios">("contatos");
  const dados =
    entidade === "contatos"
      ? {
          total: contatosPerdidos,
          hint: contatosPerdidosHint,
          porMotivo: porMotivoContatos,
          linkTo: "/perdidos",
        }
      : entidade === "oportunidades"
        ? {
            total: oportunidadesPerdidas,
            hint: "Estoque atual — este dado não tem uma data de perda registrada",
            porMotivo: porMotivoOportunidades,
            linkTo: undefined,
          }
        : {
            total: negociosEncerrados,
            hint: "Estoque atual — este dado não tem uma data de encerramento registrada",
            porMotivo: porMotivoNegocios,
            linkTo: undefined,
          };
  return (
    <section>
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">Perdas</h2>
        <Tabs value={entidade} onValueChange={(v) => setEntidade(v as typeof entidade)}>
          <TabsList variant="segmented">
            <TabsTrigger variant="segmented" value="contatos">
              Contatos
            </TabsTrigger>
            <TabsTrigger variant="segmented" value="oportunidades">
              Oportunidades
            </TabsTrigger>
            <TabsTrigger variant="segmented" value="negocios">
              Negócios
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <CardMotivosPerda
        titulo={
          entidade === "contatos"
            ? "Contatos perdidos"
            : entidade === "oportunidades"
              ? "Oportunidades perdidas"
              : "Negócios encerrados"
        }
        contagemTotal={dados.total}
        hintContagem={dados.hint}
        porMotivo={dados.porMotivo}
        linkTo={dados.linkTo}
      />
    </section>
  );
}

function AbaOperacao({
  contatos,
  historico,
  execucoesCadencia,
  oportunidades,
  negocios,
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
  /** Follow-up pendente (correção de 2026-09-01, Seção 4.4/7): migrou de Qualidade dos
   * Dados para cá — é pendência operacional real (ação faltando), não problema de
   * integridade cadastral. */
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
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

  // Follow-up pendente de Oportunidades/Negócios (migrou de Qualidade dos
  // Dados, Seção 4.4/7 — pendência de AÇÃO, não de CADASTRO). Escopado a
  // etapa/status ATIVO de propósito: um registro já encerrado (Ganho/Perdido)
  // não precisa de follow-up nenhum — contá-lo infla a métrica com registros
  // que não representam uma pendência real. Sempre estoque atual, nunca
  // filtrado por período (mesma razão de "Saúde operacional atual" acima).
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
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Único bloco de "Pendências vencidas" nesta página (auditoria de
              redundância, 2026-09-03) — antes o total e o detalhamento por
              tipo apareciam como dois resumos separados (uma KpiRow + um Card
              logo abaixo repetindo os mesmos 2 números). Agora total e
              detalhamento vivem dentro do MESMO Card — um problema, um bloco. */}
          <Card className="overflow-hidden py-0">
            <Link to="/atividades" search={searchAtrasadas} className="block hover:bg-muted/60">
              <MetricTile
                label="Pendências vencidas"
                value={followupsComerciaisVencidos.length + verificacoesAceiteVencidas.length}
                tone={
                  followupsComerciaisVencidos.length + verificacoesAceiteVencidas.length > 0
                    ? "destructive"
                    : "default"
                }
                clicavel
              />
            </Link>
            <div className="divide-y divide-border border-t">
              <Link
                to="/atividades"
                search={{ ...searchAtrasadas, excluirAceite: true }}
                className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-muted/60"
              >
                <span className="text-muted-foreground">Follow-ups comerciais</span>
                <span className="font-medium tabular-nums">
                  {followupsComerciaisVencidos.length}
                </span>
              </Link>
              <Link
                to="/atividades"
                search={{ ...searchAtrasadas, acao: "verificar_aceite" }}
                className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-muted/60"
              >
                <span className="text-muted-foreground">Verificações de aceite</span>
                <span className="font-medium tabular-nums">
                  {verificacoesAceiteVencidas.length}
                </span>
              </Link>
            </div>
          </Card>
          <Card className="overflow-hidden py-0">
            <MetricTile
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
          </Card>
        </div>
      </section>

      {/* Sem próxima ação definida — centraliza Contatos/Oportunidades/Negócios
          num único lugar (auditoria de redundância, 2026-09-03): antes
          "Contatos ativos sem próxima ação" vivia sozinho em "Saúde
          operacional atual" (acima) enquanto Oportunidades/Negócios tinham
          sua própria seção "Follow-up pendente" — o mesmo problema
          fragmentado em 2 lugares da mesma aba. Contato, Oportunidade e
          Negócio continuam populações independentes — 3 cards, nunca um
          total somado entre entidades diferentes. */}
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Sem próxima ação definida
        </h2>
        <p className="text-xs text-muted-foreground mb-2">
          Registros ativos que ainda não têm uma próxima ação definida.
        </p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Card className="overflow-hidden py-0">
            <Link
              to="/contatos"
              search={{ view: "sem-proxima-acao" }}
              className="block hover:bg-muted/60"
            >
              <MetricTile
                label="Contatos sem próxima ação"
                value={semProximaAcao.length}
                tone={semProximaAcao.length > 0 ? "destructive" : "default"}
                clicavel
              />
            </Link>
          </Card>
          <ListaDrillDown
            titulo="Oportunidades sem próxima ação"
            itens={oportunidadesSemFollowup.map((o) => ({
              id: o.id,
              texto: `${o.etapa} · ${formatMoeda(o.valor_estimado ?? 0)}`,
            }))}
            vazio="Todas as oportunidades em aberto têm próxima ação definida."
            // Sem rota de detalhe por id (só existe o Kanban /oportunidades, não
            // filtrável) — sem `to`/`itemTo` para não fingir um destino exato que
            // não existe. Tabela ainda vazia (0 linhas) na base viva; ver relatório.
          />
          <ListaDrillDown
            titulo="Negócios sem próxima ação"
            itens={negociosSemProximaAcao.map((n) => ({
              id: n.id,
              texto: `${n.status} · ${formatMoeda(n.valor_total ?? 0)}`,
            }))}
            vazio="Todos os negócios em aberto têm próxima ação definida."
            to="/negocios"
            itemTo="/negocios/$id"
          />
        </div>
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Velocidade de progressão de etapa · {periodoLabel}
        </h2>
        {resolucoesCadencia.length === 0 ? (
          <Card>
            <CardContent className="py-4 text-xs text-muted-foreground leading-relaxed">
              Sem transições de status neste período — não é 0%, é que ainda não há dados
              suficientes para calcular.
            </CardContent>
          </Card>
        ) : (
          <>
            <MetricRow cols="grid-cols-1 @lg:grid-cols-2">
              <MetricTile
                label="Etapas resolvidas dentro da janela esperada"
                value={
                  taxaProgressaoDentroDaJanela !== null
                    ? `${taxaProgressaoDentroDaJanela.toFixed(1)}%`
                    : "—"
                }
                hint={`${resolucoesCadencia.length} transição(ões) de status no período`}
              />
              <MetricTile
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
            </MetricRow>
            <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
              Mostra se as etapas avançam dentro do prazo esperado — não mede se o responsável agiu
              a tempo (isso está em "Disciplina operacional" abaixo).
            </p>
          </>
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Disciplina operacional · {periodoLabel}
        </h2>
        {execucoesNoPeriodo.length === 0 ? (
          <Card>
            <CardContent className="py-4 text-xs text-muted-foreground leading-relaxed">
              Sem dados suficientes neste período. Este indicador mostra se cada verificação ou
              reagendamento foi feito no prazo, e só existe a partir de 25/08/2026.
              {inicioHistoricoConfiavel &&
                ` Histórico disponível desde ${new Date(inicioHistoricoConfiavel).toLocaleDateString("pt-BR")}, fora do período selecionado.`}
            </CardContent>
          </Card>
        ) : (
          <>
            <MetricRow cols="grid-cols-1 @lg:grid-cols-2">
              <MetricTile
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
              <MetricTile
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
            </MetricRow>
            <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
              Verificação de aceite e follow-up comercial nunca são somados num único número. "No
              prazo" inclui execuções antecipadas.
              {inicioHistoricoConfiavel &&
                ` Dados confiáveis desde ${new Date(inicioHistoricoConfiavel).toLocaleDateString("pt-BR")}.`}
            </p>
          </>
        )}
      </section>

      {topParados.length > 0 && (
        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-2">
            Permanência em etapas avançadas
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
            Ordenado pelos contatos há mais tempo parados nessas etapas.
            {semDataDeEntrada > 0 &&
              ` + ${semDataDeEntrada} contato(s) sem data confiável de entrada não entram neste ranking.`}
          </p>
        </section>
      )}

      <section>
        <div className="flex items-center justify-between mb-2 gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            Pendências críticas — atraso, estágio, prioridade, mais antigo primeiro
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
                  <TableHead>Prioridade</TableHead>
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
                    <TableCell className="text-sm text-muted-foreground">
                      {p.prioridade ?? "—"}
                    </TableCell>
                    <TableCell className="text-sm">{p.diasUteisAtraso}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
        <p className="text-xs text-muted-foreground mt-2">
          Aceite e follow-up aparecem juntos aqui só para triagem — cada linha mostra o tipo, os
          números nunca são somados.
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
 * contarNegociosEncerradosPorMotivo, nunca uma segunda). Por isso o cabeçalho
 * diz "ocorrência(s)", nunca "perdido(s)" — não é a mesma pergunta.
 */
function CardMotivosPerda({
  titulo,
  porMotivo,
  linkTo,
  contagemTotal,
  hintContagem,
}: {
  titulo: string;
  porMotivo: Record<MotivoPerda, number>;
  linkTo?: string;
  /** Contagem ÚNICA de registros perdidos (não ocorrências de motivo) — quando
   * informada, vira o número principal do card, com `hintContagem` embaixo;
   * a quebra por motivo continua mostrando "ocorrência(s)" (pergunta diferente,
   * ver comentário da função). Usada pelo ModuloPerdas (Performance Comercial). */
  contagemTotal?: number;
  hintContagem?: string;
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
          {contagemTotal === undefined && (
            <span className="text-xs text-muted-foreground font-normal">
              {total} ocorrência{total === 1 ? "" : "s"}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      {contagemTotal !== undefined && (
        <CardContent className="pt-0 pb-3">
          <div className="text-xl font-semibold tabular-nums text-destructive">{contagemTotal}</div>
          {hintContagem && (
            <div className="text-xs text-muted-foreground mt-0.5">{hintContagem}</div>
          )}
        </CardContent>
      )}
      <CardContent className={cn("space-y-2.5", contagemTotal !== undefined && "border-t pt-3")}>
        {contagemTotal !== undefined && (
          <div className="text-xs text-muted-foreground -mt-1 mb-1">
            Quebra por motivo — {total} ocorrência{total === 1 ? "" : "s"} (um registro pode ter
            mais de 1 motivo marcado)
          </div>
        )}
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

/**
 * QUALIDADE DOS DADOS — reconstrução de 2026-09-01 (Seção 8): esta aba passa
 * a conter EXCLUSIVAMENTE integridade cadastral. "Contatos perdidos" saiu de
 * vez (perda é resultado comercial — mora em Performance > Perdas, nunca
 * duplicado aqui). "Follow-up pendente" (Oportunidades/Negócios) saiu daqui
 * e foi para Operação — é pendência de AÇÃO, não de CADASTRO, por mais que a
 * versão anterior desta mesma auditoria tivesse justificado o oposto; a
 * distinção correta é: falta uma AÇÃO (Operação) vs. o DADO em si está
 * errado/incompleto/duplicado (Qualidade).
 *
 * "Cargo incompatível com SIMUL8" continua fora (correção anterior, mesma
 * auditoria): é sinal de fit/ICP comercial, não erro cadastral.
 */
function AbaQualidadeDados({
  contatos,
  contatosLoading,
  empresas,
  empresasLoading,
  historico,
  historicoError,
}: {
  contatos: ContatoIndicador[];
  contatosLoading: boolean;
  empresas: import("@/lib/crm/duplicadosEmpresas").EmpresaDuplicavel[];
  empresasLoading: boolean;
  /** Sempre GLOBAL (nunca escopado por empresa/período — mesma regra desta aba inteira). */
  historico: HistoricoRow[];
  historicoError: boolean;
}) {
  // "Reversão de etapa sem evidência de correção" (auditoria de métricas,
  // 2026-09-02) — sequências próprias, computadas a partir do `historico`
  // GLOBAL (nunca `historicoEscopo`, que é filtrado por empresa em
  // IndicadoresPage — esta aba nunca aplica esse filtro, mesmo princípio já
  // documentado no topo do arquivo). Mesmo padrão de AbaOperacao (que também
  // computa suas próprias sequências a partir de um `historico` recebido).
  const statusAtualReal = useMemo(() => new Map(contatos.map((c) => [c.id, c.status])), [contatos]);
  const sequenciasQualidade = useMemo(
    () => agruparHistoricoPorContato(historico, statusAtualReal),
    [historico, statusAtualReal],
  );
  const sequenciasPorContatoQualidade = useMemo(
    () => new Map(sequenciasQualidade.map((s) => [s.contatoId, s])),
    [sequenciasQualidade],
  );
  const reversoesEtapa = useMemo(
    () => identificarReversoesDeEtapa(contatos, sequenciasPorContatoQualidade),
    [contatos, sequenciasPorContatoQualidade],
  );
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

  // "Status não reconhecido" — contato cujo `status` bruto não bate nenhum
  // alias oficial (normalizarStatusAbordagem cai no fallback "Não conectado"
  // em TODO cálculo do CRM, silenciosamente — ver isStatusAbordagemReconhecido
  // em situacao.ts). Sinal de correção real (dado legado/erro de import).
  const contatosStatusNaoReconhecido = useMemo(
    () => contatos.filter((c) => !isStatusAbordagemReconhecido(c.status)),
    [contatos],
  );
  const contatosSemResponsavel = useMemo(
    () => contatos.filter((c) => !c.responsavel_id),
    [contatos],
  );
  const empresaNomePorId = useMemo(() => new Map(empresas.map((e) => [e.id, e.nome])), [empresas]);

  // Tabela única "Pendências de qualidade" (Seção 8.1) — substitui os 2 pares
  // de ListaDrillDown separados (Cobertura/Consistência) por UMA superfície
  // filtrável. Duplicidade FICA FORA desta tabela de propósito: duplicidade é
  // GRUPO (2+ registros por achado), nunca 1 problema = 1 linha como aqui —
  // forçar os grupos numa tabela por-registro perderia a comparação lado a
  // lado que /duplicados já faz bem; continua como KPI + link-out abaixo.
  // "Severidade" (sugerida no pedido) foi OMITIDA: não existe régua de
  // severidade definida para "sem responsável"/"status inválido" hoje — nunca
  // inventar 3 níveis arbitrários (Alta/Média/Baixa) sem uma decisão de
  // produto por trás. Ver relatório final, "pontos que exigem decisão humana".
  type FiltroQualidade = "todos" | "responsavel" | "status" | "reversao";
  const [filtroQualidade, setFiltroQualidade] = useState<FiltroQualidade>("todos");
  const pendenciasQualidade = useMemo(() => {
    const deResponsavel = contatosSemResponsavel.map((c) => ({
      id: c.id,
      registro: c.nome,
      empresa: c.empresa_id ? (empresaNomePorId.get(c.empresa_id) ?? "—") : "—",
      problema: "Sem responsável comercial definido",
      tipo: "responsavel" as const,
    }));
    const deStatus = contatosStatusNaoReconhecido.map((c) => ({
      id: c.id,
      registro: c.nome,
      empresa: c.empresa_id ? (empresaNomePorId.get(c.empresa_id) ?? "—") : "—",
      problema: `Status "${c.status}" não reconhecido`,
      tipo: "status" as const,
    }));
    // "Reversão de etapa sem evidência de correção" — nunca afirma que foi um
    // erro: só informa o fato observável (pico real + data, status atual
    // abaixo dele) para revisão humana. Ver identificarReversoesDeEtapa.
    const deReversao = reversoesEtapa.map((r) => ({
      id: r.contato.id,
      registro: r.contato.nome,
      empresa: r.contato.empresa_id ? (empresaNomePorId.get(r.contato.empresa_id) ?? "—") : "—",
      problema: `Chegou a "${r.picoComprovado}" em ${new Date(r.dataPico).toLocaleDateString("pt-BR")}, hoje em "${r.statusAtual}" — sem evidência de correção ou reabertura`,
      tipo: "reversao" as const,
    }));
    const todas = [...deResponsavel, ...deStatus, ...deReversao];
    return filtroQualidade === "todos" ? todas : todas.filter((p) => p.tipo === filtroQualidade);
  }, [
    contatosSemResponsavel,
    contatosStatusNaoReconhecido,
    reversoesEtapa,
    empresaNomePorId,
    filtroQualidade,
  ]);

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Duplicidades</h2>
        <p className="text-xs text-muted-foreground mb-2">
          Registros que precisam de revisão por duplicidade.
        </p>
        {/* UMA contagem por entidade (auditoria de redundância, 2026-09-03) —
            para o usuário, "confirmado" e "possível" não são categorias
            diferentes, são a mesma inconsistência exigindo revisão. Somar os
            dois níveis é seguro porque são MUTUAMENTE EXCLUSIVOS por
            construção: cada grupo nasce de uma união (union-find, ver
            `Uniao`/`UniaoBusca` em duplicados.ts/duplicadosEmpresas.ts), então
            um mesmo contato/empresa nunca pertence a dois grupos — logo nunca
            é contado duas vezes aqui. A classificação interna (confirmado/
            provável/possível/ambíguo) continua existindo e é usada na tela de
            revisão (/duplicados) para ajudar a decisão humana — só não
            fragmenta mais o KPI principal desta página. */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Card className="overflow-hidden py-0">
            {contatosLoading ? (
              <MetricTile label="Contatos duplicados" value="…" />
            ) : (
              <Link to="/duplicados" className="block hover:bg-muted/60">
                <MetricTile
                  label="Contatos duplicados"
                  value={
                    porNivelContatos.confirmado.contatosEnvolvidos +
                    porNivelContatos.possivel.contatosEnvolvidos
                  }
                  tone={
                    porNivelContatos.confirmado.contatosEnvolvidos +
                      porNivelContatos.possivel.contatosEnvolvidos >
                    0
                      ? "destructive"
                      : "default"
                  }
                  clicavel
                />
              </Link>
            )}
          </Card>
          <Card className="overflow-hidden py-0">
            {empresasLoading ? (
              <MetricTile label="Empresas duplicadas" value="…" />
            ) : (
              <Link
                to="/duplicados"
                search={{ aba: "empresas" }}
                className="block hover:bg-muted/60"
              >
                <MetricTile
                  label="Empresas duplicadas"
                  value={
                    porNivelEmpresas.confirmado.empresasEnvolvidas +
                    porNivelEmpresas.possivel.empresasEnvolvidas
                  }
                  tone={
                    porNivelEmpresas.confirmado.empresasEnvolvidas +
                      porNivelEmpresas.possivel.empresasEnvolvidas >
                    0
                      ? "destructive"
                      : "default"
                  }
                  clicavel
                />
              </Link>
            )}
          </Card>
        </div>
        {nenhumaDuplicidade && (
          <EmptyState
            icon={ShieldCheck}
            title="Nenhuma duplicidade detectada."
            description="A régua de deduplicação não encontrou grupos suspeitos na base atual."
          />
        )}
      </section>

      <section>
        <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
          <div>
            <h2 className="text-sm font-medium text-muted-foreground">Pendências de qualidade</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Contatos sem responsável, com status fora da lista oficial, ou com uma etapa anterior
              que o status atual não confirma mais — não significa erro, só pede revisão humana.
            </p>
          </div>
          <Tabs
            value={filtroQualidade}
            onValueChange={(v) => setFiltroQualidade(v as FiltroQualidade)}
          >
            <TabsList variant="filter">
              <TabsTrigger variant="filter" value="todos">
                Todos (
                {contatosSemResponsavel.length +
                  contatosStatusNaoReconhecido.length +
                  reversoesEtapa.length}
                )
              </TabsTrigger>
              <TabsTrigger variant="filter" value="responsavel">
                Responsável ({contatosSemResponsavel.length})
              </TabsTrigger>
              <TabsTrigger variant="filter" value="status">
                Status ({contatosStatusNaoReconhecido.length})
              </TabsTrigger>
              <TabsTrigger variant="filter" value="reversao">
                Reversão de etapa ({historicoError ? "?" : reversoesEtapa.length})
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        {historicoError && (
          <p className="text-destructive text-xs mb-2">
            Não foi possível carregar o histórico — "Reversão de etapa" fica indisponível até
            funcionar de novo (nunca mostrada como zero).
          </p>
        )}
        {contatosLoading ? (
          <p className="text-xs text-muted-foreground">Carregando…</p>
        ) : pendenciasQualidade.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="Nenhuma pendência de qualidade neste filtro."
            description="Todo contato tem responsável definido, status reconhecido e nenhuma reversão de etapa sem evidência de correção."
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <div className="max-h-96 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Registro</TableHead>
                      <TableHead>Empresa</TableHead>
                      <TableHead>Problema</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Ação</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pendenciasQualidade.map((p) => (
                      <TableRow key={`${p.tipo}-${p.id}`}>
                        <TableCell className="text-sm">{p.registro}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{p.empresa}</TableCell>
                        <TableCell className="text-sm">{p.problema}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {p.tipo === "responsavel"
                            ? "Responsável"
                            : p.tipo === "status"
                              ? "Status"
                              : "Reversão de etapa"}
                        </TableCell>
                        <TableCell className="text-sm">
                          <Link
                            to="/contatos/$id"
                            params={{ id: p.id }}
                            className="hover:underline hover:text-accent"
                          >
                            Abrir contato
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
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
      description={`Depende do histórico de mudanças de status, e ainda não há nenhuma transição registrada em "${periodoLabel}". Os números aparecem aqui conforme o histórico for sendo criado.`}
    />
  );
}

// `Kpi`/`KpiRow` migraram para o componente compartilhado `MetricTile`/
// `MetricRow` (refatoração de design system, 2026-09-04) — consolidação com
// o mesmo padrão usado no Dashboard (antes `KpiCard`/`KpiSection` locais a
// cada arquivo). Ver import no topo do arquivo.

/**
 * Tabela compacta de drill-down — mostra EXATAMENTE os registros do array recebido
 * (nunca uma segunda consulta/régua).
 *
 * `itemTo` (correção de 2026-08-31, auditoria de exatidão dos drill-downs): quando a
 * rota de detalhe do registro existe (`/contatos/$id`, `/negocios/$id`), cada item
 * linka para O SEU PRÓPRIO registro — não mais um `to` genérico único compartilhado
 * por todos os itens E pela linha de overflow "+N outros", que levava para uma
 * página não filtrada e não batia com o "clique → exatamente N registros" exigido.
 * `to` continua existindo só como destino OPCIONAL de navegação secundária (ex.:
 * "+N outros" quando a lista passa de 50, ou uma página que já É a população exata
 * como /perdidos e /sem-responsavel) — nunca a prova de exatidão em si, que agora é
 * a própria lista renderizada + o link individual.
 */
function ListaDrillDown({
  titulo,
  itens,
  vazio,
  to,
  itemTo,
}: {
  titulo: string;
  itens: { id: string; texto: string }[];
  vazio: string;
  to?: string;
  itemTo?: "/contatos/$id" | "/negocios/$id";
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
                {itemTo ? (
                  <Link
                    to={itemTo}
                    params={{ id: item.id }}
                    className="hover:text-accent hover:underline"
                  >
                    {item.texto}
                  </Link>
                ) : to ? (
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
                + {itens.length - 50} outro(s){" "}
                {to ? (
                  <>
                    — ver lista completa{" "}
                    <Link to={to} className="underline hover:text-accent">
                      em {to}
                    </Link>
                  </>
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
