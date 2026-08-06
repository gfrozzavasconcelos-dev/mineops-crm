import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";

/**
 * Conectados que ainda NÃO receberam nenhuma mensagem — a fila mais acionável
 * da operação: o custo do convite já foi pago e o canal está aberto.
 *
 * Critério = status exatamente "Conectado". Os status seguintes da cadência
 * (1ª/2ª mensagem em diante) significam que a mensagem já saiu.
 */
export const Route = createFileRoute("/conectados-sem-mensagem")({
  component: () => (
    <ContatosDedicatedView
      title="Conectados sem mensagem"
      description="Convite aceito e nenhuma mensagem enviada ainda. O canal está aberto e o custo do convite já foi pago."
      emptyTitle="Nenhum conectado sem mensagem."
      emptyDescription="Todos os contatos conectados já receberam pelo menos uma mensagem."
      aplicarCriterio={(q) => q.eq("status", "Conectado")}
    />
  ),
});
