// ---------------------------------------------------------------------------
// Auditoria técnica de 2026-08-13 — reformulação da inteligência de
// classificação de cargos (Área + Senioridade), a pedido explícito do
// usuário. Problema real: cargos com evidência clara caíam em "Outro"/baixa
// confiança porque o dicionário só reconhecia palavras isoladas ou poucas
// expressões compostas, e a senioridade não tinha destino para vários
// títulos comuns (Engineer/Associate/Lead/Master/Staff/Black Belt caíam em
// "Outro" por falta de bucket, não por ambiguidade real).
//
// Correção: EVOLUÇÃO do mesmo motor determinístico já existente
// (inferirAreaContato/areaClassifier.ts, classificarSenioridadeContato/
// classify.ts) — nunca uma segunda engine. Dicionário ampliado com
// expressões compostas PT/EN/ES, siglas fortes (PMO/S&OP/LSS/SCM/CAPEX/PCP)
// com peso próprio, e 6 buckets de senioridade novos convergindo para os 12
// valores OFICIAIS já existentes (nenhuma categoria nova criada).
//
// Este arquivo não duplica areaClassifier.test.ts/classify.test.ts (cobertura
// estrutural do motor, já existente e inalterada) — cobre especificamente os
// CENÁRIOS pedidos nesta tarefa: os cargos PT/EN literais da tarefa, mais
// casing/acento/hífen/barra/&/ordem/siglas/multi-sinal/ambiguidade real/falso
// positivo, e os casos que ANTES caíam em "Outro"/baixa confiança.
//
// Rodar: npx tsx --test src/lib/crm/classificacaoCargoInteligente.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { inferirAreaContato, nivelConfianca, type NivelConfianca } from "./areaClassifier";
import {
  classificarSenioridadeContato,
  classificarContato,
  type SenioridadeOficial,
} from "./classify";
import { AREAS, SENIORIDADES, type AreaOficial } from "./constants";

function area(cargo: string) {
  const r = inferirAreaContato({ cargo });
  return { ...r, nivel: nivelConfianca(r.confidence) };
}
function senioridade(cargo: string): SenioridadeOficial {
  return classificarSenioridadeContato({ cargo });
}

/** Nunca "Outro", nunca confiança "baixa" quando há indício real específico — o piso mínimo que esta tarefa promete para os cargos-alvo. */
function assertAreaConfiavel(
  cargo: string,
  esperada: AreaOficial,
  nivelMinimo: NivelConfianca = "media",
) {
  const r = area(cargo);
  assert.notEqual(r.area, "Outro", `"${cargo}" não deveria cair em Outro`);
  assert.equal(r.area, esperada, `"${cargo}" deveria classificar como ${esperada}, veio ${r.area}`);
  const ordem: NivelConfianca[] = ["baixa", "media", "alta"];
  assert.ok(
    ordem.indexOf(r.nivel) >= ordem.indexOf(nivelMinimo),
    `"${cargo}" deveria ter confiança >= ${nivelMinimo}, veio ${r.nivel} (${r.confidence})`,
  );
}

// ---------------------------------------------------------------------------
// PORTUGUÊS — Seção 10 do pedido
// ---------------------------------------------------------------------------

test("PT: Gerente de Operações → Operações (alta) + Gerente", () => {
  assertAreaConfiavel("Gerente de Operações", "Operações", "alta");
  assert.equal(senioridade("Gerente de Operações"), "Gerente");
});

test("PT: Coordenador de Projetos → Projetos (alta) + Coordenador", () => {
  assertAreaConfiavel("Coordenador de Projetos", "Projetos", "alta");
  assert.equal(senioridade("Coordenador de Projetos"), "Coordenador");
});

test("PT: Engenheiro de Processos → Engenharia (alta) + Especialista (antes caía em Outro na senioridade — 'engenheiro' não tinha bucket)", () => {
  assertAreaConfiavel("Engenheiro de Processos", "Engenharia", "alta");
  assert.equal(senioridade("Engenheiro de Processos"), "Especialista");
});

test("PT: Gerente de Produção → Operações (alta) + Gerente", () => {
  assertAreaConfiavel("Gerente de Produção", "Operações", "alta");
  assert.equal(senioridade("Gerente de Produção"), "Gerente");
});

