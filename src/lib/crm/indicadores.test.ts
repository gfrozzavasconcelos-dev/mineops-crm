import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agruparHistoricoPorContato,
  calcularConversaoEtapa,
  calcularFunilCompleto,
  calcularTempoPermanenciaPorEtapa,
  formatarDuracaoDias,
  calcularCicloComercialMedio,
  calcularResolucoesCadencia,
  calcularMedianaAtrasoResolucaoCadencia,
  calcularEvolucaoResolucaoCadencia,
  calcularHistoricoPorPeriodo,
  contarTotalPerdidosUnicos,
  contarPerdasPorMotivo,
  contarOportunidadesPerdidasUnicas,
  contarOportunidadesPerdidasPorMotivo,
  contarNegociosEncerradosUnicos,
  contarNegociosEncerradosPorMotivo,
  contatoAlcancouAbordagemBI,
  calcularContatosAbordados,
  calcularOrigemAcumuladaEtapa,
  contarEstoqueAtualPorEtapa,
  calcularFunilEstoqueAtual,
  contatoContaNaEtapaAtual,
  CADENCIA_ATIVA,
  identificarReversoesDeEtapa,
  calcularEntradasEtapaNoPeriodo,
  dataEntradaEtapaAtual,
  filtrarContatosQueAlcancaramEtapa,
  filtrarContatosQueAlcancaramEtapaNoPeriodo,
  filtrarContatosPerdidosAtuais,
  filtrarContatosPerdidosAtuaisNoPeriodo,
  calcularPerdidosAtuais,
  contarEventosComerciais,
  calcularTaxaPercentual,
  calcularCoberturaHistorico,
  contarContatosPorStatusAtual,
  calcularMedianaDiasEntreEventos,
  calcularEvolucaoEntradasEtapa,
  EVENTOS_ABORDAGEM,
  EVENTOS_RESPOSTA,
  STATUS_ABORDADO_BI,
  type TransicaoStatus,
  type SequenciaContato,
} from "./indicadores.ts";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao.ts";

function t(
  contatoId: string,
  statusAnterior: string | null,
  statusNovo: string,
  data: string,
  extra?: { id?: string; anula_transicao_id?: string | null; origem_alteracao?: string | null },
): TransicaoStatus {
  return {
    contato_id: contatoId,
    status_anterior: statusAnterior,
    status_novo: statusNovo,
    data_transicao: data,
    ...extra,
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

// ---------------------------------------------------------------------------
// Histórico comercial efetivo — correção operacional (2026-09-01)
//
// `anula_transicao_id` é a única marca de correção; sua ausência (todo dado
// hoje em produção, e todo dado legado) sempre significa "evento comercial
// normal" — nunca uma inferência. Ver `resolverTransicoesEfetivas` em
// indicadores.ts.
// ---------------------------------------------------------------------------

test("Caso 1 — desfazer puro (A→B→A marcado como correção): B nunca conta como passagem, nenhuma reversão, nenhum tempo artificial em B", () => {
  const r1 = t("c1", "Em nutrição", "Conectado", "2026-01-01T10:00:00Z", { id: "r1" });
  const r2 = t("c1", "Conectado", "Em nutrição", "2026-01-01T10:02:00Z", {
    id: "r2",
    anula_transicao_id: "r1",
  });
  const seqs = agruparHistoricoPorContato([r1, r2]);
  // Nenhum evento comercial efetivo: nada aconteceu de fato.
  assert.deepEqual(seqs[0].eventos, []);
});

test("Caso 1b — desfazer puro precedido de um evento real: a continuidade em A não quebra e nenhum evento fantasma aparece", () => {
  const historico = [
    t("c1", null, "Em nutrição", "2026-01-01T00:00:00Z", { id: "r0" }),
    t("c1", "Em nutrição", "Conectado", "2026-01-05T10:00:00Z", { id: "r1" }),
    t("c1", "Conectado", "Em nutrição", "2026-01-05T10:02:00Z", {
      id: "r2",
      anula_transicao_id: "r1",
    }),
    t("c1", "Em nutrição", "Reunião marcada", "2026-01-10T00:00:00Z", { id: "r3" }),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["Em nutrição", "Reunião marcada"],
  );
});

test("Caso 2 — correção para outro destino (A→B→C, B foi engano): efetivo é A→C na data da correção, nunca duas conversões reais", () => {
  const r1 = t("c1", "Em nutrição", "Conectado", "2026-01-01T10:00:00Z", { id: "r1" });
  const r2 = t("c1", "Conectado", "Reunião marcada", "2026-01-01T10:05:00Z", {
    id: "r2",
    anula_transicao_id: "r1",
  });
  const seqs = agruparHistoricoPorContato([r1, r2]);
  // Sem nenhum evento real anterior conhecido para "Em nutrição" neste lote (a
  // linha original A→B foi excluída, seu timestamp descartado com ela — nunca
  // inventamos quando "Em nutrição" realmente começou), ambos os lados da
  // transição efetiva usam a data da CORREÇÃO — mesma convenção já aplicada a
  // qualquer linha que revele "status_anterior" sem uma entrada própria
  // anterior (ver teste FERBASA acima). Nunca inventa uma data anterior.
  assert.deepEqual(
    seqs[0].eventos.map((e) => `${e.status}@${e.data}`),
    ["Em nutrição@2026-01-01T10:05:00Z", "Reunião marcada@2026-01-01T10:05:00Z"],
  );
});

test("Caso 2b — correção para outro destino, com um evento real anterior já conhecido: a data real da primeira passagem NUNCA é sobrescrita, só a entrada no destino usa a data da correção", () => {
  const historico = [
    t("c1", null, "Em nutrição", "2026-01-01T00:00:00Z", { id: "r0" }),
    t("c1", "Em nutrição", "Conectado", "2026-01-05T10:00:00Z", { id: "r1" }),
    t("c1", "Conectado", "Reunião marcada", "2026-01-05T10:05:00Z", {
      id: "r2",
      anula_transicao_id: "r1",
    }),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => `${e.status}@${e.data}`),
    ["Em nutrição@2026-01-01T00:00:00Z", "Reunião marcada@2026-01-05T10:05:00Z"],
  );
});

test("Caso 3 — reversão real (A→B→A SEM correção explícita) continua contando integralmente, mesmo rápida", () => {
  const historico = [
    t("c1", "Em nutrição", "Conectado", "2026-01-01T10:00:00Z", { id: "r1" }),
    t("c1", "Conectado", "Em nutrição", "2026-01-01T10:02:00Z", { id: "r2" }),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["Em nutrição", "Conectado", "Em nutrição"],
  );
});

test("Caso 4 — proximidade temporal sozinha NUNCA classifica como correção (sem anula_transicao_id, idêntico ao Caso 3)", () => {
  const historico = [
    t("c1", "Em nutrição", "Conectado", "2026-01-01T10:00:00.000Z", { id: "r1" }),
    t("c1", "Conectado", "Em nutrição", "2026-01-01T10:00:01.000Z", { id: "r2" }),
  ];
  const semClassificacao = agruparHistoricoPorContato(historico);
  const comAnulaExplicita = agruparHistoricoPorContato([
    historico[0],
    { ...historico[1], anula_transicao_id: "r1" },
  ]);
  assert.deepEqual(
    semClassificacao[0].eventos.map((e) => e.status),
    ["Em nutrição", "Conectado", "Em nutrição"],
  );
  assert.notDeepEqual(semClassificacao[0].eventos, comAnulaExplicita[0].eventos);
});

test("correções em cadeia: A→B (corrigida) →B→C (também corrigida) →C→D real resolve para A→D, nunca A→B→C→D", () => {
  const historico = [
    t("c1", "A", "B", "2026-01-01T10:00:00Z", { id: "r1" }),
    t("c1", "B", "C", "2026-01-01T10:01:00Z", { id: "r2", anula_transicao_id: "r1" }),
    t("c1", "C", "D", "2026-01-01T10:02:00Z", { id: "r3", anula_transicao_id: "r2" }),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["A", "D"],
  );
});

test("correção seguida de uma mudança real nova: só a mudança real conta além do efetivo A→C", () => {
  const historico = [
    t("c1", "A", "B", "2026-01-01T10:00:00Z", { id: "r1" }),
    t("c1", "B", "C", "2026-01-01T10:01:00Z", { id: "r2", anula_transicao_id: "r1" }),
    t("c1", "C", "E", "2026-01-05T00:00:00Z", { id: "r3" }),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["A", "C", "E"],
  );
});

test("anula_transicao_id apontando para um id fora do lote carregado nunca trava: cai para o status_anterior bruto (fail-safe)", () => {
  const historico = [
    t("c1", "A", "B", "2026-01-01T10:00:00Z", {
      id: "r2",
      anula_transicao_id: "id-inexistente",
    }),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["A", "B"],
  );
});

test("dado legado sem `id`/`anula_transicao_id` (todo histórico real hoje) produz resultado IDÊNTICO ao comportamento anterior à correção operacional", () => {
  const historico = [
    t("c1", null, "Convite enviado", "2026-01-01"),
    t("c1", "Convite enviado", "Conectado", "2026-01-05"),
    t("c1", "Conectado", "Em nutrição", "2026-01-06"),
    t("c1", "Em nutrição", "Conectado", "2026-01-06"),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs[0].eventos.map((e) => e.status),
    ["Convite enviado", "Conectado", "Em nutrição", "Conectado"],
  );
});

test("correção não vaza entre contatos diferentes mesmo com ids coincidentes por acaso", () => {
  const historico = [
    t("c1", "A", "B", "2026-01-01T10:00:00Z", { id: "r1" }),
    t("c1", "B", "A", "2026-01-01T10:02:00Z", { id: "r2", anula_transicao_id: "r1" }),
    t("c2", "A", "B", "2026-01-01T10:00:00Z", { id: "r1" }),
    t("c2", "B", "A", "2026-01-01T10:02:00Z", { id: "r2" }), // c2: SEM correção explícita — reversão real
  ];
  const seqs = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  assert.deepEqual(seqs.get("c1")!.eventos, []);
  assert.deepEqual(
    seqs.get("c2")!.eventos.map((e) => e.status),
    ["A", "B", "A"],
  );
});

test("calcularOrigemAcumuladaEtapa + agruparHistoricoPorContato (integração): contato Perdido cuja única linha de histórico pula direto de 'Convite enviado' conta em 'comprovado' para Convites enviados E para Aceites/Conectado quando aplicável (caso real FERBASA)", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [t("c1", "Convite enviado", "Perdido", "2026-03-01")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  assert.equal(
    convites.comprovado,
    1,
    "convite enviado deveria contar mesmo com o contato hoje Perdido",
  );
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

// ---------------------------------------------------------------------------
// "Contatos perdidos" — estoque atual (filtrarContatosPerdidosAtuais /
// calcularPerdidosAtuais) vs coorte histórica "já alcançou Perdido alguma
// vez" (filtrarContatosQueAlcancaramEtapa, inalterada). Causa raiz real
// (bug reportado): a página /estagio-funil?etapa=Perdido usava a coorte
// histórica sozinha, mostrando contatos reativados (status atual diferente
// de "Perdido"). As duas populações nunca são a mesma lista — ver comentário
// em indicadores.ts.
// ---------------------------------------------------------------------------

test("filtrarContatosPerdidosAtuais: status atual 'Perdido' aparece no estoque atual", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [t("c1", "Convite enviado", "Perdido", "2026-03-01")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const atuais = filtrarContatosPerdidosAtuais(contatos, sequencias);
  assert.equal(atuais.length, 1);
  assert.equal(atuais[0].contato.id, "c1");
  assert.equal(atuais[0].comprovado, true);
  assert.equal(atuais[0].data, "2026-03-01");
});

for (const statusReativado of ["Em nutrição", "Conectado", "Não conectado"]) {
  test(`filtrarContatosPerdidosAtuais: foi Perdido no passado, hoje '${statusReativado}' — NÃO aparece no estoque atual`, () => {
    // Status atual vem do próprio registro de contato (`contatos[].status`),
    // igual ao dado real do Supabase — mesma fonte usada por
    // /perdidos-apos-agendamento (`item.contato.status`).
    const contatos = [{ id: "c1", status: statusReativado }];
    const historico = [
      t("c1", "Convite enviado", "Perdido", "2026-03-01"),
      t("c1", "Perdido", statusReativado, "2026-04-01"),
    ];
    const sequencias = new Map(
      agruparHistoricoPorContato(historico, new Map([["c1", statusReativado]])).map((s) => [
        s.contatoId,
        s,
      ]),
    );
    const atuais = filtrarContatosPerdidosAtuais(contatos, sequencias);
    assert.deepEqual(atuais, []);
  });
}

test("filtrarContatosQueAlcancaramEtapa('Perdido'): reativação NUNCA apaga o histórico da perda anterior — coorte histórica continua íntegra para métricas como /perdidos-apos-agendamento", () => {
  const contatos = [{ id: "c1", status: "Em nutrição" }];
  const historico = [
    t("c1", "Convite enviado", "Perdido", "2026-03-01"),
    t("c1", "Perdido", "Em nutrição", "2026-04-01"),
  ];
  const sequencias = new Map(
    agruparHistoricoPorContato(historico, new Map([["c1", "Em nutrição"]])).map((s) => [
      s.contatoId,
      s,
    ]),
  );
  const jaAlcancou = filtrarContatosQueAlcancaramEtapa(contatos, sequencias, "Perdido");
  assert.equal(
    jaAlcancou.length,
    1,
    "a passagem por Perdido continua real e comprovada no histórico",
  );
  assert.equal(jaAlcancou[0].comprovado, true);
  assert.equal(
    jaAlcancou[0].data,
    "2026-03-01",
    "a data real da perda anterior nunca é apagada pela reativação",
  );
});

test("filtrarContatosPerdidosAtuais/filtrarContatosQueAlcancaramEtapa: mesmo contato, duas perguntas diferentes — nunca a mesma lista para quem foi reativado", () => {
  const contatos = [{ id: "c1", status: "Conectado" }];
  const historico = [
    t("c1", "Convite enviado", "Perdido", "2026-03-01"),
    t("c1", "Perdido", "Conectado", "2026-04-01"),
  ];
  const sequencias = new Map(
    agruparHistoricoPorContato(historico, new Map([["c1", "Conectado"]])).map((s) => [
      s.contatoId,
      s,
    ]),
  );
  assert.equal(filtrarContatosQueAlcancaramEtapa(contatos, sequencias, "Perdido").length, 1);
  assert.equal(filtrarContatosPerdidosAtuais(contatos, sequencias).length, 0);
});

test("filtrarContatosPerdidosAtuais: nunca perde quem está Perdido sem nenhuma linha de histórico específica (Nível C, inferido) — mesma contagem de contarTotalPerdidosUnicos", () => {
  const contatos = [
    { id: "c1", status: "Perdido" }, // sem nenhuma linha em `historico`
    { id: "c2", status: "Em nutrição" },
  ];
  const sequencias = new Map(agruparHistoricoPorContato([]).map((s) => [s.contatoId, s]));
  const atuais = filtrarContatosPerdidosAtuais(contatos, sequencias);
  assert.equal(atuais.length, 1);
  assert.equal(
    atuais[0].comprovado,
    false,
    "sem histórico, é Nível C — inferido, nunca uma data inventada",
  );
  assert.equal(atuais[0].data, null);
  assert.equal(
    atuais.length,
    contarTotalPerdidosUnicos(contatos),
    "estoque atual via histórico == contagem simples por status atual",
  );
});

test("calcularPerdidosAtuais: filtro de período NUNCA transforma estoque atual em coorte — perdido dentro do período mas reativado depois some de 'noPeriodo' também, não só de 'totalSnapshot'", () => {
  const contatos = [{ id: "c1", status: "Não conectado" }];
  const historico = [
    t("c1", "Convite enviado", "Perdido", "2026-03-15"), // dentro do período abaixo
    t("c1", "Perdido", "Não conectado", "2026-04-01"),
  ];
  const sequencias = new Map(
    agruparHistoricoPorContato(historico, new Map([["c1", "Não conectado"]])).map((s) => [
      s.contatoId,
      s,
    ]),
  );
  const resultado = calcularPerdidosAtuais(
    contatos,
    sequencias,
    new Date("2026-03-01"),
    new Date("2026-03-31"),
  );
  assert.equal(
    resultado.totalSnapshot,
    0,
    "não está mais Perdido hoje — nunca conta no estoque, mesmo com uma perda real dentro do período",
  );
  assert.equal(
    resultado.noPeriodo,
    0,
    "período nunca vira uma segunda régua que ressuscita quem foi reativado",
  );
});

test("calcularPerdidosAtuais: contato Perdido hoje, com a perda datada dentro do período, conta em ambos noPeriodo e totalSnapshot", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [t("c1", "Convite enviado", "Perdido", "2026-03-15")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const resultado = calcularPerdidosAtuais(
    contatos,
    sequencias,
    new Date("2026-03-01"),
    new Date("2026-03-31"),
  );
  assert.equal(resultado.totalSnapshot, 1);
  assert.equal(resultado.noPeriodo, 1);
  assert.equal(resultado.semDataConhecida, 0);
});

test("filtrarContatosPerdidosAtuaisNoPeriodo: nunca inclui quem só tem status atual como evidência (Nível C, sem data) — mesma régua de nunca inventar data", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const sequencias = new Map(agruparHistoricoPorContato([]).map((s) => [s.contatoId, s]));
  const noPeriodo = filtrarContatosPerdidosAtuaisNoPeriodo(
    contatos,
    sequencias,
    new Date("2026-01-01"),
    new Date("2026-12-31"),
  );
  assert.deepEqual(noPeriodo, []);
});

test("Perdido de Contato/Oportunidade e Encerrado de Negócio continuam populações independentes — a correção do estoque atual de Contato nunca toca as outras duas", () => {
  const oportunidades = [{ etapa: "Perdido" }, { etapa: "Ganho" }, { etapa: "Em andamento" }];
  const negocios = [{ status: "Encerrado" }, { status: "Ativo" }];
  assert.equal(contarOportunidadesPerdidasUnicas(oportunidades), 1);
  assert.equal(contarNegociosEncerradosUnicos(negocios), 1);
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

test("calcularConversaoEtapa: sem nenhum contato na etapa de origem, retorna zerado sem dividir por zero (percentual null, nunca 0 — 'sem base' não é '0%')", () => {
  const r = calcularConversaoEtapa([], "Convite enviado", "Respondeu");
  assert.deepEqual(r, {
    de: "Convite enviado",
    para: "Respondeu",
    origem: 0,
    convertidos: 0,
    percentual: null,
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

test("contarNegociosEncerradosUnicos: conta status 'Encerrado' normalizado — inclui o legado 'Perdida', nunca 'Ativo'/'Em renovação'", () => {
  const negocios = [
    { status: "Encerrado", perda_motivos: ["concorrente"] },
    { status: "Perdida", perda_motivos: [] }, // legado -> Encerrado
    { status: "Em negociação", perda_motivos: [] }, // legado -> Ativo, nunca conta
  ];
  assert.equal(contarNegociosEncerradosUnicos(negocios), 2);
});

test("contarNegociosEncerradosPorMotivo: conta ocorrências, mesmo padrão das demais entidades", () => {
  const negocios = [
    { status: "Encerrado", perda_motivos: ["projeto_suspenso"] },
    { status: "Perdida", perda_motivos: ["projeto_suspenso", "saiu_da_empresa"] }, // legado -> Encerrado
    { status: "Ativo", perda_motivos: ["projeto_suspenso"] }, // não é Encerrado — nunca conta
  ];
  const porMotivo = contarNegociosEncerradosPorMotivo(negocios);
  assert.equal(porMotivo.projeto_suspenso, 2);
  assert.equal(porMotivo.saiu_da_empresa, 1);
});

test("contatos/oportunidades perdidos e negócios encerrados NUNCA se somam numa única contagem (entidades distintas)", () => {
  const contatos = [{ status: "Perdido", perda_motivos: [] }];
  const oportunidades = [
    { etapa: "Perdido", perda_motivos: [] },
    { etapa: "Perdido", perda_motivos: [] },
  ];
  const negocios = [
    { status: "Encerrado", perda_motivos: [] },
    { status: "Encerrado", perda_motivos: [] },
    { status: "Encerrado", perda_motivos: [] },
  ];
  assert.equal(contarTotalPerdidosUnicos(contatos), 1);
  assert.equal(contarOportunidadesPerdidasUnicas(oportunidades), 2);
  assert.equal(contarNegociosEncerradosUnicos(negocios), 3);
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

function seq(contatoId: string, eventos: SequenciaContato["eventos"]): SequenciaContato {
  return { contatoId, statusAtual: eventos[eventos.length - 1].status, eventos };
}

test("calcularContatosAbordados: primeira transição para Em nutrição+ DENTRO do período conta, mesmo contato cadastrado há meses (created_at nunca é consultado)", () => {
  const contatos = [{ id: "c1", status: "Em nutrição" }];
  const sequencias = new Map([
    [
      "c1",
      seq("c1", [
        { status: "Não conectado", data: "2025-01-01" }, // cadastro antigo — irrelevante
        { status: "Convite enviado", data: "2025-01-02" },
        { status: "Em nutrição", data: "2026-08-05" }, // dentro do período
      ]),
    ],
  ]);
  const r = calcularContatosAbordados(
    contatos,
    sequencias,
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 1);
  assert.equal(r.totalSnapshot, 1);
  assert.equal(r.semDataConhecida, 0);
});

test("calcularContatosAbordados: entrou em nutrição ANTES do período não conta no período, mas conta no total (snapshot)", () => {
  const contatos = [{ id: "c1", status: "Em nutrição" }];
  const sequencias = new Map([["c1", seq("c1", [{ status: "Em nutrição", data: "2025-01-01" }])]]);
  const r = calcularContatosAbordados(
    contatos,
    sequencias,
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 0);
  assert.equal(r.totalSnapshot, 1);
});

test("calcularContatosAbordados: contato ainda 'Convite enviado' nunca conta, em nenhum período (nem no total)", () => {
  const contatos = [{ id: "c1", status: "Convite enviado" }];
  const sequencias = new Map<string, SequenciaContato>();
  const r = calcularContatosAbordados(
    contatos,
    sequencias,
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 0);
  assert.equal(r.totalSnapshot, 0);
});

test("calcularContatosAbordados: status já abordado mas sem sequência conhecida (sem histórico algum) vira 'semDataConhecida', nunca soma no período nem é descartado em silêncio", () => {
  const contatos = [{ id: "c1", status: "Agendado" }];
  const sequencias = new Map<string, SequenciaContato>(); // nenhum histórico para c1
  const r = calcularContatosAbordados(
    contatos,
    sequencias,
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.totalSnapshot, 1);
  assert.equal(r.noPeriodo, 0);
  assert.equal(r.semDataConhecida, 1);
});

test("calcularContatosAbordados: filtro por empresa é responsabilidade de quem chama (passar só os contatos já filtrados) — a função nunca cruza empresa por si só", () => {
  const contatosDaEmpresaX = [{ id: "c1", status: "Em nutrição" }];
  const sequencias = new Map([["c1", seq("c1", [{ status: "Em nutrição", data: "2026-08-10" }])]]);
  const r = calcularContatosAbordados(
    contatosDaEmpresaX,
    sequencias,
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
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
  const r = calcularContatosAbordados(
    contatos,
    sequencias,
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 1);
  assert.equal(r.totalSnapshot, 3);
  assert.equal(r.semDataConhecida, 1);
});

// ---------------------------------------------------------------------------
// FUNIL DO ESTOQUE ATUAL (auditoria de fechamento da cadência, 2026-09-04,
// TERCEIRA revisão — regra de negócio redefinida pelo usuário): para o funil
// de "Todo o período" de Performance Comercial, a fonte é SOMENTE
// `contatos.status`, nunca histórico/evento antigo/regressão. Causa-raiz
// corrigida aqui: a rodada anterior (evento histórico real prevalece)
// produzia "Agendado: 4"/"Em proposta: 3" mesmo com ZERO contatos atualmente
// nesses status — pergunta errada para este funil especificamente (embora
// continue certa para outras perguntas históricas, ver
// calcularOrigemAcumuladaEtapa/calcularConversaoEtapa acima, ainda usadas por
// "Contatos perdidos"/"Perdidos após agendamento"/coorte datada).
// ---------------------------------------------------------------------------

test("contarEstoqueAtualPorEtapa: status 'Não conectado' conta SÓ em 'Não conectado'", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "Não conectado" }]);
  assert.equal(contagem.get("Não conectado"), 1);
  assert.equal(contagem.get("Convite enviado"), 0);
  assert.equal(contagem.get("Conectado"), 0);
});

test("contarEstoqueAtualPorEtapa: status 'Convite enviado' conta em 'Não conectado' e 'Convite enviado' — nunca em 'Conectado' ou além", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "Convite enviado" }]);
  assert.equal(contagem.get("Não conectado"), 1);
  assert.equal(contagem.get("Convite enviado"), 1);
  assert.equal(contagem.get("Conectado"), 0);
  assert.equal(contagem.get("Em nutrição"), 0);
});

test("contarEstoqueAtualPorEtapa: status 'Conectado' conta em Não conectado/Convite enviado/Conectado — nunca em Em nutrição ou além", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "Conectado" }]);
  assert.equal(contagem.get("Convite enviado"), 1);
  assert.equal(contagem.get("Conectado"), 1);
  assert.equal(contagem.get("Em nutrição"), 0);
});

