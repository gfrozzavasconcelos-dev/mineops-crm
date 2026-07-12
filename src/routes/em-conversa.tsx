import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_CONVERSA_ATIVA } from "@/lib/crm/situacao";

export const Route = createFileRoute("/em-conversa")({
  component: () => (
    <ContatosDedicatedView
      title="Contatos em conversa"
      description="Contatos em conversa comercial ativa (respondeu, e-mail enviado, apresentação, follow-up, reunião, oportunidade criada)."
      emptyTitle="Nenhum contato em conversa no momento."
      emptyDescription="Nenhum contato está em conversa ativa no momento."
      aplicarCriterio={(q) => q.in("status", STATUS_CONVERSA_ATIVA)}
    />
  ),
});
