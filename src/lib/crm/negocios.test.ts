// ---------------------------------------------------------------------------
// Testes de calcularStatsNegocios/statusPermitidosPorView/normalizarStatusNegocio
// — usadas pela página /negocios (cards agregados + filtro de view na query
// Supabase) e pelo indicador de situação de negócios de /empresas.
//
// REESTRUTURAÇÃO Leads → Oportunidades → Negócios (2026-08-27): Negócio
// deixa de ser um segundo pipeline de pré-venda (10 status) e passa a
// representar só o ciclo contratual (3 status: Ativo/Em renovação/Encerrado).
//
// Rodar: npx tsx --test src/lib/crm/negocios.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularStatsNegocios,
  statusPermitidosPorView,
  matchesNegocioView,
  normalizarStatusNegocio,
  isStatusNegocioOficial,
  getOpcoesStatusNegocioComLegado,
  getSituacaoNegociosEmpresa,
  STATUS_NEGOCIO_ALIASES,
  STATUS_NEGOCIO_EM_ABERTO,
  isNegocioAtivo,
  validarPrazoNegocio,
  proximaAcaoNegocio,
  type NegocioView,
} from "./negocios";
import { STATUS_NEGOCIO } from "./constants";

// ---------------------------------------------------------------------------
// Normalização de status legado (régua de pré-venda) para os 3 status
// contratuais oficiais.
// ---------------------------------------------------------------------------

test("STATUS_NEGOCIO são exatamente os 3 status contratuais oficiais, nesta ordem", () => {
  assert.deepEqual(STATUS_NEGOCIO, ["Ativo", "Em renovação", "Encerrado"]);
});

test("normalizarStatusNegocio: qualquer status legado de pré-venda (não-Perdida) vira 'Ativo' — nunca esconde negócio real como encerrado", () => {
  for (const legado of [
    "Proposta em preparação",
    "Proposta enviada",
    "Em negociação",
    "Aguardando retorno",
    "Reunião de negociação agendada",
    "Ajuste de proposta solicitado",
    "Aprovada",
    "Pausada",
    "Ganha",
  ]) {
    assert.equal(normalizarStatusNegocio(legado), "Ativo", `"${legado}" deveria virar "Ativo"`);
  }
});

test("normalizarStatusNegocio: 'Perdida' (única grafia legada de desfecho negativo) vira 'Encerrado'", () => {
  assert.equal(normalizarStatusNegocio("Perdida"), "Encerrado");
});

test("normalizarStatusNegocio: status já oficial mantém-se intacto", () => {
  for (const oficial of STATUS_NEGOCIO) assert.equal(normalizarStatusNegocio(oficial), oficial);
});

test("normalizarStatusNegocio nunca lança e cai no fallback 'Ativo' para valor vazio/desconhecido", () => {
  assert.equal(normalizarStatusNegocio(null), "Ativo");
  assert.equal(normalizarStatusNegocio("valor nunca visto"), "Ativo");
});

test("isStatusNegocioOficial aceita só os 3 status oficiais", () => {
  for (const oficial of STATUS_NEGOCIO) assert.equal(isStatusNegocioOficial(oficial), true);
  assert.equal(isStatusNegocioOficial("Em negociação"), false);
  assert.equal(isStatusNegocioOficial("Ganha"), false);
});

test("getOpcoesStatusNegocioComLegado: sem valor legado, devolve só os 3 oficiais; com legado, acrescenta só o valor atual", () => {
  assert.deepEqual(getOpcoesStatusNegocioComLegado(null), STATUS_NEGOCIO);
  assert.deepEqual(getOpcoesStatusNegocioComLegado("Ativo"), STATUS_NEGOCIO);
  assert.deepEqual(getOpcoesStatusNegocioComLegado("Em negociação"), [
    ...STATUS_NEGOCIO,
    "Em negociação",
  ]);
});

// ---------------------------------------------------------------------------
// calcularStatsNegocios — cards agregados de /negocios.
// ---------------------------------------------------------------------------

const NEGOCIOS_FIXTURE = [
  { status: "Proposta em preparação", valor_total: 1000 }, // legado -> Ativo
  { status: "Em negociação", valor_total: 8000 }, // legado -> Ativo
  { status: "Ativo", valor_total: 5000 },
  { status: "Em renovação", valor_total: 3000 },
  { status: "Ganha", valor_total: 10000 }, // legado -> Ativo
  { status: "Perdida", valor_total: 2000 }, // legado -> Encerrado
  { status: "Encerrado", valor_total: 500 },
];

