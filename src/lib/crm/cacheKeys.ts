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
  // Chave PRÓPRIA do Dashboard desde a agregação server-side (2026-08-26) —
  // ["dashboard","contatos"] (acima) é de empresas/index.tsx; esta é a de
  // src/routes/index.tsx (id+status, usada por Convites enviados/Perdidos
  // após agendamento). Ambas precisam invalidar juntas: as duas leem
  // `contatos` e ficariam desatualizadas do mesmo jeito sem isso.
  qc.invalidateQueries({ queryKey: ["dashboard", "contatos-status"] });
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
  // Achado desta auditoria: mesma lacuna do achado acima, nunca estendida a
  // estas 5 telas (que leem as mesmas tabelas contatos/historico_transicoes_status
  // por outra query key) — /convites-enviados, /prospeccao-convites,
  // /prospeccao-aceites, /estagio-funil (HistoricoEtapaView) e /perdidos.
  qc.invalidateQueries({ queryKey: ["historico-etapa-contatos"] });
  qc.invalidateQueries({ queryKey: ["historico-etapa-historico"] });
  qc.invalidateQueries({ queryKey: ["perdidos"] });
  qc.invalidateQueries({ queryKey: ["perdidos-data-perda"] });
  // Achado desta auditoria: "Próximo contato sugerido" (contatos/index.tsx,
  // view "Atividades de hoje") lê contatos não abordados por empresa — chave
  // com prefixo próprio (não bate com o prefixo "contatos"), então editar o
  // status de um contato não atualizava a sugestão até o staleTime expirar.
  qc.invalidateQueries({ queryKey: ["contatos-nao-abordados-por-empresa"] });
}
