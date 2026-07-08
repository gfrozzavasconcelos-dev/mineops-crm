import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateBR } from "@/lib/crm/format";

/** Campo de texto/data editável com clique — exibe como leitura normal, vira input ao clicar. */
export function InlineText({ value, onSave, placeholder = "—", type = "text", valueClassName = "", className = "" }: {
  value: string | null; onSave: (v: string) => void; placeholder?: string;
  type?: "text" | "date"; valueClassName?: string; className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  useEffect(() => { setDraft(value ?? ""); }, [value]);

  if (editing) {
    return (
      <Input
        autoFocus
        type={type}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { setEditing(false); if (draft !== (value ?? "")) onSave(draft); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { setDraft(value ?? ""); setEditing(false); }
        }}
        className={`h-7 text-sm w-44 ml-auto ${className}`}
      />
    );
  }
  const display = type === "date" ? formatDateBR(value) : (value || placeholder);
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={`text-right hover:bg-muted rounded px-1.5 py-0.5 -mx-1.5 cursor-text transition-colors ${!value ? "text-muted-foreground" : ""} ${valueClassName}`}
    >
      {display}
    </button>
  );
}

/** Select editável inline com aparência discreta (sem borda) até o usuário interagir. */
export function InlineSelect({ value, onSave, options, placeholder }: {
  value: string; onSave: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string;
}) {
  return (
    <Select value={value} onValueChange={onSave}>
      <SelectTrigger className="h-7 w-auto border-none shadow-none bg-transparent hover:bg-muted px-1.5 -mx-1.5 text-sm gap-1 justify-end [&>span]:text-right">
        <SelectValue placeholder={placeholder ?? "—"} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** Select editável inline cujo gatilho mantém a aparência de um badge (ex.: StatusBadge, PriorityBadge). */
export function InlineBadgeSelect({ value, onSave, options, renderBadge }: {
  value: string; onSave: (v: string) => void; options: readonly string[]; renderBadge: (v: string) => React.ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onSave}>
      <SelectTrigger className="h-auto w-auto gap-1 border-none shadow-none bg-transparent p-0 hover:opacity-80 transition-opacity rounded [&>svg]:h-3 [&>svg]:w-3 [&>svg]:opacity-50 [&>svg]:shrink-0">
        {renderBadge(value)}
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * Múltipla seleção editável com clique — exibe badges pequenos (ou "—" se vazio),
 * vira uma checklist de badges clicáveis com "Salvar"/"Cancelar" ao clicar.
 * Usado para canais de conversa (LinkedIn/WhatsApp/E-mail), mas genérico.
 */
export function InlineMultiSelect({ value, onSave, options, align = "end" }: {
  value: string[]; onSave: (v: string[]) => void; options: readonly string[]; align?: "start" | "end";
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>(value);

  useEffect(() => { setDraft(value); }, [value]);

  const alignClass = align === "start" ? "justify-start" : "justify-end";

  if (editing) {
    const toggle = (opt: string) => setDraft((d) => (d.includes(opt) ? d.filter((x) => x !== opt) : [...d, opt]));
    return (
      <div className={`flex flex-col gap-1.5 ${align === "start" ? "items-start" : "items-end"}`}>
        <div className={`flex flex-wrap gap-1 ${alignClass}`}>
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => toggle(opt)}
              className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                draft.includes(opt)
                  ? "bg-accent/15 border-accent text-accent"
                  : "bg-secondary text-secondary-foreground border-border hover:bg-muted"
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => { onSave(draft); setEditing(false); }}>Salvar</Button>
          <Button size="sm" variant="ghost" onClick={() => { setDraft(value); setEditing(false); }}>Cancelar</Button>
        </div>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={`flex flex-wrap gap-1 ${alignClass} hover:bg-muted rounded px-1.5 py-0.5 -mx-1.5 transition-colors`}
    >
      {value.length === 0
        ? <span className="text-muted-foreground text-sm">—</span>
        : value.map((v) => (
            <span key={v} className="text-xs px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground border border-border">{v}</span>
          ))}
    </button>
  );
}

/** Observações: clique para editar em textarea; "Salvar"/"Cancelar" discretos. */
export function InlineTextarea({ value, onSave }: { value: string | null; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  useEffect(() => { setDraft(value ?? ""); }, [value]);

  if (editing) {
    return (
      <div className="space-y-2">
        <Textarea autoFocus rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="flex gap-2">
          <Button size="sm" onClick={() => { onSave(draft.trim()); setEditing(false); }}>Salvar</Button>
          <Button size="sm" variant="ghost" onClick={() => { setDraft(value ?? ""); setEditing(false); }}>Cancelar</Button>
        </div>
      </div>
    );
  }
  return (
    <div
      onClick={() => setEditing(true)}
      className="cursor-text hover:bg-muted/50 rounded p-1.5 -m-1.5 whitespace-pre-wrap min-h-[2em] transition-colors"
    >
      {value ? value : <span className="text-muted-foreground">Clique para adicionar observações</span>}
    </div>
  );
}
