// ---------------------------------------------------------------------------
// Histórico de transições de status de contato (tabela historico_transicoes_
// status, migration 20260712160000) — trilha de auditoria só-acréscimo, base
// para indicadores futuros de conversão/tempo por etapa. Não existia estrutura
// equivalente antes desta tarefa (confirmado por diagnóstico).
//
// registrarTransicaoStatus() é INTENCIONALMENTE best-effort: uma falha ao
// gravar o histórico nunca pode impedir a mutation principal (UPDATE de
// contatos.status) de ter sucesso — só loga o erro e segue. Chamar sempre
// DEPOIS da mutation principal confirmar sucesso.
// ---------------------------------------------------------------------------
import type { SupabaseClient } from "@supabase/supabase-js";
import { CORRECAO_TRANSICAO_STATUS_DISPONIVEL } from "./schemaFlags";

/** De onde partiu a mudança de status — valor livre (não enum no banco) para não exigir migration a cada novo ponto de escrita. */
export type OrigemAlteracaoStatus =
  | "pagina_contato"
  | "pagina_empresa"
  | "pagina_leads"
  | "atividades_hoje"
  | "extensao_linkedin"
  | "automacao"
  | "importacao"
  | "manual"
  | "verificacoes_sem_aceite"
  | "reconciliacao_linkedin_docs";

/**
 * Origens cuja `data_transicao` é o momento em que o CRM foi CORRIGIDO, não o
 * momento em que o evento comercial realmente aconteceu — auditoria de
 * reconciliação LinkedIn, 2026-09-04. Consumida por `agruparHistoricoPorContato`
 * (indicadores.ts) para marcar `dataConfiavel: false` nesses eventos: eles
 * continuam contando como fato histórico real (nunca deixam de "ter
 * acontecido"), mas nunca atribuem o evento a um período específico — só
 * aparecem em "Todo o período" (mesmo tratamento de "sem data conhecida" já
 * usado para inferência Nível C). Fonte única desta lista — nunca duplicar a
 * checagem de string literal em outro arquivo.
 */
export const ORIGENS_SEM_DATA_CONFIAVEL: ReadonlySet<string> = new Set([
  "reconciliacao_linkedin_docs",
]);

export type ParametrosRegistrarTransicao = {
  contatoId: string;
  empresaId?: string | null;
  statusAnterior: string | null;
  statusNovo: string;
  responsavelId?: string | null;
  origemAlteracao: OrigemAlteracaoStatus;
  observacao?: string | null;
};

/**
 * Registra uma transição de status no histórico. Não registra "mudança" que
 * não mudou nada (statusAnterior === statusNovo) — evita ruído no histórico
 * quando um patch reenvia o mesmo status por engano.
 */
export async function registrarTransicaoStatus(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  params: ParametrosRegistrarTransicao,
): Promise<void> {
  if (params.statusAnterior === params.statusNovo) return;
  const { error } = await supabase.from("historico_transicoes_status").insert({
    contato_id: params.contatoId,
    empresa_id: params.empresaId ?? null,
    status_anterior: params.statusAnterior,
    status_novo: params.statusNovo,
    responsavel_id: params.responsavelId ?? null,
    origem_alteracao: params.origemAlteracao,
    observacao: params.observacao ?? null,
  });
  if (error) {
    // NÃO usar import.meta.env.DEV aqui: este módulo roda tanto no browser
    // (Vite) quanto nos testes via tsx/Node puro, onde import.meta.env não
    // existe e o acesso lançaria — quebrando o contrato "best-effort, nunca
    // lança" (ver historico.test.ts). Mantido sempre logado, como já era.
    console.error(
      "[historico_transicoes_status] falha ao registrar transição (não bloqueante)",
      error,
    );
  }
}

/**
 * Registra VÁRIAS transições num único INSERT — usada pela importação em
 * lote (Seção 1 da auditoria de 2026-08-14), que cria N contatos por vez e
 * não pode fazer N round-trips sequenciais só para o histórico. Mesmo
 * contrato best-effort de `registrarTransicaoStatus`: nunca lança, só loga;
 * uma falha aqui NUNCA desfaz nem bloqueia os contatos já criados. Descarta
 * silenciosamente entradas onde `statusAnterior === statusNovo` (mesma regra
 * da versão singular) — nunca grava "mudança" que não mudou nada.
 */
export async function registrarTransicoesStatusEmLote(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  transicoes: ParametrosRegistrarTransicao[],
): Promise<void> {
  const linhas = transicoes
    .filter((t) => t.statusAnterior !== t.statusNovo)
    .map((t) => ({
      contato_id: t.contatoId,
      empresa_id: t.empresaId ?? null,
      status_anterior: t.statusAnterior,
      status_novo: t.statusNovo,
      responsavel_id: t.responsavelId ?? null,
      origem_alteracao: t.origemAlteracao,
      observacao: t.observacao ?? null,
    }));
  if (linhas.length === 0) return;
  const { error } = await supabase.from("historico_transicoes_status").insert(linhas);
  if (error) {
    console.error(
      "[historico_transicoes_status] falha ao registrar lote de transições (não bloqueante)",
      error,
    );
  }
}

