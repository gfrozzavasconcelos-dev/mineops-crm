import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_INDICA_RESPOSTA_EXPLICITA } from "@/lib/crm/situacao";

export const Route = createFileRoute("/em-conversa")({
  component: () => (
    <ContatosDedicatedView
      title="Contatos em conversa"
      description="Contatos cujo próprio status comprova resposta ou conversa comercial explícita (Em conversa, Respondeu)."
      emptyTitle="Nenhum contato em conversa no momento."
      emptyDescription="Nenhum contato respondeu ou está em conversa no momento."
      aplicarCriterio={(q) => q.in("status", STATUS_INDICA_RESPOSTA_EXPLICITA)}
    />
  ),
});
