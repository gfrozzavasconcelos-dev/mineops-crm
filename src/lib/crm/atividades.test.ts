// ---------------------------------------------------------------------------
// Testes da regra de follow-up para o novo status "Em conversa" (não deve ter
// cadência automática inventada — ver comentário em constants.ts/situacao.ts).
//
// Rodar: npx tsx --test src/lib/crm/atividades.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularProximoFollowupPorStatus,
  aplicarRegraFollowupPorStatus,
  STATUS_COM_CADENCIA_AUTOMATICA,
  getRotuloReagendarCadencia,
  isTarefaSemAtividade,
  getResumoAtividades,
  getIntervaloFollowupPreset,
  FOLLOWUP_PRESETS,
  type NaturezaAtividade,
} from "./atividades";

test("'Em conversa' NÃO tem cadência automática (não está em STATUS_COM_CADENCIA_AUTOMATICA)", () => {
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Em conversa"));
});

test("calcularProximoFollowupPorStatus('Em conversa') não inventa prazo — retorna null", () => {
  assert.equal(calcularProximoFollowupPorStatus("Em conversa", "2026-01-10"), null);
});

test("aplicarRegraFollowupPorStatus: contato SAI da cadência automática para 'Em conversa' -> limpa proximo_followup", () => {
  // Contato estava "Convite enviado" (cadência automática) e passa para "Em conversa".
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Convite enviado", data_primeira_abordagem: "2026-01-01" },
    "Em conversa",
  );
  assert.equal(patch.status, "Em conversa");
  assert.equal(patch.proximo_followup, null); // limpo, mesma regra já usada para qualquer saída da cadência
});

test("aplicarRegraFollowupPorStatus: contato já estava FORA da cadência e muda para 'Em conversa' -> não mexe no campo", () => {
  // Contato estava "Respondeu" (fora da cadência automática) e passa para "Em conversa" —
  // proximo_followup pode ter sido definido manualmente (tarefa/interação); não deve ser tocado.
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Respondeu", data_primeira_abordagem: "2026-01-01" },
    "Em conversa",
  );
  assert.equal(patch.status, "Em conversa");
  assert.equal("proximo_followup" in patch, false); // chave ausente = não mexe no campo existente
});

test("aplicarRegraFollowupPorStatus: contato preenche data_primeira_abordagem ao entrar em 'Em conversa' pela primeira vez", () => {
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Não abordado", data_primeira_abordagem: null },
    "Em conversa",
  );
  assert.equal(patch.status, "Em conversa");
  assert.ok(patch.data_primeira_abordagem); // mesma regra genérica (status !== "Não abordado") já usada para todos os outros
});

// ---------------------------------------------------------------------------
// Rodada 2 da auditoria — "Atividades de hoje"/"Atividades atrasadas" nunca
// incluem tarefas concluídas/canceladas. isTarefaSemAtividade() é o filtro que
// o Dashboard e /atividades aplicam ANTES de montar a lista passada para
// getResumoAtividades (ver src/routes/index.tsx) — testado aqui isoladamente
// e também na composição completa (filtrar → montar → resumir).
// ---------------------------------------------------------------------------

test("isTarefaSemAtividade: só 'Concluída' e 'Cancelada' são consideradas sem atividade", () => {
  assert.equal(isTarefaSemAtividade("Concluída"), true);
  assert.equal(isTarefaSemAtividade("Cancelada"), true);
  assert.equal(isTarefaSemAtividade("Aberta"), false);
  assert.equal(isTarefaSemAtividade("Em andamento"), false);
  assert.equal(isTarefaSemAtividade("Vencida"), false);
});

test("Atividades de hoje/atrasadas: tarefa concluída ou cancelada nunca entra na contagem, mesmo com data de hoje/atrasada", () => {
  const hoje = new Date();
  const dataHoje = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  const ontem = new Date(hoje);
  ontem.setDate(ontem.getDate() - 1);
  const dataOntem = `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, "0")}-${String(ontem.getDate()).padStart(2, "0")}`;

  const tarefas = [
    { status: "Aberta", data_vencimento: dataHoje }, // conta em "hoje"
    { status: "Concluída", data_vencimento: dataHoje }, // NÃO deve contar, mesmo vencendo hoje
    { status: "Aberta", data_vencimento: dataOntem }, // conta em "atrasadas"
    { status: "Cancelada", data_vencimento: dataOntem }, // NÃO deve contar, mesmo atrasada
  ];

  // Mesma composição usada em src/routes/index.tsx: filtra ANTES de montar o resumo.
  const resumo = getResumoAtividades(
    tarefas
      .filter((t) => !isTarefaSemAtividade(t.status))
      .map((t) => ({ dataPrevista: t.data_vencimento, natureza: "tarefa" as NaturezaAtividade })),
  );

  assert.equal(resumo.totalHoje, 1); // só a tarefa "Aberta" de hoje
  assert.equal(resumo.totalAtrasadas, 1); // só a tarefa "Aberta" atrasada
  assert.equal(resumo.totalPendentes, 2); // as 2 concluída/cancelada já foram filtradas antes de chegar aqui
});

