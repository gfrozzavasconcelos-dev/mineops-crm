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

/** De onde partiu a mudança de status — valor livre (não enum no banco) para não exigir migration a cada novo ponto de escrita. */
export type OrigemAlteracaoStatus =
  | "pagina_contato"
  | "pagina_empresa"
  | "atividades_hoje"
  | "extensao_linkedin"
  | "automacao"
  | "importacao"
  | "manual"
  | "verificacoes_sem_aceite";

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
    console.error("[historico_transicoes_status] falha ao registrar transição (não bloqueante)", error);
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
): Promise<void> {
  if (!transicao) {
    const { error } = await supabase.from("contatos").update(patch as never).eq("id", id);
    if (error) throw error;
    return;
  }
  const { data, error } = await supabase.rpc("crm_transicao_status_contato", {
    p_contato_id: id,
    p_patch: patch,
    p_status_anterior: transicao.statusAnterior,
    p_status_novo: transicao.statusNovo,
    p_empresa_id: transicao.empresaId,
    p_origem_alteracao: transicao.origemAlteracao,
  });
  if (error) {
    if (error.message?.includes("CONCORRENCIA")) {
      throw new Error("Este contato já foi atualizado por outra ação — atualize a tela antes de tentar de novo.");
    }
    throw error;
  }
  if (!(data as { ok?: boolean } | null)?.ok) {
    throw new Error("Este contato já foi atualizado por outra ação — atualize a tela antes de tentar de novo.");
  }
}
