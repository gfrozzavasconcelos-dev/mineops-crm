import { useCallback, useState } from "react";

/**
 * Rastreia quais chaves (tipicamente `${contatoId}:${campo}`) têm uma
 * mutation em voo — usado para desabilitar só a célula que está salvando,
 * nunca a mutation inteira. Antes, `fieldMut.isPending` (um único objeto de
 * mutation compartilhado pela tabela inteira) desabilitava toda célula de
 * toda linha enquanto qualquer uma estivesse salvando — editar o Serviço/
 * Produto do contato A travava momentaneamente o Status do contato B.
 */
export function usePendingKeys() {
  const [pending, setPending] = useState<Set<string>>(new Set());

  const add = useCallback((chave: string) => {
    setPending((prev) => {
      const next = new Set(prev);
      next.add(chave);
      return next;
    });
  }, []);

  const remove = useCallback((chave: string) => {
    setPending((prev) => {
      if (!prev.has(chave)) return prev;
      const next = new Set(prev);
      next.delete(chave);
      return next;
    });
  }, []);

  const has = useCallback((chave: string) => pending.has(chave), [pending]);

  return { has, add, remove };
}
