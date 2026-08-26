import { createFileRoute } from "@tanstack/react-router";
import { HistoricoEtapaView } from "@/components/indicadores/HistoricoEtapaView";

type Search = { empresaId?: string };

/**
 * Drill-down do card "Aceites" (Controle BI, Funil & Conversão) — MESMA
 * régua de `filtrarContatosQueAlcancaramEtapa(..., "Conectado")` usada pelo
 * número do card (indicadores.ts), nunca uma segunda consulta. Inclui quem
 * foi perdido depois de já ter aceitado a conexão, e quem só tem um literal
 * LEGADO no histórico ("Em conversa"/"Respondeu" — pré-reestruturação) que
 * só existe pós-conexão (2026-08-20).
 */
export const Route = createFileRoute("/prospeccao-aceites")({
  component: ProspeccaoAceitesPage,
  validateSearch: (search: Record<string, unknown>): Search => ({
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
  }),
});

function ProspeccaoAceitesPage() {
  const { empresaId } = Route.useSearch();
  return (
    <HistoricoEtapaView
      titulo="Aceites"
      descricao="Todo contato que já chegou a Conectado (ou etapa posterior) em algum momento, mesmo quem foi perdido depois."
      etapa="Conectado"
      colunaData="Data do aceite"
      emptyDescription="Nenhum contato aceitou a conexão ainda."
      empresaId={empresaId}
    />
  );
}
