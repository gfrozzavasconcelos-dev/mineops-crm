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
  normalizarEtapaOportunidade,
  isEtapaOficial,
  getOpcoesEtapaComLegado,
  removerFlagClienteOportunidade,
  agruparOportunidadesPorEtapa,
  calcularTotaisPipeline,
  isOportunidadeAtiva,
  validarPrazoOportunidade,
  proximaAcaoOportunidade,
} from "./oportunidades";
import { ETAPAS_FUNIL } from "./constants";

// ---------------------------------------------------------------------------
// Régua de 4 MACROETAPAS (reestruturação Leads → Oportunidades → Negócios,
// 2026-08-27) — substitui as 9 etapas anteriores (2026-08-08). Oportunidade
// passa a significar oportunidade comercial CONCRETA (reunião marcada em
// diante), nunca mais prospecção inicial.
// ---------------------------------------------------------------------------

test("ETAPAS_FUNIL segue exatamente as 4 macroetapas oficiais, nesta ordem", () => {
  assert.deepEqual(ETAPAS_FUNIL, ["Agendado", "Em proposta", "Ganho", "Perdido"]);
});

test("ETAPAS_FUNIL: primeira etapa é 'Agendado', última é 'Perdido', Ganho vem antes de Perdido", () => {
  assert.equal(ETAPAS_FUNIL[0], "Agendado");
  assert.equal(ETAPAS_FUNIL[ETAPAS_FUNIL.length - 1], "Perdido");
  assert.ok(ETAPAS_FUNIL.indexOf("Ganho") < ETAPAS_FUNIL.indexOf("Perdido"));
});

test("normalizarEtapaOportunidade: etapas legadas pré-reunião/pré-proposta mapeiam para 'Agendado'", () => {
  for (const legado of [
    "Apresentação inicial enviada",
    "Apresentacao inicial enviada",
    "Apresentação realizada",
    "Apresentacao realizada",
    "Interesse confirmado",
    "Lead identificado",
    "Abordagem iniciada",
    "Reunião agendada",
    "Reuniao agendada",
    "Diagnóstico em andamento",
    "Diagnostico em andamento",
  ]) {
    assert.equal(
      normalizarEtapaOportunidade(legado),
      "Agendado",
      `"${legado}" deveria virar "Agendado"`,
    );
  }
});

test("normalizarEtapaOportunidade: etapas legadas de proposta/negociação mapeiam para 'Em proposta'", () => {
  for (const legado of ["Proposta solicitada", "Proposta enviada", "Negociação", "Negociacao"]) {
    assert.equal(
      normalizarEtapaOportunidade(legado),
      "Em proposta",
      `"${legado}" deveria virar "Em proposta"`,
    );
  }
});

test("normalizarEtapaOportunidade: grafias legadas 'Ganha'/'Perdida' mapeiam para 'Ganho'/'Perdido'", () => {
  assert.equal(normalizarEtapaOportunidade("Ganha"), "Ganho");
  assert.equal(normalizarEtapaOportunidade("Perdida"), "Perdido");
});

test("normalizarEtapaOportunidade: etapa já oficial mantém-se intacta", () => {
  for (const oficial of ETAPAS_FUNIL) assert.equal(normalizarEtapaOportunidade(oficial), oficial);
});

test("normalizarEtapaOportunidade nunca lança e cai no fallback 'Agendado' para valor vazio/desconhecido", () => {
  assert.equal(normalizarEtapaOportunidade(null), "Agendado");
  assert.equal(normalizarEtapaOportunidade("valor nunca visto"), "Agendado");
});

test("isEtapaOficial aceita só as 4 macroetapas — nenhuma etapa legada é oficial", () => {
  for (const oficial of ETAPAS_FUNIL) assert.equal(isEtapaOficial(oficial), true);
  for (const legado of [
    "Proposta enviada",
    "Lead identificado",
    "Negociação",
    "Ganha",
    "Perdida",
  ]) {
    assert.equal(isEtapaOficial(legado), false, `"${legado}" não deveria ser oficial`);
  }
});

