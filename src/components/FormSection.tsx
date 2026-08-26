import type { ReactNode } from "react";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

/**
 * Agrupamento semântico de campos dentro de um formulário longo (redesign
 * "Precision Enterprise", 2026-08-23) — antes cada Dialog de criação/edição
 * (Contato, Empresa, Negócio, Oportunidade) era uma única grade plana de
 * campos sem hierarquia (Nome, Empresa, Cargo, Área, Status... todos no
 * mesmo nível visual). Reutilizado por todos os formulários de registro do
 * CRM em vez de cada um inventar seu próprio cabeçalho de seção.
 *
 * `<FormSection>` sozinho decide o layout interno via `cols` (grid) — não
 * força 2 colunas quando o formulário real tem menos campos por grupo.
 */
export function FormSection({
  title,
  children,
  cols = 2,
  className,
}: {
  title: string;
  children: ReactNode;
  /** Colunas do grid interno deste grupo — 1 para grupos com campo único/largo (ex.: Observações). */
  cols?: 1 | 2;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2.5", className)}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <div className={cn("grid gap-3", cols === 2 ? "grid-cols-2" : "grid-cols-1")}>{children}</div>
    </div>
  );
}

/** Divisor entre grupos — mesma técnica em todos os formulários de registro. */
export function FormSectionDivider() {
  return <Separator className="my-1" />;
}
