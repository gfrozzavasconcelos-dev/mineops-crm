// ---------------------------------------------------------------------------
// INTEGRAÇÃO entre importação, sugestão de empresa, duplicados de empresa e
// candidatos a alias.
//
// Cada módulo tem teste próprio. O que falta provar é o CONTRATO ENTRE ELES,
// que é onde o erro caro mora:
//
//   - só chave estrita ou alias CONFIRMADO POR HUMANO vinculam sozinhos;
//   - candidato a alias NUNCA é aceito como alias confirmado;
//   - empresa suspeita nunca é criada em silêncio;
//   - duplicidade de empresa e alias são respostas DIFERENTES para situações
//     diferentes, e confundi-las funde cadastro legítimo.
//
// Rodar: npx tsx --test src/lib/crm/importacao-empresas-integracao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  avaliarVinculoEmpresa,
  MAXIMO_CANDIDATOS_EXIBIDOS,
  type EmpresaCandidataMin,
} from "./vinculoEmpresa";
import { ALIASES_EMPRESA_CONFIRMADOS } from "./identidadeEmpresa";
import { detectarDuplicadosEmpresas } from "./duplicadosEmpresas";
import { levantarCandidatosAlias } from "./candidatosAlias";

const BASE: EmpresaCandidataMin[] = [
  { id: "e-vale", nome: "Vale S.A." },
  { id: "e-klabin", nome: "Klabin" },
  { id: "e-cbmm", nome: "Companhia Brasileira de Metalurgia e Mineração" },
  { id: "e-norac", nome: "Norac Foods" },
];

// ---------------------------------------------------------------------------
// Só dois caminhos vinculam automaticamente
// ---------------------------------------------------------------------------

test("chave estrita vincula automaticamente", () => {
  const r = avaliarVinculoEmpresa("Vale S.A.", BASE);
  assert.equal(r.confianca, "confirmada");
  assert.equal(r.empresaId, "e-vale");
});

test("sufixo societário diferente NÃO vincula sozinho — vai para revisão", () => {
  // "Vale" e "Vale S.A." quase certamente são a mesma, mas "quase certamente"
  // não é chave estrita. A sugestão aparece no preview; quem decide é a pessoa.
  const r = avaliarVinculoEmpresa("Vale", BASE);
  assert.notEqual(r.confianca, "confirmada");
  assert.ok(r.candidatos.length > 0, "precisa aparecer como candidato no preview");
});

test("sigla NÃO vincula sozinha, mas aparece como candidata", () => {
  const r = avaliarVinculoEmpresa("CBMM", BASE);
  assert.notEqual(r.confianca, "confirmada");
  assert.ok(
    r.candidatos.some((c) => c.empresaId === "e-cbmm"),
    "a sigla precisa sugerir o nome por extenso",
  );
});

test("erro ortográfico aparece no preview, nunca vincula sozinho", () => {
  const r = avaliarVinculoEmpresa("Norac Food", BASE);
  assert.notEqual(r.confianca, "confirmada");
  assert.ok(r.candidatos.some((c) => c.empresaId === "e-norac"));
});

test("nome desconhecido não inventa vínculo", () => {
  const r = avaliarVinculoEmpresa("Empresa Que Nao Existe Ltda", BASE);
  assert.equal(r.empresaId, null);
  assert.equal(r.confianca, "nao_encontrada");
});

test("no máximo 3 candidatos vão para o preview", () => {
  // Doze candidatos numa linha de importação atrapalham em vez de ajudar: o
  // operador teria de comparar todos, e a chance de escolher errado cresce com
  // o tamanho da lista. Os cortados são sempre os de menor score.
  const muitas: EmpresaCandidataMin[] = Array.from({ length: 12 }, (_, i) => ({
    id: `e${i}`,
    nome: `Alfa Engenharia ${i}`,
  }));
  const r = avaliarVinculoEmpresa("Alfa Engenharia", muitas);
  assert.ok(
    r.candidatos.length <= MAXIMO_CANDIDATOS_EXIBIDOS,
    "lista longa demais não ajuda a decidir",
  );
  // O corte é só de EXIBIÇÃO: a decisão continua vendo o conjunto inteiro.
  assert.equal(r.confianca, "ambigua", "12 candidatos disputando continua ambíguo");
  assert.equal(r.exigeRevisao, true);
});

// ---------------------------------------------------------------------------
// Nenhuma criação silenciosa
// ---------------------------------------------------------------------------

