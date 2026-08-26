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
  analisarContatosParaImportar,
  resolverEmpresasDaImportacao,
  type ContatoExistenteMin,
  type ResolucaoEmpresaImportacao,
} from "./dedupe";
import { normalizarEmpresaChaveComparacao } from "./identidadeEmpresa";

/** Id de responsável fixo só para satisfazer o contrato de ctx nestes testes — o valor em si não é o objeto destes testes (ver responsaveis.test.ts/prepararContatoImportacao.test.ts "REGRA OBRIGATÓRIA" abaixo). */
const RESP_ID_TESTE = "resp-guilherme-teste";

/** Monta o `resolverEmpresaPorNome` exatamente como importar.tsx monta na prática — resolve o lote uma vez, indexa por chave. */
function fabricarResolver(nomesCsv: string[], existentes: { id: string; nome: string }[]) {
  const resolucoes = resolverEmpresasDaImportacao(nomesCsv, existentes);
  const porChave = new Map(
    resolucoes
      .filter((r): r is ResolucaoEmpresaImportacao & { chave: string } => r.chave !== null)
      .map((r) => [r.chave, r]),
  );
  return (nomeCsv: string): ResolucaoEmpresaImportacao | null => {
    const chave = normalizarEmpresaChaveComparacao(nomeCsv);
    if (!chave)
      return {
        chave: null,
        nomeExibicao: nomeCsv.trim(),
        status: "invalid",
        empresaId: null,
        motivo: "sem conteúdo útil",
      };
    return porChave.get(chave) ?? null;
  };
}

test("prepararLinhaContatoCSV (importação geral): resolve empresa_id pelo nome via empresaIdByName", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Empresa: "Vale", Cargo: "Gerente" },
    2,
    { empresaIdByName: { vale: "emp-1" }, responsavelIdImportacao: RESP_ID_TESTE },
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
    { resolverEmpresaPorNome: resolver, responsavelIdImportacao: RESP_ID_TESTE },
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
    { resolverEmpresaPorNome: resolver, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.empresaId, "e1");
  assert.equal(linha.payload?.empresa_id, "e1");
  assert.equal(linha.empresaNovaPendente, undefined);
});

test("prepararLinhaContatoCSV + resolverEmpresaPorNome: empresa AMBÍGUA invalida a linha, exige revisão manual", () => {
  const resolver = fabricarResolver(
    ["Acme"],
    [
      { id: "a1", nome: "Acme Ltda" },
      { id: "a2", nome: "Acme Corp" },
    ],
  );
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Empresa: "Acme", Cargo: "Gerente" },
    2,
    { resolverEmpresaPorNome: resolver, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.payload, null);
  assert.match(linha.motivoInvalido ?? "", /ambígua/);
});

test("prepararLinhaContatoCSV + resolverEmpresaPorNome: célula Empresa vazia importa o contato SEM vínculo (nunca invalida, nunca cria empresa)", () => {
  const resolver = fabricarResolver([], []);
  const linha = prepararLinhaContatoCSV({ Nome: "João Silva", Cargo: "Gerente" }, 2, {
    resolverEmpresaPorNome: resolver,
    responsavelIdImportacao: RESP_ID_TESTE,
  });
  assert.notEqual(linha.payload, null);
  assert.equal(linha.empresaId, null);
  assert.equal(linha.empresaNovaPendente, undefined);
  assert.equal(linha.motivoInvalido, undefined);
  assert.equal((linha.payload as Record<string, unknown>).empresa_id, null);
});

test("prepararLinhaContatoCSV + resolverEmpresaPorNome: várias linhas da MESMA empresa nova compartilham a mesma chave pendente", () => {
  const resolver = fabricarResolver(["Foundever", "FOUNDEVER", "foundever"], []);
  const linhas = [
    prepararLinhaContatoCSV({ Nome: "A", Empresa: "Foundever" }, 2, {
      resolverEmpresaPorNome: resolver,
      responsavelIdImportacao: RESP_ID_TESTE,
    }),
    prepararLinhaContatoCSV({ Nome: "B", Empresa: "FOUNDEVER" }, 3, {
      resolverEmpresaPorNome: resolver,
      responsavelIdImportacao: RESP_ID_TESTE,
    }),
    prepararLinhaContatoCSV({ Nome: "C", Empresa: "foundever" }, 4, {
      resolverEmpresaPorNome: resolver,
      responsavelIdImportacao: RESP_ID_TESTE,
    }),
  ];
  const chaves = new Set(linhas.map((l) => l.empresaNovaPendente?.chave));
  assert.equal(chaves.size, 1, "as 3 linhas deveriam apontar para a MESMA empresa nova pendente");
  assert.ok(linhas.every((l) => l.payload !== null));
});

