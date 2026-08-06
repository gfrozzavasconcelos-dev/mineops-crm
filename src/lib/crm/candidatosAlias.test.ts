// ---------------------------------------------------------------------------
// Testes dos candidatos a alias — ver candidatosAlias.ts.
//
// A regra que o módulo inteiro existe para proteger: CANDIDATO NÃO É ALIAS.
// Candidato é suspeita calculada; alias é afirmação humana. Se os dois se
// confundirem, a importação passa a vincular empresa por semelhança de nome —
// exatamente o que vinculoEmpresa.ts foi escrito para evitar.
//
// Rodar: npx tsx --test src/lib/crm/candidatosAlias.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  levantarCandidatosAlias,
  simularAliasConfirmado,
  resumirCandidatos,
  LABEL_ORIGEM_CANDIDATO,
  LABEL_RECOMENDACAO,
  type EmpresaCadastrada,
} from "./candidatosAlias";
import { ALIASES_EMPRESA_CONFIRMADOS } from "./identidadeEmpresa";

const e = (o: Partial<EmpresaCadastrada> & { id: string; nome: string }): EmpresaCadastrada => o;

// ---------------------------------------------------------------------------
// A separação que não pode cair
// ---------------------------------------------------------------------------

test("nenhum candidato é marcado como confirmado por humano", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "CBMM", website: "cbmm.com" }),
    e({ id: "2", nome: "Companhia Brasileira de Metalurgia e Mineração", website: "cbmm.com" }),
  ]);
  assert.ok(c.length > 0);
  for (const cand of c) {
    assert.equal(cand.confirmadoPorHumano, false);
  }
});

test("levantar candidatos NÃO altera ALIASES_EMPRESA_CONFIRMADOS", () => {
  const antes = JSON.stringify(ALIASES_EMPRESA_CONFIRMADOS);
  levantarCandidatosAlias([
    e({ id: "1", nome: "CBMM", website: "cbmm.com" }),
    e({ id: "2", nome: "Companhia Brasileira de Metalurgia", website: "cbmm.com" }),
  ]);
  assert.equal(JSON.stringify(ALIASES_EMPRESA_CONFIRMADOS), antes);
  assert.deepEqual(ALIASES_EMPRESA_CONFIRMADOS, {}, "a lista confirmada continua vazia");
});

test("a simulação nunca produz autor nem data — ninguém confirmou", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Alfa S.A.", website: "alfa.com" }),
    e({ id: "2", nome: "Alfa Engenharia", website: "alfa.com" }),
  ])[0];
  const s = simularAliasConfirmado(c);
  assert.equal(s.confirmadoPor, null);
  assert.equal(s.confirmadoEm, null);
  assert.match(s.efeito, /passaria a vincular/);
});

test("alias JÁ confirmado não vira candidato", () => {
  // Não há nada a propor sobre o que já é fato. Como a lista está vazia hoje,
  // este teste também documenta o comportamento quando ela deixar de estar.
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Alfa", website: "alfa.com" }),
    e({ id: "2", nome: "Alfa S.A.", website: "alfa.com" }),
  ]);
  for (const cand of c) {
    assert.equal(ALIASES_EMPRESA_CONFIRMADOS[cand.aliasChave], undefined);
  }
});

// ---------------------------------------------------------------------------
// Recomendação: só evidência independente do nome autoriza "confirmar"
// ---------------------------------------------------------------------------

test("domínio igual recomenda CONFIRMAR", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "CBMM", website: "cbmm.com" }),
    e({ id: "2", nome: "Companhia Brasileira de Metalurgia e Mineração", website: "cbmm.com" }),
  ]);
  assert.equal(c[0].recomendacao, "confirmar");
  assert.equal(c[0].origem, "dominio_compativel");
});

test("sigla sem domínio recomenda REVISAR, nunca confirmar", () => {
  // Semelhança de nome é circular: o alias existe para casar nomes diferentes,
  // então usar o nome como prova não acrescenta informação.
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "CBMM" }),
    e({ id: "2", nome: "Companhia Brasileira de Metalurgia e Mineração" }),
  ]);
  assert.equal(c.length, 1);
  assert.equal(c[0].origem, "sigla_extenso");
  assert.equal(c[0].recomendacao, "revisar");
});

test("variação de sufixo societário recomenda REVISAR", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Beta Ltda" }),
    e({ id: "2", nome: "Beta" }),
  ]);
  assert.equal(c[0].origem, "variacao_juridica");
  assert.equal(c[0].recomendacao, "revisar");
});

test("variação ortográfica recomenda REVISAR", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Norac Foods" }),
    e({ id: "2", nome: "Norac Food" }),
  ]);
  assert.equal(c[0].origem, "variacao_ortografica");
  assert.equal(c[0].recomendacao, "revisar");
});

test("conflito de domínio recomenda REJEITAR", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Alfa Ltda", website: "alfa-a.com" }),
    e({ id: "2", nome: "Alfa", website: "alfa-b.com" }),
  ]);
  assert.equal(c[0].recomendacao, "rejeitar");
  assert.match(c[0].conflitos.join(" "), /domínios diferentes/);
  assert.ok(c[0].confianca <= 0.5, "conflito precisa derrubar a confiança");
});

