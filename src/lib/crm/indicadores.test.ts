import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agruparHistoricoPorContato,
  calcularConversaoEtapa,
  calcularFunilCompleto,
  calcularTempoPorEtapa,
  calcularCicloComercialMedio,
  calcularHistoricoPorPeriodo,
  contarTotalPerdidosUnicos,
  contarPerdasPorMotivo,
  contarOportunidadesPerdidasUnicas,
  contarOportunidadesPerdidasPorMotivo,
  contarNegociosPerdidosUnicos,
  contarNegociosPerdidosPorMotivo,
  type TransicaoStatus,
} from "./indicadores.ts";

function t(
  contatoId: string,
  statusAnterior: string | null,
  statusNovo: string,
  data: string,
): TransicaoStatus {
  return {
    contato_id: contatoId,
    status_anterior: statusAnterior,
    status_novo: statusNovo,
    data_transicao: data,
  };
}

test("agruparHistoricoPorContato: ordena eventos cronologicamente e detecta o status atual (último evento)", () => {
  const historico = [
    t("c1", "Não abordado", "Convite enviado", "2026-01-03"),
    t("c1", null, "Não abordado", "2026-01-01"),
    t("c1", "Convite enviado", "Respondeu", "2026-01-05"),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.equal(seqs.length, 1);
  assert.equal(seqs[0].statusAtual, "Respondeu");
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["Não abordado", "Convite enviado", "Respondeu"],
  );
});

test("agruparHistoricoPorContato: contatos diferentes nunca se misturam", () => {
  const historico = [
    t("c1", null, "Não abordado", "2026-01-01"),
    t("c2", null, "Não abordado", "2026-01-01"),
    t("c2", "Não abordado", "Convite enviado", "2026-01-02"),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.equal(seqs.length, 2);
  assert.equal(seqs.find((s) => s.contatoId === "c1")!.eventos.length, 1);
  assert.equal(seqs.find((s) => s.contatoId === "c2")!.eventos.length, 2);
});

test("calcularConversaoEtapa: origem conta quem chegou em 'de'; convertidos só quem chegou depois em 'para'", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-01"),
    t("c1", "Convite enviado", "Respondeu", "2026-01-05"),
    t("c2", null, "Convite enviado", "2026-01-01"),
    // c2 nunca chega a "Respondeu"
    t("c3", null, "Não abordado", "2026-01-01"),
    // c3 nunca chega nem a "Convite enviado"
  ]);
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Respondeu");
  assert.equal(r.origem, 2); // c1 e c2 chegaram a "Convite enviado"
  assert.equal(r.convertidos, 1); // só c1 avançou para "Respondeu"
  assert.equal(r.percentual, 50);
});

test("calcularConversaoEtapa: perdas só conta quem ficou parado em 'de' E hoje está num status encerrado", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-01"),
    t("c1", "Convite enviado", "Sem interesse", "2026-01-10"),
    t("c2", null, "Convite enviado", "2026-01-01"),
    // c2 ainda está em "Convite enviado" — não é perda, é "em aberto"
  ]);
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Respondeu");
  assert.equal(r.origem, 2);
  assert.equal(r.convertidos, 0);
  assert.equal(r.perdas, 1); // só c1 (encerrado); c2 não conta como perda
});

test("calcularConversaoEtapa: sem nenhum contato na etapa de origem, retorna zerado sem dividir por zero", () => {
  const r = calcularConversaoEtapa([], "Convite enviado", "Respondeu");
  assert.deepEqual(r, {
    de: "Convite enviado",
    para: "Respondeu",
    origem: 0,
    convertidos: 0,
    percentual: 0,
    perdas: 0,
  });
});

test("calcularFunilCompleto: retorna 1 entrada por par de etapas informado", () => {
  const seqs = agruparHistoricoPorContato([t("c1", null, "Não abordado", "2026-01-01")]);
  const funil = calcularFunilCompleto(seqs, [
    ["Não abordado", "Convite enviado"],
    ["Convite enviado", "Respondeu"],
  ]);
  assert.equal(funil.length, 2);
  assert.equal(funil[0].de, "Não abordado");
  assert.equal(funil[1].para, "Respondeu");
});

test("calcularTempoPorEtapa: mede dias entre entrar e sair de um status, para quem já saiu", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-01T00:00:00Z"),
    t("c1", "Convite enviado", "Respondeu", "2026-01-04T00:00:00Z"), // 3 dias em "Convite enviado"
  ]);
  const tempos = calcularTempoPorEtapa(seqs);
  const convite = tempos.find((x) => x.status === "Convite enviado")!;
  assert.equal(convite.media, 3);
  assert.equal(convite.mediana, 3);
  assert.equal(convite.minimo, 3);
  assert.equal(convite.maximo, 3);
  assert.equal(convite.concluidos, 1);
  assert.equal(convite.emAndamento, 0);
});

