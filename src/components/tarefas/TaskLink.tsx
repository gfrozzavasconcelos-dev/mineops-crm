import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/**
 * Título de tarefa clicável — componente central único, reutilizado em toda
 * tabela/lista/card do CRM que exiba uma tarefa (Tarefas, Dashboard, Atividades
 * de hoje/atrasadas, detalhe de Contato/Empresa/Oportunidade/Negócio), em vez
 * de duplicar o link por página. Só o título é clicável — nunca envolver a
 * linha inteira (evita conflito com checkbox/editar/excluir/ações rápidas).
 *
 * `<Link>` já renderiza um `<a href>` real: cursor de item clicável, foco por
 * teclado, ativação com Enter e abertura em nova aba (Ctrl/Cmd+clique ou
 * clique do meio) já funcionam nativamente, sem nenhum código extra aqui.
 */
export function TaskLink({
  taskId,
  titulo,
  children,
  className,
}: {
  taskId: string;
  /** Usado só para montar o aria-label — não precisa bater com `children`. */
  titulo?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      to="/tarefas/$id"
      params={{ id: taskId }}
      className={
        className ??
        "font-medium hover:underline hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
      }
      aria-label={titulo ? `Abrir detalhes da tarefa: ${titulo}` : "Abrir detalhes da tarefa"}
    >
      {children}
    </Link>
  );
}
