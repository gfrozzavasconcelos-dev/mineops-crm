import { test } from "node:test";
import assert from "node:assert/strict";
import { processarPalavrasChave, totalCombinacoes } from "./keywords.js";

test("interpreta uma palavra-chave por linha", () => {
  const r = processarPalavrasChave("melhoria contínua\nplanejamento operacional\nmanutenção");
  assert.deepEqual(r.validas, ["melhoria contínua", "planejamento operacional", "manutenção"]);
});

test("interpreta múltiplos separadores (vírgula e ponto e vírgula) misturados com linhas", () => {
  const r = processarPalavrasChave(
    "melhoria contínua, planejamento operacional; manutenção\nconfiabilidade",
  );
  assert.deepEqual(r.validas, [
    "melhoria contínua",
    "planejamento operacional",
    "manutenção",
    "confiabilidade",
  ]);
});

test("remove entradas vazias", () => {
  const r = processarPalavrasChave("melhoria contínua\n\n,  ,\nmanutenção");
  assert.deepEqual(r.validas, ["melhoria contínua", "manutenção"]);
});

test("normaliza espaços internos e nas bordas sem remover acentos", () => {
  const r = processarPalavrasChave("  planejamento    operacional  \nmanutenção   preditiva");
  assert.deepEqual(r.validas, ["planejamento operacional", "manutenção preditiva"]);
});

test("deduplica preservando a ordem e a capitalização da primeira aparição", () => {
  const r = processarPalavrasChave("Manutenção\nmanutenção\nMANUTENÇÃO\nConfiabilidade");
  assert.deepEqual(r.validas, ["Manutenção", "Confiabilidade"]);
  assert.equal(r.total, 2);
});

test("mantém acentos e caracteres de português, espanhol e inglês", () => {
  const r = processarPalavrasChave(
    "melhoria contínua\nplanificación operativa\nreliability engineering",
  );
  assert.deepEqual(r.validas, [
    "melhoria contínua",
    "planificación operativa",
    "reliability engineering",
  ]);
});

test("expõe a ordem de execução com índice", () => {
  const r = processarPalavrasChave("a\nb\nc");
  assert.deepEqual(r.ordem, [
    { palavraChave: "a", ordem: 0 },
    { palavraChave: "b", ordem: 1 },
    { palavraChave: "c", ordem: 2 },
  ]);
});

test("entrada vazia ou não-string nunca lança", () => {
  assert.equal(processarPalavrasChave("").total, 0);
  assert.equal(processarPalavrasChave(null).total, 0);
  assert.equal(processarPalavrasChave(undefined).total, 0);
});

test("totalCombinacoes multiplica empresas x palavras-chave", () => {
  assert.equal(totalCombinacoes(2, 3), 6);
  assert.equal(totalCombinacoes(0, 3), 0);
  assert.equal(totalCombinacoes(5, 0), 0);
});

test("totalCombinacoes nunca lança com entrada inválida", () => {
  assert.equal(totalCombinacoes(NaN, 3), 0);
  assert.equal(totalCombinacoes(-2, 3), 0);
});
