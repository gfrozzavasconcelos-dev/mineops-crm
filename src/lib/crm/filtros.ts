/**
 * Helpers puros dos filtros cumulativos de coluna (Empresas/Contatos): múltiplas opções
 * no MESMO campo combinam como OU (ex.: Área = Operações OU Planejamento); campos
 * diferentes combinam como E (ex.: essa lista de Área E Prioridade = Alta). A lista
 * selecionada é serializada na URL como string separada por vírgula — mesmo formato que
 * `contatos.tsx` já usava para `status` vindo de links do Dashboard, agora generalizado
 * para os demais campos com filtro de coluna (Rodada 8, Parte 1 do pedido).
 */

/** Converte o valor de um parâmetro de busca (string separada por vírgula) numa lista de
 * valores selecionados. `undefined`/vazio vira lista vazia (nenhum filtro aplicado). */
export function parseListaFiltro(valor: string | undefined): string[] {
  return valor
    ? valor
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
    : [];
}

/** Serializa a lista selecionada de volta para o formato salvo na URL — `undefined`
 * quando vazia, para nunca poluir a URL com um parâmetro vazio (`campo=`). */
export function serializarListaFiltro(valores: string[]): string | undefined {
  return valores.length > 0 ? valores.join(",") : undefined;
}

/** Alterna um valor dentro da lista: adiciona se ausente, remove se já presente. Usado ao
 * clicar numa opção de um filtro cumulativo (coluna ou card do topo). */
export function alternarValorLista(atual: string[], valor: string): string[] {
  return atual.includes(valor) ? atual.filter((v) => v !== valor) : [...atual, valor];
}
