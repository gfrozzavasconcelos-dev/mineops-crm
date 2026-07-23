import { Eye } from "lucide-react";
import { Link } from "@tanstack/react-router";

/**
 * Ícone de "olho" — só aparece quando há observação preenchida (nunca para
 * null/vazio/só espaços). Clique navega até o perfil do contato, na âncora
 * `#observacoes` (contatos/$id.tsx faz o scroll suave + destaque temporário);
 * nunca abre o campo em modo de edição sozinho. Reutilizado pela listagem de
 * contatos e pelos cards de contato da página da empresa — não duplicar.
 */
export function IconeObservacao({
  contatoId,
  observacoes,
}: {
  contatoId: string;
  observacoes: string | null | undefined;
}) {
  if (!observacoes || !observacoes.trim()) return null;
  return (
    <Link
      to="/contatos/$id"
      params={{ id: contatoId }}
      hash="observacoes"
      title="Ver observação"
      aria-label="Ver observação"
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center justify-center h-6 w-6 rounded hover:bg-muted text-muted-foreground hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Eye className="h-3.5 w-3.5" />
    </Link>
  );
}
