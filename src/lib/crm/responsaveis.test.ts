// ---------------------------------------------------------------------------
// Testes de `resolverResponsavelPorPrimeiroNome` — ver src/lib/crm/responsaveis.ts.
// Rodar: npx tsx --test src/lib/crm/responsaveis.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolverResponsavelPorPrimeiroNome,
  RESPONSAVEL_PADRAO_IMPORTACAO_NOME,
} from "./responsaveis";

test("resolverResponsavelPorPrimeiroNome: casa exatamente 1 candidato por primeiro nome", () => {
  const responsaveis = [
    { id: "r1", nome: "Guilherme Vasconcelos" },
    { id: "r2", nome: "Ana Souza" },
  ];
  const r = resolverResponsavelPorPrimeiroNome(responsaveis, "Guilherme");
  assert.equal(r?.id, "r1");
});

test("resolverResponsavelPorPrimeiroNome: case/acento-insensível", () => {
  const responsaveis = [{ id: "r1", nome: "guilhermé vasconcelos" }];
  const r = resolverResponsavelPorPrimeiroNome(responsaveis, "GUILHERME");
  assert.equal(r?.id, "r1");
});

test("resolverResponsavelPorPrimeiroNome: nunca casa sobrenome — só a PRIMEIRA palavra do nome", () => {
  const responsaveis = [{ id: "r1", nome: "Ana Guilherme" }];
  const r = resolverResponsavelPorPrimeiroNome(responsaveis, "Guilherme");
  assert.equal(r, null, "'Guilherme' aparece como sobrenome, nunca deveria casar");
});

test("resolverResponsavelPorPrimeiroNome: zero candidatos devolve null, nunca inventa", () => {
  const responsaveis = [{ id: "r1", nome: "Ana Souza" }];
  assert.equal(resolverResponsavelPorPrimeiroNome(responsaveis, "Guilherme"), null);
});

test("resolverResponsavelPorPrimeiroNome: 2+ candidatos devolve null — nunca escolhe sozinho entre ambíguos", () => {
  const responsaveis = [
    { id: "r1", nome: "Guilherme Silva" },
    { id: "r2", nome: "Guilherme Santos" },
  ];
  assert.equal(resolverResponsavelPorPrimeiroNome(responsaveis, "Guilherme"), null);
});

test("resolverResponsavelPorPrimeiroNome: lista vazia devolve null", () => {
  assert.equal(resolverResponsavelPorPrimeiroNome([], "Guilherme"), null);
});

test("RESPONSAVEL_PADRAO_IMPORTACAO_NOME é 'Guilherme'", () => {
  assert.equal(RESPONSAVEL_PADRAO_IMPORTACAO_NOME, "Guilherme");
});
