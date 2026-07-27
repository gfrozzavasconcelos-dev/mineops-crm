import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErroAmigavel } from "@/lib/crm/format";

async function excluirContatoNoSupabase(id: string) {
  const { error } = await supabase.from("contatos").delete().eq("id", id);
  if (error) throw error;
}

/**
 * Monta as `mutationOptions` de exclusão de contato separadas de `useMutation`
 * para permitir teste unitário sem React/DOM (ver `useExcluirContato.test.ts`)
 * — `qc` é um `QueryClient` real (não precisa de DOM) e `deletar` é injetável
 * só para o teste substituir a chamada real ao Supabase.
 */
export function criarOpcoesExcluirContato(
  qc: QueryClient,
  opts?: { onSuccess?: (id: string) => void },
  deletar: (id: string) => Promise<void> = excluirContatoNoSupabase,
) {
  return {
    // Cancela qualquer fetch em andamento de ["contato", id] (e do sub-registro
    // ["contato", id, "ultima-perda"]) ANTES de excluir — sem isso, uma resposta
    // dessas consultas que chegasse atrasada (depois do delete) recolocaria no
    // cache um contato que acabou de deixar de existir.
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: ["contato", id] });
    },
    mutationFn: async (id: string) => {
      await deletar(id);
      return id;
    },
    onSuccess: (id: string) => {
      qc.invalidateQueries({ queryKey: ["contatos"] });
      // "contatos-dedicado" é a queryKey das páginas de cadência (Em conversa,
      // Convites enviados etc.) — prefixo diferente de "contatos".
      qc.invalidateQueries({ queryKey: ["contatos-dedicado"] });
      qc.invalidateQueries({ queryKey: ["contatos-sem-empresa-count"] });
      qc.invalidateQueries({ queryKey: ["contatos-atividade-vencida-count"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
      qc.invalidateQueries({ queryKey: ["atividades", "contatos"] });
      qc.invalidateQueries({ queryKey: ["alta-prioridade"] });
      qc.invalidateQueries({ queryKey: ["contatos-min-nome"] });
      // Prefixo (sem o id da empresa/contato específico) — invalida qualquer
      // página da empresa que esteja montada agora.
      qc.invalidateQueries({ queryKey: ["contatos-por-empresa"] });
      // REMOVE (não invalida) só o registro que acabou de ser excluído — pega
      // ["contato", id] e ["contato", id, "ultima-perda"] pelo mesmo prefixo,
      // sem afetar o cache de nenhum outro contato. `invalidateQueries` aqui
      // dispararia um refetch de ["contato", id] enquanto a página de detalhe
      // ainda está montada (antes do navigate abaixo terminar) — como o
      // registro já não existe, a consulta usa `.single()` e o Supabase
      // responde 406 (achado da validação manual desta tarefa).
      qc.removeQueries({ queryKey: ["contato", id] });
      toast.success("Contato excluído");
      opts?.onSuccess?.(id);
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  };
}

/**
 * Mutation centralizada de exclusão de contato — ÚNICA implementação usada
 * pelo perfil do contato (`contatos/$id.tsx`), pela listagem (`contatos/index.tsx`)
 * e pelos cards de contato da página da empresa (`empresas/$id.tsx`). Nunca
 * duplicar este `.delete()` em outro arquivo.
 *
 * Relacionamentos (ver `supabase/migrations/20260706225833_*.sql` e
 * `20260707120000_negocios.sql` — auditoria desta tarefa, nenhuma FK
 * referenciando `contatos(id)` é RESTRICT):
 * - `interacoes.contato_id` e `negocios_contatos.contato_id`: `ON DELETE CASCADE`
 *   — excluídos junto (histórico de interações e o vínculo N:N com negócios).
 * - `oportunidades.contato_id`, `tarefa_contatos`/`tarefas` (via vínculo) e
 *   `negocios.responsavel_id`-like colunas de contato: `ON DELETE SET NULL`
 *   — a oportunidade/negócio/tarefa NUNCA é excluída, só perde a referência
 *   ao contato removido.
 * - Empresa e demais contatos nunca são afetados (nenhuma FK aponta "para
 *   cima" a partir de `contatos`).
 */
export function useExcluirContato(opts?: { onSuccess?: (id: string) => void }) {
  const qc = useQueryClient();
  return useMutation(criarOpcoesExcluirContato(qc, opts));
}
