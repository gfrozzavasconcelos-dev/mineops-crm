import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agruparHistoricoPorContato,
  calcularConversaoEtapa,
  calcularFunilCompleto,
  calcularFunilAcumulado,
  calcularTempoPorEtapa,
  calcularCicloComercialMedio,
  calcularResolucoesCadencia,
  calcularMedianaAtrasoResolucaoCadencia,
  calcularEvolucaoResolucaoCadencia,
  calcularHistoricoPorPeriodo,
  contarTotalPerdidosUnicos,
  contarPerdasPorMotivo,
  contarOportunidadesPerdidasUnicas,
  contarOportunidadesPerdidasPorMotivo,
  contarNegociosPerdidosUnicos,
  contarNegociosPerdidosPorMotivo,
  contatoAlcancouAbordagemBI,
  calcularContatosAbordados,
  calcularOrigemAcumuladaEtapa,
  calcularEntradasEtapaNoPeriodo,
  filtrarContatosQueAlcancaramEtapaNoPeriodo,
  contarEventosComerciais,
  calcularTaxaPercentual,
  EVENTOS_ABORDAGEM,
  EVENTOS_RESPOSTA,
  STATUS_ABORDADO_BI,
  type TransicaoStatus,
  type SequenciaContato,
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

test("agruparHistoricoPorContato: status_anterior de uma ÚNICA linha que já pula direto para um status encerrado conta como evidência real de passagem (achado real: FERBASA, 2026-08-20 — contato 'Convite enviado -> Perdido' numa linha só, sem uma linha própria de entrada em 'Convite enviado')", () => {
  const historico = [t("c1", "Convite enviado", "Perdido", "2026-03-01")];
  const seqs = agruparHistoricoPorContato(historico);
  assert.equal(seqs.length, 1);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["Convite enviado", "Perdido"],
  );
});

test("agruparHistoricoPorContato: cadeia bem formada (status_anterior de uma linha == status_novo da anterior) nunca duplica o evento", () => {
  const historico = [
    t("c1", null, "Convite enviado", "2026-01-01"),
    t("c1", "Convite enviado", "Conectado", "2026-01-05"),
    t("c1", "Conectado", "Perdido", "2026-01-10"),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["Convite enviado", "Conectado", "Perdido"],
  );
});

test("agruparHistoricoPorContato: pula DUAS etapas numa linha só (Conectado -> Perdido direto) — Conectado E Perdido contam, nunca inventa 'Convite enviado' (não é status_anterior real)", () => {
  const historico = [t("c1", "Conectado", "Perdido", "2026-03-01")];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["Conectado", "Perdido"],
  );
});

test("calcularOrigemAcumuladaEtapa + agruparHistoricoPorContato (integração): contato Perdido cuja única linha de histórico pula direto de 'Convite enviado' conta em 'comprovado' para Convites enviados E para Aceites/Conectado quando aplicável (caso real FERBASA)", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [t("c1", "Convite enviado", "Perdido", "2026-03-01")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  assert.equal(convites.comprovado, 1, "convite enviado deveria contar mesmo com o contato hoje Perdido");
  assert.equal(convites.total, 1);
  const conectado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(conectado.total, 0, "este contato nunca chegou a Conectado — não deveria contar aí");
});

test("calcularOrigemAcumuladaEtapa + agruparHistoricoPorContato (integração): contato Perdido que chegou a 'Conectado' (pulando direto para Perdido numa única linha) conta em Aceites — pedido explícito do usuário 2026-08-20", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [t("c1", "Conectado", "Perdido", "2026-03-01")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const conectado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(conectado.comprovado, 1);
  assert.equal(conectado.total, 1);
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

// ---------------------------------------------------------------------------
// calcularResolucoesCadencia / calcularMedianaAtrasoResolucaoCadencia /
// calcularEvolucaoResolucaoCadencia — reavaliação de 2026-08-25: usa APENAS
// eventos reais de historico_transicoes_status (nunca inventa timestamp).
// Datas em T12:00:00Z (meio-dia UTC) para nunca cruzar fronteira de dia local
// em nenhum fuso horário — mesmo cuidado de atividades.test.ts.
// Calendário de referência: 2026-01-05 é segunda; 06 terça; 07 quarta;
// 08 quinta; 09 sexta; 10/11 fim de semana; 12 segunda; 16 sexta; 26 segunda.
// ---------------------------------------------------------------------------

test("calcularResolucoesCadencia: 'Conectado' resolvido bem dentro da janela (2 dias) fica dentroDaJanela=true", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Conectado", "2026-01-05T12:00:00Z"), // entra em Conectado (1ª transição real do contato)
    t("c1", "Conectado", "Apresentação enviada", "2026-01-06T12:00:00Z"), // sai 1 dia depois
  ]);
  const resolucoes = calcularResolucoesCadencia(seqs);
  const r = resolucoes.find((x) => x.status === "Conectado")!;
  assert.equal(r.dentroDaJanela, true);
  assert.equal(r.diasUteisAlemDoPrazo, 0);
});

test("calcularResolucoesCadencia: 'Conectado' resolvido bem além da janela (2 dias) fica dentroDaJanela=false, com dias úteis de atraso corretos", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Conectado", "2026-01-05T12:00:00Z"), // segunda — prazo: +2 = quarta 01-07
    t("c1", "Conectado", "Apresentação enviada", "2026-01-16T12:00:00Z"), // sexta seguinte
  ]);
  const resolucoes = calcularResolucoesCadencia(seqs);
  const r = resolucoes.find((x) => x.status === "Conectado")!;
  assert.equal(r.dentroDaJanela, false);
  assert.equal(r.diasUteisAlemDoPrazo, 7); // dias úteis entre 07/01 e 16/01
});

test("calcularResolucoesCadencia: prazo que cai em fim de semana ganha a mesma folga de classificarDataPrevista — resolver na segunda seguinte ainda é dentroDaJanela", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Conectado", "2026-01-08T12:00:00Z"), // quinta — prazo bruto: +2 = sábado 01-10
    t("c1", "Conectado", "Apresentação enviada", "2026-01-12T12:00:00Z"), // segunda seguinte
  ]);
  const resolucoes = calcularResolucoesCadencia(seqs);
  const r = resolucoes.find((x) => x.status === "Conectado")!;
  assert.equal(
    r.dentroDaJanela,
    true,
    "prazo de sábado só é exigível a partir da segunda — mesma regra de fim de semana do resto do CRM",
  );
  assert.equal(r.diasUteisAlemDoPrazo, 0);
});

test("calcularResolucoesCadencia: status sem cadência automática (ex.: 'Em nutrição') nunca entra no resultado como entrada", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Em nutrição", "2026-01-05T12:00:00Z"),
    t("c1", "Em nutrição", "Agendado", "2026-02-05T12:00:00Z"),
  ]);
  const resolucoes = calcularResolucoesCadencia(seqs);
  assert.deepEqual(
    resolucoes,
    [],
    "'Em nutrição' não tem cadência automática — o par não deveria gerar nenhuma resolução",
  );
});

