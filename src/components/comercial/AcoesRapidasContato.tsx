import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Zap } from "lucide-react";
import { ACOES_RAPIDAS, LABEL_ACAO_RAPIDA, type AcaoRapida } from "@/lib/crm/registrarInteracao";
import { useRegistrarInteracao } from "@/hooks/useRegistrarInteracao";
import { RegistrarInteracaoDialog } from "./RegistrarInteracaoDialog";

/**
 * Ações rápidas de um contato — registram INTERAÇÃO CANÔNICA direto da lista,
 * sem abrir o perfil.
 *
 * Existe por causa do achado da volumetria: `interacoes` estava vazia, então
 * todo o modelo comercial dependia de status legado adivinhado. Registrar tem
 * de custar um clique, senão ninguém registra.
 *
 * O que este componente NÃO faz, de propósito:
 *   - não altera `contatos.status` (a interação é o fato; o status é legado);
 *   - não inventa canal (fica NULL até alguém escolher);
 *   - não grava sem responsável — o menu fica desabilitado e explica por quê.
 *
 * Toda a decisão vive em src/lib/crm/registrarInteracao.ts. Aqui só há UI.
 */
export function AcoesRapidasContato({
  contatoId,
  empresaId,
  nomeContato,
  compacto = true,
}: {
  contatoId: string;
  empresaId?: string | null;
  nomeContato: string;
  compacto?: boolean;
}) {
  const { registrando, responsavelAtual } = useRegistrarInteracao();
  // Abre o diálogo em vez de gravar no clique: registrar sem definir o próximo
  // passo recria o problema atual — contato com histórico e nada agendado.
  const [acaoAberta, setAcaoAberta] = useState<AcaoRapida | null>(null);
  const semResponsavel = !responsavelAtual;

  const gatilho = (
    <Button
      variant="ghost"
      size={compacto ? "icon" : "sm"}
      // `disabled` durante o pending é a primeira das três camadas anti-duplo
      // clique (ver useRegistrarInteracao).
      disabled={registrando}
      aria-label={`Ações rápidas de ${nomeContato}`}
      className={compacto ? "h-6 w-6" : undefined}
      onClick={(e) => e.stopPropagation()}
    >
      <Zap className="h-3.5 w-3.5" />
      {!compacto && <span className="ml-1 text-xs">Registrar</span>}
    </Button>
  );

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>{gatilho}</DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent className="text-xs">
          {semResponsavel
            ? "Sem responsável identificado — não é possível registrar"
            : "Registrar interação"}
        </TooltipContent>
      </Tooltip>

      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {semResponsavel ? (
            // Bloqueio explicado, nunca silencioso: gravar com responsável
            // genérico é exatamente o que deixou 3.063 contatos órfãos.
            <span className="text-destructive">
              Seu usuário não está vinculado a um responsável ativo. Cadastre-o em Configurações
              para registrar interações.
            </span>
          ) : (
            <>
              Registrando como <span className="font-medium">{responsavelAtual.nome}</span>
            </>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {ACOES_RAPIDAS.map((acao: AcaoRapida) => (
          <DropdownMenuItem
            key={acao}
            disabled={semResponsavel || registrando}
            onSelect={(e) => {
              e.preventDefault();
              setAcaoAberta(acao);
            }}
          >
            {LABEL_ACAO_RAPIDA[acao]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>

      <RegistrarInteracaoDialog
        aberto={acaoAberta !== null}
        onFechar={() => setAcaoAberta(null)}
        acao={acaoAberta}
        contatoId={contatoId}
        empresaId={empresaId}
        nomeContato={nomeContato}
      />
    </DropdownMenu>
  );
}