test("calcularStatsNegocios: contagem e soma de valor por grupo (status normalizado) batem com a fixture", () => {
  const stats = calcularStatsNegocios(NEGOCIOS_FIXTURE);
  // Ativo: Proposta em preparação, Em negociação, Ativo, Ganha -> 4
  assert.equal(stats.ativos.count, 4);
  assert.equal(stats.ativos.valor, 1000 + 8000 + 5000 + 10000);
  assert.equal(stats.emRenovacao.count, 1);
  assert.equal(stats.emRenovacao.valor, 3000);
  // Encerrado: Perdida, Encerrado -> 2
  assert.equal(stats.encerrados.count, 2);
  assert.equal(stats.encerrados.valor, 2000 + 500);
});

test("calcularStatsNegocios: valorContratado soma Ativo + Em renovação, nunca Encerrado", () => {
  const stats = calcularStatsNegocios(NEGOCIOS_FIXTURE);
  assert.equal(stats.valorContratado, stats.ativos.valor + stats.emRenovacao.valor);
});

test("calcularStatsNegocios: lista vazia não lança erro, tudo zerado", () => {
  const stats = calcularStatsNegocios([]);
  assert.deepEqual(stats, {
    ativos: { count: 0, valor: 0 },
    emRenovacao: { count: 0, valor: 0 },
    encerrados: { count: 0, valor: 0 },
    valorContratado: 0,
  });
});

test("calcularStatsNegocios: valor_total null conta como 0, nunca NaN", () => {
  const stats = calcularStatsNegocios([{ status: "Ativo", valor_total: null }]);
  assert.equal(stats.ativos.valor, 0);
  assert.ok(!Number.isNaN(stats.ativos.valor));
});

// ---------------------------------------------------------------------------
// Views/filtros de /negocios.
// ---------------------------------------------------------------------------

const VIEWS: NegocioView[] = ["todos", "ativos", "em-renovacao", "encerrados"];

test("statusPermitidosPorView: 'todos' não filtra (null = sem .in() na query)", () => {
  assert.equal(statusPermitidosPorView("todos"), null);
});

test("statusPermitidosPorView: cada view (exceto 'todos') bate 1:1 com matchesNegocioView para toda a régua legada + oficial de status", () => {
  const TODOS_STATUS = [
    ...STATUS_NEGOCIO_ALIASES.Ativo,
    ...STATUS_NEGOCIO_ALIASES["Em renovação"],
    ...STATUS_NEGOCIO_ALIASES.Encerrado,
  ];
  for (const view of VIEWS) {
    const permitidos = statusPermitidosPorView(view);
    for (const status of TODOS_STATUS) {
      const esperado = matchesNegocioView({ status, valor_total: null }, view);
      const obtido = permitidos === null ? true : permitidos.includes(status);
      assert.equal(
        obtido,
        esperado,
        `view=${view} status=${status}: statusPermitidosPorView (${obtido}) divergiu de matchesNegocioView (${esperado})`,
      );
    }
  }
});

test("statusPermitidosPorView: 'em-renovacao'/'encerrados' batem com os aliases oficiais", () => {
  assert.deepEqual(statusPermitidosPorView("em-renovacao"), STATUS_NEGOCIO_ALIASES["Em renovação"]);
  assert.deepEqual(statusPermitidosPorView("encerrados"), STATUS_NEGOCIO_ALIASES.Encerrado);
});

test("STATUS_NEGOCIO_EM_ABERTO é a união de Ativo + Em renovação (nunca Encerrado)", () => {
  assert.deepEqual(STATUS_NEGOCIO_EM_ABERTO, [
    ...STATUS_NEGOCIO_ALIASES.Ativo,
    ...STATUS_NEGOCIO_ALIASES["Em renovação"],
  ]);
  assert.ok(!STATUS_NEGOCIO_EM_ABERTO.includes("Encerrado"));
  assert.ok(!STATUS_NEGOCIO_EM_ABERTO.includes("Perdida"));
});

// ---------------------------------------------------------------------------
// getSituacaoNegociosEmpresa — indicador de /empresas.
// ---------------------------------------------------------------------------

test("getSituacaoNegociosEmpresa: prioridade em_renovacao > ativo > encerrado > sem_negocio", () => {
  assert.equal(getSituacaoNegociosEmpresa([]).statusResumo, "sem_negocio");
  assert.equal(
    getSituacaoNegociosEmpresa([{ status: "Encerrado", valor_total: 100 }]).statusResumo,
    "encerrado",
  );
  assert.equal(
    getSituacaoNegociosEmpresa([
      { status: "Encerrado", valor_total: 100 },
      { status: "Ativo", valor_total: 200 },
    ]).statusResumo,
    "ativo",
  );
  assert.equal(
    getSituacaoNegociosEmpresa([
      { status: "Ativo", valor_total: 200 },
      { status: "Em renovação", valor_total: 300 },
    ]).statusResumo,
    "em_renovacao",
  );
});