test("calcularResolucoesCadencia: contato que nunca saiu do status (emAndamento) não produz nenhuma resolução", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-05T12:00:00Z"),
  ]);
  assert.deepEqual(calcularResolucoesCadencia(seqs), []);
});

test("calcularResolucoesCadencia: periodo filtra pela data de SAÍDA (cohort de quando a resolução aconteceu)", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Conectado", "2026-01-05T12:00:00Z"),
    t("c1", "Conectado", "Apresentação enviada", "2026-01-06T12:00:00Z"), // saída dentro do período
    t("c2", null, "Conectado", "2026-03-05T12:00:00Z"),
    t("c2", "Conectado", "Apresentação enviada", "2026-03-06T12:00:00Z"), // saída fora do período
  ]);
  const resolucoes = calcularResolucoesCadencia(seqs, {
    desde: new Date("2026-01-01T00:00:00Z"),
    ate: new Date("2026-01-31T23:59:59Z"),
  });
  assert.deepEqual(
    resolucoes.map((r) => r.contatoId),
    ["c1"],
  );
});

test("calcularMedianaAtrasoResolucaoCadencia: null quando nenhuma resolução atrasou (nunca 0 — não há atraso nenhum para medir)", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Conectado", "2026-01-05T12:00:00Z"),
    t("c1", "Conectado", "Apresentação enviada", "2026-01-06T12:00:00Z"),
  ]);
  assert.equal(calcularMedianaAtrasoResolucaoCadencia(calcularResolucoesCadencia(seqs)), null);
});

test("calcularMedianaAtrasoResolucaoCadencia: mediana considera só as resoluções fora do prazo, nunca mistura com as 0 dos que estavam em dia", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Conectado", "2026-01-05T12:00:00Z"), // dentro do prazo (0)
    t("c1", "Conectado", "Apresentação enviada", "2026-01-06T12:00:00Z"),
    t("c2", null, "Conectado", "2026-01-05T12:00:00Z"), // atraso 7 dias úteis
    t("c2", "Conectado", "Apresentação enviada", "2026-01-16T12:00:00Z"),
  ]);
  const resolucoes = calcularResolucoesCadencia(seqs);
  // só 1 atrasada (c2, 7 dias) — mediana de uma lista de 1 é o próprio valor,
  // nunca deveria ser puxada para baixo por incluir o 0 do c1.
  assert.equal(calcularMedianaAtrasoResolucaoCadencia(resolucoes), 7);
});

test("calcularEvolucaoResolucaoCadencia: agrupa por semana (segunda-feira local) e calcula a taxa por período", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Conectado", "2026-01-05T12:00:00Z"),
    t("c1", "Conectado", "Apresentação enviada", "2026-01-06T12:00:00Z"), // dentro do prazo, semana de 01-05
    t("c2", null, "Conectado", "2026-01-06T12:00:00Z"),
    t("c2", "Conectado", "Apresentação enviada", "2026-01-16T12:00:00Z"), // fora do prazo, semana de 01-12
  ]);
  const pontos = calcularEvolucaoResolucaoCadencia(calcularResolucoesCadencia(seqs), "semana");
  assert.deepEqual(
    pontos.map((p) => p.periodo),
    ["2026-01-05", "2026-01-12"],
  );
  assert.equal(pontos[0].total, 1);
  assert.equal(pontos[0].dentroDaJanela, 1);
  assert.equal(pontos[0].taxa, 100);
  assert.equal(pontos[1].total, 1);
  assert.equal(pontos[1].dentroDaJanela, 0);
  assert.equal(pontos[1].taxa, 0);
});

test("calcularEvolucaoResolucaoCadencia: agrupa por mês quando granularidade='mes'", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Conectado", "2026-01-05T12:00:00Z"),
    t("c1", "Conectado", "Apresentação enviada", "2026-01-06T12:00:00Z"),
    t("c2", null, "Conectado", "2026-02-05T12:00:00Z"),
    t("c2", "Conectado", "Apresentação enviada", "2026-02-06T12:00:00Z"),
  ]);
  const pontos = calcularEvolucaoResolucaoCadencia(calcularResolucoesCadencia(seqs), "mes");
  assert.deepEqual(
    pontos.map((p) => p.periodo),
    ["2026-01", "2026-02"],
  );
});

