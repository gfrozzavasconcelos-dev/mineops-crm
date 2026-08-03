// ---------------------------------------------------------------------------
// Testes da classificação de cargos para o SIMUL8.
//
// Os 10 primeiros são os casos OBRIGATÓRIOS da especificação, com o resultado
// esperado declarado lá. Os demais cobrem normalização, limite de palavra
// (o caso do "rh"), variações de idioma/gênero e os modos de exportação.
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fonte = readFileSync(path.join(__dirname, "simul8-filtro.js"), "utf8");
const ctx = vm.createContext({ console, Set, Map, RegExp, module: { exports: {} } });
vm.runInContext(fonte, ctx, { filename: "simul8-filtro.js" });

// Lê de `module.exports`, não do contexto: `const` no topo de um script avaliado
// por vm NÃO vira propriedade do objeto global (só `function` e `var` viram),
// então as constantes como SIMUL8_VEREDITOS não estariam acessíveis via `ctx`.
const api = ctx.module.exports;

const {
  SIMUL8_VEREDITOS: V,
  SIMUL8_MODOS_EXPORTACAO: MODOS,
  simul8Normalizar,
  simul8ContemTermo,
  simul8ClassificarCargo,
  simul8ClassificarLote,
  simul8OrdenarPorVeredito,
  simul8FiltrarParaExportacao,
  simul8ExpressaoCombinada,
} = api;

const veredito = (cargo) => simul8ClassificarCargo(cargo).resultado;

// ---------------------------------------------------------------------------
// Casos OBRIGATÓRIOS da especificação
// ---------------------------------------------------------------------------

test("OBRIGATÓRIO: Gerente de Operações -> Incluído", () => {
  assert.equal(veredito("Gerente de Operações"), V.INCLUIDO);
});

test("OBRIGATÓRIO: Coordenadora de Engenharia de Processos -> Incluído", () => {
  assert.equal(veredito("Coordenadora de Engenharia de Processos"), V.INCLUIDO);
});

test("OBRIGATÓRIO: Manufacturing Engineer -> Incluído", () => {
  assert.equal(veredito("Manufacturing Engineer"), V.INCLUIDO);
});

test("OBRIGATÓRIO: Analista de Recursos Humanos -> Excluído", () => {
  assert.equal(veredito("Analista de Recursos Humanos"), V.EXCLUIDO);
});

test("OBRIGATÓRIO: Gerente Comercial -> Revisar (termos conflitantes)", () => {
  const r = simul8ClassificarCargo("Gerente Comercial");
  assert.equal(r.resultado, V.REVISAR);
  assert.ok(r.inclusao.includes("gerente"));
  assert.ok(r.exclusao.includes("comercial"));
});

test("OBRIGATÓRIO: Gerente Comercial de Automação Industrial -> Revisar", () => {
  const r = simul8ClassificarCargo("Gerente Comercial de Automação Industrial");
  assert.equal(r.resultado, V.REVISAR);
  assert.match(r.motivo, /conflitantes/);
});

test("OBRIGATÓRIO: Estagiário de Engenharia de Produção -> Revisar", () => {
  const r = simul8ClassificarCargo("Estagiário de Engenharia de Produção");
  assert.equal(r.resultado, V.REVISAR);
  assert.ok(r.exclusao.includes("estagiario"), "estagiário é termo de exclusão");
  assert.ok(r.inclusao.length > 0, "engenharia de produção é termo de inclusão");
});

test("OBRIGATÓRIO: Assistente Administrativo -> Excluído", () => {
  assert.equal(veredito("Assistente Administrativo"), V.EXCLUIDO);
});

test("OBRIGATÓRIO: Especialista em Melhoria Contínua -> Incluído", () => {
  assert.equal(veredito("Especialista em Melhoria Contínua"), V.INCLUIDO);
});

test("OBRIGATÓRIO: cargo não informado -> Revisar", () => {
  assert.equal(veredito(""), V.REVISAR);
  assert.equal(veredito(null), V.REVISAR);
  assert.equal(veredito("   "), V.REVISAR);
  assert.equal(veredito("Cargo não informado"), V.REVISAR);
});