test("prepararLinhaContatoCSV (importação geral): empresa não encontrada marca inválido, nunca inventa", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Empresa: "Empresa Inexistente", Cargo: "Gerente" },
    2,
    { empresaIdByName: {}, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.payload, null);
  assert.match(linha.motivoInvalido ?? "", /não encontrada/);
});

test("prepararLinhaContatoCSV: nome vazio é sempre inválido, mesmo com empresa fixa", () => {
  const linha = prepararLinhaContatoCSV({ Nome: "", Cargo: "Gerente" }, 2, {
    empresaFixa: { id: "emp-1", nome: "Vale" },
    responsavelIdImportacao: RESP_ID_TESTE,
  });
  assert.equal(linha.payload, null);
  assert.equal(linha.motivoInvalido, "Nome vazio");
});

test("prepararLinhaContatoCSV (empresa fixa): usa sempre o empresa_id da página, mesmo sem coluna Empresa no CSV", () => {
  const linha = prepararLinhaContatoCSV({ Nome: "Maria Souza", Cargo: "Analista" }, 2, {
    empresaFixa: { id: "emp-1", nome: "Vale" },
    responsavelIdImportacao: RESP_ID_TESTE,
  });
  assert.equal(linha.empresaId, "emp-1");
  assert.equal(linha.payload?.empresa_id, "emp-1");
  assert.equal(linha.avisoEmpresaDivergente, undefined);
});

test("prepararLinhaContatoCSV (empresa fixa): coluna Empresa divergente nunca substitui o destino, só avisa", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "Maria Souza", Empresa: "Outra Empresa Ltda", Cargo: "Analista" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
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
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.avisoEmpresaDivergente, undefined);
});

test("prepararLinhaContatoCSV (empresa fixa): variação de acento/sufixo societário não gera aviso falso (bug real corrigido — usa normalizarEmpresaChaveComparacao, fonte única)", () => {
  // Antes desta correção, a comparação era `.toLowerCase().trim()` puro —
  // "Fresenius Kabi" no CSV avisava divergência contra a empresa fixa
  // "FRESÉNIUS KABI S.A.", apesar de serem a mesma empresa pela régua oficial
  // usada em dedupe.ts/vinculoEmpresa.ts/duplicadosEmpresas.ts.
  const linha = prepararLinhaContatoCSV(
    { Nome: "Maria Souza", Empresa: "Fresenius Kabi", Cargo: "Analista" },
    2,
    {
      empresaFixa: { id: "emp-1", nome: "FRESÉNIUS KABI S.A." },
      responsavelIdImportacao: RESP_ID_TESTE,
    },
  );
  assert.equal(linha.avisoEmpresaDivergente, undefined);
});

// ---------------------------------------------------------------------------
// Prioridade, Serviço/Produto e Observações (2026-08-20, simplificação do
// contrato de importação para Nome,Cargo,LinkedIn) — REGRA COMERCIAL FIXA:
// todo contato desta importação entra com Prioridade "Média" e SIMUL8 como
// produto de interesse, e sem observação, INDEPENDENTE do que vier no CSV
// (arquivo antigo com essas colunas, ou preenchidas por engano). Não há mais
// classificação automática de prioridade nem parsing de Serviço/Produto
// neste fluxo — ver PRIORIDADE_IMPORTACAO/SERVICOS_PRODUTOS_IMPORTACAO em
// prepararContatoImportacao.ts.
// ---------------------------------------------------------------------------

test("prepararLinhaContatoCSV: Prioridade é sempre 'Média', mesmo sem a coluna no CSV", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Cargo: "Gerente de Planejamento" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.payload?.prioridade, "Média");
});

test("prepararLinhaContatoCSV: Prioridade do CSV é sempre ignorada — nunca 'Alta'/'Baixa'/'Descartar' vindo do arquivo", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Cargo: "Gerente de Planejamento", Prioridade: "Alta" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(
    linha.payload?.prioridade,
    "Média",
    "a coluna Prioridade do CSV nunca decide o valor final deste fluxo",
  );
});

test("prepararLinhaContatoCSV: Serviço/Produto é sempre ['SIMUL8'], mesmo sem a coluna no CSV", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Cargo: "Gerente de Planejamento" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.deepEqual(linha.payload?.servicos_produtos, ["SIMUL8"]);
});

test("prepararLinhaContatoCSV: Serviço/Produto do CSV é sempre ignorado — arquivo antigo com 'Consultoria' ainda vira só ['SIMUL8']", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", "Serviço/Produto": "Consultoria" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.deepEqual(linha.payload?.servicos_produtos, ["SIMUL8"]);
});

