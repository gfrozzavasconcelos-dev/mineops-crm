// ---------------------------------------------------------------------------
// Testes de src/lib/crm/csv.ts — toCSV/parseCSV (parser/serializer usados pela
// importação/exportação de contatos) e slugifyNomeEmpresa (nome de arquivo da
// exportação por empresa). Nenhum teste existia para este arquivo antes desta
// tarefa (ver docs/claude/code-map.md — "não mapeado ainda").
//
// Rodar: npx tsx --test src/lib/crm/csv.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { toCSV, parseCSV, slugifyNomeEmpresa } from "./csv";

test("toCSV: gera cabeçalho a partir das chaves da primeira linha e preserva a ordem das colunas", () => {
  const csv = toCSV([{ Nome: "João", Empresa: "Vale" }]);
  assert.equal(csv, "Nome,Empresa\nJoão,Vale");
});

test("toCSV: lista vazia devolve string vazia", () => {
  assert.equal(toCSV([]), "");
});

test("toCSV: escapa vírgula, aspas e quebra de linha entre aspas duplas", () => {
  const csv = toCSV([{ Nome: 'Ac"me, Ltda\nfilial' }]);
  assert.equal(csv, 'Nome\n"Ac""me, Ltda\nfilial"');
});

test("toCSV: valor null/undefined vira célula vazia, nunca a string 'null'/'undefined'", () => {
  const csv = toCSV([{ Nome: "João", Observações: null }]);
  assert.equal(csv, "Nome,Observações\nJoão,");
});

test("toCSV: neutraliza CSV/Excel formula injection prefixando aspas simples em valores que começam com =, +, - ou @", () => {
  assert.equal(toCSV([{ Observações: '=HYPERLINK("http://evil","clique")' }]), 'Observações\n"\'=HYPERLINK(""http://evil"",""clique"")"');
  assert.equal(toCSV([{ Cargo: "+1 (11) 99999-9999" }]), "Cargo\n'+1 (11) 99999-9999");
  assert.equal(toCSV([{ Nome: '-DDE(CACHE("A1"))' }]), 'Nome\n"\'-DDE(CACHE(""A1""))"');
  assert.equal(toCSV([{ Nome: "@SUM(1+1)" }]), "Nome\n'@SUM(1+1)");
  // valor legítimo que não começa com um desses caracteres nunca é prefixado
  assert.equal(toCSV([{ Nome: "João - Diretor" }]), "Nome\nJoão - Diretor");
});

test("parseCSV: round-trip com toCSV preserva valores com vírgula/aspas/acentos", () => {
  const linhas = [{ Nome: "João Ação", Empresa: 'Ac"me, Ltda' }];
  const csv = toCSV(linhas);
  const de_volta = parseCSV(csv);
  assert.equal(de_volta.length, 1);
  assert.equal(de_volta[0].Nome, "João Ação");
  assert.equal(de_volta[0].Empresa, 'Ac"me, Ltda');
});

test("parseCSV: ignora linhas em branco", () => {
  const linhas = parseCSV("Nome,Empresa\nJoão,Vale\n\nMaria,ACME\n");
  assert.equal(linhas.length, 2);
});

test("slugifyNomeEmpresa: minúsculas, sem acento, espaços viram hífen", () => {
  assert.equal(slugifyNomeEmpresa("Vale S.A."), "vale-s-a");
  assert.equal(slugifyNomeEmpresa("Ação Mineração"), "acao-mineracao");
});

test("slugifyNomeEmpresa: nunca deixa hífen nas pontas nem repetido", () => {
  assert.equal(slugifyNomeEmpresa("  ACME!!  "), "acme");
  assert.equal(slugifyNomeEmpresa("A---B"), "a-b");
});

test("slugifyNomeEmpresa: nome sem nenhum caractere válido cai no fallback 'empresa', nunca fica vazio", () => {
  assert.equal(slugifyNomeEmpresa("###"), "empresa");
  assert.equal(slugifyNomeEmpresa(""), "empresa");
});
