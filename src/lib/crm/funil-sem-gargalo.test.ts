// ---------------------------------------------------------------------------
// DECISÃO DE PRODUTO (2026-09-05): o funil da aba Performance Comercial não
// julga mais nada sozinho.
//
// Removidos a pedido do usuário: a detecção automática de "gargalo" (menor
// taxa de conversão), o badge GARGALO, o destaque vermelho da transição e a
// seção expansível "Ver tabela detalhada (Origem, Convertidos, Acumulado)".
//
// O funil ficou sendo só o que precisa ser: etapas, volumes e a taxa de
// conversão entre etapas, com o drill-down de sempre.
//
// Estes testes travam a decisão nas duas direções: o que saiu não pode voltar
// sozinho, e o que ficou (taxas, volumes, drill-down) não pode ter sido
// arrastado junto na remoção.
//
// Rodar: npx tsx --test src/lib/crm/funil-sem-gargalo.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  PARES_FUNIL_CONTATO,
  calcularFunilCompleto,
  calcularFunilEstoqueAtual,
} from "./indicadores";

const fonte = fs.readFileSync(
  path.join(process.cwd(), "src", "routes", "indicadores-comerciais.tsx"),
  "utf8",
);

/** Assertivas rodam sobre CÓDIGO, nunca sobre prosa de comentário — senão o
 *  próprio comentário que explica a remoção derrubaria o teste. */
const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// --- 1/2. O mecanismo de gargalo não existe mais ----------------------------

test("1. nenhuma label/badge 'Gargalo' aparece na tela", () => {
  assert.doesNotMatch(
    codigo,
    /Gargalo/i,
    "o badge e qualquer texto de gargalo foram removidos por decisão de produto",
  );
});

test("2. nenhuma lógica de gargalo permanece — nem viva, nem morta", () => {
  for (const vestigio of ["indiceGargaloFunil", "isGargalo", "menorPercentual", "piorConversao"]) {
    assert.ok(
      !codigo.includes(vestigio),
      `"${vestigio}" é resíduo do mecanismo de gargalo — remover, nunca deixar função morta`,
    );
  }
  // O padrão que identificava a menor taxa (comparar percentual contra um
  // acumulador) não pode reaparecer sob outro nome.
  assert.doesNotMatch(
    codigo,
    /Infinity/,
    "o acumulador do 'menor percentual' era o único uso de Infinity nesta tela",
  );
});

test("3. o destaque vermelho da transição saiu — a taxa usa a cor neutra padrão", () => {
  const posicao = codigo.indexOf("converteu para");
  assert.notEqual(posicao, -1, "a linha da taxa precisa continuar existindo");
  const trecho = codigo.slice(Math.max(0, posicao - 600), posicao + 200);
  assert.ok(
    trecho.includes("text-muted-foreground"),
    "a taxa entre etapas usa o tom neutro padrão do CRM",
  );
  assert.ok(
    !trecho.includes("text-destructive"),
    "nenhuma taxa pode ser pintada de vermelho por julgamento automático",
  );
});

// --- 4. A tabela detalhada não existe ---------------------------------------

test("4. a seção 'Ver tabela detalhada' e a tabela foram removidas do JSX (não escondidas por CSS)", () => {
  assert.ok(!codigo.includes("Ver tabela detalhada"), "o disclosure não existe mais");
  // Escopo cirúrgico: a tela tem OUTROS <details> legítimos e sem relação com
  // isto ("Como essa cadência é contada?" e "Tempo de permanência por etapa").
  // O que não pode existir é um disclosure cujo resumo abra uma tabela do
  // funil — proibir `<details>` em geral seria travar UI que o usuário pediu.
  const resumos = [...codigo.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/g)].map((m) =>
    m[1].replace(/\s+/g, " ").trim(),
  );
  for (const resumo of resumos) {
    assert.ok(
      !/tabela detalhada/i.test(resumo),
      `o disclosure "${resumo}" reabre a tabela detalhada removida`,
    );
  }
  for (const coluna of [
    "Origem (coorte do período)",
    "Origem (estoque total)",
    "Acumulado (estoque total)",
  ]) {
    assert.ok(!codigo.includes(coluna), `a coluna "${coluna}" era exclusiva da tabela removida`);
  }
});

// --- 5. O que ficou continua correto ----------------------------------------

test("5. a tela continua renderizando etapas, volumes e a taxa entre etapas", () => {
  assert.match(codigo, /etapasFunilVisual/, "as barras (volume por etapa) continuam");
  assert.match(codigo, /maiorValorFunilVisual/, "a escala das barras continua");
  assert.match(codigo, /converteu para/, "a taxa de conversão entre etapas continua");
  assert.match(codigo, /percentual != null/, "o tratamento de 'sem base para calcular' continua");
});

test("6. o drill-down por etapa continua ligado aos mesmos destinos", () => {
  for (const destino of ["/prospeccao-convites", "/prospeccao-aceites", "/estagio-funil"]) {
    assert.ok(codigo.includes(destino), `o clique na etapa precisa continuar levando a ${destino}`);
  }
  assert.match(codigo, /buscaEstagioFunil/, "o drill-down continua carregando o filtro da etapa");
});

test("7. o texto explicativo do funil não promete mais interpretação automática", () => {
  assert.ok(
    !codigo.includes("menor conversão"),
    "a frase sobre 'a de menor conversão do funil' saiu junto com o mecanismo",
  );
  assert.match(
    codigo,
    /Cada barra representa uma etapa do funil/,
    "o texto novo descreve o funil sem julgar",
  );
  assert.match(codigo, /Clique em uma etapa/, "a instrução de drill-down continua");
});

// --- 8. As contas por trás do funil seguem intactas -------------------------

test("8. as taxas de conversão continuam corretas depois da remoção (a conta nunca dependeu do gargalo)", () => {
  const contatos = [
    { id: "a", status: "Convite enviado" },
    { id: "b", status: "Conectado" },
    { id: "c", status: "Conectado" },
    { id: "d", status: "Em nutrição" },
  ] as never[];
  const funil = calcularFunilEstoqueAtual(contatos, PARES_FUNIL_CONTATO);
  assert.ok(funil.length > 0, "o funil continua sendo calculado");
  for (const f of funil) {
    assert.ok(typeof f.origem === "number" && typeof f.convertidos === "number");
    if (f.origem === 0) {
      assert.equal(f.percentual, null, "denominador zero nunca vira 0% — continua 'sem base'");
    } else {
      assert.equal(
        f.percentual,
        (f.convertidos / f.origem) * 100,
        "a taxa continua sendo convertidos/origem, sem nenhum ajuste de apresentação",
      );
    }
  }
});

test("9. calcularFunilCompleto continua exportado e funcional (a remoção foi só de UI)", () => {
  assert.equal(typeof calcularFunilCompleto, "function");
  assert.doesNotThrow(() => calcularFunilCompleto([], PARES_FUNIL_CONTATO, undefined));
});

// --- 10. Os filtros continuam chegando no funil -----------------------------

test("10. o funil continua alimentado pelo escopo filtrado (período, empresa e as 4 segmentações)", () => {
  assert.match(
    codigo,
    /contatosEscopo/,
    "o funil precisa continuar lendo o universo já filtrado, nunca a base crua",
  );
  for (const dimensao of ["servico", "setor", "area", "senioridade"]) {
    assert.ok(
      codigo.includes(dimensao),
      `a dimensão "${dimensao}" precisa continuar no search da tela`,
    );
  }
});
