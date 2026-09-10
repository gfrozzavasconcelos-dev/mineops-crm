// ---------------------------------------------------------------------------
// Camada de dados do Kanban de /leads — fechamento server-side (auditoria de
// 2026-08-28, segunda rodada). Duas fragilidades da rodada anterior foram
// eliminadas por completo:
//
// 1. RESUMO/ATENÇÃO NECESSÁRIA nunca mais baixam a população para o
//    navegador (nem com `fetchAllRows`, que ainda escalava linearmente com o
//    tamanho da base). Total, contagem por etapa e as 3 categorias de Atenção
//    necessária vêm de `count: "exact", head: true` — zero linhas
//    transferidas, sempre um número fixo de queries (9 + até 7 = 16),
//    independente de a base ter 4 mil ou 400 mil contatos. Cada categoria de
//    Atenção vira um FILTRO real (`filtroCategoriaAtencaoParaStatus`,
//    leadsPipeline.ts), nunca uma lista de ids computada em memória.
// 2. ORDENAÇÃO: nenhum critério exibido baixa a etapa inteira para ordenar em
//    memória. "Cargo"/"Prazo mais próximo" são `ORDER BY` real + `.range()`.
//    "Prioridade" (sem coluna alfabética utilizável — rank não é alfabético)
//    usa PAGINAÇÃO POR BUCKET: como só existem 5 valores possíveis
//    (Alta/Média/Baixa/Descartar/null), contamos cada bucket com `count:
//    "exact", head: true` (5 queries, nunca cresce com a base) e buscamos só
//    os buckets que a página [0, limite) realmente toca, cada um com
//    `.range()` real — GLOBAL de verdade, sem fetch desproporcional. Empresa,
//    Mais tempo parado, Interação mais recente e Data de entrada na etapa
//    foram REMOVIDAS do seletor (não escondidas com aviso): nenhuma tem
//    ordenação server-side viável sem coluna materializada/view/RPC nova
//    (migration, fora de escopo sem autorização) — ver
//    MOTIVO_ORDENACAO_REMOVIDA em leadsPipeline.ts.
//
// A transição de status SEMPRE passa por `atualizarContatoComTransicaoStatus`
// (historico.ts) — mesmo caminho oficial usado por Contatos/Empresa/
// Atividades — nunca um UPDATE direto. Ver historico-integridade.test.ts.
// ---------------------------------------------------------------------------
import { useMemo } from "react";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { STATUS_ABORDAGEM_OFICIAIS } from "@/lib/crm/situacao";
import { construirClausulaFiltroServicosProdutos, PRIORIDADE_CONTATO } from "@/lib/crm/constants";
import {
  comSelectVerificacoesAceite,
  comSelectServicosProdutos,
  comSelectCorrecaoTransicaoStatus,
  SERVICOS_PRODUTOS_DISPONIVEL,
  VERIFICACOES_ACEITE_DISPONIVEL,
} from "@/lib/crm/schemaFlags";
import { sanitizeSearchText, escapeIlike, mensagemErroAmigavel } from "@/lib/crm/format";
import {
  agruparHistoricoPorContato,
  dataEntradaEtapaAtual,
  type TransicaoStatus,
} from "@/lib/crm/indicadores";
import { hojeISO } from "@/lib/crm/atividades";
import {
  atualizarContatoComTransicaoStatus,
  type OrigemAlteracaoStatus,
} from "@/lib/crm/historico";
import { invalidarCacheContatos } from "@/lib/crm/cacheKeys";
import { isEventoExecucaoCadencia } from "@/lib/crm/execucaoCadencia";
import {
  CAMPO_SERVIDOR_POR_ORDENACAO,
  CATEGORIAS_ATENCAO_LEADS,
  LABEL_CATEGORIA_ATENCAO_LEADS,
  filtroCategoriaAtencaoParaStatus,
  type OrdenacaoLeads,
  type CategoriaAtencaoLeads,
  type FiltroCategoriaAtencaoStatus,
} from "@/lib/crm/leadsPipeline";
import { toast } from "sonner";

export const TAMANHO_PAGINA_COLUNA = 24;

