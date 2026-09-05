import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useResponsaveisCompletos } from "./useResponsaveis";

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

  // Shape COMPLETO (email/ativo) sob chave própria — nunca ["responsaveis"]
  // sozinha, que ~14 telas usam com o select estreito (id,nome). O React Query
  // deduplica só pela chave, então dois selects sob a mesma chave fariam um
  // "vencer" e o outro ler um shape que não pediu (achado de 2026-08-13: isso
  // zerava email/ativo e `responsavelAtual` nunca casava). Desde 2026-09-05 a
  // query vive em `useResponsaveisCompletos` — era byte-idêntica à de
  // /configuracoes, que usava OUTRA chave para o MESMO dado.
  const { data: responsaveis = [], isLoading } = useResponsaveisCompletos();

  const responsavelAtual = useMemo(() => {
    if (!email) return null;
    return (
      responsaveis.find((r) => r.ativo && (r.email ?? "").toLowerCase().trim() === email) ?? null
    );
  }, [responsaveis, email]);

  return { responsavelAtual, responsaveis, carregando: isLoading, emailUsuario: email };
}
