import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";

/**
 * Contatos sem responsável — ninguém responde por eles.
 *
 * É o maior buraco operacional da base hoje (3.063 de 3.165 na volumetria de
 * 2026-08-05) e a razão pela qual o registro de interação BLOQUEIA quando não
 * há responsável: foi assim que a base ficou órfã.
 */
export const Route = createFileRoute("/sem-responsavel")({
  component: () => (
    <ContatosDedicatedView
      title="Contatos sem responsável"
      description="Nenhum responsável atribuído — ninguém responde por estes contatos, e nenhuma interação pode ser registrada neles."
      emptyTitle="Todo contato tem responsável."
      emptyDescription="Nenhum contato está sem responsável atribuído."
      aplicarCriterio={(q) => q.is("responsavel_id", null)}
    />
  ),
});
