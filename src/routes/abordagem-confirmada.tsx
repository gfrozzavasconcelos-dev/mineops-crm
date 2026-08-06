import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_ABORDAGEM_COMERCIAL_CONFIRMADA } from "@/lib/crm/situacao";

/**
 * D9 — abordagem comercial CONFIRMADA. Só status que provam que uma proposta
 * objetiva foi feita: reunião (agendada ou realizada), oportunidade criada,
 * cliente. Convite, conexão e apresentação nunca entram aqui.
 *
 * Filtro no SERVIDOR pela mesma lista que o card do Dashboard conta — sem isso
 * o card contaria a base inteira e a lista mostraria só a página carregada.
 */
export const Route = createFileRoute("/abordagem-confirmada")({
  component: () => (
    <ContatosDedicatedView
      title="Abordagem comercial confirmada"
      description="Contatos em que uma proposta comercial objetiva foi comprovadamente feita (reunião, oportunidade ou cliente). Apresentação enviada NÃO conta como abordagem."
      emptyTitle="Nenhuma abordagem comercial confirmada."
      emptyDescription="Nenhum contato chegou a reunião, oportunidade ou cliente."
      aplicarCriterio={(q) => q.in("status", STATUS_ABORDAGEM_COMERCIAL_CONFIRMADA)}
    />
  ),
});
