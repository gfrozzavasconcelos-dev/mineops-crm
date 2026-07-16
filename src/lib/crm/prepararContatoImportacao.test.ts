// ---------------------------------------------------------------------------
// Testes de `prepararLinhaContatoCSV` — função pura compartilhada pela
// importação geral (/importar) e pela importação de contatos por empresa.
// Cobre em especial a Seção 13 do pacote Serviço/Produto: quando há empresa
// fixa (fluxo da página da empresa), a coluna "Empresa" do CSV NUNCA resolve
// nem substitui o destino, só gera aviso quando diverge.
//
// Rodar: npx tsx --test src/lib/crm/prepararContatoImportacao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { prepararLinhaContatoCSV } from "./prepararContatoImportacao";
import { analisarContatosParaImportar, type ContatoExistenteMin } from "./dedupe";

test("prepararLinhaContatoCSV (importação geral): resolve empresa_id pelo nome via empresaIdByName", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Empresa: "Vale", Cargo: "Gerente" },
    2,
    { empresaIdByName: { vale: "emp-1" } },
  );
  assert.equal(linha.empresaId, "emp-1");
  assert.equal(linha.payload?.empresa_id, "emp-1");
  assert.equal(linha.motivoInvalido, undefined);
});

test("prepararLinhaContatoCSV (importação geral): empresa não encontrada marca inválido, nunca inventa", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Empresa: "Empresa Inexistente", Cargo: "Gerente" },
    2,
    { empresaIdByName: {} },
  );
  assert.equal(linha.payload, null);
  assert.match(linha.motivoInvalido ?? "", /não encontrada/);
});

test("prepararLinhaContatoCSV: nome vazio é sempre inválido, mesmo com empresa fixa", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "", Cargo: "Gerente" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.equal(linha.payload, null);
  assert.equal(linha.motivoInvalido, "Nome vazio");
});

test("prepararLinhaContatoCSV (empresa fixa): usa sempre o empresa_id da página, mesmo sem coluna Empresa no CSV", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "Maria Souza", Cargo: "Analista" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.equal(linha.empresaId, "emp-1");
  assert.equal(linha.payload?.empresa_id, "emp-1");
  assert.equal(linha.avisoEmpresaDivergente, undefined);
});

test("prepararLinhaContatoCSV (empresa fixa): coluna Empresa divergente nunca substitui o destino, só avisa", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "Maria Souza", Empresa: "Outra Empresa Ltda", Cargo: "Analista" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.equal(linha.empresaId, "emp-1");
  assert.equal(linha.payload?.empresa_id, "emp-1");
  assert.ok(linha.avisoEmpresaDivergente?.includes("Outra Empresa Ltda"));
  assert.ok(linha.avisoEmpresaDivergente?.includes("Vale"));
});

test("prepararLinhaContatoCSV (empresa fixa): coluna Empresa igual (case/espaço insensível) não gera aviso", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "Maria Souza", Empresa: "  vale  ", Cargo: "Analista" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.equal(linha.avisoEmpresaDivergente, undefined);
});

test("prepararLinhaContatoCSV: Observações é incluída no payload (antes ausente na importação geral)", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Observações: "Prefere contato por e-mail" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.equal(linha.payload?.observacoes, "Prefere contato por e-mail");
});

test("prepararLinhaContatoCSV: Serviço/Produto aceito (qualquer caixa) normaliza para a grafia oficial no payload", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", "Serviço/Produto": "simul8" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.deepEqual(linha.payload?.servicos_produtos, ["SIMUL8"]);
  assert.equal(linha.servicosProdutoInvalidos, undefined);
});

test("prepararLinhaContatoCSV: Serviço/Produto aceita múltiplos valores separados por ; e persiste na ordem oficial", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", "Serviço/Produto": "Consultoria; SIMUL8" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.deepEqual(linha.payload?.servicos_produtos, ["SIMUL8", "Consultoria"]);
});

test("prepararLinhaContatoCSV: Serviço/Produto vazio persiste array vazio (nunca bloqueia a linha)", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.deepEqual(linha.payload?.servicos_produtos, []);
  assert.equal(linha.servicosProdutoInvalidos, undefined);
});

test("prepararLinhaContatoCSV: Serviço/Produto não reconhecido fica fora do array e marca aviso, mas não bloqueia a linha", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", "Serviço/Produto": "Software" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" } },
  );
  assert.deepEqual(linha.payload?.servicos_produtos, []);
  assert.deepEqual(linha.servicosProdutoInvalidos, ["Software"]);
  assert.notEqual(linha.payload, null);
});

test("prepararLinhaContatoCSV + analisarContatosParaImportar: volume de 500 linhas processa sem perder/duplicar contagem", () => {
  const linhas = Array.from({ length: 500 }, (_, i) =>
    prepararLinhaContatoCSV(
      { Nome: `Contato ${i}`, LinkedIn: `https://linkedin.com/in/contato-${i}` },
      i + 2,
      { empresaFixa: { id: "emp-1", nome: "Vale" } },
    ),
  );
  assert.equal(linhas.length, 500);
  assert.ok(linhas.every((l) => l.payload !== null));

  const existentes: ContatoExistenteMin[] = [
    { id: "existente-1", nome: "Contato 10", linkedin: "https://linkedin.com/in/contato-10", email: null, empresa_id: "emp-1" },
    { id: "existente-2", nome: "Contato 20", linkedin: "https://linkedin.com/in/contato-20", email: null, empresa_id: "emp-outra" },
  ];
  const resultados = analisarContatosParaImportar(
    linhas.map((l) => ({ linha: l.linha, nome: l.nome, linkedin: l.linkedin, email: l.email, empresaId: l.empresaId })),
    existentes,
  );
  assert.equal(resultados.length, 500);
  assert.equal(resultados.filter((r) => r.acao === "novo").length, 498);
  assert.equal(resultados.filter((r) => r.acao === "existente").length, 1);
  assert.equal(resultados.filter((r) => r.acao === "conflito").length, 1);
});
