// ---------------------------------------------------------------------------
// Paridade das DUAS transições de status que a detecção automática de
// relacionamento LinkedIn (Profile Extension) pode propor
// (transicaoRelacionamentoValidaExt, linkedin-utils.js) contra a fonte única
// real (getTransicoesValidasStatus, atividades.ts). Nunca a tabela completa
// de transições — só "Não conectado"->"Convite enviado" e
// "Convite enviado"/"Não aceitou"->"Conectado", as únicas que um sinal de
// DOM (convite pendente/conexão aceita) pode legitimamente disparar.
//
// Também prova que a família "cadência de agendamento" ("Em agendamento"/
// "Apresentação enviada") NUNCA é aceita como origem de "Conectado" pelo
// espelho — precisão exigida pela tarefa: contatos dessa família já estão
// conectados no LinkedIn por definição, um sinal de DOM não pode rebaixá-los
// nem confirmá-los de novo.
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import { getTransicoesValidasStatus } from "./atividades";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(__dirname, "../../..");
const CAMINHO_UTILS = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");
const fonteUtils = readFileSync(CAMINHO_UTILS, "utf8");

function carregarSandbox() {
  const sandbox: Record<string, unknown> = { URL: globalThis.URL };
  vm.createContext(sandbox);
  vm.runInContext(fonteUtils, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext("this.transicaoRelacionamentoValidaExt = transicaoRelacionamentoValidaExt;", sandbox);
  return sandbox as { transicaoRelacionamentoValidaExt: (atual: string, novo: string) => boolean };
}

const ext = carregarSandbox();

// Universo de "todo status que existe hoje" — oficiais + os dois legados que
// a régua de verificação de aceite ainda reconhece explicitamente.
const TODOS_OS_STATUS = [...STATUS_ABORDAGEM_OFICIAIS, "Não aceitou", "Apresentação enviada"];

test("transicaoRelacionamentoValidaExt('X','Convite enviado') bate com getTransicoesValidasStatus para todo status real", () => {
  for (const statusAtual of TODOS_OS_STATUS) {
    const valido = getTransicoesValidasStatus(statusAtual).includes("Convite enviado") && statusAtual !== "Convite enviado";
    assert.equal(
      ext.transicaoRelacionamentoValidaExt(statusAtual, "Convite enviado"),
      valido,
      `origem ${statusAtual} -> Convite enviado`,
    );
  }
});

test("transicaoRelacionamentoValidaExt('X','Conectado') bate com getTransicoesValidasStatus para todo status real", () => {
  for (const statusAtual of TODOS_OS_STATUS) {
    const valido = getTransicoesValidasStatus(statusAtual).includes("Conectado") && statusAtual !== "Conectado";
    assert.equal(
      ext.transicaoRelacionamentoValidaExt(statusAtual, "Conectado"),
      valido,
      `origem ${statusAtual} -> Conectado`,
    );
  }
});

test("família 'cadência de agendamento' nunca é aceita como origem de nenhuma das duas transições (já estão conectadas no LinkedIn por definição)", () => {
  for (const statusAtual of ["Em agendamento", "Apresentação enviada"]) {
    assert.equal(ext.transicaoRelacionamentoValidaExt(statusAtual, "Convite enviado"), false);
    assert.equal(ext.transicaoRelacionamentoValidaExt(statusAtual, "Conectado"), false);
  }
});

test("nunca aceita um destino diferente das duas transições conhecidas (nenhuma terceira regra)", () => {
  assert.equal(ext.transicaoRelacionamentoValidaExt("Não conectado", "Ganho"), false);
  assert.equal(ext.transicaoRelacionamentoValidaExt("Conectado", "Em agendamento"), false);
});
