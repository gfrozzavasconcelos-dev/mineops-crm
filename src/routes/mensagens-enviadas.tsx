import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_MENSAGEM_OU_ALEM } from "@/lib/crm/situacao";

export const Route = createFileRoute("/mensagens-enviadas")({
  component: () => (
    <ContatosDedicatedView
      title="Mensagens enviadas"
      description="Contatos que já receberam ao menos uma mensagem (ou avançaram além disso na conversa)."
      emptyTitle="Nenhuma mensagem enviada ainda."
      emptyDescription="Nenhum contato avançou além do convite de conexão no momento."
      aplicarCriterio={(q) => q.in("status", STATUS_MENSAGEM_OU_ALEM)}
    />
  ),
});
