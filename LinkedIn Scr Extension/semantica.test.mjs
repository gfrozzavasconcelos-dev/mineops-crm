// ---------------------------------------------------------------------------
// Testes do motor semântico (semantica.js).
//
// O que precisa ficar provado: expansão é GENÉRICA (não uma solução para RH),
// termo desconhecido nunca some, e nenhum termo pertence a dois grupos (o que
// alargaria o filtro em silêncio).
//
// Rodar: npx node --test "LinkedIn Scr Extension/semantica.test.mjs"
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ctx = vm.createContext({ console, Set, Map, module: { exports: {} } });
vm.runInContext(readFileSync(path.join(__dirname, "semantica.js"), "utf8"), ctx, {
  filename: "semantica.js",
});
const {
  SEM_GRUPOS,
  SEM_PRESET_SIMUL8_GRUPOS,
  semGrupoDoTermo,
  semExpandirTermo,
  semExpandirLista,
  semListarGrupos,
  semTermosPresetSimul8,
} = ctx.module.exports;

// ---------------------------------------------------------------------------
// Genérico, não específico para RH
// ---------------------------------------------------------------------------

test("'RH' expande para os equivalentes multilíngues", () => {
  const r = semExpandirTermo("RH");
  assert.equal(r.expandido, true);
  for (const esperado of [
    "recursos humanos",
    "human resources",
    "gestao de pessoas",
    "people operations",
    "people and culture",
    "talent",
  ]) {
    assert.ok(r.termos.includes(esperado), `faltou "${esperado}"`);
  }
});

test("a expansão funciona igual para outros temas — não é regra só de RH", () => {
  const casos = [
    ["supply chain", "logistica"],
    ["lean", "six sigma"],
    ["pcp", "planejamento"],
    ["pmo", "gerente de projetos"],
    ["mining", "mineracao"],
    ["digital twin", "simulacao"],
    ["controladoria", "finance"],
  ];
  for (const [entrada, esperado] of casos) {
    const r = semExpandirTermo(entrada);
    assert.equal(r.expandido, true, `"${entrada}" deveria expandir`);
    assert.ok(r.termos.includes(esperado), `"${entrada}" deveria trazer "${esperado}"`);
  }
});

test("entrar por qualquer termo do grupo dá o MESMO conjunto", () => {
  const a = [...semExpandirTermo("rh").termos].sort();
  const b = [...semExpandirTermo("Human Resources").termos].sort();
  const c = [...semExpandirTermo("GESTÃO DE PESSOAS").termos].sort();
  assert.deepEqual(a, b);
  assert.deepEqual(b, c);
});

test("acento, caixa e espaço extra não impedem a expansão", () => {
  for (const v of ["Manutenção", "manutencao", "  MANUTENÇÃO  "]) {
    const r = semExpandirTermo(v);
    assert.equal(r.expandido, true, `"${v}"`);
    assert.ok(r.termos.includes("reliability"));
  }
});

// ---------------------------------------------------------------------------
// Nunca perder o que o usuário digitou
// ---------------------------------------------------------------------------

test("termo desconhecido devolve ele mesmo — nunca lista vazia", () => {
  const r = semExpandirTermo("astronauta de sondagem");
  assert.equal(r.expandido, false);
  assert.equal(r.grupo, null);
  // Array vem do contexto vm (prototype diferente) — comparar conteúdo, não referência.
  assert.equal(r.termos.length, 1);
  assert.equal(r.termos[0], "astronauta de sondagem");
});

test("termo vazio não gera termo vazio no filtro", () => {
  for (const v of ["", "   ", null, undefined]) {
    assert.equal(semExpandirTermo(v).termos.length, 0);
  }
});

test("lista mistura conhecido e desconhecido sem perder nenhum", () => {
  const r = semExpandirLista(["RH", "termo inventado", "lean"]);
  assert.ok(r.termos.includes("human resources"));
  assert.ok(r.termos.includes("termo inventado"), "desconhecido não pode sumir");
  assert.ok(r.termos.includes("six sigma"));
  assert.equal(r.origens.length, 3);
  assert.equal(r.origens.find((o) => o.digitado === "termo inventado").expandido, false);
});