test("calcularEvolucaoResolucaoCadencia: sem nenhuma resolução, retorna lista vazia (nunca inventa um ponto)", () => {
  assert.deepEqual(calcularEvolucaoResolucaoCadencia([], "semana"), []);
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

// ---------------------------------------------------------------------------
// AUDITORIA DO CONTROLE BI (2026-08-13) — "Contatos abordados": chegou a "Em
// nutrição" ou etapa posterior. Corrige o KPI que antes usava
// `isContatoIniciado` (só "saiu de Não conectado" — contava quase a base
// inteira). Regra intencionalmente distinta de isContatoIniciado
// (situacao.ts), que continua servindo outros consumidores (Empresas,
// Dashboard) sem alteração.
// ---------------------------------------------------------------------------

test("contatoAlcancouAbordagemBI: status anteriores a Em nutrição nunca contam", () => {
  for (const status of ["Não conectado", "Convite enviado", "Conectado"]) {
    assert.equal(contatoAlcancouAbordagemBI(status), false, status);
  }
});

test("contatoAlcancouAbordagemBI: Em nutrição e qualquer etapa posterior contam, sem precisar de histórico", () => {
  for (const status of STATUS_ABORDADO_BI) {
    assert.equal(contatoAlcancouAbordagemBI(status), true, status);
  }
});

test("contatoAlcancouAbordagemBI: 'Perdido' SEM histórico conhecido nunca conta (nunca inventa a trajetória)", () => {
  assert.equal(contatoAlcancouAbordagemBI("Perdido"), false);
  assert.equal(contatoAlcancouAbordagemBI("Perdido", []), false);
});

test("contatoAlcancouAbordagemBI: 'Perdido' cujo histórico mostra que passou por Em nutrição+ conta", () => {
  const eventos = [{ status: "Conectado" }, { status: "Em nutrição" }, { status: "Perdido" }];
  assert.equal(contatoAlcancouAbordagemBI("Perdido", eventos), true);
});

test("contatoAlcancouAbordagemBI: 'Perdido' cujo histórico mostra que NUNCA passou de Conectado nunca conta", () => {
  const eventos = [{ status: "Convite enviado" }, { status: "Conectado" }, { status: "Perdido" }];
  assert.equal(contatoAlcancouAbordagemBI("Perdido", eventos), false);
});

test("contatoAlcancouAbordagemBI: grafia legada (normalizarStatusAbordagem) é reconhecida — 'Abordado' vira 'Em nutrição'", () => {
  assert.equal(contatoAlcancouAbordagemBI("Abordado"), true);
});

function seq(contatoId: string, eventos: { status: string; data: string }[]): SequenciaContato {
  return { contatoId, statusAtual: eventos[eventos.length - 1].status, eventos };
}

test("calcularContatosAbordados: primeira transição para Em nutrição+ DENTRO do período conta, mesmo contato cadastrado há meses (created_at nunca é consultado)", () => {
  const contatos = [{ id: "c1", status: "Em nutrição" }];
  const sequencias = new Map([
    ["c1", seq("c1", [
      { status: "Não conectado", data: "2025-01-01" }, // cadastro antigo — irrelevante
      { status: "Convite enviado", data: "2025-01-02" },
      { status: "Em nutrição", data: "2026-08-05" }, // dentro do período
    ])],
  ]);
  const r = calcularContatosAbordados(contatos, sequencias, new Date("2026-08-01"), new Date("2026-08-31"));
  assert.equal(r.noPeriodo, 1);
  assert.equal(r.totalSnapshot, 1);
  assert.equal(r.semDataConhecida, 0);
});

test("calcularContatosAbordados: entrou em nutrição ANTES do período não conta no período, mas conta no total (snapshot)", () => {
  const contatos = [{ id: "c1", status: "Em nutrição" }];
  const sequencias = new Map([
    ["c1", seq("c1", [{ status: "Em nutrição", data: "2025-01-01" }])],
  ]);
  const r = calcularContatosAbordados(contatos, sequencias, new Date("2026-08-01"), new Date("2026-08-31"));
  assert.equal(r.noPeriodo, 0);
  assert.equal(r.totalSnapshot, 1);
});

test("calcularContatosAbordados: contato ainda 'Convite enviado' nunca conta, em nenhum período (nem no total)", () => {
  const contatos = [{ id: "c1", status: "Convite enviado" }];
  const sequencias = new Map<string, SequenciaContato>();
  const r = calcularContatosAbordados(contatos, sequencias, new Date("2026-08-01"), new Date("2026-08-31"));
  assert.equal(r.noPeriodo, 0);
  assert.equal(r.totalSnapshot, 0);
});

test("calcularContatosAbordados: status já abordado mas sem sequência conhecida (sem histórico algum) vira 'semDataConhecida', nunca soma no período nem é descartado em silêncio", () => {
  const contatos = [{ id: "c1", status: "Agendado" }];
  const sequencias = new Map<string, SequenciaContato>(); // nenhum histórico para c1
  const r = calcularContatosAbordados(contatos, sequencias, new Date("2026-08-01"), new Date("2026-08-31"));
  assert.equal(r.totalSnapshot, 1);
  assert.equal(r.noPeriodo, 0);
  assert.equal(r.semDataConhecida, 1);
});

test("calcularContatosAbordados: filtro por empresa é responsabilidade de quem chama (passar só os contatos já filtrados) — a função nunca cruza empresa por si só", () => {
  const contatosDaEmpresaX = [{ id: "c1", status: "Em nutrição" }];
  const sequencias = new Map([["c1", seq("c1", [{ status: "Em nutrição", data: "2026-08-10" }])]]);
  const r = calcularContatosAbordados(contatosDaEmpresaX, sequencias, new Date("2026-08-01"), new Date("2026-08-31"));
  assert.equal(r.noPeriodo, 1); // só o que foi passado é considerado
});

test("calcularContatosAbordados: soma corretamente vários contatos em situações diferentes", () => {
  const contatos = [
    { id: "c1", status: "Em nutrição" }, // dentro do período
    { id: "c2", status: "Em nutrição" }, // fora do período
    { id: "c3", status: "Convite enviado" }, // nunca abordado
    { id: "c4", status: "Ganho" }, // sem histórico -> semDataConhecida
  ];
  const sequencias = new Map([
    ["c1", seq("c1", [{ status: "Em nutrição", data: "2026-08-10" }])],
    ["c2", seq("c2", [{ status: "Em nutrição", data: "2025-01-01" }])],
  ]);
  const r = calcularContatosAbordados(contatos, sequencias, new Date("2026-08-01"), new Date("2026-08-31"));
  assert.equal(r.noPeriodo, 1);
  assert.equal(r.totalSnapshot, 3);
  assert.equal(r.semDataConhecida, 1);
});

// ---------------------------------------------------------------------------
// AUDITORIA DO FUNIL (2026-08-13) — correção de atribuição de perdas (bug do
// "garfo" de Conectado: nutrição OU agendamento direto) + semântica de cohort
// por período (origem = data de ENTRADA na etapa, nunca created_at) + status
// vivo sobrescrevendo o histórico quando uma transição não foi registrada.
// ---------------------------------------------------------------------------

test("calcularConversaoEtapa: avanço normal — origem e convertido corretos", () => {
  const seqs = [seq("c1", [{ status: "Conectado", data: "2026-01-01" }, { status: "Em nutrição", data: "2026-01-05" }])];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(r.origem, 1);
  assert.equal(r.convertidos, 1);
  assert.equal(r.perdas, 0);
});

test("calcularConversaoEtapa: salto de etapa — quem pula direto para uma etapa mais avançada nunca conta como 'origem' da etapa saltada", () => {
  // Conectado -> Em agendamento (pula Em nutrição por completo — caminho
  // alternativo real e documentado: nutrição OU agendamento direto).
  const seqs = [seq("c1", [{ status: "Conectado", data: "2026-01-01" }, { status: "Em agendamento", data: "2026-01-03" }])];
  const r = calcularConversaoEtapa(seqs, "Em nutrição", "Em agendamento");
  assert.equal(r.origem, 0, "nunca esteve em Em nutrição — não pode ser origem dessa linha");
});

test("calcularConversaoEtapa: BUG CORRIGIDO — perda no caminho alternativo (Conectado -> Em agendamento direto) NUNCA aparece como perda em 'Conectado -> Em nutrição'", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-01-01" },
    { status: "Em agendamento", data: "2026-01-03" },
    { status: "Perdido", data: "2026-01-10" },
  ])];
  const emNutricao = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(emNutricao.origem, 1, "passou por Conectado, então é origem desta linha");
  assert.equal(emNutricao.perdas, 0, "nunca tentou ir para Em nutrição — a perda não é dessa linha");
  const emAgendamento = calcularConversaoEtapa(seqs, "Em agendamento", "Agendado");
  assert.equal(emAgendamento.perdas, 1, "a perda real é atribuída à ÚNICA linha onde o contato realmente estava");
});

test("calcularConversaoEtapa: retrocesso — contato que volta a uma etapa anterior e é perdido lá continua com a perda atribuída a uma ÚNICA linha", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-01-01" },
    { status: "Em nutrição", data: "2026-01-03" },
    { status: "Convite enviado", data: "2026-01-10" }, // retrocesso manual
    { status: "Perdido", data: "2026-01-15" },
  ])];
  let linhasComPerda = 0;
  for (const [de, para] of [
    ["Não conectado", "Convite enviado"],
    ["Convite enviado", "Conectado"],
    ["Conectado", "Em nutrição"],
    ["Em nutrição", "Em agendamento"],
  ] as [string, string][]) {
    if (calcularConversaoEtapa(seqs, de, para).perdas > 0) linhasComPerda++;
  }
  assert.equal(linhasComPerda, 1, "a perda nunca pode ser contada em mais de uma linha do funil");
});

test("calcularConversaoEtapa: reentrada na mesma etapa — conversão usa a PRIMEIRA entrada em 'de', mas reconhece 'para' alcançado a qualquer momento depois", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-01-01" },
    { status: "Em nutrição", data: "2026-01-05" },
    { status: "Conectado", data: "2026-01-10" }, // reentrada
    { status: "Em nutrição", data: "2026-01-12" }, // reentrada
  ])];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(r.origem, 1);
  assert.equal(r.convertidos, 1);
});

