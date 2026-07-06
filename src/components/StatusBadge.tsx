import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-xs text-muted-foreground">—</span>;
  const positive = ["Cliente","Ganho","Oportunidade criada","Reunião agendada","Reunião realizada","Respondeu","Conexão aceita","Oportunidade aberta"];
  const negative = ["Sem interesse","Sem fit","Perdido","Pausada","Descartar","Vencida","Cancelada"];
  const warn = ["Follow-up necessário","Em andamento"];
  const cls = positive.includes(value)
    ? "bg-success/15 text-success border-success/30"
    : negative.includes(value)
    ? "bg-destructive/10 text-destructive border-destructive/30"
    : warn.includes(value)
    ? "bg-warning/15 text-warning-foreground border-warning/40"
    : "bg-secondary text-secondary-foreground border-border";
  return <Badge variant="outline" className={cn("font-normal", cls)}>{value}</Badge>;
}

export function PriorityBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-xs text-muted-foreground">—</span>;
  const cls =
    value === "Alta" ? "bg-destructive/10 text-destructive border-destructive/30"
    : value === "Média" ? "bg-warning/15 text-warning-foreground border-warning/40"
    : value === "Baixa" ? "bg-secondary text-secondary-foreground"
    : value === "Descartar" ? "bg-muted text-muted-foreground"
    : "bg-secondary";
  return <Badge variant="outline" className={cn("font-normal", cls)}>{value}</Badge>;
}
