import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  SITUACAO_LABEL,
  MOTIVO_PERDA_LABEL,
  type SituacaoEmpresa,
  type SituacaoContatosEmpresa,
  type MotivoPerda,
} from "@/lib/crm/situacao";
import type { SituacaoNegociosEmpresa } from "@/lib/crm/negocios";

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
  const primeiroMotivo = ehPerda && perdaMotivos && perdaMotivos.length > 0
    ? MOTIVO_PERDA_LABEL[perdaMotivos[0] as MotivoPerda] ?? perdaMotivos[0]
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
  ];
  const cls = positive.includes(value)
    ? "bg-success/15 text-success border-success/30"
    : negative.includes(value)
      ? "bg-destructive/10 text-destructive border-destructive/30"
      : warn.includes(value)
        ? "bg-warning/15 text-warning-foreground border-warning/40"
        : "bg-secondary text-secondary-foreground border-border";
  return (
    <span className="inline-flex items-center gap-1">
      <Badge variant="outline" className={cn("font-normal", cls)}>
        {value}
      </Badge>
      {primeiroMotivo && (
        <span className="text-xs text-muted-foreground truncate max-w-[140px]" title={primeiroMotivo}>
          · {primeiroMotivo}
        </span>
      )}
    </span>
  );
}

export function SituacaoBadge({ value }: { value: SituacaoEmpresa }) {
  const cls =
    value === "conversa_ativa" || value === "oportunidade_aberta"
      ? "bg-success/15 text-success border-success/30"
      : value === "sem_abordagem" || value === "sem_contatos"
        ? "bg-secondary text-secondary-foreground border-border"
        : value === "encerrada"
          ? "bg-destructive/10 text-destructive border-destructive/30"
          : "bg-warning/15 text-warning-foreground border-warning/40";
  return (
    <Badge variant="outline" className={cn("font-normal", cls)}>
      {SITUACAO_LABEL[value]}
    </Badge>
  );
}

/**
 * Badge da coluna "Situação" da listagem de Empresas (classificarSituacaoEmpresa,
 * situacao.ts) — distinto de SituacaoBadge (situação da abordagem "oficial", 6
 * valores, calculada a partir de status/oportunidades da empresa). Este badge
 * cobre só os 3 valores derivados dos grupos de contato da página da Empresa.
 */
export function SituacaoContatosBadge({ value }: { value: SituacaoContatosEmpresa }) {
  const cls =
    value === "EM CONVERSA"
      ? "bg-success/15 text-success border-success/30"
      : value === "EM ABORDAGEM"
        ? "bg-warning/15 text-warning-foreground border-warning/40"
        : "bg-secondary text-secondary-foreground border-border";
  return (
    <Badge variant="outline" className={cn("font-normal", cls)}>
      {value}
    </Badge>
  );
}

/** Badge discreto do resumo de Negócios/Propostas de uma empresa (ver getSituacaoNegociosEmpresa). */
export function NegocioResumoBadge({ situacao }: { situacao: SituacaoNegociosEmpresa }) {
  const cls =
    situacao.badgeVariant === "success"
      ? "bg-success/15 text-success border-success/30"
      : situacao.badgeVariant === "destructive"
        ? "bg-destructive/10 text-destructive border-destructive/30"
        : situacao.badgeVariant === "warning"
          ? "bg-warning/15 text-warning-foreground border-warning/40"
          : "bg-secondary text-secondary-foreground border-border";
  return (
    <Badge variant="outline" className={cn("font-normal", cls)}>
      {situacao.labelResumo}
    </Badge>
  );
}

export function PriorityBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-xs text-muted-foreground">—</span>;
  const cls =
    value === "Alta"
      ? "bg-destructive/10 text-destructive border-destructive/30"
      : value === "Média"
        ? "bg-warning/15 text-warning-foreground border-warning/40"
        : value === "Baixa"
          ? "bg-secondary text-secondary-foreground"
          : value === "Descartar"
            ? "bg-muted text-muted-foreground"
            : "bg-secondary";
  return (
    <Badge variant="outline" className={cn("font-normal", cls)}>
      {value}
    </Badge>
  );
}
