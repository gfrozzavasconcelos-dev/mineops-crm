import type { MouseEvent } from "react";
import { Eye } from "lucide-react";
import { Link } from "@tanstack/react-router";

/**
 * Ícone de "olho" ao lado do título da tarefa — só aparece quando há
 * observação preenchida (nunca para null/vazio/só espaços). Mesmo padrão de
 * `IconeObservacao` (contatos), adaptado para apontar ao detalhe da Tarefa —
 * não reaproveita aquele componente porque a rota e o parâmetro de destino
 * são de entidades diferentes.
 */
export function IconeObservacaoTarefa({
  taskId,
  observacoes,
}: {
  taskId: string;
  observacoes: string | null | undefined;
}) {
  if (!observacoes || !observacoes.trim()) return null;
  return (
    <Link
      to="/tarefas/$id"
      params={{ id: taskId }}
      title="Ver tarefa com observações"
      aria-label="Ver tarefa com observações"
      onClick={(e: MouseEvent) => e.stopPropagation()}
      className="inline-flex items-center justify-center h-6 w-6 rounded hover:bg-muted text-muted-foreground hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
    >
      <Eye className="h-3.5 w-3.5" />
    </Link>
  );
}