// ---------------------------------------------------------------------------
// Canal e Responsável (2026-08-25, pedido explícito do usuário) — REGRA
// COMERCIAL OBRIGATÓRIA: todo contato criado por importação entra com
// Canal "LinkedIn" e Responsável = ctx.responsavelIdImportacao (sempre
// "Guilherme", resolvido pelo CHAMADOR — ver responsaveis.ts), independente
// do que vier no CSV. Mesmo padrão de Prioridade/Serviço-Produto acima.
// ---------------------------------------------------------------------------

test("prepararLinhaContatoCSV: Canal é sempre 'LinkedIn', mesmo sem a coluna 'Canal' no CSV", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Cargo: "Gerente de Planejamento" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.payload?.canal_principal, "LinkedIn");
});

test("prepararLinhaContatoCSV: coluna 'Canal' do CSV é sempre ignorada — 'E-mail'/'WhatsApp' no arquivo ainda vira 'LinkedIn'", () => {
  const linha = prepararLinhaContatoCSV({ Nome: "João Silva", Canal: "E-mail" }, 2, {
    empresaFixa: { id: "emp-1", nome: "Vale" },
    responsavelIdImportacao: RESP_ID_TESTE,
  });
  assert.equal(
    linha.payload?.canal_principal,
    "LinkedIn",
    "a coluna Canal do CSV nunca decide o valor final deste fluxo",
  );
});

test("prepararLinhaContatoCSV: Responsável é sempre ctx.responsavelIdImportacao, mesmo sem coluna de responsável no CSV", () => {
  const linha = prepararLinhaContatoCSV({ Nome: "João Silva" }, 2, {
    empresaFixa: { id: "emp-1", nome: "Vale" },
    responsavelIdImportacao: RESP_ID_TESTE,
  });
  assert.equal(linha.payload?.responsavel_id, RESP_ID_TESTE);
});

test("prepararLinhaContatoCSV: Responsável do CSV é sempre ignorado — coluna 'Responsável'/'Responsavel' com outro nome não existe no contrato, então nunca é lida", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Responsavel: "Outra Pessoa", Responsável: "Outra Pessoa" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(
    linha.payload?.responsavel_id,
    RESP_ID_TESTE,
    "nenhuma coluna do CSV é capaz de sobrescrever o responsável da importação",
  );
});

test("prepararLinhaContatoCSV: Observações é sempre null, mesmo sem a coluna no CSV", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Cargo: "Gerente de Planejamento" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.payload?.observacoes, null);
});

test("prepararLinhaContatoCSV: Observações do CSV é sempre ignorada — arquivo antigo preenchido ainda vira null", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João Silva", Observações: "Prefere contato por e-mail" },
    2,
    { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(
    linha.payload?.observacoes,
    null,
    "esta importação nunca grava observação, nem a do CSV nem metadado operacional",
  );
});

