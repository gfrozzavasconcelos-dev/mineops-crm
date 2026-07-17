// ---------------------------------------------------------------------------
// Testes de invalidarCacheContatos() — conjunto único de invalidação usado
// por edição inline, importação geral e importação por empresa (antes cada
// fluxo invalidava um subconjunto diferente e divergente de query keys).
// Usa um QueryClient real (@tanstack/react-query não depende de DOM/React
// para isso), sem rede — só verifica quais queries ficam marcadas como
// invalidadas (isInvalidated) depois da chamada.
//
// Rodar: npx tsx --test src/lib/crm/cacheKeys.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { invalidarCacheContatos } from "./cacheKeys";

const CHAVES_ESPERADAS: readonly (readonly unknown[])[] = [
  ["contatos"],
  ["contatos-dedicado"],
  ["contatos-sem-empresa-count"],
  ["contatos-atividade-vencida-count"],
  ["dashboard", "contatos"],
  ["atividades", "contatos"],
  ["alta-prioridade"],
  ["contatos-min-nome"],
];

function popularQueries(qc: QueryClient, chaves: readonly (readonly unknown[])[]) {
  for (const chave of chaves) {
    qc.setQueryData(chave as unknown[], { fake: true });
  }
}

test("invalidarCacheContatos: invalida todas as 8 query keys do conjunto (nenhuma esquecida)", () => {
  const qc = new QueryClient();
  popularQueries(qc, CHAVES_ESPERADAS);
  invalidarCacheContatos(qc);
  for (const chave of CHAVES_ESPERADAS) {
    const estado = qc.getQueryState(chave as unknown[]);
    assert.equal(estado?.isInvalidated, true, `esperava ${JSON.stringify(chave)} invalidada`);
  }
});

test("invalidarCacheContatos: nunca invalida uma query fora do conjunto (nunca é uma invalidação global)", () => {
  const qc = new QueryClient();
  popularQueries(qc, CHAVES_ESPERADAS);
  qc.setQueryData(["negocio-contatos", "n1"], { fake: true });
  qc.setQueryData(["empresas-min"], { fake: true });
  invalidarCacheContatos(qc);
  assert.equal(qc.getQueryState(["negocio-contatos", "n1"])?.isInvalidated, false);
  assert.equal(qc.getQueryState(["empresas-min"])?.isInvalidated, false);
});
