// ---------------------------------------------------------------------------
// Matriz de testes do normalizador canônico de LinkedIn (Seção 23 do pedido
// de reconstrução da detecção de contatos) — todo caso "equivalente" deve
// produzir a MESMA chaveComparacao. Espelhado (vetores iguais) em
// "LinkedIn Profile Extension/linkedin-utils.test.mjs" — as duas
// implementações (TS e o mirror JS) precisam concordar bit a bit.
//
// Rodar: npx tsx --test src/lib/crm/linkedinIdentity.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizarUrlLinkedin,
  safeDecodeURIComponent,
  calcularChaveComparacaoSlug,
  extrairAncoraAsciiSlug,
} from "./linkedinIdentity";

const CHAVE_ESPERADA = "adilsonjunior5941b2231";

// Todas as variações abaixo são o MESMO perfil real que motivou esta tarefa —
// devem produzir exatamente a mesma chaveComparacao.
const VARIACOES_MESMO_PERFIL = [
  "https://www.linkedin.com/in/adilson-júnior-5941b2231/", // URL canônica, decodificada, com barra final
  "https://www.linkedin.com/in/adilson-júnior-5941b2231", // sem barra final
  "http://www.linkedin.com/in/adilson-júnior-5941b2231/", // http
  "www.linkedin.com/in/adilson-júnior-5941b2231", // sem protocolo
  "linkedin.com/in/adilson-júnior-5941b2231", // sem protocolo nem www
  "https://br.linkedin.com/in/adilson-júnior-5941b2231/", // subdomínio regional
  "https://www.linkedin.com/in/adilson-júnior-5941b2231/?trk=nav_x", // query string
  "https://www.linkedin.com/in/adilson-júnior-5941b2231/#experience", // fragmento
  "https://www.linkedin.com/in/adilson-j%C3%BAnior-5941b2231", // acento percent-encoded (encoding simples)
  "https://www.linkedin.com/in/adilson-j%2525C3%2525BAnior-5941b2231", // encoding duplicado
  "https://www.linkedin.com/in/ADILSON-JÚNIOR-5941B2231/", // caixa alta
  "  https://www.linkedin.com/in/adilson-júnior-5941b2231/  ", // espaços nas bordas
  "https://www.linkedin.com//in//adilson-júnior-5941b2231/", // barra dupla
  "adilson-júnior-5941b2231", // slug isolado, com acento
];

test("todas as variações equivalentes do mesmo perfil produzem a MESMA chaveComparacao (achado real do bug)", () => {
  for (const url of VARIACOES_MESMO_PERFIL) {
    const r = normalizarUrlLinkedin(url);
    assert.equal(r.valido, true, `deveria ser válido: ${JSON.stringify(url)}`);
    assert.equal(r.chaveComparacao, CHAVE_ESPERADA, `variação: ${JSON.stringify(url)}`);
  }
  // A variante SEM acento na origem (dado real diferente, não só formatação)
  // também produz a mesma chave agressiva — é o objetivo da chave: unificar
  // "com acento" e "sem acento" para fins de COMPARAÇÃO, nunca de exibição.
  assert.equal(
    normalizarUrlLinkedin("https://www.linkedin.com/in/ADILSON-JUNIOR-5941B2231/").chaveComparacao,
    CHAVE_ESPERADA,
  );
});

test("todas as variações produzem o mesmo slugCanonico (com acento, forma legível)", () => {
  for (const url of VARIACOES_MESMO_PERFIL) {
    const r = normalizarUrlLinkedin(url);
    assert.equal(r.slugCanonico, "adilson-júnior-5941b2231", `variação: ${JSON.stringify(url)}`);
    assert.equal(
      r.urlCanonica,
      "https://www.linkedin.com/in/adilson-júnior-5941b2231",
      `variação: ${JSON.stringify(url)}`,
    );
  }
});

test("slugCanonico preserva a caixa/acento tal como a fonte tinha — só chaveComparacao unifica; SEM acento na origem produz um slugCanonico SEM acento (dado diferente, não só formatação diferente)", () => {
  const semAcento = normalizarUrlLinkedin("https://www.linkedin.com/in/ADILSON-JUNIOR-5941B2231/");
  assert.equal(semAcento.slugCanonico, "adilson-junior-5941b2231");
  assert.equal(semAcento.chaveComparacao, CHAVE_ESPERADA);
});

test("hífen Unicode (en dash/em dash/minus sign) é convertido para hífen ASCII antes da extração do slug", () => {
  const comEnDash = normalizarUrlLinkedin("https://www.linkedin.com/in/joao–silva-123");
  assert.equal(comEnDash.slugCanonico, "joao-silva-123");
});