test("contarEstoqueAtualPorEtapa: status 'Em nutrição' conta até Em nutrição — nunca em Em agendamento ou além", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "Em nutrição" }]);
  assert.equal(contagem.get("Conectado"), 1);
  assert.equal(contagem.get("Em nutrição"), 1);
  assert.equal(contagem.get("Em agendamento"), 0);
});

test("contarEstoqueAtualPorEtapa: status 'Em agendamento' conta até Em agendamento — nunca em Agendado ou além", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "Em agendamento" }]);
  assert.equal(contagem.get("Em nutrição"), 1);
  assert.equal(contagem.get("Em agendamento"), 1);
  assert.equal(contagem.get("Agendado"), 0);
  assert.equal(contagem.get("Em proposta"), 0);
});

test("contarEstoqueAtualPorEtapa: status 'Agendado' conta até Agendado — nunca em Em proposta", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "Agendado" }]);
  assert.equal(contagem.get("Em agendamento"), 1);
  assert.equal(contagem.get("Agendado"), 1);
  assert.equal(contagem.get("Em proposta"), 0);
});

test("contarEstoqueAtualPorEtapa: status 'Em proposta' conta em TODAS as 7 etapas (topo da cadência ativa)", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "Em proposta" }]);
  for (const etapa of CADENCIA_ATIVA)
    assert.equal(contagem.get(etapa), 1, `deveria contar em ${etapa}`);
});

test("contarEstoqueAtualPorEtapa: status 'Perdido' NÃO conta em NENHUMA etapa da cadência ativa — nunca reconstruído via histórico/trajetória", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "Perdido" }]);
  for (const etapa of CADENCIA_ATIVA)
    assert.equal(contagem.get(etapa), 0, `Perdido não deveria contar em ${etapa}`);
});

test("contarEstoqueAtualPorEtapa: status posterior implica TODAS as anteriores — nunca uma etapa anterior implica uma posterior (assimetria fundamental)", () => {
  const posterior = contarEstoqueAtualPorEtapa([{ status: "Em agendamento" }]);
  assert.equal(posterior.get("Conectado"), 1, "Em agendamento implica Conectado");
  const anterior = contarEstoqueAtualPorEtapa([{ status: "Conectado" }]);
  assert.equal(anterior.get("Em agendamento"), 0, "Conectado NUNCA implica Em agendamento");
});

test("TESTE CRÍTICO — histórico mostra 'Em proposta' mas status ATUAL é 'Em agendamento': conta em Convite enviado/Conectado/Em nutrição/Em agendamento, NÃO conta em Agendado/Em proposta (histórico antigo/regressão NUNCA altera o resultado deste funil)", () => {
  // O histórico aqui é irrelevante por construção — contarEstoqueAtualPorEtapa
  // nem recebe `sequenciasPorContato`, só o status atual do contato.
  const contatos = [{ status: "Em agendamento" }]; // já esteve em "Em proposta" no passado, segundo o histórico (não usado)
  const contagem = contarEstoqueAtualPorEtapa(contatos);
  assert.equal(contagem.get("Convite enviado"), 1, "Convite enviado = sim");
  assert.equal(contagem.get("Conectado"), 1, "Conectado = sim");
  assert.equal(contagem.get("Em nutrição"), 1, "Em nutrição = sim");
  assert.equal(contagem.get("Em agendamento"), 1, "Em agendamento = sim");
  assert.equal(contagem.get("Agendado"), 0, "Agendado = NÃO — histórico antigo nunca conta aqui");
  assert.equal(
    contagem.get("Em proposta"),
    0,
    "Em proposta = NÃO — histórico antigo nunca conta aqui",
  );
});

