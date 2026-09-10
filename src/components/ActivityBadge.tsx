/**
 * Badge discreto de prazo — "Hoje" ou "Atrasado há Xd". Usado em Contatos
 * (follow-up) e Tarefas (vencimento) para sinalizar prazo sem poluir a tabela
 * com cores fortes.
 */
export function ActivityBadge({
  vencido,
  hoje,
  dias,
}: {
  vencido: boolean;
  hoje?: boolean;
  dias?: number;
}) {
  if (vencido) {
    return (
      <span className="text-xs px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-medium whitespace-nowrap">
        Atrasado{dias ? ` há ${dias}d` : ""}
      </span>
    );
  }
  if (hoje) {
    return (
      <span className="text-xs px-1.5 py-0.5 rounded bg-accent/15 text-accent font-medium whitespace-nowrap">
        Hoje
      </span>
    );
  }
  return null;
}
