import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";

export const Route = createFileRoute("/alta-prioridade-sem-abordagem")({
  component: () => (
    <ContatosDedicatedView
      title="Alta prioridade sem abordagem"
      description="Contatos prioritários que ainda não receberam a primeira abordagem comercial."
      emptyTitle="Nenhum contato de alta prioridade pendente."
      emptyDescription="Todos os contatos de alta prioridade já foram abordados."
      aplicarCriterio={(q) => q.eq("prioridade", "Alta").eq("status", "Não abordado")}
    />
  ),
});
