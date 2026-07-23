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
import {
  analisarContatosParaImportar, resolverEmpresasDaImportacao,
  type ContatoExistenteMin, type ResolucaoEmpresaImportacao,
} from "./dedupe";
import { normalizarEmpresaChaveComparacao } from "./identidadeEmpresa";

/** Monta o `resolverEmpresaPorNome` exatamente como importar.tsx monta na prática — resolve o lote uma vez, indexa por chave. */
function fabricarResolver(nomesCsv: string[], existentes: { id: string; nome: string }[]) {
  const resolucoes = resolverEmpresasDaImportacao(nomesCsv, existentes);
  const porChave = new Map(
    resolucoes.filter((r): r is ResolucaoEmpresaImportacao & { chave: string } => r.chave !== null).map((r) => [r.chave, r]),
  );
  return (nomeCsv: string): ResolucaoEmpresaImportacao | null => {
    const chave = normalizarEmpresaChaveComparacao(nomeCsv);
    if (!chave) return { chave: null, nomeExibicao: nomeCsv.trim(), status: "invalid", empresaId: null, motivo: "sem conteúdo útil" };
    return porChave.get(chave) ?? null;
  };
}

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

test("prepararLinhaContatoCSV + resolverEmpresaPorNome: empresa AUSENTE do CRM NUNCA invalida a linha — payload sai preenchido com empresaNovaPendente (correção desta tarefa)", () => {
  const resolver = fabricarResolver(["Fogas"], [{ id: "e1", nome: "Vale" }]);
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Empresa: "Fogas", Cargo: "Gerente" },
    2,
    { resolverEmpresaPorNome: resolver },
  );
  assert.notEqual(linha.payload, null, "empresa nova nunca deveria invalidar a linha");
  assert.equal(linha.motivoInvalido, undefined);
  assert.equal(linha.empresaId, null, "ainda não tem empresa_id — só é resolvido na confirmação");
  assert.equal(linha.empresaNovaPendente?.nomeExibicao, "Fogas");
  assert.equal(linha.payload?.empresa_id, null);
});

test("prepararLinhaContatoCSV + resolverEmpresaPorNome: empresa EXISTENTE resolve empresa_id imediatamente, sem empresaNovaPendente", () => {
  const resolver = fabricarResolver(["Vale"], [{ id: "e1", nome: "Vale" }]);
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Empresa: "Vale", Cargo: "Gerente" },
    2,
    { resolverEmpresaPorNome: resolver },
  );
  assert.equal(linha.empresaId, "e1");
  assert.equal(linha.payload?.empresa_id, "e1");
  assert.equal(linha.empresaNovaPendente, undefined);
});

test("prepararLinhaContatoCSV + resolverEmpresaPorNome: empresa AMBÍGUA invalida a linha, exige revisão manual", () => {
  const resolver = fabricarResolver(["Acme"], [{ id: "a1", nome: "Acme Ltda" }, { id: "a2", nome: "Acme Corp" }]);
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Empresa: "Acme", Cargo: "Gerente" },
    2,
    { resolverEmpresaPorNome: resolver },
  );
  assert.equal(linha.payload, null);
  assert.match(linha.motivoInvalido ?? "", /ambígua/);
});

test("prepararLinhaContatoCSV + resolverEmpresaPorNome: célula Empresa vazia importa o contato SEM vínculo (nunca invalida, nunca cria empresa)", () => {
  const resolver = fabricarResolver([], []);
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Cargo: "Gerente" },
    2,
    { resolverEmpresaPorNome: resolver },
  );
  assert.notEqual(linha.payload, null);
  assert.equal(linha.empresaId, null);
  assert.equal(linha.empresaNovaPendente, undefined);
  assert.equal(linha.motivoInvalido, undefined);
  assert.equal((linha.payload as Record<string, unknown>).empresa_id, null);
});

test("prepararLinhaContatoCSV + resolverEmpresaPorNome: várias linhas da MESMA empresa nova compartilham a mesma chave pendente", () => {
  const resolver = fabricarResolver(["Foundever", "FOUNDEVER", "foundever"], []);
  const linhas = [
    prepararLinhaContatoCSV({ Nome: "A", Empresa: "Foundever" }, 2, { resolverEmpresaPorNome: resolver }),
    prepararLinhaContatoCSV({ Nome: "B", Empresa: "FOUNDEVER" }, 3, { resolverEmpresaPorNome: resolver }),
    prepararLinhaContatoCSV({ Nome: "C", Empresa: "foundever" }, 4, { resolverEmpresaPorNome: resolver }),
  ];
  const chaves = new Set(linhas.map((l) => l.empresaNovaPendente?.chave));
  assert.equal(chaves.size, 1, "as 3 linhas deveriam apontar para a MESMA empresa nova pendente");
  assert.ok(linhas.every((l) => l.payload !== null));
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

test("volume (Seção 21): 500 contatos distribuídos em 100 empresas novas — pipeline completo (resolverEmpresasDaImportacao + prepararLinhaContatoCSV + analisarContatosParaImportar) sem nenhuma query por linha", () => {
  const nomesEmpresa = Array.from({ length: 100 }, (_, i) => `Empresa Nova ${i}`);
  const linhasCru = Array.from({ length: 500 }, (_, i) => ({
    Nome: `Contato ${i}`,
    Empresa: nomesEmpresa[i % 100],
    LinkedIn: `https://linkedin.com/in/contato-${i}`,
  }));

  const resolucoesEmpresa = resolverEmpresasDaImportacao(linhasCru.map((r) => r.Empresa), []);
  assert.equal(resolucoesEmpresa.length, 100, "100 empresas distintas, mesmo com 500 linhas");
  assert.ok(resolucoesEmpresa.every((r) => r.status === "new"));

  const porChave = new Map(
    resolucoesEmpresa.filter((r): r is ResolucaoEmpresaImportacao & { chave: string } => r.chave !== null).map((r) => [r.chave, r]),
  );
  const resolver = (nomeCsv: string): ResolucaoEmpresaImportacao | null => {
    const chave = normalizarEmpresaChaveComparacao(nomeCsv);
    return chave ? (porChave.get(chave) ?? null) : null;
  };

  const linhas = linhasCru.map((r, i) => prepararLinhaContatoCSV(r, i + 2, { resolverEmpresaPorNome: resolver }));
  assert.equal(linhas.length, 500);
  assert.ok(linhas.every((l) => l.payload !== null), "empresa nova nunca invalida a linha, nem em volume");
  assert.ok(linhas.every((l) => l.empresaNovaPendente), "todas as 500 linhas apontam para alguma empresa nova pendente");

  // Cada empresa nova deveria ter exatamente 5 contatos vinculados (500 / 100).
  const contagemPorChave = new Map<string, number>();
  for (const l of linhas) {
    const chave = l.empresaNovaPendente!.chave;
    contagemPorChave.set(chave, (contagemPorChave.get(chave) ?? 0) + 1);
  }
  assert.equal(contagemPorChave.size, 100);
  assert.ok([...contagemPorChave.values()].every((qtd) => qtd === 5));

  const resultados = analisarContatosParaImportar(
    linhas.map((l) => ({ linha: l.linha, nome: l.nome, linkedin: l.linkedin, email: l.email, empresaId: l.empresaId })),
    [],
  );
  assert.equal(resultados.filter((r) => r.acao === "novo").length, 500);
});
