// ---------------------------------------------------------------------------
// Garantias da TELA de duplicados (src/routes/duplicados.tsx).
//
// duplicados.test.ts cobre a régua de detecção. O que falta provar é o que só
// existe na tela e é fácil de perder numa refatoração: que ela continua sendo
// REVISÃO E SIMULAÇÃO, que não vira N+1, e que os três estados (carregando,
// erro, vazio) continuam separados.
//
// O risco concreto: alguém liga um botão de mesclar "só para testar" e a tela
// passa a apagar contato de verdade. As propostas D (persistir "não são
// duplicados") e E (merge transacional) NÃO estão aplicadas — sem elas,
// qualquer gravação aqui seria feita sem transação e sem como desfazer.
//
// Rodar: npx tsx --test src/lib/crm/duplicados-tela.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const TELA = fs.readFileSync(path.join(process.cwd(), "src", "routes", "duplicados.tsx"), "utf8");

// ---------------------------------------------------------------------------
// Só revisão e simulação
// ---------------------------------------------------------------------------

test("a tela NUNCA grava: nenhum insert, update, delete ou upsert", () => {
  for (const escrita of [".insert(", ".update(", ".delete(", ".upsert(", ".rpc("]) {
    assert.ok(
      !TELA.includes(escrita),
      `duplicados.tsx passou a chamar ${escrita} — a tela é de revisão, não de mesclagem`,
    );
  }
});

test('"não são duplicados" continua sendo estado LOCAL da sessão', () => {
  // Persistir essa decisão exige a proposta D (coluna/tabela própria). Um botão
  // que finge salvar é pior que botão nenhum: o operador reclassificaria a base
  // inteira e perderia tudo ao recarregar.
  assert.match(TELA, /useState<Set<string>>\(new Set\(\)\)/);
  assert.match(TELA, /setDescartados/);
  // E o botão precisa DIZER que não salva.
  assert.match(TELA, /Some da lista até recarregar a página/);
});

test("a mesclagem é apresentada como simulação, com o bloqueio explicado", () => {
  assert.match(TELA, /Simulação/);
  assert.match(TELA, /RPC transacional/);
  assert.match(TELA, /proposta E/i);
});

// ---------------------------------------------------------------------------
// Desempenho: nunca N+1
// ---------------------------------------------------------------------------

test("vínculos são contados em consultas agregadas, nunca uma por linha", () => {
  // Uma consulta por grupo exibido derrubaria a tela em qualquer base real.
  assert.match(TELA, /\.in\("contato_id", idsVisiveis\)/);
  assert.match(TELA, /Promise\.all\(/);
  // E só dos contatos da PÁGINA visível, nunca da base inteira.
  assert.match(TELA, /idsVisiveis/);
  assert.match(TELA, /slice\(\(pagina - 1\) \* POR_PAGINA, pagina \* POR_PAGINA\)/);
});

test("a detecção roda sobre a base inteira, e a paginação é sobre os GRUPOS", () => {
  // Paginar no servidor esconderia grupos: a duplicata pode estar em qualquer
  // página. Buscar tudo uma vez e paginar os grupos é o único jeito correto.
  assert.match(TELA, /fetchAllRows<ContatoBruto>/);
  assert.match(TELA, /const daPagina = visiveis\.slice\(/);
});

test("a consulta de vínculos não dispara com lista vazia", () => {
  assert.match(TELA, /enabled: idsVisiveis\.length > 0/);
});

// ---------------------------------------------------------------------------
// Estados separados
// ---------------------------------------------------------------------------

test("carregando, erro e vazio são estados distintos", () => {
  // Erro de leitura exibido como "nenhum duplicado" seria uma boa notícia
  // falsa — o pior tipo de erro numa tela de higiene de base.
  assert.match(TELA, /isLoading=\{isLoading\}/);
  assert.match(TELA, /isError=\{isError\}/);
  assert.match(TELA, /A lista abaixo não reflete a base/);
  assert.match(TELA, /<EmptyState/);
  assert.match(TELA, /!isLoading && !isError &&/);
});

test("erro de leitura oferece nova tentativa", () => {
  assert.match(TELA, /onRetry=\{\(\) => refetch\(\)\}/);
});

// ---------------------------------------------------------------------------
// Acessibilidade e leitura
// ---------------------------------------------------------------------------

test("classificação nunca é comunicada só por cor", () => {
  // Cada grupo mostra o RÓTULO textual da classificação junto do tom.
  assert.match(TELA, /LABEL_CLASSIFICACAO_DUPLICADO\[g\.classificacao\]/);
});

test("o estado de expandir/recolher é anunciado para leitor de tela", () => {
  assert.match(TELA, /aria-expanded=\{aberto\}/);
});

test("a tabela de comparação rola sozinha em tela estreita", () => {
  // Sem isto, a página inteira rola na horizontal — a comparação lado a lado é
  // larga por natureza.
  assert.match(TELA, /overflow-x-auto/);
});

test("oportunidades aparecem como zero honesto, não como número inventado", () => {
  // Não há vínculo direto oportunidade↔contato no schema atual.
  assert.match(TELA, /não tem vínculo direto com contato no schema atual/);
});