test("contarEstoqueAtualPorEtapa: evento histórico antigo de 'Agendado' com status atual 'Em agendamento' NÃO conta em Agendado (a função nem aceita histórico como argumento — impossível contaminar)", () => {
  // Mesmo que outro código monte uma sequência histórica com "Agendado" real,
  // esta função só lê `status` — não há como o histórico vazar para aqui.
  const contatos = [{ status: "Em agendamento" }];
  assert.equal(contarEstoqueAtualPorEtapa(contatos).get("Agendado"), 0);
});

test("contarEstoqueAtualPorEtapa: nenhum contato com status atual Agendado/Em proposta → os dois ficam em 0, mesmo que existam contatos em etapas anteriores da cadência", () => {
  const contatos = [
    { status: "Não conectado" },
    { status: "Convite enviado" },
    { status: "Conectado" },
    { status: "Em nutrição" },
    { status: "Em agendamento" },
  ];
  const contagem = contarEstoqueAtualPorEtapa(contatos);
  assert.equal(contagem.get("Agendado"), 0, "ninguém está Agendado ou além — 0, nunca inventado");
  assert.equal(
    contagem.get("Em proposta"),
    0,
    "ninguém está Em proposta ou além — 0, nunca inventado",
  );
});

test("contarEstoqueAtualPorEtapa: status legado reconhecido como alias (ex.: 'E-mail enviado' → 'Em nutrição' via situacao.ts) conta pela etapa NORMALIZADA — mesma fonte central de normalização usada em todo o CRM, nunca uma segunda regra aqui", () => {
  const contagem = contarEstoqueAtualPorEtapa([{ status: "E-mail enviado" }]);
  assert.equal(
    contagem.get("Em nutrição"),
    1,
    "'E-mail enviado' normaliza para 'Em nutrição' (situacao.ts)",
  );
  assert.equal(contagem.get("Em agendamento"), 0);
});

test("contarEstoqueAtualPorEtapa: as 7 etapas SEMPRE presentes no Map, mesmo com população vazia — nunca uma chave ausente", () => {
  const contagem = contarEstoqueAtualPorEtapa([]);
  for (const etapa of CADENCIA_ATIVA) assert.equal(contagem.get(etapa), 0);
});

test("calcularFunilEstoqueAtual: MONOTONICIDADE — cada etapa da cadência é >= a etapa seguinte, sempre (conjuntos aninhados)", () => {
  const contatos = [
    { status: "Não conectado" },
    { status: "Não conectado" },
    { status: "Convite enviado" },
    { status: "Conectado" },
    { status: "Em nutrição" },
    { status: "Em agendamento" },
    { status: "Perdido" },
  ];
  const contagem = contarEstoqueAtualPorEtapa(contatos);
  const valores = CADENCIA_ATIVA.map((e) => contagem.get(e)!);
  for (let i = 0; i < valores.length - 1; i++) {
    assert.ok(
      valores[i] >= valores[i + 1],
      `${CADENCIA_ATIVA[i]} (${valores[i]}) deveria ser >= ${CADENCIA_ATIVA[i + 1]} (${valores[i + 1]})`,
    );
  }
});

test("calcularFunilEstoqueAtual: conjuntos aninhados — todo contato que conta numa etapa posterior TAMBÉM conta em todas as anteriores (nunca o contrário)", () => {
  const contatos = [
    { status: "Não conectado" },
    { status: "Convite enviado" },
    { status: "Conectado" },
    { status: "Em nutrição" },
    { status: "Em agendamento" },
    { status: "Agendado" },
    { status: "Em proposta" },
  ];
  for (const c of contatos) {
    const rankAtual = CADENCIA_ATIVA.indexOf(c.status);
    for (let i = 0; i <= rankAtual; i++) {
      assert.ok(
        contatoContaNaEtapaAtual(c.status, CADENCIA_ATIVA[i]),
        `${c.status} deveria contar em ${CADENCIA_ATIVA[i]}`,
      );
    }
    for (let i = rankAtual + 1; i < CADENCIA_ATIVA.length; i++) {
      assert.ok(
        !contatoContaNaEtapaAtual(c.status, CADENCIA_ATIVA[i]),
        `${c.status} NUNCA deveria contar em ${CADENCIA_ATIVA[i]}`,
      );
    }
  }
});

test("calcularFunilEstoqueAtual: conversões NUNCA excedem 100% (convertidos é sempre subconjunto de origem, por construção da cadência linear)", () => {
  const contatos = [
    { status: "Não conectado" },
    { status: "Não conectado" },
    { status: "Não conectado" },
    { status: "Convite enviado" },
    { status: "Convite enviado" },
    { status: "Conectado" },
    { status: "Em nutrição" },
  ];
  const funil = calcularFunilEstoqueAtual(contatos);
  for (const f of funil) {
    if (f.percentual !== null) {
      assert.ok(f.percentual <= 100, `${f.de} -> ${f.para}: ${f.percentual}% excede 100%`);
      assert.ok(f.percentual >= 0, `${f.de} -> ${f.para}: ${f.percentual}% é negativo`);
    }
    assert.ok(
      f.convertidos <= f.origem,
      `${f.de} -> ${f.para}: convertidos (${f.convertidos}) > origem (${f.origem})`,
    );
  }
});

test("calcularFunilEstoqueAtual: denominador 0 nunca gera divisão inválida — percentual null, nunca NaN/Infinity", () => {
  const funil = calcularFunilEstoqueAtual([{ status: "Não conectado" }]);
  const agendadoParaProposta = funil.find((f) => f.de === "Agendado" && f.para === "Em proposta")!;
  assert.equal(agendadoParaProposta.origem, 0);
  assert.equal(agendadoParaProposta.percentual, null);
});

test("PARIDADE — card (contarEstoqueAtualPorEtapa) == funil (calcularFunilEstoqueAtual) == drill-down (contatoContaNaEtapaAtual): as três fontes produzem exatamente a mesma contagem para toda etapa", () => {
  const contatos = [
    { status: "Não conectado" },
    { status: "Convite enviado" },
    { status: "Convite enviado" },
    { status: "Conectado" },
    { status: "Em nutrição" },
    { status: "Em agendamento" },
    { status: "Perdido" },
    { status: "E-mail enviado" },
  ];
  const contagem = contarEstoqueAtualPorEtapa(contatos);
  const funil = calcularFunilEstoqueAtual(contatos);
  for (const etapa of CADENCIA_ATIVA) {
    const doCard = contagem.get(etapa)!;
    const doDrillDown = contatos.filter((c) => contatoContaNaEtapaAtual(c.status, etapa)).length;
    assert.equal(doDrillDown, doCard, `drill-down diverge do card em "${etapa}"`);
    const parEmQueEtapaEhDe = funil.find((f) => f.de === etapa);
    if (parEmQueEtapaEhDe) {
      assert.equal(
        parEmQueEtapaEhDe.origem,
        doCard,
        `funil (origem) diverge do card em "${etapa}"`,
      );
    }
    const parEmQueEtapaEhPara = funil.find((f) => f.para === etapa);
    if (parEmQueEtapaEhPara) {
      assert.equal(
        parEmQueEtapaEhPara.convertidos,
        doCard,
        `funil (convertidos) diverge do card em "${etapa}"`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// AUDITORIA DO FUNIL HISTÓRICO/COORTE (2026-08-13) — correção de atribuição
// de perdas (bug do "garfo" de Conectado: nutrição OU agendamento direto,
// modelo revisto — ver calcularConversaoEtapa acima) + semântica de cohort
// por período (origem = data de ENTRADA na etapa, nunca created_at) + status
// vivo sobrescrevendo o histórico quando uma transição não foi registrada.
// Estas funções (`calcularConversaoEtapa`/`calcularOrigemAcumuladaEtapa`)
// continuam válidas para OUTRAS perguntas do domínio — "Contatos perdidos",
// "Perdidos após agendamento", coorte datada — nunca mais para o funil
// "Todo o período" de Performance Comercial (ver testes acima).
// ---------------------------------------------------------------------------

test("calcularConversaoEtapa: avanço normal — origem e convertido corretos", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-05" },
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(r.origem, 1);
  assert.equal(r.convertidos, 1);
  assert.equal(r.perdas, 0);
});

test("calcularConversaoEtapa: SEMÂNTICA CONFIRMADA (auditoria de fechamento da cadência, 2026-09-04) — quem pula direto para uma etapa mais avançada AGORA conta como origem/convertido de toda etapa saltada: a cadência é uma sequência linear única e obrigatória, sem atalhos de negócio (decisão que substitui o antigo 'dois caminhos comerciais — nutrição OU agendamento direto')", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em agendamento", data: "2026-01-03" }, // sem linha própria de "Em nutrição"
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Em nutrição", "Em agendamento");
  assert.equal(
    r.origem,
    1,
    "'Em agendamento' PROVA 'Em nutrição' pela régua linear obrigatória — a data usada é a do evento mais antigo que já comprova 'Em nutrição' (o próprio 'Em agendamento', já que não há evento anterior mais específico)",
  );
  assert.equal(
    r.convertidos,
    1,
    "o mesmo evento comprova 'de' e 'para' simultaneamente — conversão imediata",
  );
});

test("calcularConversaoEtapa: perda de quem avançou direto a uma etapa mais alta (Conectado -> Em agendamento, sem linha própria de 'Em nutrição') é atribuída ao par IMEDIATAMENTE após o maior estágio real — nunca a um par anterior já convertido pela régua linear", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em agendamento", data: "2026-01-03" },
      { status: "Perdido", data: "2026-01-10" },
    ]),
  ];
  const emNutricao = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(emNutricao.origem, 1, "passou por Conectado, então é origem desta linha");
  assert.equal(
    emNutricao.perdas,
    0,
    "'Em agendamento' PROVA 'Em nutrição' pela régua linear — é CONVERSÃO desta linha (não perda); a perda real é sobre o que aconteceu DEPOIS do maior estágio comprovado",
  );
  const emAgendamento = calcularConversaoEtapa(seqs, "Em agendamento", "Agendado");
  assert.equal(
    emAgendamento.perdas,
    1,
    "a perda real é atribuída à ÚNICA linha após o MAIOR estágio comprovadamente alcançado (ultimoEstagioAntesDoEncerramento)",
  );
});

test("calcularConversaoEtapa: retrocesso — contato que volta a uma etapa anterior e é perdido lá continua com a perda atribuída a uma ÚNICA linha", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-03" },
      { status: "Convite enviado", data: "2026-01-10" }, // retrocesso manual
      { status: "Perdido", data: "2026-01-15" },
    ]),
  ];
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
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-05" },
      { status: "Conectado", data: "2026-01-10" }, // reentrada
      { status: "Em nutrição", data: "2026-01-12" }, // reentrada
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(r.origem, 1);
  assert.equal(r.convertidos, 1);
});

test("calcularConversaoEtapa: múltiplas transições no mesmo dia não quebram nem duplicam a contagem", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01T09:00:00Z" },
      { status: "Em nutrição", data: "2026-01-01T09:05:00Z" },
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(r.origem, 1);
  assert.equal(r.convertidos, 1);
});

test("calcularConversaoEtapa: mudança manual de status (salto sem passar pelas etapas intermediárias) — pela régua linear confirmada, 'Em proposta' PROVA todas as etapas anteriores (origem=1 em cada par), e a perda é atribuída SÓ ao par imediatamente após o maior estágio real, nunca 'fantasma' nos pares anteriores (já convertidos)", () => {
  // Edição manual: "Não conectado" -> "Em proposta" direto.
  const seqs = [
    seq("c1", [
      { status: "Não conectado", data: "2026-01-01" },
      { status: "Em proposta", data: "2026-01-02" },
      { status: "Perdido", data: "2026-01-10" },
    ]),
  ];
  const conviteConectado = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    conviteConectado.origem,
    1,
    "'Em proposta' prova 'Convite enviado' pela régua linear",
  );
  assert.equal(
    conviteConectado.convertidos,
    1,
    "e prova 'Conectado' também — conversão, não perda",
  );
  assert.equal(conviteConectado.perdas, 0, "nunca perda num par já convertido pela régua linear");
  const conectadoNutricao = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(conectadoNutricao.origem, 1);
  assert.equal(conectadoNutricao.perdas, 0);
  assert.equal(
    calcularConversaoEtapa(seqs, "Em proposta", "Ganho").perdas,
    1,
    "a perda real é sobre o par IMEDIATAMENTE após o maior estágio comprovado (Em proposta)",
  );
});

test("calcularConversaoEtapa: contato recuperado (voltou a progredir depois de reentrar) conta como convertido, nunca como perda", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-05" },
    ]),
  ];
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
  const seqs = [
    seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-05" },
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(r.origem, 1);
  assert.equal(
    r.convertidos,
    1,
    "chegar a 'Em nutrição' garante deterministicamente que passou por 'Conectado', mesmo sem uma linha própria",
  );
});

test("calcularConversaoEtapa: SEMÂNTICA CONFIRMADA — 'para' === \"Em nutrição\" TAMBÉM se beneficia da progressão real/inferida pela régua linear (substitui a exclusão antiga, específica desse par, do modelo de 'dois caminhos')", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em agendamento", data: "2026-01-05" }, // sem linha própria de "Em nutrição"
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(
    r.convertidos,
    1,
    "'Em agendamento' PROVA 'Em nutrição' pela régua linear obrigatória — nunca mais uma exceção só para este par",
  );
});

test("calcularConversaoEtapa: status efetivo AMBÍGUO/não reconhecido nunca sustenta a inferência Nível C (progressaoInferida) — mas o literal legado 'Em conversa'/'Respondeu' continua provando 'Conectado' especificamente via STATUS_IMPLICAM_CONECTADO (mesma fonte central usada pelo acumulado — nenhuma divergência entre as duas réguas)", () => {
  const seqs = [
    seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Em conversa", data: "2026-01-05" }, // legado, deliberadamente ambíguo quanto à etapa ESPECÍFICA
    ]),
  ];
  const conectado = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    conectado.convertidos,
    1,
    "'Em conversa' prova 'Conectado' (STATUS_IMPLICAM_CONECTADO) — mesma régua central do acumulado, nunca uma segunda fonte divergente",
  );
  const nutricao = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição");
  assert.equal(
    nutricao.origem,
    1,
    "'Em conversa' também prova 'entrar em Conectado' (rank de 'Conectado' está dentro do que STATUS_IMPLICAM_CONECTADO garante) — a data usada é a do próprio evento 'Em conversa'",
  );
  assert.equal(
    nutricao.convertidos,
    0,
    "mas 'Em conversa' NUNCA prova uma etapa pós-conexão ESPECÍFICA como 'Em nutrição' — indecidível a partir de um literal ambíguo",
  );
});

