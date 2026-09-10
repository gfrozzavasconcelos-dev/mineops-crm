import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { sanitizeSearchText, escapeIlike } from "@/lib/crm/format";
import { Check, ChevronsUpDown, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ContatoOpcao = {
  id: string;
  nome: string;
  empresa_id: string | null;
  cargo: string | null;
};

const LIMITE_RESULTADOS = 30;

/**
 * Seletor de contato com busca remota — não carrega a base inteira de contatos.
 * Substitui o padrão anterior (fetchAllRows + <Select> com todos os ~2.866
 * contatos) usado em Tarefas/Interações/Oportunidades/Negócios (Rodada 4).
 *
 * O contato já selecionado é resolvido por id (1 registro), nunca pela lista
 * de busca — por isso continua aparecendo ao editar um registro existente
 * mesmo sem digitar nada (Parte 3 do pedido).
 */
export function ContatoCombobox({
  value,
  onChange,
  empresaId,
  placeholder = "Selecionar contato",
  disabled,
  ariaLabel,
}: {
  value: string | null | undefined;
  /** Recebe a opção completa (id/nome/empresa_id/cargo) para permitir preencher
   * outros campos do formulário (ex.: empresa) sem precisar de um novo fetch. */
  onChange: (contato: ContatoOpcao | null) => void;
  /** Quando definido, restringe a busca a contatos desta empresa. */
  empresaId?: string | null;
  placeholder?: string;
  disabled?: boolean;
  /** Nome do campo (ex.: "Contato principal") — achado da auditoria de
   * acessibilidade: o texto visível do trigger é só o nome do contato/
   * placeholder, nunca o nome do campo, então sem isso um leitor de tela não
   * anuncia qual campo é. Combinado com o valor atual no aria-label final. */
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busca, setBusca] = useState("");
  const [buscaDebounced, setBuscaDebounced] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setBuscaDebounced(busca), 350);
    return () => clearTimeout(t);
  }, [busca]);

  useEffect(() => {
    if (!open) {
      setBusca("");
      setBuscaDebounced("");
    }
  }, [open]);

  // Resolve só o contato já vinculado, por id — nunca a base inteira. Mantém o
  // rótulo visível mesmo se ele não aparecer na busca atual (ex.: empresa
  // trocada no formulário, mas o contato continua vinculado até o usuário agir).
  const { data: selecionado, isError: erroSelecionado } = useQuery({
    queryKey: ["contato-combobox-atual", value],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome,empresa_id,cargo")
        .eq("id", value as string)
        .maybeSingle();
      if (error) throw error;
      return data as ContatoOpcao | null;
    },
    enabled: !!value,
    staleTime: 5 * 60_000,
  });

  const {
    data: resultados = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["contato-combobox-busca", buscaDebounced, empresaId ?? null],
    queryFn: async ({ signal }) => {
      let q = supabase
        .from("contatos")
        .select("id,nome,empresa_id,cargo")
        .abortSignal(signal)
        .order("nome")
        .limit(LIMITE_RESULTADOS);
      const termo = sanitizeSearchText(buscaDebounced);
      if (termo) {
        const pattern = `%${escapeIlike(termo)}%`;
        q = q.or(`nome.ilike.${pattern},cargo.ilike.${pattern},email.ilike.${pattern}`);
      }
      if (empresaId) q = q.eq("empresa_id", empresaId);
      const { data, error } = await q;
      if (error) throw error;
      return data as ContatoOpcao[];
    },
    enabled: open,
  });

  // Falha ao resolver o contato vinculado não deve apagar o valor selecionado
  // (Parte 13 do pedido) — só muda o texto exibido, o id continua no formulário.
  const rotulo = !value
    ? null
    : selecionado
      ? selecionado.nome
      : erroSelecionado
        ? "Erro ao carregar contato"
        : selecionado === null
          ? "Contato não encontrado (removido)"
          : "Carregando…";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel ? `${ariaLabel}: ${rotulo ?? placeholder}` : undefined}
          disabled={disabled}
          className="w-full justify-between font-normal h-9"
        >
          <span className={cn("truncate text-left", !rotulo && "text-muted-foreground")}>
            {rotulo ?? placeholder}
          </span>
          <span className="flex items-center gap-1 shrink-0">
            {value && !disabled && (
              // Achado da auditoria de acessibilidade: era um <span onClick>, focável só no
              // mouse. tabIndex/role/onKeyDown tornam o "limpar" alcançável via teclado sem
              // mudar o layout existente. O span some do DOM assim que value fica null (a
              // condição acima deixa de bater) — sem o foco explícito no trigger, o foco
              // ficaria perdido (volta para o document.body) depois de limpar via teclado.
              <span
                role="button"
                tabIndex={0}
                title="Limpar seleção"
                aria-label="Limpar seleção"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(null);
                  triggerRef.current?.focus();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onChange(null);
                    triggerRef.current?.focus();
                  }
                }}
              >
                <X className="h-3.5 w-3.5 opacity-50 hover:opacity-100" />
              </span>
            )}
            <ChevronsUpDown className="h-4 w-4 opacity-50" />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Nome, cargo ou e-mail…"
            value={busca}
            onValueChange={setBusca}
          />
          <CommandList>
            {isLoading && (
              <div className="py-6 flex items-center justify-center text-sm text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Buscando…
              </div>
            )}
            {!isLoading && isError && (
              <div className="py-6 text-center text-sm text-destructive">
                Erro ao buscar contatos — tente novamente.
              </div>
            )}
            {!isLoading && !isError && <CommandEmpty>Nenhum contato encontrado.</CommandEmpty>}
            {!isLoading && !isError && (
              <CommandGroup>
                {resultados.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={c.id}
                    onSelect={() => {
                      onChange(c);
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn("h-4 w-4", value === c.id ? "opacity-100" : "opacity-0")}
                    />
                    <span className="truncate">
                      {c.nome}
                      {c.cargo && <span className="text-muted-foreground"> · {c.cargo}</span>}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