export type ParametrosAtualizarContatoComStatus = {
  id: string;
  /** Patch já protegido pelo chamador (schemaFlags — protegerPatchServicosProduto/protegerPatchPerdaMotivos). */
  patch: Record<string, unknown>;
  /** Presente só quando o patch inclui troca de status — dispara o compare-and-swap e o registro no histórico. */
  transicao?: {
    statusAnterior: string;
    statusNovo: string;
    empresaId: string | null;
    origemAlteracao: OrigemAlteracaoStatus;
    /**
     * Id de uma transição ANTERIOR do mesmo contato que esta transição
     * corrige (Desfazer imediato / "corrigir para outro destino" marcado
     * explicitamente pelo usuário no momento da ação) — nunca inferido por
     * proximidade de tempo. Ver "Histórico comercial efetivo"
     * (resolverTransicoesEfetivas, indicadores.ts) e
     * CORRECAO_TRANSICAO_STATUS_DISPONIVEL (schemaFlags.ts).
     */
    anulaTransicaoId?: string;
  };
};

/**
 * Atualiza `contatos` e, quando a atualização inclui troca de status,
 * condiciona o UPDATE ao status ainda ser o mesmo lido na tela
 * (compare-and-swap) e registra a transição no histórico. Extraído de 4
 * mutations quase idênticas (contatos/index.tsx, contatos/$id.tsx,
 * empresas/$id.tsx, useAtividadesData.ts) para ter UMA fonte única da regra
 * de concorrência — nunca duas réguas divergentes.
 *
 * ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico
 * operacional): quando `transicao` está presente, delega inteiramente à RPC
 * `crm_transicao_status_contato` (migration
 * 20260825220000_transicao_status_contato_atomica.sql, homologada contra o
 * banco real: sucesso, CAS falho com rollback comprovado — 0 linhas
 * alteradas, allowlist rejeitando coluna não permitida, concorrência real
 * com 2 chamadas simultâneas). CAS e INSERT do histórico passam a ser UMA
 * transação Postgres — nunca mais "UPDATE confirma, histórico falha
 * separado" (o padrão anterior, best-effort client-side). `patch` continua
 * podendo conter qualquer campo do formulário de contato (nome, cargo,
 * motivo_perda, verificacoes_convite etc.) — a RPC valida contra a mesma
 * allowlist de colunas já graváveis hoje (nunca id/created_at/updated_at/
 * colunas geradas), rejeitando com erro claro qualquer chave fora dela.
 *
 * Sem `transicao`, continua um UPDATE comum via PostgREST (sem CAS, sem
 * histórico) — usado por todo campo que não é status, sem mudança de
 * comportamento.
 *
 * Lança o MESMO erro claro de antes quando o CAS não encontra nenhuma linha
 * (0 rows afetadas): clique duplo/resposta fora de ordem/edição concorrente
 * já mudou o status para outra coisa — nunca sobrescreve silenciosamente
 * uma transição mais nova nem duplica o histórico.
 */
export async function atualizarContatoComTransicaoStatus(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  { id, patch, transicao }: ParametrosAtualizarContatoComStatus,
): Promise<{ historicoId: string | null }> {
  if (!transicao) {
    const { error } = await supabase
      .from("contatos")
      .update(patch as never)
      .eq("id", id);
    if (error) throw error;
    return { historicoId: null };
  }
  if (transicao.anulaTransicaoId && !CORRECAO_TRANSICAO_STATUS_DISPONIVEL) {
    throw new Error(
      "Correção de transição ainda não está disponível neste ambiente (migration pendente).",
    );
  }
  const { data, error } = await supabase.rpc("crm_transicao_status_contato", {
    p_contato_id: id,
    p_patch: patch,
    p_status_anterior: transicao.statusAnterior,
    p_status_novo: transicao.statusNovo,
    p_empresa_id: transicao.empresaId,
    p_origem_alteracao: transicao.origemAlteracao,
    ...(CORRECAO_TRANSICAO_STATUS_DISPONIVEL
      ? { p_anula_transicao_id: transicao.anulaTransicaoId ?? null }
      : {}),
  });
  if (error) {
    if (error.message?.includes("CONCORRENCIA")) {
      throw new Error(
        "Este contato já foi atualizado por outra ação — atualize a tela antes de tentar de novo.",
      );
    }
    throw error;
  }
  if (!(data as { ok?: boolean } | null)?.ok) {
    throw new Error(
      "Este contato já foi atualizado por outra ação — atualize a tela antes de tentar de novo.",
    );
  }
  return { historicoId: (data as { historico_id?: string | null }).historico_id ?? null };
}