test("calcularTempoPorEtapa: contato que nunca saiu do status conta em emAndamento, nunca na média", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-01T00:00:00Z"),
    // nunca saiu — ainda é o status atual
  ]);
  const tempos = calcularTempoPorEtapa(seqs);
  const convite = tempos.find((x) => x.status === "Convite enviado")!;
  assert.equal(convite.concluidos, 0);
  assert.equal(convite.emAndamento, 1);
  assert.equal(convite.media, null);
});

test("calcularTempoPorEtapa: mediana com quantidade par de amostras é a média dos dois valores centrais", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-01T00:00:00Z"),
    t("c1", "Convite enviado", "Respondeu", "2026-01-02T00:00:00Z"), // 1 dia
    t("c2", null, "Convite enviado", "2026-02-01T00:00:00Z"),
    t("c2", "Convite enviado", "Respondeu", "2026-02-06T00:00:00Z"), // 5 dias
  ]);
  const tempos = calcularTempoPorEtapa(seqs);
  const convite = tempos.find((x) => x.status === "Convite enviado")!;
  assert.equal(convite.mediana, 3); // (1+5)/2
  assert.equal(convite.media, 3);
});

test("calcularHistoricoPorPeriodo: agrupa por dia, só dentro do período e só do status alvo", () => {
  const historico = [
    t("c1", null, "Reunião realizada", "2026-01-05T10:00:00Z"),
    t("c2", null, "Reunião realizada", "2026-01-05T18:00:00Z"),
    t("c3", null, "Reunião realizada", "2026-01-06T10:00:00Z"),
    t("c4", null, "Convite enviado", "2026-01-05T10:00:00Z"), // status diferente, não entra
    t("c5", null, "Reunião realizada", "2025-01-05T10:00:00Z"), // fora do período
  ];
  const pontos = calcularHistoricoPorPeriodo(
    historico,
    ["Reunião realizada"],
    new Date("2026-01-01T00:00:00Z"),
    new Date("2026-01-31T00:00:00Z"),
  );
  assert.deepEqual(pontos, [
    { data: "2026-01-05", total: 2 },
    { data: "2026-01-06", total: 1 },
  ]);
});

test("calcularCicloComercialMedio: mede dias entre o primeiro e o último evento, só para quem já avançou", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Não abordado", "2026-01-01T00:00:00Z"),
    t("c1", "Não abordado", "Convite enviado", "2026-01-11T00:00:00Z"), // 10 dias de ciclo
    t("c2", null, "Não abordado", "2026-01-01T00:00:00Z"),
    // c2 só tem 1 evento — não entra no cálculo (ciclo nenhum ainda)
  ]);
  const r = calcularCicloComercialMedio(seqs);
  assert.equal(r.quantidade, 1);
  assert.equal(r.media, 10);
  assert.equal(r.mediana, 10);
});

test("calcularCicloComercialMedio: sem nenhum contato com 2+ eventos, retorna null sem dividir por zero", () => {
  const seqs = agruparHistoricoPorContato([t("c1", null, "Não abordado", "2026-01-01T00:00:00Z")]);
  const r = calcularCicloComercialMedio(seqs);
  assert.deepEqual(r, { media: null, mediana: null, quantidade: 0 });
});

test("calcularHistoricoPorPeriodo: sem histórico nenhum, retorna lista vazia (nunca inventa um ponto)", () => {
  const pontos = calcularHistoricoPorPeriodo(
    [],
    ["Reunião realizada"],
    new Date("2026-01-01"),
    new Date("2026-01-31"),
  );
  assert.deepEqual(pontos, []);
});

// ---------------------------------------------------------------------------
// Indicadores de perda (reorganização de status/motivos) — total de "Perdido"
// SEMPRE conta contatos únicos; a quebra por motivo conta ocorrências (um
// contato com 2 motivos soma nas 2 barras, mas só 1 vez no total geral).
// ---------------------------------------------------------------------------

test("contarTotalPerdidosUnicos: conta cada contato Perdido exatamente 1 vez, mesmo com vários motivos marcados", () => {
  const contatos = [
    { status: "Perdido", perda_motivos: ["sem_fit", "sem_resposta"] },
    { status: "Perdido", perda_motivos: ["concorrente"] },
    { status: "Em conversa", perda_motivos: [] },
  ];
  assert.equal(contarTotalPerdidosUnicos(contatos), 2);
});

test("contarPerdasPorMotivo: conta OCORRÊNCIAS — um contato com 2 motivos soma 1 em cada um dos 2", () => {
  const contatos = [
    { status: "Perdido", perda_motivos: ["sem_fit", "sem_resposta"] },
    { status: "Perdido", perda_motivos: ["sem_fit"] },
    { status: "Em conversa", perda_motivos: ["sem_fit"] }, // não é Perdido — nunca conta
  ];
  const porMotivo = contarPerdasPorMotivo(contatos);
  assert.equal(porMotivo.sem_fit, 2);
  assert.equal(porMotivo.sem_resposta, 1);
  assert.equal(porMotivo.concorrente, 0);
});

