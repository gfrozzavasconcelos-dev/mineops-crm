// ---------------------------------------------------------------------------
// A UI não pode apresentar área ADICIONAL como se estivesse salva.
//
// `contatos.area` é singular: só a área principal sobrevive à gravação, e só
// ela entra na exportação e nos filtros. O classificador, porém, enxerga todas
// as áreas que o cargo sustenta — e a tela do contato mostra todas.
//
// Sem um aviso explícito, quem vê três badges assume que as três estão no
// cadastro e age sobre uma informação que a exportação e o filtro não têm. Era
// exatamente essa a lacuna: `areasNaoPersistidas` existia no domínio, com
// testes, e NENHUMA tela consumia.
//
// Estes testes travam a honestidade dessa exibição enquanto a proposta A
// (`areas text[]`) não for autorizada. Quando ela for, este arquivo muda junto.
//
// Rodar: npx tsx --test src/lib/crm/areas-ui-honestidade.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { explicarClassificacaoCargo } from "./explicarClassificacaoCargo";
import { areasEfetivasContato } from "./areaClassifier";

const TELA = fs.readFileSync(
  path.join(process.cwd(), "src", "routes", "contatos", "$id.tsx"),
  "utf8",
);

/**
 * Mesma tela com todo espaço em branco colapsado — para afirmar sobre FRASE
 * exibida sem depender de onde o Prettier quebrou a linha do JSX (a
 * normalização de formatação de 2026-09-10 moveu a quebra desta frase de
 * "nem nos | filtros" para "exportação | nem nos filtros"). O que o teste
 * protege é o texto que o usuário lê, nunca a largura da coluna.
 */
const TELA_TEXTO_CORRIDO = TELA.replace(/\s+/g, " ");

// ---------------------------------------------------------------------------
// A tela usa o domínio, não uma régua própria
// ---------------------------------------------------------------------------

test("a tela deriva as não persistidas de explicarClassificacaoCargo", () => {
  // Recalcular com `a !== contato.area` daria o mesmo resultado hoje e
  // divergiria no dia em que a régua mudar — as duas telas (contato e
  // importação) precisam concordar sobre o que está salvo.
  assert.match(TELA, /explicarClassificacaoCargo\(/);
  assert.match(TELA, /areasNaoPersistidas/);
});

test("o aviso só cobre área que a tela realmente mostra", () => {
  // Avisar sobre área não exibida confundiria em vez de esclarecer.
  assert.match(TELA, /\.filter\(\(a\) => areasContato\.includes\(a\)\)/);
});

// ---------------------------------------------------------------------------
// A limitação aparece em TEXTO, não só no tooltip
// ---------------------------------------------------------------------------

test("existe aviso textual, fora do title", () => {
  // Tooltip não existe em toque e não é lido em varredura visual.
  assert.match(TELA_TEXTO_CORRIDO, /não aparecem na exportação nem nos filtros/);
});

test("o badge não salvo é distinguível sem depender de cor", () => {
  // Borda tracejada + asterisco: cor sozinha não comunica para quem não a
  // percebe, e o asterisco liga o badge ao texto explicativo.
  assert.match(TELA, /border-dashed/);
  assert.match(TELA, /aria-hidden="true"> \*/);
});

test("o tooltip da área principal diz que ela é a única salva", () => {
  assert.match(TELA, /é a única salva no cadastro, exportada e usada nos filtros/);
});

test("o tooltip da adicional afirma explicitamente que NÃO está salva", () => {
  assert.match(TELA, /NÃO salva no cadastro/);
});

// ---------------------------------------------------------------------------
// Nenhuma persistência de múltiplas áreas enquanto A não for autorizada
// ---------------------------------------------------------------------------

test("a tela não grava `areas` nem `areas_manuais`", () => {
  // As colunas não existem no banco. Um patch com elas seria descartado em
  // silêncio pelo PostgREST ou quebraria a gravação inteira.
  assert.ok(!/\bareas_manuais\b/.test(TELA), "a tela passou a mexer em areas_manuais");
  assert.ok(!/update\([^)]*\bareas\b/s.test(TELA), "a tela passou a tentar gravar múltiplas áreas");
});

// ---------------------------------------------------------------------------
// Coerência da régua
// ---------------------------------------------------------------------------

test("as não persistidas são exatamente as efetivas menos a principal", () => {
  const cargo = "Gerente de Planejamento e Projetos";
  const explicado = explicarClassificacaoCargo(cargo, { areaManualExistente: null });
  const efetivas = areasEfetivasContato({ area: explicado.areaPrincipal, cargo });

  for (const a of explicado.areasNaoPersistidas) {
    assert.notEqual(a, explicado.areaPrincipal, "a principal nunca é 'não persistida'");
  }
  // Toda não persistida precisa estar entre as efetivas — senão a tela avisaria
  // sobre algo que não mostra.
  for (const a of explicado.areasNaoPersistidas) {
    assert.ok(efetivas.includes(a), `"${a}" não aparece nas áreas efetivas`);
  }
});

test("cargo de área única não gera aviso nenhum", () => {
  const explicado = explicarClassificacaoCargo("Analista de Suprimentos", {
    areaManualExistente: null,
  });
  assert.equal(
    explicado.areasNaoPersistidas.length,
    0,
    "cargo de uma área só não pode gerar aviso de área não salva",
  );
});

test("cargo vazio não inventa área adicional", () => {
  const explicado = explicarClassificacaoCargo("", { areaManualExistente: null });
  assert.equal(explicado.areasNaoPersistidas.length, 0);
});
