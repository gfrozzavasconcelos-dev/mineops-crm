import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_MENSAGEM_OU_ALEM } from "@/lib/crm/situacao";

export const Route = createFileRoute("/mensagens-enviadas")({
  component: () => (
    <ContatosDedicatedView
      title="Abordados"
      description="Contatos já abordados — receberam ao menos uma mensagem (ou avançaram além disso na conversa)."
      emptyTitle="Nenhum contato abordado ainda."
      emptyDescription="Nenhum contato avançou além do convite de conexão no momento."
      aplicarCriterio={(q) => q.in("status", STATUS_MENSAGEM_OU_ALEM)}
    />
  ),
});
