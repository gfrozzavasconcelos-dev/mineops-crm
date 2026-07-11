import { Link } from "@tanstack/react-router";
import { getLinkedinHref } from "@/lib/crm/format";

/**
 * Célula padrão de "nome do contato" usada em toda tabela/lista do CRM: nome
 * (link para a página individual) na primeira linha, "LinkedIn" discreto na
 * segunda linha quando o contato tiver um link válido. Um único componente
 * evita duplicar esse JSX em cada tela (Contatos, visões dedicadas, Atividades,
 * Empresas, Negócios, Interações, Tarefas).
 *
 * A URL é validada antes de renderizar (getLinkedinHref) — nunca aceita
 * `javascript:`/`data:` nem host fora de linkedin.com, mesmo que o dado salvo
 * esteja corrompido ou tenha vindo de uma importação. Sem LinkedIn válido, só o
 * nome aparece — nunca um link falso ou desabilitado.
 */
export function ContatoNomeLinkedin({
  id, nome, linkedin, className,
}: {
  id: string;
  nome: string;
  linkedin?: string | null;
  className?: string;
}) {
  const href = getLinkedinHref(linkedin);
  return (
    <div className={className}>
      <Link to="/contatos/$id" params={{ id }} className="font-medium hover:underline hover:text-accent">
        {nome}
      </Link>
      {href && (
        <div>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir perfil no LinkedIn"
            className="text-xs text-accent hover:underline cursor-pointer"
            onClick={(e) => e.stopPropagation()}
          >
            LinkedIn
          </a>
        </div>
      )}
    </div>
  );
}
