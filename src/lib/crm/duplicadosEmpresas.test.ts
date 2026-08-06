// ---------------------------------------------------------------------------
// Testes da detecção de empresas duplicadas — ver duplicadosEmpresas.ts.
//
// As regras que precisam ficar provadas:
//   - nome parecido SOZINHO nunca confirma;
//   - domínio conflitante bloqueia confirmação;
//   - empresas do mesmo grupo (matriz/filial/unidade) não são fundidas;
//   - empate exige revisão;
//   - nada é mesclado, arquivado ou excluído.
//
// Rodar: npx tsx --test src/lib/crm/duplicadosEmpresas.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectarDuplicadosEmpresas,
  compararEmpresas,
  sugerirEmpresaPrincipal,
  simularMesclagemEmpresas,
  resumirDuplicadosEmpresas,
  dominioDeWebsite,
  slugLinkedinEmpresa,
  LABEL_CLASSIFICACAO_EMPRESA,
  type EmpresaDuplicavel,
} from "./duplicadosEmpresas";

const e = (o: Partial<EmpresaDuplicavel> & { id: string; nome: string }): EmpresaDuplicavel => o;

// ---------------------------------------------------------------------------
// Normalizadores auxiliares
// ---------------------------------------------------------------------------

test("domínio ignora protocolo, www, caminho e caixa", () => {
  assert.equal(dominioDeWebsite("https://www.Vale.com/pt/br"), "vale.com");
  assert.equal(dominioDeWebsite("vale.com"), "vale.com");
  assert.equal(dominioDeWebsite("http://vale.com?x=1"), "vale.com");
});

test("domínio genérico NÃO é sinal", () => {
  // Dezenas de empresas cadastram gmail ou o LinkedIn como "site". Usar isso
  // como sinal fundiria a base inteira num grupo só.
  for (const generico of ["https://gmail.com", "www.linkedin.com/company/x", "outlook.com"]) {
    assert.equal(dominioDeWebsite(generico), null, `${generico} não pode virar sinal`);
  }
});

test("slug do LinkedIn sai da URL de company ou showcase", () => {
  assert.equal(slugLinkedinEmpresa("https://www.linkedin.com/company/vale/"), "vale");
  assert.equal(slugLinkedinEmpresa("linkedin.com/showcase/vale-tech?trk=x"), "vale-tech");
  assert.equal(slugLinkedinEmpresa("vale"), "vale");
  assert.equal(slugLinkedinEmpresa(""), null);
});

// ---------------------------------------------------------------------------
// Sinais fortes
// ---------------------------------------------------------------------------

test("mesmo nome com sufixo societário diferente agrupa", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Vale S.A." }),
    e({ id: "2", nome: "Vale" }),
  ]);
  assert.equal(g.length, 1);
  assert.match(g[0].evidencias.join(" "), /sufixo societário/);
});

test("acento não separa a mesma empresa — mas sozinho não CONFIRMA", () => {
  // A chave estrita espelha `empresas.nome_normalizado` do banco
  // (lower(trim(nome))), que PRESERVA acento: "Mineração" ≠ "Mineracao" ali.
  // Quem aproxima as duas é a chave de comparação, e ela sustenta suspeita
  // forte, não prova — grafia diferente pode ser cadastro descuidado ou duas
  // empresas de nome parecido.
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Mineração Usiminas" }),
    e({ id: "2", nome: "Mineracao Usiminas" }),
  ]);
  assert.equal(g.length, 1, "acento não pode impedir o agrupamento");
  assert.equal(g[0].classificacao, "provavel");
  assert.match(g[0].evidencias.join(" "), /sufixo societário e pontuação/);
});

test("acento MAIS domínio igual confirma", () => {
  // Com uma evidência independente do nome, a dúvida acaba.
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Mineração Usiminas", website: "usiminas.com" }),
    e({ id: "2", nome: "Mineracao Usiminas", website: "https://www.usiminas.com/br" }),
  ]);
  assert.equal(g[0].classificacao, "confirmado");
});

test("mesmo domínio confirma mesmo com nomes diferentes", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Alfa Engenharia", website: "https://alfa.com.br" }),
    e({ id: "2", nome: "Grupo Alfa", website: "www.alfa.com.br/contato" }),
  ]);
  assert.equal(g.length, 1);
  assert.match(g[0].evidencias.join(" "), /mesmo domínio/);
  assert.equal(g[0].classificacao, "confirmado");
});

test("mesma página de LinkedIn confirma", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Beta Ltda", linkedin: "https://linkedin.com/company/beta/" }),
    e({ id: "2", nome: "Beta Industria", linkedin: "linkedin.com/company/beta" }),
  ]);
  assert.equal(g.length, 1);
  assert.match(g[0].evidencias.join(" "), /LinkedIn/);
});

