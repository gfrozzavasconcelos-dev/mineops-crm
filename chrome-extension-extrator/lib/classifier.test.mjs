import { test } from "node:test";
import assert from "node:assert/strict";
import { classificarContatoSimul8, classificarBaseConsolidada } from "./classifier.js";

function contato(over = {}) {
  return {
    nome: "Fulano de Tal",
    cargoOriginal: "Gerente de Operações",
    linkedin: "https://www.linkedin.com/in/fulano",
    ...over,
  };
}

test("senioridades aceitas (Seção 11) são reconhecidas em PT/EN/ES", () => {
  const casos = [
    "Gerente de Operações",
    "General Manager",
    "Gerente General de Planta",
    "Coordenador Operacional",
    "Coordinator of Operations",
    "Líder de Área",
    "Head of Operations",
    "Engenheiro Sênior de Manutenção",
    "Senior Engineer",
    "Ingeniero Senior de Mantenimiento",
    "Especialista Sênior Operacional",
    "Consultor Técnico Sênior Operacional",
  ];
  for (const cargo of casos) {
    const r = classificarContatoSimul8(contato({ cargoOriginal: cargo }));
    assert.notEqual(
      r.senioridadeNormalizada,
      "Não identificada",
      `"${cargo}" deveria ter senioridade reconhecida`,
    );
    assert.notEqual(
      r.senioridadeNormalizada,
      "Excluído (Seção 12)",
      `"${cargo}" não deveria ser excluído`,
    );
  }
});

test("não exclui coordenadores e engenheiros seniores apenas por não serem executivos", () => {
  const coordenador = classificarContatoSimul8(
    contato({ cargoOriginal: "Coordenador de Manutenção" }),
  );
  const engenheiro = classificarContatoSimul8(
    contato({ cargoOriginal: "Engenheiro Sênior de Confiabilidade" }),
  );
  assert.notEqual(coordenador.prioridade, "Descartado");
  assert.notEqual(engenheiro.prioridade, "Descartado");
});

test("analistas, assistentes, estagiários e juniores são descartados (Seção 12)", () => {
  const casos = [
    "Analista de Planejamento Operacional",
    "Assistente de Manutenção",
    "Estagiário de Operações",
    "Engenheiro Júnior de Processos",
  ];
  for (const cargo of casos) {
    const r = classificarContatoSimul8(contato({ cargoOriginal: cargo }));
    assert.equal(r.prioridade, "Descartado", `"${cargo}" deveria ser descartado`);
    assert.equal(r.pontuacao, 0);
  }
});

test("aposentados e fornecedores são descartados", () => {
  assert.equal(
    classificarContatoSimul8(contato({ cargoOriginal: "Gerente Aposentado" })).prioridade,
    "Descartado",
  );
  assert.equal(
    classificarContatoSimul8(contato({ cargoOriginal: "Fornecedor de Equipamentos" })).prioridade,
    "Descartado",
  );
});

test("'técnico'/'consultor' isolados (sem termo de senioridade aceito) são descartados", () => {
  assert.equal(
    classificarContatoSimul8(contato({ cargoOriginal: "Técnico de Manutenção" })).prioridade,
    "Descartado",
  );
  assert.equal(
    classificarContatoSimul8(contato({ cargoOriginal: "Consultor de Negócios" })).prioridade,
    "Descartado",
  );
});

test("'coordenador técnico' e 'consultor técnico sênior operacional' NÃO são descartados (Seção 11 protege explicitamente)", () => {
  assert.notEqual(
    classificarContatoSimul8(contato({ cargoOriginal: "Coordenador Técnico de Processos" }))
      .prioridade,
    "Descartado",
  );
  assert.notEqual(
    classificarContatoSimul8(
      contato({ cargoOriginal: "Consultor Técnico Sênior Operacional de Manutenção" }),
    ).prioridade,
    "Descartado",
  );
});

test("gerente operacional (aderência forte) é priorizado, nunca descartado", () => {
  const r = classificarContatoSimul8(
    contato({ cargoOriginal: "Gerente de Excelência Operacional e Melhoria Contínua" }),
  );
  assert.notEqual(r.prioridade, "Descartado");
  assert.ok(r.pontuacao > 0);
});

test("coordenador com aderência funcional é priorizado", () => {
  const r = classificarContatoSimul8(
    contato({ cargoOriginal: "Coordenador de Manutenção e Confiabilidade" }),
  );
  assert.notEqual(r.prioridade, "Descartado");
});

test("engenheiro sênior com aderência funcional é considerado (não automaticamente descartado)", () => {
  const r = classificarContatoSimul8(
    contato({ cargoOriginal: "Engenheiro Sênior de Simulação de Processos" }),
  );
  assert.notEqual(r.prioridade, "Descartado");
  assert.equal(r.areaPrincipal, "Simulação");
});

test("RH é penalizado (área administrativa) quando não há aderência operacional clara", () => {
  const r = classificarContatoSimul8(contato({ cargoOriginal: "Gerente de Recursos Humanos" }));
  assert.equal(r.prioridade, "Descartado");
});

