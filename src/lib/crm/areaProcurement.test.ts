// ---------------------------------------------------------------------------
// ÁREA "Procurement/Suprimentos" (criada em 2026-09-05).
//
// CAUSA-RAIZ que motivou esta área: os termos de compras/suprimentos/sourcing
// viviam no dicionário de OPERAÇÕES — deliberadamente, por falta de área
// própria (o comentário no areaClassifier.ts dizia isso). O efeito era
// concentração artificial: "Coordenador Suprimentos CAPEX" e
// "Sourcing | Contratos | Compras | Mineria" caíam em Operações.
//
// Estes testes travam as duas direções: o que passou a ser Procurement não
// pode voltar para Operações, e o que é operação de mina/planta não pode ser
// arrastado para Procurement por uma palavra solta.
//
// Rodar: npx tsx --test src/lib/crm/areaProcurement.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { inferirAreaPorCargo, inferirAreaContato } from "./areaClassifier";
import { classificarAreaContato, classificarAreaContatoDetalhado } from "./classify";
import { AREAS } from "./constants";

const P = "Procurement/Suprimentos";
const O = "Operações";

test("Procurement/Suprimentos é área canônica oficial", () => {
  assert.ok((AREAS as readonly string[]).includes(P));
});

test("títulos de compras/suprimentos/sourcing classificam como Procurement/Suprimentos", () => {
  const casos = [
    "Coordenador Suprimentos CAPEX",
    "Coordenador Suprimentos CAPEX na Minerva Foods",
    "Gerente de Suprimentos",
    "Procurement Manager",
    "Procurement Specialist",
    "Strategic Sourcing Manager",
    "Senior Buyer",
    "Gerente de Compras",
    "Gerente de Compras e Contratos",
    "Category Manager",
    "Category Manager - Mining Equipment",
    "Supplier Development Specialist",
    "Sourcing | Contratos | Compras | Mineria",
    "Jefe de Abastecimiento",
    "Jefe de Adquisiciones",
  ];
  for (const cargo of casos) {
    assert.equal(inferirAreaPorCargo(cargo), P, cargo);
  }
});

test("operação de mina/planta continua em Operações — palavra solta não arrasta para Procurement", () => {
  const casos = [
    "Superintendent of Mine Operations",
    "Open Pit Operations Supervisor",
    "Diretor de Operações",
    "Gerente de Operações",
    "Mine Operations Manager",
    // O cargo principal é logística/operações; "Supply Chain" vem de passagem
    // no fim do headline e NÃO pode dominar.
    "Coordenador de Logística e Operações | Supply Chain",
    // "Logística" isolada num headline de outra função não é compras.
    "Especialista de custos florestais | controladoria | Key user | Colheita Florestal | Logística",
  ];
  for (const cargo of casos) {
    assert.equal(inferirAreaPorCargo(cargo), O, cargo);
  }
});

test("nenhuma área é arrastada para Procurement só por citar termo próximo", () => {
  assert.equal(inferirAreaPorCargo("Gerente de Projetos"), "Projetos");
  assert.equal(inferirAreaPorCargo("Manager Metallurgy"), "Engenharia");
  assert.equal(inferirAreaPorCargo("Plant Manager"), O);
});

// --- A ÁREA EXTERNA NUNCA É AUTORIDADE ------------------------------------

test("area importada da planilha NUNCA sobrescreve a classificação do CRM", () => {
  // Obrigatórios do pedido.
  assert.equal(
    classificarAreaContato({ cargo: "Gerente de Suprimentos", areaOriginal: "Operações" }),
    P,
  );
  assert.equal(
    classificarAreaContato({
      cargo: "Superintendent of Mine Operations",
      areaOriginal: "Procurement",
    }),
    O,
  );
  assert.equal(
    classificarAreaContato({ cargo: "Strategic Sourcing Manager", areaOriginal: "Financeiro" }),
    P,
  );
});

test("area importada não canônica jamais vaza para o resultado", () => {
  for (const lixo of ["Compras Corporativas", "SUPRIMENTOS", "área X", "", null, undefined]) {
    const r = classificarAreaContato({
      cargo: "Mine Operations Manager",
      areaOriginal: lixo as string | null,
    });
    assert.equal(r, O, `areaOriginal=${String(lixo)}`);
    assert.ok((AREAS as readonly string[]).includes(r));
  }
});

// --- ROBUSTEZ / IDEMPOTÊNCIA ----------------------------------------------

test("acentos, caixa e separadores não mudam a classificação", () => {
  const equivalentes = [
    "GERENTE DE SUPRIMENTOS",
    "gerente de suprimentos",
    "Gerente de Suprimentos",
    "Gerente  de   Suprimentos",
    "Gerente de Suprimentos — Mineração",
    "Gerente de Suprimentos / Compras",
    "Gerente de Suprimentos; Compras",
    "Gerente de Suprimentos · Compras",
  ];
  for (const c of equivalentes) assert.equal(inferirAreaPorCargo(c), P, c);
});

test("entrada vazia/nula devolve 'Outro' — nunca Operações por default", () => {
  for (const vazio of ["", "   ", null, undefined]) {
    assert.equal(inferirAreaPorCargo(vazio as string | null), "Outro", String(vazio));
  }
  // E um cargo sem nenhum indício também não vira Operações.
  assert.equal(inferirAreaPorCargo("Colaborador"), "Outro");
  assert.equal(inferirAreaPorCargo("asdkjhasd"), "Outro");
});

test("idempotência: reclassificar o mesmo cargo devolve sempre o mesmo resultado", () => {
  for (const cargo of ["Gerente de Compras", "Open Pit Operations Supervisor", "Senior Buyer"]) {
    const primeira = inferirAreaPorCargo(cargo);
    for (let i = 0; i < 3; i++) assert.equal(inferirAreaPorCargo(cargo), primeira, cargo);
    // e passar a própria área calculada como areaOriginal não muda nada
    assert.equal(classificarAreaContato({ cargo, areaOriginal: primeira }), primeira, cargo);
  }
});

test("explicabilidade: o termo vencedor é inspecionável para qualquer título", () => {
  const r = inferirAreaContato({ cargo: "Strategic Sourcing Manager" });
  assert.equal(r.area, P);
  assert.ok(r.matchedTerms.includes("strategic sourcing manager"));
  assert.ok(r.confidence > 0.9);
  assert.equal(r.source, "cargo");
});

test("resultado sempre pertence à taxonomia canônica", () => {
  const titulos = [
    "Coordenador Suprimentos CAPEX",
    "Jefe de Adquisiciones",
    "Procurement & Contracts Manager",
    "🙂",
    "",
  ];
  for (const t of titulos) {
    const { area } = classificarAreaContatoDetalhado({ cargo: t });
    assert.ok((AREAS as readonly string[]).includes(area), `${t} -> ${area}`);
  }
});
