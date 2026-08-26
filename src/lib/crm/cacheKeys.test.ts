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
  ["dashboard", "contatos"],
  // Chave própria do Dashboard (src/routes/index.tsx) desde a agregação
  // server-side de 2026-08-26 — ver comentário em cacheKeys.ts.
  ["dashboard", "contatos-status"],
  ["atividades", "contatos"],
  ["alta-prioridade"],
  ["contatos-min-nome"],
  // Achado da auditoria de 2026-08-13: faltavam aqui — editar/importar contato
  // deixava "Indicadores Comerciais" (Visão geral e Evolução comercial) com
  // número desatualizado até o staleTime expirar sozinho.
  ["indicadores-contatos"],
  ["indicadores-historico"],
  // Achado desta auditoria: mesma lacuna, nunca estendida a estas telas
  // (/convites-enviados, /prospeccao-convites, /prospeccao-aceites,
  // /estagio-funil, /perdidos), que leem as mesmas tabelas por outra key.
  ["historico-etapa-contatos"],
  ["historico-etapa-historico"],
  ["perdidos"],
  ["perdidos-data-perda"],
  ["contatos-nao-abordados-por-empresa"],
];

function popularQueries(qc: QueryClient, chaves: readonly (readonly unknown[])[]) {
  for (const chave of chaves) {
    qc.setQueryData(chave as unknown[], { fake: true });
  }
}

test("invalidarCacheContatos: invalida todas as 15 query keys do conjunto (nenhuma esquecida)", () => {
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
  // Near-miss deliberado: as OUTRAS 2 chaves de Indicadores Comerciais
  // (oportunidades/negócios) não dependem da tabela contatos — não podem
  // virar invalidação por acidente só por soarem parecidas com as 2 novas.
  qc.setQueryData(["indicadores-oportunidades"], { fake: true });
  qc.setQueryData(["indicadores-negocios"], { fake: true });
  invalidarCacheContatos(qc);
  assert.equal(qc.getQueryState(["negocio-contatos", "n1"])?.isInvalidated, false);
  assert.equal(qc.getQueryState(["empresas-min"])?.isInvalidated, false);
  assert.equal(qc.getQueryState(["indicadores-oportunidades"])?.isInvalidated, false);
  assert.equal(qc.getQueryState(["indicadores-negocios"])?.isInvalidated, false);
});
