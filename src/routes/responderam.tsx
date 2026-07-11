import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_CONVERSA_ATIVA } from "@/lib/crm/situacao";

export const Route = createFileRoute("/responderam")({
  component: () => (
    <ContatosDedicatedView
      title="Contatos que responderam"
      description="Contatos em conversa ativa — responderam, avançaram para e-mail, apresentação, reunião ou oportunidade."
      emptyTitle="Nenhum contato respondeu ainda."
      emptyDescription="Nenhum contato está em conversa ativa no momento."
      aplicarCriterio={(q) => q.in("status", STATUS_CONVERSA_ATIVA)}
    />
  ),
});
