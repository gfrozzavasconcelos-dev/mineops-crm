import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Building2,
  Users,
  MessageCircle,
  Target,
  AlertTriangle,
  ChevronRight,
  ListChecks,
  Handshake,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  agruparHistoricoPorContato,
  filtrarContatosQueAlcancaramEtapa,
  type TransicaoStatus,
} from "@/lib/crm/indicadores";
import { hojeISO } from "@/lib/crm/atividades";
import { STATUS_NEGOCIO_EM_ABERTO } from "@/lib/crm/negocios";
import { ETAPAS_REUNIAO, ETAPAS_PROPOSTA_NEGOCIACAO } from "@/hooks/useAtividadesData";
import {
  construirParametrosDashboardAgregado,
  type ValoresDistintosDashboard,
  type KpisAgregadosDashboard,
} from "@/lib/crm/dashboardAgregacao";
import { MinitabSimboloIcon } from "@/components/comercial/OrigemLeadBadge";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

// Contato só precisa de id+status neste arquivo desde a agregação server-side
// (2026-08-26, fecha o P1 "Dashboard carrega tabelas inteiras e agrega no
// cliente" da auditoria Raio-X) — os dois únicos cálculos que ainda precisam
// de linha-a-linha de contato são "Convites enviados"/"Perdidos após
// agendamento" (dependem da SEQUÊNCIA real de historico_transicoes_status,
// nunca uma contagem simples por status — ver dashboardAgregacao.ts para o
// porquê disso não foi movido para SQL). Todo o resto (empresas, tarefas,
// oportunidades, negócios inteiros, e a maioria dos campos de contato) saiu
// daqui — agora vem pronto de dashboard_kpis_agregados.
type ContatoMin = { id: string; status: string };
// Usada só pelo card "Oportunidades abertas"/resumo de atividades — bate com
// a régua de /oportunidades?view=abertas e da central de Atividades. Passada
// como PARÂMETRO para a RPC (nunca reimplementada em SQL) — ver
// construirParametrosDashboardAgregado.
const ETAPAS_ATIVIDADE_OPORTUNIDADE = [...ETAPAS_REUNIAO, ...ETAPAS_PROPOSTA_NEGOCIACAO];

/**
 * Duas consultas independentes: `contatosQ` (só id+status, para
 * Convites/Perdidos) e `agregadosQ` (todo o resto — 1 RPC de 2 chamadas:
 * domínio real de valores + agregação). Uma falha em `agregadosQ` nunca
 * derruba os 2 cards que só dependem de `contatosQ`+`historicoQ` (Convites
 * enviados/Perdidos após agendamento), e vice-versa — mesmo princípio de
 * isolamento por card já usado antes (QueryState/KpiCard abaixo).
 */
