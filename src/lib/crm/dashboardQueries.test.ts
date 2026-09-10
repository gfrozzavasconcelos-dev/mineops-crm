// ---------------------------------------------------------------------------
// Testes de algumaFalhou/algumaCarregando (agregação de estado das 5 queries
// independentes do Dashboard) e, com o QueryClient REAL do projeto
// (@tanstack/react-query, sem precisar de DOM/jsdom), prova que nenhum tipo
// de erro (lançado, 401, 403, timeout, rede) deixa uma consulta "carregando"
// para sempre — auditoria "Dashboard preso em skeleton".
//
// Rodar: npx tsx --test src/lib/crm/dashboardQueries.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { algumaFalhou, algumaCarregando } from "./dashboardQueries";

test("algumaFalhou: true se qualquer consulta estiver em erro", () => {
  assert.equal(
    algumaFalhou({ isLoading: false, isError: true }, { isLoading: false, isError: false }),
    true,
  );
  assert.equal(
    algumaFalhou({ isLoading: false, isError: false }, { isLoading: false, isError: false }),
    false,
  );
});

test("algumaCarregando: true se qualquer consulta ainda estiver carregando", () => {
  assert.equal(
    algumaCarregando({ isLoading: true, isError: false }, { isLoading: false, isError: false }),
    true,
  );
  assert.equal(
    algumaCarregando({ isLoading: false, isError: false }, { isLoading: false, isError: false }),
    false,
  );
});

test("algumaFalhou/algumaCarregando: nenhum argumento nunca lança e retorna false (comportamento seguro)", () => {
  assert.equal(algumaFalhou(), false);
  assert.equal(algumaCarregando(), false);
});

test("card com erro não bloqueia os demais — 'atividadesFalhou' (4 consultas) é independente de 'empresasAgrupadasFalhou' (2 consultas diferentes)", () => {
  const empresasQ = { isLoading: false, isError: false };
  const contatosQ = { isLoading: false, isError: false };
  const tarefasQ = { isLoading: false, isError: true }; // só esta falhou
  const oportunidadesQ = { isLoading: false, isError: false };
  const negociosQ = { isLoading: false, isError: false };

  const atividadesFalhou = algumaFalhou(contatosQ, tarefasQ, oportunidadesQ, negociosQ);
  const empresasAgrupadasFalhou = algumaFalhou(empresasQ, contatosQ);

  assert.equal(atividadesFalhou, true, "tarefasQ falhou e faz parte deste grupo");
  assert.equal(empresasAgrupadasFalhou, false, "não depende de tarefasQ — não deveria ser afetado");
});

// ---------------------------------------------------------------------------
// QueryClient REAL (não mock) — prova, com a mesma biblioteca usada em
// produção (retry:1, mesma config de src/router.tsx), que toda consulta
// termina em sucesso ou erro CONTROLADO, nunca fica pendente para sempre.
// ---------------------------------------------------------------------------
function clienteComMesmaConfigDoApp() {
  // Mesma config de defaultOptions.queries de src/router.tsx, com
  // retryDelay:0 só para o teste não esperar o backoff real (100ms+).
  return new QueryClient({
    defaultOptions: { queries: { retry: 1, retryDelay: 0, staleTime: 30_000 } },
  });
}

test("erro genérico (throw) em uma consulta encerra o loading (isLoading vira false) em vez de ficar pendente para sempre", async () => {
  const qc = clienteComMesmaConfigDoApp();
  await assert.rejects(() =>
    qc.fetchQuery({
      queryKey: ["erro-generico"],
      queryFn: () => {
        throw new Error("falha simulada");
      },
    }),
  );
  const estado = qc.getQueryState(["erro-generico"]);
  assert.equal(estado?.status, "error");
  assert.equal(estado?.fetchStatus, "idle", "não deveria continuar buscando depois do erro");
});

test("401 (SUPABASE_UNAUTHORIZED) simulado encerra o loading em erro, nunca fica pendente", async () => {
  const qc = clienteComMesmaConfigDoApp();
  const erro401 = Object.assign(new Error("JWT inválido"), {
    status: 401,
    code: "SUPABASE_UNAUTHORIZED",
  });
  await assert.rejects(() =>
    qc.fetchQuery({
      queryKey: ["401"],
      queryFn: () => {
        throw erro401;
      },
    }),
  );
  const estado = qc.getQueryState(["401"]);
  assert.equal(estado?.status, "error");
  assert.equal((estado?.error as typeof erro401 | undefined)?.status, 401);
  assert.equal(estado?.fetchStatus, "idle");
});

