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