test("calcularConversaoEtapa: múltiplas transições no mesmo dia não quebram nem duplicam a contagem", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-01-01T09:00:00Z" },
    { status: "Em nutrição", data: "2026-01-01T09:05:00Z" },
  ])];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(r.origem, 1);
  assert.equal(r.convertidos, 1);
});

test("calcularConversaoEtapa: mudança manual de status (salto sem passar pelas etapas intermediárias) nunca gera perda fantasma nas etapas puladas", () => {
  // Edição manual: "Não conectado" -> "Em proposta" direto.
  const seqs = [seq("c1", [
    { status: "Não conectado", data: "2026-01-01" },
    { status: "Em proposta", data: "2026-01-02" },
    { status: "Perdido", data: "2026-01-10" },
  ])];
  assert.equal(calcularConversaoEtapa(seqs, "Convite enviado", "Conectado").origem, 0);
  assert.equal(calcularConversaoEtapa(seqs, "Conectado", "Em nutrição").origem, 0);
  assert.equal(calcularConversaoEtapa(seqs, "Em proposta", "Ganho").perdas, 1);
});

test("calcularConversaoEtapa: contato recuperado (voltou a progredir depois de reentrar) conta como convertido, nunca como perda", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-01-01" },
    { status: "Em nutrição", data: "2026-01-05" },
  ])];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(r.convertidos, 1);
  assert.equal(r.perdas, 0);
});

// ---------------------------------------------------------------------------
// Progressão inferida sem linha própria da transição intermediária (achado
// real de 2026-08-22 — usuário reportou "Convertidos" bem abaixo do
// "Acumulado" na mesma tabela do funil): quando um contato avança direto de
// uma etapa para uma etapa POSTERIOR, sem deixar uma linha de histórico da
// etapa intermediária, o rank do status efetivo já garante deterministicamente
// que a intermediária foi alcançada — mesma inferência de ESTAGIOS_GARANTIDOS,
// nunca uma segunda régua.
// ---------------------------------------------------------------------------

test("calcularConversaoEtapa: contato que avança direto para uma etapa POSTERIOR (sem linha própria da intermediária) conta como convertido na intermediária", () => {
  // "Convite enviado" -> "Em nutrição" direto, sem nunca gravar "Conectado".
  const seqs = [seq("c1", [
    { status: "Convite enviado", data: "2026-01-01" },
    { status: "Em nutrição", data: "2026-01-05" },
  ])];
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(r.origem, 1);
  assert.equal(
    r.convertidos,
    1,
    "chegar a 'Em nutrição' garante deterministicamente que passou por 'Conectado', mesmo sem uma linha própria",
  );
});

test("calcularConversaoEtapa: progressão inferida NUNCA vale para 'para' === \"Em nutrição\" (caminho alternativo real: 'Conectado' -> 'Em agendamento' direto)", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-01-01" },
    { status: "Em agendamento", data: "2026-01-05" }, // pulou "Em nutrição" de verdade
  ])];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(r.convertidos, 0, "nunca inventa que passou por 'Em nutrição' — pode ter ido direto");
});

test("calcularConversaoEtapa: progressão inferida NUNCA vale quando o status efetivo é ambíguo/não reconhecido", () => {
  const seqs = [seq("c1", [
    { status: "Convite enviado", data: "2026-01-01" },
    { status: "Em conversa", data: "2026-01-05" }, // legado, deliberadamente ambíguo
  ])];
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    r.convertidos,
    0,
    "'Em conversa' isolado não decide QUAL etapa pós-conexão foi alcançada — nunca inferir a partir de incerteza",
  );
});

test("calcularConversaoEtapa: progressão inferida respeita reversão — contato que regrediu depois de avançar não conta como convertido", () => {
  const seqs = [seq("c1", [
    { status: "Convite enviado", data: "2026-01-01" },
    { status: "Em nutrição", data: "2026-01-05" }, // avançou bastante...
    { status: "Não conectado", data: "2026-01-10" }, // ...mas foi revertido depois
  ])];
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(r.convertidos, 0, "a progressão foi desfeita — etapaAindaValida já cobre isso, inferência não pode contornar");
});

// ---------------------------------------------------------------------------
// Reversão de etapa (pedido explícito de 2026-08-21 — "esses enganos
// acontecem", os números do funil precisam continuar confiáveis quando um
// engano de digitação/convite retirado é corrigido de volta para uma etapa
// anterior). Sem isto, uma passagem revertida ficava contando PARA SEMPRE
// nos KPIs/funil, porque `historico_transicoes_status` é só-acréscimo. Ver
// etapaAindaValida/statusEfetivoParaFunil em indicadores.ts.
// ---------------------------------------------------------------------------

test("calcularConversaoEtapa: reversão (engano corrigido) — nunca conta como convertido, nem como origem de uma etapa que já foi desfeita", () => {
  const seqs = [seq("c1", [
    { status: "Não conectado", data: "2026-08-01" },
    { status: "Convite enviado", data: "2026-08-01" },
    { status: "Não conectado", data: "2026-08-02" }, // engano corrigido
  ])];
  const naoConectadoParaConvite = calcularConversaoEtapa(seqs, "Não conectado", "Convite enviado");
  assert.equal(naoConectadoParaConvite.convertidos, 0, "a conversão foi desfeita, nunca deveria contar");
  assert.equal(naoConectadoParaConvite.perdas, 0, "ainda em aberto (não encerrado) — nunca é perda");

  const conviteParaConectado = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    conviteParaConectado.origem,
    0,
    "a passagem por 'Convite enviado' foi desfeita — nunca deveria contar como origem desta linha",
  );
});

test("calcularConversaoEtapa: reversão seguida de perda real — a perda é atribuída à etapa onde o contato REALMENTE estava, nunca à etapa já desfeita antes de perder", () => {
  const seqs = [seq("c1", [
    { status: "Não conectado", data: "2026-08-01" },
    { status: "Convite enviado", data: "2026-08-01" },
    { status: "Não conectado", data: "2026-08-02" }, // engano corrigido, ANTES da perda
    { status: "Perdido", data: "2026-08-03" },
  ])];
  const conviteParaConectado = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    conviteParaConectado.origem,
    0,
    "revertido antes de perder — nunca chegou a tentar 'Conectado' de fato",
  );
  const naoConectadoParaConvite = calcularConversaoEtapa(seqs, "Não conectado", "Convite enviado");
  assert.equal(naoConectadoParaConvite.perdas, 1, "a perda real partiu de 'Não conectado', não de 'Convite enviado'");
});

test("calcularConversaoEtapa: perda SEM reversão prévia (pico real preservado) continua contando normalmente — só uma reversão explícita invalida, nunca o histórico legítimo", () => {
  const seqs = [seq("c1", [
    { status: "Convite enviado", data: "2026-01-01" },
    { status: "Conectado", data: "2026-01-05" },
    { status: "Perdido", data: "2026-01-10" }, // perdido depois de Conectado, sem retroceder antes
  ])];
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(r.origem, 1, "chegou a 'Convite enviado' de verdade e nunca foi desfeito antes de perder");
  assert.equal(r.convertidos, 1, "chegou a 'Conectado' de verdade e nunca foi desfeito antes de perder");
});

