import { createFileRoute } from "@tanstack/react-router";
import { PageShell, PageHeader } from "@/components/PageShell";
import { EmptyState } from "@/components/EmptyState";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { HistoricoEtapaView } from "@/components/indicadores/HistoricoEtapaView";
import { AlertTriangle } from "lucide-react";

type EtapaFunilPeriodo = "Em nutrição" | "Em agendamento" | "Em proposta" | "Perdido";

const CONFIG_POR_ETAPA: Record<
  EtapaFunilPeriodo,
  {
    titulo: string;
    descricaoPeriodo: string;
    descricaoAcumulado: string;
    colunaData: string;
    emptyDescription: string;
  }
> = {
  "Em nutrição": {
    titulo: "Em nutrição",
    descricaoPeriodo:
      "Contatos cuja primeira passagem real por 'Em nutrição' caiu dentro do período selecionado — mesmo contato do card \"Em nutrição\" da aba Funil & Conversão.",
    descricaoAcumulado:
      'Todos os contatos que já alcançaram \'Em nutrição\' em algum momento — comprovado por uma linha real de histórico ou, quando essa linha não existe, pelo próprio status atual (nunca uma data inventada). Mesmo total do card "Em nutrição" em "Todo o período".',
    colunaData: "Entrou em nutrição em",
    emptyDescription: "Nenhum contato alcançou 'Em nutrição'.",
  },
  "Em agendamento": {
    titulo: "Em agendamento",
    descricaoPeriodo:
      "Contatos cuja primeira passagem real por 'Em agendamento' caiu dentro do período selecionado — mesmo contato do card \"Em agendamento\" da aba Funil & Conversão.",
    descricaoAcumulado:
      'Todos os contatos que já alcançaram \'Em agendamento\' em algum momento — comprovado por uma linha real de histórico ou, quando essa linha não existe, pelo próprio status atual (nunca uma data inventada). Mesmo total do card "Em agendamento" em "Todo o período".',
    colunaData: "Entrou em agendamento em",
    emptyDescription: "Nenhum contato alcançou 'Em agendamento'.",
  },
  "Em proposta": {
    titulo: "Em proposta",
    descricaoPeriodo:
      "Contatos cuja primeira passagem real por 'Em proposta' caiu dentro do período selecionado — mesmo contato do card \"Em proposta\" da aba Funil & Conversão.",
    descricaoAcumulado:
      'Todos os contatos que já alcançaram \'Em proposta\' em algum momento — comprovado por uma linha real de histórico ou, quando essa linha não existe, pelo próprio status atual (nunca uma data inventada). Mesmo total do card "Em proposta" em "Todo o período".',
    colunaData: "Entrou em proposta em",
    emptyDescription: "Nenhum contato alcançou 'Em proposta'.",
  },
  Perdido: {
    titulo: "Contatos perdidos",
    descricaoPeriodo:
      'Contatos perdidos DENTRO do período selecionado (data real da perda, registrada no histórico) — mesmo contato do card "Contatos perdidos" da aba Funil & Conversão. Para filtros de motivo/responsável/follow-up, use a página /perdidos.',
    descricaoAcumulado:
      'Todos os contatos hoje com status \'Perdido\' — comprovado por uma linha real de histórico ou, quando essa linha não existe, pelo próprio status atual (nunca uma data inventada, nunca subcontado). Mesmo total do card "Contatos perdidos" em "Todo o período". Para filtros de motivo/responsável/follow-up, use a página /perdidos.',
    colunaData: "Perdido em",
    emptyDescription: "Nenhum contato foi perdido.",
  },
};

const ETAPAS_VALIDAS = new Set<string>(Object.keys(CONFIG_POR_ETAPA));

type Search = { etapa?: string; desde?: string; ate?: string; empresaId?: string };

/**
 * Drill-down por trás dos cards "Em nutrição"/"Em agendamento"/"Em
 * proposta"/"Contatos perdidos" (Controle BI, Funil & Conversão) — rota
 * única parametrizada por `etapa` (em vez de 4 rotas quase idênticas, ver
 * /prospeccao-convites e /prospeccao-aceites para o padrão de rota dedicada
 * por etapa, usado ali por serem só 2 casos com textos bem diferentes).
 * `desde`/`ate` vêm do MESMO período selecionado no card (nunca um período
 * próprio); em "Todo o período" o card já não os envia — sinal para esta
 * página cair no modo ACUMULADO (estoque total, ver HistoricoEtapaView sem
 * `periodo`), nunca uma segunda régua que possa divergir do número clicado
 * (achado de 2026-08-22: o card de "Todo o período" mostrava só a fração
 * COM data conhecida, escondendo quem só tem o status atual como evidência —
 * "Contatos perdidos" parecia subcontar o total real de perdidos do CRM).
 */
export const Route = createFileRoute("/estagio-funil")({
  component: EstagioFunilPage,
  validateSearch: (search: Record<string, unknown>): Search => ({
    etapa: typeof search.etapa === "string" ? search.etapa : undefined,
    desde: typeof search.desde === "string" ? search.desde : undefined,
    ate: typeof search.ate === "string" ? search.ate : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
  }),
});

function EstagioFunilPage() {
  const { etapa, desde, ate, empresaId } = Route.useSearch();

  if (!etapa || !ETAPAS_VALIDAS.has(etapa)) {
    return (
      <PageShell>
        <PageHeader title="Estágio do funil" actions={<VoltarDashboardButton />} />
        <EmptyState
          icon={AlertTriangle}
          title="Link incompleto."
          description="Volte para Indicadores Comerciais e clique novamente no card — falta a etapa nesta URL."
        />
      </PageShell>
    );
  }

  const config = CONFIG_POR_ETAPA[etapa as EtapaFunilPeriodo];
  // `desde`/`ate` só vêm preenchidos quando o card foi clicado com um período
  // ESPECÍFICO selecionado (não "Todo o período") — nesse caso o drill-down é
  // datado (mesma régua de calcularEntradasEtapaNoPeriodo). Sem eles, o card de
  // origem já mostrava o estoque ACUMULADO (comprovado + sem data conhecida,
  // nunca subcontado) — aqui vira a mesma lista completa via
  // filtrarContatosQueAlcancaramEtapa (HistoricoEtapaView sem `periodo`), nunca
  // uma segunda régua que poderia divergir do número clicado.
  const temPeriodo = !!desde && !!ate;
  return (
    <HistoricoEtapaView
      titulo={temPeriodo ? `${config.titulo} no período` : `${config.titulo} — todo o período`}
      descricao={temPeriodo ? config.descricaoPeriodo : config.descricaoAcumulado}
      etapa={etapa}
      colunaData={config.colunaData}
      emptyDescription={config.emptyDescription}
      empresaId={empresaId}
      periodo={temPeriodo ? { desde: new Date(desde!), ate: new Date(ate!) } : undefined}
    />
  );
}
