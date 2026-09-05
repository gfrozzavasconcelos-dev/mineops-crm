import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Container horizontal para agrupar controles de filtro relacionados
 * (período, escopo, entidade, ações) — padrão novo, não existia um
 * equivalente antes (refatoração de design system, 2026-09-04). Agrupa por
 * função: gap menor DENTRO de um `FilterToolbarGroup`, gap maior ENTRE
 * grupos. Quebra linha no mobile sem desmontar os grupos semânticos (cada
 * grupo quebra inteiro, nunca no meio).
 */
export function FilterToolbar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2", className)}>{children}</div>
  );
}

/** Um grupo de controles fortemente relacionados (ex.: Período + Escopo). */
export function FilterToolbarGroup({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>{children}</div>;
}
