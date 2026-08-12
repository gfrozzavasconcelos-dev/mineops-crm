import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_EM_CONVERSA } from "@/lib/crm/situacao";

// Destino do card "Em conversa" do Dashboard — régua ESTRITA desde 2026-08-12
// (redefinição a pedido do diretor comercial): só os 3 status oficiais de
// estágio avançado do funil, SEM nenhum legado. Precisa usar exatamente
// STATUS_EM_CONVERSA (nunca uma cópia) para o total desta lista nunca
// divergir do número mostrado no card.
export const Route = createFileRoute("/em-conversa")({
  component: () => (
    <ContatosDedicatedView
      title="Contatos em conversa"
      description="Contatos em estágio avançado do funil: agendamento em curso, reunião agendada ou proposta em curso."
      emptyTitle="Nenhum contato em conversa no momento."
      emptyDescription="Nenhum contato está em agendamento, agendado ou em proposta no momento."
      aplicarCriterio={(q) => q.in("status", STATUS_EM_CONVERSA)}
    />
  ),
});
