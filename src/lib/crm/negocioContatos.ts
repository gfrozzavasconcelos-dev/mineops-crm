import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Fonte única da query key de "contatos envolvidos" de um negócio — antes
 * `negocios/index.tsx` usava `["negocios-contatos", "por-pagina", ids]`
 * (plural) e `negocios/$id.tsx` usava `["negocio-contatos", id]` (singular),
 * dois prefixos diferentes que nunca se invalidavam um ao outro: editar os
 * contatos de um negócio pela listagem nunca atualizava o cache da página de
 * detalhe desse mesmo negócio. Unificado sob o prefixo singular — invalidar
 * `["negocio-contatos"]` (sem mais nada) agora cobre as duas telas.
 */
export const QUERY_KEY_NEGOCIO_CONTATOS = "negocio-contatos" as const;

export function queryKeyNegocioContatos(negocioId: string) {
  return [QUERY_KEY_NEGOCIO_CONTATOS, negocioId] as const;
}

export function queryKeyNegocioContatosPorPagina(negocioIds: readonly string[]) {
  return [QUERY_KEY_NEGOCIO_CONTATOS, "por-pagina", negocioIds] as const;
}

/**
 * Substitui todos os vínculos `negocios_contatos` de um negócio pelo
 * conjunto `contatoIds` (delete-all-then-reinsert, mesmo padrão de
 * `tarefa_contatos`) — mas SEMPRE verificando o erro do delete antes de
 * seguir para o insert. Antes, o delete não era verificado: se falhasse
 * (RLS, rede, timeout), o insert rodava do mesmo jeito (risco de duplicar
 * vínculos antigos+novos); se tivesse sucesso mas o insert seguinte
 * falhasse, o negócio ficava sem nenhum contato vinculado, sem nunca saber
 * qual das duas etapas quebrou.
 *
 * Lança um erro com contexto (qual etapa falhou) em vez de deixar a outra
 * seguir sobre uma base inconsistente — quem chama nunca vê "sucesso" sem
 * as duas etapas terem completado de verdade.
 */
export async function substituirVinculosNegocioContato(
  supabase: SupabaseClient,
  negocioId: string,
  contatoIds: readonly string[],
): Promise<void> {
  const { error: erroDelete } = await supabase
    .from("negocios_contatos")
    .delete()
    .eq("negocio_id", negocioId);
  if (erroDelete) {
    // Nunca interpolar erroDelete.message na mensagem lançada: mensagemErroAmigavel
    // (format.ts) só troca por um texto amigável quando o erro tem `.code`
    // (Postgres); um `new Error(...)` sem `.code` passa a MENSAGEM INTEIRA
    // direto pro toast — antes isso vazava texto técnico cru do Postgres (ex.:
    // "violates foreign key constraint...") pro usuário. O erro original
    // continua disponível pra diagnóstico via console, nunca pro toast.
    console.error("[negocios_contatos] falha ao remover vínculos antigos", erroDelete);
    throw new Error(
      "Não foi possível atualizar os contatos envolvidos (falha ao remover vínculos antigos).",
    );
  }
  if (contatoIds.length > 0) {
    const rows = contatoIds.map((contato_id) => ({ negocio_id: negocioId, contato_id }));
    const { error: erroInsert } = await supabase.from("negocios_contatos").insert(rows as never);
    if (erroInsert) {
      console.error("[negocios_contatos] falha ao gravar novos vínculos", erroInsert);
      throw new Error(
        "Vínculos antigos foram removidos, mas os novos contatos não puderam ser gravados.",
      );
    }
  }
}
