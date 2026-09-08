// ---------------------------------------------------------------------------
// Atalho de LinkedIn no card do pipeline de /leads (2026-09-05).
//
// A ação reutiliza o validador canônico (`getLinkedinHref`) em vez de um regex
// próprio, e o card só renderiza o ícone quando há URL válida — nunca um botão
// morto nem um link para destino arbitrário salvo no banco.
//
// Rodar: npx tsx --test src/lib/crm/leadsAcaoLinkedin.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getLinkedinHref } from "./format";

const fonte = fs.readFileSync(path.join(process.cwd(), "src", "routes", "leads.tsx"), "utf8");
const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("URL válida vira href https — a ação aparece", () => {
  for (const bruto of [
    "https://www.linkedin.com/in/fulano",
    "linkedin.com/in/fulano",
    "http://br.linkedin.com/in/fulano",
    "  https://www.linkedin.com/in/fulano  ",
  ]) {
    const href = getLinkedinHref(bruto);
    assert.ok(href, bruto);
    assert.match(href, /^https?:\/\/[a-z.]*linkedin\.com/i, bruto);
  }
});

test("sem LinkedIn ou com URL inválida NÃO há href — a ação não é renderizada", () => {
  for (const bruto of [
    null,
    undefined,
    "",
    "   ",
    "não é url",
    "javascript:alert(1)",
    "data:text/html,<script>",
    "https://example.com/in/fulano",
    "https://linkedin.com.phishing.net/in/fulano",
  ]) {
    assert.equal(getLinkedinHref(bruto as string | null), null, String(bruto));
  }
});

test("o card usa o validador canônico, nunca um regex próprio", () => {
  assert.match(codigo, /getLinkedinHref\(contato\.linkedin\)/);
  assert.ok(
    !/linkedin\.com\/in\//.test(codigo),
    "não pode montar URL de LinkedIn à mão dentro da tela",
  );
});

test("a ação é condicional ao href — nunca renderiza link vazio ou desabilitado", () => {
  assert.match(codigo, /\{hrefLinkedin && \(/);
  assert.ok(!/disabled[^\n]*Linkedin/i.test(codigo));
});

test("abre em nova aba com rel seguro e não interfere no card", () => {
  const i = codigo.indexOf("hrefLinkedin && (");
  assert.notEqual(i, -1);
  const bloco = codigo.slice(i, i + 900);
  assert.match(bloco, /target="_blank"/);
  assert.match(bloco, /rel="noopener noreferrer"/);
  // não pode disparar drag nem clique do card
  assert.match(bloco, /draggable=\{false\}/);
  assert.match(bloco, /onClick=\{\(e\) => e\.stopPropagation\(\)\}/);
  assert.match(bloco, /onDragStart=\{\(e\) => e\.stopPropagation\(\)\}/);
  // acessibilidade
  assert.match(bloco, /aria-label=/);
  assert.match(bloco, /title=/);
});

test("não introduz consulta nem estado por card — a URL já vem na linha", () => {
  const i = codigo.indexOf("const hrefLinkedin");
  assert.notEqual(i, -1);
  const bloco = codigo.slice(i, i + 300);
  assert.ok(!/useQuery|useState|useEffect|fetch\(/.test(bloco));
});
