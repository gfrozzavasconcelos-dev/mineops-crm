import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Target } from "lucide-react";

/**
 * Card compacto de "Próxima ação comercial" — usado nas páginas individuais de
 * Contato e Empresa. Só monta a apresentação; cada página decide a ação
 * recomendada e os itens de contexto a partir de sua própria lógica comercial
 * (situacao.ts/atividades.ts) — este componente não decide nada sozinho.
 */
export function ProximaAcaoCard({
  acao,
  itens,
  acoesRapidas,
}: {
  acao: ReactNode;
  itens: { label: string; value: ReactNode; tone?: "destructive" | "default" }[];
  acoesRapidas?: ReactNode;
}) {
  return (
    <Card className="mb-4 border-accent/30 bg-accent/5">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-1.5 text-muted-foreground font-medium uppercase tracking-wide">
          <Target className="h-3.5 w-3.5" /> Próxima ação comercial
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 pt-0">
        <div className="text-sm font-medium">{acao}</div>
        {itens.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {itens.map((it, i) => (
              <span key={i}>
                <span className="text-muted-foreground">{it.label}: </span>
                <span
                  className={`font-medium ${it.tone === "destructive" ? "text-destructive" : ""}`}
                >
                  {it.value}
                </span>
              </span>
            ))}
          </div>
        )}
        {acoesRapidas && <div className="flex flex-wrap gap-2 pt-1">{acoesRapidas}</div>}
      </CardContent>
    </Card>
  );
}