// Chaves em array ["dashboard", "<entidade>"] (em vez de uma string só
// "dashboard-<entidade>") de propósito: assim, qc.invalidateQueries({ queryKey:
// ["dashboard"] }), já chamado em 13 pontos do app após mutações, invalida
// tudo de uma vez por prefixo.
function useDashboardData() {
  const contatosQ = useQuery({
    // Chave PRÓPRIA ("dashboard","contatos-status"), nunca ["dashboard","contatos"]
    // — essa outra chave é de empresas/index.tsx (contatosStatus, select bem mais
    // largo: status,prioridade,proximo_followup,empresa_id + verificações). TanStack
    // Query dedupe só pela CHAVE, nunca pelo select (mesma classe de bug já
    // documentada em useResponsavelAtual/useRegistrarInteracao.ts) — reaproveitar a
    // chave de empresas/index.tsx aqui faria uma tela "vencer" a outra e a
    // perdedora ler um shape sem os campos que precisa. Achado desta auditoria
    // (2026-08-26): antes da agregação server-side as duas telas de propósito
    // COMPARTILHAVAM a mesma chave e o mesmo select largo; ao estreitar o select
    // do Dashboard para id+status sem trocar a chave, isso teria virado
    // exatamente essa colisão silenciosa.
    queryKey: ["dashboard", "contatos-status"],
    queryFn: () => fetchAllRows<ContatoMin>("contatos", "id,status"),
  });
  const agregadosQ = useQuery({
    queryKey: ["dashboard", "agregados"],
    queryFn: async () => {
      const { data: distintos, error: erroDistintos } = await supabase.rpc(
        "dashboard_valores_distintos",
      );
      if (erroDistintos) throw erroDistintos;
      const params = construirParametrosDashboardAgregado(
        distintos as unknown as ValoresDistintosDashboard,
        hojeISO(),
        ETAPAS_ATIVIDADE_OPORTUNIDADE,
        STATUS_NEGOCIO_EM_ABERTO,
      );
      const { data, error } = await supabase.rpc("dashboard_kpis_agregados", params as never);
      if (error) throw error;
      return data as unknown as KpisAgregadosDashboard;
    },
  });
  return { contatosQ, agregadosQ };
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  to,
  search,
  error,
  loading,
  secondaryIcon,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number | string;
  hint?: string;
  tone?: "default" | "success" | "warning" | "destructive";
  to?: string;
  search?: Record<string, string>;
  /** true quando a consulta da qual este card depende falhou — mostra "Erro" em vez de um número, nunca "0" falso. */
  error?: boolean;
  /** true enquanto a consulta da qual este card depende ainda está carregando — mostra um skeleton em vez de "0". */
  loading?: boolean;
  /** Selo/miniatura adicional ao lado do ícone principal (ex.: logo da Minitab no card "Leads do PRM Minitab") — nunca substitui o ícone, só complementa. */
  secondaryIcon?: React.ReactNode;
}) {
  const toneClass = error
    ? "text-destructive"
    : tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning-foreground"
        : tone === "destructive"
          ? "text-destructive"
          : "text-primary";
  // Célula de uma métrica dentro da superfície de KpiSection (redesign
  // "Precision Enterprise", 2026-08-23) — antes cada KpiCard era um <Card>
  // próprio (borda + sombra individuais); "Base comercial"/"Abordagem e
  // engajamento"/etc viravam uma grade de 2-4 caixinhas competindo por
  // atenção (cardização). Agora é uma célula sem borda/sombra própria dentro
  // de UMA superfície compartilhada por seção — a separação vem de
  // `divide-*` no grid pai, nunca de um retângulo por métrica.
  const cell = (
    <div
      className={cn(
        "flex h-full items-center justify-between gap-2 p-3",
        to && "cursor-pointer transition-colors hover:bg-muted/60",
      )}
    >
      <div className="min-w-0">
        <div className="truncate text-xs text-muted-foreground">{label}</div>
        {loading ? (
          <Skeleton className="mt-1 h-6 w-10" />
        ) : (
          <div
            className={cn("mt-0.5 text-xl font-semibold leading-7", toneClass)}
            title={
              error ? "Não foi possível carregar este dado — tente atualizar a página." : undefined
            }
          >
            {error ? "Erro" : value}
          </div>
        )}
        {hint && !error && !loading && (
          <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {secondaryIcon}
        <Icon className={cn("h-4 w-4", toneClass)} />
      </div>
    </div>
  );
  if (!to) return cell;
  return (
    <Link to={to} search={search} className="block h-full" title="Clique para ver detalhes">
      {cell}
    </Link>
  );
}

/** Superfície única de agrupamento de indicadores (redesign "Precision
 * Enterprise") — as métricas filhas (KpiCard) são só células com divisores
 * internos, nunca cards individuais; reduz a "cardização" da grade de KPIs
 * sem remover nenhuma informação. */
function KpiSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="mb-3 overflow-hidden py-0">
      <div className="border-b border-border px-3.5 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-3 sm:divide-y-0 lg:grid-cols-5">
        {children}
      </div>
    </Card>
  );
}

/**
 * Cards em destaque da rotina comercial diária — "Atividades de hoje" e
 * "Atividades atrasadas" são contadores SEPARADOS (nunca uma soma dos dois),
 * cada um levando à view correspondente em /atividades (?view=hoje /
 * ?view=atrasadas), para que a contagem aqui sempre bata com a lista aberta
 * ao clicar (ver getResumoAtividades em atividades.ts).
 */