test("a expansão deduplica quando dois termos caem no mesmo grupo", () => {
  const r = semExpandirLista(["rh", "recursos humanos"]);
  assert.equal(new Set(r.termos).size, r.termos.length, "não pode repetir termo");
  assert.equal(r.origens.length, 2, "as duas entradas continuam registradas");
});

test("cada expansão informa de qual grupo veio (justificativa da UI)", () => {
  const r = semExpandirLista(["pcp", "black belt"]);
  assert.equal(r.origens[0].grupo, "Planejamento");
  assert.equal(r.origens[1].grupo, "Melhoria contínua / Excelência operacional");
  for (const o of r.origens) assert.ok(o.total > 0);
});

// ---------------------------------------------------------------------------
// Integridade do dicionário
// ---------------------------------------------------------------------------

test("nenhum termo pertence a dois grupos (senão o filtro alarga em silêncio)", () => {
  const dono = new Map();
  const conflitos = [];
  for (const g of SEM_GRUPOS) {
    for (const t of g.termos) {
      const chave = ctx.module.exports.semNormalizar(t);
      if (dono.has(chave) && dono.get(chave) !== g.id) {
        conflitos.push(`"${chave}" em "${dono.get(chave)}" e "${g.id}"`);
      }
      dono.set(chave, g.id);
    }
  }
  assert.deepEqual(conflitos, [], `termos duplicados entre grupos:\n${conflitos.join("\n")}`);
});

test("todo grupo tem id e pelo menos 3 termos", () => {
  for (const g of SEM_GRUPOS) {
    assert.ok(g.id && g.id.trim(), "grupo sem id");
    assert.ok(g.termos.length >= 3, `grupo "${g.id}" com poucos termos`);
  }
});

test("semGrupoDoTermo devolve o grupo certo e null para desconhecido", () => {
  assert.equal(semGrupoDoTermo("six sigma").id, "Melhoria contínua / Excelência operacional");
  assert.equal(semGrupoDoTermo("nao existe"), null);
});

// ---------------------------------------------------------------------------
// Preset SIMUL8
// ---------------------------------------------------------------------------

test("o preset SIMUL8 aponta para grupos REAIS", () => {
  const ids = new Set(SEM_GRUPOS.map((g) => g.id));
  for (const id of SEM_PRESET_SIMUL8_GRUPOS) {
    assert.ok(ids.has(id), `preset aponta para grupo inexistente: "${id}"`);
  }
});

test("o preset cobre os temas que o negócio exigiu", () => {
  const termos = semTermosPresetSimul8();
  for (const esperado of [
    "operacoes",
    "producao",
    "planejamento",
    "pmo",
    "lean",
    "six sigma",
    "melhoria continua",
    "excelencia operacional",
    "processos",
    "engenharia",
    "logistica",
    "supply chain",
    "manutencao",
    "confiabilidade",
    "automacao",
    "simulacao",
    "otimizacao",
    "mineracao",
    "porto",
    "ferrovia",
    "industrial",
    "performance operacional",
    "capacity planning",
  ]) {
    assert.ok(termos.includes(esperado), `preset SIMUL8 não cobre "${esperado}"`);
  }
});

test("o preset NÃO inclui áreas fora do alvo", () => {
  const termos = semTermosPresetSimul8();
  for (const fora of ["recursos humanos", "financeiro", "vendas", "esg"]) {
    assert.ok(!termos.includes(fora), `"${fora}" não deveria estar no preset SIMUL8`);
  }
});

test("o preset não tem termo repetido", () => {
  const termos = semTermosPresetSimul8();
  assert.equal(new Set(termos).size, termos.length);
});

test("semListarGrupos serve o painel com id e contagem", () => {
  const lista = semListarGrupos();
  assert.equal(lista.length, SEM_GRUPOS.length);
  for (const g of lista) assert.ok(g.id && g.total > 0);
});
