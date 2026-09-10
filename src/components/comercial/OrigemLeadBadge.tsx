import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isLeadPrmMinitab } from "@/lib/crm/origemLead";

/**
 * Selo de ORIGEM do lead. Hoje só distingue o caso que o negócio pediu: lead
 * recebido pelo PRM da Minitab, em oposição à prospecção ativa da EC Projetos.
 *
 * Regras visuais pedidas: apenas o símbolo azul (sem a palavra ao lado),
 * discreto (16px), fundo transparente, com tooltip e texto alternativo.
 *
 * A IMAGEM NUNCA É A ÚNICA FONTE DO DADO: a origem continua estruturada em
 * `contatos.fonte`, e este componente só a representa. Se o arquivo do símbolo
 * não existir (ou falhar ao carregar), degrada para um selo textual acessível —
 * jamais um ícone quebrado.
 */

const DESCRICAO = "Lead recebido pelo PRM da Minitab";
// Achado da auditoria de 2026-08-13: apontava para "minitab-prm.svg" — arquivo
// PROVISÓRIO (reconstrução geométrica a olho, nunca o SVG oficial), já
// removido do repositório. O selo caía sempre no fallback textual "PRM"
// abaixo. Asset oficial fornecido pelo usuário, único local (nunca duplicar
// em outra pasta): public/marcas/minitab-prm-blue.svg.
const CAMINHO_SIMBOLO = "/marcas/minitab-prm-blue.svg";

/**
 * Só o símbolo (sem tooltip, sem checar `fonte`) — para usar fora do
 * contexto de um contato específico, ex.: ao lado do ícone do card "Leads do
 * PRM Minitab" no Dashboard. Mesmo asset/fallback de `OrigemLeadBadge`
 * (nunca um ícone quebrado se o arquivo falhar ao carregar) — nunca duplicar
 * o caminho do símbolo em outro componente.
 */
export function MinitabSimboloIcon({
  tamanho = 16,
  className,
}: {
  tamanho?: number;
  className?: string;
}) {
  const [falhou, setFalhou] = useState(false);
  if (falhou) {
    return (
      <span className={`text-[9px] font-semibold leading-none text-[#0A84FF] ${className ?? ""}`}>
        PRM
      </span>
    );
  }
  return (
    <img
      src={CAMINHO_SIMBOLO}
      alt="Minitab"
      width={tamanho}
      height={tamanho}
      loading="lazy"
      decoding="async"
      onError={() => setFalhou(true)}
      className={`block ${className ?? ""}`}
    />
  );
}

export function OrigemLeadBadge({
  fonte,
  tamanho = 16,
}: {
  fonte: string | null | undefined;
  /** 14–18px conforme o pedido; 16 é o padrão para as tabelas. */
  tamanho?: number;
}) {
  const [falhou, setFalhou] = useState(false);

  // Origens que não são PRM não recebem selo nenhum — não poluir a tela com um
  // ícone por contato quando a origem não é a informação relevante.
  if (!isLeadPrmMinitab(fonte)) return null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          // `tabIndex` + `role` tornam o selo alcançável por teclado; o tooltip
          // do Radix abre no foco, não só no hover.
          tabIndex={0}
          role="img"
          aria-label={DESCRICAO}
          className="inline-flex items-center justify-center align-middle shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ width: tamanho, height: tamanho }}
        >
          {falhou ? (
            // Mesmo azul do SVG oficial (#0A84FF) — antes usava um azul
            // aproximado (#0d8bff) escolhido sem o arquivo real em mãos.
            <span className="text-[9px] font-semibold leading-none text-[#0A84FF]">PRM</span>
          ) : (
            <img
              src={CAMINHO_SIMBOLO}
              alt=""
              width={tamanho}
              height={tamanho}
              loading="lazy"
              decoding="async"
              onError={() => setFalhou(true)}
              className="block"
            />
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent className="text-xs">{DESCRICAO}</TooltipContent>
    </Tooltip>
  );
}
