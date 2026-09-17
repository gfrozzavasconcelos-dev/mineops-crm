// ---------------------------------------------------------------------------
// Paridade entre cards do Dashboard (src/routes/index.tsx) e regras de Empresa
// (situacao.ts).
//
// HISTÓRICO (2026-09-12): este arquivo cobria a paridade entre os cards de
// EMPRESA do Dashboard e as views agregadas correspondentes da listagem
// /empresas (resolverIdsPorViewAgregada) — "Abordagem em andamento", "Sem
// abordagem", "Empresas em/sem conversa ativa", "Sem conexão", "Sem
// agendamento". Essas views (e as funções que as implementavam —
// isEmpresaComAbordagemEmAndamento, isEmpresaSemAbordagem,
// isEmpresaEmConversaAtiva, isEmpresaSemConversaAtiva, isEmpresaComConexao,
// isEmpresaSemConexao, isEmpresaComAgendamento, isEmpresaSemAgendamento) foram
// REMOVIDAS a pedido explícito do usuário: eram agrupamentos GENÉRICOS que
// misturavam vários status oficiais de Contato sob um rótulo próprio, em vez
// do status real (STATUS_ABORDAGEM_OFICIAIS). "Abordagem em andamento"/
// "conversa ativa"/"sem conversa ativa" continuam removidas — substituídas
// pelo filtro real de multisseleção sobre esses 9 status
// (resolverIdsPorStatusContato, testado em situacao.test.ts).
//
// "sem abordagem"/"sem conexão"/"sem agendamento" tiveram trajetória
// diferente: perderam o destino de clique em 2026-09-12, depois (2026-09-15/
// 16, decisões explícitas do usuário que SUBSTITUEM a acima especificamente
// para estes 3) tiveram o NÚMERO corrigido para client-side (a RPC contava só
// status atual) e o destino de clique RESTAURADO — mas com semântica NOVA e
// precisa (isEmpresaSemAbordagemAtual/isEmpresaSemAgendamentoAtual/
// isEmpresaSemConexao, situacao.ts), nunca a generalização antiga removida
// acima. Contador (Dashboard) e drill-down (view homônima em /empresas) usam
// as MESMAS funções — ver dashboard-empresas-sem-conexao.test.ts e
// dashboard-empresas-sem-abordagem-agendamento.test.ts para a amarração
// completa e os testes de paridade.
//
// O que sobrevive abaixo não dependia de nenhuma das views/funções removidas:
// "Empresas não mapeadas" (filtro direto por `empresas.mapeada`, sem
// agregação de contatos) e a consistência interna de `agruparContatosEmpresa`
// (grupos de contato da página individual da Empresa) com os predicados de
// contato que ela usa por baixo.
//
// Rodar: npx tsx --test src/lib/crm/dashboard-empresas-parity.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isEmpresaNaoMapeada,
  isContatoComunicacaoEmAndamento,
  isEmAgendamento,
  agruparContatosEmpresa,
  VIEWS_EMPRESA_COM_AGREGACAO,
} from "./situacao";

type EmpresaFixture = { id: string; mapeada: boolean };
type ContatoFixture = { empresa_id: string; status: string };

const EMPRESAS: EmpresaFixture[] = [
  { id: "e-sem-contatos", mapeada: true },
  { id: "e-nao-abordado", mapeada: false },
  { id: "e-abordagem-1", mapeada: true },
  { id: "e-abordagem-multi", mapeada: false },
  { id: "e-conversa-1", mapeada: true },
  { id: "e-conversa-multi", mapeada: false },
  { id: "e-mista", mapeada: true },
  { id: "e-encerrada", mapeada: false },
  { id: "e-nao-mapeada-2", mapeada: false },
];

const CONTATOS: ContatoFixture[] = [
  // e-sem-contatos: nenhuma linha (lista vazia de contatos)
  { empresa_id: "e-nao-abordado", status: "Não abordado" },
  { empresa_id: "e-abordagem-1", status: "1º MENSAGEM ENVIADA" },
  { empresa_id: "e-abordagem-multi", status: "1º MENSAGEM ENVIADA" },
  { empresa_id: "e-abordagem-multi", status: "2º MENSAGEM ENVIADA" },
  { empresa_id: "e-conversa-1", status: "Reunião agendada" },
  { empresa_id: "e-conversa-multi", status: "Respondeu" },
  { empresa_id: "e-conversa-multi", status: "Em conversa" },
  { empresa_id: "e-conversa-multi", status: "Oportunidade criada" },
  { empresa_id: "e-mista", status: "Não abordado" },
  { empresa_id: "e-mista", status: "1º MENSAGEM ENVIADA" },
  { empresa_id: "e-mista", status: "Respondeu" },
  { empresa_id: "e-encerrada", status: "Perdido" },
  { empresa_id: "e-nao-mapeada-2", status: "Convite enviado" },
];