test("calcularConversaoEtapa: SEMÂNTICA CONFIRMADA — evento REAL de etapa posterior ('Em nutrição') prova 'Conectado' mesmo com regressão depois (sem correção explícita); 'origem' continua contando o fato histórico de ter entrado em 'de'", () => {
  const seqs = [
    seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-05" }, // avançou bastante...
      { status: "Não conectado", data: "2026-01-10" }, // ...e regrediu depois (motivo desconhecido — ver identificarReversoesDeEtapa)
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    r.origem,
    1,
    "'Convite enviado' aconteceu de fato em 2026-01-01 — fato histórico, nunca desfeito por uma edição posterior",
  );
  assert.equal(
    r.convertidos,
    1,
    "'Em nutrição' (rank 3) é um evento REAL que PROVA 'Conectado' (rank 2) pela régua linear — nunca apagado pela regressão em 01-10, mesmo sem correção explícita registrada",
  );
});

// ---------------------------------------------------------------------------
// Regressão de etapa (reauditado em 2026-09-02 — corrige a suposição de
// 2026-08-21, "esses enganos acontecem" / regressão = correção): o CRM não
// tem NENHUMA evidência estrutural para distinguir uma correção de erro de
// uma reabertura comercial legítima ou de ruído de detecção automática (os
// três usam o mesmo formulário de status livre e geram a mesma forma de
// linha em historico_transicoes_status — ver identificarReversoesDeEtapa e
// o relatório da auditoria). Por isso `origem`/o ramo literal de
// `convertidos` NUNCA mais presumem "regressão = nunca aconteceu": um evento
// real e datado (Nível A/B) sempre conta como fato histórico, mesmo que uma
// edição posterior tenha revertido o status. "Perdas" continua dependendo
// do status atual DE PROPÓSITO (perda é sobre o desfecho FINAL, pergunta
// diferente) — ver comentário de calcularConversaoEtapa.
// ---------------------------------------------------------------------------

test("calcularConversaoEtapa: regressão depois de um evento real — o evento continua contando como fato histórico em AMBAS as pontas (origem de quem entrou, conversão de quem chegou), nunca 'desfeito' por uma edição posterior sem evidência de correção", () => {
  const seqs = [
    seq("c1", [
      { status: "Não conectado", data: "2026-08-01" },
      { status: "Convite enviado", data: "2026-08-01" },
      { status: "Não conectado", data: "2026-08-02" }, // regrediu — motivo desconhecido, nunca presumido
    ]),
  ];
  const naoConectadoParaConvite = calcularConversaoEtapa(seqs, "Não conectado", "Convite enviado");
  assert.equal(
    naoConectadoParaConvite.convertidos,
    1,
    "o evento real de chegar a 'Convite enviado' em 08-01 aconteceu de fato — a regressão em 08-02 é uma edição POSTERIOR e não apaga o que já tinha acontecido",
  );
  assert.equal(
    naoConectadoParaConvite.perdas,
    0,
    "converteu de verdade nesta linha — nunca também 'perda' na mesma linha",
  );

  const conviteParaConectado = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    conviteParaConectado.origem,
    1,
    "a passagem real por 'Convite enviado' em 08-01 é um fato histórico — nunca deixa de contar como origem desta linha só porque uma edição posterior reverteu o status",
  );
  assert.equal(
    conviteParaConectado.convertidos,
    0,
    "sem evento real de 'Conectado' e sem rank atual que sustente a inferência — não converteu para esta etapa",
  );
});

test("calcularConversaoEtapa: regressão seguida de perda real — 'perdas' (pergunta sobre o DESFECHO final) continua atribuída à etapa onde o contato realmente estava por último, mesmo quando 'origem'/'convertidos' (fatos históricos) já contam outras linhas para o mesmo contato", () => {
  const seqs = [
    seq("c1", [
      { status: "Não conectado", data: "2026-08-01" },
      { status: "Convite enviado", data: "2026-08-01" },
      { status: "Não conectado", data: "2026-08-02" }, // regrediu, ANTES da perda
      { status: "Perdido", data: "2026-08-03" },
    ]),
  ];
  const conviteParaConectado = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    conviteParaConectado.origem,
    1,
    "chegou a 'Convite enviado' de verdade em 08-01 — fato histórico, independente do que aconteceu depois",
  );
  assert.equal(
    conviteParaConectado.convertidos,
    0,
    "nunca chegou a 'Conectado' de fato, nem por inferência (status efetivo antes da perda é 'Não conectado')",
  );
  const naoConectadoParaConvite = calcularConversaoEtapa(seqs, "Não conectado", "Convite enviado");
  assert.equal(
    naoConectadoParaConvite.convertidos,
    1,
    "converteu de fato para 'Convite enviado' em 08-01 — 'perdas' é uma pergunta diferente (desfecho final), nunca soma com 'convertidos' na mesma linha",
  );
  assert.equal(
    naoConectadoParaConvite.perdas,
    0,
    "não é perda nesta linha — já converteu aqui; a perda real (a partir de 'Não conectado', o último estágio real antes de 'Perdido') não tem uma linha própria no funil (PARES_FUNIL_CONTATO não tem par 'antes de Não conectado')",
  );
});

test("calcularConversaoEtapa: perda SEM regressão prévia (pico real preservado) continua contando normalmente", () => {
  const seqs = [
    seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Conectado", data: "2026-01-05" },
      { status: "Perdido", data: "2026-01-10" }, // perdido depois de Conectado, sem retroceder antes
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Convite enviado", "Conectado");
  assert.equal(
    r.origem,
    1,
    "chegou a 'Convite enviado' de verdade e nunca foi desfeito antes de perder",
  );
  assert.equal(
    r.convertidos,
    1,
    "chegou a 'Conectado' de verdade e nunca foi desfeito antes de perder",
  );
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
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-08-15" }, // dentro do período
      { status: "Em nutrição", data: "2026-09-20" }, // depois do fim do período
    ]),
  ];
  const r = calcularConversaoEtapa(seqs, "Conectado", "Em nutrição", {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  });
  assert.equal(r.origem, 1);
  assert.equal(r.convertidos, 1, "a conversão em setembro não invalida a origem de agosto");
});

// ---------------------------------------------------------------------------
// identificarReversoesDeEtapa (auditoria de métricas, 2026-09-02) —
// transparência sobre a limitação estrutural: o CRM não distingue correção
// de erro, reabertura legítima ou ruído de detecção automática. Esta função
// só torna VISÍVEL quem `calcularOrigemAcumuladaEtapa` exclui hoje por causa
// de uma regressão — nunca tenta classificar o motivo.
// ---------------------------------------------------------------------------

test("identificarReversoesDeEtapa: contato com pico real e status atual regredido (não terminal) aparece na lista, com o pico e a data corretos", () => {
  const contatos = [{ id: "c1", status: "Convite enviado" }];
  const sequencias = new Map([
    [
      "c1",
      seq("c1", [
        { status: "Convite enviado", data: "2026-08-01" },
        { status: "Conectado", data: "2026-08-02" },
        { status: "Em nutrição", data: "2026-08-03" }, // pico real
        { status: "Convite enviado", data: "2026-08-10" }, // regrediu depois
      ]),
    ],
  ]);
  const reversoes = identificarReversoesDeEtapa(contatos, sequencias);
  assert.equal(reversoes.length, 1);
  assert.equal(reversoes[0].contato.id, "c1");
  assert.equal(reversoes[0].picoComprovado, "Em nutrição");
  assert.equal(reversoes[0].dataPico, "2026-08-03");
  assert.equal(reversoes[0].statusAtual, "Convite enviado");
});

test("identificarReversoesDeEtapa: contato sem regressão (status atual no pico ou acima) nunca aparece", () => {
  const contatos = [{ id: "c1", status: "Em agendamento" }];
  const sequencias = new Map([
    [
      "c1",
      seq("c1", [
        { status: "Conectado", data: "2026-08-01" },
        { status: "Em nutrição", data: "2026-08-02" },
        { status: "Em agendamento", data: "2026-08-05" },
      ]),
    ],
  ]);
  assert.deepEqual(identificarReversoesDeEtapa(contatos, sequencias), []);
});

test("identificarReversoesDeEtapa: 'Perdido' (terminal) NUNCA conta como regressão, mesmo abaixo do pico — mesma exceção de etapaAindaValida", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const sequencias = new Map([
    [
      "c1",
      seq("c1", [
        { status: "Conectado", data: "2026-08-01" },
        { status: "Em agendamento", data: "2026-08-05" }, // pico
        { status: "Perdido", data: "2026-08-10" },
      ]),
    ],
  ]);
  assert.deepEqual(identificarReversoesDeEtapa(contatos, sequencias), []);
});

test("identificarReversoesDeEtapa: contato sem histórico (sem sequência) ou sem eventos nunca lança e nunca aparece", () => {
  assert.doesNotThrow(() =>
    identificarReversoesDeEtapa([{ id: "c1", status: "Conectado" }], new Map()),
  );
  assert.deepEqual(identificarReversoesDeEtapa([{ id: "c1", status: "Conectado" }], new Map()), []);
});

test('identificarReversoesDeEtapa DIVERGE de calcularOrigemAcumuladaEtapa por design (correção de semântica, 2026-09-04): identificarReversoesDeEtapa continua sinalizando a reversão para revisão OPERACIONAL, mas o KPI acumulado agora inclui o fato histórico real — as duas respondem perguntas diferentes ("vale revisar operacionalmente?" × "isso já aconteceu alguma vez, de verdade?"), nunca mais a mesma população', () => {
  const contatos = [
    { id: "c1", status: "Convite enviado" }, // regrediu de Em nutrição, SEM anula_transicao_id
    { id: "c2", status: "Em nutrição" }, // sem regressão
  ];
  const sequencias = new Map([
    [
      "c1",
      seq("c1", [
        { status: "Convite enviado", data: "2026-08-01" },
        { status: "Em nutrição", data: "2026-08-03" },
        { status: "Convite enviado", data: "2026-08-10" },
      ]),
    ],
    ["c2", seq("c2", [{ status: "Em nutrição", data: "2026-08-03" }])],
  ]);
  // identificarReversoesDeEtapa continua encontrando c1 — útil para revisão
  // operacional (pico histórico ≠ status atual), NUNCA removido.
  const reversoes = identificarReversoesDeEtapa(contatos, sequencias);
  assert.equal(reversoes.length, 1);
  assert.equal(reversoes[0].contato.id, "c1");
  // Mas o acumulado de "Em nutrição" agora CONTA c1 também — o evento real de
  // 2026-08-03 aconteceu de fato, mesmo com a regressão sem correção
  // explícita registrada depois.
  const acumulado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Em nutrição");
  assert.equal(
    acumulado.total,
    2,
    "c1 (evento real) E c2 contam — a reversão não apaga o fato histórico de c1",
  );
});

