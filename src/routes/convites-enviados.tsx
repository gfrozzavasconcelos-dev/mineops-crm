import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";

export const Route = createFileRoute("/convites-enviados")({
  component: () => (
    <ContatosDedicatedView
      title="Convites enviados"
      description="Contatos com convite de conexão enviado, aguardando aceite."
      emptyTitle="Nenhum convite enviado."
      emptyDescription="Não há contatos com convite de conexão pendente no momento."
      aplicarCriterio={(q) => q.eq("status", "Convite enviado")}
    />
  ),
});