test("havendo candidato plausível, criar empresa nova é marcado como arriscado", () => {
  const r = avaliarVinculoEmpresa("Vale", BASE);
  assert.equal(r.exigeRevisao, true, "criar 'Vale' com 'Vale S.A.' na base é duplicar");
});

test("sem nenhum candidato, criar empresa nova não é arriscado", () => {
  const r = avaliarVinculoEmpresa("Companhia Totalmente Inedita", BASE);
  assert.equal(r.exigeRevisao, false);
});

test("a importação não cria empresa sem passar por decisão", () => {
  // Garantia estrutural: nenhum insert em `empresas` no fluxo de importação.
  const importar = fs.readFileSync(
    path.join(process.cwd(), "src", "routes", "importar.tsx"),
    "utf8",
  );
  assert.ok(
    !/from\("empresas"\)\s*\.\s*insert/.test(importar),
    "a importação passou a criar empresa direto, sem decisão humana",
  );
});

// ---------------------------------------------------------------------------
// Candidato a alias NUNCA é alias confirmado
// ---------------------------------------------------------------------------

test("candidato a alias não muda o resultado da importação", () => {
  // O ponto central: levantar candidatos é análise. Se isso influenciasse a
  // sugestão, a importação passaria a vincular por semelhança de nome.
  const antes = avaliarVinculoEmpresa("CBMM", BASE);
  levantarCandidatosAlias([
    { id: "e-cbmm", nome: "Companhia Brasileira de Metalurgia e Mineração" },
    { id: "e-sigla", nome: "CBMM" },
  ]);
  const depois = avaliarVinculoEmpresa("CBMM", BASE);
  assert.equal(depois.confianca, antes.confianca);
  assert.equal(depois.empresaId, antes.empresaId);
});

test("a lista de aliases confirmados continua vazia depois de levantar candidatos", () => {
  levantarCandidatosAlias([
    { id: "1", nome: "Alfa", website: "alfa.com" },
    { id: "2", nome: "Alfa Engenharia", website: "alfa.com" },
  ]);
  assert.deepEqual(ALIASES_EMPRESA_CONFIRMADOS, {});
});

test("nenhum candidato levantado aparece como alias confirmado", () => {
  const candidatos = levantarCandidatosAlias([
    { id: "1", nome: "CBMM", website: "cbmm.com" },
    { id: "2", nome: "Companhia Brasileira de Metalurgia", website: "cbmm.com" },
  ]);
  for (const c of candidatos) {
    assert.equal(c.confirmadoPorHumano, false);
    assert.equal(ALIASES_EMPRESA_CONFIRMADOS[c.aliasChave], undefined);
  }
});

// ---------------------------------------------------------------------------
// Duplicidade e alias são respostas diferentes
// ---------------------------------------------------------------------------

test("nome idêntico é DUPLICIDADE, não alias", () => {
  const empresas = [
    { id: "1", nome: "Vale" },
    { id: "2", nome: "vale" },
  ];
  assert.equal(detectarDuplicadosEmpresas(empresas).length, 1, "deveria ser duplicidade");
  assert.equal(levantarCandidatosAlias(empresas).length, 0, "não deveria ser alias");
});

test("sigla e extenso geram ALIAS e também aparecem como suspeita de duplicidade", () => {
  // Os dois módulos enxergam o par, e é correto: a pessoa decide se é o mesmo
  // cadastro duplicado (mescla) ou dois cadastros legítimos com apelido (alias).
  const empresas = [
    { id: "1", nome: "CBMM" },
    { id: "2", nome: "Companhia Brasileira de Metalurgia e Mineração" },
  ];
  assert.ok(levantarCandidatosAlias(empresas).length > 0);
  assert.ok(detectarDuplicadosEmpresas(empresas).length > 0);
});

test("empresas com domínios diferentes: nem alias confirmável, nem duplicidade confirmada", () => {
  const empresas = [
    { id: "1", nome: "Alfa Ltda", website: "alfa-a.com" },
    { id: "2", nome: "Alfa", website: "alfa-b.com" },
  ];
  const cand = levantarCandidatosAlias(empresas);
  assert.equal(cand[0].recomendacao, "rejeitar");
  const dup = detectarDuplicadosEmpresas(empresas);
  assert.notEqual(dup[0].classificacao, "confirmado");
});

// ---------------------------------------------------------------------------
// Contrato do CSV — não pode regredir
// ---------------------------------------------------------------------------