test("403 (SUPABASE_FORBIDDEN_RLS) simulado encerra o loading em erro, nunca fica pendente", async () => {
  const qc = clienteComMesmaConfigDoApp();
  const erro403 = Object.assign(new Error("Acesso negado por RLS"), {
    status: 403,
    code: "SUPABASE_FORBIDDEN_RLS",
  });
  await assert.rejects(() =>
    qc.fetchQuery({
      queryKey: ["403"],
      queryFn: () => {
        throw erro403;
      },
    }),
  );
  assert.equal(qc.getQueryState(["403"])?.status, "error");
  assert.equal(qc.getQueryState(["403"])?.fetchStatus, "idle");
});

test("erro de rede (TypeError: fetch failed) simulado encerra o loading em erro, nunca fica pendente", async () => {
  const qc = clienteComMesmaConfigDoApp();
  await assert.rejects(() =>
    qc.fetchQuery({
      queryKey: ["network"],
      queryFn: () => {
        throw new TypeError("fetch failed");
      },
    }),
  );
  assert.equal(qc.getQueryState(["network"])?.status, "error");
  assert.equal(qc.getQueryState(["network"])?.fetchStatus, "idle");
});

test("timeout (AbortError) simulado encerra o loading em erro, nunca fica pendente", async () => {
  const qc = clienteComMesmaConfigDoApp();
  await assert.rejects(() =>
    qc.fetchQuery({
      queryKey: ["timeout"],
      queryFn: () => {
        throw new DOMException("timeout", "AbortError");
      },
    }),
  );
  assert.equal(qc.getQueryState(["timeout"])?.status, "error");
  assert.equal(qc.getQueryState(["timeout"])?.fetchStatus, "idle");
});

test("tabela opcional inexistente (ex.: historico_transicoes_status) não bloqueia — é uma consulta isolada, com o mesmo comportamento de qualquer outra", async () => {
  const qc = clienteComMesmaConfigDoApp();
  const erroTabelaInexistente = Object.assign(
    new Error('relation "historico_transicoes_status" does not exist'),
    {
      code: "42P01",
    },
  );
  await assert.rejects(() =>
    qc.fetchQuery({
      queryKey: ["dashboard", "historico_transicoes_status"],
      queryFn: () => {
        throw erroTabelaInexistente;
      },
    }),
  );
  assert.equal(qc.getQueryState(["dashboard", "historico_transicoes_status"])?.status, "error");
  // E a consulta do Dashboard propriamente dita (chave diferente) nunca é afetada
  // por essa falha — QueryClient trata cada queryKey de forma totalmente isolada.
  await qc.prefetchQuery({
    queryKey: ["dashboard", "empresas"],
    queryFn: async () => [{ id: "1" }],
  });
  assert.equal(qc.getQueryState(["dashboard", "empresas"])?.status, "success");
});

test("sucesso: uma consulta que resolve normalmente termina com status 'success' e fetchStatus 'idle' (skeleton desaparece)", async () => {
  const qc = clienteComMesmaConfigDoApp();
  const dados = await qc.fetchQuery({ queryKey: ["ok"], queryFn: async () => [{ id: "1" }] });
  assert.deepEqual(dados, [{ id: "1" }]);
  assert.equal(qc.getQueryState(["ok"])?.status, "success");
  assert.equal(qc.getQueryState(["ok"])?.fetchStatus, "idle");
});

test("retry funciona: clicar 'Tentar novamente' após o erro (retry:1 automático já esgotado) pode terminar em sucesso, sem recriar a query", async () => {
  const qc = clienteComMesmaConfigDoApp();
  let tentativa = 0;
  const queryFn = async () => {
    tentativa++;
    // retry:1 = tentativa inicial + 1 retry automático = 2 chamadas por
    // fetchQuery. As duas primeiras falham (esgota o retry automático e a
    // 1ª chamada REJEITA); só a 3ª chamada (equivalente ao clique manual em
    // "Tentar novamente", um fetchQuery novo) tem sucesso.
    if (tentativa <= 2) throw new Error(`tentativa ${tentativa} falhou`);
    return [{ id: "1" }];
  };
  await assert.rejects(() => qc.fetchQuery({ queryKey: ["retry"], queryFn }));
  assert.equal(qc.getQueryState(["retry"])?.status, "error");
  assert.equal(tentativa, 2, "retry:1 deveria ter tentado exatamente 2 vezes antes de desistir");

  // "Tentar novamente" do Dashboard chama refetch/fetchQuery de novo — mesma
  // queryKey, sem precisar recarregar a página nem recriar o QueryClient.
  const dados = await qc.fetchQuery({ queryKey: ["retry"], queryFn });
  assert.deepEqual(dados, [{ id: "1" }]);
  assert.equal(qc.getQueryState(["retry"])?.status, "success");
});
