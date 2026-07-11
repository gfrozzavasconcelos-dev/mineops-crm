// ---------------------------------------------------------------------------
// Testes de normalização de etapa e do sanitizador de payload de Oportunidades.
// removerFlagClienteOportunidade é regressão de um bug reproduzido ao vivo
// (Rodada 8, Parte 5): editar uma oportunidade legada (etapa fora de ETAPAS_FUNIL,
// decorada com `etapaFoiNormalizada` só para exibição) e salvar reenviava essa
// chave no payload de update; o PostgREST rejeitava com "Could not find the
// 'etapaFoiNormalizada' column... in the schema cache" — mesmo padrão do bug
// `_concluida` de tarefas.tsx.
//
// Rodar: npx tsx --test src/lib/crm/oportunidades.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarEtapaOportunidade, isEtapaOficial, removerFlagClienteOportunidade } from "./oportunidades";

test("normalizarEtapaOportunidade resolve alias legado 'Lead identificado' para etapa oficial", () => {
  assert.equal(normalizarEtapaOportunidade("Lead identificado"), "Interesse confirmado");
});

test("normalizarEtapaOportunidade mantém etapa já oficial intacta", () => {
  assert.equal(normalizarEtapaOportunidade("Proposta enviada"), "Proposta enviada");
});

test("normalizarEtapaOportunidade nunca lança e cai no fallback para valor vazio/desconhecido", () => {
  assert.equal(normalizarEtapaOportunidade(null), "Interesse confirmado");
  assert.equal(normalizarEtapaOportunidade("valor nunca visto"), "Interesse confirmado");
});

test("isEtapaOficial aceita só valores da lista oficial", () => {
  assert.equal(isEtapaOficial("Proposta enviada"), true);
  assert.equal(isEtapaOficial("Lead identificado"), false);
});

test("removerFlagClienteOportunidade remove etapaFoiNormalizada sem afetar os demais campos", () => {
  const decorada = { id: "1", nome: "SIMUL8 - X", etapa: "Interesse confirmado", etapaFoiNormalizada: true };
  const limpa = removerFlagClienteOportunidade(decorada);
  assert.deepEqual(limpa, { id: "1", nome: "SIMUL8 - X", etapa: "Interesse confirmado" });
  assert.ok(!("etapaFoiNormalizada" in limpa));
});

test("removerFlagClienteOportunidade não lança e devolve objeto igual quando não há decoração", () => {
  const semDecoracao = { id: "1", nome: "SIMUL8 - X", etapa: "Ganho" };
  assert.deepEqual(removerFlagClienteOportunidade(semDecoracao), semDecoracao);
});
