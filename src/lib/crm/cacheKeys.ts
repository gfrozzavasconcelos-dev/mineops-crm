import type { QueryClient } from "@tanstack/react-query";

/**
 * Conjunto único de invalidação de cache para qualquer mutation que
 * crie/altere contatos — usado por edição inline/cadastro
 * (`contatos/index.tsx`), importação geral (`importar.tsx`) e importação por
 * empresa (`ImportarContatosEmpresaDialog.tsx`). Antes, os dois fluxos de
 * importação invalidavam só um subconjunto (faltava o contador "sem
 * empresa" e "alta prioridade" e o índice nome->id) — um CSV importado sem
 * `empresa_id` deixava o contador "N contato(s) sem empresa vinculada" da
 * listagem desatualizado até o staleTime expirar sozinho. Chamar uma única
 * vez ao final da operação (nunca por linha).
 */
export function invalidarCacheContatos(qc: QueryClient): void {
  qc.invalidateQueries({ queryKey: ["contatos"] });
  qc.invalidateQueries({ queryKey: ["contatos-dedicado"] });
  qc.invalidateQueries({ queryKey: ["contatos-sem-empresa-count"] });
  qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
  qc.invalidateQueries({ queryKey: ["atividades", "contatos"] });
  qc.invalidateQueries({ queryKey: ["alta-prioridade"] });
  qc.invalidateQueries({ queryKey: ["contatos-min-nome"] });
  // Achado da auditoria de 2026-08-13: faltava aqui — editar/importar contato
  // (status, prioridade, etc.) muda o que "Indicadores Comerciais" mede, mas
  // a tela ficava com número desatualizado até o staleTime (30s) expirar
  // sozinho. "indicadores-historico" também entra: toda troca de status
  // grava historico_transicoes_status (atualizarContatoComTransicaoStatus),
  // do qual funil/tempo-por-etapa/"Evolução comercial" dependem.
  qc.invalidateQueries({ queryKey: ["indicadores-contatos"] });
  qc.invalidateQueries({ queryKey: ["indicadores-historico"] });
}
