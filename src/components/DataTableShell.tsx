import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * Núcleo compartilhado das grades de dados do CRM (Contatos/Empresas/Negócios
 * — consolidação de 2026-09-04, achado real: as 3 tinham EXATAMENTE a mesma
 * marcação copiada, cada uma com um comentário apontando pras outras
 * "mesmo padrão de contatos/empresas"). Composição, não um componente
 * gigante configurável — cada consumidor continua dono do próprio `<Table>`,
 * filtros, colunas e ações; isto só resolve o SHELL (cartão + região de
 * scroll) de forma consistente.
 *
 * `DataTableScrollArea` é o que faz o cabeçalho `sticky` do `<Table>` (ver
 * ui/table.tsx) funcionar de verdade — sticky só gruda no ancestral que
 * REALMENTE rola, e overflow-x/overflow-y ficam contidos aqui, nunca vazam
 * pra página inteira. `ListPagination` (ou qualquer rodapé) deve ficar FORA
 * desta área, como filho seguinte de `DataTableShell` — assim a paginação
 * nunca rola para fora de vista junto com as linhas.
 *
 * Uso:
 * ```tsx
 * <DataTableShell>
 *   <DataTableScrollArea>
 *     <Table>...</Table>
 *   </DataTableScrollArea>
 *   <ListPagination ... />
 * </DataTableShell>
 * ```
 */
export function DataTableShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <Card className={cn("overflow-hidden py-0", className)}>{children}</Card>;
}

export function DataTableScrollArea({
  children,
  className,
}: {
  children: ReactNode;
  /** Ex.: uma altura máxima diferente para uma grade embutida (não a página inteira). */
  className?: string;
}) {
  return <div className={cn("max-h-[calc(100vh-280px)] overflow-auto", className)}>{children}</div>;
}