test("caracteres invisíveis (zero-width space, BOM) são removidos sem afetar o slug", () => {
  const comInvisivel = normalizarUrlLinkedin("https://www.linkedin.com/in/joao​-silva-123/");
  assert.equal(comInvisivel.valido, true);
  assert.equal(comInvisivel.slugCanonico, "joao-silva-123");
});

test("% inválido (percent-encoding malformado) nunca lança — trata como inválido ou mantém o texto", () => {
  assert.doesNotThrow(() => normalizarUrlLinkedin("https://www.linkedin.com/in/joao%zzsilva"));
  assert.doesNotThrow(() => normalizarUrlLinkedin("https://www.linkedin.com/in/joao%"));
});

test("URL de empresa/feed/jobs/busca nunca é aceita como perfil de pessoa", () => {
  const invalidas = [
    "https://www.linkedin.com/company/ec-projetos",
    "https://www.linkedin.com/feed/",
    "https://www.linkedin.com/jobs/view/123",
    "https://www.linkedin.com/search/results/people/?keywords=x",
    "https://www.linkedin.com/learning/curso",
    "https://www.linkedin.com/sales/lead/x",
  ];
  for (const url of invalidas) {
    assert.equal(normalizarUrlLinkedin(url).valido, false, url);
  }
});

test("domínio diferente de linkedin.com nunca é aceito, mesmo com path /in/<slug>", () => {
  assert.equal(normalizarUrlLinkedin("https://www.google.com/in/joao-silva").valido, false);
  assert.equal(
    normalizarUrlLinkedin("https://linkedin.com.malicioso.com/in/joao-silva").valido,
    false,
  );
});

test("URL vazia, apenas espaços, null ou undefined -> inválido, nunca lança", () => {
  for (const v of ["", "   ", null, undefined]) {
    const r = normalizarUrlLinkedin(v);
    assert.equal(r.valido, false);
    assert.equal(r.slugCanonico, null);
    assert.equal(r.chaveComparacao, null);
  }
});

test("URL mobile (m.linkedin.com) e internacional (fr.linkedin.com) são aceitas como subdomínio linkedin.com", () => {
  assert.equal(normalizarUrlLinkedin("https://m.linkedin.com/in/joao-silva").valido, true);
  assert.equal(normalizarUrlLinkedin("https://fr.linkedin.com/in/joao-silva").valido, true);
});

test("safeDecodeURIComponent: decodifica repetidamente até estabilizar (encoding duplicado)", () => {
  assert.equal(safeDecodeURIComponent("%25C3%25BA"), "ú");
  assert.equal(safeDecodeURIComponent("sem encoding nenhum"), "sem encoding nenhum");
});

test("safeDecodeURIComponent: nunca lança em % inválido — devolve o valor como estava", () => {
  assert.doesNotThrow(() => safeDecodeURIComponent("100% garantido"));
  assert.equal(safeDecodeURIComponent("100% garantido"), "100% garantido");
});

test("safeDecodeURIComponent: respeita o teto de iterações (nunca entra em loop infinito)", () => {
  assert.doesNotThrow(() => safeDecodeURIComponent("%25".repeat(20), 5));
});

test("calcularChaveComparacaoSlug: remove acento, hífen, pontuação — só letras/números minúsculos", () => {
  assert.equal(calcularChaveComparacaoSlug("adilson-júnior-5941b2231"), "adilsonjunior5941b2231");
  assert.equal(calcularChaveComparacaoSlug("joao.silva_123"), "joaosilva123");
});

test("extrairAncoraAsciiSlug: escolhe o maior trecho ASCII do slug, ignorando os caracteres acentuados", () => {
  assert.equal(extrairAncoraAsciiSlug("adilson-júnior-5941b2231"), "nior-5941b2231");
  assert.equal(
    extrairAncoraAsciiSlug("joao-silva-123"),
    "joao-silva-123",
    "slug já 100% ASCII devolve ele mesmo",
  );
});

test("extrairAncoraAsciiSlug: retorna null quando não há trecho ASCII de tamanho mínimo útil", () => {
  assert.equal(extrairAncoraAsciiSlug("áéí", 4), null);
});

test("correcoes reporta o que foi ajustado — nunca vazio quando a entrada não era já a forma canônica", () => {
  const r = normalizarUrlLinkedin("https://www.linkedin.com/in/adilson-j%C3%BAnior-5941b2231");
  assert.ok(r.correcoes.length > 0);
  const jaCanonica = normalizarUrlLinkedin("https://www.linkedin.com/in/joao-silva");
  assert.deepEqual(jaCanonica.correcoes, []);
});
