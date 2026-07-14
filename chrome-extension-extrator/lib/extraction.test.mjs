// Testes de caracterização da heurística ATUAL de extração (nome/cargo/link),
// escritos a partir do comportamento real de runExtraction() antes da
// refatoração (ver .local-backups/chrome-extension-extrator-pre-refactor/) —
// garantem que a extração continua idêntica após a separação em módulos.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ehLinhaLixo,
  parseCardDeLinhas,
  linhasDeTexto,
  limparLinkPerfil,
  extrairPerfisDeCards,
} from "./extraction.js";

test("extrai nome (1ª linha) e cargo (1ª linha útil após o nome)", () => {
  const linhas = ["Fulano de Tal", "Gerente de Operações", "Empresa X", "500+ conexões"];
  assert.deepEqual(parseCardDeLinhas(linhas), {
    nome: "Fulano de Tal",
    cargo: "Gerente de Operações",
  });
});

test("extrai LinkedIn e remove query string", () => {
  assert.equal(
    limparLinkPerfil("https://www.linkedin.com/in/fulano-de-tal?miniProfileUrn=abc"),
    "https://www.linkedin.com/in/fulano-de-tal",
  );
});

test("ignora links inválidos (miniProfile, /in/undefined, sem /in/)", () => {
  assert.equal(limparLinkPerfil("https://www.linkedin.com/miniProfile/abc"), null);
  assert.equal(limparLinkPerfil("https://www.linkedin.com/in/undefined"), null);
  assert.equal(limparLinkPerfil("https://www.linkedin.com/company/acme"), null);
  assert.equal(limparLinkPerfil(""), null);
  assert.equal(limparLinkPerfil(null), null);
});

test("filtro de lixo: badge de grau de conexão (· 2º/3º grau)", () => {
  assert.equal(ehLinhaLixo("· 2º grau", "Fulano"), true);
  assert.equal(ehLinhaLixo("· 3º grau", "Fulano"), true);
});

test("filtro de lixo: botões de ação e contadores", () => {
  for (const l of [
    "Conectar",
    "Connect",
    "Seguir",
    "Follow",
    "Mensagem",
    "Message",
    "Enviar mensagem",
    "Pendente",
  ]) {
    assert.equal(ehLinhaLixo(l, "Fulano"), true, `"${l}" deveria ser lixo`);
  }
  assert.equal(ehLinhaLixo("42 conexões em comum", "Fulano"), true);
  assert.equal(ehLinhaLixo("500+ seguidores", "Fulano"), true);
  assert.equal(ehLinhaLixo("Está buscando emprego", "Fulano"), true);
  assert.equal(ehLinhaLixo("Fornece serviços de consultoria", "Fulano"), true);
});

test("filtro de lixo: a própria linha do nome repetida", () => {
  assert.equal(ehLinhaLixo("Fulano de Tal", "Fulano de Tal"), true);
  assert.equal(
    ehLinhaLixo("fulano de tal", "Fulano de Tal"),
    true,
    "comparação sem diferenciar caixa",
  );
});

test("cargo cai para '—' quando não há linha útil após o nome", () => {
  const linhas = ["Fulano de Tal", "· 2º grau", "Conectar"];
  assert.deepEqual(parseCardDeLinhas(linhas), { nome: "Fulano de Tal", cargo: "—" });
});

test("nome cai para '—' quando não há nenhuma linha", () => {
  assert.deepEqual(parseCardDeLinhas([]), { nome: "—", cargo: "—" });
});

test("linhasDeTexto separa por linha, remove vazias e aplica trim", () => {
  assert.deepEqual(linhasDeTexto("  Fulano de Tal  \n\nGerente\n  "), ["Fulano de Tal", "Gerente"]);
});

test("linhasDeTexto nunca lança com entrada ausente", () => {
  assert.deepEqual(linhasDeTexto(null), []);
  assert.deepEqual(linhasDeTexto(undefined), []);
});

test("extrairPerfisDeCards: card completo vira {nome, cargo, link}", () => {
  const cards = [
    {
      href: "https://www.linkedin.com/in/fulano?x=1",
      innerText: "Fulano de Tal\nGerente de Operações\n500+ conexões",
    },
  ];
  assert.deepEqual(extrairPerfisDeCards(cards), [
    {
      nome: "Fulano de Tal",
      cargo: "Gerente de Operações",
      link: "https://www.linkedin.com/in/fulano",
    },
  ]);
});

test("extrairPerfisDeCards: NUNCA descarta um link válido, mesmo sem texto de card interpretável (paridade com a Etapa 4 original)", () => {
  const cards = [{ href: "https://www.linkedin.com/in/sem-texto", innerText: "" }];
  assert.deepEqual(extrairPerfisDeCards(cards), [
    { nome: "—", cargo: "—", link: "https://www.linkedin.com/in/sem-texto" },
  ]);
});

test("extrairPerfisDeCards: deduplica pelo link, mantendo a 1ª ocorrência", () => {
  const cards = [
    { href: "https://www.linkedin.com/in/fulano", innerText: "Fulano de Tal\nGerente" },
    { href: "https://www.linkedin.com/in/fulano?trk=x", innerText: "Fulano de Tal\nGerente" },
  ];
  assert.equal(extrairPerfisDeCards(cards).length, 1);
});

test("extrairPerfisDeCards: ignora cards sem link válido", () => {
  const cards = [{ href: "https://www.linkedin.com/company/acme", innerText: "Empresa Acme" }];
  assert.deepEqual(extrairPerfisDeCards(cards), []);
});

test("extrairPerfisDeCards: entrada não-array nunca lança", () => {
  assert.deepEqual(extrairPerfisDeCards(null), []);
  assert.deepEqual(extrairPerfisDeCards(undefined), []);
});