/** O array real de cabeçalhos, não o arquivo inteiro (que cita nomes em comentário). */
function cabecalhoCsvScr(): string[] {
  const scr = fs.readFileSync(
    path.join(process.cwd(), "LinkedIn Scr Extension", "scraper-core.js"),
    "utf8",
  );
  const m = scr.match(/const SCR_CSV_CABECALHO = \[([\s\S]*?)\];/);
  assert.ok(m, "SCR_CSV_CABECALHO não encontrado");
  // Descarta as linhas de comentário ANTES de extrair: o comentário dentro do
  // array cita "Área" e "Senioridade" justamente para explicar que elas NÃO
  // estão lá, e uma extração ingênua leria isso como coluna.
  const semComentarios = m[1]
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
  return [...semComentarios.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

test("o CSV da extensão Scr NÃO tem Observações, Área nem Senioridade", () => {
  // Decisão de 2026-08-05: quem classifica área e senioridade é o CRM, na
  // importação. Um valor no CSV VENCE a inferência, então um espelho
  // desatualizado congelaria a classificação errada no banco.
  const colunas = cabecalhoCsvScr();
  for (const proibida of ["Observações", "Área", "Senioridade"]) {
    assert.ok(!colunas.includes(proibida), `"${proibida}" voltou ao CSV`);
  }
});

test("o CSV mantém ordem e nomes exatos exigidos pelo CRM", () => {
  assert.deepEqual(cabecalhoCsvScr(), [
    "index",
    "Nome",
    "Empresa",
    "Cargo",
    "LinkedIn",
    "Email",
    "Telefone",
    "Status abordagem",
    "Prioridade",
    "Canal",
    "Canais de conversa",
    "Fonte",
    "Serviço/Produto",
  ]);
});

test("prioridade Média e Serviço/Produto SIMUL8 continuam fixos", () => {
  const scr = fs.readFileSync(
    path.join(process.cwd(), "LinkedIn Scr Extension", "scraper-core.js"),
    "utf8",
  );
  assert.match(scr, /SCR_PRIORIDADE_PADRAO = "Média"/);
  assert.match(scr, /SCR_SERVICO_PRODUTO_PADRAO = "SIMUL8"/);
});

test("a extensão Scr NÃO duplica a classificação do CRM — usa o bloco gerado", () => {
  const regra = fs.readFileSync(
    path.join(process.cwd(), "LinkedIn Scr Extension", "regra-crm.js"),
    "utf8",
  );
  assert.match(regra, /CRM_REGRA:GENERATED:START/);
});

// ---------------------------------------------------------------------------
// O TEXTO DA TELA não pode prometer o contrário do comportamento
//
// Achado da validação em navegador (2026-08-06): o cabeçalho de /importar dizia
// que "empresas ainda não cadastradas são criadas e vinculadas automaticamente".
// O comportamento real é o oposto do que a frase sugere — há preview, nada é
// gravado até confirmar, e empresa parecida com uma existente entra em revisão.
// Uma tela que promete automatismo faz o operador confirmar sem ler o resumo.
// ---------------------------------------------------------------------------

test("a tela de importação NÃO promete criação automática de empresa", () => {
  const importar = fs.readFileSync(
    path.join(process.cwd(), "src", "routes", "importar.tsx"),
    "utf8",
  );
  assert.ok(
    !/criadas e vinculadas automaticamente/.test(importar),
    "o cabeçalho voltou a prometer criação automática",
  );
  assert.match(importar, /NADA é gravado até você confirmar/);
});

test("a tela declara que empresa parecida entra em REVISÃO, não é criada em silêncio", () => {
  const importar = fs.readFileSync(
    path.join(process.cwd(), "src", "routes", "importar.tsx"),
    "utf8",
  );
  assert.match(importar, /não é criada em silêncio/);
  assert.match(importar, /criada NA CONFIRMAÇÃO, nunca antes/);
});

test("o preview mantém o contador de área adicional NÃO salva", () => {
  // Confirmado no navegador com CSV sintético: "Cargos com área adicional que
  // NÃO será salva: 1". É a mesma honestidade da página do contato.
  const importar = fs.readFileSync(
    path.join(process.cwd(), "src", "routes", "importar.tsx"),
    "utf8",
  );
  assert.match(importar, /área adicional que NÃO será salva/);
});

test("o preview mantém o contador de empresa nova com possível correspondência", () => {
  const importar = fs.readFileSync(
    path.join(process.cwd(), "src", "routes", "importar.tsx"),
    "utf8",
  );
  assert.match(importar, /possível correspondência/);
});