function CardAtividadesJanela({
  titulo,
  descricao,
  valor,
  tone,
  to,
  search,
  error,
  loading,
}: {
  titulo: string;
  descricao: string;
  valor: number;
  tone: "accent" | "destructive";
  to: string;
  search?: Record<string, string>;
  error?: boolean;
  loading?: boolean;
}) {
  const toneClass = tone === "destructive" ? "text-destructive" : "text-accent";
  const bgClass =
    tone === "destructive"
      ? "border-destructive/30 bg-destructive/5"
      : "border-accent/40 bg-accent/5";
  const iconBgClass = tone === "destructive" ? "bg-destructive/10" : "bg-accent/15";
  return (
    <Link
      to={to}
      search={search}
      className="block"
      title={`Clique para ver ${titulo.toLowerCase()}`}
    >
      <Card className={`transition-colors hover:shadow-sm cursor-pointer h-full ${bgClass}`}>
        <CardContent className="p-3 flex items-center gap-4">
          <div
            className={`h-11 w-11 rounded-md flex items-center justify-center shrink-0 ${iconBgClass}`}
          >
            <ListChecks className={`h-5 w-5 ${toneClass}`} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold">{titulo}</div>
            <div className="text-xs text-muted-foreground">{descricao}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {loading ? (
              <Skeleton className="h-7 w-8" />
            ) : (
              <div className={`text-2xl font-semibold ${error ? "text-destructive" : toneClass}`}>
                {error ? "Erro" : valor}
              </div>
            )}
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

/** Linha compacta e clicável da seção "Ações prioritárias" — substitui o gráfico de funil. */
function PriorityActionRow({
  icon: Icon,
  label,
  description,
  value,
  tone,
  to,
  search,
  error,
  loading,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  description: string;
  value: number;
  tone?: "default" | "warning" | "destructive";
  to: string;
  search?: Record<string, string>;
  /** true quando a consulta da qual esta linha depende falhou — mostra "Erro" em vez de um número. */
  error?: boolean;
  /** true enquanto a consulta da qual esta linha depende ainda está carregando. */
  loading?: boolean;
}) {
  const toneClass = error
    ? "text-destructive"
    : tone === "warning"
      ? "text-warning-foreground"
      : tone === "destructive"
        ? "text-destructive"
        : "text-primary";
  const iconBgClass =
    tone === "warning"
      ? "bg-warning/15"
      : tone === "destructive"
        ? "bg-destructive/10"
        : "bg-accent/10";
  return (
    <Link
      to={to}
      search={search}
      className="flex items-center gap-3 py-2 first:pt-0 last:pb-0 hover:bg-muted/50 -mx-1 px-1 rounded-md transition-colors group"
      title="Clique para ver detalhes"
    >
      <div
        className={`h-8 w-8 rounded-md flex items-center justify-center shrink-0 ${iconBgClass}`}
      >
        <Icon className={`h-4 w-4 ${toneClass}`} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground truncate">{description}</div>
      </div>
      {loading ? (
        <Skeleton className="h-6 w-8 shrink-0" />
      ) : (
        <div className={`text-xl font-semibold shrink-0 ${toneClass}`}>
          {error ? "Erro" : value}
        </div>
      )}
      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function Dashboard() {
  const { contatosQ, agregadosQ } = useDashboardData();

  if (contatosQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar contatos:", contatosQ.error);
  if (agregadosQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar KPIs agregados:", agregadosQ.error);

  // Nenhuma consulta com erro cai em valor vazio/zero silenciosamente — os
  // dados abaixo só servem para cálculo seguro; a exibição de cada card usa
  // as flags *Falhou para mostrar "Erro" em vez de fingir que o valor é 0
  // (ver KpiCard/PriorityActionRow).
  const contatos = contatosQ.data ?? [];
  const contatosFalhou = contatosQ.isError;
  const contatosCarregando = contatosQ.isLoading;
  const agregados = agregadosQ.data;
  const agregadosFalhou = agregadosQ.isError;
  const agregadosCarregando = agregadosQ.isLoading;
  // "Convites enviados"/"Perdidos após agendamento" dependem de contatos+histórico;
  // todo o resto depende só de `agregados` — cada card mostra "Erro" apenas quando
  // a consulta da qual ele realmente depende falhou (nunca as duas juntas por
  // segurança, para uma falha isolada nunca escurecer cards que não dependem dela).
  const atividadesFalhou = agregadosFalhou;
  const atividadesCarregando = agregadosCarregando;
  const empresasAgrupadasFalhou = agregadosFalhou;
  const empresasAgrupadasCarregando = agregadosCarregando;
  const oportunidadesAbertasFalhou = agregadosFalhou;
  const oportunidadesAbertasCarregando = agregadosCarregando;
  const altaPrioridadeFalhou = agregadosFalhou;
  const altaPrioridadeCarregando = agregadosCarregando;

  const tentarNovamente = () => {
    if (contatosFalhou) contatosQ.refetch();
    if (agregadosFalhou) agregadosQ.refetch();
    if (historicoFalhou) historicoQ.refetch();
  };

  // Histórico de transições — usado só por "Convites enviados"/"Perdidos após
  // agendamento" (estoque acumulado, precisa da SEQUÊNCIA real de eventos, não
  // uma contagem simples — por isso não foi movido para dashboard_kpis_agregados,
  // ver dashboardAgregacao.ts). Buscado por completo — conferido ao vivo (achado
  // de 2026-08-22): a tabela inteira cabe numa única página de 1000 linhas.
  const historicoQ = useQuery({
    queryKey: ["dashboard", "historico"],
    queryFn: () =>
      fetchAllRows<TransicaoStatus>(
        "historico_transicoes_status",
        "contato_id,status_anterior,status_novo,data_transicao",
      ),
  });
  const historicoFalhou = historicoQ.isError;
  const historicoCarregando = historicoQ.isLoading;
  const sequenciasPorContato = useMemo(() => {
    const statusAtualReal = new Map(contatos.map((c) => [c.id, c.status]));
    const sequencias = agruparHistoricoPorContato(historicoQ.data ?? [], statusAtualReal);
    return new Map(sequencias.map((s) => [s.contatoId, s]));
  }, [contatos, historicoQ.data]);

  // "Convites enviados" (2026-08-22, achado real — pedido explícito): usa o
  // estoque ACUMULADO — todo contato que um dia SAIU de "Não conectado" para
  // "Convite enviado", mesmo quem avançou além ou foi perdido depois — MESMA
  // régua do card "Convites enviados" de Indicadores Comerciais
  // (filtrarContatosQueAlcancaramEtapa, indicadores.ts), os dois nunca divergem.
  const convitesEnviados = useMemo(
    () =>
      filtrarContatosQueAlcancaramEtapa(contatos, sequenciasPorContato, "Convite enviado").length,
    [contatos, sequenciasPorContato],
  );
  // "Perdidos após agendamento" (card, 2026-08-22, pedido explícito): dos
  // contatos hoje "Perdido", quantos JÁ tinham alcançado "Em agendamento" —
  // sinal de perda mais grave que "nunca chegou a agendar".
  const perdidosAposAgendamento = useMemo(() => {
    const contatosPerdidosMin = contatos.filter((c) => c.status === "Perdido");
    return filtrarContatosQueAlcancaramEtapa(
      contatosPerdidosMin,
      sequenciasPorContato,
      "Em agendamento",
    ).filter((item) => item.comprovado).length;
  }, [contatos, sequenciasPorContato]);

  return (
    <PageShell>
      <PageHeader title="Dashboard" description="Visão geral da operação comercial do SIMUL8." />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        <CardAtividadesJanela
          titulo="Atividades de hoje"
          descricao="Ações comerciais previstas para hoje."
          tone="accent"
          valor={agregados?.atividades_hoje ?? 0}
          to="/atividades-hoje"
          error={atividadesFalhou}
          loading={atividadesCarregando}
        />
        <CardAtividadesJanela
          titulo="Atividades atrasadas"
          descricao="Tarefas, mensagens e ações comerciais com prazo anterior a hoje."
          tone="destructive"
          valor={agregados?.atividades_atrasadas ?? 0}
          to="/atividades-atrasadas"
          error={atividadesFalhou}
          loading={atividadesCarregando}
        />
      </div>

      {/* /atividades (central que une contato/tarefa/oportunidade numa só agenda)
          existia sem nenhum ponto de entrada no app — nem sidebar, nem link, nem
          card (achado da auditoria global). Corrigido com o mínimo necessário:
          link contextual ao lado das duas visões-irmãs (hoje/atrasadas), sem
          adicionar item de sidebar (essas duas também não têm um). */}
      <div className="mb-3 -mt-1.5">
        <Link
          to="/atividades"
          className="text-xs text-muted-foreground hover:text-accent hover:underline"
        >
          Ver central de atividades (contatos, tarefas e oportunidades) →
        </Link>
      </div>

      {(contatosFalhou || agregadosFalhou || historicoFalhou) && (
        <div className="flex items-center gap-2 text-sm px-3 py-2 rounded-md bg-destructive/10 text-destructive border border-destructive/30 mb-3">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            Não foi possível carregar{" "}
            {[
              contatosFalhou && "contatos",
              agregadosFalhou && "indicadores agregados",
              historicoFalhou && "histórico",
            ]
              .filter(Boolean)
              .join(", ")}{" "}
            agora — os cards afetados mostram "Erro" em vez de um número. O restante do Dashboard
            continua correto.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={tentarNovamente}
            className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10"
          >
            Tentar novamente
          </Button>
        </div>
      )}

      <Card className="mb-3">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Ações prioritárias</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          <PriorityActionRow
            icon={ListChecks}
            label="Atividades de hoje"
            tone="default"
            description="Ações comerciais previstas para hoje"
            value={agregados?.atividades_hoje ?? 0}
            to="/atividades-hoje"
            error={atividadesFalhou}
            loading={atividadesCarregando}
          />
          <PriorityActionRow
            icon={AlertTriangle}
            label="Atividades atrasadas"
            tone="destructive"
            description="Tarefas, mensagens e ações comerciais com prazo anterior a hoje"
            value={agregados?.atividades_atrasadas ?? 0}
            to="/atividades-atrasadas"
            error={atividadesFalhou}
            loading={atividadesCarregando}
          />
          <PriorityActionRow
            icon={Building2}
            label="Sem abordagem"
            tone="warning"
            description="Empresas com contatos mapeados fora de nutrição"
            value={agregados?.empresas_sem_abordagem ?? 0}
            to="/empresas"
            search={{ view: "sem-abordagem" }}
            error={empresasAgrupadasFalhou}
            loading={empresasAgrupadasCarregando}
          />
          <PriorityActionRow
            icon={Building2}
            label="Empresas não mapeadas"
            tone="warning"
            description="Status 'Mapeada' ainda não marcado"
            value={agregados?.empresas_nao_mapeadas ?? 0}
            to="/empresas"
            search={{ view: "nao-mapeadas" }}
            error={agregadosFalhou}
            loading={agregadosCarregando}
          />
          <PriorityActionRow
            icon={Users}
            label="Alta prioridade"
            tone="destructive"
            description="Registros comerciais prioritários que exigem atenção"
            value={
              (agregados?.alta_prioridade_contatos ?? 0) +
              (agregados?.alta_prioridade_empresas ?? 0) +
              (agregados?.alta_prioridade_tarefas ?? 0)
            }
            to="/alta-prioridade"
            error={altaPrioridadeFalhou}
            loading={altaPrioridadeCarregando}
          />
          <PriorityActionRow
            icon={Target}
            label="Oportunidades abertas"
            tone="default"
            description="Oportunidades comerciais em andamento"
            value={agregados?.oportunidades_abertas ?? 0}
            to="/oportunidades"
            search={{ view: "abertas" }}
            error={oportunidadesAbertasFalhou}
            loading={oportunidadesAbertasCarregando}
          />
        </CardContent>
      </Card>

      <KpiSection title="Base comercial">
        <KpiCard
          icon={Building2}
          label="Empresas"
          value={agregados?.total_empresas ?? 0}
          to="/empresas"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
        <KpiCard
          icon={Users}
          label="Contatos"
          value={agregados?.total_contatos ?? 0}
          to="/contatos"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
      </KpiSection>

      <KpiSection title="Abordagem e engajamento">
        <KpiCard
          icon={Users}
          label="Convites enviados"
          value={convitesEnviados}
          to="/convites-enviados"
          error={contatosFalhou || historicoFalhou}
          loading={contatosCarregando || historicoCarregando}
        />
        <KpiCard
          icon={MessageCircle}
          label="Abordados"
          value={agregados?.mensagens_enviadas ?? 0}
          to="/mensagens-enviadas"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
      </KpiSection>

      <KpiSection title="Controle de contatos">
        <KpiCard
          icon={MessageCircle}
          label="Em agendamento"
          value={agregados?.contatos_em_agendamento ?? 0}
          tone="success"
          to="/em-conversa"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Perdidos após agendamento"
          value={perdidosAposAgendamento}
          tone="destructive"
          to="/perdidos-apos-agendamento"
          error={contatosFalhou || historicoFalhou}
          loading={contatosCarregando || historicoCarregando}
        />
      </KpiSection>

      <KpiSection title="Cobertura e origem">
        <KpiCard
          icon={AlertTriangle}
          label="Verificações sem aceite"
          value={agregados?.verificacoes_sem_aceite ?? 0}
          tone="warning"
          to="/atividades-atrasadas"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
        <KpiCard
          icon={Users}
          label="Leads do PRM Minitab"
          value={agregados?.leads_prm ?? 0}
          to="/origem-prm"
          error={agregadosFalhou}
          loading={agregadosCarregando}
          secondaryIcon={<MinitabSimboloIcon tamanho={16} />}
        />
      </KpiSection>

      <KpiSection title="Empresas — abordagem e conexão">
        <KpiCard
          icon={AlertTriangle}
          label="Empresas sem abordagem"
          value={agregados?.empresas_sem_abordagem ?? 0}
          tone="warning"
          to="/empresas"
          search={{ view: "sem-abordagem" }}
          error={empresasAgrupadasFalhou}
          loading={empresasAgrupadasCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Empresas sem conexão"
          value={agregados?.empresas_sem_conexao ?? 0}
          tone="warning"
          to="/empresas"
          search={{ view: "sem-conexao" }}
          error={empresasAgrupadasFalhou}
          loading={empresasAgrupadasCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Empresas sem agendamento"
          value={agregados?.empresas_sem_agendamento ?? 0}
          tone="warning"
          to="/empresas"
          search={{ view: "sem-agendamento" }}
          error={empresasAgrupadasFalhou}
          loading={empresasAgrupadasCarregando}
        />
        <KpiCard
          icon={Building2}
          label="Empresas não mapeadas"
          value={agregados?.empresas_nao_mapeadas ?? 0}
          tone="warning"
          to="/empresas"
          search={{ view: "nao-mapeadas" }}
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
      </KpiSection>

      <KpiSection title="Oportunidades e negócios">
        <KpiCard
          icon={Target}
          label="Oportunidades"
          value={agregados?.oportunidades_abertas ?? 0}
          tone="success"
          to="/oportunidades"
          search={{ view: "abertas" }}
          error={oportunidadesAbertasFalhou}
          loading={oportunidadesAbertasCarregando}
        />
        <KpiCard
          icon={Handshake}
          label="Negócios"
          value={agregados?.negocios_ativos ?? 0}
          tone="success"
          to="/negocios"
          search={{ view: "valor-em-aberto" }}
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
      </KpiSection>
    </PageShell>
  );
}