test("identificarReversoesDeEtapa (integração ponta a ponta com agruparHistoricoPorContato): correção operacional (Caso 1) some da lista; reversão real (Caso 3) continua aparecendo — mesmo motor central, nenhuma exceção própria da feature", () => {
  const contatos = [
    { id: "c1", status: "Conectado" }, // Caso 1: engano desfeito, voltou pro estado real — nunca foi reversão
    { id: "c2", status: "Conectado" }, // Caso 3: reversão real, sem correção — continua sendo reversão
  ];
  const historico = [
    // c1: Conectado -> Em nutrição (engano) -> Conectado (desfeito, anula r1)
    t("c1", "Conectado", "Em nutrição", "2026-08-01T10:00:00Z", { id: "r1" }),
    t("c1", "Em nutrição", "Conectado", "2026-08-01T10:02:00Z", {
      id: "r2",
      anula_transicao_id: "r1",
    }),
    // c2: mesmo padrão bruto, mas SEM correção explícita — reversão comercial real
    t("c2", "Conectado", "Em nutrição", "2026-08-01T10:00:00Z", { id: "r1" }),
    t("c2", "Em nutrição", "Conectado", "2026-08-01T10:02:00Z", { id: "r2" }),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const reversoes = identificarReversoesDeEtapa(contatos, sequencias);
  assert.deepEqual(
    reversoes.map((r) => r.contato.id),
    ["c2"],
  );
});

test("calcularConversaoEtapa: divisão por zero é protegida (origem 0 -> percentual null, nunca 0/NaN/Infinity — 'sem base' não é '0%')", () => {
  // Bug real corrigido (2026-08-27, auditoria sistêmica): a função usava um
  // ternário à mão em vez de calcularTaxaPercentual (única fonte desta
  // fórmula) — devolvia 0 para "sem base", indistinguível de "0% de
  // conversão real". `null` é a resposta correta (mesma régua de
  // calcularTaxaPercentual, já testada abaixo).
  const r = calcularConversaoEtapa([], "Conectado", "Em nutrição");
  assert.equal(r.origem, 0);
  assert.equal(r.percentual, null);
});

test("calcularConversaoEtapa: histórico ausente/incompleto (sequências vazias) nunca lança e devolve zerado", () => {
  assert.doesNotThrow(() => calcularConversaoEtapa([], "Conectado", "Em nutrição"));
});

test("calcularConversaoEtapa: status VIVO (statusAtualReal) prevalece sobre o último status do histórico — cobre transição não registrada", () => {
  // Histórico só confirma até "Em nutrição"; contatos.status real já é
  // "Perdido" (ex.: transição feita por um caminho que não gravou histórico,
  // achado da auditoria de integridade — Seção 10/11).
  const historico: TransicaoStatus[] = [
    {
      contato_id: "c1",
      status_anterior: "Conectado",
      status_novo: "Em nutrição",
      data_transicao: "2026-01-05",
    },
  ];
  const statusAtualReal = new Map([["c1", "Perdido"]]);
  const sequencias = agruparHistoricoPorContato(historico, statusAtualReal);
  assert.equal(sequencias[0].statusAtual, "Perdido", "status vivo prevalece sobre o histórico");
  // "Conectado" também aparece: é o status_anterior desta MESMA linha (dado
  // real, não inventado) — ver achado de 2026-08-20 em agruparHistoricoPorContato.
  assert.deepEqual(
    sequencias[0].eventos.map((e) => e.status),
    ["Conectado", "Em nutrição"],
    "eventos continuam sendo só o histórico real (status_anterior + status_novo), nunca inventa uma transição não presente na linha",
  );
  const r = calcularConversaoEtapa(sequencias, "Em nutrição", "Em agendamento");
  assert.equal(
    r.perdas,
    1,
    "a perda é reconhecida mesmo sem a transição para Perdido estar no histórico",
  );
});

test("agruparHistoricoPorContato: SEM statusAtualReal, comportamento é idêntico ao anterior (compatibilidade)", () => {
  const historico: TransicaoStatus[] = [
    {
      contato_id: "c1",
      status_anterior: null,
      status_novo: "Conectado",
      data_transicao: "2026-01-01",
    },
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

test("calcularCicloComercialMedio: período — só considera contatos cuja PRIMEIRA transição caiu dentro do período", () => {
  const seqs = [
    seq("c1", [
      { status: "Não conectado", data: "2025-01-01" },
      { status: "Convite enviado", data: "2025-01-05" },
    ]),
    seq("c2", [
      { status: "Não conectado", data: "2026-08-01" },
      { status: "Convite enviado", data: "2026-08-11" },
    ]),
  ];
  const r = calcularCicloComercialMedio(seqs, {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  });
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
    [
      "c1",
      seq("c1", [
        { status: "Convite enviado", data: "2026-01-01" },
        { status: "Conectado", data: "2026-01-05" },
      ]),
    ],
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

test("agruparHistoricoPorContato + calcularOrigemAcumuladaEtapa: linha de histórico DUPLICADA (mesmo contato, mesma transição, inserida 2x) nunca infla a contagem — COUNT(DISTINCT contato), não COUNT(linhas de histórico) (auditoria de reconciliação, 2026-09-04)", () => {
  const historicoDuplicado: TransicaoStatus[] = [
    {
      contato_id: "c1",
      status_anterior: "Não conectado",
      status_novo: "Convite enviado",
      data_transicao: "2026-01-01T10:00:00Z",
    },
    {
      contato_id: "c1",
      status_anterior: "Não conectado",
      status_novo: "Convite enviado",
      data_transicao: "2026-01-01T10:00:00Z",
    },
    {
      contato_id: "c1",
      status_anterior: "Convite enviado",
      status_novo: "Conectado",
      data_transicao: "2026-01-05T10:00:00Z",
    },
    {
      contato_id: "c1",
      status_anterior: "Convite enviado",
      status_novo: "Conectado",
      data_transicao: "2026-01-05T10:00:00Z",
    },
  ];
  const sequencias = agruparHistoricoPorContato(historicoDuplicado);
  const sequenciasPorContato = new Map(sequencias.map((s) => [s.contatoId, s]));
  const contatos = [{ id: "c1", status: "Conectado" }];
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequenciasPorContato, "Convite enviado");
  const aceites = calcularOrigemAcumuladaEtapa(contatos, sequenciasPorContato, "Conectado");
  assert.equal(
    convites.total,
    1,
    "1 contato distinto, mesmo com linha duplicada no histórico bruto",
  );
  assert.equal(
    aceites.total,
    1,
    "1 contato distinto, mesmo com linha duplicada no histórico bruto",
  );
});

test("bug real corrigido (2026-08-27): status legado AMBÍGUO ('Em conversa'/'Respondeu') conta em 'Conectado' E em 'Convite enviado' — nunca infla um sem o outro (Taxa de aceite nunca > 100% por essa causa)", () => {
  // "Em conversa"/"Respondeu" já contavam em "Conectado" via
  // STATUS_IMPLICAM_CONECTADO (situacao.ts) — mas antes desta correção não
  // eram chave em ESTAGIOS_GARANTIDOS, então não contavam em "Convite
  // enviado" (nem em nenhuma etapa anterior), inflando o numerador da Taxa
  // de aceite sem inflar o denominador.
  for (const statusLegado of ["Em conversa", "Respondeu"]) {
    const contatos = [{ id: "c1", status: statusLegado }];
    const sequencias = new Map<string, SequenciaContato>(); // sem histórico específico
    const conectado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
    const convite = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
    assert.equal(conectado.total, 1, `"${statusLegado}" deveria contar em Conectado`);
    assert.equal(convite.total, 1, `"${statusLegado}" deveria contar em Convite enviado também`);
  }
});

test("calcularOrigemAcumuladaEtapa: SEMÂNTICA CONFIRMADA — 'Em agendamento' PROVA 'Em nutrição' (régua linear obrigatória, sem atalhos — substitui a antiga exceção de 'caminho alternativo')", () => {
  const contatos = [{ id: "c1", status: "Em agendamento" }];
  const sequencias = new Map<string, SequenciaContato>();
  const r = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Em nutrição");
  assert.equal(
    r.inferidoNivelC,
    1,
    "'Em agendamento' garante deterministicamente 'Em nutrição' pela régua linear",
  );
  assert.equal(r.total, 1);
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
    [
      "c1",
      seq("c1", [
        { status: "Conectado", data: "2026-01-01" },
        { status: "Perdido", data: "2026-01-10" },
      ]),
    ],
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
    [
      "c1",
      seq("c1", [
        { status: "Convite enviado", data: "2026-01-01" },
        { status: "Conectado", data: "2026-01-02" },
      ]),
    ],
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
  assert.equal(
    conectado.comprovado,
    1,
    "'Em conversa'/'Respondeu' no histórico deveriam comprovar Conectado",
  );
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

test("calcularOrigemAcumuladaEtapa: SEMÂNTICA CORRIGIDA (auditoria de reconciliação LinkedIn, 2026-09-04) — regressão do status atual NUNCA apaga um evento real do histórico; 'comprovado' continua contando mesmo sem nenhuma marcação explícita de correção operacional (achado real: 16 contatos com evento real de 'Conectado', confirmados pela lista externa do LinkedIn, estavam sendo excluídos daqui por essa regra antiga)", () => {
  const contatos = [{ id: "c1", status: "Não conectado" }];
  const historico = [
    t("c1", "Não conectado", "Convite enviado", "2026-08-01"),
    t("c1", "Convite enviado", "Não conectado", "2026-08-02"), // regressão SEM anula_transicao_id — nunca presumida como correção
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  assert.equal(
    convites.comprovado,
    1,
    "o evento real de 'Convite enviado' em 08-01 aconteceu de fato — a regressão em 08-02 é uma edição POSTERIOR sem evidência de correção, nunca apaga o fato histórico",
  );
  assert.equal(convites.total, 1);
});

test("calcularOrigemAcumuladaEtapa: transição EXPLICITAMENTE anulada (correção operacional real, anula_transicao_id) continua sem contar — resolverTransicoesEfetivas já a remove de seq.eventos antes desta função ver o histórico, então a diferenciação certa (correção × reversão comercial) continua respeitada", () => {
  const contatos = [{ id: "c1", status: "Não conectado" }];
  const historico = [
    t("c1", "Não conectado", "Convite enviado", "2026-08-01T10:00:00Z", { id: "r1" }),
    t("c1", "Convite enviado", "Não conectado", "2026-08-01T10:01:00Z", {
      id: "r2",
      anula_transicao_id: "r1",
    }), // Desfazer explícito — o operador marcou como engano, não uma reversão comercial
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  assert.equal(
    convites.comprovado,
    0,
    "com anula_transicao_id explícito, resolverTransicoesEfetivas remove o par 'desfazer puro' inteiro — nunca existiu comercialmente",
  );
});

test("calcularOrigemAcumuladaEtapa: reversão seguida de perda real — a perda continua atribuída à etapa onde o contato REALMENTE estava por último (statusEfetivoParaFunil), mas o evento real de 'Convite enviado' antes da perda continua contando em 'comprovado' (fato histórico, nunca apagado)", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Não conectado", "Convite enviado", "2026-08-01"),
    t("c1", "Convite enviado", "Não conectado", "2026-08-02"), // regressão sem correção explícita, ANTES da perda
    t("c1", "Não conectado", "Perdido", "2026-08-03"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  assert.equal(
    convites.comprovado,
    1,
    "o evento real de 'Convite enviado' aconteceu de fato antes da perda — continua contando mesmo com a regressão e a perda posteriores",
  );
});

test("calcularOrigemAcumuladaEtapa: perda continua contando normalmente independente de reversão prévia — o evento real nunca é invalidado", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Convite enviado", "Conectado", "2026-01-05"),
    t("c1", "Conectado", "Perdido", "2026-01-10"), // perdido depois de Conectado, sem retroceder antes
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const conectado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(
    conectado.comprovado,
    1,
    "chegou a 'Conectado' de verdade e nunca foi desfeito antes de perder",
  );
});

test("calcularOrigemAcumuladaEtapa: nunca lança e devolve zerado sem contatos", () => {
  assert.doesNotThrow(() => calcularOrigemAcumuladaEtapa([], new Map(), "Conectado"));
  const r = calcularOrigemAcumuladaEtapa([], new Map(), "Conectado");
  assert.deepEqual(r, { comprovado: 0, inferidoNivelC: 0, total: 0 });
});

// ---------------------------------------------------------------------------
// FECHAMENTO DAS DUAS LACUNAS (auditoria de reconciliação LinkedIn, segunda
// rodada, 2026-09-04):
//   A) fato histórico real de "Conectado" nunca mais é apagado por regressão
//      posterior sem correção explícita (16 contatos reais afetados);
//   B) evento com origem "reconciliacao_linkedin_docs" (data = momento da
//      correção no CRM, não o momento real do evento comercial) nunca
//      atribui o contato a um período específico — só a "Todo o período".
// ---------------------------------------------------------------------------

test("F.2 — Conectado → Em nutrição → regressão para Convite enviado: AMBOS os eventos reais ('Conectado' e 'Em nutrição') continuam contando no acumulado, mesmo com o status atual regredido abaixo dos dois", () => {
  const contatos = [{ id: "c1", status: "Convite enviado" }];
  const historico = [
    t("c1", "Convite enviado", "Conectado", "2026-08-01"),
    t("c1", "Conectado", "Em nutrição", "2026-08-05"),
    t("c1", "Em nutrição", "Convite enviado", "2026-08-10"), // regressão real, sem anula_transicao_id
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const conectado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  const nutricao = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Em nutrição");
  assert.equal(
    conectado.comprovado,
    1,
    "chegou a Conectado de fato em 08-01 — a regressão em 08-10 não apaga esse fato",
  );
  assert.equal(nutricao.comprovado, 1, "chegou a Em nutrição de fato em 08-05 — mesma regra");
});

test("F.9 — Taxa de aceite: contato reconciliado 'Não conectado' → 'Conectado' tem um evento REAL ('Conectado') que, pela régua linear (statusComprovaEtapa/rankEtapa), também PROVA 'Convite enviado' — nunca fabricado pela reconciliação, é a mesma regra de negócio confirmada (etapa posterior prova as anteriores) aplicada a um evento real, não uma inferência de status atual", () => {
  const contatos = [{ id: "c1", status: "Conectado" }];
  const historico = [
    t("c1", "Não conectado", "Conectado", "2026-09-04", {
      id: "r1",
      origem_alteracao: "reconciliacao_linkedin_docs",
    }),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const convites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Convite enviado");
  const aceites = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(convites.total, 1);
  assert.equal(
    convites.comprovado,
    1,
    "o evento REAL 'Conectado' prova 'Convite enviado' pela régua linear (rank 2 >= rank 1) — evidência real, não inferência Nível C",
  );
  assert.equal(aceites.total, 1);
  assert.equal(
    aceites.comprovado,
    1,
    "'Conectado' É evento real (a reconciliação comprova a conexão) — só a DATA que não é confiável",
  );
});

test("F.5/F.7/F.8 — evento com origem 'reconciliacao_linkedin_docs' conta no acumulado ('Todo o período') mas NUNCA aparece em nenhum período datado específico — nem no dia da correção, nem em nenhum outro (não temos uma data real confiável para atribuí-lo a período nenhum, incluindo o período real da conexão que o arquivo do LinkedIn comprova mas o CRM não grava)", () => {
  const contatos = [{ id: "c1", status: "Conectado" }];
  const historico = [
    t("c1", "Convite enviado", "Conectado", "2026-09-04T10:00:00Z", {
      id: "r1",
      origem_alteracao: "reconciliacao_linkedin_docs",
    }),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));

  // Todo o período: conta (fato histórico real, sem data confiável).
  const acumulado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  assert.equal(acumulado.total, 1);
  assert.equal(acumulado.comprovado, 1);

  // Período = exatamente o dia da correção (2026-09-04) — NUNCA conta aqui.
  const hoje = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Conectado",
    new Date("2026-09-04T00:00:00Z"),
    new Date("2026-09-04T23:59:59Z"),
  );
  assert.equal(hoje.noPeriodo, 0, "nunca atribui o evento ao dia da correção");
  assert.equal(hoje.totalSnapshot, 1);
  assert.equal(
    hoje.semDataConhecida,
    1,
    "aparece como 'sem data conhecida' — mesmo tratamento de Nível C, nunca escondido",
  );

  // Período = uma data anterior plausível (a conexão real do LinkedIn pode ter
  // acontecido meses antes) — TAMBÉM nunca conta, porque o CRM não tem essa
  // data confiável registrada (nunca inventamos uma).
  const marco = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Conectado",
    new Date("2026-03-01T00:00:00Z"),
    new Date("2026-03-31T23:59:59Z"),
  );
  assert.equal(
    marco.noPeriodo,
    0,
    "sem data confiável registrada, nunca 'adivinha' que caiu em março",
  );

  // Intervalo gigantesco (cobriria qualquer data real possível) — ainda 0.
  const qualquerEpoca = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Conectado",
    new Date("2000-01-01"),
    new Date("2100-01-01"),
  );
  assert.equal(
    qualquerEpoca.noPeriodo,
    0,
    "nenhum período, por maior que seja, atribui este evento — só 'Todo o período' o representa",
  );
});

test("F.10 — paridade estrutural: calcularOrigemAcumuladaEtapa(...).total é SEMPRE igual a filtrarContatosQueAlcancaramEtapa(...).length para a mesma população — card (usa a 1ª) e drill-down (usa a 2ª) nunca podem divergir, mesmo com eventos sem data confiável misturados", () => {
  const contatos = [
    { id: "c1", status: "Conectado" }, // evento real, data confiável
    { id: "c2", status: "Conectado" }, // evento real, reconciliação (sem data confiável)
    { id: "c3", status: "Agendado" }, // Nível C, inferido
    { id: "c4", status: "Não conectado" }, // não conta
  ];
  const historico = [
    t("c1", "Convite enviado", "Conectado", "2026-08-01"),
    t("c2", "Convite enviado", "Conectado", "2026-09-04", {
      origem_alteracao: "reconciliacao_linkedin_docs",
    }),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const acumulado = calcularOrigemAcumuladaEtapa(contatos, sequencias, "Conectado");
  const listaDrillDown = filtrarContatosQueAlcancaramEtapa(contatos, sequencias, "Conectado");
  assert.equal(
    acumulado.total,
    listaDrillDown.length,
    "card e drill-down precisam contar exatamente a mesma população",
  );
  assert.equal(acumulado.total, 3, "c1, c2 e c3 contam; c4 não");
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

// ---------------------------------------------------------------------------
// Prospecção — "Convite enviado"/"Conectado" via calcularEntradasEtapaNoPeriodo
// (auditoria de 2026-08-28): mesmo achado dos cards acima, agora nos cards
// "Convites enviados"/"Aceites" (Prospecção — cadência de aceite de conexão),
// que ignoravam `desde`/`ate` por completo. A função já é agnóstica de etapa
// (testada acima com "Em agendamento"/"Perdido") — os testes abaixo fixam o
// comportamento especificamente para o par que o BI de Prospecção usa, para
// nunca regredir em silêncio se alguém mexer nesse card sem ver os testes
// genéricos acima.
// ---------------------------------------------------------------------------

test("Prospecção 1: convite enviado DENTRO do período, contato perdido DEPOIS — continua contando no período do convite", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Não conectado", "Convite enviado", "2026-08-10"),
    t("c1", "Convite enviado", "Perdido", "2026-09-15"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Convite enviado",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(
    r.noPeriodo,
    1,
    "convite foi enviado dentro do período — a perda posterior não apaga o evento",
  );
});

test("Prospecção 2: convite enviado ANTES do período, perdido DENTRO do período — não entra em Convites enviados daquele período", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Não conectado", "Convite enviado", "2026-07-05"),
    t("c1", "Convite enviado", "Perdido", "2026-08-15"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Convite enviado",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(
    r.noPeriodo,
    0,
    "o convite (evento relevante) foi enviado em julho, fora do período de agosto",
  );
  assert.equal(r.totalSnapshot, 1, "continua contando no acumulado/Todo o período");
});

test("Prospecção 3: aceite DENTRO do período, status mudou DEPOIS — continua contando como aceite naquele período", () => {
  const contatos = [{ id: "c1", status: "Em proposta" }];
  const historico = [
    t("c1", "Convite enviado", "Conectado", "2026-08-12"),
    t("c1", "Conectado", "Em proposta", "2026-09-20"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Conectado",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(r.noPeriodo, 1, "aceitou dentro do período — avançar depois não desfaz o aceite");
});

test("Prospecção 4: aceite FORA do período — não entra só porque o status ATUAL é 'Conectado'", () => {
  const contatos = [{ id: "c1", status: "Conectado" }];
  const historico = [t("c1", "Convite enviado", "Conectado", "2026-06-01")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Conectado",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(
    r.noPeriodo,
    0,
    "aceite real foi em junho — status atual 'Conectado' sozinho nunca basta para um período específico",
  );
  assert.equal(r.totalSnapshot, 1);
});

test("Prospecção 6: aceite comprovado só pelo status atual (sem histórico, Nível C) aparece em Todo o período, nunca arbitrariamente num período datado", () => {
  const contatos = [{ id: "c1", status: "Agendado" }]; // caminho obrigatório: Agendado implica Conectado, sem alternativa
  const sequencias = new Map<string, SequenciaContato>();
  const r = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequencias,
    "Conectado",
    new Date("2026-08-01"),
    new Date("2026-08-31"),
  );
  assert.equal(
    r.noPeriodo,
    0,
    "sem data real, nunca posiciona o evento dentro de um período específico",
  );
  assert.equal(r.totalSnapshot, 1, "mas continua provado — aparece em Todo o período");
  assert.equal(r.semDataConhecida, 1);
});

test("Prospecção 8: Taxa de aceite (coorte Convite enviado -> Conectado, período datado) nunca supera 100% — numerador sempre subconjunto do denominador da MESMA coorte", () => {
  const historico = [
    // c1: convite dentro do período, aceitou depois (mesmo fora do período) — conta nos dois lados.
    t("c1", "Não conectado", "Convite enviado", "2026-08-05"),
    t("c1", "Convite enviado", "Conectado", "2026-09-10"),
    // c2: convite dentro do período, nunca aceitou — conta só no denominador.
    t("c2", "Não conectado", "Convite enviado", "2026-08-20"),
    // c3: aceitou dentro do período, mas o CONVITE foi enviado antes do período — nunca deveria inflar
    // esta coorte (não faz parte dela), mesmo contando à parte no card "Aceites" (evento independente).
    t("c3", "Não conectado", "Convite enviado", "2026-07-01"),
    t("c3", "Convite enviado", "Conectado", "2026-08-18"),
  ];
  const sequencias = agruparHistoricoPorContato(historico);
  const periodo = { desde: new Date("2026-08-01"), ate: new Date("2026-08-31") };
  const r = calcularConversaoEtapa(sequencias, "Convite enviado", "Conectado", periodo);
  assert.equal(
    r.origem,
    2,
    "só c1 e c2 ENTRARAM em Convite enviado dentro de agosto — c3 entrou em julho",
  );
  assert.equal(r.convertidos, 1, "só c1 (da mesma coorte) chegou a Conectado depois");
  assert.ok(
    r.percentual !== null && r.percentual <= 100,
    `percentual deveria ser <= 100, veio ${r.percentual}`,
  );
  assert.equal(r.percentual, 50);
});

// ---------------------------------------------------------------------------
// dataEntradaEtapaAtual (Kanban de /leads, 2026-08-28) — "tempo na etapa" de
// UM contato específico, para o card individual (diferente de
// calcularTempoPermanenciaPorEtapa, que é a AGREGAÇÃO da população).
// ---------------------------------------------------------------------------

test("dataEntradaEtapaAtual: devolve a data da última transição REAL para o status atual", () => {
  const historico = [
    t("c1", "Conectado", "Em nutrição", "2026-07-01"),
    t("c1", "Em nutrição", "Em agendamento", "2026-08-10"),
  ];
  const seq = agruparHistoricoPorContato(historico)[0];
  assert.equal(dataEntradaEtapaAtual(seq, "Em agendamento"), "2026-08-10");
});

test("dataEntradaEtapaAtual: reentrada na etapa usa a ocorrência MAIS RECENTE, nunca a primeira", () => {
  const historico = [
    t("c1", "Conectado", "Em nutrição", "2026-06-01"),
    t("c1", "Em nutrição", "Em agendamento", "2026-06-15"),
    t("c1", "Em agendamento", "Em nutrição", "2026-07-20"), // voltou para nutrição
  ];
  const seq = agruparHistoricoPorContato(historico)[0];
  assert.equal(
    dataEntradaEtapaAtual(seq, "Em nutrição"),
    "2026-07-20",
    "reentrar numa etapa conta como nova entrada — não a data de julho de 2026, não a de junho",
  );
});

test("dataEntradaEtapaAtual: nenhuma linha real do status atual — nunca fabrica a partir de updated_at/created_at, devolve null", () => {
  const historico = [t("c1", "Não conectado", "Convite enviado", "2026-08-01")];
  const seq = agruparHistoricoPorContato(historico)[0];
  assert.equal(dataEntradaEtapaAtual(seq, "Ganho"), null);
});

test("dataEntradaEtapaAtual: sem sequência nenhuma (contato sem histórico algum) devolve null, nunca lança", () => {
  assert.doesNotThrow(() => dataEntradaEtapaAtual(undefined, "Conectado"));
  assert.equal(dataEntradaEtapaAtual(undefined, "Conectado"), null);
});

test("calcularEntradasEtapaNoPeriodo: nunca lança e devolve zerado sem contatos", () => {
  assert.doesNotThrow(() =>
    calcularEntradasEtapaNoPeriodo(
      [],
      new Map(),
      "Conectado",
      new Date("2026-08-01"),
      new Date("2026-08-31"),
    ),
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
  const lista = filtrarContatosQueAlcancaramEtapaNoPeriodo(
    contatos,
    sequencias,
    "Em nutrição",
    desde,
    ate,
  );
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
    filtrarContatosQueAlcancaramEtapaNoPeriodo(
      [],
      new Map(),
      "Conectado",
      new Date("2026-08-01"),
      new Date("2026-08-31"),
    ),
  );
  assert.deepEqual(
    filtrarContatosQueAlcancaramEtapaNoPeriodo(
      [],
      new Map(),
      "Conectado",
      new Date("2026-08-01"),
      new Date("2026-08-31"),
    ),
    [],
  );
});

// ---------------------------------------------------------------------------
// "Entrou em agendamento" — validade da entrada por TRANSIÇÃO SEGUINTE
// (auditoria de 2026-09-03, Seção 4). Uma entrada real e datada dentro do
// período só conta se o contato PERMANECEU ali ou avançou depois — nunca se a
// transição IMEDIATAMENTE seguinte for uma regressão real na régua. Card
// (calcularEntradasEtapaNoPeriodo) e drill-down (filtrarContatosQueAlcancaramEtapaNoPeriodo)
// são checados juntos em cada caso — nunca podem divergir (mesma função por baixo).
// ---------------------------------------------------------------------------

test("'Entrou em agendamento': entrada seguida de REGRESSÃO IMEDIATA (Em nutrição) não conta — mesmo sendo um fato histórico real e datado dentro do período", () => {
  const contatos = [{ id: "c1", status: "Em nutrição" }];
  const historico = [
    t("c1", "Conectado", "Em agendamento", "2026-08-10"),
    t("c1", "Em agendamento", "Em nutrição", "2026-08-12"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const desde = new Date("2026-08-01");
  const ate = new Date("2026-08-31");
  const resumo = calcularEntradasEtapaNoPeriodo(contatos, sequencias, "Em agendamento", desde, ate);
  const lista = filtrarContatosQueAlcancaramEtapaNoPeriodo(
    contatos,
    sequencias,
    "Em agendamento",
    desde,
    ate,
  );
  assert.equal(resumo.noPeriodo, 0, "regressão imediata invalida a entrada — nunca conta");
  assert.equal(lista.length, resumo.noPeriodo, "card e drill-down nunca podem divergir");
});

test("'Entrou em agendamento': entrada seguida de PERMANÊNCIA (nenhum evento depois) conta normalmente", () => {
  const contatos = [{ id: "c1", status: "Em agendamento" }];
  const historico = [t("c1", "Conectado", "Em agendamento", "2026-08-10")];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const desde = new Date("2026-08-01");
  const ate = new Date("2026-08-31");
  const resumo = calcularEntradasEtapaNoPeriodo(contatos, sequencias, "Em agendamento", desde, ate);
  assert.equal(resumo.noPeriodo, 1);
});

for (const destino of ["Agendado", "Em proposta", "Ganho"]) {
  test(`'Entrou em agendamento': entrada seguida de PROGRESSO para '${destino}' conta normalmente (nunca é regressão)`, () => {
    const contatos = [{ id: "c1", status: destino }];
    const historico = [
      t("c1", "Conectado", "Em agendamento", "2026-08-10"),
      t("c1", "Em agendamento", destino, "2026-08-15"),
    ];
    const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
    const desde = new Date("2026-08-01");
    const ate = new Date("2026-08-31");
    const resumo = calcularEntradasEtapaNoPeriodo(
      contatos,
      sequencias,
      "Em agendamento",
      desde,
      ate,
    );
    assert.equal(resumo.noPeriodo, 1, `progresso para '${destino}' nunca invalida a entrada`);
  });
}

test("'Entrou em agendamento': entrada seguida de 'Perdido' conta normalmente — Perdido é desfecho normal, nunca regressão", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    t("c1", "Conectado", "Em agendamento", "2026-08-10"),
    t("c1", "Em agendamento", "Perdido", "2026-08-15"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const desde = new Date("2026-08-01");
  const ate = new Date("2026-08-31");
  const resumo = calcularEntradasEtapaNoPeriodo(contatos, sequencias, "Em agendamento", desde, ate);
  assert.equal(resumo.noPeriodo, 1);
});

test("'Entrou em agendamento': REGRESSÃO longe da entrada (não a transição imediatamente seguinte) nunca invalida a entrada — preserva o achado de 2026-09-02 (fato histórico não é apagado por edição posterior alheia)", () => {
  const contatos = [{ id: "c1", status: "Agendado" }];
  const historico = [
    t("c1", "Conectado", "Em agendamento", "2026-08-10"),
    t("c1", "Em agendamento", "Agendado", "2026-08-12"), // progride de verdade logo em seguida
    t("c1", "Agendado", "Em nutrição", "2026-08-20"), // regressão bem depois, sobre OUTRA etapa (Agendado), não sobre a entrada em 'Em agendamento'
    t("c1", "Em nutrição", "Agendado", "2026-08-25"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const desde = new Date("2026-08-01");
  const ate = new Date("2026-08-31");
  const resumo = calcularEntradasEtapaNoPeriodo(contatos, sequencias, "Em agendamento", desde, ate);
  assert.equal(
    resumo.noPeriodo,
    1,
    "a entrada em 'Em agendamento' progrediu de verdade — a regressão posterior é sobre outra etapa",
  );
});

test("'Entrou em agendamento': MÚLTIPLAS entradas no período — usa a PRIMEIRA entrada VÁLIDA, não a primeira entrada sem checar nem a última", () => {
  const contatos = [{ id: "c1", status: "Agendado" }];
  const historico = [
    t("c1", "Conectado", "Em agendamento", "2026-08-05"), // 1ª entrada — invalidada pela regressão logo depois
    t("c1", "Em agendamento", "Em nutrição", "2026-08-06"),
    t("c1", "Em nutrição", "Em agendamento", "2026-08-15"), // 2ª entrada — válida (progride depois)
    t("c1", "Em agendamento", "Agendado", "2026-08-18"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const desde = new Date("2026-08-01");
  const ate = new Date("2026-08-31");
  const resumo = calcularEntradasEtapaNoPeriodo(contatos, sequencias, "Em agendamento", desde, ate);
  const lista = filtrarContatosQueAlcancaramEtapaNoPeriodo(
    contatos,
    sequencias,
    "Em agendamento",
    desde,
    ate,
  );
  assert.equal(
    resumo.noPeriodo,
    1,
    "conta uma vez só, pela 2ª (primeira VÁLIDA), nunca duas vezes",
  );
  assert.equal(
    lista[0].data,
    "2026-08-15",
    "a data reportada é a da entrada válida, não da inválida",
  );
});

test("'Entrou em agendamento': todas as entradas do período foram desfeitas imediatamente — não conta nenhuma, mesmo havendo mais de uma tentativa real", () => {
  const contatos = [{ id: "c1", status: "Em nutrição" }];
  const historico = [
    t("c1", "Conectado", "Em agendamento", "2026-08-05"),
    t("c1", "Em agendamento", "Em nutrição", "2026-08-06"),
    t("c1", "Em nutrição", "Em agendamento", "2026-08-15"),
    t("c1", "Em agendamento", "Convite enviado", "2026-08-16"),
  ];
  const sequencias = new Map(agruparHistoricoPorContato(historico).map((s) => [s.contatoId, s]));
  const desde = new Date("2026-08-01");
  const ate = new Date("2026-08-31");
  const resumo = calcularEntradasEtapaNoPeriodo(contatos, sequencias, "Em agendamento", desde, ate);
  assert.equal(resumo.noPeriodo, 0);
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

// ---------------------------------------------------------------------------
// calcularCoberturaHistorico (auditoria de Indicadores Comerciais,
// 2026-08-31) — nunca um limiar binário "suficiente/insuficiente", só o
// número observado. A UI decide o texto; esta função só conta.
// ---------------------------------------------------------------------------

test("calcularCoberturaHistorico: conta contatos com pelo menos 1 evento real, nunca inclui quem só tem status atual sem histórico", () => {
  const sequenciasPorContato = new Map<string, SequenciaContato>([
    [
      "c1",
      {
        contatoId: "c1",
        statusAtual: "Conectado",
        eventos: [{ status: "Não conectado", data: "2026-01-01" }],
      },
    ],
    ["c2", { contatoId: "c2", statusAtual: "Convite enviado", eventos: [] }],
  ]);
  const contatos = [{ id: "c1" }, { id: "c2" }, { id: "c3" }];
  const cobertura = calcularCoberturaHistorico(contatos, sequenciasPorContato);
  assert.equal(
    cobertura.comHistorico,
    1,
    "só c1 tem evento real — c2 tem sequência mas 0 eventos, c3 nem aparece no mapa",
  );
  assert.equal(
    cobertura.total,
    3,
    "total é sempre o tamanho do array recebido, nunca a base inteira do CRM",
  );
});

test("calcularCoberturaHistorico: lista vazia nunca lança, devolve 0/0", () => {
  assert.doesNotThrow(() => calcularCoberturaHistorico([], new Map()));
  const cobertura = calcularCoberturaHistorico([], new Map());
  assert.equal(cobertura.comHistorico, 0);
  assert.equal(cobertura.total, 0);
});

// ---------------------------------------------------------------------------
// contarContatosPorStatusAtual — reconstrução de Indicadores Comerciais
// (2026-09-01), TESTE 1 do pedido: a soma dos status atuais precisa fechar
// com o total de contatos considerado. Causa-raiz do bug real "Onde os
// contatos estão hoje somava muito mais que o total da base" (o card usava
// `calcularOrigemAcumuladaEtapa`, uma coorte "já passou por aqui alguma vez"
// — não mutuamente exclusiva).
// ---------------------------------------------------------------------------

test("contarContatosPorStatusAtual (TESTE 1 — estoque): a soma de todos os baldes fecha exatamente com o total de contatos, para qualquer mistura de status", () => {
  const contatos = [
    { status: "Não conectado" },
    { status: "Não conectado" },
    { status: "Convite enviado" },
    { status: "Conectado" },
    { status: "Em nutrição" },
    { status: "Em agendamento" },
    { status: "Agendado" },
    { status: "Em proposta" },
    { status: "Perdido" },
    { status: "Ganho" },
  ];
  const contagem = contarContatosPorStatusAtual(contatos);
  const soma = Array.from(contagem.values()).reduce((a, b) => a + b, 0);
  assert.equal(soma, contatos.length);
  assert.equal(contagem.get("Não conectado"), 2);
  assert.equal(contagem.get("Convite enviado"), 1);
  assert.equal(contagem.get("Perdido"), 1);
  assert.equal(contagem.get("Ganho"), 1);
});

test("contarContatosPorStatusAtual (TESTE 1 — estoque): status legado/não reconhecido nunca fica de fora da soma — cai no mesmo fallback 'Não conectado' que normalizarStatusAbordagem usa em todo o resto do CRM", () => {
  const contatos = [{ status: "Respondeu" }, { status: "Em conversa" }, { status: "Conectado" }];
  const contagem = contarContatosPorStatusAtual(contatos);
  const soma = Array.from(contagem.values()).reduce((a, b) => a + b, 0);
  assert.equal(
    soma,
    3,
    "os 2 status legados não reconhecidos precisam aparecer em algum balde, nunca desaparecer da soma",
  );
  assert.equal(contagem.get("Conectado"), 1);
});

test("TESTE 5 (FILTRO): mudar o período altera métricas de EVENTO (calcularEntradasEtapaNoPeriodo) mas nunca adultera o ESTOQUE atual (contarContatosPorStatusAtual) — mesma base de contatos, dois recortes de data diferentes", () => {
  const contatos = [
    { id: "c1", status: "Conectado" },
    { id: "c2", status: "Conectado" },
    { id: "c3", status: "Não conectado" },
  ];
  const sequenciasPorContato = new Map<string, SequenciaContato>([
    [
      "c1",
      {
        contatoId: "c1",
        statusAtual: "Conectado",
        eventos: [
          { status: "Convite enviado", data: "2026-01-05" },
          { status: "Conectado", data: "2026-01-10" },
        ],
      },
    ],
    [
      "c2",
      {
        contatoId: "c2",
        statusAtual: "Conectado",
        eventos: [
          { status: "Convite enviado", data: "2026-06-05" },
          { status: "Conectado", data: "2026-06-10" },
        ],
      },
    ],
  ]);
  // Estoque atual: sempre o mesmo, não recebe período nenhum.
  const estoqueA = contarContatosPorStatusAtual(contatos);
  const estoqueB = contarContatosPorStatusAtual(contatos);
  assert.deepEqual(Object.fromEntries(estoqueA), Object.fromEntries(estoqueB));
  assert.equal(estoqueA.get("Conectado"), 2, "estoque atual não muda com período nenhum");

  // Fluxo: 2 recortes de período diferentes precisam dar números DIFERENTES.
  const janeiro = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequenciasPorContato,
    "Conectado",
    new Date(2026, 0, 1),
    new Date(2026, 0, 31),
  );
  const junho = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequenciasPorContato,
    "Conectado",
    new Date(2026, 5, 1),
    new Date(2026, 5, 30),
  );
  assert.equal(janeiro.noPeriodo, 1, "só c1 conectou em janeiro");
  assert.equal(junho.noPeriodo, 1, "só c2 conectou em junho");
  assert.notEqual(
    janeiro.noPeriodo,
    estoqueA.get("Conectado"),
    "o recorte de um mês nunca pode ser confundido com o estoque atual total",
  );
});

test("contarContatosPorStatusAtual: cada um dos 9 status oficiais sempre aparece no Map, mesmo com 0 contatos — nunca omite uma chave por falta de dado", () => {
  const contagem = contarContatosPorStatusAtual([]);
  assert.equal(contagem.size, 9);
  for (const total of contagem.values()) assert.equal(total, 0);
});

// ---------------------------------------------------------------------------
// TESTE 6 do pedido de auditoria de métricas (2026-09-02) — mais de 1000
// registros, prova de que a agregação nunca herda o teto padrão do
// PostgREST (que só se aplica à BUSCA, não a esta função pura). Portado de
// `situacao.ts`/`contarContatosPorStatusOficial` (2026-08-27) ao remover essa
// implementação DUPLICADA — as duas funções eram idênticas em regra
// (normalizarStatusAbordagem + balde por status oficial), mas
// `contarContatosPorStatusOficial` nunca teve consumidor real: /leads (seu
// motivo de existir, ver comentário original) usa 9 queries
// `count:"exact",head:true` server-side (useLeadsPipeline.ts), nunca
// agregação client-side. `contarContatosPorStatusAtual` é a única
// implementação com consumidor real (indicadores-comerciais.tsx, "Onde os
// contatos estão hoje") — mantendo as duas vivas, uma delas inevitavelmente
// ficaria desatualizada em silêncio se a régua de normalização mudasse.
// ---------------------------------------------------------------------------

function construirFixtureGrandePopulacaoStatus(): { status: string }[] {
  // Números de uma fixture de regressão real (>1000 linhas) — nunca fixados
  // como regra de produto.
  const porStatus: [string, number][] = [
    ["Não conectado", 3010],
    ["Convite enviado", 583],
    ["Conectado", 300],
    ["Em nutrição", 195],
    ["Em agendamento", 9],
    ["Agendado", 0],
    ["Em proposta", 0],
    ["Perdido", 51],
    ["Ganho", 0],
  ];
  return porStatus.flatMap(([status, qtd]) => Array.from({ length: qtd }, () => ({ status })));
}

test("contarContatosPorStatusAtual: com população real >1000, a soma dos 9 baldes é exatamente o tamanho da população recebida — nunca o teto de 1000 do PostgREST", () => {
  const fixture = construirFixtureGrandePopulacaoStatus();
  const totalReal = fixture.length;
  assert.ok(totalReal > 1000, "sanity check da própria fixture");

  const contagem = contarContatosPorStatusAtual(fixture);
  const soma = Array.from(contagem.values()).reduce((a, b) => a + b, 0);
  assert.equal(soma, totalReal, "soma dos baldes precisa bater com o tamanho real, nunca um teto");
  assert.notEqual(soma, 1000, "nunca o valor mágico do teto padrão do PostgREST");
  assert.equal(
    contagem.get("Não conectado"),
    3010,
    "maior etapa sozinha já passa de 1000 — prova que não há truncamento por etapa nem no total",
  );
});

test("contarContatosPorStatusAtual: percentual de cada etapa usa o TOTAL REAL como denominador, nunca 1000 nem um número fixo de cards carregados", () => {
  const fixture = construirFixtureGrandePopulacaoStatus();
  const totalReal = fixture.length;
  const contagem = contarContatosPorStatusAtual(fixture);
  const pctNaoConectado = ((contagem.get("Não conectado") ?? 0) / totalReal) * 100;
  assert.ok(
    Math.abs(pctNaoConectado - (3010 / 4148) * 100) < 0.001,
    `percentual deveria usar ${totalReal} como denominador, não 1000 (daria ${((3010 / 1000) * 100).toFixed(1)}%, > 100%)`,
  );
  for (const total of contagem.values()) {
    const pct = totalReal > 0 ? (total / totalReal) * 100 : 0;
    assert.ok(pct <= 100, `percentual ${pct}% não pode passar de 100% do total real`);
  }
});

test("mover um contato entre status (drag-and-drop de /leads, /contatos): total permanece constante, origem -1, destino +1 — nunca dupla contagem nem perda", () => {
  const fixture = construirFixtureGrandePopulacaoStatus();
  const antes = contarContatosPorStatusAtual(fixture);
  const totalAntes = Array.from(antes.values()).reduce((a, b) => a + b, 0);

  const idxOrigem = fixture.findIndex((c) => c.status === "Não conectado");
  assert.ok(idxOrigem >= 0, "fixture precisa ter ao menos 1 'Não conectado'");
  const depois = fixture.map((c, i) => (i === idxOrigem ? { status: "Conectado" } : c));

  const contagemDepois = contarContatosPorStatusAtual(depois);
  const totalDepois = Array.from(contagemDepois.values()).reduce((a, b) => a + b, 0);

  assert.equal(totalDepois, totalAntes, "total precisa continuar EXATAMENTE igual");
  assert.equal(
    contagemDepois.get("Não conectado"),
    (antes.get("Não conectado") ?? 0) - 1,
    "origem: exatamente -1",
  );
  assert.equal(
    contagemDepois.get("Conectado"),
    (antes.get("Conectado") ?? 0) + 1,
    "destino: exatamente +1",
  );
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    if (status === "Não conectado" || status === "Conectado") continue;
    assert.equal(contagemDepois.get(status), antes.get(status), `${status} não deveria mudar`);
  }
});

// ---------------------------------------------------------------------------
// calcularMedianaDiasEntreEventos — Performance Comercial > Velocidade
// (tempo até uma etapa específica, ex.: "tempo até agendamento") — só eventos
// REAIS e datados (Nível A/B), nunca uma data reconstruída.
// ---------------------------------------------------------------------------

test("calcularMedianaDiasEntreEventos: mede dias corridos entre a primeira passagem por 'de' e a primeira por 'para' depois dela, por contato", () => {
  const sequencias: SequenciaContato[] = [
    {
      contatoId: "c1",
      statusAtual: "Em agendamento",
      eventos: [
        { status: "Convite enviado", data: "2026-01-01" },
        { status: "Em agendamento", data: "2026-01-11" },
      ],
    },
    {
      contatoId: "c2",
      statusAtual: "Em agendamento",
      eventos: [
        { status: "Convite enviado", data: "2026-01-01" },
        { status: "Em agendamento", data: "2026-01-21" },
      ],
    },
  ];
  const resultado = calcularMedianaDiasEntreEventos(
    sequencias,
    "Convite enviado",
    "Em agendamento",
  );
  assert.equal(resultado.amostra, 2);
  assert.equal(resultado.medianaDias, 15, "mediana de 10 e 20 dias é 15");
});

test("calcularMedianaDiasEntreEventos: contato sem os 2 eventos (ou com 'para' antes de 'de') nunca entra na amostra", () => {
  const sequencias: SequenciaContato[] = [
    {
      contatoId: "c1",
      statusAtual: "Convite enviado",
      eventos: [{ status: "Convite enviado", data: "2026-01-01" }],
    },
    {
      contatoId: "c2",
      statusAtual: "Convite enviado",
      eventos: [
        { status: "Em agendamento", data: "2026-01-01" },
        { status: "Convite enviado", data: "2026-01-05" },
      ],
    },
  ];
  const resultado = calcularMedianaDiasEntreEventos(
    sequencias,
    "Convite enviado",
    "Em agendamento",
  );
  assert.equal(resultado.amostra, 0);
  assert.equal(
    resultado.medianaDias,
    null,
    "sem amostra nunca é 0 — é 'sem histórico', nunca 'instantâneo'",
  );
});

// ---------------------------------------------------------------------------
// calcularEvolucaoEntradasEtapa — Performance Comercial > Evolução. Delega
// para filtrarContatosQueAlcancaramEtapaNoPeriodo (mesma régua exata dos
// KPIs) — a soma dos pontos da série precisa bater com o total do KPI.
// ---------------------------------------------------------------------------

test("calcularEvolucaoEntradasEtapa: soma dos pontos da série bate exatamente com calcularEntradasEtapaNoPeriodo (mesma régua, nunca uma segunda contagem)", () => {
  const contatos = [
    { id: "c1", status: "Conectado" },
    { id: "c2", status: "Conectado" },
  ];
  const sequenciasPorContato = new Map<string, SequenciaContato>([
    [
      "c1",
      {
        contatoId: "c1",
        statusAtual: "Conectado",
        eventos: [
          { status: "Convite enviado", data: "2026-01-05" },
          { status: "Conectado", data: "2026-01-10" },
        ],
      },
    ],
    [
      "c2",
      {
        contatoId: "c2",
        statusAtual: "Conectado",
        eventos: [
          { status: "Convite enviado", data: "2026-02-05" },
          { status: "Conectado", data: "2026-02-15" },
        ],
      },
    ],
  ]);
  const desde = new Date(2026, 0, 1);
  const ate = new Date(2026, 2, 1);
  const serie = calcularEvolucaoEntradasEtapa(
    contatos,
    sequenciasPorContato,
    "Conectado",
    desde,
    ate,
    "mes",
  );
  const somaSerie = serie.reduce((s, p) => s + p.total, 0);
  const totalKpi = calcularEntradasEtapaNoPeriodo(
    contatos,
    sequenciasPorContato,
    "Conectado",
    desde,
    ate,
  ).noPeriodo;
  assert.equal(somaSerie, totalKpi);
  assert.equal(serie.length, 2, "um ponto para janeiro, outro para fevereiro");
});

test("calcularEvolucaoEntradasEtapa: sem nenhuma entrada no período, retorna lista vazia (nunca inventa um ponto zerado)", () => {
  const serie = calcularEvolucaoEntradasEtapa(
    [],
    new Map(),
    "Conectado",
    new Date(2026, 0, 1),
    new Date(2026, 2, 1),
    "semana",
  );
  assert.deepEqual(serie, []);
});

// ---------------------------------------------------------------------------
// TEMPO DE PERMANÊNCIA POR ETAPA (auditoria de 2026-09-05).
//
// Substitui `calcularTempoPorEtapa`, que misturava tempo com estoque e errava
// a semântica em 4 pontos (regressão contada como conclusão, "Ainda na etapa"
// como estoque, Perdido/Ganho como etapa, ordem não canônica). Cada teste
// abaixo trava uma dessas correções.
// ---------------------------------------------------------------------------

test("permanência: transição normal Convite enviado -> Conectado mede a duração e conta 1 avanço", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-01T00:00:00Z"),
    t("c1", "Convite enviado", "Conectado", "2026-01-04T00:00:00Z"),
  ]);
  const r = calcularTempoPermanenciaPorEtapa(seqs);
  const convite = r.find((x) => x.etapa === "Convite enviado")!;
  assert.equal(convite.medianaDias, 3);
  assert.equal(convite.avancaram, 1);
});

test("permanência: mediana de vários contatos com durações diferentes (quantidade PAR = média dos centrais)", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-01T00:00:00Z"),
    t("c1", "Convite enviado", "Conectado", "2026-01-02T00:00:00Z"),
    t("c2", null, "Convite enviado", "2026-02-01T00:00:00Z"),
    t("c2", "Convite enviado", "Conectado", "2026-02-06T00:00:00Z"),
  ]);
  const convite = calcularTempoPermanenciaPorEtapa(seqs).find(
    (x) => x.etapa === "Convite enviado",
  )!;
  assert.equal(convite.medianaDias, 3);
  assert.equal(convite.avancaram, 2);
});

test("permanência: quantidade ÍMPAR de amostras usa o valor central", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-02" },
    ]),
    seq("c2", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-05" },
    ]),
    seq("c3", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-11" },
    ]),
  ];
  const conectado = calcularTempoPermanenciaPorEtapa(seqs).find((x) => x.etapa === "Conectado")!;
  assert.equal(conectado.medianaDias, 4);
  assert.equal(conectado.avancaram, 3);
});

test("permanência: contato AINDA na etapa não entra na mediana nem em contatos que avançaram", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-03" },
    ]),
    seq("c2", [{ status: "Conectado", data: "2026-01-01" }]),
  ];
  const conectado = calcularTempoPermanenciaPorEtapa(seqs).find((x) => x.etapa === "Conectado")!;
  assert.equal(conectado.avancaram, 1, "só o contato que avançou entra na amostra");
  assert.equal(conectado.medianaDias, 2, "o parado não pode puxar a mediana");
});

