import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_ABORDAGEM_COMERCIAL_INDETERMINADA } from "@/lib/crm/situacao";

/**
 * D9 — abordagem INDETERMINADA: houve comunicação, mas o registro não diz o
 * teor. Não é "não abordado" nem "abordado".
 *
 * Esta fila existe justamente para não desaparecer. Tratá-la como "sem
 * abordagem" faria o operador abordar de novo quem talvez já tenha sido
 * abordado; tratá-la como "abordado" faria desistir de quem nunca recebeu
 * proposta nenhuma. A saída é registrar a interação canônica e resolver a
 * dúvida — não escolher um dos dois lados no escuro.
 */
export const Route = createFileRoute("/abordagem-indeterminada")({
  component: () => (
    <ContatosDedicatedView
      title="Abordagem indeterminada"
      description="Houve comunicação, mas o registro não diz se foi abordagem comercial. Registre a interação canônica no contato para resolver a dúvida."
      emptyTitle="Nenhuma abordagem indeterminada."
      emptyDescription="Todo contato com comunicação registrada tem o teor identificado."
      aplicarCriterio={(q) => q.in("status", STATUS_ABORDAGEM_COMERCIAL_INDETERMINADA)}
    />
  ),
});
