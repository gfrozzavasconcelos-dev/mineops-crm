import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  derivarModeloComercial,
  type InteracaoModelo,
  type ModeloComercialContato,
  type TransicaoStatusModelo,
} from "@/lib/crm/modeloComercial";

/**
 * Deriva o modelo comercial dos contatos DA PÁGINA ATUAL.
 *
 * DUAS consultas para todos os ids da página (`.in("contato_id", ids)`, uma para
 * interações e outra para histórico de transições de status), nunca uma por
 * contato — a paginação server-side continua intacta e não há N+1.
 *
 * O histórico entra como evidência de apoio (fatos historicamente provados que
 * nem a interação nem o status atual conseguem mais atestar sozinhos, ex.:
 * contato que passou por "Em nutrição" e depois foi marcado "Perdido" sem
 * nenhuma interação registrada) — nunca substitui evento real, ver
 * derivarModeloComercial.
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

  const { data: historicoPorContato = {}, isLoading: carregandoHistorico } = useQuery({
    queryKey: ["modelo-comercial", "historico-status-pagina", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("historico_transicoes_status")
        .select("contato_id,status_novo,data_transicao,responsavel_id")
        .in("contato_id", ids)
        .order("data_transicao", { ascending: true });
      if (error) throw error;
      const mapa: Record<string, TransicaoStatusModelo[]> = {};
      for (const t of (data ?? []) as (TransicaoStatusModelo & { contato_id: string | null })[]) {
        if (!t.contato_id) continue;
        (mapa[t.contato_id] ??= []).push(t);
      }
      return mapa;
    },
  });

  const modeloPorContato = useMemo(() => {
    const mapa: Record<string, ModeloComercialContato> = {};
    for (const c of contatos) {
      mapa[c.id] = derivarModeloComercial(
        c,
        interacoesPorContato[c.id] ?? [],
        historicoPorContato[c.id] ?? [],
      );
    }
    return mapa;
  }, [contatos, interacoesPorContato, historicoPorContato]);

  return {
    modeloPorContato,
    carregandoInteracoes: isLoading || carregandoHistorico,
  };
}