test("permanência: etapa em que NINGUÉM avançou não gera linha (nunca uma linha inventada com 0)", () => {
  const seqs = [seq("c1", [{ status: "Conectado", data: "2026-01-01" }])];
  assert.deepEqual(calcularTempoPermanenciaPorEtapa(seqs), []);
});

test("permanência: REGRESSÃO nunca conta como avanço (era o bug principal da versão antiga)", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Convite enviado", data: "2026-01-03" },
    ]),
  ];
  const r = calcularTempoPermanenciaPorEtapa(seqs);
  assert.ok(
    !r.some((x) => x.etapa === "Conectado"),
    "sair de Conectado para uma etapa ANTERIOR não é atravessar a etapa",
  );
});

test("permanência: sair para Perdido não é avanço — encerramento negativo nunca conta", () => {
  const seqs = [
    seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Perdido", data: "2026-01-05" },
    ]),
  ];
  assert.deepEqual(calcularTempoPermanenciaPorEtapa(seqs), []);
});

test("permanência: Perdido e Ganho NUNCA aparecem como etapa da tabela", () => {
  const seqs = [
    seq("c1", [
      { status: "Em proposta", data: "2026-01-01" },
      { status: "Ganho", data: "2026-01-05" },
    ]),
    seq("c2", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Perdido", data: "2026-01-02" },
      { status: "Em nutrição", data: "2026-01-09" },
    ]),
  ];
  const etapas = calcularTempoPermanenciaPorEtapa(seqs).map((x) => x.etapa);
  assert.ok(!etapas.includes("Perdido"), "Perdido é encerramento, não etapa da cadência");
  assert.ok(!etapas.includes("Ganho"), "Ganho é terminal de outro processo, não etapa da cadência");
});

