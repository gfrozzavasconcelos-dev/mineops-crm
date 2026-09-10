// ---------------------------------------------------------------------------
// Testes de coletarLinkedinsUnicos/dividirEmLotes ("Abrir LinkedIns" — Seções
// 11-15 do pedido). Lógica pura, sem DOM/window — window.open real fica só no
// componente (AbrirLinkedinsButton), nunca aqui.
//
// Rodar: npx tsx --test src/lib/crm/linkedinBatch.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { coletarLinkedinsUnicos, dividirEmLotes, TAMANHO_LOTE_LINKEDIN } from "./linkedinBatch";

test("coletarLinkedinsUnicos: ignora contatos sem LinkedIn (null/vazio/inválido)", () => {
  const r = coletarLinkedinsUnicos([
    { id: "1", nome: "A", linkedin: null },
    { id: "2", nome: "B", linkedin: "" },
    { id: "3", nome: "C", linkedin: "não é uma url" },
    { id: "4", nome: "D", linkedin: "https://www.linkedin.com/in/fulano" },
  ]);
  assert.equal(r.validos.length, 1);
  assert.equal(r.validos[0].id, "4");
  assert.equal(r.semLinkedin, 3);
  assert.equal(r.duplicadosRemovidos, 0);
});

test("coletarLinkedinsUnicos: remove duplicados (mesma URL, inclusive caixa diferente)", () => {
  const r = coletarLinkedinsUnicos([
    { id: "1", nome: "A", linkedin: "https://www.linkedin.com/in/fulano" },
    { id: "2", nome: "B", linkedin: "https://www.linkedin.com/in/fulano" },
    { id: "3", nome: "C", linkedin: "https://www.linkedin.com/in/FULANO" },
    { id: "4", nome: "D", linkedin: "https://www.linkedin.com/in/outra-pessoa" },
  ]);
  assert.equal(r.validos.length, 2);
  assert.deepEqual(
    r.validos.map((v) => v.id),
    ["1", "4"],
  );
  assert.equal(r.duplicadosRemovidos, 2);
});

test("coletarLinkedinsUnicos: normaliza (sem protocolo salvo vira href https:// válido)", () => {
  const r = coletarLinkedinsUnicos([{ id: "1", nome: "A", linkedin: "linkedin.com/in/fulano" }]);
  assert.equal(r.validos.length, 1);
  assert.match(r.validos[0].href, /^https:\/\//);
});

test("coletarLinkedinsUnicos: conjunto vazio -> tudo zerado, nenhum erro", () => {
  const r = coletarLinkedinsUnicos([]);
  assert.deepEqual(r, { validos: [], semLinkedin: 0, duplicadosRemovidos: 0 });
});

test("dividirEmLotes: tamanho padrão é 10", () => {
  assert.equal(TAMANHO_LOTE_LINKEDIN, 10);
});

test("dividirEmLotes: 47 itens -> 5 lotes (10,10,10,10,7)", () => {
  const itens = Array.from({ length: 47 }, (_, i) => i);
  const lotes = dividirEmLotes(itens);
  assert.equal(lotes.length, 5);
  assert.deepEqual(
    lotes.map((l) => l.length),
    [10, 10, 10, 10, 7],
  );
});

test("dividirEmLotes: menos itens que o tamanho do lote -> 1 lote só", () => {
  const lotes = dividirEmLotes([1, 2, 3]);
  assert.equal(lotes.length, 1);
  assert.deepEqual(lotes[0], [1, 2, 3]);
});

test("dividirEmLotes: lista vazia -> nenhum lote", () => {
  assert.deepEqual(dividirEmLotes([]), []);
});

test("dividirEmLotes: 500 itens sintéticos -> 50 lotes de 10, sem perder nenhum item", () => {
  const itens = Array.from({ length: 500 }, (_, i) => `id-${i}`);
  const lotes = dividirEmLotes(itens);
  assert.equal(lotes.length, 50);
  assert.equal(lotes.flat().length, 500);
  assert.deepEqual(lotes.flat(), itens);
});
