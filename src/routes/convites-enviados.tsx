import { createFileRoute } from "@tanstack/react-router";
import { HistoricoEtapaView } from "@/components/indicadores/HistoricoEtapaView";

/**
 * "Convites enviados" — drill-down do card homônimo do Dashboard e de
 * Indicadores Comerciais ("Todo o período"), mesma régua nos três lugares,
 * nunca divergem. REGRA DE NEGÓCIO CONFIRMADA (auditoria de fechamento da
 * cadência, 2026-09-04, segunda revisão): conta pelo status ATUAL do
 * contato — "Convite enviado" ou qualquer etapa posterior da cadência
 * (Conectado, Em nutrição, Em agendamento, Agendado, Em proposta) — nunca
 * por histórico/evento antigo (`HistoricoEtapaView` sem `periodo`, default
 * `fonteAcumulado="statusAtual"`).
 *
 * Quem está literalmente "Convite enviado" HOJE, aguardando aceite, continua
 * disponível — é o card "Verificações sem aceite" do Dashboard.
 */
export const Route = createFileRoute("/convites-enviados")({
  component: () => (
    <HistoricoEtapaView
      titulo="Convites enviados"
      descricao="Status atual 'Convite enviado' ou qualquer etapa posterior da cadência (Conectado, Em nutrição, Em agendamento, Agendado, Em proposta) — mesmo total do card 'Convites enviados' do Dashboard e de Indicadores Comerciais."
      etapa="Convite enviado"
      colunaData="Recebeu o convite em"
      emptyDescription="Nenhum contato recebeu convite de conexão ainda."
    />
  ),
});
