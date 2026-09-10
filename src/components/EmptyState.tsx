import type { ReactNode } from "react";

/**
 * Estado vazio padrão — usado quando uma lista/tabela não tem nenhum registro.
 * Mantém consistência visual entre Interações, Negócios, Tarefas etc. em vez de
 * cada página escrever seu próprio texto solto dentro de uma célula de tabela.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4">
      {Icon && (
        <div className="h-9 w-9 rounded-full bg-muted flex items-center justify-center mb-2.5">
          <Icon className="h-4 w-4 text-muted-foreground" />
        </div>
      )}
      <div className="text-sm font-medium">{title}</div>
      {description && (
        <div className="text-xs text-muted-foreground mt-1 max-w-sm">{description}</div>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