export type FiltrosLeads = {
  busca: string;
  responsavelIds: string[];
  produtos: string[];
  empresaIds: string[];
  /** Secundários (botão "Filtros") — mesmos campos reais já filtráveis em
   * /contatos (AREAS/SENIORIDADES, constants.ts), nunca inventados. */
  areas: string[];
  senioridades: string[];
};

export const FILTROS_LEADS_VAZIO: FiltrosLeads = {
  busca: "",
  responsavelIds: [],
  produtos: [],
  empresaIds: [],
  areas: [],
  senioridades: [],
};

function filtrosLeadsAtivos(f: FiltrosLeads): boolean {
  return (
    f.busca.trim().length > 0 ||
    f.responsavelIds.length > 0 ||
    f.areas.length > 0 ||
    f.senioridades.length > 0 ||
    f.produtos.length > 0 ||
    f.empresaIds.length > 0
  );
}

/** Colunas do lead mínimas para o card — reaproveita comSelectVerificacoesAceite/comSelectServicosProdutos (mesma proteção de schema já usada em toda leitura de contatos).
 * `data_primeira_abordagem` entra aqui só porque `aplicarRegraFollowupPorStatus`
 * (atividades.ts, reaproveitada por moverParaStatus) lê essa coluna para decidir
 * se PREENCHE a data pela primeira vez — sem buscá-la, todo card pareceria
 * "sem data ainda" e a função sobrescreveria uma data real já gravada. */
const COLUNAS_CARD_LEAD =
  "id,nome,cargo,empresa_id,status,prioridade,responsavel_id,proximo_followup,linkedin,fonte,data_primeira_abordagem";

export type LeadCardRow = {
  id: string;
  nome: string;
  cargo: string | null;
  empresa_id: string | null;
  status: string;
  prioridade: string | null;
  responsavel_id: string | null;
  data_primeira_abordagem: string | null;
  proximo_followup: string | null;
  linkedin: string | null;
  fonte: string | null;
  servicos_produtos?: string[] | null;
  verificacoes_convite?: number | null;
};

/**
 * Aplica os filtros compartilhados (busca/responsável/produto/empresa/área/
 * senioridade) a um query builder do Supabase — MESMA função usada pela
 * consulta de resumo/atenção e por cada coluna do board, para nunca
 * divergirem sobre "o que conta" (requisito explícito da tarefa: busca,
 * filtros, resumo, atenção necessária e board sobre a mesma população
 * lógica). Nunca decide status/categoria de atenção — isso é
 * responsabilidade de quem chama (`.eq("status", ...)` +
 * `aplicarFiltroCategoriaAtencao`, abaixo).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function aplicarFiltrosLeads(q: any, f: FiltrosLeads, empresaIdsDaBusca: string[]): any {
  const buscaSan = sanitizeSearchText(f.busca);
  if (buscaSan) {
    const pattern = `%${escapeIlike(buscaSan)}%`;
    const orParts = [`nome.ilike.${pattern}`, `cargo.ilike.${pattern}`];
    if (empresaIdsDaBusca.length > 0)
      orParts.push(`empresa_id.in.(${empresaIdsDaBusca.join(",")})`);
    q = q.or(orParts.join(","));
  }
  if (f.responsavelIds.length > 0) q = q.in("responsavel_id", f.responsavelIds);
  if (f.empresaIds.length > 0) q = q.in("empresa_id", f.empresaIds);
  if (f.areas.length > 0) q = q.in("area", f.areas);
  if (f.senioridades.length > 0) q = q.in("senioridade", f.senioridades);
  if (SERVICOS_PRODUTOS_DISPONIVEL && f.produtos.length > 0) {
    const clausula = construirClausulaFiltroServicosProdutos(f.produtos);
    if (clausula.tipo === "vazio_ou_overlap")
      q = q.or(`servicos_produtos.eq.{},servicos_produtos.ov.{${clausula.valores.join(",")}}`);
    else if (clausula.tipo === "vazio") q = q.filter("servicos_produtos", "eq", "{}");
    else if (clausula.tipo === "overlap") q = q.overlaps("servicos_produtos", clausula.valores);
  }
  return q;
}

/**
 * Aplica o filtro de UMA categoria de Atenção necessária (opcional — quando o
 * usuário clicou uma categoria na barra) a um query builder já filtrado por
 * status — `filtroCategoriaAtencaoParaStatus` (leadsPipeline.ts) decide se a
 * categoria se aplica a este status e, se sim, com qual data-limite/teto
 * reais. Quando a categoria NUNCA se aplica a este status, a coluna
 * corretamente devolve zero linhas (sentinela `id.eq.__nenhum__`, mesmo
 * padrão já usado no resto do CRM para "nenhum resultado" sem quebrar o
 * `.eq()` builder). `verificacoes_convite` só entra no filtro quando a coluna
 * está disponível no schema atual (VERIFICACOES_ACEITE_DISPONIVEL) — coluna
 * ausente equivale a "sempre abaixo do teto", mesma semântica de `?? 0` já
 * usada no resto do domínio.
 */
