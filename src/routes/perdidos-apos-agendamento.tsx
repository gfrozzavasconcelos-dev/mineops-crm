import { createFileRoute } from "@tanstack/react-router";
import { HistoricoEtapaView } from "@/components/indicadores/HistoricoEtapaView";

/**
 * Card do Dashboard (2026-08-22, pedido explícito): contatos que JÁ tinham
 * alcançado "Em agendamento" — o estágio mais avançado da cadência de
 * abordagem, "quase fechando" — e foram perdidos depois. Sinal de perda mais
 * grave que "nunca chegou a agendar": aqui o contato chegou perto do
 * fechamento e caiu.
 *
 * Reusa a MESMA régua de passagem comprovada + reversão
 * (filtrarContatosQueAlcancaramEtapa/etapaAindaValida, indicadores.ts) do
 * card "Em agendamento" da aba Funil & Conversão — nunca uma segunda régua:
 * quem reverteu para uma etapa anterior ANTES de ser perdido (ex.: voltou
 * para "Não conectado" e só depois foi perdido) não conta aqui, a régua de
 * reversão já trata isso. `filtroAdicional` só restringe aos que, dentre os
 * que alcançaram "Em agendamento", estão hoje "Perdido" — nunca reimplementa
 * a comprovação da etapa.
 */
export const Route = createFileRoute("/perdidos-apos-agendamento")({
  component: () => (
    <HistoricoEtapaView
      titulo="Perdidos após agendamento"
      descricao="Contatos que chegaram a 'Em agendamento' — comprovado por uma linha real de histórico — e depois foram perdidos, sem antes reverter para uma etapa anterior. Sinal de perda mais grave: chegaram perto do fechamento."
      etapa="Em agendamento"
      colunaData="Alcançou 'Em agendamento' em"
      emptyDescription="Nenhum contato perdido havia chegado a 'Em agendamento'."
      filtroAdicional={(item) => item.comprovado && item.contato.status === "Perdido"}
    />
  ),
});