test("calcularConversaoEtapa: período — só entra na 'origem' quem entrou em 'de' DENTRO do período (cohort por data de entrada, nunca created_at)", () => {
  const seqs = [
    seq("c1", [{ status: "Conectado", data: "2025-01-01" }]), // entrou antes do período
    seq("c2", [{ status: "Conectado", data: "2026-08-10" }]), // entrou dentro do período
  ];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição", {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  });
  assert.equal(r.origem, 1, "só c2 entrou em Conectado dentro do período");
});

test("calcularConversaoEtapa: entrada dentro do período e conversão APÓS o fim do período ainda conta como convertida (o desfecho não precisa caber no mesmo período da entrada)", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-08-15" }, // dentro do período
    { status: "Em nutrição", data: "2026-09-20" }, // depois do fim do período
  ])];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição", {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  });
  assert.equal(r.origem, 1);
  assert.equal(r.convertidos, 1, "a conversão em setembro não invalida a origem de agosto");
});

test("calcularConversaoEtapa: divisão por zero é protegida (origem 0 -> percentual 0, nunca NaN/Infinity)", () => {
  const r = calcularConversaoEtapa([], "Conectado", "Em nutrição");
  assert.equal(r.origem, 0);
  assert.equal(r.percentual, 0);
  assert.ok(Number.isFinite(r.percentual));
});

test("calcularConversaoEtapa: histórico ausente/incompleto (sequências vazias) nunca lança e devolve zerado", () => {
  assert.doesNotThrow(() => calcularConversaoEtapa([], "Conectado", "Em nutrição"));
});

test("calcularConversaoEtapa: status VIVO (statusAtualReal) prevalece sobre o último status do histórico — cobre transição não registrada", () => {
  // Histórico só confirma até "Em nutrição"; contatos.status real já é
  // "Perdido" (ex.: transição feita por um caminho que não gravou histórico,
  // achado da auditoria de integridade — Seção 10/11).
  const historico: TransicaoStatus[] = [
    { contato_id: "c1", status_anterior: "Conectado", status_novo: "Em nutrição", data_transicao: "2026-01-05" },
  ];
  const statusAtualReal = new Map([["c1", "Perdido"]]);
  const sequencias = agruparHistoricoPorContato(historico, statusAtualReal);
  assert.equal(sequencias[0].statusAtual, "Perdido", "status vivo prevalece sobre o histórico");
  // "Conectado" também aparece: é o status_anterior desta MESMA linha (dado
  // real, não inventado) — ver achado de 2026-08-20 em agruparHistoricoPorContato.
  assert.deepEqual(sequencias[0].eventos.map((e) => e.status), ["Conectado", "Em nutrição"], "eventos continuam sendo só o histórico real (status_anterior + status_novo), nunca inventa uma transição não presente na linha");
  const r = calcularConversaoEtapa(sequencias, "Em nutrição", "Em agendamento");
  assert.equal(r.perdas, 1, "a perda é reconhecida mesmo sem a transição para Perdido estar no histórico");
});

test("agruparHistoricoPorContato: SEM statusAtualReal, comportamento é idêntico ao anterior (compatibilidade)", () => {
  const historico: TransicaoStatus[] = [
    { contato_id: "c1", status_anterior: null, status_novo: "Conectado", data_transicao: "2026-01-01" },
  ];
  const sequencias = agruparHistoricoPorContato(historico);
  assert.equal(sequencias[0].statusAtual, "Conectado");
});

test("calcularFunilCompleto: repassa o filtro de período para cada etapa", () => {
  const seqs = [
    seq("c1", [{ status: "Não conectado", data: "2025-01-01" }]),
    seq("c2", [{ status: "Não conectado", data: "2026-08-10" }]),
  ];
  const funil = calcularFunilCompleto(seqs, [["Não conectado", "Convite enviado"]], {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  });
  assert.equal(funil[0].origem, 1, "só c2 entrou dentro do período");
});

// ---------------------------------------------------------------------------
// calcularFunilAcumulado (achado real de 2026-08-22 — usuário reportou a
// tabela do funil como "errada" em "Todo o período": "Origem"/"Convertidos"
// exigiam evento datado e divergiam MUITO do "Acumulado" da mesma linha).
// Aqui "Origem"/"Convertidos" usam o mesmo estoque (comprovado + inferido)
// da coluna "Acumulado" — nunca uma segunda régua.
// ---------------------------------------------------------------------------

test("calcularFunilAcumulado: 'Origem'/'Convertidos' batem com o estoque acumulado (comprovado + inferido), incluindo quem nunca teve uma linha própria da etapa intermediária", () => {
  const contatos = [
    { id: "c1", status: "Conectado" }, // comprovado até "Convite enviado", inferido até "Conectado"
    { id: "c2", status: "Convite enviado" }, // só alcançou "Convite enviado"
    { id: "c3", status: "Não conectado" }, // nunca saiu de "Não conectado"
  ];
  const historico = [t("c1", "Não conectado", "Convite enviado", "2026-01-01")];
  const statusAtualReal = new Map(contatos.map((c) => [c.id, c.status]));
  const sequencias = agruparHistoricoPorContato(historico, statusAtualReal);
  const sequenciasPorContato = new Map(sequencias.map((s) => [s.contatoId, s]));
  const funil = calcularFunilAcumulado(contatos, sequencias, sequenciasPorContato, [
    ["Não conectado", "Convite enviado"],
    ["Convite enviado", "Conectado"],
  ]);
  assert.equal(funil[0].origem, 3, "todo mundo já alcançou 'Não conectado' (o próprio status inicial)");
  assert.equal(funil[0].convertidos, 2, "c1 e c2 alcançaram 'Convite enviado' (c1 por histórico, c2 pelo status atual)");
  assert.equal(funil[1].origem, 2, "mesmo valor de 'Convertidos' da linha anterior — nunca uma segunda régua");
  assert.equal(
    funil[1].convertidos,
    1,
    "só c1 alcançou 'Conectado' — por INFERÊNCIA (status atual), sem nunca ter uma linha própria da transição",
  );
  assert.equal(funil[1].percentual, 50);
});

test("calcularFunilAcumulado: 'Perdas' continua a régua literal de calcularConversaoEtapa (evidência real de onde a perda aconteceu, nunca inferida)", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Não conectado", "Convite enviado", "2026-01-01"),
    t("c1", "Convite enviado", "Perdido", "2026-01-10"),
  ];
  const statusAtualReal = new Map(contatos.map((c) => [c.id, c.status]));
  const sequencias = agruparHistoricoPorContato(historico, statusAtualReal);
  const sequenciasPorContato = new Map(sequencias.map((s) => [s.contatoId, s]));
  const funil = calcularFunilAcumulado(contatos, sequencias, sequenciasPorContato, [
    ["Convite enviado", "Conectado"],
  ]);
  assert.equal(funil[0].perdas, 1, "perdido exatamente em 'Convite enviado', evidência real no histórico");
});