test("contarPerdasPorMotivo: soma de todas as barras pode ultrapassar o total único de perdidos (métricas diferentes por design)", () => {
  const contatos = [
    { status: "Perdido", perda_motivos: ["sem_fit", "sem_resposta", "concorrente"] },
  ];
  const porMotivo = contarPerdasPorMotivo(contatos);
  const somaOcorrencias = Object.values(porMotivo).reduce((a, b) => a + b, 0);
  assert.equal(contarTotalPerdidosUnicos(contatos), 1);
  assert.equal(somaOcorrencias, 3);
});

test("contarPerdasPorMotivo: contato sem perda_motivos (undefined/null) não quebra a contagem", () => {
  const contatos = [{ status: "Perdido" }, { status: "Perdido", perda_motivos: null }];
  assert.doesNotThrow(() => contarPerdasPorMotivo(contatos));
  const porMotivo = contarPerdasPorMotivo(contatos);
  assert.equal(
    Object.values(porMotivo).reduce((a, b) => a + b, 0),
    0,
  );
  assert.equal(contarTotalPerdidosUnicos(contatos), 2);
});

// ---------------------------------------------------------------------------
// Equivalentes de oportunidades/negócios (BI, 2026-08-12) — mesma régua de
// contarTotalPerdidosUnicos/contarPerdasPorMotivo, mas NUNCA somadas com
// contatos nem entre si (3 entidades distintas, cada uma com sua contagem).
// ---------------------------------------------------------------------------

test("contarOportunidadesPerdidasUnicas: conta só etapa 'Perdido', nunca soma com negócios/contatos", () => {
  const oportunidades = [
    { etapa: "Perdido", perda_motivos: ["concorrente"] },
    { etapa: "Perdido", perda_motivos: [] },
    { etapa: "Negociação", perda_motivos: [] },
  ];
  assert.equal(contarOportunidadesPerdidasUnicas(oportunidades), 2);
});

test("contarOportunidadesPerdidasPorMotivo: conta ocorrências (não únicas), mesmo padrão de contarPerdasPorMotivo", () => {
  const oportunidades = [
    { etapa: "Perdido", perda_motivos: ["sem_fit", "orcamento_cancelado"] },
    { etapa: "Perdido", perda_motivos: ["sem_fit"] },
    { etapa: "Ganho", perda_motivos: ["sem_fit"] }, // não é Perdido — nunca conta
  ];
  const porMotivo = contarOportunidadesPerdidasPorMotivo(oportunidades);
  assert.equal(porMotivo.sem_fit, 2);
  assert.equal(porMotivo.orcamento_cancelado, 1);
  assert.equal(porMotivo.concorrente, 0);
});

test("contarNegociosPerdidosUnicas: conta só status 'Perdida' (nunca 'Perdido', literal distinto de oportunidades)", () => {
  const negocios = [
    { status: "Perdida", perda_motivos: ["concorrente"] },
    { status: "Perdida", perda_motivos: [] },
    { status: "Em negociação", perda_motivos: [] },
  ];
  assert.equal(contarNegociosPerdidosUnicos(negocios), 2);
});

test("contarNegociosPerdidosPorMotivo: conta ocorrências, mesmo padrão das demais entidades", () => {
  const negocios = [
    { status: "Perdida", perda_motivos: ["projeto_suspenso"] },
    { status: "Perdida", perda_motivos: ["projeto_suspenso", "saiu_da_empresa"] },
    { status: "Ganha", perda_motivos: ["projeto_suspenso"] }, // não é Perdida — nunca conta
  ];
  const porMotivo = contarNegociosPerdidosPorMotivo(negocios);
  assert.equal(porMotivo.projeto_suspenso, 2);
  assert.equal(porMotivo.saiu_da_empresa, 1);
});

test("contatos/oportunidades/negócios perdidos NUNCA se somam numa única contagem (entidades distintas)", () => {
  const contatos = [{ status: "Perdido", perda_motivos: [] }];
  const oportunidades = [
    { etapa: "Perdido", perda_motivos: [] },
    { etapa: "Perdido", perda_motivos: [] },
  ];
  const negocios = [
    { status: "Perdida", perda_motivos: [] },
    { status: "Perdida", perda_motivos: [] },
    { status: "Perdida", perda_motivos: [] },
  ];
  assert.equal(contarTotalPerdidosUnicos(contatos), 1);
  assert.equal(contarOportunidadesPerdidasUnicas(oportunidades), 2);
  assert.equal(contarNegociosPerdidosUnicos(negocios), 3);
  // As 3 contagens continuam distintas — nunca reduzidas a uma soma só.
});
