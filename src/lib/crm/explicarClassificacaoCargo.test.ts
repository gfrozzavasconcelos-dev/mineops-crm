// ---------------------------------------------------------------------------
// Testes da explicação da classificação de cargo — ver
// src/lib/crm/explicarClassificacaoCargo.ts.
//
// A regra mais importante sob teste: o preview NUNCA pode afirmar que uma área
// adicional foi salva. `contatos.area` é singular.
//
// Rodar: npx tsx --test src/lib/crm/explicarClassificacaoCargo.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { explicarClassificacaoCargo, resumirClassificacaoLote } from "./explicarClassificacaoCargo";

test("cargo com duas áreas mostra as duas E diz qual NÃO será salva", () => {
  const r = explicarClassificacaoCargo("Gerente de Planejamento e Projetos");
  assert.ok(r.areasInferidas.length >= 2, "deveria reconhecer mais de uma área");
  assert.ok(r.areasInferidas.includes("Planejamento"));
  assert.ok(r.areasInferidas.includes("Projetos"));
  // A honestidade do preview depende disto:
  assert.ok(r.areasNaoPersistidas.length >= 1, "precisa listar o que não é salvo");
  assert.ok(!r.areasNaoPersistidas.includes(r.areaPrincipal), "a principal É salva");
});

test("cargo de uma área só não tem área não persistida", () => {
  const r = explicarClassificacaoCargo("Gerente de Manutenção");
  assert.equal(r.areaPrincipal, "Operações");
  assert.equal(r.areasNaoPersistidas.length, 0);
});

test("cargo sem indício algum é reportado, não chutado", () => {
  const r = explicarClassificacaoCargo("Chef de Cozinha");
  assert.equal(r.semIndicio, true);
  assert.equal(r.areaPrincipal, "Outro");
  assert.equal(r.confianca, 0);
  assert.equal(r.termos.length, 0);
});

test("os termos que sustentaram a decisão vêm junto (justificativa legível)", () => {
  const r = explicarClassificacaoCargo("Coordenador de Melhoria Contínua");
  assert.ok(r.termos.length > 0, "sem termo não há como justificar");
  assert.equal(r.origem, "cargo");
  assert.ok(r.confianca > 0);
});

test("senioridade é inferida do cargo e respeita a informada", () => {
  assert.equal(explicarClassificacaoCargo("Gerente de Operações").senioridade, "Gerente");
  assert.equal(explicarClassificacaoCargo("Analista de PCP").senioridade, "Analista");
  assert.equal(explicarClassificacaoCargo("COO").senioridade, "C-Level");
  // Valor informado explicitamente vence a inferência.
  assert.equal(
    explicarClassificacaoCargo("Gerente de Operações", { senioridadeInformada: "Diretor" })
      .senioridade,
    "Diretor",
  );
});

test("senioridade não sai de palavra isolada contra o contexto", () => {
  // "Diretor Técnico" é Diretor, não Técnico.
  assert.equal(explicarClassificacaoCargo("Diretor Técnico").senioridade, "Diretor");
  // "Vice President" é VP, nunca C-Level por conter "president".
  assert.equal(explicarClassificacaoCargo("Vice President of Operations").senioridade, "VP");
});

test("multilíngue: inglês e espanhol classificam igual ao português", () => {
  const casos: [string, string][] = [
    ["Operations Manager", "Operações"],
    ["Gerente de Operaciones", "Operações"],
    ["Maintenance Manager", "Operações"],
    ["Process Engineer", "Engenharia"],
    ["Supply Chain Director", "Operações"],
    ["Continuous Improvement Manager", "Melhoria Contínua/Excelência Operacional"],
  ];
  for (const [cargo, esperado] of casos) {
    assert.equal(explicarClassificacaoCargo(cargo).areaPrincipal, esperado, cargo);
  }
});

test("área manual existente é reportada, nunca sobrescrita em silêncio", () => {
  const r = explicarClassificacaoCargo("Gerente de Manutenção", {
    areaManualExistente: "Projetos",
  });
  assert.equal(r.areaManualExistente, "Projetos");
  // A inferência continua sendo mostrada — quem decide é a tela.
  assert.equal(r.areaPrincipal, "Operações");
});

test("cargo vazio não quebra e não inventa área", () => {
  for (const v of ["", "   ", null, undefined]) {
    const r = explicarClassificacaoCargo(v);
    assert.equal(r.areaPrincipal, "Outro");
    assert.equal(r.semIndicio, true);
  }
});

test("resumo do lote conta sem dupla contagem", () => {
  const itens = [
    explicarClassificacaoCargo("Gerente de Planejamento e Projetos"),
    explicarClassificacaoCargo("Gerente de Manutenção"),
    explicarClassificacaoCargo("Chef de Cozinha"),
  ];
  const r = resumirClassificacaoLote(itens);
  assert.equal(r.total, 3);
  assert.equal(r.semIndicio, 1);
  assert.ok(r.comAreasNaoPersistidas >= 1);
  // Soma das áreas principais == total: cada contato tem UMA principal.
  const soma = Object.values(r.porAreaPrincipal).reduce((a, b) => a + b, 0);
  assert.equal(soma, 3, "porAreaPrincipal não pode contar o mesmo contato duas vezes");
});

test("determinístico: mesma entrada, mesmo resultado", () => {
  const a = explicarClassificacaoCargo("Coordenador de Logística e Planejamento");
  const b = explicarClassificacaoCargo("Coordenador de Logística e Planejamento");
  assert.deepEqual(a.areasInferidas, b.areasInferidas);
  assert.equal(a.confianca, b.confianca);
  assert.equal(a.senioridade, b.senioridade);
});