test("sigla corresponde ao nome por extenso", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "CBMM" }),
    e({ id: "2", nome: "Companhia Brasileira de Metalurgia e Mineração" }),
  ]);
  assert.equal(g.length, 1, "sigla e extenso deveriam agrupar");
  assert.match(g[0].evidencias.join(" "), /[Ss]igla/);
});

test("erro de digitação agrupa", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Norac Foods" }),
    e({ id: "2", nome: "Norac Food" }),
  ]);
  assert.equal(g.length, 1);
});

// ---------------------------------------------------------------------------
// A regra que mais importa: conflito impede confirmação
// ---------------------------------------------------------------------------

test("domínio DIFERENTE impede confirmação, mesmo com nome idêntico", () => {
  // Assinatura de empresas distintas do mesmo grupo. Fundir seria irreversível
  // e erraria justamente onde mais importa.
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Alfa", website: "alfa.com.br" }),
    e({ id: "2", nome: "Alfa", website: "alfa-industria.com" }),
  ]);
  assert.equal(g.length, 1);
  assert.match(g[0].conflitos.join(" "), /domínios diferentes/);
  assert.notEqual(g[0].classificacao, "confirmado");
});

test("páginas diferentes no LinkedIn viram conflito", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Beta", linkedin: "linkedin.com/company/beta-br" }),
    e({ id: "2", nome: "Beta", linkedin: "linkedin.com/company/beta-global" }),
  ]);
  assert.match(g[0].conflitos.join(" "), /LinkedIn/);
  assert.notEqual(g[0].classificacao, "confirmado");
});

test("matriz/filial/unidade nunca é fundida automaticamente", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Vale" }),
    e({ id: "2", nome: "Vale Fertilizantes" }),
  ]);
  if (g.length) {
    assert.notEqual(g[0].classificacao, "confirmado", "unidade do grupo não é duplicata");
    assert.match(g[0].conflitos.join(" "), /unidade do mesmo grupo/);
  }
});

test("países diferentes viram conflito registrado", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Gama Mining", pais: "Brasil" }),
    e({ id: "2", nome: "Gama Mining", pais: "Chile" }),
  ]);
  assert.match(g[0].conflitos.join(" "), /[Pp]aíses diferentes/);
  assert.notEqual(g[0].classificacao, "confirmado");
});

test("grupo de 3+ com conflito vira AMBÍGUO, nunca provável", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Delta", website: "delta-a.com" }),
    e({ id: "2", nome: "Delta", website: "delta-b.com" }),
    e({ id: "3", nome: "Delta", website: "delta-c.com" }),
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].empresas.length, 3);
  assert.equal(g[0].classificacao, "ambiguo");
});

// ---------------------------------------------------------------------------
// Contenção é sinal fraco
// ---------------------------------------------------------------------------

test("contenção sozinha nunca confirma", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Omega" }),
    e({ id: "2", nome: "Omega Consultoria Tecnica" }),
  ]);
  if (g.length) {
    assert.notEqual(g[0].classificacao, "confirmado");
  }
});

test("empresas sem nada em comum não agrupam", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Vale", website: "vale.com" }),
    e({ id: "2", nome: "Klabin", website: "klabin.com.br" }),
    e({ id: "3", nome: "Suzano", website: "suzano.com.br" }),
  ]);
  assert.equal(g.length, 0);
});

test("base vazia ou de uma empresa não quebra", () => {
  assert.equal(detectarDuplicadosEmpresas([]).length, 0);
  assert.equal(detectarDuplicadosEmpresas([e({ id: "1", nome: "Vale" })]).length, 0);
});

test("a chave do grupo é estável independentemente da ordem de entrada", () => {
  const entrada = [e({ id: "z9", nome: "Alfa S.A." }), e({ id: "a1", nome: "Alfa" })];
  const g1 = detectarDuplicadosEmpresas(entrada);
  const g2 = detectarDuplicadosEmpresas([...entrada].reverse());
  assert.equal(g1[0].chave, g2[0].chave);
  assert.equal(g1[0].chave, "a1");
});

// ---------------------------------------------------------------------------
// Desempenho: nunca comparar tudo com tudo
// ---------------------------------------------------------------------------

test("token comum não faz a base inteira virar um grupo", () => {
  // 60 empresas com "Brasil" no nome: comparar todas entre si seria caro e não
  // informaria nada. O balde grande é descartado.
  const muitas = Array.from({ length: 60 }, (_, i) =>
    e({ id: `x${i}`, nome: `Empresa Brasil ${i} Servicos` }),
  );
  const g = detectarDuplicadosEmpresas(muitas);
  for (const grupo of g) {
    assert.ok(grupo.empresas.length <= 25, "grupo grande demais para ser duplicata");
  }
});

