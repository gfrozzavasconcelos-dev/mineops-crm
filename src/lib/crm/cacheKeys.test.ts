// ---------------------------------------------------------------------------
// Testes de CONTRATO das funções de invalidação de cache (cacheKeys.ts).
//
// Cada função de entidade declara: "escrevi na tabela X; estas são TODAS as
// query keys que leem X". O teste trava esse contrato dos dois lados:
//
//   1. cobertura   — toda chave do conjunto fica invalidada;
//   2. contenção   — nenhuma chave de OUTRA entidade é arrastada junto
//                    (over-invalidation também é bug: cada invalidação a mais
//                    é uma varredura de tabela inteira por clique).
//
// Usa um QueryClient real (@tanstack/react-query não depende de DOM/React para
// isso), sem rede — só verifica quais queries ficam marcadas como invalidadas.
//
// Rodar: npx tsx --test src/lib/crm/cacheKeys.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import {
  invalidarCacheContatos,
  invalidarCacheEmpresas,
  invalidarCacheInteracoes,
  invalidarCacheNegocios,
  invalidarCacheOportunidades,
  invalidarCacheResponsaveis,
  invalidarCacheTarefas,
  invalidarDashboardAgregados,
} from "./cacheKeys";

type Chave = readonly unknown[];

// ---------------------------------------------------------------------------
// Chaves REAIS lidas de cada tela (uma por useQuery existente no app). Usar a
// chave completa, com os argumentos, é de propósito: é assim que ela existe no
// cache em runtime, então o teste também prova que a invalidação por PREFIXO
// alcança as variações parametrizadas (["contatos","page",{…}] etc.).
// ---------------------------------------------------------------------------
const CONTATOS: readonly Chave[] = [
  ["contatos", "total", { busca: "x" }],
  ["contatos", "page", { busca: "x" }],
  ["contatos", "compacto"],
  ["contatos-dedicado", "Titulo", "", null, null, 1],
  ["contatos-sem-empresa-count"],
  ["contato", "c1"],
  ["contato", "c1", "historico-transicoes"],
  ["contatos-por-empresa", "e1"],
  ["dashboard", "contatos"],
  ["dashboard", "contatos-status"],
  ["historico-transicoes"],
  ["dashboard", "agregados"],
  ["atividades", "contatos"],
  ["atividades", "verificacoes-sem-aceite"],
  ["alta-prioridade", "contatos"],
  ["contatos-min-nome"],
  ["indicadores-contatos"],
  ["historico-etapa-contatos"],
  ["perdidos", "", null, null, [], 1],
  ["perdidos-data-perda", ["c1"]],
  ["contatos-nao-abordados-por-empresa", ["e1"]],
  ["leads", "resumo", {}, null],
  ["leads", "coluna", "Conectado"],
  ["leads", "extras", "historico", "c1"],
  ["modelo-comercial", "historico-status-pagina", ["c1"]],
  ["duplicados", "contatos"],
  ["duplicados", "vinculos", ["c1"]],
  ["importar", "contatos"],
  ["importar", "contatos-export"],
  ["contato-combobox-atual", "c1"],
  ["contato-combobox-busca", "x", null],
  ["contato-prefill-interacao", "c1"],
  ["tarefa-dialog-contatos-empresa", "e1"],
  ["negocio-dialog-contatos-empresa", "e1"],
  ["oportunidades-contatos-ref", ["c1"]],
];

const EMPRESAS: readonly Chave[] = [
  ["empresas", "total", {}],
  ["empresas", "page", {}],
  ["empresas-min"],
  ["empresas-ids"],
  ["empresas-total-count"],
  ["empresa", "e1"],
  ["dashboard", "empresas"],
  ["dashboard", "agregados"],
  ["alta-prioridade", "empresas"],
  ["duplicados", "empresas-revisao"],
  ["duplicados-empresas", "vinculos", ["e1"]],
  ["importar", "empresas"],
];

const TAREFAS: readonly Chave[] = [
  ["tarefas", "total", {}],
  ["tarefas", "page", {}],
  ["tarefa", "t1"],
  ["tarefas-metricas", "2026-09-04"],
  ["tarefas-por-contato", "c1"],
  ["atividades", "tarefas"],
  ["atividades", "tarefa-contatos"],
  ["dashboard", "tarefas"],
  ["dashboard", "agregados"],
  ["alta-prioridade", "tarefas"],
  ["duplicados", "vinculos", ["c1"]],
  ["importar", "tarefas"],
];

