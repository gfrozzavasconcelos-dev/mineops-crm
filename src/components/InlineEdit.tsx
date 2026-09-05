import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { formatDateBR } from "@/lib/crm/format";

// ---------------------------------------------------------------------------
// MONTAGEM SOB DEMANDA DOS SELECTS INLINE (auditoria de performance,
// 2026-09-05) — achado medido, não teórico.
//
// `InlineText`, `InlineMultiSelect` e `InlineTextarea` já nasceram assim: em
// repouso renderizam um <button> barato e só montam o editor de verdade quando
// o usuário clica. `InlineSelect`/`InlineBadgeSelect` eram a exceção — montavam
// um Radix <Select> COMPLETO (Root + Trigger + Content + um <SelectItem> por
// opção) em toda célula, o tempo inteiro, mesmo sem ninguém abrir nada.
//
// Custo real medido em /contatos (50 linhas, 98 empresas, 3 responsáveis):
//   6 Selects por linha × ~136 <SelectItem> = ~6.800 elementos React criados
//   por render da tabela, só para dropdowns fechados; 72 nós de DOM por linha;
//   ~300 instâncias de Radix Select vivas ao mesmo tempo.
// Perfil de CPU (JS Self-Profiling API) da aplicação de um filtro: 8,2s de
// main thread, dominado por `commitMutationEffectsOnFiber`,
// `commitDeletionEffectsOnFiber` (React destruindo/recriando essa árvore) e
// `ReactElement` (alocação desses elementos).
//
// Agora o estado de repouso é um <button> com o MESMO visual do
// `SelectTrigger` (mesmas classes base + o mesmo ChevronDown que só aparece no
// hover/foco), e o Radix Select só é montado — já aberto (`defaultOpen`) —
// depois da ativação, de modo que continua sendo UM clique para abrir. Ao
// fechar, volta ao botão barato. Comportamento de teclado, aria e visual
// preservados; ganha-se a árvore inteira que não existe mais em repouso.
// ---------------------------------------------------------------------------

/** Classes base do `SelectTrigger` (ui/select.tsx) — replicadas para o botão de
 * repouso ficar pixel-a-pixel igual ao gatilho real que ele substitui. */
const CLASSES_BASE_GATILHO =
  "flex h-9 w-full items-center justify-between whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm ring-offset-background cursor-pointer data-[placeholder]:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1";

/**
 * Ativação sob demanda: `ativo` monta o Select real; ao voltar para repouso,
 * devolve o foco ao botão SÓ quando ninguém mais o tomou (se o usuário clicou
 * fora, em outro campo, aquele campo continua com o foco — nunca roubamos).
 */
function useAtivacaoInline() {
  const [ativo, setAtivo] = useState(false);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const estavaAtivoRef = useRef(false);

  useEffect(() => {
    if (ativo) {
      estavaAtivoRef.current = true;
      return;
    }
    if (!estavaAtivoRef.current) return;
    estavaAtivoRef.current = false;
    const focoAtual = document.activeElement;
    if (!focoAtual || focoAtual === document.body) botaoRef.current?.focus();
  }, [ativo]);

  return { ativo, setAtivo, botaoRef };
}

/**
 * Botão de repouso — mesmo visual do `SelectTrigger`, custo de um <button>.
 * `aria-haspopup="listbox"` + `aria-expanded={false}` mantêm a semântica de
 * "botão que abre uma lista" para leitor de tela, igual ao gatilho do Radix.
 * ArrowDown/ArrowUp também ativam (o gatilho do Radix abre com essas teclas —
 * Enter/Space já vêm de graça por ser um <button>).
 */
function GatilhoRepouso({
  botaoRef,
  className,
  disabled,
  ariaLabel,
  ehPlaceholder,
  onAtivar,
  classesIcone,
  children,
}: {
  botaoRef: React.Ref<HTMLButtonElement>;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
  ehPlaceholder?: boolean;
  onAtivar: () => void;
  classesIcone?: string;
  children: ReactNode;
}) {
  return (
    <button
      ref={botaoRef}
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      aria-haspopup="listbox"
      aria-expanded={false}
      data-placeholder={ehPlaceholder ? "" : undefined}
      onClick={onAtivar}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          onAtivar();
        }
      }}
      className={cn(CLASSES_BASE_GATILHO, className)}
    >
      {children}
      <ChevronDown className={cn("h-4 w-4 opacity-50", classesIcone)} />
    </button>
  );
}

