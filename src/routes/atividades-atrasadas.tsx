import { createFileRoute } from "@tanstack/react-router";
import { AtividadesJanelaFixaView } from "@/components/atividades/AtividadesJanelaFixaView";
import { VerificacoesSemAceiteSection } from "@/components/atividades/VerificacoesSemAceiteSection";
import { VERIFICACOES_ACEITE_DISPONIVEL } from "@/lib/crm/schemaFlags";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";

type Search = { aba?: "atrasadas" | "verificacoes" };

export const Route = createFileRoute("/atividades-atrasadas")({
  component: AtividadesAtrasadasPage,
  validateSearch: (search: Record<string, unknown>): Search => ({
    aba: search.aba === "verificacoes" ? "verificacoes" : undefined,
  }),
});

/**
 * Enquanto VERIFICACOES_ACEITE_DISPONIVEL for `false` (migration
 * 20260715130000 ainda não aplicada), esta página se comporta EXATAMENTE
 * como antes desta tarefa — só `<AtividadesJanelaFixaView janela="atrasadas" />`,
 * sem nenhuma aba nova. A categoria "Verificações sem aceite" nunca entra
 * na lista/contagem/badge normal de atrasadas (consulta e componente
 * totalmente separados, ver VerificacoesSemAceiteSection) — nunca aparece
 * simultaneamente na lista comum.
 */
function AtividadesAtrasadasPage() {
  // Aba na URL, não em useState local (auditoria de integridade de
  // navegação): o card "Verificações sem aceite" do Dashboard linkava para cá
  // sem nenhuma forma de indicar qual aba abrir — o useState local sempre
  // defaultava para "Atividades atrasadas" (categoria mutuamente exclusiva,
  // ver módulo verificacoesAceite.ts), então o clique NUNCA mostrava o que o
  // card prometia. Com a aba na URL, o Dashboard pode linkar
  // `search={{ aba: "verificacoes" }}` e cair direto na aba certa.
  const { aba: abaUrl } = Route.useSearch();
  const navigate = Route.useNavigate();
  const aba = abaUrl ?? "atrasadas";
  const setAba = (v: "atrasadas" | "verificacoes") =>
    navigate({ search: { aba: v === "atrasadas" ? undefined : v } });

  if (!VERIFICACOES_ACEITE_DISPONIVEL) {
    return <AtividadesJanelaFixaView janela="atrasadas" />;
  }

  return (
    <PageShell>
      <div className="mb-4 flex gap-2">
        <Button
          variant={aba === "atrasadas" ? "default" : "outline"}
          size="sm"
          onClick={() => setAba("atrasadas")}
        >
          Atividades atrasadas
        </Button>
        <Button
          variant={aba === "verificacoes" ? "default" : "outline"}
          size="sm"
          onClick={() => setAba("verificacoes")}
        >
          Verificações sem aceite
        </Button>
      </div>
      {aba === "atrasadas" ? (
        <AtividadesJanelaFixaView janela="atrasadas" />
      ) : (
        <VerificacoesSemAceiteSection />
      )}
    </PageShell>
  );
}
