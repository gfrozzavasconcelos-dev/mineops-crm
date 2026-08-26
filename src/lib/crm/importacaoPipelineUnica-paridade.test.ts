// ---------------------------------------------------------------------------
// PARIDADE REAL entre a importação geral (/importar) e a importação direta
// da página de uma Empresa (ImportarContatosEmpresaDialog.tsx).
//
// Achado desta auditoria (2026-08-26): ao contrário do sintoma relatado
// ("alguns contatos entram sem SIMUL8/LinkedIn"), as DUAS telas já chamavam
// exatamente a mesma prepararLinhaContatoCSV (prepararContatoImportacao.ts)
// para montar o payload — SIMUL8/canal/responsável já eram idênticos nos
// dois caminhos (cobertura extensa disso já existe em
// prepararContatoImportacao.test.ts, para os dois modos de resolução de
// empresa). O gap real era outro: a importação pela Empresa nunca gravava
// o histórico inicial (GAP 5, historico-integridade.test.ts) — corrigido na
// mesma tarefa.
//
// Este arquivo trava DUAS coisas que historico-integridade.test.ts e
// prepararContatoImportacao.test.ts não cobrem sozinhos:
//
//   1. ESTRUTURAL — as duas TELAS (não só a função) importam os mesmos
//      helpers do mesmo módulo — nenhuma segunda implementação/pipeline
//      paralela pode nascer sem este teste quebrar.
//   2. COMPORTAMENTAL — para a MESMA linha de entrada, o payload produzido
//      pelo caminho "empresa fixa" (Empresa) e pelo caminho "resolução por
//      nome" (importação geral, resolvendo para a MESMA empresa) é
//      semanticamente equivalente — a ÚNICA diferença legítima é como
//      `empresa_id` chega lá, nunca o valor final.
//
// Rodar: npx tsx --test src/lib/crm/importacaoPipelineUnica-paridade.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { prepararLinhaContatoCSV } from "./prepararContatoImportacao";
import {
  analisarContatosParaImportar,
  resolverEmpresasDaImportacao,
  type ResolucaoEmpresaImportacao,
} from "./dedupe";
import { normalizarEmpresaChaveComparacao } from "./identidadeEmpresa";

const ROOT = process.cwd();
const ler = (relativo: string) => fs.readFileSync(path.join(ROOT, relativo), "utf8");

const RESP_ID_TESTE = "resp-guilherme-teste";
const EMPRESA_ID = "emp-vale-1";
const EMPRESA_NOME = "Vale";

/** Mesma fábrica de resolverEmpresaPorNome de prepararContatoImportacao.test.ts — reproduz importar.tsx na prática. */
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

// ---------------------------------------------------------------------------
// 1. ESTRUTURAL — nenhuma pipeline paralela.
// ---------------------------------------------------------------------------

test("as duas telas de importação usam prepararLinhaContatoCSV do MESMO módulo (nenhuma segunda implementação de payload)", () => {
  const geral = ler("src/routes/importar.tsx");
  const empresa = ler("src/components/importacao/ImportarContatosEmpresaDialog.tsx");
  assert.match(geral, /from "@\/lib\/crm\/prepararContatoImportacao"/);
  assert.match(empresa, /from "@\/lib\/crm\/prepararContatoImportacao"/);
  assert.match(geral, /prepararLinhaContatoCSV/);
  assert.match(empresa, /prepararLinhaContatoCSV/);
});

test("as duas telas usam analisarContatosParaImportar (dedupe.ts) do MESMO módulo — nenhuma régua de duplicidade paralela", () => {
  const geral = ler("src/routes/importar.tsx");
  const empresa = ler("src/components/importacao/ImportarContatosEmpresaDialog.tsx");
  assert.match(geral, /from "@\/lib\/crm\/dedupe"/);
  assert.match(empresa, /from "@\/lib\/crm\/dedupe"/);
  assert.match(geral, /analisarContatosParaImportar/);
  assert.match(empresa, /analisarContatosParaImportar/);
});

test("as duas telas usam inserirEmLotes (importLotes.ts) do MESMO módulo — nenhum insert direto paralelo", () => {
  const geral = ler("src/routes/importar.tsx");
  const empresa = ler("src/components/importacao/ImportarContatosEmpresaDialog.tsx");
  assert.match(geral, /from "@\/lib\/crm\/importLotes"/);
  assert.match(empresa, /from "@\/lib\/crm\/importLotes"/);
  assert.doesNotMatch(
    empresa,
    /supabase\s*\.\s*from\(\s*"contatos"\s*\)\s*\.\s*insert/,
    "a tela da Empresa nunca deveria fazer INSERT direto em contatos — sempre via inserirEmLotes",
  );
});

test("as duas telas usam protegerPatchServicosProduto (schemaFlags.ts) do MESMO módulo — nenhuma proteção de flag divergente", () => {
  const geral = ler("src/routes/importar.tsx");
  const empresa = ler("src/components/importacao/ImportarContatosEmpresaDialog.tsx");
  assert.match(geral, /protegerPatchServicosProduto/);
  assert.match(empresa, /protegerPatchServicosProduto/);
});

test("as duas telas usam invalidarCacheContatos (cacheKeys.ts) do MESMO módulo — nenhuma invalidação de cache divergente", () => {
  const geral = ler("src/routes/importar.tsx");
  const empresa = ler("src/components/importacao/ImportarContatosEmpresaDialog.tsx");
  assert.match(geral, /invalidarCacheContatos/);
  assert.match(empresa, /invalidarCacheContatos/);
});

