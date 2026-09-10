import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { MOTIVO_PERDA_LABEL, type MotivoPerda } from "@/lib/crm/situacao";
import type { SituacaoNegociosEmpresa } from "@/lib/crm/negocios";

/** Tom semântico compartilhado pelos badges desta tela — cada função abaixo
 * mantém sua PRÓPRIA lógica de classificação (o que é "positivo"/"negativo"
 * para cada domínio nunca é a mesma coisa), só a apresentação (className) é
 * compartilhada. Consolida uma string de 4 classes que estava repetida
 * verbatim em 4 dos 5 badges deste arquivo (refatoração de design system,
 * 2026-09-04) — sem mudar nenhuma aparência existente. */
type Tom = "success" | "destructive" | "warning" | "neutral";

const TOM_CLASSNAME: Record<Tom, string> = {
  success: "bg-success/15 text-success border-success/30",
  destructive: "bg-destructive/10 text-destructive border-destructive/30",
  warning: "bg-warning/15 text-warning-foreground border-warning/40",
  neutral: "bg-secondary text-secondary-foreground border-border",
};

/**
 * Refatoração de sistema visual (auditoria de 2026-09-05 — "Status/Prioridade/
 * Situação são dimensões diferentes, nunca o mesmo badge com texto trocado"):
 * Status usa `ToneBadge` (pill com borda — a dimensão mais forte, o estado
 * "oficial" do registro). Situação/Negócios usam `ToneSoftBadge` (pill sem
 * borda, preenchimento mais discreto — um resumo/derivado, nunca a fonte
 * primária de verdade). Prioridade usa `ToneDot` (indicador + texto, sem caixa
 * — a dimensão mais leve, nunca compete visualmente com o status). Nenhuma
 * dessas trocas altera classificação/tom por valor (positive/negative/warn,
 * mapas de situação) — só a apresentação.
 */
function ToneBadge({
  tom,
  className,
  children,
}: {
  tom: Tom;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Badge variant="outline" className={cn("font-normal", TOM_CLASSNAME[tom], className)}>
      {children}
    </Badge>
  );
}

const TOM_SOFT_CLASSNAME: Record<Tom, string> = {
  success: "bg-success/10 text-success",
  destructive: "bg-destructive/10 text-destructive",
  warning: "bg-warning/10 text-warning-foreground",
  neutral: "bg-muted text-muted-foreground",
};

/** Pill sem borda, preenchimento discreto — usado para conceitos DERIVADOS (situação, resumo de negócios), nunca para Status. */
function ToneSoftBadge({
  tom,
  className,
  children,
}: {
  tom: Tom;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Badge
      variant="outline"
      className={cn("border-transparent font-normal", TOM_SOFT_CLASSNAME[tom], className)}
    >
      {children}
    </Badge>
  );
}

const TOM_DOT_CLASSNAME: Record<Tom, string> = {
  success: "bg-success",
  destructive: "bg-destructive",
  warning: "bg-warning",
  neutral: "bg-muted-foreground/50",
};

/** Indicador (ponto colorido) + texto simples, sem caixa/borda — usado para Prioridade, uma dimensão deliberadamente mais leve que Status. */
function ToneDot({
  tom,
  className,
  children,
}: {
  tom: Tom;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs text-foreground", className)}>
      <span
        className={cn("h-1.5 w-1.5 shrink-0 rounded-full", TOM_DOT_CLASSNAME[tom])}
        aria-hidden="true"
      />
      {children}
    </span>
  );
}

/**
 * `perdaMotivos`: quando o status for "Perdido"/"Perdida" e houver ao menos um
 * motivo estruturado, mostra uma miniatura compacta ("Perdido · Sem interesse")
 * ao lado do badge — nunca a observação completa (ver MotivoPerdaDialog/perfil
 * do contato para o texto integral). Passar `undefined`/`[]` para qualquer
 * status que não seja de perda simplesmente não mostra nada extra.
 */
