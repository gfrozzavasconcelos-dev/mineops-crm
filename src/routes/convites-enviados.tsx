import { createFileRoute } from "@tanstack/react-router";
import { HistoricoEtapaView } from "@/components/indicadores/HistoricoEtapaView";

/**
 * "Convites enviados" (2026-08-22, achado real — pedido explícito): antes
 * filtrava só quem está HOJE no status literal "Convite enviado" (aguardando
 * aceite), divergindo do card homônimo de Indicadores Comerciais (aba Funil
 * & Conversão), que conta o estoque ACUMULADO — todo contato que um dia SAIU
 * de "Não conectado" para "Convite enviado" desde o início da operação
 * comercial, mesmo quem avançou além ou foi perdido depois. Os dois cards são
 * a mesma pergunta e nunca devem divergir — corrigido reusando aqui a MESMA
 * régua (HistoricoEtapaView sem `periodo` = estoque acumulado via
 * filtrarContatosQueAlcancaramEtapa, indicadores.ts).
 *
 * Quem está literalmente "Convite enviado" HOJE, aguardando aceite, continua
 * disponível — é o card "Verificações sem aceite" do Dashboard.
 */
export const Route = createFileRoute("/convites-enviados")({
  component: () => (
    <HistoricoEtapaView
      titulo="Convites enviados"
      descricao="Todo contato que já saiu de 'Não conectado' para 'Convite enviado' em algum momento desde o início da operação comercial — mesmo quem avançou além ou foi perdido depois. Mesmo total do card 'Convites enviados' do Dashboard e de Indicadores Comerciais."
      etapa="Convite enviado"
      colunaData="Recebeu o convite em"
      emptyDescription="Nenhum contato recebeu convite de conexão ainda."
    />
  ),
});
