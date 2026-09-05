import type { ComponentType, ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type MetricTone = "default" | "accent" | "success" | "warning" | "destructive";

/**
 * Célula de métrica única — consolida 5 implementações independentes da
 * mesma ideia encontradas na base (refatoração de design system, 2026-09-04):
 * `Kpi` (indicadores-comerciais.tsx), `KpiCard` (routes/index.tsx, Dashboard),
 * `Indicator` (negocios/index.tsx), `KpiCard` (oportunidades.tsx, nome igual
 * mas arquivo diferente) e `MetricChip` (tarefas.tsx) — todas renderizavam a
 * mesma coisa (label + valor + tom semântico + dica opcional, às vezes um
 * ícone, às vezes clicável) com classNames levemente diferentes entre si.
 *
 * Dois jeitos de tornar clicável, para não forçar reescrita de call sites
 * existentes:
 * - `to` (+ `search` opcional): o próprio componente se envolve num `<Link>`.
 * - `clicavel` (sem `to`): só aplica o estilo de hover/cursor — o CHAMADOR
 *   continua responsável por envolver num `<Link>` externo (padrão já usado
 *   extensivamente em indicadores-comerciais.tsx).
 *
 * NÃO usar para "cards em destaque" (poucos itens, ícone grande, visual mais
 * rico) — esse é um padrão deliberadamente diferente (ver
 * `CardAtividadesJanela`/`PriorityActionRow` em routes/index.tsx), não uma
 * variação deste componente.
 */
export function MetricTile({
  icon: Icon,
  label,
  value,
  hint,
  tone = "default",
  to,
  search,
  error,
  loading,
  secondaryIcon,
  clicavel,
}: {
  icon?: ComponentType<{ className?: string }>;
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: MetricTone;
  to?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  search?: Record<string, any>;
  /** true quando a consulta da qual este card depende falhou — mostra "Erro" em vez de um número, nunca "0" falso. */
  error?: boolean;
  /** true enquanto a consulta da qual este card depende ainda está carregando — mostra um skeleton em vez de "0"/vazio. */
  loading?: boolean;
  /** Selo/miniatura adicional ao lado do ícone principal — nunca substitui o ícone, só complementa. Só tem efeito quando `icon` é passado. */
  secondaryIcon?: ReactNode;
  /** true quando o card está envolvido por um `<Link>` externo — só adiciona affordance visual (hover/cursor), nunca navega por si só. Ignorado quando `to` é usado (nesse caso o comportamento já é implícito). */
  clicavel?: boolean;
}) {
  const toneClass = error
    ? "text-destructive"
    : tone === "accent"
      ? "text-accent"
      : tone === "success"
        ? "text-success"
        : tone === "warning"
          ? "text-warning-foreground"
          : tone === "destructive"
            ? "text-destructive"
            : "text-primary";

  const interativo = clicavel || !!to;

  const valueNode = loading ? (
    <Skeleton className="mt-1 h-6 w-10" />
  ) : (
    <div
      className={cn("mt-0.5 text-xl font-semibold leading-7", toneClass)}
      title={error ? "Não foi possível carregar este dado — tente atualizar a página." : undefined}
    >
      {error ? "Erro" : value}
    </div>
  );

  const corpo = (
    <>
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      {valueNode}
      {hint && !error && !loading && (
        <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
      )}
    </>
  );

  const cell = Icon ? (
    <div
      className={cn(
        "flex h-full items-center justify-between gap-2 p-3",
        interativo && "cursor-pointer transition-colors hover:bg-muted/60",
      )}
    >
      <div className="min-w-0">{corpo}</div>
      <div className="flex shrink-0 items-center gap-1.5">
        {secondaryIcon}
        <Icon className={cn("h-4 w-4", toneClass)} />
      </div>
    </div>
  ) : (
    <div
      className={cn(
        "h-full p-3",
        interativo && "cursor-pointer transition-colors hover:bg-muted/60",
      )}
    >
      {corpo}
    </div>
  );

  if (!to) return cell;
  return (
    <Link to={to} search={search} className="block h-full" title="Clique para ver detalhes">
      {cell}
    </Link>
  );
}

/**
 * Superfície única (Card com divisores) para um grupo de `MetricTile` — nunca
 * um `<Card>` por métrica. `cols` é a classe de grid completa (ex.:
 * "grid-cols-2 @xl:grid-cols-4"), controlada pelo chamador porque a densidade
 * varia bastante conforme o número de métricas de cada tela.
 *
 * `@xl`/`@lg`/`@4xl` etc. são CONTAINER queries (Tailwind v4, `@container` em
 * PageShell) — nunca `sm`/`md`/`lg` de viewport. Achado real do redesign
 * "Precision Enterprise" (Seção 20): com a sidebar fixa, breakpoint de
 * VIEWPORT não sabe quanto espaço de conteúdo sobra de verdade — um grid
 * calibrado para "1024px de tela" truncava rótulos muito antes de ter espaço
 * real para as colunas prometidas. Container query resolve isso na raiz,
 * correto em qualquer largura de sidebar.
 */
export function MetricRow({ cols, children }: { cols: string; children: ReactNode }) {
  return (
    <Card className="overflow-hidden py-0">
      <div className={cn("grid divide-x divide-y divide-border @md:divide-y-0", cols)}>
        {children}
      </div>
    </Card>
  );
}
