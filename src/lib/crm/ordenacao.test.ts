import { test } from "node:test";
import assert from "node:assert/strict";
import { proximoEstadoOrdenacao } from "./ordenacao.ts";

test("proximoEstadoOrdenacao: clicar num campo diferente do ativo sempre começa em asc", () => {
  assert.deepEqual(proximoEstadoOrdenacao("prioridade", null, null), {
    campo: "prioridade",
    direcao: "asc",
  });
  assert.deepEqual(proximoEstadoOrdenacao("prioridade", "status", "desc"), {
    campo: "prioridade",
    direcao: "asc",
  });
});

test("proximoEstadoOrdenacao: clicar de novo no mesmo campo em asc avança para desc", () => {
  assert.deepEqual(proximoEstadoOrdenacao("prioridade", "prioridade", "asc"), {
    campo: "prioridade",
    direcao: "desc",
  });
});

test("proximoEstadoOrdenacao: clicar de novo no mesmo campo em desc desfaz a ordenação (volta a nenhuma)", () => {
  assert.deepEqual(proximoEstadoOrdenacao("prioridade", "prioridade", "desc"), {
    campo: null,
    direcao: null,
  });
});

test("proximoEstadoOrdenacao: ciclo completo nenhuma -> asc -> desc -> nenhuma, 3 cliques no mesmo campo", () => {
  let estado: { campo: string | null; direcao: "asc" | "desc" | null } = {
    campo: null,
    direcao: null,
  };
  estado = proximoEstadoOrdenacao("vencimento", estado.campo, estado.direcao);
  assert.deepEqual(estado, { campo: "vencimento", direcao: "asc" });
  estado = proximoEstadoOrdenacao("vencimento", estado.campo, estado.direcao);
  assert.deepEqual(estado, { campo: "vencimento", direcao: "desc" });
  estado = proximoEstadoOrdenacao("vencimento", estado.campo, estado.direcao);
  assert.deepEqual(estado, { campo: null, direcao: null });
});
