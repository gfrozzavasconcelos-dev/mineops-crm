// ---------------------------------------------------------------------------
// Testes dos helpers de filtro cumulativo (Rodada 8, Parte 1): múltiplas opções
// no mesmo campo combinam como OU; campos diferentes combinam como E. Estes
// helpers são a fonte única de verdade da serialização na URL, usada por
// Contatos e Empresas (contatos/index.tsx, empresas/index.tsx).
// Rodar: npx tsx --test src/lib/crm/filtros.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseListaFiltro, serializarListaFiltro, alternarValorLista } from "./filtros";

test("parseListaFiltro: undefined vira lista vazia (nenhum filtro aplicado)", () => {
  assert.deepEqual(parseListaFiltro(undefined), []);
});

test("parseListaFiltro: string vazia vira lista vazia", () => {
  assert.deepEqual(parseListaFiltro(""), []);
});

test("parseListaFiltro: valor único vira lista de 1 (compatível com filtro simples)", () => {
  assert.deepEqual(parseListaFiltro("Alta"), ["Alta"]);
});

test("parseListaFiltro: lista separada por vírgula vira array com cada opção", () => {
  assert.deepEqual(parseListaFiltro("Alta,Média"), ["Alta", "Média"]);
});

test("parseListaFiltro: remove espaços em volta de cada valor", () => {
  assert.deepEqual(parseListaFiltro("Alta, Média , Baixa"), ["Alta", "Média", "Baixa"]);
});

test("serializarListaFiltro: lista vazia vira undefined (nunca polui a URL)", () => {
  assert.equal(serializarListaFiltro([]), undefined);
});

test("serializarListaFiltro: lista com valores junta com vírgula", () => {
  assert.equal(serializarListaFiltro(["Alta", "Média"]), "Alta,Média");
});

test("parseListaFiltro + serializarListaFiltro são inversos (round-trip)", () => {
  const original = ["Operações", "Planejamento"];
  assert.deepEqual(parseListaFiltro(serializarListaFiltro(original)), original);
});

test("alternarValorLista: adiciona um valor ausente (1ª opção marcada)", () => {
  assert.deepEqual(alternarValorLista([], "Alta"), ["Alta"]);
});

test("alternarValorLista: adiciona uma 2ª opção sem remover a 1ª (cumulativo, nunca substitui)", () => {
  assert.deepEqual(alternarValorLista(["Alta"], "Média"), ["Alta", "Média"]);
});

test("alternarValorLista: remove só o valor clicado, preserva os demais", () => {
  assert.deepEqual(alternarValorLista(["Alta", "Média", "Baixa"], "Média"), ["Alta", "Baixa"]);
});

test("alternarValorLista: nunca duplica o mesmo valor", () => {
  const uma = alternarValorLista([], "Alta");
  const duas = alternarValorLista(uma, "Alta"); // clicar de novo remove
  assert.deepEqual(duas, []);
});
