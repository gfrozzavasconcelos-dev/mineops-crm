// ---------------------------------------------------------------------------
// Regra única do card "Alta prioridade" do Dashboard — consolida TODAS as
// entidades comerciais que realmente possuem campo `prioridade` (confirmado
// pelo schema em src/integrations/supabase/types.ts e pelo modelo de dados do
// CLAUDE.md): contatos, empresas e tarefas. `negocios` e `oportunidades` NÃO
// têm coluna `prioridade` — nunca inventar prioridade para essas entidades.
//
// Cada entidade usa a regra de ativo/encerrado do SEU PRÓPRIO modelo (nunca uma
// régua genérica única):
// - contato: isContatoSemAtividade (atividades.ts) — STATUS_ENCERRADO + "Ganho"/"Cliente".
// - empresa: isEmpresaSemAtividadeComercial (situacao.ts) — "Sem fit" + "Cliente".
// - tarefa: isTarefaSemAtividade (atividades.ts) — "Concluída" + "Cancelada".
//
// Estas mesmas 3 funções booleanas alimentam tanto o TOTAL do card
// (calcularTotalAltaPrioridade, sobre os dados mínimos já buscados pelo
// Dashboard) quanto a listagem consolidada (obterItensAltaPrioridade, sobre os
// dados completos buscados pela página /alta-prioridade) — nunca um filtro
// duplicado/divergente entre os dois.
// ---------------------------------------------------------------------------
import { isEmpresaSemAtividadeComercial } from "./situacao";
import { isContatoSemAtividade, isTarefaSemAtividade } from "./atividades";

export type TipoAltaPrioridade = "contato" | "empresa" | "tarefa";

export function isContatoAltaPrioridadeAtiva(c: { prioridade: string; status: string }): boolean {
  return c.prioridade === "Alta" && !isContatoSemAtividade(c.status);
}

export function isEmpresaAltaPrioridadeAtiva(e: { prioridade: string; status: string }): boolean {
  return e.prioridade === "Alta" && !isEmpresaSemAtividadeComercial(e);
}

export function isTarefaAltaPrioridadeAtiva(t: { prioridade: string; status: string }): boolean {
  return t.prioridade === "Alta" && !isTarefaSemAtividade(t.status);
}

/**
 * Total do card do Dashboard — recebe só os dados mínimos já buscados por
 * useDashboardData (prioridade + status de cada entidade), sem nenhuma
 * consulta adicional (evita N+1). Cada empresa/contato/tarefa conta no máximo
 * uma vez (filter().length sobre a lista já deduplicada pela própria query).
 */
export function calcularTotalAltaPrioridade(dados: {
  contatos: { prioridade: string; status: string }[];
  empresas: { prioridade: string; status: string }[];
  tarefas: { prioridade: string; status: string }[];
}): { contatos: number; empresas: number; tarefas: number; total: number } {
  const contatos = dados.contatos.filter(isContatoAltaPrioridadeAtiva).length;
  const empresas = dados.empresas.filter(isEmpresaAltaPrioridadeAtiva).length;
  const tarefas = dados.tarefas.filter(isTarefaAltaPrioridadeAtiva).length;
  return { contatos, empresas, tarefas, total: contatos + empresas + tarefas };
}

export type ItemAltaPrioridade = {
  id: string;
  tipo: TipoAltaPrioridade;
  nome: string;
  empresaNome: string | null;
  responsavelNome: string;
  status: string;
  /** próximo_followup (contato) / data_vencimento (tarefa) / null (empresa, sem data própria). */
  proximaAcaoOuVencimento: string | null;
};

type ContatoAltaPrioridadeInput = {
  id: string;
  nome: string;
  status: string;
  prioridade: string;
  empresa_id: string | null;
  proximo_followup: string | null;
  responsavel_id: string | null;
};
type EmpresaAltaPrioridadeInput = {
  id: string;
  nome: string;
  status: string;
  prioridade: string;
  responsavel_id: string | null;
};
type TarefaAltaPrioridadeInput = {
  id: string;
  titulo: string;
  status: string;
  prioridade: string;
  empresa_id: string | null;
  data_vencimento: string | null;
  responsavel_id: string | null;
};

/**
 * Monta a listagem consolidada de /alta-prioridade a partir dos dados JÁ
 * buscados (uma consulta por entidade, sem N+1) — aplica as MESMAS 3 regras
 * booleanas do card e deduplica por tipo+id (protege contra a mesma linha
 * aparecer duas vezes por um join acidental no caller; colisão entre tipos
 * diferentes é impossível, pois a chave inclui o tipo).
 */
export function obterItensAltaPrioridade(dados: {
  contatos: ContatoAltaPrioridadeInput[];
  empresas: EmpresaAltaPrioridadeInput[];
  tarefas: TarefaAltaPrioridadeInput[];
  empresaMap: Record<string, string>;
  respMap: Record<string, string>;
}): ItemAltaPrioridade[] {
  const vistos = new Set<string>();
  const itens: ItemAltaPrioridade[] = [];
  const adicionar = (chave: string, item: ItemAltaPrioridade) => {
    if (vistos.has(chave)) return;
    vistos.add(chave);
    itens.push(item);
  };

  for (const c of dados.contatos) {
    if (!isContatoAltaPrioridadeAtiva(c)) continue;
    adicionar(`contato:${c.id}`, {
      id: c.id,
      tipo: "contato",
      nome: c.nome,
      empresaNome: c.empresa_id ? (dados.empresaMap[c.empresa_id] ?? null) : null,
      responsavelNome: dados.respMap[c.responsavel_id ?? ""] ?? "—",
      status: c.status,
      proximaAcaoOuVencimento: c.proximo_followup,
    });
  }
  for (const e of dados.empresas) {
    if (!isEmpresaAltaPrioridadeAtiva(e)) continue;
    adicionar(`empresa:${e.id}`, {
      id: e.id,
      tipo: "empresa",
      nome: e.nome,
      empresaNome: null,
      responsavelNome: dados.respMap[e.responsavel_id ?? ""] ?? "—",
      status: e.status,
      proximaAcaoOuVencimento: null,
    });
  }
  for (const t of dados.tarefas) {
    if (!isTarefaAltaPrioridadeAtiva(t)) continue;
    adicionar(`tarefa:${t.id}`, {
      id: t.id,
      tipo: "tarefa",
      nome: t.titulo,
      empresaNome: t.empresa_id ? (dados.empresaMap[t.empresa_id] ?? null) : null,
      responsavelNome: dados.respMap[t.responsavel_id ?? ""] ?? "—",
      status: t.status,
      proximaAcaoOuVencimento: t.data_vencimento,
    });
  }
  return itens;
}