// ---------------------------------------------------------------------------
// Limite de palavra — o caso explicitamente citado na especificação
// ---------------------------------------------------------------------------

test('"rh" NÃO casa dentro de outra palavra', () => {
  assert.equal(simul8ContemTermo(simul8Normalizar("trabalho"), "rh"), false);
  assert.equal(simul8ContemTermo(simul8Normalizar("Marhus"), "rh"), false);
  assert.equal(simul8ContemTermo(simul8Normalizar("Analista de RH"), "rh"), true);
  assert.equal(simul8ContemTermo(simul8Normalizar("RH Business Partner"), "rh"), true);
});

test('"lead" não casa dentro de "leadership" nem "leader"', () => {
  assert.equal(simul8ContemTermo(simul8Normalizar("Leadership Program"), "lead"), false);
  assert.equal(simul8ContemTermo(simul8Normalizar("Tech Lead"), "lead"), true);
});

test('"process" não casa dentro de "processos" (mas "processos" está na lista)', () => {
  assert.equal(simul8ContemTermo(simul8Normalizar("processos"), "process"), false);
  assert.equal(veredito("Analista de Processos"), V.INCLUIDO);
});

test("cargo com pontuação e parênteses ainda casa", () => {
  assert.equal(veredito("Gerente (Operações)"), V.INCLUIDO);
  assert.equal(veredito("Coordenador, Manutenção Industrial"), V.INCLUIDO);
});

// ---------------------------------------------------------------------------
// Normalização
// ---------------------------------------------------------------------------

test("normaliza para minúsculas, sem acento e sem espaço duplicado", () => {
  assert.equal(simul8Normalizar("  Gerente   de   OPERAÇÕES  "), "gerente de operacoes");
});

test("preserva o ponto para casar 'industria 4.0'", () => {
  assert.equal(simul8Normalizar("Indústria 4.0"), "industria 4.0");
  assert.equal(veredito("Especialista em Indústria 4.0"), V.INCLUIDO);
});

test("o cargo ORIGINAL é preservado no resultado, para exportação", () => {
  const r = simul8ClassificarCargo("  Gerente de Produção  ");
  assert.equal(r.cargoOriginal, "Gerente de Produção");
  assert.equal(r.cargoNormalizado, "gerente de producao");
});

// ---------------------------------------------------------------------------
// Variações de gênero e idioma
// ---------------------------------------------------------------------------

test("reconhece variações de gênero e idioma como equivalentes", () => {
  for (const cargo of [
    "Gerente de Produção",
    "Production Manager",
    "Coordenadora de Logística",
    "Logistics Coordinator",
    "Engenheira de Processos",
    "Process Engineer",
    "Diretora de Operações",
    "Operations Director",
  ]) {
    assert.equal(veredito(cargo), V.INCLUIDO, `${cargo} deveria ser Incluído`);
  }
});

test("cargo específico sem relação alguma é Excluído, não Revisar", () => {
  assert.equal(veredito("Chef de Cozinha"), V.EXCLUIDO);
  assert.equal(veredito("Professor de Educação Física"), V.EXCLUIDO);
});

test("cargo genérico demais é Revisar, não Excluído", () => {
  assert.equal(veredito("Analista"), V.REVISAR);
  assert.equal(veredito("Especialista"), V.REVISAR);
  assert.equal(veredito("Profissional"), V.REVISAR);
});

// ---------------------------------------------------------------------------
// Motivo legível (o que aparece na tabela e no CSV)
// ---------------------------------------------------------------------------

test("motivo cita os termos que casaram", () => {
  const inc = simul8ClassificarCargo("Coordenador de Engenharia de Processos");
  assert.match(inc.motivo, /termo de inclusão encontrado/);
  assert.match(inc.motivo, /coordenador/);

  const exc = simul8ClassificarCargo("Analista de Recursos Humanos");
  assert.match(exc.motivo, /termo de exclusão encontrado/);
  assert.match(exc.motivo, /recursos humanos/);
});

test("expressão mais longa é reportada em vez do pedaço", () => {
  const r = simul8ClassificarCargo("Engenheiro de Engenharia de Processos");
  assert.ok(r.inclusao.includes("engenharia de processos"), "deve reportar a expressão completa");
  assert.ok(!r.inclusao.includes("processos"), "não repetir o pedaço já coberto");
});

