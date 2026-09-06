// ---------------------------------------------------------------------------
// Testes da explicação da classificação de cargo — ver
// src/lib/crm/explicarClassificacaoCargo.ts.
//
// A regra mais importante sob teste: o preview NUNCA pode afirmar que uma área
// adicional foi salva. `contatos.area` é singular.
//
// Rodar: npx tsx --test src/lib/crm/explicarClassificacaoCargo.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { explicarClassificacaoCargo, resumirClassificacaoLote } from "./explicarClassificacaoCargo";

test("cargo com duas áreas mostra as duas E diz qual NÃO será salva", () => {
  const r = explicarClassificacaoCargo("Gerente de Planejamento e Projetos");
  assert.ok(r.areasInferidas.length >= 2, "deveria reconhecer mais de uma área");
  assert.ok(r.areasInferidas.includes("Planejamento"));
  assert.ok(r.areasInferidas.includes("Projetos"));
  // A honestidade do preview depende disto:
  assert.ok(r.areasNaoPersistidas.length >= 1, "precisa listar o que não é salvo");
  assert.ok(!r.areasNaoPersistidas.includes(r.areaPrincipal), "a principal É salva");
});

test("ambiguo: true só quando a alternativa tem confiança PRÓXIMA da vencedora, nunca só por existir alguma alternativa (bug real corrigido — era tautologia)", () => {
  // "Project Engineer": Projetos vence com 0.78, Engenharia (alternativa) fica
  // em 0.50 — gap de 0.28, bem acima da margem (0.15). É ruído, não dúvida.
  // Com o bug antigo (comparação de `confidence` contra ela mesma, sempre
  // verdadeira), isto reportava `ambiguo: true` incorretamente.
  const semDuvida = explicarClassificacaoCargo("Project Engineer");
  assert.equal(semDuvida.ambiguo, false, "alternativa muito mais fraca não é ambiguidade real");

  // "Gerente de Planejamento e Projetos": Planejamento e Projetos empatam em
  // 0.50 — gap de 0, dentro da margem. Ambiguidade real.
  const comDuvida = explicarClassificacaoCargo("Gerente de Planejamento e Projetos");
  assert.equal(comDuvida.ambiguo, true, "confiança empatada entre duas áreas é ambiguidade real");
});

test("cargo de uma área só não tem área não persistida", () => {
  const r = explicarClassificacaoCargo("Gerente de Manutenção");
  assert.equal(r.areaPrincipal, "Operações");
  assert.equal(r.areasNaoPersistidas.length, 0);
});

test("cargo sem indício algum é reportado, não chutado", () => {
  const r = explicarClassificacaoCargo("Chef de Cozinha");
  assert.equal(r.semIndicio, true);
  assert.equal(r.areaPrincipal, "Outro");
  assert.equal(r.confianca, 0);
  assert.equal(r.termos.length, 0);
});

test("os termos que sustentaram a decisão vêm junto (justificativa legível)", () => {
  const r = explicarClassificacaoCargo("Coordenador de Melhoria Contínua");
  assert.ok(r.termos.length > 0, "sem termo não há como justificar");
  assert.equal(r.origem, "cargo");
  assert.ok(r.confianca > 0);
});

test("senioridade é inferida do cargo e respeita a informada", () => {
  assert.equal(explicarClassificacaoCargo("Gerente de Operações").senioridade, "Gerente");
  assert.equal(explicarClassificacaoCargo("Analista de PCP").senioridade, "Analista");
  assert.equal(explicarClassificacaoCargo("COO").senioridade, "C-Level");
  // Valor informado explicitamente vence a inferência.
  assert.equal(
    explicarClassificacaoCargo("Gerente de Operações", { senioridadeInformada: "Diretor" })
      .senioridade,
    "Diretor",
  );
});

test("senioridade não sai de palavra isolada contra o contexto", () => {
  // "Diretor Técnico" é Diretor, não Técnico.
  assert.equal(explicarClassificacaoCargo("Diretor Técnico").senioridade, "Diretor");
  // "Vice President" é VP, nunca C-Level por conter "president".
  assert.equal(explicarClassificacaoCargo("Vice President of Operations").senioridade, "VP");
});

test("multilíngue: inglês e espanhol classificam igual ao português", () => {
  const casos: [string, string][] = [
    ["Operations Manager", "Operações"],
    ["Gerente de Operaciones", "Operações"],
    ["Maintenance Manager", "Operações"],
    ["Process Engineer", "Engenharia"],
    // Migrou junto com a criação de Procurement/Suprimentos (2026-09-05).
    ["Supply Chain Director", "Procurement/Suprimentos"],
    ["Continuous Improvement Manager", "Melhoria Contínua/Excelência Operacional"],
  ];
  for (const [cargo, esperado] of casos) {
    assert.equal(explicarClassificacaoCargo(cargo).areaPrincipal, esperado, cargo);
  }
});