// ---------------------------------------------------------------------------
// AUDITORIA DE TEMPO POR ETAPA (2026-08-13) — cohort por data de ENTRADA na
// etapa (mesma semântica do funil), zero real vs. ausência já eram
// corretamente distintos (media: null) — testes abaixo travam essa garantia.
// ---------------------------------------------------------------------------

test("calcularTempoPorEtapa: entrada e saída no MESMO instante é um zero REAL (não confundir com 'não calculável')", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-01-01T10:00:00Z" },
    { status: "Em nutrição", data: "2026-01-01T10:00:00Z" },
  ])];
  const [t1] = calcularTempoPorEtapa(seqs);
  assert.equal(t1.media, 0);
  assert.notEqual(t1.media, null, "zero real precisa ser distinto de null (não calculável)");
});

test("calcularTempoPorEtapa: etapa sem NENHUMA saída registrada é 'não calculável' (null), nunca 0", () => {
  const seqs = [seq("c1", [{ status: "Conectado", data: "2026-01-01" }])];
  const [t1] = calcularTempoPorEtapa(seqs);
  assert.equal(t1.media, null);
  assert.equal(t1.emAndamento, 1);
  assert.equal(t1.concluidos, 0);
});

test("calcularTempoPorEtapa: múltiplas entradas na MESMA etapa (reentrada) geram duas medições independentes", () => {
  const seqs = [seq("c1", [
    { status: "Conectado", data: "2026-01-01" },
    { status: "Convite enviado", data: "2026-01-03" }, // 2 dias em Conectado
    { status: "Conectado", data: "2026-01-10" }, // reentra
    { status: "Em nutrição", data: "2026-01-15" }, // 5 dias em Conectado (2ª vez)
  ])];
  const [t1] = calcularTempoPorEtapa(seqs);
  assert.equal(t1.concluidos, 2);
  assert.equal(t1.minimo, 2);
  assert.equal(t1.maximo, 5);
});

test("calcularTempoPorEtapa: período — só considera ENTRADAS na etapa dentro do período (cohort), mesma semântica do funil", () => {
  const seqs = [
    seq("c1", [{ status: "Conectado", data: "2025-01-01" }, { status: "Em nutrição", data: "2025-01-10" }]), // fora do período
    seq("c2", [{ status: "Conectado", data: "2026-08-05" }, { status: "Em nutrição", data: "2026-08-08" }]), // dentro
  ];
  const tempos = calcularTempoPorEtapa(seqs, { desde: new Date("2026-08-01"), ate: new Date("2026-08-31") });
  const conectado = tempos.find((t) => t.status === "Conectado")!;
  assert.equal(conectado.concluidos, 1, "só c2 entrou em Conectado dentro do período");
});

// ---------------------------------------------------------------------------
// Alinhamento do BI ao modelo comercial vigente — "Tempo médio por etapa" não
// pode mostrar régua ANTIGA (situacao.ts, reestruturação de 2026-08-08/11):
// `historico_transicoes_status` é só-acréscimo, uma transição gravada antes da
// reestruturação continua com o `status_novo` literal antigo para sempre.
// ---------------------------------------------------------------------------

test("calcularTempoPorEtapa: status LEGADO (fora da régua oficial vigente) nunca aparece, mesmo com histórico real completo", () => {
  const seqs = [
    seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Respondeu", data: "2026-01-04" }, // régua antiga (pré-reestruturação) — 3 dias em "Convite enviado"
      { status: "Apresentação enviada", data: "2026-01-10" }, // outra grafia legada — 6 dias em "Respondeu"
    ]),
  ];
  const tempos = calcularTempoPorEtapa(seqs);
  assert.ok(tempos.some((t) => t.status === "Convite enviado"), "etapa vigente com dado real precisa continuar aparecendo");
  assert.ok(!tempos.some((t) => t.status === "Respondeu"), "'Respondeu' é da régua linear antiga, substituída em 2026-08-08 — nunca deveria aparecer");
  assert.ok(!tempos.some((t) => t.status === "Apresentação enviada"), "'Apresentação enviada' deixou de ser status oficial em 2026-08-11 — nunca deveria aparecer");
});

test("calcularTempoPorEtapa: contato PARADO (emAndamento) num status legado também não aparece — não é só sobre durações concluídas", () => {
  const seqs = [seq("c1", [{ status: "Oportunidade criada", data: "2026-01-01" }])];
  const tempos = calcularTempoPorEtapa(seqs);
  assert.equal(tempos.length, 0, "'Oportunidade criada' nunca foi status oficial da régua de contato vigente — não deve gerar nenhuma linha, nem em andamento");
});

test("calcularTempoPorEtapa: todas as etapas da régua oficial vigente continuam mensuráveis quando há dado real", () => {
  const seqs = [
    seq("c1", [
      { status: "Não conectado", data: "2026-01-01" },
      { status: "Convite enviado", data: "2026-01-02" },
      { status: "Conectado", data: "2026-01-03" },
      { status: "Em agendamento", data: "2026-01-04" },
      { status: "Agendado", data: "2026-01-05" },
      { status: "Em proposta", data: "2026-01-06" },
      { status: "Ganho", data: "2026-01-07" },
    ]),
  ];
  const tempos = calcularTempoPorEtapa(seqs);
  const statusEncontrados = new Set(tempos.map((t) => t.status));
  for (const s of ["Não conectado", "Convite enviado", "Conectado", "Em agendamento", "Agendado", "Em proposta"]) {
    assert.ok(statusEncontrados.has(s), `${s} é etapa oficial vigente com dado real — precisa continuar aparecendo`);
  }
});

test("calcularCicloComercialMedio: período — só considera contatos cuja PRIMEIRA transição caiu dentro do período", () => {
  const seqs = [
    seq("c1", [{ status: "Não conectado", data: "2025-01-01" }, { status: "Convite enviado", data: "2025-01-05" }]),
    seq("c2", [{ status: "Não conectado", data: "2026-08-01" }, { status: "Convite enviado", data: "2026-08-11" }]),
  ];
  const r = calcularCicloComercialMedio(seqs, { desde: new Date("2026-08-01"), ate: new Date("2026-08-31") });
  assert.equal(r.quantidade, 1);
  assert.equal(r.media, 10);
});

// ---------------------------------------------------------------------------
// AUDITORIA DE BI DE PONTA A PONTA (2026-08-14) — inferência Nível C
// (checkpoint obrigatório), estoque acumulado ≠ coorte datada, e
// Abordagens/Respostas via `interacoes`. Regra de ouro: nunca inventar uma
// DATA a partir do status atual — só a PASSAGEM, quando não há caminho
// alternativo (ESTAGIOS_GARANTIDOS em indicadores.ts).
// ---------------------------------------------------------------------------

test("calcularOrigemAcumuladaEtapa: evidência direta (Nível A) — histórico real conta em 'comprovado', nunca em 'inferidoNivelC'", () => {
  const contatos = [{ id: "c1", status: "Conectado" }];
  const sequencias = new Map([
    ["c1", seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Conectado", data: "2026-01-05" },
    ])],
  ]);
  const r = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  assert.equal(r.comprovado, 1);
  assert.equal(r.inferidoNivelC, 0);
  assert.equal(r.total, 1);
});

