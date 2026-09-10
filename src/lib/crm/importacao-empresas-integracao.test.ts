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
// ---------------------------------------------------------------------------
// A extensão "LinkedIn Scr Extension" deixou de gerar CSV para importação no
// CRM (2026-08-20, a pedido explícito do usuário): virou uma extração pura de
// dados (nome, cargo, empresa, LinkedIn) em TXT, sem classificação nem
// filtro. Os testes que existiam aqui verificavam o contrato do CSV/
// regra-crm.js com o CRM — esse contrato não existe mais (ambos os arquivos
// foram deletados do lado da extensão); a cobertura do formato TXT atual vive
// em "LinkedIn Scr Extension/scraper-core.test.mjs".
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Simplificação do modelo CSV de contatos para Nome,Cargo,LinkedIn
// (2026-08-20, a pedido explícito do usuário). O bug que motivou a 2ª parte
// desta seção: `sample="...\n..."` era um atributo JSX BRUTO (não uma
// expressão `{}`), então o parser de JSX nunca interpretava o `\n` como
// quebra de linha — o arquivo baixado saía com o caractere `\` + `n` literal
// no meio do texto, em vez de uma quebra de linha real. A correção é sempre
// envolver `sample` numa expressão JS (`sample={"...\n..."}`), a única forma
// de o `\n` virar quebra de linha de verdade.
// ---------------------------------------------------------------------------

test("o modelo CSV de contatos usa expressão JS para o sample (nunca atributo JSX bruto com \\n literal)", () => {
  const importar = fs.readFileSync(
    path.join(process.cwd(), "src", "routes", "importar.tsx"),
    "utf8",
  );
  const inicio = importar.indexOf("<ImportCard");
  assert.ok(inicio >= 0, "ImportCard de contatos não encontrado");
  const bloco = importar.slice(inicio, inicio + 800);
  assert.match(
    bloco,
    /sample=\{/,
    "sample precisa estar dentro de uma expressão JS ({...}) — só assim o \\n vira quebra de linha real",
  );
  assert.doesNotMatch(
    bloco,
    /sample="[^"]*\\n/,
    "sample voltou a ser um atributo JSX bruto contendo \\n — isso gera \\n literal no CSV baixado",
  );
});

test("o modelo CSV de contatos tem só as 3 colunas do contrato atual (Nome,Cargo,LinkedIn)", () => {
  const importar = fs.readFileSync(
    path.join(process.cwd(), "src", "routes", "importar.tsx"),
    "utf8",
  );
  assert.match(
    importar,
    /columns="Nome, Cargo, LinkedIn"/,
    "a tela não pode voltar a pedir colunas fora do contrato",
  );
  assert.match(
    importar,
    // `\s*` depois de `sample={`: o Prettier quebra esta prop em linha própria
    // quando a string passa da largura (normalização de formatação de
    // 2026-09-10). O contrato verificado é o CONTEÚDO do modelo — cabeçalho
    // exato + quebra de linha real —, nunca a largura da coluna do JSX.
    /sample=\{\s*"Nome,Cargo,LinkedIn\\nExemplo Silva,[^"]*"\s*\}/,
    "o modelo baixado precisa ter exatamente o cabeçalho Nome,Cargo,LinkedIn seguido de uma quebra de linha real",
  );
});

test("o modelo CSV de contatos por empresa também tem só as 3 colunas do contrato atual", () => {
  const dialog = fs.readFileSync(
    path.join(
      process.cwd(),
      "src",
      "components",
      "importacao",
      "ImportarContatosEmpresaDialog.tsx",
    ),
    "utf8",
  );
  const inicio = dialog.indexOf("const MODELO_CSV");
  assert.ok(inicio >= 0, "MODELO_CSV não encontrado");
  const bloco = dialog.slice(inicio, inicio + 200);
  assert.match(
    bloco,
    /"Nome,Cargo,LinkedIn\\n"/,
    "o modelo desta importação por empresa também é só Nome,Cargo,LinkedIn",
  );
  assert.doesNotMatch(
    bloco,
    /Email,Telefone|Serviço\/Produto|Observações/,
    "colunas fora do contrato voltaram ao modelo desta importação",
  );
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