test("área manual existente é reportada, nunca sobrescrita em silêncio", () => {
  const r = explicarClassificacaoCargo("Gerente de Manutenção", {
    areaManualExistente: "Projetos",
  });
  assert.equal(r.areaManualExistente, "Projetos");
  // A inferência continua sendo mostrada — quem decide é a tela.
  assert.equal(r.areaPrincipal, "Operações");
});

test("cargo vazio não quebra e não inventa área", () => {
  for (const v of ["", "   ", null, undefined]) {
    const r = explicarClassificacaoCargo(v);
    assert.equal(r.areaPrincipal, "Outro");
    assert.equal(r.semIndicio, true);
  }
});

test("resumo do lote conta sem dupla contagem", () => {
  const itens = [
    explicarClassificacaoCargo("Gerente de Planejamento e Projetos"),
    explicarClassificacaoCargo("Gerente de Manutenção"),
    explicarClassificacaoCargo("Chef de Cozinha"),
  ];
  const r = resumirClassificacaoLote(itens);
  assert.equal(r.total, 3);
  assert.equal(r.semIndicio, 1);
  assert.ok(r.comAreasNaoPersistidas >= 1);
  // Soma das áreas principais == total: cada contato tem UMA principal.
  const soma = Object.values(r.porAreaPrincipal).reduce((a, b) => a + b, 0);
  assert.equal(soma, 3, "porAreaPrincipal não pode contar o mesmo contato duas vezes");
});

// ---------------------------------------------------------------------------
// SINAL DE REVISÃO COMERCIAL (2026-08-12) — fit comercial nunca é critério de
// exclusão automática na importação. `precisaRevisaoComercial` é SÓ um sinal
// para a UI mandar o contato para revisão humana; nenhuma função deste
// arquivo filtra, descarta ou bloqueia nada.
// ---------------------------------------------------------------------------

test("cargo de RH/Financeiro/Jurídico/Marketing/Administrativo sinaliza revisão comercial, mas continua classificado normalmente (nunca é bloqueado aqui)", () => {
  for (const cargo of [
    "Analista de Recursos Humanos",
    "Gerente Financeiro",
    "Analista Jurídico",
    "Coordenador de Marketing",
    "Assistente Administrativo",
  ]) {
    const r = explicarClassificacaoCargo(cargo);
    assert.equal(r.precisaRevisaoComercial, true, `"${cargo}" deveria sinalizar revisão`);
    // A classificação em si continua acontecendo normalmente — o sinal não
    // impede área/senioridade de serem calculadas.
    assert.ok(r.areaPrincipal, "área continua sendo calculada mesmo com o sinal de revisão");
  }
});

test("cargo claramente aderente ao SIMUL8 NÃO sinaliza revisão comercial", () => {
  for (const cargo of [
    "Gerente de Operações",
    "Engenheiro de Processos",
    "Diretor de Planejamento",
  ]) {
    assert.equal(explicarClassificacaoCargo(cargo).precisaRevisaoComercial, false, cargo);
  }
});

test("baixa prioridade/senioridade indefinida/baixa confiança NÃO acionam o sinal de revisão por si só — só o cargo de suporte aciona", () => {
  // "Chef de Cozinha" não tem nenhum indício de área (semIndicio=true,
  // confiança 0), mas também não é um cargo de suporte comercial (RH/
  // Financeiro/Jurídico/...) — não deveria virar revisão por esse motivo.
  const r = explicarClassificacaoCargo("Chef de Cozinha");
  assert.equal(r.semIndicio, true);
  assert.equal(r.precisaRevisaoComercial, false);
});

test("resumo do lote conta revisaoComercial sem dupla contagem e sem afetar os demais contadores", () => {
  const itens = [
    explicarClassificacaoCargo("Analista de RH"),
    explicarClassificacaoCargo("Gerente de Operações"),
    explicarClassificacaoCargo("Assistente Jurídico"),
  ];
  const r = resumirClassificacaoLote(itens);
  assert.equal(r.total, 3);
  assert.equal(r.revisaoComercial, 2, "RH e Jurídico sinalizam, Operações não");
});

test("determinístico: mesma entrada, mesmo resultado", () => {
  const a = explicarClassificacaoCargo("Coordenador de Logística e Planejamento");
  const b = explicarClassificacaoCargo("Coordenador de Logística e Planejamento");
  assert.deepEqual(a.areasInferidas, b.areasInferidas);
  assert.equal(a.confianca, b.confianca);
  assert.equal(a.senioridade, b.senioridade);
});
