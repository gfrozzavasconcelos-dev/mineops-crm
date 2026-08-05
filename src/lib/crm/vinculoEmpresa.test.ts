// ---------------------------------------------------------------------------
// Testes do vínculo inteligente de empresa — ver src/lib/crm/vinculoEmpresa.ts.
//
// A regra central sob teste: NUNCA vincular sozinho fora da correspondência
// exata, e NUNCA deixar criar empresa nova quando há candidato plausível.
//
// Rodar: npx tsx --test src/lib/crm/vinculoEmpresa.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { avaliarVinculoEmpresa, type EmpresaCandidataMin } from "./vinculoEmpresa";

const BASE: EmpresaCandidataMin[] = [
  { id: "e1", nome: "Ero Brasil" },
  { id: "e2", nome: "Norac Foods" },
  { id: "e3", nome: "Companhia Brasileira de Metalurgia e Mineração" },
  { id: "e4", nome: "MINAX Construções e Mineração" },
];

test("nome idêntico vincula sozinho", () => {
  const r = avaliarVinculoEmpresa("Ero Brasil", BASE);
  assert.equal(r.confianca, "confirmada");
  assert.equal(r.empresaId, "e1");
  assert.equal(r.exigeRevisao, false);
});

test("mesma grafia com sufixo jurídico e acento é reconhecida, mas exige revisão", () => {
  const r = avaliarVinculoEmpresa("ERO BRASIL LTDA.", BASE);
  assert.notEqual(r.confianca, "nao_encontrada");
  assert.equal(r.candidatos[0].empresaId, "e1");
  // Não vincula sozinho: só a chave ESTRITA idêntica faz isso.
  assert.equal(r.empresaId, null);
  assert.equal(r.exigeRevisao, true);
  assert.match(r.candidatos[0].evidencias.join(" "), /sufixo jurídico/);
});

test("sigla corresponde ao nome por extenso", () => {
  const r = avaliarVinculoEmpresa("CBMM", BASE);
  assert.equal(r.candidatos[0].empresaId, "e3");
  assert.match(r.candidatos[0].evidencias.join(" "), /sigla|extenso/i);
  assert.equal(r.empresaId, null, "sigla nunca vincula sozinha");
});

test("erro de digitação em nome de uma palavra vira sugestão, não vínculo", () => {
  const r = avaliarVinculoEmpresa("Norac Food", BASE);
  assert.equal(r.candidatos[0].empresaId, "e2");
  assert.equal(r.empresaId, null);
  assert.equal(r.exigeRevisao, true);
});

test("subsidiária/unidade é sinal FRACO — nunca vínculo automático", () => {
  const r = avaliarVinculoEmpresa("Ero Brasil Mineração Unidade Norte", BASE);
  assert.equal(r.empresaId, null);
  assert.equal(r.exigeRevisao, true);
});

test("empresa realmente nova não gera candidato nem exige revisão", () => {
  const r = avaliarVinculoEmpresa("Petrolina Logística Portuária", BASE);
  assert.equal(r.confianca, "nao_encontrada");
  assert.equal(r.candidatos.length, 0);
  assert.equal(r.exigeRevisao, false, "criar empresa nova aqui é seguro");
});

test("dois cadastros com o mesmo nome = ambígua, nunca escolhe um", () => {
  const dup = [...BASE, { id: "e9", nome: "Ero Brasil" }];
  const r = avaliarVinculoEmpresa("Ero Brasil", dup);
  assert.equal(r.confianca, "ambigua");
  assert.equal(r.empresaId, null);
  assert.equal(r.candidatos.length, 2);
  assert.equal(r.exigeRevisao, true);
});

test("empate técnico entre candidatos distintos é ambíguo", () => {
  const base = [
    { id: "a", nome: "Mineração Alfa Norte" },
    { id: "b", nome: "Mineração Alfa Sul" },
  ];
  const r = avaliarVinculoEmpresa("Mineração Alfa", base);
  assert.equal(r.confianca, "ambigua");
  assert.equal(r.empresaId, null);
});

test("domínio corporativo reforça, mas continua sem vincular sozinho", () => {
  const r = avaliarVinculoEmpresa("Norac", BASE, { dominio: "noracfoods.com.br" });
  assert.equal(r.candidatos[0].empresaId, "e2");
  assert.equal(r.empresaId, null);
});

test("toda sugestão traz evidência legível para a tela", () => {
  for (const nome of ["ERO BRASIL LTDA.", "CBMM", "Norac Food"]) {
    const r = avaliarVinculoEmpresa(nome, BASE);
    assert.ok(r.candidatos.length > 0, nome);
    for (const c of r.candidatos) {
      assert.ok(c.evidencias.length > 0, `candidato sem evidência para "${nome}"`);
      assert.ok(c.score > 0 && c.score <= 1);
    }
  }
});

test("entrada vazia nunca sugere nada", () => {
  for (const v of [null, undefined, "", "   "]) {
    const r = avaliarVinculoEmpresa(v, BASE);
    assert.equal(r.confianca, "nao_encontrada");
    assert.equal(r.candidatos.length, 0);
  }
});