// ---------------------------------------------------------------------------
// IDEMPOTÊNCIA DE MARCO NA CADÊNCIA — ORÁCULO DE TESTE, nunca chamado por
// código de produção. A regra REAL vive dentro da RPC
// `crm_transicao_status_contato` (SQL), APLICADA ao banco vivo: primeiro por
// 20260904150000_idempotencia_marco_transicao_status.sql (2026-09-04) e desde
// 2026-09-05 pela versão canônica consolidada
// (20260905120000_consolidar_crm_transicao_status_contato.sql), que combina
// idempotência com correção operacional. Esta função simula, em
// TypeScript puro, exatamente a mesma decisão que a transação SQL toma —
// "grava uma linha nova de histórico, ou pula porque o marco já existe?" —
// para qualquer sequência de tentativas de transição, incluindo uma
// simulação de CRM e extensão disputando o mesmo contato quase ao mesmo
// tempo (a ordem de chegada decide, exatamente como o `for update`/CAS real
// decidiria).
//
// Etapas sujeitas a marco único: as 6 da cadência ativa (nunca "Não
// conectado"/"Perdido"/"Ganho" — ver cabeçalho da migration para o porquê).
// ---------------------------------------------------------------------------
export const ETAPAS_COM_MARCO_UNICO: readonly string[] = [
  "Convite enviado",
  "Conectado",
  "Em nutrição",
  "Em agendamento",
  "Agendado",
  "Em proposta",
];

export type TentativaTransicao = { statusAnterior: string | null; statusNovo: string };

export type ResultadoTentativaTransicao = TentativaTransicao & {
  /** true = esta tentativa teria gravado uma linha NOVA em historico_transicoes_status. */
  gravouMarco: boolean;
  /** Motivo de não ter gravado (para leitura humana em teste/relatório) — undefined quando gravouMarco é true. */
  motivoPulo?: "status_nao_mudou" | "marco_ja_existe_para_esta_etapa";
};

/**
 * Simula uma SEQUÊNCIA ORDENADA de tentativas de transição (cada uma como
 * chegaria à RPC — não importa se a origem é CRM ou extensão, a régua é a
 * MESMA para as duas, mesmo princípio de "implementar no ponto canônico
 * compartilhado") e devolve, para cada uma, se um marco novo teria sido
 * gravado. Nunca reordena — a ordem do array é a ordem de chegada real
 * (inclusive quando simulando concorrência CRM×extensão: quem está primeiro
 * no array "chegou primeiro" na transação).
 */
export function simularMarcosEfetivos(
  tentativas: readonly TentativaTransicao[],
): ResultadoTentativaTransicao[] {
  const marcosJaGravados = new Set<string>();
  return tentativas.map((t) => {
    if (t.statusAnterior === t.statusNovo) {
      return { ...t, gravouMarco: false, motivoPulo: "status_nao_mudou" };
    }
    if (ETAPAS_COM_MARCO_UNICO.includes(t.statusNovo)) {
      if (marcosJaGravados.has(t.statusNovo)) {
        return { ...t, gravouMarco: false, motivoPulo: "marco_ja_existe_para_esta_etapa" };
      }
      marcosJaGravados.add(t.statusNovo);
    }
    return { ...t, gravouMarco: true };
  });
}

/**
 * Correção RETROATIVA de um par contíguo de transições já existentes (Caso 5
 * — o usuário só percebe depois que uma transição antiga foi um engano).
 * Não altera `contatos.status` nem insere histórico novo, só marca a
 * relação entre as duas linhas via `crm_marcar_transicao_como_corretiva`
 * (migration 20260905120000). A RPC valida contiguidade (nenhuma transição
 * real entre as duas) e bloqueia com erro claro quando ambíguo — nunca
 * infere destrutivamente.
 */
export async function marcarTransicaoComoCorretiva(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  params: { contatoId: string; transicaoCorretivaId: string; transicaoCorrigidaId: string },
): Promise<void> {
  if (!CORRECAO_TRANSICAO_STATUS_DISPONIVEL) {
    throw new Error(
      "Correção de transição ainda não está disponível neste ambiente (migration pendente).",
    );
  }
  const { data, error } = await supabase.rpc("crm_marcar_transicao_como_corretiva", {
    p_contato_id: params.contatoId,
    p_transicao_corretiva_id: params.transicaoCorretivaId,
    p_transicao_corrigida_id: params.transicaoCorrigidaId,
  });
  if (error) {
    if (error.message?.includes("AMBIGUO")) {
      throw new Error("Não é possível corrigir: existem mudanças reais entre as duas transições.");
    }
    if (error.message?.includes("CORRECAO_INVALIDA")) {
      throw new Error(
        "Não é possível corrigir esta transição — verifique se ela já não foi corrigida.",
      );
    }
    throw error;
  }
  if (!(data as { ok?: boolean } | null)?.ok) {
    throw new Error("Não foi possível registrar a correção — tente novamente.");
  }
}
