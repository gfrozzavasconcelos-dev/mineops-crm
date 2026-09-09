// ---------------------------------------------------------------------------
// TEXTOS OFICIAIS de CONVITE e ABORDAGEM (revisão de produto, 2026-09-05;
// CONVITE e ABORDAGEM revisados novamente em 2026-09-09).
//
// Trava o conteúdo aprovado pelo usuário em PT, o funcionamento dos
// placeholders e o limite de 300 caracteres da nota de conexão do LinkedIn.
//
// EN/ES continuam sendo a adaptação comercial anterior — não fizeram parte
// desta revisão, seguindo a mesma convenção registrada na correção de
// 2026-09-02 ("PT é o CONTEÚDO DEFINIDO PELO USUÁRIO [...] EN/ES NÃO fazem
// parte desta correção").
//
// Rodar: npx tsx --test src/lib/crm/mensagensOficiais.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TEMPLATE_MENSAGEM_CONEXAO_PADRAO,
  TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO,
  TEMPLATE_MENSAGEM_CONVITE_REUNIAO,
  gerarMensagemConexaoPadrao,
  gerarMensagemPrimeiroContato,
  cabeNaNotaDeConexao,
  LIMITE_NOTA_CONEXAO_LINKEDIN,
} from "./mensagens";

// Revisão de 2026-09-09: reintroduz "gargalos"/"testar cenários" (removidos
// em 2026-09-02) e explicita "parceira oficial na América Latina do SIMUL8,
// software de simulação da Minitab" — decisão de produto do usuário, texto
// preservado literalmente (nunca reescrito/resumido/otimizado).
const CONVITE_OFICIAL =
  "Olá, {NOME}! Vi sua atuação na {EMPRESA} e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?";

/** Texto oficial ANTERIOR (vigente entre 2026-09-02 e 2026-09-09) — mantido aqui só para provar que não sobrevive em nenhum template ativo. */
const CONVITE_OFICIAL_ANTERIOR =
  "Olá, {NOME}! Vi sua atuação na {EMPRESA} e gostaria de me apresentar. Represento a EC Projetos, parceira do SIMUL8 na América Latina. Utilizamos simulação para analisar operações, filas, estoques e capacidade, dimensionar recursos e apoiar decisões. Podemos nos conectar?";

// Revisão de 2026-09-09: acrescenta "nossos conhecimentos" em "agregar ao
// longo do tempo" — decisão de produto do usuário, texto preservado
// literalmente (nunca reescrito/resumido/otimizado).
const ABORDAGEM_OFICIAL =
  "Bom dia, {NOME}! Obrigado pela conexão. Tenho acompanhado o contexto da {EMPRESA} e acredito que podemos agregar nossos conhecimentos ao longo do tempo. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!";

/** Texto oficial ANTERIOR (vigente entre 2026-09-08 e 2026-09-09) — mantido aqui só para provar que não sobrevive em nenhum template ativo. */
const ABORDAGEM_OFICIAL_ANTERIOR =
  "Bom dia, {NOME}! Obrigado pela conexão. Tenho acompanhado o contexto da {EMPRESA} e acredito que podemos agregar ao longo do tempo. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!";

test("CONVITE: texto oficial em português, literal", () => {
  assert.equal(TEMPLATE_MENSAGEM_CONEXAO_PADRAO.Português, CONVITE_OFICIAL);
});

test("CONVITE: trechos explicitamente protegidos pelo pedido (2026-09-09) continuam intactos", () => {
  const texto = TEMPLATE_MENSAGEM_CONEXAO_PADRAO.Português;
  assert.ok(
    texto.includes(
      "parceira oficial na América Latina do SIMUL8, software de simulação da Minitab",
    ),
  );
  assert.ok(texto.includes("identificar gargalos, testar cenários e apoiar decisões"));
  assert.ok(texto.endsWith("Podemos nos conectar?"));
});

test("ABORDAGEM: texto oficial em português, literal", () => {
  assert.equal(TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO.Português, ABORDAGEM_OFICIAL);
});

test("ABORDAGEM: trechos explicitamente protegidos pelo pedido (2026-09-09) continuam intactos", () => {
  const texto = TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO.Português;
  assert.ok(texto.includes("agregar nossos conhecimentos ao longo do tempo"));
  assert.ok(texto.endsWith("Até mais!"));
});

test("placeholders {NOME} e {EMPRESA} são substituídos nos dois textos", () => {
  const convite = gerarMensagemConexaoPadrao({ nome: "Ana Souza", empresa: "Vale" });
  assert.ok(convite);
  assert.ok(convite.startsWith("Olá, Ana! Vi sua atuação na Vale e"));
  assert.ok(!convite.includes("{NOME}") && !convite.includes("{EMPRESA}"));

  const abordagem = gerarMensagemPrimeiroContato({ nome: "Diego Lima", empresa: "Aegea" });
  assert.ok(abordagem);
  assert.ok(abordagem.startsWith("Bom dia, Diego! Obrigado pela conexão."));
  assert.ok(abordagem.includes("contexto da Aegea"));
  assert.ok(!abordagem.includes("{NOME}") && !abordagem.includes("{EMPRESA}"));
});

test("sem empresa: nunca deixa '{EMPRESA}' nem 'na ' órfão no texto", () => {
  const convite = gerarMensagemConexaoPadrao({ nome: "Ana", empresa: null });
  assert.ok(convite);
  assert.ok(convite.includes("Vi sua atuação profissional"));
  assert.ok(!convite.includes("{EMPRESA}"));
});

