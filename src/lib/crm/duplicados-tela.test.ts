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

const comp = (...p: string[]) =>
  fs.readFileSync(path.join(process.cwd(), "src", "components", "duplicados", ...p), "utf8");

/** Shell da rota — só monta as abas. */
const ROTA = fs.readFileSync(path.join(process.cwd(), "src", "routes", "duplicados.tsx"), "utf8");
/** Revisão de contatos (era o corpo da rota antes das abas). */
const TELA = comp("DuplicadosContatosView.tsx");
/** Revisão de empresas. */
const EMPRESAS = comp("DuplicadosEmpresasView.tsx");
/** As duas juntas, para as garantias que valem para ambas. */
const TODAS = [
  ["rota", ROTA],
  ["contatos", TELA],
  ["empresas", EMPRESAS],
] as const;

// ---------------------------------------------------------------------------
// Só revisão e simulação
// ---------------------------------------------------------------------------

test("NENHUMA das telas grava: sem insert, update, delete, upsert ou rpc", () => {
  // Vale para as três abas e para o shell. O risco e o mesmo em qualquer uma:
  // alguem liga uma mutation "so para testar" e a tela passa a apagar cadastro.
  for (const [nome, fonte] of TODAS) {
    for (const escrita of [".insert(", ".update(", ".delete(", ".upsert(", ".rpc("]) {
      assert.ok(
        !fonte.includes(escrita),
        `${nome} passou a chamar ${escrita} — estas telas são de revisão, não de mesclagem`,
      );
    }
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

// ---------------------------------------------------------------------------
// EMPRESAS — régua separada, mesmas garantias
// ---------------------------------------------------------------------------

test("empresas usam a régua PRÓPRIA, nunca a de contatos", () => {
  // Empresa colide de formas que pessoa não colide (sigla vs. extenso, matriz
  // vs. filial). Reusar a régua de contato aqui fundiria cadastros legítimos.
  assert.match(EMPRESAS, /from "@\/lib\/crm\/duplicadosEmpresas"/);
  assert.ok(
    !/from "@\/lib\/crm\/duplicados"/.test(EMPRESAS),
    "a aba de empresas passou a usar a régua de contatos",
  );
});

test("empresas: vínculos contados em consultas agregadas, nunca uma por linha", () => {
  assert.match(EMPRESAS, /\.in\("empresa_id", idsVisiveis\)/);
  assert.match(EMPRESAS, /Promise\.all\(/);
  assert.match(EMPRESAS, /enabled: idsVisiveis\.length > 0/);
});

test("empresas: detecção sobre a base inteira, paginação sobre os GRUPOS", () => {
  // A consulta vive no hook compartilhado (ver teste abaixo); aqui basta que a
  // tela consuma esse hook e pagine sobre os grupos.
  assert.match(EMPRESAS, /useEmpresasParaRevisao\(\)/);
  assert.match(EMPRESAS, /const daPagina = visiveis\.slice\(/);
});

test("empresas usa o hook compartilhado de leitura (useEmpresasParaRevisao), nunca sua própria consulta", () => {
  // Achado da validação em navegador (2026-08-08, quando ainda existia uma
  // segunda aba consumindo a mesma tabela): duas consultas paralelas para o
  // mesmo dado rebaixavam a tela sem ganho nenhum. O hook central sobrevive
  // mesmo com a aba "Candidatos a alias" removida (2026-08-22) — outras telas
  // (indicadores-comerciais.tsx) também o consomem.
  const hook = fs.readFileSync(
    path.join(process.cwd(), "src", "hooks", "useEmpresasParaRevisao.ts"),
    "utf8",
  );
  assert.match(hook, /fetchAllRows<EmpresaDuplicavel>/);
  assert.match(hook, /queryKey: \["duplicados", "empresas-revisao"\]/);
  assert.match(EMPRESAS, /useEmpresasParaRevisao\(\)/);
  assert.ok(
    !/fetchAllRows\(/.test(EMPRESAS) && !/fetchAllRows</.test(EMPRESAS),
    "empresas voltou a buscar empresas por conta própria",
  );
});

test("empresas: 'não são duplicadas' continua LOCAL e o botão diz isso", () => {
  assert.match(EMPRESAS, /useState<Set<string>>\(new Set\(\)\)/);
  assert.match(EMPRESAS, /Some da lista até recarregar a página/);
});

test("empresas: a mesclagem é rotulada como simulação, com o bloqueio explicado", () => {
  assert.match(EMPRESAS, /Simulação/);
  assert.match(EMPRESAS, /RPC transacional/);
  assert.match(EMPRESAS, /proposta E/i);
});

test("empresas: carregando, erro e vazio são estados distintos", () => {
  assert.match(EMPRESAS, /isLoading=\{isLoading\}/);
  assert.match(EMPRESAS, /isError=\{isError\}/);
  assert.match(EMPRESAS, /A lista abaixo não reflete a base/);
  assert.match(EMPRESAS, /<EmptyState/);
});

test("empresas: classificação nunca comunicada só por cor, e comparar é anunciado", () => {
  assert.match(EMPRESAS, /LABEL_CLASSIFICACAO_EMPRESA\[g\.classificacao\]/);
  assert.match(EMPRESAS, /aria-expanded=\{aberto\}/);
  assert.match(EMPRESAS, /overflow-x-auto/);
});

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

test("a rota separa contatos e empresas em abas distintas ('Candidatos a alias' removida em 2026-08-22)", () => {
  // [^>]* tolera atributos entre TabsTrigger e value (ex.: `variant="segmented"`,
  // adicionado na refatoração de hierarquia visual de 2026-09-04) — o que
  // importa é que o VALUE exista, não a ordem/presença de outros atributos.
  assert.match(ROTA, /TabsTrigger[^>]*value="contatos"/);
  assert.match(ROTA, /TabsTrigger[^>]*value="empresas"/);
  assert.ok(
    !/TabsTrigger[^>]*value="aliases"/.test(ROTA),
    "a aba de aliases deveria ter sido removida",
  );
});

test("cada aba monta só quando selecionada", () => {
  // As duas leem a base inteira; montar as duas de uma vez dobraria o custo
  // de abrir a tela sem necessidade.
  assert.match(
    ROTA,
    /aba === "contatos" && <DuplicadosContatosView nivelFiltro={search\.nivel} \/>/,
  );
  assert.match(
    ROTA,
    /aba === "empresas" && <DuplicadosEmpresasView nivelFiltro={search\.nivel} \/>/,
  );
});