test("getOpcoesEtapaComLegado: sem valor legado, devolve só as 4 oficiais; com legado, acrescenta só o valor atual", () => {
  assert.deepEqual(getOpcoesEtapaComLegado(null), ETAPAS_FUNIL);
  assert.deepEqual(getOpcoesEtapaComLegado("Agendado"), ETAPAS_FUNIL);
  assert.deepEqual(getOpcoesEtapaComLegado("Proposta enviada"), [
    ...ETAPAS_FUNIL,
    "Proposta enviada",
  ]);
});

test("removerFlagClienteOportunidade remove etapaFoiNormalizada sem afetar os demais campos", () => {
  const decorada = {
    id: "1",
    nome: "SIMUL8 - X",
    etapa: "Interesse confirmado",
    etapaFoiNormalizada: true,
  };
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

test("agruparOportunidadesPorEtapa agrupa cada oportunidade na sua MACROETAPA normalizada, preservando a ordem de entrada", () => {
  const ops = [
    { id: "1", etapa: "Proposta enviada", valor_estimado: 100 },
    { id: "2", etapa: "Ganho", valor_estimado: 200 },
    { id: "3", etapa: "Negociação", valor_estimado: 50 },
  ];
  const mapa = agruparOportunidadesPorEtapa(ops);
  // "Proposta enviada" (legado) e "Negociação" (legado) caem na MESMA coluna "Em proposta".
  assert.deepEqual(
    mapa.get("Em proposta")?.map((o) => o.id),
    ["1", "3"],
  );
  assert.deepEqual(
    mapa.get("Ganho")?.map((o) => o.id),
    ["2"],
  );
  assert.equal(mapa.get("Perdido"), undefined);
});

test("agruparOportunidadesPorEtapa com lista vazia devolve mapa vazio (coluna 'Sem oportunidades' no Kanban)", () => {
  assert.equal(agruparOportunidadesPorEtapa([]).size, 0);
});

test("agruparOportunidadesPorEtapa nunca perde nem duplica oportunidades — soma das colunas = total de entrada", () => {
  const ops = Array.from({ length: 20 }, (_, i) => ({
    id: String(i),
    etapa: i % 3 === 0 ? "Ganho" : i % 3 === 1 ? "Perdido" : "Negociação",
    valor_estimado: i,
  }));
  const mapa = agruparOportunidadesPorEtapa(ops);
  const totalAgrupado = [...mapa.values()].reduce((s, lista) => s + lista.length, 0);
  assert.equal(totalAgrupado, ops.length);
});

test("calcularTotaisPipeline: pipeline soma tudo exceto Ganho/Perdido (etapa normalizada); ganho soma só a macroetapa Ganho", () => {
  const ops = [
    { etapa: "Interesse confirmado", valor_estimado: 100 }, // legado -> Agendado
    { etapa: "Negociação", valor_estimado: 200 }, // legado -> Em proposta
    { etapa: "Ganha", valor_estimado: 300 }, // legado -> Ganho
    { etapa: "Perdido", valor_estimado: 400 },
  ];
  assert.deepEqual(calcularTotaisPipeline(ops), { totalPipeline: 300, ganho: 300 });
});

test("calcularTotaisPipeline trata valor_estimado nulo como 0, nunca gera NaN", () => {
  const ops = [
    { etapa: "Agendado", valor_estimado: null },
    { etapa: "Ganho", valor_estimado: null },
  ];
  const totais = calcularTotaisPipeline(ops);
  assert.deepEqual(totais, { totalPipeline: 0, ganho: 0 });
  assert.ok(!Number.isNaN(totais.totalPipeline) && !Number.isNaN(totais.ganho));
});

test("calcularTotaisPipeline com lista vazia devolve zeros (nunca undefined/NaN)", () => {
  assert.deepEqual(calcularTotaisPipeline([]), { totalPipeline: 0, ganho: 0 });
});

// ---------------------------------------------------------------------------
// Prazo de oportunidades (migration 20260713110000, aplicada em 2026-07-14) —
// isOportunidadeAtiva/validarPrazoOportunidade/proximaAcaoOportunidade.
// ---------------------------------------------------------------------------

test("isOportunidadeAtiva: true para qualquer etapa (normalizada) que não seja Ganho/Perdido", () => {
  assert.equal(isOportunidadeAtiva("Agendado"), true);
  assert.equal(isOportunidadeAtiva("Em proposta"), true);
  assert.equal(isOportunidadeAtiva("Negociação"), true); // legado -> Em proposta -> ativa
  assert.equal(isOportunidadeAtiva("Ganho"), false);
  assert.equal(isOportunidadeAtiva("Perdido"), false);
  // Grafias legadas de encerramento também contam como encerradas (bug real
  // que existiria comparando o literal bruto — corrigido nesta reestruturação).
  assert.equal(isOportunidadeAtiva("Ganha"), false);
  assert.equal(isOportunidadeAtiva("Perdida"), false);
});

test("(1/2/3) validarPrazoOportunidade: oportunidade ATIVA exige próxima ação, data e prioridade — cada campo faltando gera erro específico", () => {
  const base = { etapa: "Em proposta" };
  assert.match(validarPrazoOportunidade(base)!, /próxima ação/i);
  assert.match(validarPrazoOportunidade({ ...base, proxima_acao: "Ligar" })!, /data/i);
  assert.match(
    validarPrazoOportunidade({ ...base, proxima_acao: "Ligar", proximo_followup: "2026-07-20" })!,
    /prioridade/i,
  );
  assert.equal(
    validarPrazoOportunidade({
      ...base,
      proxima_acao: "Ligar",
      proximo_followup: "2026-07-20",
      prioridade: "Alta",
    }),
    null,
  );
});

test("validarPrazoOportunidade: prioridade fora da lista oficial (Alta/Média/Baixa) é rejeitada", () => {
  const erro = validarPrazoOportunidade({
    etapa: "Em proposta",
    proxima_acao: "Ligar",
    proximo_followup: "2026-07-20",
    prioridade: "Urgente",
  });
  assert.match(erro!, /prioridade/i);
});

test("(4) validarPrazoOportunidade: oportunidade ENCERRADA (Ganho/Perdido) nunca exige próxima ação/data/prioridade", () => {
  assert.equal(validarPrazoOportunidade({ etapa: "Ganho" }), null);
  assert.equal(validarPrazoOportunidade({ etapa: "Perdido" }), null);
});

test("(15) proximaAcaoOportunidade: NUNCA lê data_prevista_fechamento — a assinatura da função nem aceita esse campo", () => {
  // Mesmo passando um objeto que TAMBÉM tem data_prevista_fechamento (como viria
  // direto do banco), o resultado depende só de proximo_followup/prioridade.
  const comForecast = {
    proxima_acao: "Ligar",
    proximo_followup: "2026-07-20",
    prioridade: "Alta",
    data_prevista_fechamento: "2026-12-31",
  };
  const resultado = proximaAcaoOportunidade(comForecast, true);
  assert.equal(resultado.dataPrevista, "2026-07-20");
  assert.notEqual(resultado.dataPrevista, comForecast.data_prevista_fechamento);
});

test("proximaAcaoOportunidade: com a flag false, dataPrevista/prioridade são SEMPRE null, mesmo que a coluna venha preenchida (leitura antecipada indevida)", () => {
  const o = { proxima_acao: "Ligar", proximo_followup: "2026-07-20", prioridade: "Alta" };
  const resultado = proximaAcaoOportunidade(o, false);
  assert.equal(resultado.dataPrevista, null);
  assert.equal(resultado.prioridade, null);
  // proxima_acao (texto) já é uma coluna real hoje — sempre exibida, independente da flag.
  assert.equal(resultado.proximoPasso, "Ligar");
});

test("proximaAcaoOportunidade: com a flag true, usa proximo_followup/prioridade reais", () => {
  const o = { proxima_acao: "Ligar", proximo_followup: "2026-07-20", prioridade: "Alta" };
  assert.deepEqual(proximaAcaoOportunidade(o, true), {
    dataPrevista: "2026-07-20",
    prioridade: "Alta",
    proximoPasso: "Ligar",
  });
});

test("proximaAcaoOportunidade: proxima_acao ausente nunca lança, proximoPasso vira null", () => {
  assert.equal(proximaAcaoOportunidade({}, true).proximoPasso, null);
});
