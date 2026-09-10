import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inferirAreaPorCargo,
  inferirAreaContato,
  normalizarTextoProfissional,
} from "./areaClassifier.ts";

// ---------------------------------------------------------------------------
// 1-17: cargos reais em PT/ES/EN, um por área oficial — lista obrigatória.
// ---------------------------------------------------------------------------
test("1. Gerente de Projetos → Projetos", () => {
  assert.equal(inferirAreaPorCargo("Gerente de Projetos"), "Projetos");
});
test("2. Gerente de Proyectos → Projetos", () => {
  assert.equal(inferirAreaPorCargo("Gerente de Proyectos"), "Projetos");
});
test("3. Project Manager → Projetos", () => {
  assert.equal(inferirAreaPorCargo("Project Manager"), "Projetos");
});
test("4. Project Controls Manager → Projetos", () => {
  assert.equal(inferirAreaPorCargo("Project Controls Manager"), "Projetos");
});
test("5. Project Engineer → Projetos", () => {
  assert.equal(inferirAreaPorCargo("Project Engineer"), "Projetos");
});
test("6. Gerente de Operaciones → Operações", () => {
  assert.equal(inferirAreaPorCargo("Gerente de Operaciones"), "Operações");
});
test("7. Operations Manager → Operações", () => {
  assert.equal(inferirAreaPorCargo("Operations Manager"), "Operações");
});
test("8. Superintendent of Mine Operations → Operações", () => {
  assert.equal(inferirAreaPorCargo("Superintendent of Mine Operations"), "Operações");
});
test("9. Gerente de Planificación → Planejamento", () => {
  assert.equal(inferirAreaPorCargo("Gerente de Planificación"), "Planejamento");
});
test("10. Strategic Planning Manager → Planejamento", () => {
  assert.equal(inferirAreaPorCargo("Strategic Planning Manager"), "Planejamento");
});
test("11. Manager, Metallurgy & Strategic Planning → Planejamento", () => {
  assert.equal(inferirAreaPorCargo("Manager, Metallurgy & Strategic Planning"), "Planejamento");
});
test("12. Ingeniero de Procesos → Engenharia", () => {
  assert.equal(inferirAreaPorCargo("Ingeniero de Procesos"), "Engenharia");
});
test("13. Process Engineer → Engenharia", () => {
  assert.equal(inferirAreaPorCargo("Process Engineer"), "Engenharia");
});
test("14. Continuous Improvement Manager → Melhoria Contínua", () => {
  assert.equal(
    inferirAreaPorCargo("Continuous Improvement Manager"),
    "Melhoria Contínua/Excelência Operacional",
  );
});
test("15. Operational Excellence Manager → Melhoria Contínua (não Operações)", () => {
  assert.equal(
    inferirAreaPorCargo("Operational Excellence Manager"),
    "Melhoria Contínua/Excelência Operacional",
  );
});
test("16. Digital Transformation Manager → TI/Inovação", () => {
  assert.equal(inferirAreaPorCargo("Digital Transformation Manager"), "TI/Inovação");
});
test("17. Automation Manager → TI/Inovação", () => {
  assert.equal(inferirAreaPorCargo("Automation Manager"), "TI/Inovação");
});

// Exemplos adicionais explicitamente citados no pedido, mesmo fora da lista numerada.
test("Jefe de Proyectos / Coordinador de Proyectos / Gestión de Proyectos / PMO Manager / Program Manager / Programme Manager → Projetos", () => {
  for (const cargo of [
    "Jefe de Proyectos",
    "Coordinador de Proyectos",
    "Gestión de Proyectos",
    "PMO Manager",
    "Program Manager",
    "Programme Manager",
  ]) {
    assert.equal(inferirAreaPorCargo(cargo), "Projetos", cargo);
  }
});
test("Director of Operations / Mine Operations Manager / Plant Manager / Production Manager → Operações", () => {
  for (const cargo of [
    "Director of Operations",
    "Mine Operations Manager",
    "Plant Manager",
    "Production Manager",
  ]) {
    assert.equal(inferirAreaPorCargo(cargo), "Operações", cargo);
  }
});
test("Gerente de Planeamiento / Business Planning Manager / Operational Planning Manager / S&OP Manager / Integrated Planning Manager → Planejamento", () => {
  for (const cargo of [
    "Gerente de Planeamiento",
    "Business Planning Manager",
    "Operational Planning Manager",
    "S&OP Manager",
    "Integrated Planning Manager",
  ]) {
    assert.equal(inferirAreaPorCargo(cargo), "Planejamento", cargo);
  }
});
test("Gerente de Engenharia / Gerente de Ingeniería / Engineering Manager / Mechanical/Electrical/Industrial Engineer → Engenharia", () => {
  for (const cargo of [
    "Gerente de Engenharia",
    "Gerente de Ingeniería",
    "Engineering Manager",
    "Mechanical Engineer",
    "Electrical Engineer",
    "Industrial Engineer",
  ]) {
    assert.equal(inferirAreaPorCargo(cargo), "Engenharia", cargo);
  }
});
test("Gerente de TI / Gerente de Tecnología / IT Manager / Information Technology Manager / Innovation Manager / Data & Analytics Manager / Systems Manager / Software Manager → TI/Inovação", () => {
  for (const cargo of [
    "Gerente de TI",
    "Gerente de Tecnología",
    "IT Manager",
    "Information Technology Manager",
    "Innovation Manager",
    "Data & Analytics Manager",
    "Systems Manager",
    "Software Manager",
  ]) {
    assert.equal(inferirAreaPorCargo(cargo), "TI/Inovação", cargo);
  }
});
test("Gerente de Melhoria Contínua / Gerente de Mejora Continua / Excelencia Operacional / Excelencia Operativa / Lean Manager / Six Sigma Lead / Process Improvement Manager / Business Excellence Manager → Melhoria Contínua", () => {
  for (const cargo of [
    "Gerente de Melhoria Contínua",
    "Gerente de Mejora Continua",
    "Excelencia Operacional",
    "Excelencia Operativa",
    "Lean Manager",
    "Six Sigma Lead",
    "Process Improvement Manager",
    "Business Excellence Manager",
  ]) {
    assert.equal(inferirAreaPorCargo(cargo), "Melhoria Contínua/Excelência Operacional", cargo);
  }
});

