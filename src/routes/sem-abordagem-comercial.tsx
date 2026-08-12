import { createFileRoute } from "@tanstack/react-router";
import { ContatosDedicatedView } from "@/components/contatos/ContatosDedicatedView";
import { STATUS_SEM_ABORDAGEM_COMERCIAL } from "@/lib/crm/situacao";

/**
 * "Controle de contatos" (Seção 6, definição corrigida): contato JÁ CONECTADO
 * e SEM nenhuma evidência de comunicação ativa enviada pela EC. Não convidado
 * e convite pendente de aceite NUNCA entram — só quem já está no universo de
 * conectados.
 *
 * A lista é DERIVADA de isSemAbordagemComercial (situacao.ts), nunca escrita à
 * mão — contador do Dashboard = filtro desta rota = lista exibida, sempre a
 * mesma fonte. Substitui também "/conectados-sem-mensagem" (mesma população,
 * ver redirecionamento).
 */
export const Route = createFileRoute("/sem-abordagem-comercial")({
  component: () => (
    <ContatosDedicatedView
      title="Sem abordagem comercial"
      description="Contatos já conectados que ainda não receberam nenhuma comunicação da EC. Convite pendente de aceite não entra aqui — só quem já está no universo de conectados."
      emptyTitle="Nenhum conectado sem abordagem."
      emptyDescription="Todos os contatos conectados já têm alguma comunicação registrada."
      aplicarCriterio={(q) => q.in("status", STATUS_SEM_ABORDAGEM_COMERCIAL)}
    />
  ),
});