export function StatusBadge({
  value,
  perdaMotivos,
}: {
  value: string | null | undefined;
  perdaMotivos?: string[] | null;
}) {
  if (!value) return <span className="text-xs text-muted-foreground">—</span>;
  const ehPerda = value === "Perdido" || value === "Perdida";
  const primeiroMotivo =
    ehPerda && perdaMotivos && perdaMotivos.length > 0
      ? (MOTIVO_PERDA_LABEL[perdaMotivos[0] as MotivoPerda] ?? perdaMotivos[0])
      : null;
  const positive = [
    "Cliente",
    "Ganho",
    "Ganha",
    "Aprovada",
    "Oportunidade criada",
    "Reunião agendada",
    "Reunião realizada",
    "Respondeu",
    "Oportunidade aberta",
    "Em conversa",
    "Em negociação",
    "Conectado",
    // Novos status oficiais de contato (reestruturação de ponta a ponta, 2026-08-08).
    "Agendado",
    "Em proposta",
    // Status oficial de Negócio — ciclo contratual (reestruturação Leads →
    // Oportunidades → Negócios, 2026-08-27): contrato em vigor.
    "Ativo",
  ];
  const negative = [
    "Sem interesse",
    "Sem fit",
    "Perdido",
    "Perdida",
    "Pausada",
    "Descartar",
    "Vencida",
    "Cancelada",
  ];
  const warn = [
    "Follow-up necessário",
    "Em andamento",
    "Aguardando retorno",
    "Ajuste de proposta solicitado",
    "Não aceitou",
    "Em agendamento",
    // Status oficial de Negócio — sinaliza atenção (renovação próxima/em curso).
    "Em renovação",
  ];
  const tom: Tom = positive.includes(value)
    ? "success"
    : negative.includes(value)
      ? "destructive"
      : warn.includes(value)
        ? "warning"
        : "neutral";
  return (
    <span className="inline-flex items-center gap-1">
      <ToneBadge tom={tom}>{value}</ToneBadge>
      {primeiroMotivo && (
        <span
          className="text-xs text-muted-foreground truncate max-w-[140px]"
          title={primeiroMotivo}
        >
          · {primeiroMotivo}
        </span>
      )}
    </span>
  );
}

// SituacaoBadge/SituacaoContatosBadge removidos nesta tarefa (fechamento da
// taxonomia canônica, 2026-09-04) — traduziam a situação comercial num
// vocabulário próprio ("Conversa ativa", "Em abordagem"...) exibido ao lado
// do StatusBadge, uma segunda classificação que podia divergir do status
// literal. Empresas agora mostram a "Situação" com `<StatusBadge
// value={statusComercialEmpresa(contatos)} />` — mesmo componente, mesmo
// vocabulário canônico do status de contato (situacao.ts).

/** Badge discreto do resumo de Negócios/Propostas de uma empresa (ver getSituacaoNegociosEmpresa). */
export function NegocioResumoBadge({ situacao }: { situacao: SituacaoNegociosEmpresa }) {
  const tom: Tom =
    situacao.badgeVariant === "success"
      ? "success"
      : situacao.badgeVariant === "destructive"
        ? "destructive"
        : situacao.badgeVariant === "warning"
          ? "warning"
          : "neutral";
  return <ToneSoftBadge tom={tom}>{situacao.labelResumo}</ToneSoftBadge>;
}

/**
 * Prioridade é uma dimensão DELIBERADAMENTE mais leve que Status — indicador
 * + texto, sem caixa/borda, nunca um pill idêntico ao de StatusBadge (ver
 * comentário de ToneDot acima). Mesmo mapeamento de tom por valor de antes
 * (Alta→destructive, Média→warning, Baixa/Descartar/outros→neutral) — só a
 * apresentação mudou.
 */
export function PriorityBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-xs text-muted-foreground">—</span>;
  const tom: Tom = value === "Alta" ? "destructive" : value === "Média" ? "warning" : "neutral";
  return <ToneDot tom={tom}>{value}</ToneDot>;
}