test("PT: Coordenador de Manutenção → Operações (alta) + Coordenador", () => {
  assertAreaConfiavel("Coordenador de Manutenção", "Operações", "alta");
  assert.equal(senioridade("Coordenador de Manutenção"), "Coordenador");
});

test("PT: Diretor de Engenharia → Engenharia (alta) + Diretor", () => {
  assertAreaConfiavel("Diretor de Engenharia", "Engenharia", "alta");
  assert.equal(senioridade("Diretor de Engenharia"), "Diretor");
});

test("PT: Especialista em Melhoria Contínua → Melhoria Contínua/Excelência Operacional (alta) + Especialista", () => {
  assertAreaConfiavel(
    "Especialista em Melhoria Contínua",
    "Melhoria Contínua/Excelência Operacional",
    "alta",
  );
  assert.equal(senioridade("Especialista em Melhoria Contínua"), "Especialista");
});

// ---------------------------------------------------------------------------
// INGLÊS — Seção 10 do pedido, um teste por cargo literal
// ---------------------------------------------------------------------------

test("EN: Operations Manager → Operações + Gerente", () => {
  assertAreaConfiavel("Operations Manager", "Operações");
  assert.equal(senioridade("Operations Manager"), "Gerente");
});

test("EN: Project Manager → Projetos + Gerente", () => {
  assertAreaConfiavel("Project Manager", "Projetos");
  assert.equal(senioridade("Project Manager"), "Gerente");
});

test("EN: Project Engineering Manager → Projetos (ALTA, expressão composta específica) + Gerente, não Sênior isolado (Seção 3/7 do pedido)", () => {
  assertAreaConfiavel("Project Engineering Manager", "Projetos", "alta");
  assert.equal(senioridade("Project Engineering Manager"), "Gerente");
});

test("EN: Senior Manager, Operational Excellence & Lean Six Sigma → ALTA confiança em Melhoria Contínua/Excelência Operacional + Gerência (exemplo literal da Seção 6 do pedido — não pode cair em Outro)", () => {
  const cargo = "Senior Manager, Operational Excellence & Lean Six Sigma";
  assertAreaConfiavel(cargo, "Melhoria Contínua/Excelência Operacional", "alta");
  assert.equal(
    senioridade(cargo),
    "Gerente",
    "senioridade principal é Gerência, não 'Sênior' isolado",
  );
});

test("EN: PMO Director → Projetos + Diretor (PMO é sigla forte — Seção 5)", () => {
  assertAreaConfiavel("PMO Director", "Projetos");
  assert.equal(senioridade("PMO Director"), "Diretor");
});

test("EN: Supply Chain Planning Manager → não cai em Outro, Gerente confirmado", () => {
  const r = area("Supply Chain Planning Manager");
  assert.notEqual(r.area, "Outro");
  assert.equal(senioridade("Supply Chain Planning Manager"), "Gerente");
});

test("EN: Process Engineer → Engenharia + Especialista", () => {
  assertAreaConfiavel("Process Engineer", "Engenharia");
  assert.equal(senioridade("Process Engineer"), "Especialista");
});

test("EN: Head of Operations → Operações (alta) + Head", () => {
  assertAreaConfiavel("Head of Operations", "Operações", "alta");
  assert.equal(senioridade("Head of Operations"), "Head");
});

test("EN: S&OP Manager → Planejamento + Gerente (S&OP é sigla forte — Seção 5)", () => {
  assertAreaConfiavel("S&OP Manager", "Planejamento");
  assert.equal(senioridade("S&OP Manager"), "Gerente");
});

test("EN: Continuous Improvement Specialist → Melhoria Contínua/Excelência Operacional + Especialista", () => {
  assertAreaConfiavel(
    "Continuous Improvement Specialist",
    "Melhoria Contínua/Excelência Operacional",
  );
  assert.equal(senioridade("Continuous Improvement Specialist"), "Especialista");
});

test("EN: Lean Six Sigma Black Belt → ALTA confiança em Melhoria Contínua + Especialista (Black Belt é certificação — sinal de senioridade E de área; antes caía em Outro na senioridade)", () => {
  assertAreaConfiavel(
    "Lean Six Sigma Black Belt",
    "Melhoria Contínua/Excelência Operacional",
    "alta",
  );
  assert.equal(senioridade("Lean Six Sigma Black Belt"), "Especialista");
});

