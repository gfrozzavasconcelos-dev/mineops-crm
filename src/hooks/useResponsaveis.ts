import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type ResponsavelMin = { id: string; nome: string };

export type ResponsavelCompleto = {
  id: string;
  nome: string;
  email: string | null;
  ativo: boolean;
};

/**
 * "Responsáveis mínimo" (id+nome, para popular selects/mapas de nome) — FONTE
 * ÚNICA da queryKey `["responsaveis"]`, compartilhada por ~15 telas/
 * componentes (auditoria de performance, 2026-09-03). `configuracoes.tsx`
 * NÃO usa este hook de propósito — precisa de email/ativo para a tela de
 * administração de responsáveis e já usa uma chave própria diferente desta
 * (`select("id,nome,email,ativo")` sob outra queryKey), nunca a mesma chave
 * com um shape mais largo (achado de auditoria anterior, ver comentário em
 * configuracoes.tsx).
 *
 * `staleTime` de 5 minutos (achado desta auditoria de performance, medido ao
 * vivo): responsáveis mudam raramente (só via a tela de administração acima,
 * que já invalida `["responsaveis"]` explicitamente em toda mutação — ver
 * `configuracoes.tsx`), mas cada uma das ~15 telas remontava esta MESMA
 * consulta a cada navegação (staleTime 0 = default do TanStack Query),
 * pagando de novo o custo fixo de rede medido ao vivo nesta auditoria
 * (~700-900ms por request neste ambiente, a maior parte do tempo em
 * overhead de transporte, não de processamento — `x-envoy-upstream-service-
 * time` do Supabase ficou em dezenas de ms mesmo quando o request total
 * levou quase 1s). Consolidar numa única implementação com staleTime
 * elimina ~14 requests redundantes por sessão de navegação típica sem
 * comprometer a régua de invalidação já existente (uma mutation real em
 * `["responsaveis"]` sempre força um refetch, staleTime nunca bloqueia
 * `invalidateQueries`).
 */
export function useResponsaveis() {
  return useQuery({
    queryKey: ["responsaveis"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("responsaveis").select("id,nome").order("nome");
      if (error) throw error;
      return (data ?? []) as ResponsavelMin[];
    },
  });
}

/**
 * "Responsáveis completo" (id+nome+email+ativo) — FONTE ÚNICA da queryKey
 * `["responsaveis","completo"]`.
 *
 * Consolidação de 2026-09-05: existiam DUAS queries com `select` byte-idêntico
 * (`id,nome,email,ativo` + `.order("nome")`) sob chaves diferentes —
 * `["responsaveis-admin"]` (configuracoes.tsx) e `["responsaveis","email-ativo"]`
 * (useRegistrarInteracao.ts) —, nenhuma com `staleTime`. Duas chaves para o
 * mesmo dado significam dois requests e duas cópias em cache sem nenhum ganho.
 *
 * Continua SEPARADA de `useResponsaveis` (shape estreito, `id,nome`) de
 * propósito: chave diferente para shape diferente. É exatamente a proteção que
 * o comentário de `useRegistrarInteracao` documentava — o React Query deduplica
 * só pela chave, então dois `select` diferentes NUNCA podem dividir a mesma
 * chave (aqui `["responsaveis"]` e `["responsaveis","completo"]` são chaves
 * distintas; o prefixo compartilhado só serve para a invalidação em cacheKeys.ts
 * pegar as duas de uma vez).
 */
export function useResponsaveisCompletos() {
  return useQuery({
    queryKey: ["responsaveis", "completo"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("responsaveis")
        .select("id,nome,email,ativo")
        .order("nome");
      if (error) throw error;
      return (data ?? []) as ResponsavelCompleto[];
    },
  });
}