const NEGOCIOS: readonly Chave[] = [
  ["negocios", "total", {}],
  ["negocios", "page", {}],
  ["negocio", "n1"],
  ["negocios-min"],
  ["negocios-stats", {}],
  ["negocios-total-count"],
  ["negocios-por-empresa", "e1"],
  ["negocio-contatos", "n1"],
  ["negocio-contatos", "por-pagina", ["n1"]],
  ["negocios-por-contato-detalhe", "c1"],
  ["dashboard", "negocios"],
  ["dashboard", "agregados"],
  ["atividades", "negocios"],
  ["indicadores-negocios"],
];

const OPORTUNIDADES: readonly Chave[] = [
  ["oportunidades"],
  ["oportunidades-por-empresa", "e1"],
  ["dashboard", "oportunidades"],
  ["dashboard", "agregados"],
  ["atividades", "oportunidades"],
  ["indicadores-oportunidades"],
  ["importar", "oportunidades"],
];

const INTERACOES: readonly Chave[] = [
  ["interacoes", "total", {}],
  ["interacoes", "page", {}],
  ["interacoes-total-count"],
  ["interacoes-por-contato", "c1"],
  ["indicadores-execucoes-cadencia"],
  ["leads", "extras", "interacoes", "c1"],
  ["modelo-comercial", "interacoes-pagina", ["c1"]],
  ["duplicados", "vinculos", ["c1"]],
  ["importar", "interacoes"],
];

const RESPONSAVEIS: readonly Chave[] = [
  ["responsaveis"],
  ["responsaveis", "completo"],
];

// Universo completo: usado para o teste de CONTENÇÃO — tudo que não pertence
// ao conjunto de uma entidade tem de continuar válido depois de invalidá-la.
const TODAS: readonly Chave[] = [
  ...CONTATOS,
  ...EMPRESAS,
  ...TAREFAS,
  ...NEGOCIOS,
  ...OPORTUNIDADES,
  ...INTERACOES,
  ...RESPONSAVEIS,
  // Chaves de outras telas que NENHUMA das funções pode tocar.
  ["modelos"],
  ["config_listas"],
  ["proxima-acao-empresa", "e1"],
];

function chaveStr(c: Chave) {
  return JSON.stringify(c);
}

function popular(qc: QueryClient) {
  for (const c of TODAS) qc.setQueryData(c as unknown[], { fake: true });
}

function invalidadas(qc: QueryClient): Set<string> {
  const saida = new Set<string>();
  for (const c of TODAS) {
    if (qc.getQueryState(c as unknown[])?.isInvalidated) saida.add(chaveStr(c));
  }
  return saida;
}

/**
 * Executa `fn` e compara o conjunto EXATO de chaves invalidadas com o
 * esperado. Falha tanto por chave faltando (leitor esquecido) quanto por chave
 * a mais (invalidação larga demais) — é isso que faz deste um teste de
 * contrato, e não só de cobertura.
 */
function verificarConjunto(
  rotulo: string,
  fn: (qc: QueryClient) => void,
  esperadas: readonly Chave[],
) {
  const qc = new QueryClient();
  popular(qc);
  fn(qc);
  const obtidas = invalidadas(qc);
  const esperado = new Set(esperadas.map(chaveStr));

  const faltando = [...esperado].filter((c) => !obtidas.has(c));
  const sobrando = [...obtidas].filter((c) => !esperado.has(c));

  assert.deepEqual(
    faltando,
    [],
    `${rotulo}: leitor(es) NÃO invalidado(s) — dado velho na tela: ${faltando.join(", ")}`,
  );
  assert.deepEqual(
    sobrando,
    [],
    `${rotulo}: invalidação larga demais — refetch desnecessário em: ${sobrando.join(", ")}`,
  );
}

test("invalidarCacheContatos: invalida exatamente os leitores de `contatos`/`historico_transicoes_status`", () => {
  verificarConjunto("contatos", invalidarCacheContatos, CONTATOS);
});

test("invalidarCacheEmpresas: invalida exatamente os leitores de `empresas` (inclui empresas-min, que nenhuma tela invalidava até 2026-09-04)", () => {
  verificarConjunto("empresas", invalidarCacheEmpresas, EMPRESAS);
});

test("invalidarCacheTarefas: invalida exatamente os leitores de `tarefas`/`tarefa_contatos`", () => {
  verificarConjunto("tarefas", invalidarCacheTarefas, TAREFAS);
});

