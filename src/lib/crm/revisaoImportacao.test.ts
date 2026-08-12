// ---------------------------------------------------------------------------
// Testes da regra "fit comercial nunca é critério de exclusão automática na
// importação" — ver src/lib/crm/revisaoImportacao.ts.
//
// Dados 100% sintéticos (nunca pessoa/empresa real) — cobre exatamente a
// regressão que motivou a tarefa de 2026-08-12.
//
// Rodar: npx tsx --test src/lib/crm/revisaoImportacao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  separarNovosParaRevisao,
  filtrarRevisaoMarcados,
  reconciliarImportacao,
} from "./revisaoImportacao";
import { explicarClassificacaoCargo } from "./explicarClassificacaoCargo";
import type { ResultadoAnaliseContato } from "./dedupe";

function novo(linha: number, nome: string): ResultadoAnaliseContato {
  return { linha, nome, acao: "novo" };
}
function existente(linha: number, nome: string): ResultadoAnaliseContato {
  return { linha, nome, acao: "existente", contatoExistenteId: `id-${linha}`, metodo: "linkedin" };
}
function ambiguo(linha: number, nome: string): ResultadoAnaliseContato {
  return { linha, nome, acao: "ambiguo", motivo: "Duplicado no arquivo" };
}
function conflito(linha: number, nome: string): ResultadoAnaliseContato {
  return { linha, nome, acao: "conflito", motivo: "LinkedIn em outra empresa" };
}
function invalido(linha: number, nome: string): ResultadoAnaliseContato {
  return { linha, nome, acao: "invalido", motivo: "Nome vazio" };
}

/** Classificação real (nunca fabricada à mão) — usa o domínio de verdade para cada cargo sintético. */
function classificar(linha: number, cargo: string) {
  return [linha, explicarClassificacaoCargo(cargo)] as const;
}

// ---------------------------------------------------------------------------
// REGRESSÃO ESPECÍFICA (Seção 14 do pedido) — nenhum destes cargos pode
// desaparecer da lista de "novo" (normais + revisão, nunca outro lugar).
// ---------------------------------------------------------------------------

test("contato de RH novo e válido NÃO é descartado — vai para revisão, nunca desaparece", () => {
  const resultados = [novo(2, "Fulana RH")];
  const porLinha = new Map([classificar(2, "Analista de Recursos Humanos")]);
  const { normais, revisao } = separarNovosParaRevisao(resultados, porLinha);
  assert.equal(normais.length, 0);
  assert.equal(revisao.length, 1);
  assert.equal(revisao[0].nome, "Fulana RH");
});

test("contato Financeiro novo e válido NÃO é descartado", () => {
  const resultados = [novo(2, "Fulano Financeiro")];
  const porLinha = new Map([classificar(2, "Gerente Financeiro")]);
  const { normais, revisao } = separarNovosParaRevisao(resultados, porLinha);
  assert.equal(
    normais.length + revisao.length,
    1,
    "precisa continuar em algum grupo de importação",
  );
  assert.equal(revisao.length, 1);
});

test("contato Jurídico/Marketing/Administrativo novo e válido NÃO é descartado", () => {
  const casos: [string, string][] = [
    ["Analista Jurídico", "Jurídico"],
    ["Coordenador de Marketing", "Marketing"],
    ["Assistente Administrativo", "Administrativo"],
  ];
  for (const [cargo, rotulo] of casos) {
    const resultados = [novo(2, `Fulano ${rotulo}`)];
    const porLinha = new Map([classificar(2, cargo)]);
    const { normais, revisao } = separarNovosParaRevisao(resultados, porLinha);
    assert.equal(normais.length + revisao.length, 1, `"${cargo}" não pode desaparecer`);
  }
});

test("baixa prioridade (cargo técnico sem liderança) NÃO impede importação", () => {
  const resultados = [novo(2, "Fulano Técnico")];
  const porLinha = new Map([classificar(2, "Operador de Máquinas")]);
  const { normais, revisao } = separarNovosParaRevisao(resultados, porLinha);
  assert.equal(normais.length + revisao.length, 1);
  // "Operador"/"Técnico" não está na lista DESCARTAR — não deveria acionar revisão.
  assert.equal(revisao.length, 0);
});

test('Área "Outro" (sem indício no cargo) NÃO impede importação', () => {
  const resultados = [novo(2, "Fulano Sem Área")];
  const porLinha = new Map([classificar(2, "Chef de Cozinha")]);
  const { normais, revisao } = separarNovosParaRevisao(resultados, porLinha);
  assert.equal(normais.length + revisao.length, 1);
});

test("senioridade indefinida NÃO impede importação", () => {
  const resultados = [novo(2, "Fulano Sem Senioridade")];
  const porLinha = new Map([classificar(2, "Cargo Qualquer Sem Termo Conhecido")]);
  const { normais, revisao } = separarNovosParaRevisao(resultados, porLinha);
  assert.equal(normais.length + revisao.length, 1);
});

test("baixa confiança na classificação de área NÃO impede importação", () => {
  const resultados = [novo(2, "Fulano Baixa Confiança")];
  const c = explicarClassificacaoCargo("Chef de Cozinha");
  assert.equal(c.confianca, 0, "pré-condição do teste: confiança realmente baixa/zero");
  const porLinha = new Map([[2, c] as const]);
  const { normais, revisao } = separarNovosParaRevisao(resultados, porLinha);
  assert.equal(normais.length + revisao.length, 1);
});

test("ausência de fit comercial só envia para revisão quando a régua realmente sinaliza (cargo comercial aderente nunca vai para revisão)", () => {
  const resultados = [novo(2, "Fulano Operações")];
  const porLinha = new Map([classificar(2, "Gerente de Operações")]);
  const { normais, revisao } = separarNovosParaRevisao(resultados, porLinha);
  assert.equal(normais.length, 1);
  assert.equal(revisao.length, 0);
});