// ---------------------------------------------------------------------------
// Revisão de status: "Mensagem enviada" → "1º MENSAGEM ENVIADA" e "Segunda
// mensagem enviada" → "2º MENSAGEM ENVIADA" — a cadência (+7 dias os dois,
// preservada de tarefa anterior) deve continuar idêntica com os nomes novos, e
// os nomes ANTIGOS não devem mais disparar cadência (a normalização de leitura
// fica em situacao.ts, não aqui).
// ---------------------------------------------------------------------------

test("cadência: '1º MENSAGEM ENVIADA' calcula +7 dias, mesmo prazo já validado", () => {
  assert.equal(calcularProximoFollowupPorStatus("1º MENSAGEM ENVIADA", "2026-01-10"), "2026-01-17");
});

test("cadência: '2º MENSAGEM ENVIADA' calcula +7 dias, mesmo prazo já validado", () => {
  assert.equal(calcularProximoFollowupPorStatus("2º MENSAGEM ENVIADA", "2026-01-10"), "2026-01-17");
});

test("cadência: 'Convite enviado' continua +2 dias (não alterado nesta revisão)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Convite enviado", "2026-01-10"), "2026-01-12");
});

test("os nomes ANTIGOS não disparam cadência automática (calcularProximoFollowupPorStatus não os reconhece)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Mensagem enviada", "2026-01-10"), null);
  assert.equal(calcularProximoFollowupPorStatus("Segunda mensagem enviada", "2026-01-10"), null);
});

test("STATUS_COM_CADENCIA_AUTOMATICA usa os nomes novos, não os antigos", () => {
  assert.ok(STATUS_COM_CADENCIA_AUTOMATICA.includes("1º MENSAGEM ENVIADA"));
  assert.ok(STATUS_COM_CADENCIA_AUTOMATICA.includes("2º MENSAGEM ENVIADA"));
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Mensagem enviada"));
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Segunda mensagem enviada"));
});

test("getRotuloReagendarCadencia reconhece os nomes novos", () => {
  assert.ok(getRotuloReagendarCadencia("1º MENSAGEM ENVIADA"));
  assert.ok(getRotuloReagendarCadencia("2º MENSAGEM ENVIADA"));
  assert.equal(getRotuloReagendarCadencia("Mensagem enviada"), null);
});

test("aplicarRegraFollowupPorStatus: entrar em '1º MENSAGEM ENVIADA' calcula a nova data (+7 dias)", () => {
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Convite enviado", data_primeira_abordagem: "2026-01-01" },
    "1º MENSAGEM ENVIADA",
  );
  assert.equal(patch.status, "1º MENSAGEM ENVIADA");
  assert.ok(patch.proximo_followup);
});

// ---------------------------------------------------------------------------
// getIntervaloFollowupPreset — régua única usada pelo cabeçalho acionável da
// coluna "Próx. follow-up" (Contatos) para montar gte/lte reais no Supabase.
// ---------------------------------------------------------------------------

test("getIntervaloFollowupPreset('vencido') vai até ontem, sem limite inferior", () => {
  const r = getIntervaloFollowupPreset("vencido", "2026-01-10");
  assert.equal(r.de, null);
  assert.equal(r.ate, "2026-01-09");
});

test("getIntervaloFollowupPreset('hoje') é [hoje, hoje]", () => {
  const r = getIntervaloFollowupPreset("hoje", "2026-01-10");
  assert.deepEqual(r, { de: "2026-01-10", ate: "2026-01-10" });
});

test("getIntervaloFollowupPreset('proximos7') é [hoje, hoje+7]", () => {
  const r = getIntervaloFollowupPreset("proximos7", "2026-01-10");
  assert.deepEqual(r, { de: "2026-01-10", ate: "2026-01-17" });
});

test("getIntervaloFollowupPreset('proximos30') é [hoje, hoje+30]", () => {
  const r = getIntervaloFollowupPreset("proximos30", "2026-01-10");
  assert.deepEqual(r, { de: "2026-01-10", ate: "2026-02-09" });
});

test("getIntervaloFollowupPreset('sem'/'personalizado') não calcula intervalo — quem chama trata à parte", () => {
  assert.deepEqual(getIntervaloFollowupPreset("sem", "2026-01-10"), { de: null, ate: null });
  assert.deepEqual(getIntervaloFollowupPreset("personalizado", "2026-01-10"), {
    de: null,
    ate: null,
  });
});

test("getIntervaloFollowupPreset nunca usa UTC — vira o dia no fuso local, não em toISOString()", () => {
  // Mesma proteção de hojeISO/somarDias: se este teste usasse toISOString() por
  // engano, uma data perto da virada do dia (ex.: 23h locais) já seria o dia
  // seguinte em UTC — aqui a data base é literal, então isso valida só a
  // aritmética de somarDias, não o relógio real (que já tem teste próprio).
  const r = getIntervaloFollowupPreset("proximos7", "2026-02-28");
  assert.equal(r.ate, "2026-03-07");
});

test("FOLLOWUP_PRESETS tem exatamente os 6 presets esperados, nesta ordem", () => {
  assert.deepEqual(
    FOLLOWUP_PRESETS.map((p) => p.value),
    ["vencido", "hoje", "proximos7", "proximos30", "sem", "personalizado"],
  );
});