test("invalidarCacheNegocios: invalida exatamente os leitores de `negocios`/`negocios_contatos`", () => {
  verificarConjunto("negocios", invalidarCacheNegocios, NEGOCIOS);
});

test("invalidarCacheOportunidades: invalida exatamente os leitores de `oportunidades`", () => {
  verificarConjunto("oportunidades", invalidarCacheOportunidades, OPORTUNIDADES);
});

test("invalidarCacheInteracoes: invalida exatamente os leitores de `interacoes`", () => {
  verificarConjunto("interacoes", invalidarCacheInteracoes, INTERACOES);
});

test("invalidarCacheResponsaveis: invalida exatamente os leitores de `responsaveis`", () => {
  verificarConjunto("responsaveis", invalidarCacheResponsaveis, RESPONSAVEIS);
});

test("invalidarDashboardAgregados: invalida SÓ o KPI agregado (nunca serve como invalidação geral do Dashboard)", () => {
  verificarConjunto("agregados", invalidarDashboardAgregados, [["dashboard", "agregados"]]);
});

// ---------------------------------------------------------------------------
// Invariantes de domínio: entidades distintas não podem invalidar umas às
// outras "por prefixo parecido". Estes casos foram bugs reais ou near-misses.
// ---------------------------------------------------------------------------

test("contatos NÃO invalida os indicadores de oportunidades/negócios (near-miss de nome, tabelas diferentes)", () => {
  const qc = new QueryClient();
  popular(qc);
  invalidarCacheContatos(qc);
  assert.equal(qc.getQueryState(["indicadores-oportunidades"])?.isInvalidated, false);
  assert.equal(qc.getQueryState(["indicadores-negocios"])?.isInvalidated, false);
});

test("contatos NÃO invalida `empresas-min` (renomear contato não muda o índice de empresas)", () => {
  const qc = new QueryClient();
  popular(qc);
  invalidarCacheContatos(qc);
  assert.equal(qc.getQueryState(["empresas-min"])?.isInvalidated, false);
});

test("contatos NÃO invalida a listagem de tarefas/negócios que apenas EMBUTE o nome do contato (over-invalidation deliberadamente evitada)", () => {
  const qc = new QueryClient();
  popular(qc);
  invalidarCacheContatos(qc);
  assert.equal(qc.getQueryState(["tarefas", "page", {}])?.isInvalidated, false);
  assert.equal(qc.getQueryState(["negocio-contatos", "n1"])?.isInvalidated, false);
});

test("nenhuma função de entidade invalida `modelos`, `config_listas` ou `proxima-acao-empresa` (tabelas sem relação)", () => {
  const intocaveis: readonly Chave[] = [
    ["modelos"],
    ["config_listas"],
    ["proxima-acao-empresa", "e1"],
  ];
  for (const fn of [
    invalidarCacheContatos,
    invalidarCacheEmpresas,
    invalidarCacheTarefas,
    invalidarCacheNegocios,
    invalidarCacheOportunidades,
    invalidarCacheInteracoes,
    invalidarCacheResponsaveis,
  ]) {
    const qc = new QueryClient();
    popular(qc);
    fn(qc);
    for (const c of intocaveis) {
      assert.equal(
        qc.getQueryState(c as unknown[])?.isInvalidated,
        false,
        `${fn.name} não deveria invalidar ${chaveStr(c)}`,
      );
    }
  }
});

test("toda entidade que alimenta o KPI agregado do Dashboard invalida ['dashboard','agregados'] (contatos, empresas, tarefas, oportunidades, negócios)", () => {
  for (const fn of [
    invalidarCacheContatos,
    invalidarCacheEmpresas,
    invalidarCacheTarefas,
    invalidarCacheNegocios,
    invalidarCacheOportunidades,
  ]) {
    const qc = new QueryClient();
    popular(qc);
    fn(qc);
    assert.equal(
      qc.getQueryState(["dashboard", "agregados"])?.isInvalidated,
      true,
      `${fn.name} precisa invalidar o KPI agregado`,
    );
  }
});

test("interações e responsáveis NÃO invalidam o KPI agregado (não entram em nenhum dos 4 contadores)", () => {
  for (const fn of [invalidarCacheInteracoes, invalidarCacheResponsaveis]) {
    const qc = new QueryClient();
    popular(qc);
    fn(qc);
    assert.equal(qc.getQueryState(["dashboard", "agregados"])?.isInvalidated, false);
  }
});
