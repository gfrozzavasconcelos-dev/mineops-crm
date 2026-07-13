import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * Seletor compacto de "visão" (Geral / Prioridade alta / etc.) — substitui a
 * faixa extensa de Tabs nas páginas de listagem. Usa o <Select> já existente
 * (Radix): navegação por setas, Enter seleciona, Escape fecha e check na
 * opção ativa já vêm de fábrica, sem lógica nova de teclado/acessibilidade
 * para manter (auditoria de interface executiva).
 *
 * `views` deve ser a MESMA constante estática já usada pela página (nunca
 * recriada por render) — este componente não adiciona nenhuma lista própria.
 */
export function ViewSelector<T extends string>({
  views,
  value,
  onChange,
  label = "Visão",
  className,
}: {
  views: readonly { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
  className?: string;
}) {
  const ativo = views.find((v) => v.key === value);
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger
        className={className ?? "w-auto min-w-[190px] max-w-full gap-1.5"}
        aria-label={`${label} atual: ${ativo?.label ?? value}. Abrir para trocar.`}
      >
        <SelectValue>
          <span className="text-muted-foreground">{label}: </span>
          <span className="font-medium text-foreground">{ativo?.label ?? value}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {views.map((v) => (
          <SelectItem key={v.key} value={v.key}>
            {v.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