// --- LIMITE DE 300 DA NOTA DE CONEXÃO --------------------------------------

test("o template de convite cabe no limite do LinkedIn", () => {
  assert.equal(LIMITE_NOTA_CONEXAO_LINKEDIN, 300);
  assert.ok(cabeNaNotaDeConexao(CONVITE_OFICIAL), `template tem ${CONVITE_OFICIAL.length}`);
});

test("nome e empresa reais não estouram o limite — e nada é truncado", () => {
  const casos: [string, string][] = [
    ["Ana", "Vale"],
    ["Guilherme", "Companhia Brasileira de Alumínio"],
    ["Maria Fernanda", "Mineração Usiminas"],
  ];
  for (const [nome, empresa] of casos) {
    const m = gerarMensagemConexaoPadrao({ nome, empresa });
    assert.ok(m, `${nome}/${empresa}`);
    assert.ok(cabeNaNotaDeConexao(m), `${nome}/${empresa} => ${m.length} caracteres`);
    // nunca truncado: termina na pontuação real do template
    assert.ok(m.endsWith("Podemos nos conectar?"), m.slice(-40));
  }
});

test("a folga que sobra para NOME + EMPRESA na nota de convite fica registrada", () => {
  // A copy aprovada é longa: o texto fixo já ocupa a maior parte dos 300
  // caracteres. Este teste torna a folga um número explícito — se uma revisão
  // futura acrescentar uma frase, ele quebra e mostra que empresas de nome
  // médio passariam a cair no fallback SEM_EMPRESA sem ninguém perceber.
  const fixo = CONVITE_OFICIAL.replace("{NOME}", "").replace("{EMPRESA}", "").length;
  const folga = LIMITE_NOTA_CONEXAO_LINKEDIN - fixo;
  assert.equal(fixo, 259, `o texto fixo do convite tem ${fixo} caracteres`);
  assert.equal(folga, 41, `sobram ${folga} caracteres para nome + empresa`);

  // Na prática: com um primeiro nome curto, empresa de até ~38 caracteres
  // ainda é citada; acima disso a mensagem continua íntegra, só deixa de
  // citar a empresa (fallback canônico, nunca truncamento).
  const citaEmpresa = (nome: string, empresa: string) =>
    Boolean(gerarMensagemConexaoPadrao({ nome, empresa })?.includes(empresa));
  assert.equal(citaEmpresa("Ana", "Companhia Brasileira de Alumínio"), true);
  assert.equal(citaEmpresa("Ana", "Mineração Rio do Norte Participações e Serviços"), false);
});

test("empresa absurdamente longa: cai na variante canônica SEM empresa, nunca em texto cortado", () => {
  const empresa =
    "Companhia Siderúrgica Nacional do Vale do Rio Doce e Participações Industriais Reunidas S.A.";
  const m = gerarMensagemConexaoPadrao({ nome: "Guilherme", empresa });
  assert.ok(m);
  assert.ok(cabeNaNotaDeConexao(m), `${m.length} caracteres`);
  assert.ok(!m.includes(empresa), "não pode citar a empresa que estourava o limite");
  assert.ok(m.includes("Vi sua atuação profissional"), "usa a variante canônica SEM_EMPRESA");
  assert.ok(m.endsWith("Podemos nos conectar?"), "texto íntegro, nunca truncado");
});

// --- O QUE NÃO PODE TER MUDADO ---------------------------------------------

test("CONVITE REUNIÃO permanece exatamente como estava — fora do escopo da revisão", () => {
  assert.equal(
    TEMPLATE_MENSAGEM_CONVITE_REUNIAO.Português,
    "Boa tarde, {NOME}! Na EC Projetos, usamos o SIMUL8 para desenvolver simulações operacionais que ajudam empresas como a {EMPRESA} a avaliar capacidade e apoiar decisões na implantação de projetos, expansão e dimensionamento de recursos. Você tem interesse numa breve conversa para que eu possa apresentar a utilidade do SIMUL8 em seu contexto?",
  );
});

test("nenhum template antigo continua ativo", () => {
  const todos = [
    TEMPLATE_MENSAGEM_CONEXAO_PADRAO.Português,
    TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO.Português,
  ].join(" ");
  assert.ok(!todos.includes("Usamos simulação operacional para apoiar decisões"));
  // Texto oficial ANTERIOR de ABORDAGEM (vigente 2026-09-08 a 2026-09-09) —
  // substituído nesta revisão, nunca deve sobreviver como template ativo.
  // "agregar ao longo do tempo" (sem "nossos conhecimentos" no meio) só
  // aparecia no texto antigo — não é substring do texto novo.
  assert.notEqual(TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO.Português, ABORDAGEM_OFICIAL_ANTERIOR);
  assert.ok(!todos.includes("agregar ao longo do tempo"));
  // Texto oficial anterior de CONVITE (vigente 2026-09-02 a 2026-09-09) —
  // substituído nesta revisão, nunca deve sobreviver como template ativo.
  assert.notEqual(TEMPLATE_MENSAGEM_CONEXAO_PADRAO.Português, CONVITE_OFICIAL_ANTERIOR);
  assert.ok(!todos.includes("parceira do SIMUL8 na América Latina. Utilizamos simulação"));
});
