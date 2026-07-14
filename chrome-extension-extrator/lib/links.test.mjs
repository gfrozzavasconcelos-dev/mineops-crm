import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extrairSlugEmpresa,
  montarUrlPessoas,
  normalizarParaPessoas,
  dividirCandidatosDeLinks,
  processarListaDeEmpresas,
} from "./links.js";

test("normaliza link de empresa (página principal) para a aba Pessoas", () => {
  assert.equal(
    normalizarParaPessoas("https://www.linkedin.com/company/acme-corp"),
    "https://www.linkedin.com/company/acme-corp/people/",
  );
});

test("aceita /people/ e mantém o mesmo slug", () => {
  assert.equal(
    normalizarParaPessoas("https://www.linkedin.com/company/acme-corp/people/"),
    "https://www.linkedin.com/company/acme-corp/people/",
  );
});

test("aceita /about/ e outras subpáginas da mesma empresa", () => {
  assert.equal(
    normalizarParaPessoas("https://www.linkedin.com/company/acme-corp/about/"),
    "https://www.linkedin.com/company/acme-corp/people/",
  );
  assert.equal(
    normalizarParaPessoas("https://www.linkedin.com/company/acme-corp/jobs/"),
    null,
    "jobs/ da empresa é rejeitado — caminho de vagas, não de empresa",
  );
});

test("remove query string e mantém só o slug", () => {
  assert.equal(
    normalizarParaPessoas("https://www.linkedin.com/company/acme-corp/people/?keywords=ops"),
    "https://www.linkedin.com/company/acme-corp/people/",
  );
});

test("aceita link sem https e sem www", () => {
  assert.equal(
    normalizarParaPessoas("linkedin.com/company/acme-corp"),
    "https://www.linkedin.com/company/acme-corp/people/",
  );
});

test("rejeita perfil pessoal /in/", () => {
  assert.equal(extrairSlugEmpresa("https://www.linkedin.com/in/joao-silva"), null);
});

test("rejeita jobs, posts, groups e feed", () => {
  assert.equal(extrairSlugEmpresa("https://www.linkedin.com/jobs/view/12345"), null);
  assert.equal(extrairSlugEmpresa("https://www.linkedin.com/posts/joao-silva_abc"), null);
  assert.equal(extrairSlugEmpresa("https://www.linkedin.com/groups/12345"), null);
  assert.equal(extrairSlugEmpresa("https://www.linkedin.com/feed/"), null);
});

test("rejeita domínio externo", () => {
  assert.equal(extrairSlugEmpresa("https://www.notlinkedin.com/company/acme-corp"), null);
  assert.equal(extrairSlugEmpresa("https://example.com/company/acme-corp"), null);
});

test("rejeita slug vazio", () => {
  assert.equal(extrairSlugEmpresa("https://www.linkedin.com/company/"), null);
  assert.equal(extrairSlugEmpresa("https://www.linkedin.com/company"), null);
});

test("rejeita entrada vazia, não-string ou sem linkedin.com", () => {
  assert.equal(extrairSlugEmpresa(""), null);
  assert.equal(extrairSlugEmpresa(null), null);
  assert.equal(extrairSlugEmpresa(undefined), null);
  assert.equal(extrairSlugEmpresa("empresa qualquer sem link"), null);
});

test("dividirCandidatosDeLinks: um link por linha", () => {
  const entrada = "https://linkedin.com/company/a\nhttps://linkedin.com/company/b";
  assert.deepEqual(dividirCandidatosDeLinks(entrada), [
    "https://linkedin.com/company/a",
    "https://linkedin.com/company/b",
  ]);
});

test("dividirCandidatosDeLinks: separados por vírgula ou ponto e vírgula, com espaços", () => {
  const entrada =
    "https://linkedin.com/company/a, https://linkedin.com/company/b; https://linkedin.com/company/c";
  assert.deepEqual(dividirCandidatosDeLinks(entrada), [
    "https://linkedin.com/company/a",
    "https://linkedin.com/company/b",
    "https://linkedin.com/company/c",
  ]);
});

test("processarListaDeEmpresas: deduplica pelo slug preservando a primeira ordem informada", () => {
  const entrada = [
    "https://www.linkedin.com/company/acme-corp/people/",
    "https://www.linkedin.com/company/beta-ltda/about/",
    "https://linkedin.com/company/acme-corp", // duplicata do 1º, formato diferente
  ].join("\n");
  const resultado = processarListaDeEmpresas(entrada);
  assert.deepEqual(
    resultado.validas.map((v) => v.slug),
    ["acme-corp", "beta-ltda"],
  );
  assert.equal(resultado.duplicadasRemovidas.length, 1);
  assert.equal(resultado.totalAProcessar, 2);
});

test("processarListaDeEmpresas: separa válidas de inválidas sem lançar", () => {
  const entrada = [
    "https://www.linkedin.com/company/acme-corp/",
    "https://www.linkedin.com/in/pessoa-qualquer",
    "https://www.linkedin.com/jobs/view/999",
    "não é um link",
  ].join("\n");
  const resultado = processarListaDeEmpresas(entrada);
  assert.equal(resultado.validas.length, 1);
  assert.equal(resultado.invalidas.length, 3);
  assert.equal(resultado.recebidas.length, 4);
});

test("processarListaDeEmpresas: entrada vazia devolve tudo zerado, nunca lança", () => {
  const resultado = processarListaDeEmpresas("");
  assert.deepEqual(resultado.validas, []);
  assert.deepEqual(resultado.invalidas, []);
  assert.equal(resultado.totalAProcessar, 0);
});

test("montarUrlPessoas monta a URL canônica a partir de um slug já validado", () => {
  assert.equal(montarUrlPessoas("acme-corp"), "https://www.linkedin.com/company/acme-corp/people/");
});