test("prepararLinhaContatoCSV + analisarContatosParaImportar: volume de 500 linhas processa sem perder/duplicar contagem", () => {
  const linhas = Array.from({ length: 500 }, (_, i) =>
    prepararLinhaContatoCSV(
      { Nome: `Contato ${i}`, LinkedIn: `https://linkedin.com/in/contato-${i}` },
      i + 2,
      { empresaFixa: { id: "emp-1", nome: "Vale" }, responsavelIdImportacao: RESP_ID_TESTE },
    ),
  );
  assert.equal(linhas.length, 500);
  assert.ok(linhas.every((l) => l.payload !== null));

  const existentes: ContatoExistenteMin[] = [
    {
      id: "existente-1",
      nome: "Contato 10",
      linkedin: "https://linkedin.com/in/contato-10",
      email: null,
      empresa_id: "emp-1",
    },
    {
      id: "existente-2",
      nome: "Contato 20",
      linkedin: "https://linkedin.com/in/contato-20",
      email: null,
      empresa_id: "emp-outra",
    },
  ];
  const resultados = analisarContatosParaImportar(
    linhas.map((l) => ({
      linha: l.linha,
      nome: l.nome,
      linkedin: l.linkedin,
      email: l.email,
      empresaId: l.empresaId,
    })),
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

  const resolucoesEmpresa = resolverEmpresasDaImportacao(
    linhasCru.map((r) => r.Empresa),
    [],
  );
  assert.equal(resolucoesEmpresa.length, 100, "100 empresas distintas, mesmo com 500 linhas");
  assert.ok(resolucoesEmpresa.every((r) => r.status === "new"));

  const porChave = new Map(
    resolucoesEmpresa
      .filter((r): r is ResolucaoEmpresaImportacao & { chave: string } => r.chave !== null)
      .map((r) => [r.chave, r]),
  );
  const resolver = (nomeCsv: string): ResolucaoEmpresaImportacao | null => {
    const chave = normalizarEmpresaChaveComparacao(nomeCsv);
    return chave ? (porChave.get(chave) ?? null) : null;
  };

  const linhas = linhasCru.map((r, i) =>
    prepararLinhaContatoCSV(r, i + 2, {
      resolverEmpresaPorNome: resolver,
      responsavelIdImportacao: RESP_ID_TESTE,
    }),
  );
  assert.equal(linhas.length, 500);
  assert.ok(
    linhas.every((l) => l.payload !== null),
    "empresa nova nunca invalida a linha, nem em volume",
  );
  assert.ok(
    linhas.every((l) => l.empresaNovaPendente),
    "todas as 500 linhas apontam para alguma empresa nova pendente",
  );

  // Cada empresa nova deveria ter exatamente 5 contatos vinculados (500 / 100).
  const contagemPorChave = new Map<string, number>();
  for (const l of linhas) {
    const chave = l.empresaNovaPendente!.chave;
    contagemPorChave.set(chave, (contagemPorChave.get(chave) ?? 0) + 1);
  }
  assert.equal(contagemPorChave.size, 100);
  assert.ok([...contagemPorChave.values()].every((qtd) => qtd === 5));

  const resultados = analisarContatosParaImportar(
    linhas.map((l) => ({
      linha: l.linha,
      nome: l.nome,
      linkedin: l.linkedin,
      email: l.email,
      empresaId: l.empresaId,
    })),
    [],
  );
  assert.equal(resultados.filter((r) => r.acao === "novo").length, 500);
});

// ---------------------------------------------------------------------------
// Área e Senioridade (2026-08-20, a pedido explícito do usuário: "o CRM
// precisa identificar automaticamente a área e senioridade com base na
// nomenclatura do cargo") — nenhuma das duas é mais lida do CSV como valor
// final: o CRM SEMPRE calcula os dois a partir do Cargo (classify.ts), mesmo
// que o arquivo (antigo, ou colado por engano) ainda tenha essas colunas
// preenchidas. Modelo de importação atual não oferece mais essas 2 colunas.
// ---------------------------------------------------------------------------

test("prepararLinhaContatoCSV: Área do CSV é sempre ignorada — calculada só a partir do Cargo", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João", Empresa: "Vale", Cargo: "Gerente de Planejamento", Área: "TI/Inovação" },
    2,
    { empresaIdByName: { vale: "e1" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(
    linha.payload?.area,
    "Planejamento",
    "área vem do cargo, nunca do valor digitado no CSV",
  );
});

test("prepararLinhaContatoCSV: Senioridade do CSV é sempre ignorada, mesmo com valor preenchido — calculada só a partir do Cargo", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João", Empresa: "Vale", Cargo: "Analista de Planejamento", Senioridade: "Gerência" },
    2,
    { empresaIdByName: { vale: "e1" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  // "Gerência" não é um valor oficial de SENIORIDADES (o oficial é "Gerente") —
  // usá-lo literalmente corromperia o dado; o cargo "Analista" já resolve por si só.
  assert.equal(linha.payload?.senioridade, "Analista");
  assert.notEqual(linha.payload?.senioridade, "Gerência");
});

test("prepararLinhaContatoCSV: fallbackSenioridade é true quando o cargo não dá nenhum indício (senioridade cai em 'Outro')", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João", Empresa: "Vale", Cargo: "xyz cargo nunca visto 123" },
    2,
    { empresaIdByName: { vale: "e1" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.payload?.senioridade, "Outro");
  assert.equal(linha.fallbackSenioridade, true);
});

test("prepararLinhaContatoCSV: fallbackSenioridade é false quando o cargo resolve uma senioridade real", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João", Empresa: "Vale", Cargo: "Diretor de Operações" },
    2,
    { empresaIdByName: { vale: "e1" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.payload?.senioridade, "Diretor");
  assert.equal(linha.fallbackSenioridade, false);
});

test("prepararLinhaContatoCSV: sem nenhum indício de área no cargo, fallbackArea é true e área cai em 'Outro'", () => {
  const linha = prepararLinhaContatoCSV(
    { Nome: "João", Empresa: "Vale", Cargo: "xyz cargo nunca visto 123" },
    2,
    { empresaIdByName: { vale: "e1" }, responsavelIdImportacao: RESP_ID_TESTE },
  );
  assert.equal(linha.payload?.area, "Outro");
  assert.equal(linha.fallbackArea, true);
});