// ---------------------------------------------------------------------------
// SELEÇÃO NA REVISÃO — marcado por padrão, desmarcar é decisão humana.
// ---------------------------------------------------------------------------

test("contato em revisão vem selecionado por padrão (desmarcados vazio)", () => {
  const revisao = [novo(2, "A"), novo(3, "B")];
  const marcados = filtrarRevisaoMarcados(revisao, new Set());
  assert.deepEqual(
    marcados.map((r) => r.linha),
    [2, 3],
  );
});

test("usuário pode desmarcar um contato de revisão individualmente — os demais continuam marcados", () => {
  const revisao = [novo(2, "A"), novo(3, "B"), novo(4, "C")];
  const marcados = filtrarRevisaoMarcados(revisao, new Set([3]));
  assert.deepEqual(
    marcados.map((r) => r.linha),
    [2, 4],
  );
});

test("contato de revisão marcado entra na confirmação (seraoCriados inclui)", () => {
  const resultados = [novo(2, "RH marcado")];
  const porLinha = new Map([classificar(2, "Analista de RH")]);
  const r = reconciliarImportacao(resultados, porLinha, new Set());
  assert.equal(r.seraoCriados, 1);
});

test("contato de revisão desmarcado NÃO entra na confirmação", () => {
  const resultados = [novo(2, "RH desmarcado")];
  const porLinha = new Map([classificar(2, "Analista de RH")]);
  const r = reconciliarImportacao(resultados, porLinha, new Set([2]));
  assert.equal(r.seraoCriados, 0);
  assert.equal(r.revisao, 1, "continua contado como revisão — só não entra em seraoCriados");
});

test("contato normal (sem revisão) continua entrando, mesmo sem nenhuma seleção manual", () => {
  const resultados = [novo(2, "Normal")];
  const porLinha = new Map([classificar(2, "Gerente de Operações")]);
  const r = reconciliarImportacao(resultados, porLinha, new Set());
  assert.equal(r.normais, 1);
  assert.equal(r.seraoCriados, 1);
});

// ---------------------------------------------------------------------------
// DUPLICATAS/INVÁLIDOS — nunca desaparecem, nunca são criados.
// ---------------------------------------------------------------------------

test("duplicata (existente) continua não sendo criada, mas continua contada", () => {
  const resultados = [existente(2, "Já cadastrado")];
  const r = reconciliarImportacao(resultados, new Map(), new Set());
  assert.equal(r.existentes, 1);
  assert.equal(r.seraoCriados, 0);
  assert.equal(r.reconciliaComTotal, true);
});

test("linha inválida não desaparece da contagem", () => {
  const resultados = [invalido(2, "")];
  const r = reconciliarImportacao(resultados, new Map(), new Set());
  assert.equal(r.invalidos, 1);
  assert.equal(r.total, 1);
  assert.equal(r.reconciliaComTotal, true);
});

// ---------------------------------------------------------------------------
// INVARIANTE DE AUDITORIA (Seção 7) — a soma das categorias reconcilia com o
// total analisado, em qualquer combinação.
// ---------------------------------------------------------------------------

test("total analisado reconcilia com todas as categorias da prévia — cenário misto", () => {
  const resultados = [
    novo(2, "Normal 1"),
    novo(3, "Normal 2"),
    novo(4, "RH em revisão, marcado"),
    novo(5, "Financeiro em revisão, desmarcado"),
    existente(6, "Já existe 1"),
    existente(7, "Já existe 2"),
    existente(8, "Já existe 3"),
    existente(9, "Já existe 4"),
    invalido(10, ""),
  ];
  const porLinha = new Map([
    classificar(2, "Gerente de Operações"),
    classificar(3, "Engenheiro de Processos"),
    classificar(4, "Analista de RH"),
    classificar(5, "Gerente Financeiro"),
  ]);
  const r = reconciliarImportacao(resultados, porLinha, new Set([5]));
  assert.equal(r.total, 9);
  assert.equal(r.normais, 2);
  assert.equal(r.revisao, 2);
  assert.equal(r.revisaoMarcados, 1, "linha 5 foi desmarcada manualmente");
  assert.equal(r.existentes, 4);
  assert.equal(r.ambiguos, 0);
  assert.equal(r.conflitos, 0);
  assert.equal(r.invalidos, 1);
  assert.equal(r.seraoCriados, 3, "2 normais + 1 revisão marcada (a linha 4)");
  assert.equal(
    r.normais + r.revisao + r.existentes + r.ambiguos + r.conflitos + r.invalidos,
    r.total,
    "17 analisados = ... — nunca a prévia explica menos que o total",
  );
  assert.equal(r.reconciliaComTotal, true);
});

test("cenário com ambíguos e conflitos também reconcilia", () => {
  const resultados = [
    novo(2, "Normal"),
    ambiguo(3, "Duplicado no CSV"),
    conflito(4, "LinkedIn em outra empresa"),
    invalido(5, ""),
  ];
  const porLinha = new Map([classificar(2, "Gerente de Operações")]);
  const r = reconciliarImportacao(resultados, porLinha, new Set());
  assert.equal(r.total, 4);
  assert.equal(r.reconciliaComTotal, true);
  assert.equal(r.seraoCriados, 1);
});

test("nenhum contato analisado (arquivo vazio de resultados) reconcilia trivialmente", () => {
  const r = reconciliarImportacao([], new Map(), new Set());
  assert.equal(r.total, 0);
  assert.equal(r.seraoCriados, 0);
  assert.equal(r.reconciliaComTotal, true);
});
