import { createFileRoute } from "@tanstack/react-router";
import { EmpresasDedicatedView } from "@/components/empresas/EmpresasDedicatedView";
import { isEmpresaSemContatos } from "@/lib/crm/situacao";

export const Route = createFileRoute("/empresas-sem-contatos")({
  component: () => (
    <EmpresasDedicatedView
      title="Empresas sem contatos"
      description="Empresas cadastradas sem nenhum contato associado."
      emptyTitle="Nenhuma empresa sem contatos."
      emptyDescription="Todas as empresas cadastradas já possuem ao menos um contato."
      criterio={isEmpresaSemContatos}
    />
  ),
});
