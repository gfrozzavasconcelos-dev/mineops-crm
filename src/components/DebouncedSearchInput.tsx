import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Input de busca com debounce ISOLADO — a digitação nunca é state do componente
 * pai (página com a tabela/lista). Antes, cada uma das 5 páginas de listagem
 * (Contatos, Empresas, Interações, Tarefas, Negócios) guardava o texto digitado
 * como useState do próprio componente da página — isso re-renderiza a página
 * inteira (tabela, cabeçalhos, diálogos) a cada tecla, mesmo a busca real só
 * disparando depois do debounce. Auditoria de performance: essa é a causa raiz
 * da "sensação de travamento" ao digitar, não a rede (achado: busca de Contatos).
 *
 * `value` é o valor JÁ CONFIRMADO (debounced) que o pai usa na query/URL — só
 * usado para sincronizar de fora para dentro (ex.: back/forward do navegador,
 * "Limpar filtros"), nunca escrito a cada tecla.
 */
export function DebouncedSearchInput({
  value,
  onDebouncedChange,
  placeholder = "Buscar…",
  delayMs = 300,
  className,
  inputClassName,
}: {
  value: string;
  onDebouncedChange: (v: string) => void;
  placeholder?: string;
  delayMs?: number;
  className?: string;
  inputClassName?: string;
}) {
  const [texto, setTexto] = useState(value);
  const montouRef = useRef(false);
  const onDebouncedChangeRef = useRef(onDebouncedChange);
  onDebouncedChangeRef.current = onDebouncedChange;

  // Sincroniza de fora para dentro (nunca é o que dispara a busca).
  useEffect(() => {
    setTexto(value);
  }, [value]);

  useEffect(() => {
    if (!montouRef.current) {
      montouRef.current = true;
      return;
    }
    const t = setTimeout(() => onDebouncedChangeRef.current(texto), delayMs);
    return () => clearTimeout(t);
  }, [texto, delayMs]);

  return (
    <div className={cn("relative", className)}>
      <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input
        placeholder={placeholder}
        className={cn("pl-8", inputClassName)}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
    </div>
  );
}