// ---------------------------------------------------------------------------
// Lote, contadores, ordenação e exportação
// ---------------------------------------------------------------------------

const LOTE = [
  { nome: "João Silva", cargo: "Coordenador de Engenharia de Processos" },
  { nome: "Maria Souza", cargo: "Analista de Recursos Humanos" },
  { nome: "Carlos Lima", cargo: "Gerente Comercial de Automação Industrial" },
  { nome: "Ana Costa", cargo: "" },
  { nome: "Bruno Dias", cargo: "Gerente de Operações" },
];

test("classificação em lote produz os contadores da interface", () => {
  const { resumo } = simul8ClassificarLote(LOTE);
  assert.equal(resumo.total, 5);
  assert.equal(resumo.incluidos, 2);
  assert.equal(resumo.excluidos, 1);
  assert.equal(resumo.revisar, 2);
  assert.equal(resumo.erros, 0);
});

test("lote nunca interrompe por erro num perfil isolado", () => {
  const comProblema = [
    {
      nome: "X",
      get cargo() {
        throw new Error("boom");
      },
    },
    ...LOTE,
  ];
  const { perfis, resumo } = simul8ClassificarLote(comProblema);
  assert.equal(perfis.length, 6);
  assert.equal(resumo.erros, 1);
  assert.equal(perfis[0].filtro.resultado, V.REVISAR);
  assert.match(perfis[0].filtro.motivo, /falha ao analisar/);
});

test("ordenação coloca Incluído primeiro, depois Revisar, por fim Excluído", () => {
  const { perfis } = simul8ClassificarLote(LOTE);
  const ordenados = simul8OrdenarPorVeredito(perfis);
  const seq = ordenados.map((p) => p.filtro.resultado);
  assert.deepEqual([...seq], [V.INCLUIDO, V.INCLUIDO, V.REVISAR, V.REVISAR, V.EXCLUIDO]);
});

test("modos de exportação selecionam os conjuntos certos", () => {
  const { perfis } = simul8ClassificarLote(LOTE);
  assert.equal(simul8FiltrarParaExportacao(perfis, MODOS.INCLUIDOS).length, 2);
  assert.equal(simul8FiltrarParaExportacao(perfis, MODOS.INCLUIDOS_E_REVISAR).length, 4);
  assert.equal(simul8FiltrarParaExportacao(perfis, MODOS.COMPLETA).length, 5);
  assert.equal(simul8FiltrarParaExportacao(perfis, MODOS.EXCLUIDOS).length, 1);
});

test("modo desconhecido cai no padrão seguro (Incluídos + Revisar)", () => {
  const { perfis } = simul8ClassificarLote(LOTE);
  assert.equal(simul8FiltrarParaExportacao(perfis, "inexistente").length, 4);
});

// ---------------------------------------------------------------------------
// Busca combinada
// ---------------------------------------------------------------------------

test("expressão combinada usa OU, nunca E", () => {
  const e = simul8ExpressaoCombinada(["gerente", "coordenador", "engenheiro"]);
  assert.equal(e, "gerente OR coordenador OR engenheiro");
  assert.ok(!/\bAND\b/.test(e));
});

test("expressão combinada ignora entradas vazias", () => {
  assert.equal(simul8ExpressaoCombinada(["gerente", "", "  ", "lean"]), "gerente OR lean");
  assert.equal(simul8ExpressaoCombinada([]), "");
});

// ---------------------------------------------------------------------------
// Configuração editável
// ---------------------------------------------------------------------------

test("configuração customizada substitui as listas padrão", () => {
  const config = { inclusao: ["soldador"], exclusao: ["terceirizado"] };
  assert.equal(simul8ClassificarCargo("Soldador Industrial", config).resultado, V.INCLUIDO);
  // "gerente" não está mais na lista customizada
  assert.equal(simul8ClassificarCargo("Gerente de Operações", config).resultado, V.EXCLUIDO);
  assert.equal(simul8ClassificarCargo("Soldador terceirizado", config).resultado, V.REVISAR);
});
