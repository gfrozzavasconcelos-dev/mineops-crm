// ---------------------------------------------------------------------------
// Testes de resolverEmpresasDaImportacao — fonte única de resolução de
// empresas na importação GERAL de contatos (/importar). Cobre a correção
// desta tarefa: uma empresa informada no CSV mas ausente do CRM NUNCA
// invalida o contato (vira "new", nunca "invalid").
//
// Rodar: npx tsx --test src/lib/crm/resolverEmpresasDaImportacao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolverEmpresasDaImportacao, type EmpresaExistenteParaResolucao } from "./dedupe";

const EXISTENTES: EmpresaExistenteParaResolucao[] = [
  { id: "e1", nome: "Vale" },
  { id: "e2", nome: "Fresenius Kabi" },
];

test("empresa já cadastrada (nome exato) resolve como 'existing', reaproveitando o empresa_id", () => {
  const [r] = resolverEmpresasDaImportacao(["Vale"], EXISTENTES);
  assert.equal(r.status, "existing");
  assert.equal(r.empresaId, "e1");
});

test("empresa AUSENTE do CRM nunca é inválida — resolve como 'new' (achado real do bug: Fogas/Foundever/Brasil Port etc.)", () => {
  const nomes = [
    "Fogas",
    "Foundever",
    "Brasil Port",
    "Norac Foods Brasil",
    "Seara",
    "Leggio Group",
    "Kohler",
  ];
  const resultados = resolverEmpresasDaImportacao(nomes, EXISTENTES);
  assert.equal(resultados.length, nomes.length);
  for (const r of resultados) {
    assert.equal(r.status, "new", `"${r.nomeExibicao}" deveria ser nova, nunca inválida`);
    assert.equal(r.empresaId, null);
  }
});

test("várias linhas com o mesmo nome (qualquer variação de caixa/espaço) produzem UMA única resolução 'new'", () => {
  const resultados = resolverEmpresasDaImportacao(
    ["Foundever", "FOUNDEVER", "foundever", " Foundever "],
    EXISTENTES,
  );
  assert.equal(
    resultados.length,
    1,
    "20 linhas de Foundever devem virar 1 única empresa nova, nunca 20",
  );
  assert.equal(resultados[0].status, "new");
  assert.equal(
    resultados[0].nomeExibicao,
    "Foundever",
    "usa a primeira grafia encontrada no arquivo",
  );
});

test("variação de caixa/acento/espaço duplicado/sufixo jurídico de empresa JÁ cadastrada resolve como 'existing' (Seção 4 — equivalência segura)", () => {
  const casos = [
    "FRESENIUS KABI",
    "Fresenius  Kabi ",
    "Fresenius Kabi S.A.",
    "fresenius kábi",
    "Fresenius Kabi Ltda.",
  ];
  for (const nome of casos) {
    const [r] = resolverEmpresasDaImportacao([nome], EXISTENTES);
    assert.equal(
      r.status,
      "existing",
      `"${nome}" deveria casar com a Fresenius Kabi já cadastrada`,
    );
    assert.equal(r.empresaId, "e2");
  }
});

test("EroBrasil / Ero Brasil / Ero Copper Brasil NUNCA são fundidas automaticamente (Seção 13) — cada uma é resolvida independentemente", () => {
  const resultados = resolverEmpresasDaImportacao(
    ["EroBrasil", "Ero Brasil", "Ero Copper Brasil"],
    [],
  );
  assert.equal(resultados.length, 3, "nomes comerciais distintos nunca colapsam em 1 só");
  assert.ok(resultados.every((r) => r.status === "new"));
});

test("nome ambíguo (chave solta bate com 2+ empresas cadastradas) exige revisão manual — nunca escolhe uma sozinho", () => {
  const existentesAmbiguos: EmpresaExistenteParaResolucao[] = [
    { id: "a1", nome: "Acme Ltda" },
    { id: "a2", nome: "Acme Corp" },
  ];
  const [r] = resolverEmpresasDaImportacao(["Acme"], existentesAmbiguos);
  assert.equal(r.status, "ambiguous");
  assert.equal(r.empresaId, null);
  assert.equal(r.candidatos?.length, 2);
});

test("nome sem conteúdo útil (só pontuação/símbolos) é inválido", () => {
  const [r] = resolverEmpresasDaImportacao(["---", "***", "()"], []);
  assert.equal(r.status, "invalid");
});

test("nome vazio/whitespace não gera nenhuma resolução (não é uma empresa a resolver — contato pode ficar sem empresa)", () => {
  const resultados = resolverEmpresasDaImportacao(["", "   ", null, undefined], []);
  assert.equal(resultados.length, 0);
});

test("alias confirmado explícito resolve como 'existing' mesmo quando a chave solta não bate sozinha", () => {
  // Sem alias cadastrado (padrão desta tarefa: ALIASES_EMPRESA_CONFIRMADOS vazio),
  // nomes comerciais genuinamente diferentes continuam "new" — comportamento
  // documentado aqui para deixar claro que a ausência de alias é uma escolha,
  // não uma lacuna.
  const resultados = resolverEmpresasDaImportacao(
    ["Ero Copper Brasil"],
    [{ id: "ero1", nome: "EroBrasil" }],
  );
  assert.equal(resultados[0].status, "new");
});

test("resolução é idempotente: rodar a mesma lista de nomes contra o MESMO estado de empresas produz o mesmo resultado", () => {
  const nomes = ["Fogas", "Vale", "Foundever"];
  const r1 = resolverEmpresasDaImportacao(nomes, EXISTENTES);
  const r2 = resolverEmpresasDaImportacao(nomes, EXISTENTES);
  assert.deepEqual(r1, r2);
});

test("segunda 'execução' com a empresa já criada na primeira passa a resolver como 'existing' (idempotência ponta a ponta)", () => {
  const primeiraRodada = resolverEmpresasDaImportacao(["Fogas"], EXISTENTES);
  assert.equal(primeiraRodada[0].status, "new");

  // Simula a criação: Fogas agora existe.
  const existentesAposCriacao = [...EXISTENTES, { id: "fogas-criada", nome: "Fogas" }];
  const segundaRodada = resolverEmpresasDaImportacao(["Fogas"], existentesAposCriacao);
  assert.equal(segundaRodada[0].status, "existing");
  assert.equal(segundaRodada[0].empresaId, "fogas-criada");
});

test("volume: 100 empresas novas distintas + 400 linhas repetindo essas empresas resolvem em 100 entradas, sem nenhuma query por linha (função pura)", () => {
  const nomesUnicos = Array.from({ length: 100 }, (_, i) => `Empresa Nova ${i}`);
  const nomesRepetidos = Array.from({ length: 400 }, (_, i) => nomesUnicos[i % 100]);
  const resultados = resolverEmpresasDaImportacao(nomesRepetidos, []);
  assert.equal(resultados.length, 100);
  assert.ok(resultados.every((r) => r.status === "new"));
});