test("permanência: retorno a uma etapa já atingida NÃO gera segunda amostra (primeira permanência efetiva)", () => {
  const seqs = [
    seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Conectado", data: "2026-01-03" },
      { status: "Convite enviado", data: "2026-01-05" },
      { status: "Conectado", data: "2026-01-10" },
    ]),
  ];
  const r = calcularTempoPermanenciaPorEtapa(seqs);
  const convite = r.find((x) => x.etapa === "Convite enviado")!;
  assert.equal(convite.avancaram, 1, "a reentrada não duplica o contato na amostra");
  assert.equal(convite.medianaDias, 2, "mede a PRIMEIRA permanência, não a segunda");
  assert.ok(
    !r.some((x) => x.etapa === "Conectado"),
    "Conectado nunca foi seguido de etapa POSTERIOR — não há avanço a medir",
  );
});

test("permanência: transição ANULADA não conta (nem como entrada, nem como saída)", () => {
  const historico = [
    t("c1", "Convite enviado", "Conectado", "2026-01-02T00:00:00Z", { id: "r1" }),
    t("c1", "Conectado", "Convite enviado", "2026-01-02T01:00:00Z", {
      id: "r2",
      anula_transicao_id: "r1",
    }),
    t("c1", "Convite enviado", "Conectado", "2026-01-20T00:00:00Z", { id: "r3" }),
  ];
  const r = calcularTempoPermanenciaPorEtapa(agruparHistoricoPorContato(historico));
  assert.ok(
    !r.some((x) => x.etapa === "Conectado"),
    "o Conectado anulado não pode virar entrada de uma permanência",
  );
});