// ---------------------------------------------------------------------------
// EMPRESAS NÃO MAPEADAS — card "Empresas não mapeadas" (KpiCard +
// PriorityActionRow) -> to="/empresas" search={{view:"nao-mapeadas"}}.
// Esta view NÃO passa por agregação de contatos — é um filtro direto na
// coluna `empresas.mapeada` (`q.or("mapeada.is.null,mapeada.eq.false")` em
// aplicarFiltrosEmpresas, empresas/index.tsx). O teste de paridade aqui
// reproduz literalmente esse filtro OR (não é uma regra de negócio nova — é a
// mesma condição SQL traduzida para o equivalente em memória) e confirma que
// bate com isEmpresaNaoMapeada, a função usada pelo Dashboard.
// ---------------------------------------------------------------------------

/** Espelha exatamente `mapeada.is.null,mapeada.eq.false` (aplicarFiltrosEmpresas). */
function casaFiltroNaoMapeadaSQL(e: EmpresaFixture): boolean {
  return e.mapeada === null || e.mapeada === false;
}

test("Dashboard.empresas-nao-mapeadas === filtro OR usado na listagem /empresas?view=nao-mapeadas (paridade total)", () => {
  const totalDashboard = EMPRESAS.filter((e) => isEmpresaNaoMapeada(e)).length;
  const totalListagemView = EMPRESAS.filter(casaFiltroNaoMapeadaSQL).length;
  assert.equal(totalDashboard, totalListagemView);
  assert.equal(totalDashboard, 5); // e-nao-abordado, e-abordagem-multi, e-conversa-multi, e-encerrada, e-nao-mapeada-2
});

test("empresa mapeada (mapeada=true) nunca entra em 'não mapeadas'", () => {
  assert.equal(isEmpresaNaoMapeada({ mapeada: true }), false);
  assert.ok(!EMPRESAS.filter((e) => isEmpresaNaoMapeada(e)).some((e) => e.mapeada === true));
});

test("empresa não mapeada (mapeada=false) entra em 'não mapeadas', mesmo com contatos em qualquer status", () => {
  const naoMapeadas = EMPRESAS.filter((e) => isEmpresaNaoMapeada(e)).map((e) => e.id);
  assert.ok(naoMapeadas.includes("e-abordagem-multi"));
  assert.ok(naoMapeadas.includes("e-conversa-multi"));
});

test("valor nulo/ausente de mapeada é tratado como não mapeada, igual no Dashboard e no filtro da listagem", () => {
  const empresaNula: EmpresaFixture = { id: "e-nula", mapeada: null as unknown as boolean };
  assert.equal(isEmpresaNaoMapeada(empresaNula), true);
  assert.equal(casaFiltroNaoMapeadaSQL(empresaNula), true);
});

// ---------------------------------------------------------------------------
// "Alta prioridade sem abordagem" — verificado e documentado como FORA de
// escopo: direciona para /alta-prioridade-sem-abordagem, uma view de
// CONTATOS (não deduplicada por empresa — 2 contatos de uma mesma empresa
// contam 2), não uma view agregada de Empresas.
// ---------------------------------------------------------------------------

test("'alta-prioridade-sem-abordagem' não é uma view agregada de Empresas (fora do escopo desta paridade — é métrica de Contatos)", () => {
  assert.ok(!VIEWS_EMPRESA_COM_AGREGACAO.has("alta-prioridade-sem-abordagem"));
});

// ---------------------------------------------------------------------------
// agruparContatosEmpresa (página individual da Empresa) — consistência interna
// com os predicados de CONTATO que ela usa por baixo (isContatoComunicacaoEmAndamento/
// isConversaAtiva/isEmAgendamento). Não depende de nenhuma view/função removida.
// ---------------------------------------------------------------------------

test("isContatoComunicacaoEmAndamento e isEmAgendamento (por contato) são as MESMAS funções usadas dentro de agruparContatosEmpresa — sem duplicação de regra", () => {
  for (const contato of CONTATOS) {
    const grupos = agruparContatosEmpresa([contato]);
    const deveriaSerAbordagemAtiva = isContatoComunicacaoEmAndamento(contato.status);
    const deveriaSerEmAgendamento = isEmAgendamento(contato.status);
    if (deveriaSerEmAgendamento) {
      assert.equal(
        grupos.emAgendamento.length,
        1,
        `"${contato.status}" deveria estar em emAgendamento`,
      );
    } else if (deveriaSerAbordagemAtiva) {
      assert.equal(
        grupos.abordadosAtivos.length,
        1,
        `"${contato.status}" deveria estar em abordadosAtivos`,
      );
    }
  }
});
