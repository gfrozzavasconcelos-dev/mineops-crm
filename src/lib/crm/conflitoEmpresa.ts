// ---------------------------------------------------------------------------
// "Um contato por empresa em Em agendamento" — validação com confirmação
// HUMANA (auditoria de 2026-09-03, Seção 5), NUNCA uma constraint de banco:
// o usuário pode escolher continuar mesmo com o conflito (ex.: dois contatos
// legitimamente em agendamento simultâneo na mesma empresa é uma decisão
// comercial válida, não um erro). Esta função NUNCA resolve a ambiguidade
// sozinha nem bloqueia a transição — só identifica o conflito para quem chama
// decidir se avisa o usuário.
//
// Compara SEMPRE contra o status ATUAL de OUTROS contatos (nunca o próprio —
// salvar o mesmo contato de novo nunca é conflito consigo mesmo; nunca o
// histórico — um conflito já resolvido no passado não deve reaparecer) e usa
// o `empresa_id` real do contato (nunca infere/inventa vínculo de empresa a
// partir de nome ou qualquer outro sinal).
// ---------------------------------------------------------------------------

/** Hoje só "Em agendamento" — nunca a família inteira de status, nem generalizado sem pedido explícito. */
export const STATUS_COM_LIMITE_UM_POR_EMPRESA: readonly string[] = ["Em agendamento"];

export type ContatoConflitoEmpresa = {
  id: string;
  nome: string;
  status: string;
};

/**
 * Existe outro contato (nunca o próprio `contatoAtualId`) já em `novoStatus`
 * entre `outrosContatosDaEmpresa`? Pura — a busca desses contatos (Supabase,
 * por `empresa_id`) mora em `useConflitoEmpresaEmAgendamento`, nunca aqui.
 * `null` quando não há conflito OU quando `novoStatus` não está na lista de
 * status com limite (hoje só "Em agendamento" — qualquer outro status nunca
 * gera este aviso).
 */
export function encontrarConflitoUmPorEmpresa(
  novoStatus: string,
  contatoAtualId: string,
  outrosContatosDaEmpresa: readonly ContatoConflitoEmpresa[],
): ContatoConflitoEmpresa | null {
  if (!STATUS_COM_LIMITE_UM_POR_EMPRESA.includes(novoStatus)) return null;
  return (
    outrosContatosDaEmpresa.find((c) => c.id !== contatoAtualId && c.status === novoStatus) ?? null
  );
}

/** Texto único do aviso — nunca montado em duas telas de formas diferentes. */
export function mensagemConflitoEmpresa(
  conflito: ContatoConflitoEmpresa,
  novoStatus: string,
): string {
  return `Já existe outro contato desta empresa em ${novoStatus}: ${conflito.nome}. Deseja continuar mesmo assim?`;
}