test("permanência: CORREÇÃO não é passagem comercial — não vira avanço nem encurta a permanência", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", null, "Convite enviado", "2026-01-01T00:00:00Z", { id: "r0" }),
    t("c1", "Convite enviado", "Conectado", "2026-01-02T00:00:00Z", { id: "r1" }),
    t("c1", "Conectado", "Convite enviado", "2026-01-02T01:00:00Z", {
      id: "r2",
      anula_transicao_id: "r1",
    }),
    t("c1", "Convite enviado", "Conectado", "2026-01-11T00:00:00Z", { id: "r3" }),
  ]);
  const convite = calcularTempoPermanenciaPorEtapa(seqs).find(
    (x) => x.etapa === "Convite enviado",
  )!;
  assert.equal(
    convite.medianaDias,
    10,
    "a permanência é até a conexão REAL (10 dias), nunca até o engano corrigido (1 dia)",
  );
  assert.equal(convite.avancaram, 1);
});

test("permanência: entrada INFERIDA do status_anterior nunca é usada como início (duração seria 0 por construção)", () => {
  const seqs = agruparHistoricoPorContato([
    t("c1", "Convite enviado", "Conectado", "2026-01-10T00:00:00Z"),
  ]);
  const r = calcularTempoPermanenciaPorEtapa(seqs);
  assert.ok(
    !r.some((x) => x.etapa === "Convite enviado"),
    "sem data real de entrada, a duração não é calculável — nunca inventar 0",
  );
});

test("permanência: entrada com data NÃO CONFIÁVEL (reconciliação) nunca vira duração", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2026-01-01", dataConfiavel: false },
      { status: "Em nutrição", data: "2026-01-05" },
    ]),
  ];
  assert.deepEqual(
    calcularTempoPermanenciaPorEtapa(seqs),
    [],
    "a data é a da correção no CRM, não a do fato comercial",
  );
});

test("permanência: ordem CANÔNICA da cadência, nunca alfabética nem por valor nem por ordem de chegada", () => {
  const seqs = [
    seq("c1", [
      { status: "Agendado", data: "2026-01-01" },
      { status: "Em proposta", data: "2026-01-02" },
    ]),
    seq("c2", [
      { status: "Não conectado", data: "2026-01-01" },
      { status: "Convite enviado", data: "2026-01-02" },
    ]),
    seq("c3", [
      { status: "Em nutrição", data: "2026-01-01" },
      { status: "Em agendamento", data: "2026-01-02" },
    ]),
    seq("c4", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Conectado", data: "2026-01-02" },
    ]),
    seq("c5", [
      { status: "Conectado", data: "2026-01-01" },
      { status: "Em nutrição", data: "2026-01-02" },
    ]),
    seq("c6", [
      { status: "Em agendamento", data: "2026-01-01" },
      { status: "Agendado", data: "2026-01-02" },
    ]),
  ];
  assert.deepEqual(
    calcularTempoPermanenciaPorEtapa(seqs).map((x) => x.etapa),
    ["Não conectado", "Convite enviado", "Conectado", "Em nutrição", "Em agendamento", "Agendado"],
  );
});

test("permanência: período filtra pela ENTRADA na etapa (coorte), igual ao resto da aba", () => {
  const seqs = [
    seq("c1", [
      { status: "Conectado", data: "2025-01-01" },
      { status: "Em nutrição", data: "2025-01-10" },
    ]),
    seq("c2", [
      { status: "Conectado", data: "2026-08-05" },
      { status: "Em nutrição", data: "2026-08-08" },
    ]),
  ];
  const conectado = calcularTempoPermanenciaPorEtapa(seqs, {
    desde: new Date("2026-08-01"),
    ate: new Date("2026-08-31"),
  }).find((x) => x.etapa === "Conectado")!;
  assert.equal(conectado.avancaram, 1, "só c2 entrou em Conectado dentro do período");
});

test("permanência: status LEGADO (fora da cadência vigente) nunca vira linha", () => {
  const seqs = [
    seq("c1", [
      { status: "Convite enviado", data: "2026-01-01" },
      { status: "Respondeu", data: "2026-01-04" },
      { status: "Apresentação enviada", data: "2026-01-10" },
    ]),
  ];
  const etapas = calcularTempoPermanenciaPorEtapa(seqs).map((x) => x.etapa);
  assert.ok(!etapas.includes("Respondeu"));
  assert.ok(!etapas.includes("Apresentação enviada"));
  assert.ok(
    !etapas.includes("Convite enviado"),
    "Respondeu não é etapa da cadência vigente, então sair para ela não é avanço mensurável",
  );
});

test("formatarDuracaoDias: menos de 24h nunca vira 0 dias (a informação existe: data_transicao é timestamptz)", () => {
  assert.equal(formatarDuracaoDias(0), "menos de 1 dia");
  assert.equal(formatarDuracaoDias(0.02), "menos de 1 dia");
  assert.equal(formatarDuracaoDias(0.571), "menos de 1 dia");
  assert.equal(formatarDuracaoDias(0.999), "menos de 1 dia");
});

test("formatarDuracaoDias: 1 dia no singular, demais no plural, arredondando", () => {
  assert.equal(formatarDuracaoDias(1), "1 dia");
  assert.equal(formatarDuracaoDias(1.4), "1 dia");
  assert.equal(formatarDuracaoDias(1.6), "2 dias");
  assert.equal(formatarDuracaoDias(2.996), "3 dias");
  assert.equal(formatarDuracaoDias(3.106), "3 dias");
});

test("formatarDuracaoDias: null é traço (não calculável), nunca 0", () => {
  assert.equal(formatarDuracaoDias(null), "—");
});

test("agruparHistoricoPorContato: linha ÓRFÃ (contato_id nulo, contato excluído) nunca vira sequência — sem contato fantasma", () => {
  // 2 contatos EXCLUÍDOS diferentes (FK ON DELETE SET NULL) + 1 contato vivo.
  // Sem a guarda, as órfãs caem no mesmo balde e viram uma jornada costurada.
  const historico = [
    t(null as unknown as string, "Não conectado", "Convite enviado", "2026-08-20T00:00:00Z"),
    t(null as unknown as string, "Não conectado", "Convite enviado", "2026-08-25T00:00:00Z"),
    t(null as unknown as string, "Convite enviado", "Conectado", "2026-08-27T00:00:00Z"),
    t("c1", null, "Convite enviado", "2026-08-01T00:00:00Z"),
    t("c1", "Convite enviado", "Conectado", "2026-08-03T00:00:00Z"),
  ];
  const seqs = agruparHistoricoPorContato(historico);
  assert.deepEqual(
    seqs.map((s) => s.contatoId),
    ["c1"],
    "só o contato real vira sequência",
  );
  const convite = calcularTempoPermanenciaPorEtapa(seqs).find(
    (x) => x.etapa === "Convite enviado",
  )!;
  assert.equal(convite.avancaram, 1, "o fantasma não pode inflar a amostra");
  assert.equal(convite.medianaDias, 2, "nem contaminar a mediana com uma duração costurada");
});
