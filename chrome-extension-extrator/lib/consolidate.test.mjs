import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarLinkedinSlug, consolidarResultados } from "./consolidate.js";

function item(over = {}) {
  return {
    nome: "Fulano de Tal",
    cargo: "Gerente de Operações",
    linkedin: "https://www.linkedin.com/in/fulano-de-tal",
    empresaSlug: "acme-corp",
    empresaNome: "Acme Corp",
    empresaLinkedin: "https://www.linkedin.com/company/acme-corp/",
    palavraChaveOrigem: "melhoria contínua",
    ordemPalavraChave: 0,
    extraidoEm: "2026-07-14T00:00:00.000Z",
    ...over,
  };
}

test("normalizarLinkedinSlug extrai o slug em minúsculas", () => {
  assert.equal(
    normalizarLinkedinSlug("https://www.linkedin.com/in/Fulano-De-Tal?x=1"),
    "fulano-de-tal",
  );
});

test("normalizarLinkedinSlug devolve null para link sem /in/", () => {
  assert.equal(normalizarLinkedinSlug("https://www.linkedin.com/company/acme"), null);
  assert.equal(normalizarLinkedinSlug(null), null);
});

test("mescla a mesma pessoa encontrada por várias palavras-chave em 1 único registro", () => {
  const { consolidados, totalUnicos } = consolidarResultados([
    item({ palavraChaveOrigem: "melhoria contínua" }),
    item({ palavraChaveOrigem: "planejamento operacional" }),
  ]);
  assert.equal(totalUnicos, 1);
  assert.equal(consolidados[0].nome, "Fulano de Tal");
});

test("acumula palavrasChaveEncontradas sem duplicar", () => {
  const { consolidados } = consolidarResultados([
    item({ palavraChaveOrigem: "melhoria contínua" }),
    item({ palavraChaveOrigem: "planejamento operacional" }),
    item({ palavraChaveOrigem: "melhoria contínua" }), // repetida
  ]);
  assert.deepEqual(consolidados[0].palavrasChaveEncontradas, [
    "melhoria contínua",
    "planejamento operacional",
  ]);
});

test("Nível 3 — mesmo LinkedIn em empresas diferentes: NUNCA decide sozinho, marca possivelVinculoMultiplo e preserva as duas empresas", () => {
  const { consolidados } = consolidarResultados([
    item({ empresaSlug: "acme-corp", empresaNome: "Acme Corp" }),
    item({ empresaSlug: "beta-ltda", empresaNome: "Beta Ltda" }),
  ]);
  assert.equal(consolidados.length, 1);
  assert.equal(consolidados[0].possivelVinculoMultiplo, true);
  assert.deepEqual(
    consolidados[0].empresasEncontradas.map((e) => e.empresaSlug),
    ["acme-corp", "beta-ltda"],
  );
});

test("mesma empresa não marca vínculo múltiplo", () => {
  const { consolidados } = consolidarResultados([item(), item({ palavraChaveOrigem: "outra" })]);
  assert.equal(consolidados[0].possivelVinculoMultiplo, false);
  assert.equal(consolidados[0].empresasEncontradas.length, 1);
});

test("Nível 4 — nome repetido com LinkedIns diferentes: sinaliza possivelDuplicidade nos dois, nunca remove nenhum", () => {
  const { consolidados, totalUnicos } = consolidarResultados([
    item({ linkedin: "https://www.linkedin.com/in/fulano-de-tal" }),
    item({ linkedin: "https://www.linkedin.com/in/fulano-de-tal-2" }),
  ]);
  assert.equal(totalUnicos, 2, "nunca remove por nome igual — são LinkedIns diferentes");
  assert.equal(consolidados[0].possivelDuplicidade, true);
  assert.equal(consolidados[1].possivelDuplicidade, true);
});

test("nomes diferentes nunca são marcados como possivelDuplicidade", () => {
  const { consolidados } = consolidarResultados([
    item({ nome: "Fulano de Tal", linkedin: "https://www.linkedin.com/in/fulano" }),
    item({ nome: "Outra Pessoa", linkedin: "https://www.linkedin.com/in/outra" }),
  ]);
  assert.equal(consolidados[0].possivelDuplicidade, false);
  assert.equal(consolidados[1].possivelDuplicidade, false);
});

test("item sem link reconhecível vai para invalidos, nunca lança", () => {
  const { consolidados, invalidos } = consolidarResultados([
    item({ linkedin: "" }),
    item({ linkedin: null }),
  ]);
  assert.equal(consolidados.length, 0);
  assert.equal(invalidos.length, 2);
});

test("nome/cargo '—' de uma pesquisa não apaga um nome/cargo já capturado por outra", () => {
  const { consolidados } = consolidarResultados([
    item({ palavraChaveOrigem: "a" }),
    item({ palavraChaveOrigem: "b", nome: "—", cargo: "—" }),
  ]);
  assert.equal(consolidados[0].nome, "Fulano de Tal");
  assert.equal(consolidados[0].cargoOriginal, "Gerente de Operações");
});

test("entrada vazia ou não-array nunca lança", () => {
  assert.equal(consolidarResultados([]).totalUnicos, 0);
  assert.equal(consolidarResultados(null).totalUnicos, 0);
  assert.equal(consolidarResultados(undefined).totalUnicos, 0);
});
