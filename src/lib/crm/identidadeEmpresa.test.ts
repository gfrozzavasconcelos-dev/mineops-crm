// ---------------------------------------------------------------------------
// Testes de normalização de empresa (Seção 7 do pedido de reconstrução da
// detecção de contatos) — cobre em especial a decisão de NUNCA tratar
// "EroBrasil"/"ERO Brasil"/"Ero Brasil S.A."/"Ero Copper Brasil" como iguais
// automaticamente, só por semelhança textual.
//
// Rodar: npx tsx --test src/lib/crm/identidadeEmpresa.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizarEmpresaChaveEstrita,
  normalizarEmpresaChaveComparacao,
  resolverAliasEmpresaConfirmado,
  ALIASES_EMPRESA_CONFIRMADOS,
} from "./identidadeEmpresa";

test("normalizarEmpresaChaveEstrita: mesma regra de empresas.nome_normalizado (lower(trim(nome)))", () => {
  assert.equal(normalizarEmpresaChaveEstrita("  EroBrasil  "), "erobrasil");
  assert.equal(
    normalizarEmpresaChaveEstrita("EroBrasil"),
    normalizarEmpresaChaveEstrita("erobrasil"),
  );
});

test("EroBrasil / ERO Brasil / Ero Brasil S.A. / Ero Copper Brasil NUNCA são tratadas como a mesma empresa automaticamente (nem por chave estrita, nem por chave solta, nem por alias)", () => {
  const nomes = ["EroBrasil", "ERO Brasil", "Ero Brasil S.A.", "Ero Copper Brasil"];
  const chavesEstritas = nomes.map(normalizarEmpresaChaveEstrita);
  const unicasEstritas = new Set(chavesEstritas);
  assert.equal(
    unicasEstritas.size,
    nomes.length,
    "cada variação deveria ter uma chave estrita PRÓPRIA — nenhuma bate com outra",
  );

  // Mesmo a chave solta (mais tolerante, remove sufixo jurídico) não unifica
  // "EroBrasil" (uma palavra) com "Ero Brasil" (duas palavras) nem com
  // "Ero Copper Brasil" (nome comercial genuinamente diferente).
  assert.notEqual(
    normalizarEmpresaChaveComparacao("EroBrasil"),
    normalizarEmpresaChaveComparacao("Ero Brasil S.A."),
  );
  assert.notEqual(
    normalizarEmpresaChaveComparacao("EroBrasil"),
    normalizarEmpresaChaveComparacao("Ero Copper Brasil"),
  );

  // Sem alias confirmado cadastrado, nenhuma resolve para a mesma coisa.
  for (const n of nomes) assert.equal(resolverAliasEmpresaConfirmado(n), null);
});

test("normalizarEmpresaChaveComparacao: remove sufixo jurídico comum (Ltda./S.A./Inc./Corp.) só na chave solta", () => {
  assert.equal(
    normalizarEmpresaChaveComparacao("Ero Brasil S.A."),
    normalizarEmpresaChaveComparacao("Ero Brasil"),
  );
  assert.equal(
    normalizarEmpresaChaveComparacao("Acme Ltda."),
    normalizarEmpresaChaveComparacao("Acme"),
  );
  assert.equal(
    normalizarEmpresaChaveComparacao("Acme Corp."),
    normalizarEmpresaChaveComparacao("Acme"),
  );
});

test("ALIASES_EMPRESA_CONFIRMADOS: vazio por padrão — nenhum alias é inventado por esta tarefa", () => {
  assert.deepEqual(ALIASES_EMPRESA_CONFIRMADOS, {});
});

test("resolverAliasEmpresaConfirmado: retorna null para qualquer texto quando não há alias cadastrado", () => {
  assert.equal(resolverAliasEmpresaConfirmado("Qualquer Empresa"), null);
  assert.equal(resolverAliasEmpresaConfirmado(""), null);
  assert.equal(resolverAliasEmpresaConfirmado(null), null);
});