// ---------------------------------------------------------------------------
// Comparação de um par isolado
// ---------------------------------------------------------------------------

test("compararEmpresas devolve evidências e conflitos do par", () => {
  const av = compararEmpresas(
    e({ id: "1", nome: "Alfa S.A.", website: "alfa.com" }),
    e({ id: "2", nome: "Alfa", website: "outro.com" }),
  );
  assert.ok(av.score > 0);
  assert.ok(av.evidencias.length > 0);
  assert.match(av.conflitos.join(" "), /domínios diferentes/);
});

test("par sem nenhuma evidência tem score zero e nenhum conflito", () => {
  // Conflito sem evidência seria ruído: são só duas empresas diferentes.
  const av = compararEmpresas(
    e({ id: "1", nome: "Vale", website: "vale.com" }),
    e({ id: "2", nome: "Klabin", website: "klabin.com" }),
  );
  assert.equal(av.score, 0);
  assert.equal(av.conflitos.length, 0);
});

// ---------------------------------------------------------------------------
// Simulação — nada é gravado
// ---------------------------------------------------------------------------

test("sugere como principal quem tem mais vínculo comercial", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Alfa S.A." }),
    e({ id: "2", nome: "Alfa" }),
  ])[0];
  const p = sugerirEmpresaPrincipal(g, {
    "1": { contatos: 40, oportunidades: 2, negocios: 1 },
    "2": { contatos: 1, oportunidades: 0, negocios: 0 },
  });
  assert.equal(p.id, "1", "mover 40 contatos é mais arriscado que mover 1");
});

test("sem vínculo, desempata pelo cadastro mais antigo", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Alfa S.A.", created_at: "2026-05-01" }),
    e({ id: "2", nome: "Alfa", created_at: "2026-01-01" }),
  ])[0];
  assert.equal(sugerirEmpresaPrincipal(g).id, "2");
});

test("simularMesclagemEmpresas descreve o impacto sem executar nada", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Alfa S.A.", segmento: "Mineração" }),
    e({ id: "2", nome: "Alfa", segmento: "Siderurgia" }),
  ])[0];
  const imp = simularMesclagemEmpresas(g, "1", {
    "2": { contatos: 12, oportunidades: 3, negocios: 1 },
  });
  assert.equal(imp.principalId, "1");
  assert.deepEqual(imp.duplicadasIds, ["2"]);
  assert.equal(imp.contatosMovidos, 12);
  assert.equal(imp.oportunidadesMovidas, 3);
  assert.equal(imp.negociosMovidos, 1);
  const seg = imp.camposEmConflito.find((c) => c.campo === "Segmento");
  assert.ok(seg, "segmento divergente precisa exigir decisão humana");
  assert.equal(seg.valores.length, 2);
});

test("campo igual nos dois não vira conflito de mesclagem", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Alfa S.A.", segmento: "Mineração" }),
    e({ id: "2", nome: "Alfa", segmento: "Mineração" }),
  ])[0];
  const imp = simularMesclagemEmpresas(g, "1");
  assert.equal(
    imp.camposEmConflito.find((c) => c.campo === "Segmento"),
    undefined,
  );
});

test("o resumo conta grupos e empresas envolvidas", () => {
  const g = detectarDuplicadosEmpresas([
    e({ id: "1", nome: "Alfa S.A." }),
    e({ id: "2", nome: "Alfa" }),
    e({ id: "3", nome: "Beta Ltda" }),
    e({ id: "4", nome: "Beta" }),
  ]);
  const r = resumirDuplicadosEmpresas(g);
  assert.equal(r.grupos, 2);
  assert.equal(r.empresasEnvolvidas, 4);
});

test("toda classificação possível tem rótulo legível", () => {
  for (const k of ["confirmado", "provavel", "possivel", "ambiguo", "nao_duplicado"] as const) {
    assert.ok(LABEL_CLASSIFICACAO_EMPRESA[k]);
  }
});

test("nenhuma função do módulo muta a entrada", () => {
  const entrada = [
    e({ id: "1", nome: "Alfa S.A.", website: "alfa.com" }),
    e({ id: "2", nome: "Alfa", website: "alfa.com" }),
  ];
  const copia = JSON.parse(JSON.stringify(entrada));
  const g = detectarDuplicadosEmpresas(entrada);
  simularMesclagemEmpresas(g[0], "1");
  sugerirEmpresaPrincipal(g[0]);
  assert.deepEqual(JSON.parse(JSON.stringify(entrada)), copia);
});
