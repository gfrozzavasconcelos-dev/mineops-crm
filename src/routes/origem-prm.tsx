import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { FONTE_PRM_MINITAB } from "@/lib/crm/constants";

/**
 * Leads recebidos pelo PRM da Minitab — não são prospecção ativa da EC
 * Projetos, e por isso a abordagem é outra: o lead já demonstrou interesse por
 * um canal do parceiro.
 */
export const Route = createFileRoute("/origem-prm")({
  component: () => (
    <ContatosDedicatedView
      title="Leads do PRM Minitab"
      description="Leads recebidos pelo PRM da Minitab, não prospectados ativamente pela EC Projetos."
      emptyTitle="Nenhum lead do PRM Minitab."
      emptyDescription="Nenhum contato tem essa origem registrada."
      aplicarCriterio={(q) => q.eq("fonte", FONTE_PRM_MINITAB)}
    />
  ),
});
