// ---------------------------------------------------------------------------
// Listas estáticas de "visão" (Geral / Prioridade alta / etc.) de Empresas e
// Contatos — extraídas para serem a MESMA fonte usada pela página e pelos
// testes (nunca uma cópia que pode divergir). Cada lista já era um array
// module-level antes desta tarefa (nunca recriado por render); só mudou de
// arquivo, não de forma.
// ---------------------------------------------------------------------------

// "conversa-ativa"/"sem-conversa-ativa"/"abordagem-em-andamento" REMOVIDAS
// desta régua (2026-09-12, a pedido explícito do usuário) e CONTINUAM
// removidas: eram agrupamentos GENÉRICOS que misturavam vários status
// oficiais de Contato (STATUS_ABORDAGEM_OFICIAIS, situacao.ts) sob um rótulo
// próprio, divergente do vocabulário real do CRM — substituídas por um filtro
// de multisseleção sobre os 9 status oficiais de Contato, direto na listagem
// de Empresas (ver resolverIdsPorStatusContato, situacao.ts, e o cabeçalho
// filtrável da coluna "Status" em empresas/index.tsx — renomeada de "Situação"
// em 2026-09-16, mesma implementação).
//
// "sem-abordagem"/"sem-conexao"/"sem-agendamento" também foram removidas em
// 2026-09-12 pelo mesmo motivo, mas REINTRODUZIDAS em 2026-09-16 (decisão de
// produto explícita do usuário, que substitui a de 2026-09-12 especificamente
// para estas 3) — não como o agrupamento genérico antigo, e sim com a
// semântica precisa e testada de isEmpresaSemAbordagemAtual/
// isEmpresaSemAgendamentoAtual/isEmpresaSemConexao (situacao.ts), a MESMA
// usada pelos 3 cards equivalentes do Dashboard (contador e drill-down
// resolvem a mesma população, nunca duas regras). "sem-contatos" permanece:
// nunca foi removida — não é um agrupamento de status de Contato, é a
// ausência deles.
export type EmpresaView =
  | "geral"
  | "prioridade-alta"
  | "em-mapeamento"
  | "abordagem-iniciada"
  | "em-relacionamento"
  | "oportunidade-aberta"
  | "cliente"
  | "sem-fit"
  | "sem-contatos"
  | "nao-mapeadas"
  | "sem-abordagem"
  | "sem-conexao"
  | "sem-agendamento";

export const EMPRESAS_VIEWS: { key: EmpresaView; label: string }[] = [
  { key: "geral", label: "Geral" },
  { key: "prioridade-alta", label: "Prioridade alta" },
  { key: "nao-mapeadas", label: "Não mapeadas" },
  { key: "em-mapeamento", label: "Em mapeamento" },
  { key: "abordagem-iniciada", label: "Abordagem iniciada" },
  { key: "em-relacionamento", label: "Em relacionamento" },
  { key: "oportunidade-aberta", label: "Oportunidade aberta" },
  { key: "cliente", label: "Cliente" },
  { key: "sem-fit", label: "Sem fit" },
  { key: "sem-contatos", label: "Sem contatos cadastrados" },
  { key: "sem-abordagem", label: "Sem abordagem" },
  { key: "sem-conexao", label: "Sem conexão" },
  { key: "sem-agendamento", label: "Sem agendamento" },
];
const EMPRESAS_VIEW_KEYS = new Set<string>(EMPRESAS_VIEWS.map((v) => v.key));
export function isEmpresaView(v: string | undefined): v is EmpresaView {
  return !!v && EMPRESAS_VIEW_KEYS.has(v);
}

export type ContatoView =
  | "todos"
  | "atividades-hoje"
  | "prioridade-alta"
  | "alta-prioridade-sem-abordagem"
  | "nao-abordados"
  | "convite-enviado"
  | "abordados"
  | "conversa-ativa"
  | "sem-proxima-acao"
  | "encerrados"
  | "perdidos";

export const CONTATOS_VIEWS: { key: ContatoView; label: string }[] = [
  { key: "todos", label: "Geral" },
  { key: "atividades-hoje", label: "Atividades de hoje" },
  { key: "prioridade-alta", label: "Alta prioridade" },
  { key: "alta-prioridade-sem-abordagem", label: "Alta prioridade sem abordagem" },
  { key: "nao-abordados", label: "Não conectados" },
  { key: "convite-enviado", label: "Convite enviado" },
  { key: "abordados", label: "Abordados" },
  { key: "conversa-ativa", label: "Em conversa ativa" },
  // Drill-down exato de Indicadores Comerciais (Operação, "Contatos sem
  // próxima ação") — mesma régua de contatoAtivoSemProximaAcao (atividades.ts),
  // nunca uma segunda régua: filtra pelo domínio de status derivado dela
  // (STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL) + proximo_followup nulo.
  { key: "sem-proxima-acao", label: "Sem próxima ação" },
  // Removida nesta limpeza de legado (2026-08-27): "apresentacao-enviada"
  // filtrava literalmente `status === "Apresentação enviada"`, valor que
  // deixou de ser status oficial em 2026-08-11 — a tab só servia para
  // navegar o backlog legado. Contato com esse literal continua acessível
  // em "Abordados"/"Em conversa ativa"/busca; nenhum dado foi alterado.
  { key: "encerrados", label: "Encerrados" },
  // Substitui a antiga view "sem-interesse" (status descontinuado nesta tarefa —
  // "Sem interesse" agora é motivo de "Perdido", não status). "Perdidos" filtra
  // pelo único status de encerramento por perda que resta.
  { key: "perdidos", label: "Perdidos" },
];
const CONTATOS_VIEW_KEYS = new Set<string>(CONTATOS_VIEWS.map((v) => v.key));
export function isContatoView(v: string | undefined): v is ContatoView {
  return !!v && CONTATOS_VIEW_KEYS.has(v);
}