/** Campo de texto/data editável com clique — exibe como leitura normal, vira input ao clicar. */
export function InlineText({
  value,
  onSave,
  placeholder = "—",
  type = "text",
  valueClassName = "",
  className = "",
  disabled,
}: {
  value: string | null;
  onSave: (v: string) => void;
  placeholder?: string;
  type?: "text" | "date";
  valueClassName?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);

  if (editing) {
    return (
      <Input
        autoFocus
        type={type}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (draft !== (value ?? "")) onSave(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(value ?? "");
            setEditing(false);
          }
        }}
        className={`h-7 text-sm w-44 ml-auto ${className}`}
      />
    );
  }
  const display = type === "date" ? formatDateBR(value) : value || placeholder;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => setEditing(true)}
      className={`text-right hover:bg-muted rounded px-1.5 py-0.5 -mx-1.5 cursor-text transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${!value ? "text-muted-foreground" : ""} ${valueClassName}`}
    >
      {display}
    </button>
  );
}

/**
 * Select editável inline com aparência discreta (sem borda) até o usuário
 * interagir. Baseado em Radix Select — fechar por Esc/clique fora, navegação
 * por teclado e foco visível já vêm de fábrica, sem precisar reimplementar.
 */
export function InlineSelect({
  value,
  onSave,
  options,
  placeholder,
  disabled,
  ariaLabel,
}: {
  value: string;
  onSave: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const { ativo, setAtivo, botaoRef } = useAtivacaoInline();
  // O ícone de seta fica invisível até hover/focus — sem isso, toda célula
  // editável da tabela mostrava uma seta permanente, mesmo sem o usuário
  // interagir (achado do redesign "Precision Enterprise", Seção 11: "não
  // colocar dropdown arrow em todo lugar o tempo inteiro"). O texto/valor em si
  // continua sempre visível — só o ícone de affordance é que aparece sob demanda.
  const classes =
    "h-7 w-auto border-none shadow-none bg-transparent hover:bg-muted px-1.5 -mx-1.5 text-sm gap-1 justify-end [&>span]:text-right disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:opacity-0 [&_svg]:transition-opacity hover:[&_svg]:opacity-50 focus:[&_svg]:opacity-50 data-[state=open]:[&_svg]:opacity-50";

  if (!ativo) {
    // Mesma regra do Radix: valor sem item correspondente exibe o placeholder
    // (é justamente por isso que existe `getOpcoesStatusComLegado` — incluir o
    // valor legado nas opções para ele não sumir da tela).
    const rotulo = options.find((o) => o.value === value)?.label;
    return (
      <GatilhoRepouso
        botaoRef={botaoRef}
        className={classes}
        disabled={disabled}
        ariaLabel={ariaLabel}
        ehPlaceholder={rotulo === undefined}
        onAtivar={() => setAtivo(true)}
      >
        <span>{rotulo ?? placeholder ?? "—"}</span>
      </GatilhoRepouso>
    );
  }

  return (
    <Select
      value={value}
      onValueChange={onSave}
      disabled={disabled}
      defaultOpen
      onOpenChange={(aberto) => {
        if (!aberto) setAtivo(false);
      }}
    >
      <SelectTrigger aria-label={ariaLabel} className={classes}>
        <SelectValue placeholder={placeholder ?? "—"} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Select editável inline cujo gatilho mantém a aparência de um badge (ex.:
 * StatusBadge, PriorityBadge). Baseado em Radix Select — fechar por Esc/clique
 * fora, navegação por teclado e foco visível já vêm de fábrica.
 */
export function InlineBadgeSelect({
  value,
  onSave,
  options,
  renderBadge,
  disabled,
  ariaLabel,
}: {
  value: string;
  onSave: (v: string) => void;
  options: readonly string[];
  renderBadge: (v: string) => React.ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const { ativo, setAtivo, botaoRef } = useAtivacaoInline();
  // Mesmo princípio de InlineSelect acima — a seta só aparece sob hover/focus,
  // nunca permanentemente ao lado do badge.
  const classes =
    "h-auto w-auto gap-1 border-none shadow-none bg-transparent p-0 hover:opacity-80 transition-opacity rounded disabled:opacity-50 disabled:cursor-not-allowed [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0 [&>svg]:opacity-0 [&>svg]:transition-opacity hover:[&>svg]:opacity-50 focus:[&>svg]:opacity-50 data-[state=open]:[&>svg]:opacity-50";

  if (!ativo) {
    return (
      <GatilhoRepouso
        botaoRef={botaoRef}
        className={classes}
        disabled={disabled}
        ariaLabel={ariaLabel}
        onAtivar={() => setAtivo(true)}
        // O badge já é o conteúdo visível; o tamanho do ícone vem das classes
        // do gatilho ([&>svg]:h-3 etc.), igual ao gatilho real do Radix.
      >
        {renderBadge(value)}
      </GatilhoRepouso>
    );
  }

  return (
    <Select
      value={value}
      onValueChange={onSave}
      disabled={disabled}
      defaultOpen
      onOpenChange={(aberto) => {
        if (!aberto) setAtivo(false);
      }}
    >
      <SelectTrigger aria-label={ariaLabel} className={classes}>
        {renderBadge(value)}
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Múltipla seleção editável com clique — exibe badges pequenos (ou "—" se vazio),
 * vira uma checklist de badges clicáveis com "Salvar"/"Cancelar" ao clicar.
 * Usado para canais de conversa (LinkedIn/WhatsApp/E-mail), mas genérico.
 * Não é baseado em Radix (é um checklist simples) — por isso fecha por Esc e
 * por clique fora manualmente (descartando o rascunho, sem salvar), igual ao
 * comportamento nativo dos demais Inline*Select baseados em Radix Select.
 */
export function InlineMultiSelect({
  value,
  onSave,
  options,
  labels,
  emptyLabel = "—",
  align = "end",
  disabled,
  ariaLabel,
}: {
  value: string[];
  onSave: (v: string[]) => void;
  options: readonly string[];
  /** Rótulo de exibição por valor (ex.: código "sem_fit" → "Sem fit") — opcional;
   * sem isso, exibe o próprio valor (comportamento original, inalterado). */
  labels?: Record<string, string>;
  /** Texto exibido quando `value` está vazio — "—" por padrão (comportamento
   * original, inalterado para os usos existentes como canais_conversa). */
  emptyLabel?: string;
  align?: "start" | "end";
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>(value);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (!editing) return;
    function fecharSemSalvar() {
      setDraft(value);
      setEditing(false);
    }
    function aoClicarFora(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node))
        fecharSemSalvar();
    }
    function aoPressionarTecla(e: KeyboardEvent) {
      if (e.key === "Escape") fecharSemSalvar();
    }
    document.addEventListener("mousedown", aoClicarFora);
    document.addEventListener("keydown", aoPressionarTecla);
    return () => {
      document.removeEventListener("mousedown", aoClicarFora);
      document.removeEventListener("keydown", aoPressionarTecla);
    };
  }, [editing, value]);

  const alignClass = align === "start" ? "justify-start" : "justify-end";

  if (editing) {
    const toggle = (opt: string) =>
      setDraft((d) => (d.includes(opt) ? d.filter((x) => x !== opt) : [...d, opt]));
    return (
      <div
        ref={containerRef}
        className={`flex flex-col gap-1.5 ${align === "start" ? "items-start" : "items-end"}`}
      >
        <div className={`flex flex-wrap gap-1 ${alignClass}`}>
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              aria-pressed={draft.includes(opt)}
              onClick={() => toggle(opt)}
              className={`text-xs px-2 py-0.5 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                draft.includes(opt)
                  ? "bg-accent/15 border-accent text-accent"
                  : "bg-secondary text-secondary-foreground border-border hover:bg-muted"
              }`}
            >
              {labels?.[opt] ?? opt}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              onSave(draft);
              setEditing(false);
            }}
          >
            Salvar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDraft(value);
              setEditing(false);
            }}
          >
            Cancelar
          </Button>
        </div>
      </div>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={() => setEditing(true)}
      className={`flex flex-wrap gap-1 ${alignClass} hover:bg-muted rounded px-1.5 py-0.5 -mx-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed`}
    >
      {value.length === 0 ? (
        <span className="text-muted-foreground text-sm">{emptyLabel}</span>
      ) : (
        // Tag discreta, sem borda (redesign "Precision Enterprise", Seção 11
        // — "reduzir chips"/"não usar badge chamativa para metadado
        // secundário"): antes tinha o MESMO peso visual (borda + rounded-full
        // + bg-secondary) de StatusBadge, competindo com o status na mesma
        // célula (ex.: canais_conversa empilhado sob o Status em
        // contatos/index.tsx). Nunca usado para status/prioridade/situação —
        // só para tags livres (canais de conversa, serviços/produto).
        value.map((v) => (
          <span
            key={v}
            className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
          >
            {labels?.[v] ?? v}
          </span>
        ))
      )}
    </button>
  );
}

/** Observações: clique para editar em textarea; "Salvar"/"Cancelar" discretos. */
export function InlineTextarea({
  value,
  onSave,
}: {
  value: string | null;
  onSave: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);

  if (editing) {
    return (
      <div className="space-y-2">
        <Textarea autoFocus rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              onSave(draft.trim());
              setEditing(false);
            }}
          >
            Salvar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDraft(value ?? "");
              setEditing(false);
            }}
          >
            Cancelar
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        // Achado da auditoria de acessibilidade: era um <div onClick>, só entrava
        // no modo de edição via mouse. tabIndex/role/onKeyDown tornam alcançável
        // por teclado sem mudar o layout existente.
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setEditing(true);
        }
      }}
      className="cursor-text hover:bg-muted/50 rounded p-1.5 -m-1.5 whitespace-pre-wrap min-h-[2em] transition-colors"
    >
      {value ? (
        value
      ) : (
        <span className="text-muted-foreground">Clique para adicionar observações</span>
      )}
    </div>
  );
}
