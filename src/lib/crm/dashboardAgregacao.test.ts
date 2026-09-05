// ---------------------------------------------------------------------------
// Testes de construirParametrosDashboardAgregado — os parâmetros que a RPC
// dashboard_kpis_agregados usa para classificar "aberto"/"fechado" por
// entidade. A RPC em si só faz `status = ANY(array)`; toda a REGRA vive
// aqui, sempre recalculada a partir das funções centrais reais (nunca uma
// lista hardcoded) — estes testes travam essa promessa.
//
// Rodar: npx tsx --test src/lib/crm/dashboardAgregacao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  construirParametrosDashboardAgregado,
  type ValoresDistintosDashboard,
} from "./dashboardAgregacao";
import { limiteVencidoAte, isAtividadeHoje, isAtividadeAtrasada } from "./atividades";

const DISTINTOS_VAZIO: ValoresDistintosDashboard = {
  status_contato: [],
  status_tarefa: [],
  etapa_oportunidade: [],
  status_negocio: [],
  status_empresa: [],
};

test("bug real corrigido (2026-08-27): grafia legada 'Perdida'/'Ganha' de oportunidade entra em p_etapas_oportunidade_fechadas (nunca conta como aberta)", () => {
  // Cenário real: uma oportunidade legada gravada com o literal antigo
  // "Perdida"/"Ganha" (ETAPA_ALIASES, oportunidades.ts) aparece no domínio
  // real vindo do banco (dashboard_valores_distintos) — antes desta correção,
  // a comparação era feita contra o literal BRUTO, e "Perdida"/"Ganha" nunca
  // batiam ETAPAS_ENCERRADAS_OPORTUNIDADE (["Ganho","Perdido"]), então a RPC
  // contava essa oportunidade como ABERTA no card "Oportunidades abertas" do
  // Dashboard — divergindo do drill-down (/oportunidades?view=abertas), que
  // já usa isOportunidadeAtiva (normalizado).
  const distintos: ValoresDistintosDashboard = {
    ...DISTINTOS_VAZIO,
    etapa_oportunidade: ["Perdida", "Ganha", "Agendado"],
  };
  const params = construirParametrosDashboardAgregado(distintos, "2026-08-27", [], []);
  assert.ok(params.p_etapas_oportunidade_fechadas.includes("Perdida"));
  assert.ok(params.p_etapas_oportunidade_fechadas.includes("Ganha"));
  assert.ok(params.p_etapas_oportunidade_fechadas.includes("Perdido"));
  assert.ok(params.p_etapas_oportunidade_fechadas.includes("Ganho"));
  assert.ok(!params.p_etapas_oportunidade_fechadas.includes("Agendado"));
});

test("p_etapas_oportunidade_fechadas sempre inclui os 2 oficiais, mesmo sem nenhum dado real no domínio distinto", () => {
  const params = construirParametrosDashboardAgregado(DISTINTOS_VAZIO, "2026-08-27", [], []);
  assert.ok(params.p_etapas_oportunidade_fechadas.includes("Ganho"));
  assert.ok(params.p_etapas_oportunidade_fechadas.includes("Perdido"));
});

test("p_status_negocio_abertos usa isNegocioAtivo (normalizado) — legado de pré-venda real no domínio conta como aberto", () => {
  const distintos: ValoresDistintosDashboard = {
    ...DISTINTOS_VAZIO,
    status_negocio: ["Em negociação", "Perdida"],
  };
  const params = construirParametrosDashboardAgregado(distintos, "2026-08-27", [], []);
  assert.ok(params.p_status_negocio_abertos.includes("Em negociação"));
  assert.ok(!params.p_status_negocio_abertos.includes("Perdida"));
});

// ---------------------------------------------------------------------------
// p_vencido_ate (auditoria de 2026-08-30) — BUG REAL: a RPC comparava
// proximo_followup/data_vencimento direto contra p_hoje (`= p_hoje` para
// "hoje", `< p_hoje` para "atrasada"), contando sábado/domingo como atraso.
// A migration 20260830100000 troca isso por `p_vencido_ate` (limiteVencidoAte,
// atividades.ts) — "hoje" = `data > p_vencido_ate AND data <= p_hoje`,
// "atrasada" = `data <= p_vencido_ate`. Estes testes provam (1) que o
// parâmetro é calculado pela mesma função central, nunca reimplementado, e
// (2) que a NOVA fórmula SQL (espelhada aqui em TS puro, nunca executada de
// verdade — é só a prova de equivalência) concorda 100% com
// isAtividadeHoje/isAtividadeAtrasada para toda combinação relevante de data.
// ---------------------------------------------------------------------------

test("p_vencido_ate é sempre limiteVencidoAte(p_hoje) — nunca um cálculo próprio", () => {
  // Trocado de `diaUtilAnterior` para `limiteVencidoAte` na auditoria de
  // 2026-09-05: `diaUtilAnterior(sábado)` devolve a SEXTA, mas pela régua por
  // linha um follow-up de sexta só vence na segunda — o KPI do Dashboard
  // inflava "atrasadas" todo fim de semana. A lista abaixo inclui sábado
  // (2026-01-10) e domingo (2026-08-16) de propósito.
  for (const hoje of ["2026-02-16", "2026-02-17", "2026-01-10", "2026-08-05", "2026-08-16"]) {
    const params = construirParametrosDashboardAgregado(DISTINTOS_VAZIO, hoje, [], []);
    assert.equal(params.p_vencido_ate, limiteVencidoAte(hoje), hoje);
  }
});

/** Espelha em TS puro EXATAMENTE a fórmula SQL da migration 20260830100000 —
 * nunca chama o banco. Existe só para provar, por comparação automatizada
 * contra isAtividadeHoje/isAtividadeAtrasada (a fonte central real), que a
 * fórmula preparada na migration é equivalente — não é uma segunda regra. */
function classificacaoViaFormulaSql(
  data: string,
  hoje: string,
  vencidoAte: string,
): "hoje" | "atrasada" | "nenhuma" {
  if (data > vencidoAte && data <= hoje) return "hoje";
  if (data <= vencidoAte) return "atrasada";
  return "nenhuma";
}

test("fórmula SQL da migration 20260830100000 (p_vencido_ate) concorda 100% com isAtividadeHoje/isAtividadeAtrasada, para toda combinação de data em torno de uma virada de fim de semana", () => {
  const HOJE_SEGUNDA = "2026-02-16";
  const vencidoAte = limiteVencidoAte(HOJE_SEGUNDA);
  const datas = [
    "2026-02-09", // segunda anterior — bem atrasada
    "2026-02-13", // sexta — atrasada
    "2026-02-14", // sábado — hoje
    "2026-02-15", // domingo — hoje
    "2026-02-16", // segunda (hoje) — hoje
    "2026-02-17", // terça — futura (nem hoje, nem atrasada)
  ];
  for (const data of datas) {
    const viaFormula = classificacaoViaFormulaSql(data, HOJE_SEGUNDA, vencidoAte);
    const viaOraculo = isAtividadeHoje({ dataPrevista: data }, HOJE_SEGUNDA)
      ? "hoje"
      : isAtividadeAtrasada({ dataPrevista: data }, HOJE_SEGUNDA)
        ? "atrasada"
        : "nenhuma";
    assert.equal(viaFormula, viaOraculo, `data=${data}`);
  }
});