// ---------------------------------------------------------------------------
// Direção do alias
// ---------------------------------------------------------------------------

test("a sigla vira alias do nome por extenso, não o contrário", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "CBMM" }),
    e({ id: "2", nome: "Companhia Brasileira de Metalurgia e Mineração" }),
  ])[0];
  assert.equal(c.empresaId, "2", "o extenso é o cadastro canônico");
  assert.equal(c.nomeRecebido, "CBMM");
  assert.equal(c.aliasChave, "cbmm");
});

test("quem tem evidência externa é o canônico, mesmo com nome mais curto", () => {
  // Os dois nomes precisam ter um sinal em comum para o par existir (aqui,
  // mesma chave ignorando o sufixo societário). Entre eles, o cadastro com
  // domínio é o canônico — mesmo sendo o nome mais curto.
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Alfa Engenharia", website: "alfa.com" }),
    e({ id: "2", nome: "Alfa Engenharia Ltda" }),
  ])[0];
  assert.ok(c, "par com mesma chave de comparação deveria gerar candidato");
  assert.equal(c.empresaId, "1", "evidência externa vence tamanho do nome");
  assert.equal(c.nomeRecebido, "Alfa Engenharia Ltda");
});

test("sem NENHUM sinal em comum, não há candidato — nem com nome contido", () => {
  // "Alfa" e "Alfa Engenharia e Consultoria" sem domínio comum é o caso
  // matriz/unidade: virar alias fundiria dois cadastros legítimos.
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Alfa", website: "alfa.com" }),
    e({ id: "2", nome: "Alfa Engenharia e Consultoria Ltda" }),
  ]);
  assert.equal(c.length, 0);
});

// ---------------------------------------------------------------------------
// Nada demais vira candidato
// ---------------------------------------------------------------------------

test("nome idêntico NÃO é candidato a alias — é duplicata", () => {
  // Um alias de um nome para ele mesmo não serve para nada; quem trata isso é
  // duplicadosEmpresas.
  const c = levantarCandidatosAlias([e({ id: "1", nome: "Vale" }), e({ id: "2", nome: "vale" })]);
  assert.equal(c.length, 0);
});

test("empresas sem relação não geram candidato", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Vale", website: "vale.com" }),
    e({ id: "2", nome: "Klabin", website: "klabin.com.br" }),
  ]);
  assert.equal(c.length, 0);
});

test("base vazia ou de uma empresa não quebra", () => {
  assert.equal(levantarCandidatosAlias([]).length, 0);
  assert.equal(levantarCandidatosAlias([e({ id: "1", nome: "Vale" })]).length, 0);
});

test("domínio genérico não gera candidato", () => {
  // Duas empresas com "gmail.com" no site não têm relação nenhuma.
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "Alfa", website: "https://gmail.com" }),
    e({ id: "2", nome: "Zeta", website: "https://gmail.com" }),
  ]);
  assert.equal(c.length, 0);
});

// ---------------------------------------------------------------------------
// Resumo e rótulos
// ---------------------------------------------------------------------------

test("o resumo conta por recomendação e por origem", () => {
  const c = levantarCandidatosAlias([
    e({ id: "1", nome: "CBMM", website: "cbmm.com" }),
    e({ id: "2", nome: "Companhia Brasileira de Metalurgia e Mineração", website: "cbmm.com" }),
    e({ id: "3", nome: "Beta Ltda" }),
    e({ id: "4", nome: "Beta" }),
  ]);
  const r = resumirCandidatos(c);
  assert.equal(r.total, c.length);
  assert.ok(r.porRecomendacao.confirmar >= 1);
  assert.ok(r.porRecomendacao.revisar >= 1);
});

test("toda origem e toda recomendação têm rótulo legível", () => {
  for (const k of [
    "sigla_extenso",
    "variacao_juridica",
    "variacao_ortografica",
    "dominio_compativel",
    "linkedin_compatível",
  ] as const) {
    assert.ok(LABEL_ORIGEM_CANDIDATO[k]);
  }
  for (const k of ["confirmar", "revisar", "rejeitar"] as const) {
    assert.ok(LABEL_RECOMENDACAO[k]);
  }
});

test("a origem 'decisão manual' NÃO existe — não há histórico para sustentá-la", () => {
  // Nenhuma tabela registra as escolhas feitas no preview da importação.
  // Produzir essa origem seria inventar evidência humana onde houve cálculo.
  assert.equal(
    Object.keys(LABEL_ORIGEM_CANDIDATO).some((k) => k.includes("manual")),
    false,
  );
});

test("nenhuma função muta a entrada", () => {
  const entrada = [
    e({ id: "1", nome: "CBMM", website: "cbmm.com" }),
    e({ id: "2", nome: "Companhia Brasileira de Metalurgia", website: "cbmm.com" }),
  ];
  const copia = JSON.parse(JSON.stringify(entrada));
  const c = levantarCandidatosAlias(entrada);
  if (c.length) simularAliasConfirmado(c[0]);
  assert.deepEqual(JSON.parse(JSON.stringify(entrada)), copia);
});
