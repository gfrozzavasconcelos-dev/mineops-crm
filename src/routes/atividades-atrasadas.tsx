import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { AtividadesJanelaFixaView } from "@/components/atividades/AtividadesJanelaFixaView";
import { VerificacoesSemAceiteSection } from "@/components/atividades/VerificacoesSemAceiteSection";
import { VERIFICACOES_ACEITE_DISPONIVEL } from "@/lib/crm/schemaFlags";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/atividades-atrasadas")({
  component: AtividadesAtrasadasPage,
});

/**
 * Enquanto VERIFICACOES_ACEITE_DISPONIVEL for `false` (migration
 * 20260715130000 ainda não aplicada), esta página se comporta EXATAMENTE
 * como antes desta tarefa — só `<AtividadesJanelaFixaView janela="atrasadas" />`,
 * sem nenhuma aba nova. A categoria "3 verificações sem aceite" nunca entra
 * na lista/contagem/badge normal de atrasadas (consulta e componente
 * totalmente separados, ver VerificacoesSemAceiteSection) — nunca aparece
 * simultaneamente na lista comum.
 */
function AtividadesAtrasadasPage() {
  const [aba, setAba] = useState<"atrasadas" | "verificacoes">("atrasadas");

  if (!VERIFICACOES_ACEITE_DISPONIVEL) {
    return <AtividadesJanelaFixaView janela="atrasadas" />;
  }

  return (
    <PageShell>
      <div className="mb-4 flex gap-2">
        <Button variant={aba === "atrasadas" ? "default" : "outline"} size="sm" onClick={() => setAba("atrasadas")}>
          Atividades atrasadas
        </Button>
        <Button variant={aba === "verificacoes" ? "default" : "outline"} size="sm" onClick={() => setAba("verificacoes")}>
          3 verificações sem aceite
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
