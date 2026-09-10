// ---------------------------------------------------------------------------
// Testes dos helpers de Serviço/Produto (multivalorado) e Segmento —
// diagnóstico desta tarefa: a coluna de Serviço/Produto na tela de Contatos
// não persistia porque o campo era tratado como seleção única e a migration
// nunca existiu de fato no banco. Este arquivo cobre a lógica pura (array,
// nunca duplicata, ordem oficial, filtro cumulativo) usada por toda tela que
// exibe/edita/filtra/importa/exporta o campo.
//
// Rodar: npx tsx --test src/lib/crm/constants.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SEGMENTOS,
  normalizarArrayServicosProduto,
  alternarServicoProduto,
  formatarServicosProduto,
  formatarServicosProdutoCSV,
  construirClausulaFiltroServicosProdutos,
  normalizarSegmentoEmpresa,
  calcularBackfillSimul8,
} from "./constants";

test("normalizarArrayServicosProduto: filtra valores inválidos, remove duplicatas e ordena na ordem oficial", () => {
  assert.deepEqual(normalizarArrayServicosProduto(["Consultoria", "SIMUL8"]), [
    "SIMUL8",
    "Consultoria",
  ]);
  assert.deepEqual(normalizarArrayServicosProduto(["SIMUL8", "SIMUL8"]), ["SIMUL8"]);
  assert.deepEqual(normalizarArrayServicosProduto(["Software", "SIMUL8"]), ["SIMUL8"]);
  assert.deepEqual(normalizarArrayServicosProduto(null), []);
  assert.deepEqual(normalizarArrayServicosProduto(undefined), []);
  assert.deepEqual(normalizarArrayServicosProduto([]), []);
});

test("alternarServicoProduto: marcar SIMUL8 preserva Consultoria já marcado, e vice-versa", () => {
  assert.deepEqual(alternarServicoProduto([], "SIMUL8"), ["SIMUL8"]);
  assert.deepEqual(alternarServicoProduto(["SIMUL8"], "Consultoria"), ["SIMUL8", "Consultoria"]);
  assert.deepEqual(alternarServicoProduto(["Consultoria"], "SIMUL8"), ["SIMUL8", "Consultoria"]);
});

test("alternarServicoProduto: desmarcar um preserva o outro", () => {
  assert.deepEqual(alternarServicoProduto(["SIMUL8", "Consultoria"], "SIMUL8"), ["Consultoria"]);
  assert.deepEqual(alternarServicoProduto(["SIMUL8", "Consultoria"], "Consultoria"), ["SIMUL8"]);
});

test("alternarServicoProduto: desmarcar o único item resulta em array vazio (Não definido)", () => {
  assert.deepEqual(alternarServicoProduto(["SIMUL8"], "SIMUL8"), []);
});

test("alternarServicoProduto: sempre devolve na ordem oficial, independente da ordem de clique", () => {
  const a = alternarServicoProduto(["Consultoria"], "SIMUL8"); // clicou Consultoria antes, depois SIMUL8
  assert.deepEqual(a, ["SIMUL8", "Consultoria"]);
});

test("formatarServicosProduto: 'Não definido' quando vazio, junta com ' · ' na ordem oficial", () => {
  assert.equal(formatarServicosProduto([]), "Não definido");
  assert.equal(formatarServicosProduto(null), "Não definido");
  assert.equal(formatarServicosProduto(["SIMUL8"]), "SIMUL8");
  assert.equal(formatarServicosProduto(["Consultoria", "SIMUL8"]), "SIMUL8 · Consultoria");
});

test("formatarServicosProdutoCSV: célula vazia quando não definido (nunca 'Não definido'), junta com '; '", () => {
  assert.equal(formatarServicosProdutoCSV([]), "");
  assert.equal(formatarServicosProdutoCSV(null), "");
  assert.equal(formatarServicosProdutoCSV(["Consultoria", "SIMUL8"]), "SIMUL8; Consultoria");
});

test("construirClausulaFiltroServicosProdutos: nenhuma opção selecionada não filtra", () => {
  assert.deepEqual(construirClausulaFiltroServicosProdutos([]), { tipo: "nenhuma" });
});

test("construirClausulaFiltroServicosProdutos: só 'Não definido' filtra por array vazio", () => {
  assert.deepEqual(construirClausulaFiltroServicosProdutos(["none"]), { tipo: "vazio" });
});

test("construirClausulaFiltroServicosProdutos: valores oficiais viram overlap (OR — contato com QUALQUER um deles)", () => {
  assert.deepEqual(construirClausulaFiltroServicosProdutos(["SIMUL8", "Consultoria"]), {
    tipo: "overlap",
    valores: ["SIMUL8", "Consultoria"],
  });
});

test("construirClausulaFiltroServicosProdutos: 'Não definido' + valor oficial combina como OR (vazio OU overlap)", () => {
  assert.deepEqual(construirClausulaFiltroServicosProdutos(["none", "SIMUL8"]), {
    tipo: "vazio_ou_overlap",
    valores: ["SIMUL8"],
  });
});

test("SEGMENTOS: inclui Indústria Farmacêutica com a grafia oficial exata", () => {
  assert.ok((SEGMENTOS as readonly string[]).includes("Indústria Farmacêutica"));
});

test("normalizarSegmentoEmpresa: reconhece Indústria Farmacêutica sem acento/caixa", () => {
  assert.equal(normalizarSegmentoEmpresa("Industria Farmaceutica"), "Indústria Farmacêutica");
  assert.equal(normalizarSegmentoEmpresa("industria farmaceutica"), "Indústria Farmacêutica");
  assert.equal(normalizarSegmentoEmpresa("INDÚSTRIA FARMACÊUTICA"), "Indústria Farmacêutica");
});

test("normalizarSegmentoEmpresa: retorna null para valor vazio ou não reconhecido (nunca inventa)", () => {
  assert.equal(normalizarSegmentoEmpresa(null), null);
  assert.equal(normalizarSegmentoEmpresa(""), null);
  assert.equal(normalizarSegmentoEmpresa("Setor Inexistente"), null);
});

test("calcularBackfillSimul8: null/vazio vira ['SIMUL8']", () => {
  assert.deepEqual(calcularBackfillSimul8(null), ["SIMUL8"]);
  assert.deepEqual(calcularBackfillSimul8([]), ["SIMUL8"]);
});

test("calcularBackfillSimul8: quem já tem SIMUL8 permanece igual (idempotente)", () => {
  assert.deepEqual(calcularBackfillSimul8(["SIMUL8"]), ["SIMUL8"]);
});

test("calcularBackfillSimul8: quem só tem Consultoria passa a ter os dois, sem perder Consultoria", () => {
  assert.deepEqual(calcularBackfillSimul8(["Consultoria"]), ["SIMUL8", "Consultoria"]);
});

test("calcularBackfillSimul8: quem já tem os dois permanece com os dois (sem duplicar)", () => {
  assert.deepEqual(calcularBackfillSimul8(["SIMUL8", "Consultoria"]), ["SIMUL8", "Consultoria"]);
});

test("calcularBackfillSimul8: execução repetida não muda o resultado novamente", () => {
  const primeira = calcularBackfillSimul8(["Consultoria"]);
  const segunda = calcularBackfillSimul8(primeira);
  assert.deepEqual(primeira, segunda);
});
