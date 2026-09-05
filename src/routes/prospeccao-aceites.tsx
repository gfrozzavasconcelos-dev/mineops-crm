import { createFileRoute } from "@tanstack/react-router";
import { HistoricoEtapaView } from "@/components/indicadores/HistoricoEtapaView";

type Search = { empresaId?: string; desde?: string; ate?: string };

/**
 * Drill-down do card "Convites aceitos" (Controle BI, Funil & Conversão) —
 * mesma régua do número do card (indicadores.ts), nunca uma segunda consulta.
 *
 * `desde`/`ate` (auditoria de 2026-08-28): só vêm preenchidos quando o card
 * foi clicado com um período ESPECÍFICO selecionado — nesse caso a régua é
 * histórica DATADA (`filtrarContatosQueAlcancaramEtapaNoPeriodo`, inclui quem
 * foi perdido depois). Sem eles ("Todo o período"): SOMENTE status ATUAL
 * (`contatoContaNaEtapaAtual`, indicadores.ts — regra de negócio confirmada,
 * auditoria de fechamento da cadência, 2026-09-04, segunda revisão) — nunca
 * histórico, nunca quem foi perdido depois. Mesmo padrão de /estagio-funil,
 * garante que a lista aqui NUNCA diverge do número que o usuário clicou.
 */
export const Route = createFileRoute("/prospeccao-aceites")({
  component: ProspeccaoAceitesPage,
  validateSearch: (search: Record<string, unknown>): Search => ({
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    desde: typeof search.desde === "string" ? search.desde : undefined,
    ate: typeof search.ate === "string" ? search.ate : undefined,
  }),
});

function ProspeccaoAceitesPage() {
  const { empresaId, desde, ate } = Route.useSearch();
  const temPeriodo = !!desde && !!ate;
  return (
    <HistoricoEtapaView
      titulo={temPeriodo ? "Convites aceitos no período" : "Convites aceitos — todo o período"}
      descricao={
        temPeriodo
          ? "Contatos cujo aceite de conexão (data real) caiu dentro do período selecionado — mesmo contato do card \"Convites aceitos\" da aba Funil & Conversão."
          : "Status atual 'Conectado' ou qualquer etapa posterior da cadência (Em nutrição, Em agendamento, Agendado, Em proposta) — nunca histórico."
      }
      etapa="Conectado"
      colunaData="Data do aceite"
      emptyDescription="Nenhum contato aceitou a conexão ainda."
      empresaId={empresaId}
      periodo={temPeriodo ? { desde: new Date(desde!), ate: new Date(ate!) } : undefined}
    />
  );
}