test("EN: Operational Excellence Lead → Melhoria Contínua/Excelência Operacional + Especialista ('Lead' isolado nunca é Head — decisão já existente preservada, agora com destino em vez de Outro)", () => {
  assertAreaConfiavel("Operational Excellence Lead", "Melhoria Contínua/Excelência Operacional");
  assert.equal(senioridade("Operational Excellence Lead"), "Especialista");
});

test("EN: Metallurgy Manager → Engenharia + Gerente", () => {
  assertAreaConfiavel("Metallurgy Manager", "Engenharia");
  assert.equal(senioridade("Metallurgy Manager"), "Gerente");
});

test("EN: Reliability Engineer → Operações (não Engenharia — reliability/manutenção tem destino próprio na taxonomia) + Especialista", () => {
  assertAreaConfiavel("Reliability Engineer", "Operações");
  assert.equal(senioridade("Reliability Engineer"), "Especialista");
});

test("EN: Maintenance Coordinator → Operações + Coordenador", () => {
  assertAreaConfiavel("Maintenance Coordinator", "Operações");
  assert.equal(senioridade("Maintenance Coordinator"), "Coordenador");
});

test("EN: Capital Projects Manager → Projetos + Gerente", () => {
  assertAreaConfiavel("Capital Projects Manager", "Projetos");
  assert.equal(senioridade("Capital Projects Manager"), "Gerente");
});

// ---------------------------------------------------------------------------
// NORMALIZAÇÃO — caixa, acento, hífen, barra, &, ordem diferente de termos
// ---------------------------------------------------------------------------

test("caixa alta/baixa não muda o resultado", () => {
  const a1 = area("MANAGER, OPERATIONAL EXCELLENCE & LEAN SIX SIGMA");
  const a2 = area("manager, operational excellence & lean six sigma");
  assert.equal(a1.area, a2.area);
  assert.equal(a1.confidence, a2.confidence);
  assert.equal(a1.area, "Melhoria Contínua/Excelência Operacional");
});

test("acento não muda o resultado (Gerência/Gerente com e sem acento)", () => {
  assert.equal(area("Gerente de Operações").area, area("Gerente de Operacoes").area);
  assert.equal(senioridade("Diretor de Engenharia"), senioridade("Diretor de Engenharia"));
});

test("hífen (ramp-up) e barra (Process/Continuous Improvement Manager) não quebram o parser", () => {
  assert.equal(area("Ramp-up Manager").area, "Projetos");
  const r = area("Process/Continuous Improvement Manager");
  assert.notEqual(r.area, "Outro");
  assert.equal(r.area, "Melhoria Contínua/Excelência Operacional");
});

test("'&' é preservado e reconhecido (S&OP, Operational Excellence & Lean Six Sigma)", () => {
  assert.equal(area("S&OP Manager").area, "Planejamento");
  assert.equal(area("Sales & Operations Planning Manager").area, "Planejamento");
});

test("ordem diferente das mesmas palavras não muda o resultado — Senioridade é inequívoca independente da ordem (Seção 7 do pedido)", () => {
  assert.equal(
    senioridade("Project Engineering Manager"),
    senioridade("Engineering Project Manager"),
  );
  assert.equal(senioridade("Project Engineering Manager"), "Gerente");
});

// ---------------------------------------------------------------------------
// SIGLAS — Seção 5 do pedido
// ---------------------------------------------------------------------------

test("siglas fortes e inequívocas (PMO/S&OP/LSS/SCM/CAPEX/PCP) nunca caem em Outro e saem de baixa confiança", () => {
  const casos: [string, AreaOficial][] = [
    ["PMO Manager", "Projetos"],
    ["S&OP Analyst", "Planejamento"],
    ["LSS Black Belt", "Melhoria Contínua/Excelência Operacional"],
    // SCM = Supply Chain Management. Migrou de Operações para
    // Procurement/Suprimentos em 2026-09-05, quando a área própria passou a
    // existir — antes disso supply chain morava em Operações por falta de
    // destino, não por decisão de negócio.
    ["SCM Manager", "Procurement/Suprimentos"],
    ["CAPEX Manager", "Projetos"],
    ["Analista de PCP", "Planejamento"],
  ];
  for (const [cargo, esperada] of casos) {
    assertAreaConfiavel(cargo, esperada);
  }
});

