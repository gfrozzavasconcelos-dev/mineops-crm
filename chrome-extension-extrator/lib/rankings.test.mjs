import { test } from "node:test";
import assert from "node:assert/strict";
import { gerarRankings } from "./rankings.js";

function c(over = {}) {
  return {
    linkedinSlug: "x",
    linkedin: "https://www.linkedin.com/in/x",
    pontuacao: 50,
    prioridade: "Prioridade C",
    areaPrincipal: "Operações",
    ...over,
  };
}

test("gera Top 30 geral ordenado por pontuação desc", () => {
  const base = [
    c({ linkedinSlug: "a", pontuacao: 40 }),
    c({ linkedinSlug: "b", pontuacao: 90 }),
    c({ linkedinSlug: "c", pontuacao: 60 }),
  ];
  const { top30Geral } = gerarRankings(base);
  assert.deepEqual(
    top30Geral.map((x) => x.linkedinSlug),
    ["b", "c", "a"],
  );
});

test("Top 30 geral corta em 30, mesmo com mais registros abordáveis", () => {
  const base = Array.from({ length: 40 }, (_, i) => c({ linkedinSlug: `p${i}`, pontuacao: i }));
  assert.equal(gerarRankings(base).top30Geral.length, 30);
});

test("descartados nunca entram em nenhum ranking", () => {
  const base = [
    c({ linkedinSlug: "a", prioridade: "Descartado", pontuacao: 100 }),
    c({ linkedinSlug: "b", pontuacao: 50 }),
  ];
  const { top30Geral } = gerarRankings(base);
  assert.deepEqual(
    top30Geral.map((x) => x.linkedinSlug),
    ["b"],
  );
});

test("gera Top 10 por área, cada um restrito à sua área", () => {
  const base = [
    c({ linkedinSlug: "op1", areaPrincipal: "Operações", pontuacao: 80 }),
    c({ linkedinSlug: "pl1", areaPrincipal: "Planejamento", pontuacao: 70 }),
    c({ linkedinSlug: "mc1", areaPrincipal: "Manutenção e Confiabilidade", pontuacao: 60 }),
  ];
  const r = gerarRankings(base);
  assert.deepEqual(
    r.top10Operacoes.map((x) => x.linkedinSlug),
    ["op1"],
  );
  assert.deepEqual(
    r.top10Planejamento.map((x) => x.linkedinSlug),
    ["pl1"],
  );
  assert.deepEqual(
    r.top10ManutencaoConfiabilidade.map((x) => x.linkedinSlug),
    ["mc1"],
  );
  assert.deepEqual(r.top10LogisticaFerroviaPortos, []);
});

test("a mesma pessoa pode aparecer em rankings diferentes (geral + área)", () => {
  const base = [c({ linkedinSlug: "a", areaPrincipal: "Operações", pontuacao: 90 })];
  const r = gerarRankings(base);
  assert.equal(r.top30Geral.length, 1);
  assert.equal(r.top10Operacoes.length, 1);
  assert.equal(r.top30Geral[0].linkedinSlug, r.top10Operacoes[0].linkedinSlug);
});

test("nunca duplica a mesma pessoa dentro do mesmo ranking", () => {
  const base = [c({ linkedinSlug: "a", pontuacao: 90 }), c({ linkedinSlug: "a", pontuacao: 90 })];
  assert.equal(gerarRankings(base).top30Geral.length, 1);
});

test("entrada vazia ou inválida nunca lança", () => {
  const r1 = gerarRankings([]);
  assert.deepEqual(r1.top30Geral, []);
  const r2 = gerarRankings(null);
  assert.deepEqual(r2.top30Geral, []);
});
