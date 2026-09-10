import { Link } from "@tanstack/react-router";
import { getLinkedinHref } from "@/lib/crm/format";
import { OrigemLeadBadge } from "@/components/comercial/OrigemLeadBadge";
import { IconeObservacao } from "@/components/IconeObservacao";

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
  id,
  nome,
  linkedin,
  observacoes,
  fonte,
  className,
}: {
  id: string;
  nome: string;
  linkedin?: string | null;
  /** Opcional — só quem já carrega este campo na própria query mostra o ícone (nunca dispara uma consulta nova por linha). */
  observacoes?: string | null;
  /**
   * Origem do cadastro (`contatos.fonte`). Quando é lead do PRM da Minitab,
   * mostra o símbolo azul discreto. Opcional pelo mesmo motivo de `observacoes`:
   * só quem já traz a coluna na própria query exibe — nunca uma consulta por linha.
   */
  fonte?: string | null;
  className?: string;
}) {
  const href = getLinkedinHref(linkedin);
  return (
    // min-w-0 em toda a cadeia flex (achado real, 2026-08-22): sem isto, um
    // nome muito longo (ex.: "Hannah Paula Mesquita Cavalcante") nunca
    // encolhe dentro de uma coluna redimensionada — ele cresce e invade
    // visualmente a coluna seguinte, mesmo a célula tendo largura fixa.
    <div className={className ? `${className} min-w-0` : "min-w-0"}>
      <span className="flex items-center gap-1 min-w-0">
        <Link
          to="/contatos/$id"
          params={{ id }}
          className="min-w-0 truncate font-medium hover:underline hover:text-accent"
        >
          {nome}
        </Link>
        <span className="flex shrink-0 items-center gap-1">
          <OrigemLeadBadge fonte={fonte} />
          <IconeObservacao contatoId={id} observacoes={observacoes} />
        </span>
      </span>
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