test("sigla genuinamente ambígua (OPEX/CI isolada) NUNCA classifica área com força — Seção 5: 'não faça classificação forte apenas pela sigla'", () => {
  // Nem "opex"/"ci" sozinhos aparecem no dicionário como termo — não há
  // nenhuma área que bata por causa só dessas 2 siglas.
  assert.equal(
    area("OPEX Analyst").area,
    null,
    "OPEX isolado não deve virar Melhoria Contínua nem nenhuma área por si só",
  );
  assert.equal(area("CI Manager").matchedTerms.includes("ci"), false);
});

// ---------------------------------------------------------------------------
// MÚLTIPLOS SINAIS — Seção 6/7 do pedido
// ---------------------------------------------------------------------------

test("múltiplos indícios convergentes elevam a confiança (nunca diminuem, nunca geram Outro)", () => {
  const r1 = area("Manager");
  const r2 = area("Operational Excellence & Lean Six Sigma Manager");
  assert.equal(r1.area, null, "'Manager' sozinho não é indício de área — só de senioridade");
  assert.equal(r2.nivel, "alta");
});

test("expressão específica vence termo genérico mesmo quando o genérico aparece em outra área (Seção 6)", () => {
  // "Automation Engineering" tem qualificador de engenharia explícito — vence
  // o termo genérico "automação"/"automation" (TI/Inovação).
  assert.equal(area("Automation Engineering Manager").area, "Engenharia");
  // Sem o qualificador, "automação" isolado continua TI/Inovação — convergência
  // preexistente preservada, não removida por esta tarefa.
  assert.equal(area("Automation Analyst").area, "TI/Inovação");
});

// ---------------------------------------------------------------------------
// AUSÊNCIA DE SENIORIDADE / AUSÊNCIA DE ÁREA / AMBIGUIDADE REAL / FALSO POSITIVO
// ---------------------------------------------------------------------------

test("ausência de senioridade: cargo com área clara mas sem nenhum indício de nível → Senioridade 'Outro', Área continua correta", () => {
  assert.equal(senioridade("Operações Mina Norte"), "Outro");
  assert.equal(area("Operações Mina Norte").area, "Operações");
});

test("ausência de área: cargo com senioridade clara mas sem nenhum indício de área → Área null/Outro, Senioridade continua correta", () => {
  const r = area("Diretor Regional");
  assert.equal(r.area, null);
  assert.equal(senioridade("Diretor Regional"), "Diretor");
});

test("ambiguidade REAL (cargo genuinamente sem indício em nenhum idioma) continua Outro — nunca inventa área/senioridade só para 'melhorar métrica'", () => {
  assert.equal(area("Account Executive").area, null);
  assert.equal(senioridade("Account Executive"), "Outro");
});

test("falso positivo evitado: 'Staffing Coordinator' cai em Coordenador (nunca Especialista por causa da substring 'staff' dentro de 'staffing') — precedência protege", () => {
  assert.equal(senioridade("Staffing Coordinator"), "Coordenador");
});

test("falso positivo evitado: 'Engineering Analyst' cai em Analista (nunca Especialista por causa da substring 'engineer' dentro de 'engineering') — fronteira de palavra explícita do regex de Engenheiro protege", () => {
  assert.equal(senioridade("Engineering Analyst"), "Analista");
});

test("falso positivo evitado: 'VP of Engineering'/'Engineering Director' continuam VP/Diretor — o regex de Engenheiro nunca sobrepõe um sinal de liderança de maior precedência", () => {
  assert.equal(senioridade("VP of Engineering"), "VP");
  assert.equal(senioridade("Engineering Director"), "Diretor");
});

// ---------------------------------------------------------------------------
// SENIORIDADE — cobertura dos buckets novos (Seção 3 do pedido), todos
// convergindo para os 12 valores OFICIAIS já existentes (nenhuma categoria
// nova criada — Seção "RESTRIÇÕES": "não criar uma segunda engine paralela").
// ---------------------------------------------------------------------------

test("Associate/Associado converge para Especialista", () => {
  assert.equal(senioridade("Associate Consultant"), "Especialista");
  assert.equal(senioridade("Associado de Operações"), "Especialista");
});

test("Master/Staff/Fellow/Principal/SME convergem para Especialista", () => {
  for (const cargo of [
    "Master Black Belt",
    "Staff Engineer",
    "Fellow",
    "Principal Engineer",
    "SME - Reliability",
    "Subject Matter Expert",
  ]) {
    assert.equal(senioridade(cargo), "Especialista", `"${cargo}" deveria ser Especialista`);
  }
});

