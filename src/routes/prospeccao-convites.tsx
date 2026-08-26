import { createFileRoute } from "@tanstack/react-router";
import { HistoricoEtapaView } from "@/components/indicadores/HistoricoEtapaView";

type Search = { empresaId?: string };

/**
 * Drill-down do card "Convites enviados" (Controle BI, Funil & Conversão) —
 * MESMA régua de `filtrarContatosQueAlcancaramEtapa(..., "Convite enviado")`
 * usada pelo número do card (indicadores.ts), nunca uma segunda consulta.
 * Inclui quem foi perdido depois de já ter recebido o convite (2026-08-20).
 */
export const Route = createFileRoute("/prospeccao-convites")({
  component: ProspeccaoConvitesPage,
  validateSearch: (search: Record<string, unknown>): Search => ({
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
  }),
});

function ProspeccaoConvitesPage() {
  const { empresaId } = Route.useSearch();
  return (
    <HistoricoEtapaView
      titulo="Convites enviados"
      descricao="Todo contato que já recebeu um convite de conexão em algum momento, mesmo quem foi perdido depois."
      etapa="Convite enviado"
      colunaData="Data do convite"
      emptyDescription="Nenhum contato recebeu convite de conexão ainda."
      empresaId={empresaId}
    />
  );
}
