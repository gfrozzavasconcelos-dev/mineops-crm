import { createFileRoute } from "@tanstack/react-router";
import { EmpresasDedicatedView } from "@/components/empresas/EmpresasDedicatedView";
import { isEmpresaSemConversaAtiva } from "@/lib/crm/situacao";

export const Route = createFileRoute("/empresas-sem-conversa")({
  component: () => (
    <EmpresasDedicatedView
      title="Empresas sem conversa ativa"
      description="Empresas sem nenhum contato em conversa comercial ativa no momento."
      emptyTitle="Nenhuma empresa sem conversa ativa."
      emptyDescription="Todas as empresas têm ao menos um contato em conversa ativa."
      criterio={isEmpresaSemConversaAtiva}
    />
  ),
});