test("RH com aderência operacional muito clara não recebe a penalidade de área administrativa", () => {
  const r = classificarContatoSimul8(
    contato({
      cargoOriginal:
        "Gerente de Recursos Humanos para Transformação Digital e Excelência Operacional",
    }),
  );
  assert.ok(
    !r.justificativa.includes("área administrativa"),
    "não deveria aplicar a penalidade de área administrativa quando há aderência operacional clara",
  );
});

test("cargo genérico (só o título de senioridade, sem qualificador) é penalizado", () => {
  const r = classificarContatoSimul8(contato({ cargoOriginal: "Gerente" }));
  assert.ok(r.justificativa.includes("cargo genérico"));
});

test("pontuação nunca passa de 100 nem fica negativa", () => {
  const r1 = classificarContatoSimul8(
    contato({
      cargoOriginal:
        "Gerente Geral de Excelência Operacional, Planejamento Integrado e Simulação Corporativa",
    }),
  );
  assert.ok(r1.pontuacao <= 100);
  const r2 = classificarContatoSimul8(
    contato({ cargoOriginal: "Gerente Financeiro", possivelVinculoMultiplo: true }),
  );
  assert.ok(r2.pontuacao >= 0);
});

test("faixas de prioridade A-D e Descartado batem com os limites da Seção 14", () => {
  assert.equal(
    classificarContatoSimul8(
      contato({ cargoOriginal: "Head de Simulação e Excelência Operacional Corporativa Regional" }),
    ).prioridade,
    "Prioridade A",
  );
  const b = classificarContatoSimul8(
    contato({ cargoOriginal: "Gerente de Excelência Operacional" }),
  );
  assert.ok(["Prioridade B", "Prioridade C"].includes(b.prioridade));
  const d = classificarContatoSimul8(contato({ cargoOriginal: "Coordenador de Mina e Ferrovia" }));
  assert.ok(["Prioridade C", "Prioridade D"].includes(d.prioridade));
});

test("aderência funcional soma sinais genuinamente distintos, mas nunca conta a mesma palavra em 2 buckets", () => {
  // "mina" e "ferrovia" caem no MESMO bucket (Seção 14) — não deveriam somar 2x.
  const mesmoSinal = classificarContatoSimul8(
    contato({ cargoOriginal: "Coordenador de Mina e Ferrovia" }),
  );
  // "simulação" e "excelência operacional" são buckets DISTINTOS — devem somar.
  const sinaisDistintos = classificarContatoSimul8(
    contato({ cargoOriginal: "Coordenador de Simulação e Excelência Operacional" }),
  );
  assert.ok(sinaisDistintos.pontuacao > mesmoSinal.pontuacao);
});

test("toda classificação (exceto inválido/excluído) possui justificativa não vazia", () => {
  const r = classificarContatoSimul8(contato());
  assert.ok(typeof r.justificativa === "string" && r.justificativa.length > 0);
});

test("gancho é específico (usa vocabulário da Seção 15), nunca a frase genérica proibida", () => {
  const r = classificarContatoSimul8(
    contato({ cargoOriginal: "Coordenador de Logística e Ferrovia" }),
  );
  assert.ok(!/pode se beneficiar do simul8/i.test(r.ganchoSimul8 || ""));
});

test("registro inválido (sem cargo) é descartado sem inventar classificação", () => {
  const r = classificarContatoSimul8(contato({ cargoOriginal: "—" }));
  assert.equal(r.prioridade, "Descartado");
  assert.equal(r.ganchoSimul8, null);
});

test("vínculo múltiplo aplica a penalidade de -50 e aparece na justificativa", () => {
  const semVinculo = classificarContatoSimul8(
    contato({ cargoOriginal: "Coordenador de Logística e Ferrovia" }),
  );
  const comVinculo = classificarContatoSimul8(
    contato({
      cargoOriginal: "Coordenador de Logística e Ferrovia",
      possivelVinculoMultiplo: true,
    }),
  );
  assert.ok(comVinculo.pontuacao < semVinculo.pontuacao);
  assert.ok(comVinculo.justificativa.includes("vínculo"));
});

test("classificarBaseConsolidada classifica toda a lista, sem amostragem, e contabiliza por prioridade", () => {
  const base = [
    contato({
      linkedin: "https://www.linkedin.com/in/a",
      cargoOriginal: "Gerente de Excelência Operacional",
    }),
    contato({ linkedin: "https://www.linkedin.com/in/b", cargoOriginal: "Analista de RH" }),
    contato({
      linkedin: "https://www.linkedin.com/in/c",
      cargoOriginal: "Head de Simulação Corporativa Regional",
    }),
  ];
  const { classificados, contagem, totalClassificados } = classificarBaseConsolidada(base);
  assert.equal(totalClassificados, 3);
  assert.equal(classificados.length, base.length);
  assert.ok(contagem["Descartado"] >= 1);
  assert.ok(classificados.every((c) => "selecionado" in c && c.selecionado === false));
});

test("classificarBaseConsolidada nunca lança com entrada vazia/inválida", () => {
  assert.equal(classificarBaseConsolidada([]).totalClassificados, 0);
  assert.equal(classificarBaseConsolidada(null).totalClassificados, 0);
});
