import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_EM_AGENDAMENTO } from "@/lib/crm/situacao";

// Destino do card "Em agendamento" do Dashboard/Controle BI (renomeado de "Em
// conversa" e RESTRITO em 2026-08-20, a pedido explícito do usuário): só o
// status oficial "Em agendamento", SEM "Agendado"/"Em proposta" (que agora
// têm telas/cards próprios). Precisa usar exatamente STATUS_EM_AGENDAMENTO
// (nunca uma cópia) para o total desta lista nunca divergir do número
// mostrado no card. URL mantida (/em-conversa) por estabilidade de link.
export const Route = createFileRoute("/em-conversa")({
  component: () => (
    <ContatosDedicatedView
      title="Contatos em agendamento"
      description="Contatos com agendamento comercial em curso (status 'Em agendamento')."
      emptyTitle="Nenhum contato em agendamento no momento."
      emptyDescription="Nenhum contato está em agendamento no momento."
      aplicarCriterio={(q) => q.in("status", STATUS_EM_AGENDAMENTO)}
    />
  ),
});
