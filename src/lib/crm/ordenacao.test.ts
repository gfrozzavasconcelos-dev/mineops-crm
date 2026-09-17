import { test } from "node:test";
import assert from "node:assert/strict";
import {
  proximoEstadoOrdenacao,
  compararDataComNullPorUltimo,
  construirRankOrdenado,
} from "./ordenacao.ts";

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

// ---------------------------------------------------------------------------
// compararDataComNullPorUltimo (2026-09-16) — "sem data" sempre por último,
// nas duas direções (pedido explícito do usuário).
// ---------------------------------------------------------------------------

test("compararDataComNullPorUltimo: datas válidas ordenam normalmente, ASC", () => {
  assert.ok(compararDataComNullPorUltimo("2026-01-01", "2026-06-01", 1) < 0);
  assert.ok(compararDataComNullPorUltimo("2026-06-01", "2026-01-01", 1) > 0);
});

test("compararDataComNullPorUltimo: DESC inverte só a ordem das datas REAIS", () => {
  assert.ok(compararDataComNullPorUltimo("2026-01-01", "2026-06-01", -1) > 0);
});

test("compararDataComNullPorUltimo: null vai por último em ASC (a=null -> depois de b)", () => {
  assert.ok(compararDataComNullPorUltimo(null, "2026-01-01", 1) > 0);
  assert.ok(compararDataComNullPorUltimo("2026-01-01", null, 1) < 0);
});

test("compararDataComNullPorUltimo: null CONTINUA por último em DESC — nunca migra para o início ao trocar de direção", () => {
  assert.ok(compararDataComNullPorUltimo(null, "2026-01-01", -1) > 0);
  assert.ok(compararDataComNullPorUltimo("2026-01-01", null, -1) < 0);
});

test("compararDataComNullPorUltimo: dois nulls são iguais", () => {
  assert.equal(compararDataComNullPorUltimo(null, null, 1), 0);
  assert.equal(compararDataComNullPorUltimo(null, null, -1), 0);
});

// ---------------------------------------------------------------------------
// construirRankOrdenado (2026-09-16) — mapa valor->posição a partir de uma
// hierarquia REAL já declarada em ordem, nunca alfabética.
// ---------------------------------------------------------------------------

test("construirRankOrdenado: 'Alta' tem posição menor que 'Baixa', mesmo não sendo alfabético", () => {
  const rank = construirRankOrdenado(["Alta", "Média", "Baixa"] as const);
  assert.ok(rank["Alta"] < rank["Baixa"]);
  assert.ok(rank["Alta"] < rank["Média"]);
  assert.ok(rank["Média"] < rank["Baixa"]);
});

test("construirRankOrdenado: preserva a ordem EXATA declarada, índice a índice", () => {
  const ordem = ["Não conectado", "Convite enviado", "Conectado"] as const;
  const rank = construirRankOrdenado(ordem);
  ordem.forEach((valor, indice) => assert.equal(rank[valor], indice));
});