function aplicarFiltroCategoriaAtencao(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  q: any,
  categoria: CategoriaAtencaoLeads | undefined,
  status: string,
  hoje: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  if (!categoria) return q;
  const filtro: FiltroCategoriaAtencaoStatus | null = filtroCategoriaAtencaoParaStatus(
    categoria,
    status,
    hoje,
  );
  if (!filtro) return q.eq("id", "__nenhum__");
  if (filtro.tipo === "sem-proxima-acao") return q.is("proximo_followup", null);
  q = q.lte("proximo_followup", filtro.ate);
  if (VERIFICACOES_ACEITE_DISPONIVEL) q = q.lt("verificacoes_convite", filtro.teto);
  return q;
}

/** COUNT server-side (`head: true` — zero linhas retornadas) para um status,
 * com os filtros compartilhados + (opcionalmente) uma categoria de Atenção. */
async function contarContatosLeads(
  filtros: FiltrosLeads,
  empresaIdsDaBusca: string[],
  status: string,
  hoje: string,
  categoriaAtencao?: CategoriaAtencaoLeads,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extra?: (q: any) => any,
): Promise<number> {
  let q = supabase
    .from("contatos")
    .select("id", { count: "exact", head: true })
    .eq("status", status);
  q = aplicarFiltrosLeads(q, filtros, empresaIdsDaBusca);
  q = aplicarFiltroCategoriaAtencao(q, categoriaAtencao, status, hoje);
  if (extra) q = extra(q);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

export type ResumoLeadsData = {
  totalPorStatus: Record<string, number>;
  total: number;
  atencao: { categoria: CategoriaAtencaoLeads; label: string; qtd: number }[];
};

/**
 * Resumo (total + contagem por etapa) e Atenção necessária — SOMENTE
 * `count: "exact", head: true` (zero linhas transferidas), nunca
 * `fetchAllRows`/download da população. `total` é SEMPRE a soma das 9
 * contagens por etapa (nunca uma contagem à parte sem filtro de status —
 * garante `total === soma(etapas)` por construção, mesmo se a base tiver
 * contatos em status legado fora da régua oficial: esses nunca aparecem no
 * board e agora também nunca entram no total, coerente).
 * Número fixo de queries por carregamento: 9 (uma por etapa oficial) + até 7
 * (uma por combinação categoria×etapa realmente elegível — hoje
 * "aguardando-aceite" só se aplica a 1 etapa, "agendamento-sem-proxima-acao"
 * a 1, "followup-atrasado" a até 5) = até 16, NUNCA proporcional ao tamanho
 * da base.
 */
/**
 * `staleTime` compartilhado das queries de Leads (auditoria de performance,
 * 2026-09-05 — medido ao vivo): nenhuma query desta tela tinha staleTime, ou
 * seja, o default 0 fazia TODA entrada em /leads refazer as ~26 requests de
 * contagem/coluna do zero (medido: 31 requests, 3,5s até estabilizar) — até
 * quando o usuário só ia a outra tela e voltava. As contagens aqui são
 * bounded por design (9 etapas + até 7 categoria×etapa, nunca proporcional à
 * base — ver docstring de `useLeadsResumoData`), então o problema nunca foi
 * volume de dados, e sim repetir o mesmo pacote de round-trips. 30s: curto o
 * bastante para o board não mostrar contagem velha numa sessão de trabalho, e
 * as mutações desta tela continuam invalidando/atualizando o cache
 * explicitamente (ver `qc.invalidateQueries`/`setQueriesData` abaixo), que
 * staleTime nunca bloqueia.
 */
const STALE_TIME_LEADS = 30_000;

export function useLeadsResumoData(filtros: FiltrosLeads, empresaIdsDaBusca: string[]) {
  return useQuery({
    queryKey: ["leads", "resumo", filtros, empresaIdsDaBusca],
    staleTime: STALE_TIME_LEADS,
    queryFn: async (): Promise<ResumoLeadsData> => {
      const hoje = hojeISO();
      const porStatusEntries = await Promise.all(
        STATUS_ABORDAGEM_OFICIAIS.map(
          async (status) =>
            [status, await contarContatosLeads(filtros, empresaIdsDaBusca, status, hoje)] as const,
        ),
      );
      const totalPorStatus = Object.fromEntries(porStatusEntries) as Record<string, number>;
      const total = porStatusEntries.reduce((s, [, c]) => s + c, 0);

      const atencao = await Promise.all(
        CATEGORIAS_ATENCAO_LEADS.map(async (categoria) => {
          const porStatus = await Promise.all(
            STATUS_ABORDAGEM_OFICIAIS.map(async (status) => {
              if (!filtroCategoriaAtencaoParaStatus(categoria, status, hoje)) return 0;
              return contarContatosLeads(filtros, empresaIdsDaBusca, status, hoje, categoria);
            }),
          );
          return {
            categoria,
            label: LABEL_CATEGORIA_ATENCAO_LEADS[categoria],
            qtd: porStatus.reduce((a, b) => a + b, 0),
          };
        }),
      );

      return { totalPorStatus, total, atencao };
    },
    placeholderData: keepPreviousData,
  });
}

/** Os 5 valores possíveis de `prioridade` (os 4 oficiais + `null`, sempre por
 * último) — domínio FIXO e pequeno, nunca cresce com o tamanho da base. Ver
 * `fetchColunaPorPrioridade`. */
const PRIORIDADE_BUCKETS: (string | null)[] = [...PRIORIDADE_CONTATO, null];

/** Chave textual "status:::prioridade" usada tanto na resposta da RPC quanto
 * na leitura local — ":::" nunca aparece em status/prioridade reais (nomes
 * sem ":"), e nunca um espaço simples: vários status oficiais já contêm
 * espaço ("Não conectado", "Convite enviado" etc.), que colidiria de
 * verdade com essa combinação como separador. */
function chaveContagemAgregada(status: string, prioridade: string | null): string {
  return `${status}:::${prioridade ?? ""}`;
}

/**
 * Elegibilidade da agregação server-side (RPC `leads_contagem_por_status_
 * prioridade`, auditoria de performance transversal — substitui as 45
 * chamadas HEAD de `fetchColunaPorPrioridade`, 5 por coluna × 9 colunas, por
 * 1 única chamada). A RPC replica fielmente `aplicarFiltrosLeads` (busca/
 * responsável/empresa/área/senioridade — filtros simples, sem regra
 * comercial) mas DELIBERADAMENTE não replica:
 *   - `servicos_produtos` (3 formas de cláusula em
 *     `construirClausulaFiltroServicosProdutos` — regra comercial não-
 *     trivial demais para duplicar com segurança em SQL);
 *   - categoria de Atenção necessária (thresholds de data/verificações que
 *     variam por status, via `filtroCategoriaAtencaoParaStatus` — mesma
 *     razão).
 * Quando qualquer um dos dois está ativo, cai no caminho antigo (45 HEAD
 * counts) — sem risco de divergência, mesmo padrão já usado pelo fast-path
 * de Contatos (`elegivelParaFastPath`, contatos/index.tsx).
 */
function elegivelAgregacaoPrioridade(
  filtros: FiltrosLeads,
  categoriaAtencao: CategoriaAtencaoLeads | undefined,
): boolean {
  if (categoriaAtencao) return false;
  if (SERVICOS_PRODUTOS_DISPONIVEL && filtros.produtos.length > 0) return false;
  return true;
}

/** Chama a RPC 1x para TODAS as colunas de uma vez — substitui as 45
 * chamadas HEAD (5 por coluna × 9 colunas) de `fetchColunaPorPrioridade`.
 * Retorna um mapa `"status:::prioridade" -> total`, mesmo domínio (9 status ×
 * 5 buckets de prioridade) que os 45 counts individuais cobririam. */
async function fetchContagemAgregadaLeads(
  statusList: readonly string[],
  filtros: FiltrosLeads,
  empresaIdsDaBusca: string[],
): Promise<Map<string, number>> {
  const buscaSan = sanitizeSearchText(filtros.busca);
  const pattern = buscaSan ? `%${escapeIlike(buscaSan)}%` : null;
  const { data, error } = await supabase.rpc("leads_contagem_por_status_prioridade", {
    p_status_list: [...statusList],
    p_busca_pattern: pattern,
    p_empresa_ids_busca: empresaIdsDaBusca,
    p_responsavel_ids: filtros.responsavelIds,
    p_empresa_ids: filtros.empresaIds,
    p_areas: filtros.areas,
    p_senioridades: filtros.senioridades,
  });
  if (error) throw error;
  const mapa = new Map<string, number>();
  for (const linha of (data ?? []) as {
    status: string;
    prioridade: string | null;
    total: number;
  }[]) {
    mapa.set(chaveContagemAgregada(linha.status, linha.prioridade), linha.total);
  }
  return mapa;
}

/**
 * "Prioridade" não tem coluna alfabética utilizável no servidor (o rank
 * oficial — Alta/Média/Baixa/Descartar — não é a ordem alfabética de
 * `prioridade`, que é `text` puro). Em vez de baixar a etapa inteira e
 * ordenar em memória (arquitetura eliminada nesta auditoria), pagina por
 * BUCKET: conta cada um dos 5 valores possíveis (via `contagemAgregada`,
 * quando elegível — RPC única para todas as colunas — ou, no fallback, com
 * `count: "exact", head: true` por bucket, 5 queries por coluna) e busca com
 * `.range()` real só os buckets que a página [0, limite) realmente toca (na
 * prática, quase sempre 1, no máximo 2). Resultado: ordenação GLOBAL de
 * verdade (rank oficial, contato certo na posição certa), sem nunca baixar
 * mais que a página pedida — e, no caminho rápido, sem nenhum HEAD count
 * próprio desta coluna.
 */
async function fetchColunaPorPrioridade(
  selectCard: string,
  status: string,
  filtros: FiltrosLeads,
  empresaIdsDaBusca: string[],
  categoriaAtencao: CategoriaAtencaoLeads | undefined,
  hoje: string,
  limite: number,
  contagemAgregada?: Map<string, number>,
): Promise<{ linhas: LeadCardRow[]; total: number }> {
  const counts = contagemAgregada
    ? PRIORIDADE_BUCKETS.map((val) => contagemAgregada.get(chaveContagemAgregada(status, val)) ?? 0)
    : await Promise.all(
        PRIORIDADE_BUCKETS.map(async (val) => {
          let q = supabase
            .from("contatos")
            .select("id", { count: "exact", head: true })
            .eq("status", status);
          q = aplicarFiltrosLeads(q, filtros, empresaIdsDaBusca);
          q = aplicarFiltroCategoriaAtencao(q, categoriaAtencao, status, hoje);
          q = val === null ? q.is("prioridade", null) : q.eq("prioridade", val);
          const { count, error } = await q;
          if (error) throw error;
          return count ?? 0;
        }),
      );
  const total = counts.reduce((a, b) => a + b, 0);

  const linhas: LeadCardRow[] = [];
  let restante = limite;
  for (let i = 0; i < PRIORIDADE_BUCKETS.length && restante > 0; i++) {
    const disponivel = counts[i];
    if (disponivel === 0) continue;
    const take = Math.min(disponivel, restante);
    const val = PRIORIDADE_BUCKETS[i];
    let q = supabase.from("contatos").select(selectCard).eq("status", status);
    q = aplicarFiltrosLeads(q, filtros, empresaIdsDaBusca);
    q = aplicarFiltroCategoriaAtencao(q, categoriaAtencao, status, hoje);
    q = val === null ? q.is("prioridade", null) : q.eq("prioridade", val);
    const { data, error } = await q.order("id", { ascending: true }).range(0, take - 1);
    if (error) throw error;
    linhas.push(...((data ?? []) as unknown as LeadCardRow[]));
    restante -= take;
  }
  return { linhas, total };
}

/** Config de query de UMA coluna do board — sempre paginada (`.range()`
 * real), nunca a etapa inteira. "Prioridade" usa `fetchColunaPorPrioridade`
 * (paginação por bucket); "Cargo"/"Prazo mais próximo" usam `ORDER BY`
 * server-side real via CAMPO_SERVIDOR_POR_ORDENACAO (leadsPipeline.ts). */
function configColunaLead(
  status: string,
  filtros: FiltrosLeads,
  empresaIdsDaBusca: string[],
  limite: number,
  categoriaAtencao: CategoriaAtencaoLeads | undefined,
  ordenacao: OrdenacaoLeads,
  // Presentes só quando `elegivelAgregacaoPrioridade` permite (ver
  // `useColunasLeads`) — `agregacaoPendente` mantém a coluna desabilitada
  // enquanto a ÚNICA chamada agregada ainda não respondeu, para nunca cair
  // no fallback de 5 HEAD counts por engano só por causa de uma corrida
  // (a coluna espera a RPC, nunca dispara os dois caminhos).
  contagemAgregada?: Map<string, number>,
  agregacaoPendente?: boolean,
) {
  const selectCard = comSelectServicosProdutos(comSelectVerificacoesAceite(COLUNAS_CARD_LEAD));
  const hoje = hojeISO();
  const queryKey = [
    "leads",
    "coluna",
    status,
    filtros,
    empresaIdsDaBusca,
    limite,
    categoriaAtencao,
    ordenacao,
  ] as const;

  if (ordenacao === "prioridade") {
    return {
      queryKey,
      queryFn: () =>
        fetchColunaPorPrioridade(
          selectCard,
          status,
          filtros,
          empresaIdsDaBusca,
          categoriaAtencao,
          hoje,
          limite,
          contagemAgregada,
        ),
      enabled: !agregacaoPendente,
      placeholderData: keepPreviousData,
      staleTime: STALE_TIME_LEADS,
    };
  }

  return {
    queryKey,
    staleTime: STALE_TIME_LEADS,
    queryFn: async () => {
      let q = supabase.from("contatos").select(selectCard, { count: "exact" }).eq("status", status);
      q = aplicarFiltrosLeads(q, filtros, empresaIdsDaBusca);
      q = aplicarFiltroCategoriaAtencao(q, categoriaAtencao, status, hoje);
      const servidor = CAMPO_SERVIDOR_POR_ORDENACAO[ordenacao];
      const comOrdem = servidor
        ? q.order(servidor.coluna, {
            ascending: servidor.ascending,
            nullsFirst: servidor.nullsFirst,
          })
        : q.order("id", { ascending: true });
      const { data, error, count } = await comOrdem.range(0, limite - 1);
      if (error) throw error;
      return { linhas: (data ?? []) as unknown as LeadCardRow[], total: count ?? 0 };
    },
    placeholderData: keepPreviousData,
  };
}

export type ColunaLeadState = {
  status: string;
  linhas: LeadCardRow[];
  total: number;
  isLoading: boolean;
  isError: boolean;
  temMais: boolean;
};

/** Colunas oficiais a exibir (todas por padrão; `etapasParaExibir` restringe a
 * uma quando o usuário clicou uma etapa na barra-resumo — nunca busca as
 * outras 8 à toa nesse caso), cada uma com sua própria paginação/loading/erro
 * independentes. `categoriaAtencao` (opcional) vem de uma categoria de
 * Atenção necessária clicada — mesmo filtro real aplicado em todas as
 * colunas visíveis (nunca uma lista de ids pré-computada). */
export function useColunasLeads(
  filtros: FiltrosLeads,
  empresaIdsDaBusca: string[],
  limitesPorColuna: Record<string, number>,
  ordenacao: OrdenacaoLeads,
  etapasParaExibir: readonly string[] = STATUS_ABORDAGEM_OFICIAIS,
  categoriaAtencao?: CategoriaAtencaoLeads,
): ColunaLeadState[] {
  // Agregação server-side (RPC única) para as 9 colunas quando elegível —
  // ver `elegivelAgregacaoPrioridade`. `useQuery` com `enabled:false` nunca
  // dispara a RPC fora do caminho rápido (categoria de atenção/produtos
  // ativos continuam 100% no caminho antigo, sem chamada alguma a mais).
  const usaAgregacao =
    ordenacao === "prioridade" && elegivelAgregacaoPrioridade(filtros, categoriaAtencao);
  const agregacaoQuery = useQuery({
    queryKey: ["leads", "contagem-agregada", filtros, empresaIdsDaBusca],
    queryFn: () =>
      fetchContagemAgregadaLeads(STATUS_ABORDAGEM_OFICIAIS, filtros, empresaIdsDaBusca),
    enabled: usaAgregacao,
    placeholderData: keepPreviousData,
    staleTime: STALE_TIME_LEADS,
  });
  const agregacaoPendente = usaAgregacao && agregacaoQuery.data === undefined;

  const configs = etapasParaExibir.map((status) =>
    configColunaLead(
      status,
      filtros,
      empresaIdsDaBusca,
      limitesPorColuna[status] ?? TAMANHO_PAGINA_COLUNA,
      categoriaAtencao,
      ordenacao,
      usaAgregacao ? agregacaoQuery.data : undefined,
      usaAgregacao && agregacaoPendente,
    ),
  );
  const resultados = useQueries({ queries: configs });
  return etapasParaExibir.map((status, i) => {
    const r = resultados[i];
    const data = r.data as { linhas: LeadCardRow[]; total: number } | undefined;
    const linhas = data?.linhas ?? [];
    return {
      status,
      linhas,
      total: data?.total ?? 0,
      isLoading: r.isLoading,
      isError: r.isError,
      temMais: linhas.length < (data?.total ?? 0),
    };
  });
}

/**
 * Dados "extras" de card (última interação real, data de entrada na etapa
 * atual) — dois lotes (`interacoes`/`historico_transicoes_status`), sempre
 * `.in("contato_id", ids)`, nunca um request por card e nunca por coluna
 * separadamente. Informação de EXIBIÇÃO só dos cards efetivamente
 * carregados na tela — nunca usada para métrica/ordenação global (essas duas
 * coisas são resolvidas 100% server-side, ver useLeadsResumoData/
 * configColunaLead acima); `fetchAllRows` aqui é sobre um lote pequeno e
 * limitado a `ids` (não a população), continua correto.
 */
export function useLeadsCardExtras(ids: string[]) {
  const idsOrdenados = useMemo(() => [...ids].sort(), [ids]);
  const idsKey = idsOrdenados.join(",");

  const { data: interacoesPorContato = {} } = useQuery({
    queryKey: ["leads", "extras", "interacoes", idsKey],
    enabled: idsOrdenados.length > 0,
    staleTime: STALE_TIME_LEADS,
    queryFn: async () => {
      // fetchAllRows (não `await q` direto): mesmo o `.in()` sendo limitado a
      // ~200 ids, o TOTAL DE LINHAS pode passar de 1000 se uma fração desses
      // contatos tiver muitas interações reais (cadência longa) — o teto
      // padrão do PostgREST cortaria as interações mais RECENTES desses
      // contatos (a ordem é ascendente), fazendo "última interação" do card
      // regredir para uma data antiga sem nenhum aviso.
      const data = await fetchAllRows<{
        contato_id: string | null;
        data: string;
        tipo: string | null;
      }>("interacoes", "contato_id,data,tipo", (q) =>
        q.in("contato_id", idsOrdenados).order("data", { ascending: true }),
      );
      const mapa: Record<string, string> = {};
      for (const i of data) {
        // Execuções automáticas de cadência não contam como "interação real"
        // exibível — mesmo critério de modeloComercial.ts (ordenadas ignora
        // isEventoExecucaoCadencia). Mais recente por contato vence (a query
        // já vem ordenada ascendente).
        if (!i.contato_id || isEventoExecucaoCadencia(i.tipo)) continue;
        mapa[i.contato_id] = i.data;
      }
      return mapa;
    },
  });

  const { data: historicoPorContato = [] } = useQuery({
    queryKey: ["leads", "extras", "historico", idsKey],
    enabled: idsOrdenados.length > 0,
    staleTime: STALE_TIME_LEADS,
    queryFn: async () => {
      // Mesmo achado/correção acima — histórico de status é o dado mais
      // sensível a isso: um contato com régua longa (muitas transições)
      // teria justo a transição MAIS RECENTE (a que decide "tempo na etapa")
      // cortada pelo teto, sem nenhum sinal de erro.
      const data = await fetchAllRows<TransicaoStatus>(
        "historico_transicoes_status",
        comSelectCorrecaoTransicaoStatus("contato_id,status_anterior,status_novo,data_transicao"),
        (q) => q.in("contato_id", idsOrdenados).order("data_transicao", { ascending: true }),
      );
      return agruparHistoricoPorContato(data);
    },
  });

  const sequenciaPorContato = useMemo(
    () => new Map(historicoPorContato.map((s) => [s.contatoId, s])),
    [historicoPorContato],
  );

  return {
    ultimaInteracaoPorContato: interacoesPorContato,
    dataEntradaEtapa: (contatoId: string, statusAtual: string) =>
      dataEntradaEtapaAtual(sequenciaPorContato.get(contatoId), statusAtual),
  };
}

// ---------------------------------------------------------------------------
// Mover um lead de coluna — SEMPRE via atualizarContatoComTransicaoStatus
// (CAS + histórico, mesmo caminho oficial de Contatos/Empresa/Atividades).
// Otimista: remove da coluna de origem e insere no topo da coluna de destino
// em TODAS as entradas de cache correspondentes, casando por PREFIXO
// (`["leads","coluna",status]`) — cobre as duas formas de coluna (bucket de
// prioridade e ORDER BY real) porque `ordenacao` é só mais um elemento da
// MESMA família de queryKey, nunca uma segunda família. Rollback restaura as
// duas colunas exatamente como estavam antes.
// ---------------------------------------------------------------------------
export function useMoverStatusLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      contato: LeadCardRow;
      statusNovo: string;
      patchExtra?: Record<string, unknown>;
      origemAlteracao?: OrigemAlteracaoStatus;
    }) => {
      const { contato, statusNovo, patchExtra, origemAlteracao } = vars;
      await atualizarContatoComTransicaoStatus(supabase, {
        id: contato.id,
        patch: { status: statusNovo, ...patchExtra },
        transicao: {
          statusAnterior: contato.status,
          statusNovo,
          empresaId: contato.empresa_id,
          origemAlteracao: origemAlteracao ?? "pagina_leads",
        },
      });
    },
    onMutate: async ({ contato, statusNovo }) => {
      type ColunaCache = { linhas: LeadCardRow[]; total: number };
      const origemMatches = qc.getQueriesData<ColunaCache>({
        queryKey: ["leads", "coluna", contato.status],
      });
      const destinoMatches = qc.getQueriesData<ColunaCache>({
        queryKey: ["leads", "coluna", statusNovo],
      });
      qc.setQueriesData<ColunaCache>({ queryKey: ["leads", "coluna", contato.status] }, (old) =>
        old
          ? {
              linhas: old.linhas.filter((l) => l.id !== contato.id),
              total: Math.max(0, old.total - 1),
            }
          : old,
      );
      qc.setQueriesData<ColunaCache>({ queryKey: ["leads", "coluna", statusNovo] }, (old) =>
        old
          ? { linhas: [{ ...contato, status: statusNovo }, ...old.linhas], total: old.total + 1 }
          : old,
      );
      return { origemMatches, destinoMatches };
    },
    onError: (err: Error, _vars, context) => {
      if (context) {
        for (const [key, data] of context.origemMatches) qc.setQueryData(key, data);
        for (const [key, data] of context.destinoMatches) qc.setQueryData(key, data);
      }
      toast.error(
        mensagemErroAmigavel(err, "Não foi possível mover o lead. A alteração foi desfeita."),
      );
    },
    onSuccess: () => {
      invalidarCacheContatos(qc);
    },
  });
}

export { filtrosLeadsAtivos };
