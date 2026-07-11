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
import {
  normalizarEtapaOportunidade, isEtapaOficial, removerFlagClienteOportunidade,
  agruparOportunidadesPorEtapa, calcularTotaisPipeline,
} from "./oportunidades";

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

// ---------------------------------------------------------------------------
// agruparOportunidadesPorEtapa / calcularTotaisPipeline — extraídas do Kanban
// de /oportunidades (achado de performance: o cálculo por coluna rodava sem
// memoização a cada render, inclusive durante o drag-and-drop). Testes de
// regressão: a lógica pura precisa produzir exatamente os mesmos números que
// o Kanban exibia antes da extração.
// ---------------------------------------------------------------------------

test("agruparOportunidadesPorEtapa agrupa cada oportunidade na sua etapa, preservando a ordem de entrada", () => {
  const ops = [
    { id: "1", etapa: "Proposta enviada", valor_estimado: 100 },
    { id: "2", etapa: "Ganho", valor_estimado: 200 },
    { id: "3", etapa: "Proposta enviada", valor_estimado: 50 },
  ];
  const mapa = agruparOportunidadesPorEtapa(ops);
  assert.deepEqual(mapa.get("Proposta enviada")?.map((o) => o.id), ["1", "3"]);
  assert.deepEqual(mapa.get("Ganho")?.map((o) => o.id), ["2"]);
  assert.equal(mapa.get("Negociação"), undefined);
});

test("agruparOportunidadesPorEtapa com lista vazia devolve mapa vazio (coluna 'Sem oportunidades' no Kanban)", () => {
  assert.equal(agruparOportunidadesPorEtapa([]).size, 0);
});

test("agruparOportunidadesPorEtapa nunca perde nem duplica oportunidades — soma das colunas = total de entrada", () => {
  const ops = Array.from({ length: 20 }, (_, i) => ({
    id: String(i), etapa: i % 3 === 0 ? "Ganho" : i % 3 === 1 ? "Perdido" : "Negociação", valor_estimado: i,
  }));
  const mapa = agruparOportunidadesPorEtapa(ops);
  const totalAgrupado = [...mapa.values()].reduce((s, lista) => s + lista.length, 0);
  assert.equal(totalAgrupado, ops.length);
});

test("calcularTotaisPipeline: pipeline soma tudo exceto Ganho/Perdido; ganho soma só a etapa Ganho", () => {
  const ops = [
    { etapa: "Interesse confirmado", valor_estimado: 100 },
    { etapa: "Negociação", valor_estimado: 200 },
    { etapa: "Ganho", valor_estimado: 300 },
    { etapa: "Perdido", valor_estimado: 400 },
  ];
  assert.deepEqual(calcularTotaisPipeline(ops), { totalPipeline: 300, ganho: 300 });
});

test("calcularTotaisPipeline trata valor_estimado nulo como 0, nunca gera NaN", () => {
  const ops = [{ etapa: "Interesse confirmado", valor_estimado: null }, { etapa: "Ganho", valor_estimado: null }];
  const totais = calcularTotaisPipeline(ops);
  assert.deepEqual(totais, { totalPipeline: 0, ganho: 0 });
  assert.ok(!Number.isNaN(totais.totalPipeline) && !Number.isNaN(totais.ganho));
});

test("calcularTotaisPipeline com lista vazia devolve zeros (nunca undefined/NaN)", () => {
  assert.deepEqual(calcularTotaisPipeline([]), { totalPipeline: 0, ganho: 0 });
});
