import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  derivarModeloComercial,
  type InteracaoModelo,
  type ModeloComercialContato,
} from "@/lib/crm/modeloComercial";

/**
 * Deriva o modelo comercial dos contatos DA PÁGINA ATUAL.
 *
 * UMA consulta para todos os ids da página (`.in("contato_id", ids)`), nunca uma
 * por contato — a paginação server-side continua intacta e não há N+1.
 *
 * LIMITE IMPORTANTE E DELIBERADO: isto enxerga só a página carregada. Serve para
 * EXIBIR a jornada de quem está na tela, jamais para filtrar a base inteira por
 * um segmento derivado — um filtro assim daria a impressão de cobrir tudo e
 * mostraria apenas a página. Filtro global por segmento exige agregação no banco
 * (ver a proposta de RPC/coluna no relatório).
 */
export function useModeloComercialPagina(
  contatos: {
    id: string;
    status: string;
    responsavel_id?: string | null;
    proximo_followup?: string | null;
    verificacoes_convite?: number | null;
    verificacao_convite_em?: string | null;
  }[],
) {
  // Chave estável: a mesma página não refaz a consulta a cada re-render.
  const ids = useMemo(
    () =>
      contatos
        .map((c) => c.id)
        .slice()
        .sort(),
    [contatos],
  );

  const { data: interacoesPorContato = {}, isLoading } = useQuery({
    queryKey: ["modelo-comercial", "interacoes-pagina", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("interacoes")
        .select(
          "id,contato_id,tipo,data,canal,responsavel_id,resultado,proxima_acao,proximo_followup",
        )
        .in("contato_id", ids)
        .order("data", { ascending: true });
      if (error) throw error;
      const mapa: Record<string, InteracaoModelo[]> = {};
      for (const i of (data ?? []) as (InteracaoModelo & { contato_id: string | null })[]) {
        if (!i.contato_id) continue;
        (mapa[i.contato_id] ??= []).push(i);
      }
      return mapa;
    },
  });

  const modeloPorContato = useMemo(() => {
    const mapa: Record<string, ModeloComercialContato> = {};
    for (const c of contatos) {
      mapa[c.id] = derivarModeloComercial(c, interacoesPorContato[c.id] ?? []);
    }
    return mapa;
  }, [contatos, interacoesPorContato]);

  return { modeloPorContato, carregandoInteracoes: isLoading };
}