test("calcularOrigemAcumuladaEtapa: inferência segura (Nível C) — status atual 'Agendado' comprova passagem por 'Conectado' mesmo SEM linha de histórico específica", () => {
  const contatos = [{ id: "c1", status: "Agendado" }];
  const sequencias = new Map<string, SequenciaContato>(); // nenhum histórico registrado para c1
  const r = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(r.comprovado, 0);
  assert.equal(r.inferidoNivelC, 1, "Agendado -> Conectado é caminho obrigatório, sem alternativa");
  assert.equal(r.total, 1);
});

test("calcularOrigemAcumuladaEtapa: inferência PROIBIDA — 'Em agendamento' NUNCA comprova passagem por 'Em nutrição' (caminho alternativo real: Conectado -> Em agendamento direto)", () => {
  const contatos = [{ id: "c1", status: "Em agendamento" }];
  const sequencias = new Map<string, SequenciaContato>();
  const r = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Em nutrição");
  assert.equal(r.inferidoNivelC, 0, "Em nutrição não é obrigatória a partir de Em agendamento");
  assert.equal(r.total, 0);
});

test("calcularOrigemAcumuladaEtapa: 'Perdido' sem histórico é indeterminado (Nível D) — nunca infere passagem por etapa nenhuma", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const sequencias = new Map<string, SequenciaContato>();
  const r = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(r.total, 0, "status atual 'Perdido' não garante nenhuma etapa anterior, por si só");
});

test("calcularOrigemAcumuladaEtapa: 'Perdido' COM histórico real continua contando em 'comprovado' (o histórico, não o status atual, decide)", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const sequencias = new Map([
    ["c1", seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Perdido", data: "2026-01-10" },
    ])],
  ]);
  const r = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(r.comprovado, 1);
  assert.equal(r.total, 1);
});

test("calcularOrigemAcumuladaEtapa: soma vários contatos em situações distintas — comprovado + inferidoNivelC = total, sempre", () => {
  const contatos = [
    { id: "c1", status: "Conectado" }, // comprovado por histórico
    { id: "c2", status: "Em proposta" }, // inferido (Nível C) — sem histórico
    { id: "c3", status: "Não conectado" }, // nunca alcançou "Conectado"
    { id: "c4", status: "Perdido" }, // indeterminado, sem histórico
  ];
  const sequencias = new Map([
    ["c1", seq("c1", [{ status: "Convite enviado", data: "2026-01-01" }, { status: "Conectado", data: "2026-01-02" }])],
  ]);
  const r = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(r.comprovado, 1);
  assert.equal(r.inferidoNivelC, 1);
  assert.equal(r.total, 2);
  assert.equal(r.comprovado + r.inferidoNivelC, r.total);
});

test("calcularOrigemAcumuladaEtapa + agruparHistoricoPorContato (integração): status LEGADO no histórico ('Em conversa'/'Respondeu', pré-reestruturação) comprova 'Conectado' mesmo sem o literal exato — caso real Carlos Vinicius/FERBASA (2026-08-20): não dá pra 'responder'/estar 'em conversa' sem ter conectado antes", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Convite enviado", "Em conversa", "2026-07-17"),
    t("c1", "Respondeu", "Perdido", "2026-08-20"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const conectado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(conectado.comprovado, 1, "'Em conversa'/'Respondeu' no histórico deveriam comprovar Conectado");
  assert.equal(conectado.total, 1);
});

test("calcularOrigemAcumuladaEtapa: a generalização de status legado só vale para 'Conectado' — nunca para outras etapas ambíguas (ex.: 'Em conversa' legado NUNCA comprova 'Em nutrição' especificamente)", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [t("c1", "Convite enviado", "Em conversa", "2026-07-17")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const nutricao = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Em nutrição");
  assert.equal(nutricao.total, 0, "ambíguo demais para comprovar Em nutrição especificamente");
});

test("calcularOrigemAcumuladaEtapa: status ATUAL ainda legado ('Em conversa', nunca migrado) também comprova Conectado via inferência (Nível C, sem data)", () => {
  const contatos = [{ id: "c1", status: "Em conversa" }];
  const sequencias = new Map<string, SequenciaContato>(); // sem histórico nenhum
  const r = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(r.comprovado, 0);
  assert.equal(r.inferidoNivelC, 1);
  assert.equal(r.total, 1);
});

test("calcularOrigemAcumuladaEtapa: reversão (engano corrigido) — nunca conta como alcançado hoje, mesmo com uma linha real de histórico comprovando a passagem no passado", () => {
  const contatos = [{ id: "c1", status: "Não conectado" }];
  const historico = [
    t("c1", "Não conectado", "Convite enviado", "2026-08-01"),
    t("c1", "Convite enviado", "Não conectado", "2026-08-02"), // engano corrigido
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  assert.equal(convites.comprovado, 0, "a passagem foi revertida — não deveria contar mais em 'comprovado'");
  assert.equal(convites.total, 0);
});

test("calcularOrigemAcumuladaEtapa: reversão seguida de perda real — a perda é atribuída à etapa onde o contato REALMENTE estava, a etapa desfeita antes de perder nunca conta", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Não conectado", "Convite enviado", "2026-08-01"),
    t("c1", "Convite enviado", "Não conectado", "2026-08-02"), // engano corrigido, ANTES da perda
    t("c1", "Não conectado", "Perdido", "2026-08-03"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  assert.equal(
    convites.comprovado,
    0,
    "revertido antes de perder — 'Convite enviado' nunca chegou a valer, mesmo com a linha real no histórico",
  );
});

test("calcularOrigemAcumuladaEtapa: perda SEM reversão prévia (pico real preservado) continua contando normalmente — só uma reversão explícita invalida", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Convite enviado", "Conectado", "2026-01-05"),
    t("c1", "Conectado", "Perdido", "2026-01-10"), // perdido depois de Conectado, sem retroceder antes
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const conectado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(conectado.comprovado, 1, "chegou a 'Conectado' de verdade e nunca foi desfeito antes de perder");
});

test("calcularOrigemAcumuladaEtapa: nunca lança e devolve zerado sem contatos", () => {
  assert.doesNotThrow(() => calcularOrigemAcumuladaEtapa([], new Map(), "Conectado"));
  const r = calcularOrigemAcumuladaEtapa([], new Map(), "Conectado");
  assert.deepEqual(r, { comprovado: 0, inferidoNivelC: 0, total: 0 });
});

// ---------------------------------------------------------------------------
// calcularEntradasEtapaNoPeriodo (2026-08-20) — achado real: os cards "Em
// agendamento"/"Em proposta"/"Contatos perdidos" da aba Funil & Conversão
// exibiam o rótulo do período selecionado ("Últimos 30 dias" etc.) mas
// contavam sempre o estoque atual (status vivo), ignorando `desde`/`ate` por
// completo — o filtro de período nunca chegava a essas 3 métricas.
// ---------------------------------------------------------------------------

