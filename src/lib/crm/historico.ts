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
    console.error("[historico_transicoes_status] falha ao registrar transição (não bloqueante)", error);
  }
}
