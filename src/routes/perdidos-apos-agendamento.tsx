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
      // colunaData omitido de propósito (pedido de UI/UX, 2026-09-09): a
      // coluna "Alcançou 'Em agendamento' em" deixou de ocupar espaço nesta
      // tabela. O dado (`data`) continua carregado e decidindo a ordenação
      // "mais recente primeiro" das linhas — só a coluna some (ver
      // HistoricoEtapaView, `colunaData` opcional).
      emptyDescription="Nenhum contato perdido havia chegado a 'Em agendamento'."
      filtroAdicional={(item) => item.comprovado && item.contato.status === "Perdido"}
      // Pergunta genuinamente histórica ("alcançou 'Em agendamento' um dia,
      // comprovado por histórico real, e foi perdido depois") — nunca
      // respondida pelo status atual sozinho (um contato Perdido não está em
      // nenhuma etapa da cadência ativa). Ver doc de `fonteAcumulado` em
      // HistoricoEtapaView.tsx (auditoria de fechamento da cadência,
      // 2026-09-04, segunda revisão — "Todo o período" do FUNIL virou
      // status-atual, mas esta feature não é o funil).
      fonteAcumulado="historico"
    />
  ),
});