test("calcularEntradasEtapaNoPeriodo: primeira passagem real por 'Em agendamento' DENTRO do período conta", () => {
  const contatos = [{ id: "c1", status: "Em agendamento" }];
  const historico = [t("c1", "Conectado", "Em agendamento", "2026-08-10")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Em agendamento",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 1);
  assert.equal(r.totalSnapshot, 1);
  assert.equal(r.semDataConhecida, 0);
});

test("calcularEntradasEtapaNoPeriodo: passagem real ANTES do período não conta em noPeriodo, mas conta no total (snapshot)", () => {
  const contatos = [{ id: "c1", status: "Em agendamento" }];
  const historico = [t("c1", "Conectado", "Em agendamento", "2026-07-01")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Em agendamento",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 0);
  assert.equal(r.totalSnapshot, 1);
});

test("calcularEntradasEtapaNoPeriodo: status atual 'Perdido' sem NENHUMA linha de histórico vira semDataConhecida — nunca soma em nenhum período (nunca inventa a data da perda)", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const sequencias = new Map<string, SequenciaContato>();
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Perdido",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 0);
  assert.equal(r.totalSnapshot, 1);
  assert.equal(r.semDataConhecida, 1);
});

test("calcularEntradasEtapaNoPeriodo: 'Perdido' COM histórico real da transição conta no período de fato", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [t("c1", "Convite enviado", "Perdido", "2026-08-15")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Perdido",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 1);
  assert.equal(r.semDataConhecida, 0);
});

test("calcularEntradasEtapaNoPeriodo: nunca lança e devolve zerado sem contatos", () => {
  assert.doesNotThrow(() =>
    calcularEntradasEtapaNoPeriodo([], new Map(), "Conectado", new Date("2026-08-01"), new Date("2026-08-31")),
  );
  const r = calcularEntradasEtapaNoPeriodo(
    [],
    new Map(),
    "Conectado",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.deepEqual(r, { noPeriodo: 0, totalSnapshot: 0, semDataConhecida: 0 });
});

// ---------------------------------------------------------------------------
// filtrarContatosQueAlcancaramEtapaNoPeriodo — fonte única do drill-down por
// trás dos cards "Em nutrição"/"Em agendamento"/"Em proposta"/"Contatos
// perdidos" (indicadores-comerciais.tsx): a LISTA de contatos, nunca só a
// contagem, e sempre o mesmo tamanho de calcularEntradasEtapaNoPeriodo(...).noPeriodo
// (que delega para esta função — nunca duas réguas para a mesma pergunta).
// ---------------------------------------------------------------------------

test("filtrarContatosQueAlcancaramEtapaNoPeriodo: devolve só quem tem passagem real DENTRO do período, no mesmo tamanho de calcularEntradasEtapaNoPeriodo", () => {
  const contatos = [
    { id: "c1", status: "Em nutrição" },
    { id: "c2", status: "Em nutrição" },
  ];
  const historico = [
    t("c1", "Conectado", "Em nutrição", "2026-08-10"), // dentro do período
    t("c2", "Conectado", "Em nutrição", "2025-01-01"), // fora do período
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const desde = new Date("2026-08-01");
  const ate = new Date("2026-08-31");
  const lista = filtrarContatosQueAlcancaramEtapaNoPeriodo(contatos, sequencias, "Em nutrição", desde, ate);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].contato.id, "c1");
  const resumo = calcularEntradasEtapaNoPeriodo(contatos, sequencias, "Em nutrição", desde, ate);
  assert.equal(lista.length, resumo.noPeriodo, "a lista nunca pode divergir do número do card");
});

test("filtrarContatosQueAlcancaramEtapaNoPeriodo: 'sem data conhecida' (Nível C, inferido) nunca entra na lista de um período específico", () => {
  const contatos = [{ id: "c1", status: "Agendado" }]; // infere 'Conectado' via ESTAGIOS_GARANTIDOS, sem data
  const sequencias = new Map<string, SequenciaContato>();
  const lista = filtrarContatosQueAlcancaramEtapaNoPeriodo(
    contatos,
    sequencias,
    "Conectado",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(lista.length, 0, "nunca inventa uma data para encaixar o inferido num período");
});

test("filtrarContatosQueAlcancaramEtapaNoPeriodo: nunca lança e devolve lista vazia sem contatos", () => {
  assert.doesNotThrow(() =>
    filtrarContatosQueAlcancaramEtapaNoPeriodo([], new Map(), "Conectado", new Date("2026-08-01"), new Date("2026-08-31")),
  );
  assert.deepEqual(
    filtrarContatosQueAlcancaramEtapaNoPeriodo([], new Map(), "Conectado", new Date("2026-08-01"), new Date("2026-08-31")),
    [],
  );
});

test("calcularTaxaPercentual: denominador zero devolve null (nunca 0%/NaN/Infinity — ausência de base ≠ 0% real)", () => {
  assert.equal(calcularTaxaPercentual(5, 0), null);
  assert.equal(calcularTaxaPercentual(0, 0), null);
});

test("calcularTaxaPercentual: cálculo normal", () => {
  assert.equal(calcularTaxaPercentual(1, 4), 25);
});

// ---------------------------------------------------------------------------
// Abordagens/Respostas via `interacoes` (Seção 2 da auditoria) — Nível A
// puro (evento e timestamp já são reais). Vocabulário canônico reaproveitado
// de modeloComercial.ts (nunca duplicado).
// ---------------------------------------------------------------------------

test("contarEventosComerciais: conta ocorrências (não contatos únicos) do vocabulário canônico, dentro do período", () => {
  const interacoes = [
    { tipo: "abordagem_comercial_enviada", data: "2026-08-05" },
    { tipo: "apresentacao_enviada", data: "2026-08-06" },
    { tipo: "follow_up_abordagem_enviado", data: "2026-08-07" }, // follow-up, nunca conta como abordagem
    { tipo: "resposta_recebida", data: "2026-08-08" },
  ];
  const abordagens = contarEventosComerciais(interacoes, EVENTOS_ABORDAGEM, {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  });
  const respostas = contarEventosComerciais(interacoes, EVENTOS_RESPOSTA, {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  });
  assert.equal(abordagens, 2);
  assert.equal(respostas, 1);
});

test("contarEventosComerciais: reconhece alias legado (não-canônico) do mesmo evento", () => {
  const interacoes = [{ tipo: "Respondeu", data: "2026-08-05" }]; // alias de resposta_recebida
  const n = contarEventosComerciais(interacoes, EVENTOS_RESPOSTA);
  assert.equal(n, 1);
});

test("contarEventosComerciais: fora do período informado nunca conta", () => {
  const interacoes = [{ tipo: "abordagem_comercial_enviada", data: "2025-01-01" }];
  const n = contarEventosComerciais(interacoes, EVENTOS_ABORDAGEM, {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  });
  assert.equal(n, 0);
});

test("contarEventosComerciais: lista vazia nunca lança e devolve zero", () => {
  assert.doesNotThrow(() => contarEventosComerciais([], EVENTOS_ABORDAGEM));
  assert.equal(contarEventosComerciais([], EVENTOS_ABORDAGEM), 0);
});
