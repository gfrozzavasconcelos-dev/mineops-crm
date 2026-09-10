// ---------------------------------------------------------------------------
// Garante que "LinkedIn Profile Extension/linkedin-utils.js" NUNCA fique
// defasado em relação à fonte única real do classificador de área
// (constants.ts/areaClassifier.ts) — mesmo padrão de statusSync.test.ts. Também confirma
// que a função de sugestão da extensão (sugerirAreaPorCargo), executada num
// sandbox node:vm sem navegador, produz o MESMO resultado que o classificador
// real do CRM para os mesmos cargos — "a extensão calcula a área pelo fluxo
// central", não um classificador paralelo diferente (achado da auditoria).
//
// Rodar: npx tsx --test src/lib/crm/areaSync.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import {
  lerFonteDeArea,
  gerarBlocoLinkedinUtils,
  substituirBlocoGerado,
  gerarJson,
  MARCADOR_INICIO,
  MARCADOR_FIM,
} from "../../../scripts/areaSync";
import { AREAS } from "./constants";
import { inferirAreaPorCargo } from "./areaClassifier";
import { formatarComoArtefato } from "../../../scripts/escreverFormatado";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(__dirname, "../../..");
const caminhoLinkedinUtils = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");
const linkedinUtilsSource = readFileSync(
  path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js"),
  "utf8",
);

function extrairBlocoAtual(conteudo: string): string {
  const inicio = conteudo.indexOf(MARCADOR_INICIO);
  const fim = conteudo.indexOf(MARCADOR_FIM);
  assert.ok(
    inicio !== -1 && fim !== -1,
    "marcadores AREA_CONTATO:GENERATED não encontrados em linkedin-utils.js",
  );
  return conteudo.slice(inicio, fim + MARCADOR_FIM.length);
}

// Comparação contra o ARTEFATO FINAL, não contra a saída crua do gerador
// (auditoria técnica, 2026-09-10): desde que `sync:extension-*` passou a gravar
// já formatado pelo Prettier (`escreverFormatado`, corrige o ping-pong
// gerador↔formatador que mantinha `npm run lint` vermelho), o texto no disco é a
// saída do gerador DEPOIS do Prettier. Comparar com a saída crua passaria a
// falhar só por formatação. Comparar contra o mesmo pipeline do sync é mais
// forte que a versão anterior: pega artefato defasado E edição manual, sem
// depender de estilo.
test("linkedin-utils.js: o bloco de área gerado é EXATAMENTE o que a fonte real (constants.ts/areaClassifier.ts) produziria agora — nunca fica defasado", async () => {
  const fonte = lerFonteDeArea();
  extrairBlocoAtual(linkedinUtilsSource); // valida que os marcadores existem
  const esperado = await formatarComoArtefato(
    caminhoLinkedinUtils,
    substituirBlocoGerado(linkedinUtilsSource, gerarBlocoLinkedinUtils(fonte)),
  );
  assert.equal(
    linkedinUtilsSource,
    esperado,
    "o bloco de área em linkedin-utils.js está desatualizado — rode: npm run sync:extension-area",
  );
});

test("shared/area-contato.json existe e é exatamente o que a fonte real produziria agora", async () => {
  const fonte = lerFonteDeArea();
  const caminhoJson = path.join(raiz, "shared", "area-contato.json");
  const jsonEsperado = await formatarComoArtefato(caminhoJson, gerarJson(fonte));
  const jsonAtual = readFileSync(caminhoJson, "utf8");
  assert.equal(
    jsonAtual,
    jsonEsperado,
    "shared/area-contato.json desatualizado — rode: npm run sync:extension-area",
  );
});

test("nenhuma área oficial do CRM fica ausente da extensão gerada — as 7 áreas (6 reais + Outro) aparecem todas", () => {
  const fonte = lerFonteDeArea();
  assert.deepEqual([...fonte.areasOficiais], [...AREAS]);
});

// -----------------------------------------------------------------------
// 25. Extensão calcula a área pelo fluxo central — mesmo resultado que
// inferirAreaPorCargo (CRM) para os mesmos cargos, rodando o JS REAL da
// extensão num sandbox (sem navegador, sem chrome.*), nunca uma reimplementação
// paralela só para o teste.
// -----------------------------------------------------------------------
function carregarSugerirAreaPorCargoDaExtensao(): (cargo: string) => string {
  const sandbox: Record<string, unknown> = {};
  vm.createContext(sandbox);
  // linkedin-utils.js é script clássico (sem import/export) — roda direto no
  // sandbox; expõe sugerirAreaPorCargo/AREA_TERMOS/AREAS_OFICIAIS como globais.
  vm.runInContext(linkedinUtilsSource, sandbox, { filename: "linkedin-utils.js" });
  const fn = sandbox.sugerirAreaPorCargo as ((cargo: string) => string) | undefined;
  assert.ok(typeof fn === "function", "sugerirAreaPorCargo não encontrada em linkedin-utils.js");
  return fn;
}

test("25. sugerirAreaPorCargo (extensão) bate com inferirAreaPorCargo (CRM) para cargos PT/ES/EN reais", () => {
  const sugerirAreaPorCargo = carregarSugerirAreaPorCargoDaExtensao();
  const cargos = [
    "Gerente de Projetos",
    "Gerente de Proyectos",
    "Project Manager",
    "Project Engineer",
    "Gerente de Operaciones",
    "Operations Manager",
    "Superintendent of Mine Operations",
    "Gerente de Planificación",
    "Strategic Planning Manager",
    "Ingeniero de Procesos",
    "Process Engineer",
    "Continuous Improvement Manager",
    "Operational Excellence Manager",
    "Digital Transformation Manager",
    "Automation Manager",
    "Assistente Administrativo Júnior",
  ];
  for (const cargo of cargos) {
    assert.equal(
      sugerirAreaPorCargo(cargo),
      inferirAreaPorCargo(cargo),
      `divergência para cargo "${cargo}"`,
    );
  }
});

test("25b. sugerirAreaPorCargo (extensão) nunca inventa área para cargo vazio/sem indício", () => {
  const sugerirAreaPorCargo = carregarSugerirAreaPorCargoDaExtensao();
  assert.equal(sugerirAreaPorCargo(""), "Outro");
  assert.equal(sugerirAreaPorCargo("Assistente Administrativo Júnior"), "Outro");
});
