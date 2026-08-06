import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_SEM_ABORDAGEM_COMERCIAL } from "@/lib/crm/situacao";

/**
 * D9 — SEM abordagem comercial. Inclui deliberadamente quem já foi convidado,
 * conectado e até recebeu apresentação: nada disso é uma proposta comercial.
 *
 * A lista é DERIVADA (STATUS_SEM_ABORDAGEM_COMERCIAL = oficiais menos
 * confirmada menos indeterminada), nunca escrita à mão — um status novo entra
 * aqui sozinho em vez de sumir das três telas.
 */
export const Route = createFileRoute("/sem-abordagem-comercial")({
  component: () => (
    <ContatosDedicatedView
      title="Sem abordagem comercial"
      description="Nenhuma proposta comercial objetiva foi feita. Convite, conexão e apresentação enviada continuam aqui — não são abordagem."
      emptyTitle="Todos os contatos já foram abordados ou estão indeterminados."
      emptyDescription="Nenhum contato está sem abordagem comercial."
      aplicarCriterio={(q) => q.in("status", STATUS_SEM_ABORDAGEM_COMERCIAL)}
    />
  ),
});
