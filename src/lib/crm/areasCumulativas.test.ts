// ---------------------------------------------------------------------------
// Testes das ÁREAS CUMULATIVAS — ver areaClassifier.ts.
//
// Regra do negócio: o mesmo contato pode pertencer a várias áreas
// simultaneamente, continua sendo UM registro, aparece em todos os filtros
// relacionados e nunca é contado duas vezes no total.
//
// Rodar: npx tsx --test src/lib/crm/areasCumulativas.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inferirAreasPorCargo,
  areasEfetivasContato,
  contatoTemArea,
  distribuicaoPorArea,
  inferirAreaPorCargo,
} from "./areaClassifier";

// ---------------------------------------------------------------------------
// Exemplos obrigatórios do pedido
// ---------------------------------------------------------------------------

test("Gerente de Planejamento e Projetos → Planejamento + Projetos", () => {
  const areas = areasEfetivasContato({ cargo: "Gerente de Planejamento e Projetos" });
  assert.ok(areas.includes("Planejamento"), `faltou Planejamento em ${areas.join(", ")}`);
  assert.ok(areas.includes("Projetos"), `faltou Projetos em ${areas.join(", ")}`);
});

test("Coordenador de Manutenção e Confiabilidade → Operações (as duas caem em Operações)", () => {
  // Na taxonomia oficial vigente (AREAS em constants.ts) manutenção e
  // confiabilidade pertencem a Operações — não existem como áreas separadas.
  const areas = areasEfetivasContato({ cargo: "Coordenador de Manutenção e Confiabilidade" });
  assert.ok(areas.includes("Operações"));
});

test("Especialista em Planejamento de Mina e Operações → Planejamento + Operações", () => {
  const areas = areasEfetivasContato({ cargo: "Especialista em Planejamento de Mina e Operações" });
  assert.ok(areas.includes("Planejamento"));
  assert.ok(areas.includes("Operações"));
});

test("Coordenador de Logística e Planejamento Operacional → Operações + Planejamento", () => {
  const areas = areasEfetivasContato({
    cargo: "Coordenador de Logística e Planejamento Operacional",
  });
  assert.ok(areas.includes("Operações"), `logística deveria dar Operações: ${areas.join(", ")}`);
  assert.ok(areas.includes("Planejamento"));
});

test("Gerente de Projetos e Engenharia → Projetos + Engenharia", () => {
  const areas = areasEfetivasContato({ cargo: "Gerente de Projetos e Engenharia" });
  assert.ok(areas.includes("Projetos"));
  assert.ok(areas.includes("Engenharia"));
});

// ---------------------------------------------------------------------------
// Preservação do ajuste manual (D4)
// ---------------------------------------------------------------------------

test("área ARMAZENADA nunca é apagada, mesmo que o cargo não a sustente", () => {
  // Ajuste manual: alguém marcou "Projetos" num cargo que só fala de planejamento.
  const areas = areasEfetivasContato({ area: "Projetos", cargo: "Gerente de Planejamento" });
  assert.equal(areas[0], "Projetos", "a área armazenada é a principal e vem primeiro");
  assert.ok(areas.includes("Planejamento"), "a inferida entra junto, não substitui");
});

test("reclassificar é idempotente — não duplica nem perde a manual", () => {
  const contato = { area: "Projetos", cargo: "Gerente de Planejamento e Projetos" };
  const a = areasEfetivasContato(contato);
  const b = areasEfetivasContato(contato);
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, a.length, "nenhuma área repetida");
});

test("a área principal continua sendo a de compatibilidade (inferirAreaPorCargo intacta)", () => {
  // A extensão, o CSV e os filtros atuais dependem desta função — não pode mudar.
  assert.equal(typeof inferirAreaPorCargo("Gerente de Operações"), "string");
  assert.equal(inferirAreaPorCargo(""), "Outro");
});

// ---------------------------------------------------------------------------
// "Outro" e casos vazios
// ---------------------------------------------------------------------------

test("cargo sem nenhum termo conhecido não inventa área", () => {
  assert.deepEqual(inferirAreasPorCargo("Chef de Cozinha"), []);
  assert.deepEqual(inferirAreasPorCargo(""), []);
  assert.deepEqual(inferirAreasPorCargo(null), []);
});

test("'Outro' nunca aparece junto de uma área real", () => {
  const areas = areasEfetivasContato({ area: "Outro", cargo: "Gerente de Operações" });
  assert.ok(areas.includes("Operações"));
  assert.ok(!areas.includes("Outro"), "'Outro' significa 'nenhuma área identificada'");
});

test("contato só com 'Outro' e sem cargo útil mantém 'Outro'", () => {
  assert.deepEqual(areasEfetivasContato({ area: "Outro", cargo: "Chef de Cozinha" }), ["Outro"]);
});

test("valor de área fora da régua oficial é ignorado (nunca vira área inventada)", () => {
  const areas = areasEfetivasContato({ area: "Marketing Digital", cargo: "Gerente de Operações" });
  assert.deepEqual(areas, ["Operações"]);
});

// ---------------------------------------------------------------------------
// Filtros: qualquer / todas
// ---------------------------------------------------------------------------

test("filtro 'qualquer': o contato aparece em TODOS os filtros das suas áreas", () => {
  const contato = { cargo: "Gerente de Planejamento e Projetos" };
  assert.equal(contatoTemArea(contato, ["Planejamento"]), true);
  assert.equal(contatoTemArea(contato, ["Projetos"]), true);
  assert.equal(contatoTemArea(contato, ["Planejamento", "Projetos"]), true);
  assert.equal(contatoTemArea(contato, ["TI/Inovação"]), false);
});

test("filtro 'todas' exige interseção completa", () => {
  const contato = { cargo: "Gerente de Planejamento e Projetos" };
  assert.equal(contatoTemArea(contato, ["Planejamento", "Projetos"], "todas"), true);
  assert.equal(contatoTemArea(contato, ["Planejamento", "TI/Inovação"], "todas"), false);
});

test("seleção vazia não filtra nada", () => {
  assert.equal(contatoTemArea({ cargo: "Chef de Cozinha" }, []), true);
});

test("combinar filtros de área nunca duplica o contato no resultado", () => {
  const contatos = [
    { id: "1", cargo: "Gerente de Planejamento e Projetos" },
    { id: "2", cargo: "Gerente de Operações" },
  ];
  const filtrados = contatos.filter((c) => contatoTemArea(c, ["Planejamento", "Projetos"]));
  assert.equal(filtrados.length, 1);
  assert.equal(new Set(filtrados.map((c) => c.id)).size, filtrados.length);
});

// ---------------------------------------------------------------------------
// Indicadores sem dupla contagem
// ---------------------------------------------------------------------------

test("distribuição por área soma mais que o total — e o total distinto é exato", () => {
  const contatos = [
    { id: "1", cargo: "Gerente de Planejamento e Projetos" },
    { id: "2", cargo: "Gerente de Operações" },
  ];
  const { porArea, totalDistinto, somaDasAreas } = distribuicaoPorArea(contatos);
  assert.equal(totalDistinto, 2, "o total de contatos nunca é inflado");
  assert.ok(somaDasAreas > totalDistinto, "a soma por área é maior, por definição");
  assert.equal(porArea["Planejamento"], 1);
  assert.equal(porArea["Projetos"], 1);
  assert.equal(porArea["Operações"], 1);
});

test("o mesmo contato repetido na lista não infla o total distinto", () => {
  const c = { id: "1", cargo: "Gerente de Operações" };
  assert.equal(distribuicaoPorArea([c, c]).totalDistinto, 1);
});