// ---------------------------------------------------------------------------
// 2. COMPORTAMENTAL — mesma linha de entrada, mesmo payload final.
// ---------------------------------------------------------------------------

const LINHA_CSV = {
  Nome: "Ana Souza",
  Cargo: "Gerente de Planejamento Sênior",
  LinkedIn: "https://linkedin.com/in/ana-souza",
};

function prepararViaImportacaoGeral(linhaCsv: Record<string, string>) {
  const resolver = fabricarResolver([EMPRESA_NOME], [{ id: EMPRESA_ID, nome: EMPRESA_NOME }]);
  return prepararLinhaContatoCSV({ ...linhaCsv, Empresa: EMPRESA_NOME }, 2, {
    resolverEmpresaPorNome: resolver,
    responsavelIdImportacao: RESP_ID_TESTE,
  });
}

function prepararViaImportacaoEmpresa(linhaCsv: Record<string, string>) {
  return prepararLinhaContatoCSV(linhaCsv, 2, {
    empresaFixa: { id: EMPRESA_ID, nome: EMPRESA_NOME },
    responsavelIdImportacao: RESP_ID_TESTE,
  });
}

test("paridade: para a MESMA linha, os dois caminhos resolvem para o MESMO empresa_id (a empresa já existe nos dois casos)", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.equal(geral.empresaId, EMPRESA_ID);
  assert.equal(empresa.empresaId, EMPRESA_ID);
});

test("paridade: SIMUL8 está presente nos dois caminhos, igualmente", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.deepEqual(geral.payload?.servicos_produtos, ["SIMUL8"]);
  assert.deepEqual(empresa.payload?.servicos_produtos, ["SIMUL8"]);
});

test("paridade: canal LinkedIn está presente nos dois caminhos, igualmente", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.equal(geral.payload?.canal_principal, "LinkedIn");
  assert.equal(empresa.payload?.canal_principal, "LinkedIn");
});

test("paridade: responsável (Guilherme) é o mesmo id nos dois caminhos", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.equal(geral.payload?.responsavel_id, RESP_ID_TESTE);
  assert.equal(empresa.payload?.responsavel_id, RESP_ID_TESTE);
});

test("paridade: prioridade default é a mesma nos dois caminhos", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.equal(geral.payload?.prioridade, empresa.payload?.prioridade);
});

test("paridade: status inicial é o mesmo nos dois caminhos", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.equal(geral.payload?.status, empresa.payload?.status);
});

test("paridade: área/senioridade normalizadas a partir do MESMO cargo são idênticas nos dois caminhos", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.equal(geral.payload?.area, empresa.payload?.area);
  assert.equal(geral.payload?.senioridade, empresa.payload?.senioridade);
});

test("paridade: LinkedIn é tratado igualmente (mesmo valor bruto passa como veio — a normalização real acontece em outra camada, não aqui)", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.equal(geral.payload?.linkedin, empresa.payload?.linkedin);
});

test("paridade: payload final é semanticamente equivalente ponta a ponta (mesmas chaves, mesmos valores)", () => {
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  assert.deepEqual(
    geral.payload,
    empresa.payload,
    "salvo a origem do empresa_id, o payload final precisa ser idêntico",
  );
});

test("paridade: uma coluna 'Empresa' no CSV é IGNORADA no fluxo da Empresa — o destino é sempre a empresa aberta, mesmo com nome divergente no arquivo", () => {
  const linhaComEmpresaDivergente = { ...LINHA_CSV, Empresa: "Outra Empresa Qualquer LTDA" };
  const empresa = prepararViaImportacaoEmpresa(linhaComEmpresaDivergente);
  assert.equal(
    empresa.empresaId,
    EMPRESA_ID,
    "a coluna Empresa do CSV nunca substitui o destino fixo",
  );
  assert.equal(empresa.payload?.empresa_id, EMPRESA_ID);
  assert.ok(
    empresa.avisoEmpresaDivergente,
    "diverge do arquivo — deve gerar aviso, mas nunca mudar o destino",
  );
});

test("paridade: dedupe (analisarContatosParaImportar) trata o MESMO contato existente igualmente nos dois caminhos — nunca duplica só porque o fluxo nasceu de outra tela", () => {
  const existente = [
    {
      id: "contato-existente",
      nome: "Ana Souza",
      linkedin: "https://linkedin.com/in/ana-souza",
      email: null,
      empresa_id: EMPRESA_ID,
    },
  ];
  const geral = prepararViaImportacaoGeral(LINHA_CSV);
  const empresa = prepararViaImportacaoEmpresa(LINHA_CSV);
  const resultadoGeral = analisarContatosParaImportar(
    [
      {
        linha: 2,
        nome: geral.nome,
        linkedin: geral.linkedin,
        email: geral.email,
        empresaId: geral.empresaId,
      },
    ],
    existente,
  );
  const resultadoEmpresa = analisarContatosParaImportar(
    [
      {
        linha: 2,
        nome: empresa.nome,
        linkedin: empresa.linkedin,
        email: empresa.email,
        empresaId: empresa.empresaId,
      },
    ],
    existente,
  );
  assert.equal(resultadoGeral[0].acao, "existente");
  assert.equal(resultadoEmpresa[0].acao, "existente");
  assert.equal(resultadoGeral[0].acao, resultadoEmpresa[0].acao);
});
