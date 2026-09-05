import { useQuery } from "@tanstack/react-query";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { comSelectCorrecaoTransicaoStatus } from "@/lib/crm/schemaFlags";
import type { TransicaoStatus } from "@/lib/crm/indicadores";

/** Superset consumido pelas 3 telas: `TransicaoStatus` + `empresa_id`. */
export type TransicaoStatusComEmpresa = TransicaoStatus & { empresa_id: string | null };

/**
 * Histórico de transições de status — FONTE ÚNICA da queryKey
 * `["historico-transicoes"]`, compartilhada pelo Dashboard, por Indicadores
 * Comerciais e por "Estágio do funil" (HistoricoEtapaView).
 *
 * ACHADO QUE ORIGINOU ESTE HOOK (auditoria de fechamento, 2026-09-05): as três
 * telas faziam a MESMA varredura completa de `historico_transicoes_status`
 * (sem nenhum filtro), sob TRÊS chaves diferentes:
 *
 *   ["dashboard","historico"]        -> select byte-idêntico ao de baixo
 *   ["historico-etapa-historico"]    -> select byte-idêntico ao de cima
 *   ["indicadores-historico"]        -> o mesmo + `empresa_id`
 *
 * Como o React Query deduplica SOMENTE por chave, navegar
 * Dashboard -> Indicadores -> Estágio do funil pagava 3 varreduras completas
 * da tabela e mantinha 3 cópias do mesmo dado em memória. Unificando na
 * chave única com o SUPERSET de colunas, a segunda e a terceira tela passam a
 * reaproveitar o cache da primeira.
 *
 * `empresa_id` (a única coluna que não era comum às três) custa 1 coluna a
 * mais para Dashboard/Estágio do funil e elimina uma varredura inteira para
 * Indicadores — troca obviamente favorável.
 *
 * ORDEM: `data_transicao` ascendente. Nenhum consumidor depende dela (todos
 * passam por `agruparHistoricoPorContato`, que ordena internamente — é por
 * isso que o Dashboard funcionava sem `order`), mas ordenar no servidor é
 * grátis aqui e torna o dado previsível para qualquer consumidor futuro.
 *
 * `staleTime` de 2 minutos: mesmo valor que o Dashboard já usava. É seguro
 * porque `invalidarCacheContatos` (cacheKeys.ts) invalida esta chave em toda
 * escrita de contato/histórico — `invalidateQueries` sempre força refetch,
 * independentemente do staleTime.
 *
 * `parallelCount: true`: a tabela passou de 1.457 linhas, então vale a
 * contagem isolada para paginar em paralelo (mesmo critério de Contatos).
 */
export function useHistoricoTransicoes() {
  return useQuery({
    queryKey: ["historico-transicoes"],
    staleTime: 2 * 60_000,
    queryFn: () =>
      fetchAllRows<TransicaoStatusComEmpresa>(
        "historico_transicoes_status",
        comSelectCorrecaoTransicaoStatus(
          "contato_id,empresa_id,status_anterior,status_novo,data_transicao,origem_alteracao",
        ),
        (q) => q.order("data_transicao", { ascending: true }),
        { parallelCount: true },
      ),
  });
}
