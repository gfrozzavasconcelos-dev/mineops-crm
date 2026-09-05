import { createFileRoute } from "@tanstack/react-router";
import { HistoricoEtapaView } from "@/components/indicadores/HistoricoEtapaView";

type Search = { empresaId?: string; desde?: string; ate?: string };

/**
 * Drill-down do card "Convites enviados" (Controle BI, Funil & Conversão) —
 * mesma régua do número do card (indicadores.ts), nunca uma segunda consulta.
 *
 * `desde`/`ate` (auditoria de 2026-08-28): só vêm preenchidos quando o card
 * foi clicado com um período ESPECÍFICO selecionado — nesse caso é a régua
 * histórica DATADA (inclui quem foi perdido depois). Sem eles ("Todo o
 * período"): SOMENTE status ATUAL (`contatoContaNaEtapaAtual`,
 * indicadores.ts — regra de negócio confirmada, auditoria de fechamento da
 * cadência, 2026-09-04, segunda revisão) — nunca histórico. Mesmo padrão de
 * /estagio-funil, garante que a lista aqui NUNCA diverge do número clicado.
 */
export const Route = createFileRoute("/prospeccao-convites")({
  component: ProspeccaoConvitesPage,
  validateSearch: (search: Record<string, unknown>): Search => ({
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    desde: typeof search.desde === "string" ? search.desde : undefined,
    ate: typeof search.ate === "string" ? search.ate : undefined,
  }),
});

function ProspeccaoConvitesPage() {
  const { empresaId, desde, ate } = Route.useSearch();
  const temPeriodo = !!desde && !!ate;
  return (
    <HistoricoEtapaView
      titulo={temPeriodo ? "Convites enviados no período" : "Convites enviados — todo o período"}
      descricao={
        temPeriodo
          ? "Contatos cujo convite de conexão (data real) caiu dentro do período selecionado — mesmo contato do card \"Convites enviados\" da aba Funil & Conversão."
          : "Status atual 'Convite enviado' ou qualquer etapa posterior da cadência — nunca histórico."
      }
      etapa="Convite enviado"
      colunaData="Data do convite"
      emptyDescription="Nenhum contato recebeu convite de conexão ainda."
      empresaId={empresaId}
      periodo={temPeriodo ? { desde: new Date(desde!), ate: new Date(ate!) } : undefined}
    />
  );
}
