import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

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
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("contatos").delete().eq("id", id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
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
      // página da empresa ou do próprio contato que esteja montada agora.
      qc.invalidateQueries({ queryKey: ["contatos-por-empresa"] });
      qc.invalidateQueries({ queryKey: ["contato"] });
      toast.success("Contato excluído");
      opts?.onSuccess?.(id);
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
