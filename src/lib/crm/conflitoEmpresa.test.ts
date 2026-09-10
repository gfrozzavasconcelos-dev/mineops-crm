import { test } from "node:test";
import assert from "node:assert/strict";
import {
  encontrarConflitoUmPorEmpresa,
  mensagemConflitoEmpresa,
  STATUS_COM_LIMITE_UM_POR_EMPRESA,
} from "./conflitoEmpresa";

test("encontrarConflitoUmPorEmpresa: outro contato da empresa já em 'Em agendamento' é conflito", () => {
  const conflito = encontrarConflitoUmPorEmpresa("Em agendamento", "c1", [
    { id: "c2", nome: "João Silva", status: "Em agendamento" },
  ]);
  assert.deepEqual(conflito, { id: "c2", nome: "João Silva", status: "Em agendamento" });
});

test("encontrarConflitoUmPorEmpresa: nunca conflita consigo mesmo (mesmo id na lista de 'outros')", () => {
  const conflito = encontrarConflitoUmPorEmpresa("Em agendamento", "c1", [
    { id: "c1", nome: "Fulano", status: "Em agendamento" },
  ]);
  assert.equal(conflito, null);
});

test("encontrarConflitoUmPorEmpresa: nenhum outro contato da empresa está em 'Em agendamento' — sem conflito", () => {
  const conflito = encontrarConflitoUmPorEmpresa("Em agendamento", "c1", [
    { id: "c2", nome: "João Silva", status: "Conectado" },
    { id: "c3", nome: "Maria Souza", status: "Agendado" },
  ]);
  assert.equal(conflito, null);
});

test("encontrarConflitoUmPorEmpresa: status fora da lista de limite (ex.: 'Conectado') nunca gera conflito, mesmo com outro contato no mesmo status", () => {
  const conflito = encontrarConflitoUmPorEmpresa("Conectado", "c1", [
    { id: "c2", nome: "João Silva", status: "Conectado" },
  ]);
  assert.equal(conflito, null);
});

test("encontrarConflitoUmPorEmpresa: lista vazia de outros contatos nunca lança e devolve null", () => {
  assert.equal(encontrarConflitoUmPorEmpresa("Em agendamento", "c1", []), null);
});

test("encontrarConflitoUmPorEmpresa: usa o PRIMEIRO conflito encontrado na lista recebida (a ordenação real é responsabilidade de quem monta a lista)", () => {
  const conflito = encontrarConflitoUmPorEmpresa("Em agendamento", "c1", [
    { id: "c2", nome: "Ana", status: "Em agendamento" },
    { id: "c3", nome: "Bruno", status: "Em agendamento" },
  ]);
  assert.equal(conflito?.id, "c2");
});

test("STATUS_COM_LIMITE_UM_POR_EMPRESA: hoje só 'Em agendamento' — nunca a família inteira nem outros status sem pedido explícito", () => {
  assert.deepEqual([...STATUS_COM_LIMITE_UM_POR_EMPRESA], ["Em agendamento"]);
});

test("mensagemConflitoEmpresa: texto único, com o nome do conflitante e o status novo", () => {
  const msg = mensagemConflitoEmpresa(
    { id: "c2", nome: "João Silva", status: "Em agendamento" },
    "Em agendamento",
  );
  assert.equal(
    msg,
    "Já existe outro contato desta empresa em Em agendamento: João Silva. Deseja continuar mesmo assim?",
  );
});
