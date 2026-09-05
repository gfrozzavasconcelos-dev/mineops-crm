import type { ReactNode } from "react";
import { AlertTriangle, AlertCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

export type AlertBannerTone = "warning" | "destructive" | "info";

const TONE_CLASS: Record<AlertBannerTone, string> = {
  warning: "bg-warning/15 text-warning-foreground border-warning/40",
  destructive: "bg-destructive/10 text-destructive border-destructive/30",
  info: "bg-accent/10 text-accent border-accent/30",
};

const TONE_ICON: Record<AlertBannerTone, typeof AlertTriangle> = {
  warning: AlertTriangle,
  destructive: AlertCircle,
  info: Info,
};

/**
 * Faixa compacta de aviso/erro real do sistema — consolida a mesma string de
 * classes (`bg-warning/15 text-warning-foreground border-warning/40` e o
 * equivalente destrutivo) que era colada de forma independente em
 * `contatos/index.tsx`, `contatos/$id.tsx`, `oportunidades.tsx` e
 * `routes/index.tsx` (refatoração de design system, 2026-09-04).
 *
 * NUNCA usar para representar filtros ativos (isso é `ActiveFiltersRow`) —
 * só para mensagens reais de alerta/erro do sistema (dado inconsistente,
 * falha de consulta, aviso operacional).
 */
export function AlertBanner({
  tone,
  children,
  action,
  className,
  icon = true,
}: {
  tone: AlertBannerTone;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
  /** false remove o ícone — usar quando o próprio texto já é auto-explicativo e o ícone só repetiria a cor. */
  icon?: boolean;
}) {
  const Icon = TONE_ICON[tone];
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm",
        TONE_CLASS[tone],
        className,
      )}
    >
      <span className="flex items-center gap-2">
        {icon && <Icon className="h-4 w-4 shrink-0" />}
        <span>{children}</span>
      </span>
      {action && <span className="shrink-0">{action}</span>}
    </div>
  );
}
