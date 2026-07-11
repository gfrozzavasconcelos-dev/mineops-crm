import { createFileRoute } from "@tanstack/react-router";
import { EmpresasDedicatedView } from "@/components/empresas/EmpresasDedicatedView";
import { isEmpresaSemAbordagem } from "@/lib/crm/situacao";

export const Route = createFileRoute("/empresas-sem-abordagem")({
  component: () => (
    <EmpresasDedicatedView
      title="Empresas sem abordagem"
      description="Empresas com contatos cadastrados, mas nenhum contato abordado ainda."
      emptyTitle="Nenhuma empresa sem abordagem."
      emptyDescription="Todas as empresas com contatos cadastrados já tiveram ao menos uma abordagem."
      criterio={isEmpresaSemAbordagem}
    />
  ),
});
