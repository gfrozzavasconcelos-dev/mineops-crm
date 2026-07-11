// ---------------------------------------------------------------------------
// Testes de calcularStatsNegocios/statusPermitidosPorView — usadas pela
// migração server-side de /negocios (cards agregados + filtro de view na
// query Supabase). Mesmas regras de sempre (matchesNegocioView/STATUS_NEGOCIO_*),
// só verificando que a extração para função pura não mudou nenhum resultado.
//
// Rodar: npx tsx --test src/lib/crm/negocios.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularStatsNegocios,
  statusPermitidosPorView,
  matchesNegocioView,
  STATUS_NEGOCIO_PROPOSTA_ENVIADA,
  STATUS_NEGOCIO_EM_NEGOCIACAO,
  STATUS_NEGOCIO_EM_ABERTO,
  type NegocioView,
} from "./negocios";

const NEGOCIOS_FIXTURE = [
  { status: "Proposta em preparação", valor_total: 1000, probabilidade: 10 },
  { status: "Proposta enviada", valor_total: 5000, probabilidade: 30 },
  { status: "Em negociação", valor_total: 8000, probabilidade: 50 },
  { status: "Aguardando retorno", valor_total: 3000, probabilidade: 40 },
  { status: "Ganha", valor_total: 10000, probabilidade: 100 },
  { status: "Perdida", valor_total: 2000, probabilidade: 0 },
  { status: "Pausada", valor_total: 500, probabilidade: 5 },
];

test("calcularStatsNegocios: contagem e soma de valor por grupo batem com os status da fixture", () => {
  const stats = calcularStatsNegocios(NEGOCIOS_FIXTURE);
  // "propostas enviadas" inclui Proposta enviada, Em negociação, Aguardando
  // retorno, Ganha, Perdida (ver STATUS_NEGOCIO_PROPOSTA_ENVIADA) — 5 no total.
  assert.equal(stats.enviadas.count, 5);
  assert.equal(stats.enviadas.valor, 5000 + 8000 + 3000 + 10000 + 2000);
  assert.equal(stats.emNegociacao.count, 2); // Em negociação + Aguardando retorno
  assert.equal(stats.emNegociacao.valor, 8000 + 3000);
  assert.deepEqual(stats.ganhos, { count: 1, valor: 10000 });
  assert.deepEqual(stats.perdidos, { count: 1, valor: 2000 });
});

test("calcularStatsNegocios: valorAberto soma só os status 'em aberto' (nunca Ganha/Perdida)", () => {
  const stats = calcularStatsNegocios(NEGOCIOS_FIXTURE);
  // STATUS_NEGOCIO_EM_ABERTO: Proposta em preparação, Proposta enviada, Em negociação,
  // Aguardando retorno, Reunião de negociação agendada, Ajuste de proposta solicitado, Aprovada, Pausada.
  const esperado = 1000 + 5000 + 8000 + 3000 + 500;
  assert.equal(stats.valorAberto, esperado);
});

test("calcularStatsNegocios: valorPonderado pondera só os 'em aberto' pela probabilidade (0-100 -> fração)", () => {
  const stats = calcularStatsNegocios(NEGOCIOS_FIXTURE);
  const esperado = 1000 * 0.1 + 5000 * 0.3 + 8000 * 0.5 + 3000 * 0.4 + 500 * 0.05;
  assert.ok(Math.abs(stats.valorPonderado - esperado) < 0.001);
});

test("calcularStatsNegocios: lista vazia não lança erro, tudo zerado", () => {
  const stats = calcularStatsNegocios([]);
  assert.deepEqual(stats, {
    enviadas: { count: 0, valor: 0 },
    emNegociacao: { count: 0, valor: 0 },
    ganhos: { count: 0, valor: 0 },
    perdidos: { count: 0, valor: 0 },
    valorAberto: 0,
    valorPonderado: 0,
  });
});

test("calcularStatsNegocios: valor_total/probabilidade null contam como 0, nunca NaN", () => {
  const stats = calcularStatsNegocios([{ status: "Ganha", valor_total: null, probabilidade: null }]);
  assert.equal(stats.ganhos.valor, 0);
  assert.ok(!Number.isNaN(stats.ganhos.valor));
});

const VIEWS: NegocioView[] = [
  "todos", "propostas-enviadas", "em-negociacao", "ganhos", "perdidos", "valor-em-aberto", "valor-ponderado",
];

test("statusPermitidosPorView: 'todos' não filtra (null = sem .in() na query)", () => {
  assert.equal(statusPermitidosPorView("todos"), null);
});

test("statusPermitidosPorView: cada view (exceto 'todos') bate 1:1 com matchesNegocioView para toda a régua oficial de status", () => {
  const TODOS_STATUS = [
    "Proposta em preparação", "Proposta enviada", "Em negociação", "Aguardando retorno",
    "Reunião de negociação agendada", "Ajuste de proposta solicitado", "Aprovada", "Pausada",
    "Ganha", "Perdida",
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

test("statusPermitidosPorView: 'ganhos'/'perdidos' são status únicos e exatos", () => {
  assert.deepEqual(statusPermitidosPorView("ganhos"), ["Ganha"]);
  assert.deepEqual(statusPermitidosPorView("perdidos"), ["Perdida"]);
});

test("statusPermitidosPorView: 'valor-em-aberto' e 'valor-ponderado' usam a mesma lista (STATUS_NEGOCIO_EM_ABERTO)", () => {
  assert.deepEqual(statusPermitidosPorView("valor-em-aberto"), STATUS_NEGOCIO_EM_ABERTO);
  assert.deepEqual(statusPermitidosPorView("valor-ponderado"), STATUS_NEGOCIO_EM_ABERTO);
});

test("statusPermitidosPorView: 'propostas-enviadas'/'em-negociacao' batem com as constantes oficiais", () => {
  assert.deepEqual(statusPermitidosPorView("propostas-enviadas"), STATUS_NEGOCIO_PROPOSTA_ENVIADA);
  assert.deepEqual(statusPermitidosPorView("em-negociacao"), STATUS_NEGOCIO_EM_NEGOCIACAO);
});