test("getSituacaoNegociosEmpresa: status legado é normalizado antes de classificar", () => {
  const situacao = getSituacaoNegociosEmpresa([{ status: "Em negociação", valor_total: 500 }]);
  assert.equal(situacao.statusResumo, "ativo");
  assert.equal(situacao.qtdAtivo, 1);
});

test("getSituacaoNegociosEmpresa: valorAtivo soma Ativo + Em renovação, nunca Encerrado", () => {
  const situacao = getSituacaoNegociosEmpresa([
    { status: "Ativo", valor_total: 100 },
    { status: "Em renovação", valor_total: 200 },
    { status: "Encerrado", valor_total: 9999 },
  ]);
  assert.equal(situacao.valorAtivo, 300);
});

// ---------------------------------------------------------------------------
// Prazo de negócios (migration 20260713110000, aplicada em 2026-07-14) —
// isNegocioAtivo/validarPrazoNegocio/proximaAcaoNegocio.
// ---------------------------------------------------------------------------

test("isNegocioAtivo: true para 'Ativo'/'Em renovação' (e legado equivalente), false para 'Encerrado'/'Perdida'", () => {
  assert.equal(isNegocioAtivo("Ativo"), true);
  assert.equal(isNegocioAtivo("Em renovação"), true);
  assert.equal(isNegocioAtivo("Proposta em preparação"), true); // legado -> Ativo
  assert.equal(isNegocioAtivo("Encerrado"), false);
  assert.equal(isNegocioAtivo("Perdida"), false);
});

test("(5/6/7) validarPrazoNegocio: negócio ATIVO exige próxima ação, data e prioridade — cada campo faltando gera erro específico", () => {
  const base = { status: "Ativo" };
  assert.match(validarPrazoNegocio(base)!, /próxima ação/i);
  assert.match(validarPrazoNegocio({ ...base, proxima_acao: "Enviar contrato" })!, /data/i);
  assert.match(
    validarPrazoNegocio({
      ...base,
      proxima_acao: "Enviar contrato",
      proximo_followup: "2026-07-20",
    })!,
    /prioridade/i,
  );
  assert.equal(
    validarPrazoNegocio({
      ...base,
      proxima_acao: "Enviar contrato",
      proximo_followup: "2026-07-20",
      prioridade: "Média",
    }),
    null,
  );
});

test("validarPrazoNegocio: prioridade fora da lista oficial é rejeitada", () => {
  const erro = validarPrazoNegocio({
    status: "Ativo",
    proxima_acao: "Enviar contrato",
    proximo_followup: "2026-07-20",
    prioridade: "Crítica",
  });
  assert.match(erro!, /prioridade/i);
});

test("(8) validarPrazoNegocio: negócio ENCERRADO nunca exige próxima ação/data/prioridade", () => {
  assert.equal(validarPrazoNegocio({ status: "Encerrado" }), null);
  assert.equal(validarPrazoNegocio({ status: "Perdida" }), null);
});

test("proximaAcaoNegocio: proximo_followup (data) já é real hoje — sempre usado, independente da flag", () => {
  const n = { proximo_followup: "2026-07-20", proxima_acao: "Ligar", prioridade: "Alta" };
  assert.equal(proximaAcaoNegocio(n, false).dataPrevista, "2026-07-20");
  assert.equal(proximaAcaoNegocio(n, true).dataPrevista, "2026-07-20");
});

test("proximaAcaoNegocio: com a flag false, proxima_acao/prioridade são SEMPRE null, mesmo que a coluna venha preenchida", () => {
  const n = { proximo_followup: "2026-07-20", proxima_acao: "Ligar", prioridade: "Alta" };
  const resultado = proximaAcaoNegocio(n, false);
  assert.equal(resultado.proximoPasso, null);
  assert.equal(resultado.prioridade, null);
});

test("proximaAcaoNegocio: com a flag true, usa proxima_acao/prioridade reais", () => {
  const n = { proximo_followup: "2026-07-20", proxima_acao: "Ligar", prioridade: "Alta" };
  assert.deepEqual(proximaAcaoNegocio(n, true), {
    dataPrevista: "2026-07-20",
    prioridade: "Alta",
    proximoPasso: "Ligar",
  });
});

test("proximaAcaoNegocio: proximo_followup null nunca lança, dataPrevista vira null", () => {
  assert.equal(proximaAcaoNegocio({ proximo_followup: null }, true).dataPrevista, null);
});
