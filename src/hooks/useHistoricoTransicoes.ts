import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { comSelectCorrecaoTransicaoStatus } from "@/lib/crm/schemaFlags";
import type { TransicaoStatus } from "@/lib/crm/indicadores";

/** Superset consumido pelas 3 telas: `TransicaoStatus` + `empresa_id`. */
export type TransicaoStatusComEmpresa = TransicaoStatus & { empresa_id: string | null };

/** Colunas do histórico — superset único usado pelas duas variantes deste hook (nunca dois selects que possam divergir). */
const COLUNAS_HISTORICO = comSelectCorrecaoTransicaoStatus(
  "contato_id,empresa_id,status_anterior,status_novo,data_transicao,origem_alteracao",
);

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
        COLUNAS_HISTORICO,
        (q) => q.order("data_transicao", { ascending: true }),
        { parallelCount: true },
      ),
  });
}

/**
 * Histórico SÓ dos contatos informados — variante estreita para quem precisa
 * da trajetória de uma população pequena e conhecida, nunca da tabela inteira.
 *
 * ACHADO QUE ORIGINOU ESTA VARIANTE (auditoria técnica, 2026-09-10, medido no
 * banco vivo): o Dashboard — a tela de entrada, que TODA sessão paga — usava
 * `useHistoricoTransicoes()` (varredura completa) para calcular UM indicador,
 * "Perdidos após agendamento", que por definição só olha os contatos hoje em
 * "Perdido". Eram 29 contatos de 3.449 (0,84% da base), e a varredura trazia
 * 2.444 linhas / ~760 KB em 3 requisições para descartar 96% delas. Filtrando
 * por `contato_id`: 96 linhas / ~30 KB em 1 requisição, com o MESMO resultado
 * (14 = 14, conferido com dado real antes da troca).
 *
 * POR QUE NÃO UMA RPC AGREGADA: a regra do indicador
 * (`filtrarContatosQueAlcancaramEtapa` + `agruparHistoricoPorContato`,
 * indicadores.ts) envolve resolução recursiva de anulação
 * (`anula_transicao_id`, com reescrita de `status_anterior` e cancelamento de
 * efeito líquido) e o rank linear das etapas oficiais — regra comercial não
 * trivial. Reimplementá-la em SQL criaria uma SEGUNDA fonte da mesma regra,
 * exatamente o que a própria convenção de RPC deste projeto proíbe (ver
 * 20260904130000_leads_contagem_status_prioridade.sql: "esta function NUNCA
 * decide regra comercial"). Estreitando a CONSULTA em vez de mover a REGRA, a
 * paridade é garantida por construção: roda o mesmo código TypeScript, só com
 * as linhas que ele poderia ler.
 *
 * TROCA ACEITA CONSCIENTEMENTE: quem for Dashboard -> Indicadores agora paga
 * 96 linhas aqui + 2.444 lá (a chave é outra, então não reaproveita), contra
 * 2.444 no total antes. Vale: o Dashboard é universal e a varredura completa
 * só é realmente necessária no BI (coorte datada), que poucas sessões abrem.
 *
 * Chave PRÓPRIA (`["historico-transicoes","contatos",ids]`) — nunca a chave
 * larga: dois shapes diferentes sob a mesma chave é a colisão silenciosa que
 * a docstring acima já descreve. `enabled` falso sem ids (nada a buscar, o
 * indicador é 0 por definição). Sem `parallelCount`: a população é pequena e
 * a contagem isolada custaria uma requisição a mais do que o próprio dado.
 */
export function useHistoricoTransicoesDeContatos(contatoIds: readonly string[]) {
  // Ordenado + string: mesma normalização de chave usada por
  // `useLeadsCardExtras` — a mesma população em ordem diferente é a MESMA
  // entrada de cache, nunca uma segunda varredura.
  const idsOrdenados = useMemo(() => [...contatoIds].sort(), [contatoIds]);
  const idsKey = idsOrdenados.join(",");
  return useQuery({
    queryKey: ["historico-transicoes", "contatos", idsKey],
    enabled: idsOrdenados.length > 0,
    staleTime: 2 * 60_000,
    queryFn: () =>
      fetchAllRows<TransicaoStatusComEmpresa>(
        "historico_transicoes_status",
        COLUNAS_HISTORICO,
        (q) => q.in("contato_id", idsOrdenados).order("data_transicao", { ascending: true }),
      ),
  });
}
