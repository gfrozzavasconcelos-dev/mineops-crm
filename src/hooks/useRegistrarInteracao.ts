import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth/AuthProvider";

/**
 * Responsável correspondente ao usuário autenticado.
 *
 * Prioridade da regra de negócio: (1) quem executou a ação. O casamento é por
 * e-mail — `responsaveis.email` contra `auth.user.email`. Quando não há
 * correspondência, devolve `null` e a ação é BLOQUEADA na UI: gravar com um
 * responsável genérico é o que produziu 3.063 contatos órfãos na base.
 */
export function useResponsavelAtual() {
  const auth = useAuth();
  const email = auth.user?.email?.toLowerCase().trim() ?? null;

  // Chave PRÓPRIA ("responsaveis", "email-ativo"), nunca ["responsaveis"] sozinha —
  // ~14 telas já usam essa chave com select("id,nome") (mais estreito). Achado da
  // auditoria de 2026-08-13: como o cache do TanStack Query dedupe só pela chave
  // (nunca pelo select), duas queries diferentes sob a MESMA chave literal fazem
  // uma delas "vencer" e a outra ler um shape que não pediu — aqui isso zerava
  // silenciosamente `email`/`ativo` (undefined) sempre que o usuário navegasse
  // para outra tela antes de abrir o raio, fazendo `responsavelAtual` nunca casar
  // mesmo com o responsável corretamente cadastrado.
  const { data: responsaveis = [], isLoading } = useQuery({
    queryKey: ["responsaveis", "email-ativo"],
    queryFn: async () =>
      ((await supabase.from("responsaveis").select("id,nome,email,ativo").order("nome")).data ??
        []) as { id: string; nome: string; email: string | null; ativo: boolean }[],
  });

  const responsavelAtual = useMemo(() => {
    if (!email) return null;
    return (
      responsaveis.find((r) => r.ativo && (r.email ?? "").toLowerCase().trim() === email) ?? null
    );
  }, [responsaveis, email]);

  return { responsavelAtual, responsaveis, carregando: isLoading, emailUsuario: email };
}