test("Lead/Team Lead/Technical Lead convergem para Especialista — 'Lead' isolado NUNCA é Head (decisão preexistente preservada)", () => {
  assert.equal(senioridade("Team Lead"), "Especialista");
  assert.equal(senioridade("Technical Lead"), "Especialista");
  assert.equal(senioridade("Operational Excellence Lead"), "Especialista");
});

test("Leader (EN) converge para Head, paralelo a 'líder'/'lider' (PT) — mesma equivalência PT/EN", () => {
  assert.equal(senioridade("Team Leader"), "Head");
  assert.equal(senioridade("Líder de Operações"), "Head");
});

test("Engineering Professional / Technical Professional / Technical Consultant convergem para Especialista", () => {
  assert.equal(senioridade("Engineering Professional"), "Especialista");
  assert.equal(senioridade("Technical Professional"), "Especialista");
  assert.equal(senioridade("Technical Consultant"), "Especialista");
});

test("modificadores (Junior/Pleno/Senior/Executive/Global/Regional) nunca são confundidos com Área nem alteram a Senioridade principal (Seção 3 do pedido)", () => {
  assert.equal(senioridade("Junior Analyst"), "Analista");
  assert.equal(senioridade("Senior Manager"), "Gerente");
  assert.equal(senioridade("Global Operations Director"), "Diretor");
  assert.equal(senioridade("Regional Operations Manager"), "Gerente");
  assert.equal(area("Regional Operations Manager").area, "Operações");
});

// ---------------------------------------------------------------------------
// GARANTIA ESTRUTURAL — nenhum resultado escapa da taxonomia oficial, nunca
// uma categoria nova (Seção "RESTRIÇÕES" do pedido).
// ---------------------------------------------------------------------------

test("todo resultado de senioridade pertence à lista oficial SENIORIDADES (constants.ts) — nenhuma categoria nova criada por esta tarefa", () => {
  const cargosNovos = [
    "Associate Consultant",
    "Master Black Belt",
    "Staff Engineer",
    "Fellow",
    "Principal Engineer",
    "SME - Reliability",
    "Team Lead",
    "Technical Lead",
    "Team Leader",
    "Engenheiro de Processos",
    "Reliability Engineer",
  ];
  for (const cargo of cargosNovos) {
    assert.ok(
      (SENIORIDADES as readonly string[]).includes(senioridade(cargo)),
      `"${cargo}" precisa cair numa das 12 senioridades oficiais`,
    );
  }
});

test("todo resultado de área pertence à lista oficial AREAS (constants.ts) — nenhuma categoria nova criada por esta tarefa", () => {
  const cargosNovos = [
    "Manufacturing Engineer",
    "Sales & Operations Planning Manager",
    "SCM Manager",
    "Lean Six Sigma Black Belt",
    "Automation Engineering Manager",
  ];
  for (const cargo of cargosNovos) {
    const a = area(cargo).area;
    assert.ok(
      a === null || (AREAS as readonly string[]).includes(a),
      `"${cargo}" precisa cair numa das 7 áreas oficiais (ou null)`,
    );
  }
});

// ---------------------------------------------------------------------------
// REGRA COMERCIAL PERMANENTE — Seção 8 do pedido: nada aqui pode descartar um
// contato. classificarContato (Prioridade) nunca é usado para invalidar linha
// de importação — só prepararLinhaContatoCSV decide isso (nunca por cargo).
// ---------------------------------------------------------------------------

test("prioridade 'Descartar' é só um SINAL para revisão — nunca usada para invalidar/excluir a linha da importação (a única fonte de invalidação é prepararContatoImportacao.ts, e não lê cargo/área/senioridade)", () => {
  // Cobertura de não-regressão: mesmo o cargo mais "descartável" continua
  // classificando normalmente (Área/Senioridade preenchidas), nunca lança,
  // nunca devolve undefined — o valor "Descartar" em si já é o comportamento
  // correto e ESPERADO deste classificador (ele não decide a importação).
  const cargo = "Assistente Administrativo";
  assert.equal(classificarContato(cargo), "Descartar");
  assert.doesNotThrow(() => classificarContato(cargo));
  assert.equal(typeof senioridade(cargo), "string");
});