// ---------------------------------------------------------------------------
// 18-21: normalização e comportamento geral do classificador.
// ---------------------------------------------------------------------------
test("18. Caixa alta ou baixa não altera o resultado", () => {
  assert.equal(inferirAreaPorCargo("GERENTE DE PROJETOS"), "Projetos");
  assert.equal(inferirAreaPorCargo("gerente de projetos"), "Projetos");
  assert.equal(inferirAreaPorCargo("Gerente De Projetos"), "Projetos");
});

test("19. Acentos não alteram o resultado", () => {
  assert.equal(inferirAreaPorCargo("Gerente de Planificacion"), "Planejamento");
  assert.equal(inferirAreaPorCargo("Gerente de Planificación"), "Planejamento");
  assert.equal(
    inferirAreaPorCargo("Ingeniero de Procesos"),
    inferirAreaPorCargo("Ingeniero de Procesós"),
  );
});

test("20. Expressão específica vence palavra genérica (Project Engineer → Projetos, não Engenharia)", () => {
  const resultado = inferirAreaContato({ cargo: "Project Engineer" });
  assert.equal(resultado.area, "Projetos");
  assert.ok(
    resultado.alternatives.some((a) => a.area === "Engenharia"),
    "Engenharia deveria aparecer como alternativa",
  );
});

test("20b. Operational Excellence Manager nunca cai em Operações mesmo contendo 'operational'", () => {
  assert.equal(
    inferirAreaPorCargo("Operational Excellence Manager"),
    "Melhoria Contínua/Excelência Operacional",
  );
});

test("21. Cargo desconhecido/sem indício → Outro (nunca inventa uma das 6 áreas reais)", () => {
  assert.equal(inferirAreaPorCargo("Assistente Administrativo Júnior"), "Outro");
  assert.equal(inferirAreaPorCargo(""), "Outro");
  assert.equal(inferirAreaPorCargo(null), "Outro");
  assert.equal(inferirAreaPorCargo(undefined), "Outro");
});

// ---------------------------------------------------------------------------
// normalizarTextoProfissional — função pura de normalização.
// ---------------------------------------------------------------------------
test("normalizarTextoProfissional: minúsculas, sem acento, pontuação removida, espaços colapsados", () => {
  assert.equal(normalizarTextoProfissional("Gerente  de   Projetos!!"), "gerente de projetos");
  assert.equal(normalizarTextoProfissional("Ingeniería de Procesos"), "ingenieria de procesos");
  assert.equal(normalizarTextoProfissional("  Diretor, de Operações.  "), "diretor de operacoes");
});

test("normalizarTextoProfissional: preserva & e - (relevantes para termos como S&OP e ramp-up)", () => {
  assert.equal(normalizarTextoProfissional("S&OP Manager"), "s&op manager");
  assert.equal(normalizarTextoProfissional("Ramp-Up Lead"), "ramp-up lead");
});

test("normalizarTextoProfissional: nunca modifica o texto original (função pura, sem efeito colateral)", () => {
  const original = "Gerente de Projetos";
  normalizarTextoProfissional(original);
  assert.equal(original, "Gerente de Projetos");
});

// ---------------------------------------------------------------------------
// Estrutura de retorno de inferirAreaContato (multi-campo, confiança, fonte).
// ---------------------------------------------------------------------------
test("inferirAreaContato: matchedTerms reflete o(s) termo(s) que realmente bateram", () => {
  const r = inferirAreaContato({ cargo: "Gerente de Proyectos" });
  assert.equal(r.area, "Projetos");
  assert.ok(r.matchedTerms.some((t) => t.includes("proyectos")));
  assert.equal(r.source, "cargo");
});

test("inferirAreaContato: sem nenhum campo preenchido, devolve area null e confidence 0", () => {
  const r = inferirAreaContato({});
  assert.equal(r.area, null);
  assert.equal(r.confidence, 0);
  assert.deepEqual(r.matchedTerms, []);
  assert.deepEqual(r.alternatives, []);
});

test("inferirAreaContato: campos além de cargo (headline/funcao/departamento) também contribuem, com peso menor", () => {
  const r = inferirAreaContato({
    cargo: "Analista",
    headline: "Especialista em gestão de projetos",
  });
  assert.equal(r.area, "Projetos");
  assert.equal(r.source, "headline");
});
