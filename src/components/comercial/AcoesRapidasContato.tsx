import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Zap } from "lucide-react";

/**
 * O raio de um contato — reformulação de 2026-08-13: deixou de abrir um menu
 * de ações rápidas com diálogo próprio. Agora é NAVEGAÇÃO PURA para
 * "Registrar interação": leva a /interacoes com o contato na URL, a própria
 * página abre "Nova interação" automaticamente já pré-preenchida e usa o
 * FORMULÁRIO OFICIAL — nunca um formulário paralelo.
 *
 * Por que a mudança: o menu antigo BLOQUEAVA a abertura inteira quando
 * `useResponsavelAtual()` não achava o responsável do USUÁRIO logado — mesmo
 * com o contato claramente tendo um responsável atribuído. Confundia duas
 * coisas diferentes: "dá para abrir o formulário" (sempre sim) e "dá para
 * salvar sem responsável" (nunca — mas isso se valida ao SALVAR, em
 * /interacoes, com mensagem clara, não ao clicar no raio).
 *
 * Este componente não sabe nada de responsável, tipo, canal ou validação —
 * isso tudo vive em src/lib/crm/registrarInteracao.ts e no saveMut de
 * src/routes/interacoes.tsx. Aqui só há navegação.
 */
export function AcoesRapidasContato({
  contatoId,
  nomeContato,
  compacto = true,
}: {
  contatoId: string;
  /** Mantido na assinatura só por compatibilidade de chamada — a empresa do
   * contato é resolvida em /interacoes a partir do próprio contato, nunca
   * confiada a um prop que pode estar desatualizado. */
  empresaId?: string | null;
  nomeContato: string;
  compacto?: boolean;
}) {
  const navigate = useNavigate();

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size={compacto ? "icon" : "sm"}
          aria-label={`Registrar interação de ${nomeContato}`}
          className={compacto ? "h-6 w-6" : undefined}
          onClick={(e) => {
            e.stopPropagation();
            navigate({ to: "/interacoes", search: { novo: "1", contatoId } });
          }}
        >
          <Zap className="h-3.5 w-3.5" />
          {!compacto && <span className="ml-1 text-xs">Registrar</span>}
        </Button>
      </TooltipTrigger>
      <TooltipContent className="text-xs">Registrar interação</TooltipContent>
    </Tooltip>
  );
}
