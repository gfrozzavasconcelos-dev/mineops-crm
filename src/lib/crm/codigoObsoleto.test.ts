// ---------------------------------------------------------------------------
// PROVA ESTÁTICA de que o motor ANTIGO de resolução de identidade está órfão.
//
// Existem hoje dois motores para a mesma decisão ("este perfil é este
// contato?"). O novo (resolverContato.ts + resolverContatoRobustoExt) decide o
// caminho operacional; o antigo (linkedinResolucao.ts + resolverContatoExt,
// escala 0-100) não é chamado por ninguém. Duas réguas para a mesma decisão é
// o que o projeto proíbe, e a remoção está pendente de autorização explícita
// (CLAUDE.md, Seção 4 — excluir arquivo relevante).
//
// Este arquivo faz duas coisas:
//   1. PROVA, varrendo o repositório, que o motor antigo continua sem chamador
//      — a evidência que a remoção precisa, verificável a qualquer momento em
//      vez de uma afirmação num relatório;
//   2. FALHA se alguém voltar a usá-lo, o que transformaria a remoção
//      planejada numa quebra.
//
// Quando a remoção for autorizada, este arquivo sai junto.
//
// Rodar: npx tsx --test src/lib/crm/codigoObsoleto.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const RAIZ = process.cwd();

/** Diretórios que nunca entram na varredura: gerados, dependências, backups. */
const IGNORAR = new Set([
  "node_modules",
  ".git",
  ".output",
  ".wrangler",
  ".local-backups",
  "dist",
  "build",
  "coverage",
]);

/** Todo arquivo de código do repositório (TS/TSX/JS/MJS/CJS). */
function arquivosDeCodigo(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".") && e.name !== ".") return [];
    const completo = path.join(dir, e.name);
    if (e.isDirectory()) return IGNORAR.has(e.name) ? [] : arquivosDeCodigo(completo);
    return /\.(tsx?|mjs|cjs|js)$/.test(e.name) ? [completo] : [];
  });
}

const TODOS = arquivosDeCodigo(RAIZ);
const rel = (f: string) => path.relative(RAIZ, f).split(path.sep).join("/");

test("a varredura encontra o repositório (guarda contra teste que passa vazio)", () => {
  // Sem esta checagem, um erro de caminho faria todos os testes abaixo
  // passarem por vacuidade — provando exatamente nada.
  assert.ok(TODOS.length > 100, `varredura achou só ${TODOS.length} arquivos`);
  assert.ok(TODOS.some((f) => rel(f) === "src/lib/crm/resolverContato.ts"));
  assert.ok(TODOS.some((f) => rel(f) === "LinkedIn Profile Extension/linkedin-utils.js"));
});

test("linkedinResolucao.ts não tem NENHUM importador além do próprio teste", () => {
  const importadores = TODOS.filter((f) => {
    const nome = rel(f);
    if (nome === "src/lib/crm/linkedinResolucao.ts") return false;
    const fonte = fs.readFileSync(f, "utf8");
    // Só import/require de verdade — menção em comentário não é dependência.
    return /(?:from|require\()\s*["'][^"']*linkedinResolucao["']/.test(fonte);
  }).map(rel);

  assert.deepEqual(
    importadores.sort(),
    ["src/lib/crm/linkedinResolucao.test.ts"],
    "apareceu um importador novo — a remoção planejada viraria uma quebra",
  );
});

test("resolverContatoExt/pontuarCandidatoExt não são chamados por nenhum fluxo", () => {
  // Chamada de verdade: `nome(` — declaração e comentário não contam.
  const chamadores = TODOS.filter((f) => {
    const nome = rel(f);
    // O arquivo que os DECLARA e o teste que os exercita são os dois esperados.
    if (nome === "LinkedIn Profile Extension/linkedin-utils.js") return false;
    if (nome === "LinkedIn Profile Extension/linkedin-utils.test.mjs") return false;
    const fonte = fs.readFileSync(f, "utf8");
    return /\b(resolverContatoExt|pontuarCandidatoExt|classificarNivelPorScoreExt)\s*\(/.test(
      fonte,
    );
  }).map(rel);

  assert.deepEqual(chamadores, [], "algum fluxo voltou a usar o motor antigo");
});

test("dentro do próprio linkedin-utils.js, o motor antigo só se chama a si mesmo", () => {
  // Se resolverContatoRobustoExt (o operacional) passasse a chamar
  // pontuarCandidatoExt, o motor antigo deixaria de ser removível.
  const fonte = fs.readFileSync(
    path.join(RAIZ, "LinkedIn Profile Extension", "linkedin-utils.js"),
    "utf8",
  );
  const inicioRobusto = fonte.indexOf("function resolverContatoRobustoExt(");
  assert.ok(inicioRobusto > 0, "resolverContatoRobustoExt não encontrado");
  const depois = fonte.slice(inicioRobusto);
  assert.ok(
    !/\bpontuarCandidatoExt\s*\(/.test(depois),
    "o resolvedor operacional passou a depender do motor antigo",
  );
  assert.ok(
    !/\bresolverContatoExt\s*\(/.test(depois),
    "o resolvedor operacional passou a depender do motor antigo",
  );
});

test("background.js decide pelo resolvedor NOVO, nunca pelo antigo", () => {
  const fonte = fs.readFileSync(
    path.join(RAIZ, "LinkedIn Profile Extension", "background.js"),
    "utf8",
  );
  assert.match(fonte, /resolverContatoRobustoExt\(/);
  assert.ok(!/\bresolverContatoExt\s*\(/.test(fonte), "background.js voltou a usar o motor antigo");
});

test("nenhum script de build/sync depende do motor antigo", () => {
  // package.json e os scripts de geração: se algum deles importasse
  // linkedinResolucao, a remoção quebraria o build, não só um teste.
  const pkg = fs.readFileSync(path.join(RAIZ, "package.json"), "utf8");
  assert.ok(!pkg.includes("linkedinResolucao"), "package.json referencia o módulo obsoleto");

  const scripts = arquivosDeCodigo(path.join(RAIZ, "scripts"));
  const dependentes = scripts
    .filter((f) => /linkedinResolucao|resolverContatoExt/.test(fs.readFileSync(f, "utf8")))
    .map(rel);
  assert.deepEqual(dependentes, [], "um script de build passou a depender do motor obsoleto");
});
