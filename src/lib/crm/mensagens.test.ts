// ---------------------------------------------------------------------------
// Testes de src/lib/crm/mensagens.ts — detecção de idioma e geração de
// mensagens sugeridas (pedido de conexão / primeiro contato).
//
// Rodar: npx tsx --test src/lib/crm/mensagens.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectarIdiomaContato,
  gerarMensagensSugeridasContato,
  gerarMensagemConexaoPadrao,
  gerarMensagemPrimeiroContato,
  gerarMensagemConviteReuniao,
  interpolarTemplateSimples,
  primeiroNome,
  IDIOMAS_DISPONIVEIS,
  TEMPLATE_MENSAGEM_CONEXAO_PADRAO,
  TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA,
  TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO,
  TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_EMPRESA,
  TEMPLATE_MENSAGEM_CONVITE_REUNIAO,
  TEMPLATE_MENSAGEM_CONVITE_REUNIAO_SEM_EMPRESA,
} from "./mensagens";

test("IDIOMAS_DISPONIVEIS tem exatamente os 3 idiomas oferecidos no seletor", () => {
  assert.deepEqual(IDIOMAS_DISPONIVEIS, ["Português", "Espanhol", "Inglês"]);
});

test("detectarIdiomaContato: campo idioma do contato tem prioridade máxima", () => {
  assert.equal(detectarIdiomaContato({ idioma: "Inglês", pais: "Brasil" }), "Inglês");
});

test("detectarIdiomaContato: sem campo idioma, usa o país", () => {
  assert.equal(detectarIdiomaContato({ pais: "Chile" }), "Espanhol");
  assert.equal(detectarIdiomaContato({ pais: "Estados Unidos" }), "Inglês");
  assert.equal(detectarIdiomaContato({ pais: "Brasil" }), "Português");
});

test("detectarIdiomaContato: sem idioma/país, cai no fallback por empresa/observações/cargo", () => {
  assert.equal(detectarIdiomaContato({ empresa: "Mining Corp English Ltd" }), "Inglês");
});

test("detectarIdiomaContato: cargo em inglês é sinal de idioma mesmo sem país preenchido (caso real: Adrien Vlieghe/BESIX, cargo 'Technical Office Engineer')", () => {
  assert.equal(
    detectarIdiomaContato({ cargo: "Technical Office Engineer | BESIX ECAM - KUL - ICHEC" }),
    "Inglês",
  );
  assert.equal(detectarIdiomaContato({ cargo: "Project Manager" }), "Inglês");
  assert.equal(detectarIdiomaContato({ cargo: "Business Analyst" }), "Inglês");
});

test("detectarIdiomaContato: cargo em português continua reconhecido como Português (nunca falso positivo de inglês)", () => {
  assert.equal(detectarIdiomaContato({ cargo: "Engenheiro de Processos" }), "Português");
  assert.equal(detectarIdiomaContato({ cargo: "Gerente de Projetos" }), "Português");
});

test("detectarIdiomaContato: idioma='Português' (default de importação, 100% dos contatos reais) NUNCA trava a detecção — cargo em inglês vence (decisão explícita do usuário nesta tarefa)", () => {
  assert.equal(
    detectarIdiomaContato({
      idioma: "Português",
      pais: null,
      cargo: "Technical Office Engineer | BESIX ECAM - KUL - ICHEC",
    }),
    "Inglês",
  );
});

test("detectarIdiomaContato: idioma='Inglês'/'Espanhol' explícito (nunca o default) continua com prioridade máxima, mesmo com cargo em outro idioma", () => {
  assert.equal(
    detectarIdiomaContato({ idioma: "Inglês", cargo: "Engenheiro de Processos" }),
    "Inglês",
  );
  assert.equal(
    detectarIdiomaContato({ idioma: "Espanhol", cargo: "Technical Office Engineer" }),
    "Espanhol",
  );
});

test("detectarIdiomaContato: nenhum indício em nenhum campo cai no fallback final Português", () => {
  assert.equal(detectarIdiomaContato({}), "Português");
});

test("gerarMensagensSugeridasContato: sem idiomaForcado, detecta automaticamente a partir do contato (afeta idioma, conexão E primeiro contato)", () => {
  const msg = gerarMensagensSugeridasContato({
    nome: "João Silva",
    pais: "Brasil",
    empresa: "Vale",
  });
  assert.equal(msg.idioma, "Português");
  assert.equal(
    msg.mensagemConexao,
    "Olá, João! Vi sua atuação na Vale e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?",
  );
});

test("gerarMensagensSugeridasContato: mensagemConexao varia por idioma — mesmo CONTEÚDO (nome + empresa, nunca setor), traduzido nos 3 idiomas oficiais", () => {
  const pt = gerarMensagensSugeridasContato({ nome: "João Silva", empresa: "Vale" }, "Português");
  const en = gerarMensagensSugeridasContato({ nome: "João Silva", empresa: "Vale" }, "Inglês");
  const es = gerarMensagensSugeridasContato({ nome: "João Silva", empresa: "Vale" }, "Espanhol");
  assert.notEqual(pt.mensagemConexao, en.mensagemConexao);
  assert.notEqual(pt.mensagemConexao, es.mensagemConexao);
  assert.match(en.mensagemConexao, /Hello, João! I saw your work at Vale/);
  assert.match(es.mensagemConexao, /¡Hola, João! Vi su trayectoria en Vale/);
  assert.equal(en.idioma, "Inglês");
  assert.notEqual(en.mensagemPrimeiroContato, pt.mensagemPrimeiroContato);
});

test("gerarMensagensSugeridasContato: sem nome, usa a saudação genérica sem quebrar, no idioma correto (fallback defensivo — nome é obrigatório em contatos.nome na prática)", () => {
  const msg = gerarMensagensSugeridasContato({ nome: null, empresa: "Vale" }, "Português");
  assert.equal(
    msg.mensagemConexao,
    "Olá! Vi sua atuação profissional e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?",
  );
});

test("(2026-08-20) gerarMensagensSugeridasContato: mensagemPrimeiroContato agora É a mensagem de abordagem/nutrição, interpolando nome (e empresa, quando houver) — modelo anterior (direto, sem interpolação) virou TEMPLATE_MENSAGEM_CONVITE_REUNIAO", () => {
  const comNome = gerarMensagensSugeridasContato({ nome: "Maria", empresa: "Vale" }, "Português");
  const semNome = gerarMensagensSugeridasContato({ nome: null, empresa: "Vale" }, "Português");
  assert.notEqual(comNome.mensagemPrimeiroContato, semNome.mensagemPrimeiroContato);
  assert.match(comNome.mensagemPrimeiroContato, /Bom dia, Maria!/);
  assert.match(comNome.mensagemPrimeiroContato, /da Vale/);
});

// ---------------------------------------------------------------------------
// Mensagem PADRÃO de pedido de conexão (gerarMensagemConexaoPadrao) — decisão
// de produto de 2026-08-19: nome + empresa (nunca setor), traduzida em PT/ES/EN.
// ---------------------------------------------------------------------------

test("primeiroNome: extrai o primeiro token, ignora sobrenome/sufixos", () => {
  assert.equal(primeiroNome("Adrien Vlieghe"), "Adrien");
  assert.equal(primeiroNome("João Silva"), "João");
  assert.equal(primeiroNome("  Maria   Clara  "), "Maria");
});

test("primeiroNome: preserva acentos e caracteres internacionais", () => {
  assert.equal(primeiroNome("José Ángel Núñez"), "José");
  assert.equal(primeiroNome("François Müller"), "François");
});

test("primeiroNome: nome ausente/vazio nunca lança, devolve string vazia", () => {
  assert.equal(primeiroNome(null), "");
  assert.equal(primeiroNome(undefined), "");
  assert.equal(primeiroNome("   "), "");
});

test("interpolarTemplateSimples: substitui todos os placeholders, sem deixar {CHAVE} nenhum para trás", () => {
  const resultado = interpolarTemplateSimples(TEMPLATE_MENSAGEM_CONEXAO_PADRAO.Português, {
    NOME: "Adrien",
    EMPRESA: "BESIX",
  });
  assert.ok(!resultado.includes("{NOME}"), "não deveria sobrar {NOME}");
  assert.ok(!resultado.includes("{EMPRESA}"), "não deveria sobrar {EMPRESA}");
});

test("interpolarTemplateSimples: token sem valor correspondente é preservado (nunca produz string vazia inesperada)", () => {
  assert.equal(interpolarTemplateSimples("Olá {NOME}", {}), "Olá {NOME}");
});

test("gerarMensagemConexaoPadrao: Adrien Vlieghe + BESIX + Português -> texto EXATAMENTE o esperado (caso de referência do produto)", () => {
  const msg = gerarMensagemConexaoPadrao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Português");
  assert.equal(
    msg,
    "Olá, Adrien! Vi sua atuação na BESIX e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?",
  );
});

test("gerarMensagemConexaoPadrao: mesmo caso, em Inglês e Espanhol — conteúdo equivalente, idioma correto", () => {
  const en = gerarMensagemConexaoPadrao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Inglês");
  const es = gerarMensagemConexaoPadrao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Espanhol");
  assert.equal(
    en,
    "Hello, Adrien! I saw your work at BESIX and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a simulation software from Minitab. Simulation helps identify bottlenecks, test scenarios, and support decisions. Can we connect?",
  );
  assert.equal(
    es,
    "¡Hola, Adrien! Vi su trayectoria en BESIX y me gustaría presentarme. Represento a EC Projetos, socio oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?",
  );
});

test("gerarMensagemConexaoPadrao: default de idioma é Português quando não especificado (segurança de tipo, defensivo)", () => {
  const msg = gerarMensagemConexaoPadrao({ nome: "Adrien Vlieghe", empresa: "BESIX" });
  assert.match(msg ?? "", /^Olá, Adrien!/);
});

test("gerarMensagemConexaoPadrao: usa só o primeiro nome, nunca o nome completo", () => {
  const msg = gerarMensagemConexaoPadrao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Português");
  assert.ok(msg?.startsWith("Olá, Adrien!"));
  assert.ok(!msg?.includes("Vlieghe"));
});

test("gerarMensagemConexaoPadrao: preserva acentos/caracteres internacionais no nome e na empresa", () => {
  const msg = gerarMensagemConexaoPadrao(
    { nome: "José Ángel Núñez", empresa: "Mineração São João" },
    "Português",
  );
  assert.equal(
    msg,
    "Olá, José! Vi sua atuação na Mineração São João e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?",
  );
});

test("gerarMensagemConexaoPadrao: empresa ausente -> frase natural sem empresa (nunca 'na {EMPRESA}' nem placeholder cru), no idioma pedido", () => {
  const msg = gerarMensagemConexaoPadrao({ nome: "Adrien Vlieghe", empresa: null }, "Português");
  assert.equal(msg, TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA.Português.replace("{NOME}", "Adrien"));
  assert.ok(!msg?.includes("{EMPRESA}"));

  const msgEn = gerarMensagemConexaoPadrao({ nome: "Adrien Vlieghe", empresa: null }, "Inglês");
  assert.equal(msgEn, TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA.Inglês.replace("{NOME}", "Adrien"));
});

test("gerarMensagemConexaoPadrao: empresa string vazia/só espaço tem o mesmo tratamento de ausente", () => {
  assert.equal(
    gerarMensagemConexaoPadrao({ nome: "Adrien", empresa: "" }, "Português"),
    gerarMensagemConexaoPadrao({ nome: "Adrien", empresa: null }, "Português"),
  );
  assert.equal(
    gerarMensagemConexaoPadrao({ nome: "Adrien", empresa: "   " }, "Português"),
    gerarMensagemConexaoPadrao({ nome: "Adrien", empresa: null }, "Português"),
  );
});

test("gerarMensagemConexaoPadrao: nome ausente -> null, nunca mensagem quebrada (undefined/placeholder cru)", () => {
  assert.equal(gerarMensagemConexaoPadrao({ nome: null, empresa: "BESIX" }, "Português"), null);
  assert.equal(gerarMensagemConexaoPadrao({ nome: "", empresa: "BESIX" }, "Português"), null);
  assert.equal(gerarMensagemConexaoPadrao({ nome: "   ", empresa: "BESIX" }, "Português"), null);
});

// ---------------------------------------------------------------------------
// Mensagem de ABORDAGEM pós-aceite (gerarMensagemPrimeiroContato) — modelo
// substituído em 2026-08-20, a pedido explícito do usuário: nome + empresa
// (nunca setor), traduzida em PT/ES/EN. Botão "Copiar abordagem" na extensão.
// ---------------------------------------------------------------------------

test("gerarMensagemPrimeiroContato: Adrien Vlieghe + BESIX + Português -> texto EXATAMENTE o esperado (caso de referência do produto)", () => {
  const msg = gerarMensagemPrimeiroContato(
    { nome: "Adrien Vlieghe", empresa: "BESIX" },
    "Português",
  );
  assert.equal(
    msg,
    "Bom dia, Adrien! Obrigado pela conexão. Tenho acompanhado o contexto da BESIX e acredito que podemos agregar nossos conhecimentos ao longo do tempo. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
  );
});

// Caso EXATO pedido pelo produto (2026-09-02, correção pontual — revisão
// final de produto) — texto canônico fornecido pelo usuário, travado literalmente.
test("gerarMensagemPrimeiroContato: TESTE EXATO do produto — Diego / Aegea Saneamento / Português", () => {
  const msg = gerarMensagemPrimeiroContato(
    { nome: "Diego", empresa: "Aegea Saneamento" },
    "Português",
  );
  assert.equal(
    msg,
    "Bom dia, Diego! Obrigado pela conexão. Tenho acompanhado o contexto da Aegea Saneamento e acredito que podemos agregar nossos conhecimentos ao longo do tempo. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
  );
});

test("gerarMensagemPrimeiroContato: mesmo caso, em Inglês e Espanhol — conteúdo equivalente, idioma correto", () => {
  const en = gerarMensagemPrimeiroContato({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Inglês");
  const es = gerarMensagemPrimeiroContato({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Espanhol");
  assert.match(en ?? "", /^Good morning, Adrien!/);
  assert.match(en ?? "", /of BESIX/);
  assert.match(es ?? "", /^¡Buenos días, Adrien!/);
  assert.match(es ?? "", /de BESIX/);
});

test("gerarMensagemPrimeiroContato: usa só o primeiro nome, nunca o nome completo", () => {
  const msg = gerarMensagemPrimeiroContato(
    { nome: "Adrien Vlieghe", empresa: "BESIX" },
    "Português",
  );
  assert.ok(msg?.startsWith("Bom dia, Adrien!"));
  assert.ok(!msg?.includes("Vlieghe"));
});

test("gerarMensagemPrimeiroContato: empresa ausente -> frase natural sem empresa (nunca 'da {EMPRESA}' nem placeholder cru), no idioma pedido", () => {
  const msg = gerarMensagemPrimeiroContato({ nome: "Adrien Vlieghe", empresa: null }, "Português");
  assert.equal(
    msg,
    TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_EMPRESA.Português.replace("{NOME}", "Adrien"),
  );
  assert.ok(!msg?.includes("{EMPRESA}"));
  assert.ok(!msg?.includes("setor e da"));
});

test("gerarMensagemPrimeiroContato: empresa string vazia/só espaço tem o mesmo tratamento de ausente", () => {
  assert.equal(
    gerarMensagemPrimeiroContato({ nome: "Adrien", empresa: "" }, "Português"),
    gerarMensagemPrimeiroContato({ nome: "Adrien", empresa: null }, "Português"),
  );
});

test("gerarMensagemPrimeiroContato: nome ausente -> null, nunca mensagem quebrada", () => {
  assert.equal(gerarMensagemPrimeiroContato({ nome: null, empresa: "BESIX" }, "Português"), null);
  assert.equal(gerarMensagemPrimeiroContato({ nome: "", empresa: "BESIX" }, "Português"), null);
});

test("interpolarTemplateSimples: aplicado a TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO não deixa {CHAVE} nenhum para trás", () => {
  const resultado = interpolarTemplateSimples(TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO.Português, {
    NOME: "Adrien",
    EMPRESA: "BESIX",
  });
  assert.ok(!resultado.includes("{NOME}"));
  assert.ok(!resultado.includes("{EMPRESA}"));
});

// ---------------------------------------------------------------------------
// "Convite Reunião" (gerarMensagemConviteReuniao) — modelo ANTERIOR de
// primeiro contato pós-aceite (2026-08-19), promovido a mensagem própria em
// 2026-08-20. Pedido explícito do usuário (2026-08-24): passou a interpolar
// nome + empresa, mesmo padrão de gerarMensagemPrimeiroContato. Botão
// "Copiar Convite Reunião" na extensão.
// ---------------------------------------------------------------------------

test("gerarMensagemConviteReuniao: Adrien Vlieghe + BESIX + Português -> texto EXATAMENTE o esperado (caso de referência do produto)", () => {
  const msg = gerarMensagemConviteReuniao(
    { nome: "Adrien Vlieghe", empresa: "BESIX" },
    "Português",
  );
  assert.equal(
    msg,
    "Boa tarde, Adrien! Na EC Projetos, usamos o SIMUL8 para desenvolver simulações operacionais que ajudam empresas como a BESIX a avaliar capacidade e apoiar decisões na implantação de projetos, expansão e dimensionamento de recursos. Você tem interesse numa breve conversa para que eu possa apresentar a utilidade do SIMUL8 em seu contexto?",
  );
});

// Caso EXATO pedido pelo produto (2026-09-02, correção pontual — revisão
// final de produto, substitui a versão anterior desta mesma tarefa que
// incluía referências de mercado) — texto canônico fornecido pelo usuário,
// travado literalmente.
test("gerarMensagemConviteReuniao: TESTE EXATO do produto — Diego / Aegea Saneamento / Português", () => {
  const msg = gerarMensagemConviteReuniao(
    { nome: "Diego", empresa: "Aegea Saneamento" },
    "Português",
  );
  assert.equal(
    msg,
    "Boa tarde, Diego! Na EC Projetos, usamos o SIMUL8 para desenvolver simulações operacionais que ajudam empresas como a Aegea Saneamento a avaliar capacidade e apoiar decisões na implantação de projetos, expansão e dimensionamento de recursos. Você tem interesse numa breve conversa para que eu possa apresentar a utilidade do SIMUL8 em seu contexto?",
  );
});

test("gerarMensagemConviteReuniao: mesmo caso, em Inglês e Espanhol — conteúdo equivalente, idioma correto", () => {
  const en = gerarMensagemConviteReuniao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Inglês");
  const es = gerarMensagemConviteReuniao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Espanhol");
  assert.match(en ?? "", /^Good afternoon, Adrien!/);
  assert.match(en ?? "", /like BESIX/);
  assert.match(es ?? "", /^¡Buenas tardes, Adrien!/);
  assert.match(es ?? "", /como BESIX/);
});

test("gerarMensagemConviteReuniao: usa só o primeiro nome, nunca o nome completo", () => {
  const msg = gerarMensagemConviteReuniao(
    { nome: "Adrien Vlieghe", empresa: "BESIX" },
    "Português",
  );
  assert.ok(msg?.startsWith("Boa tarde, Adrien!"));
  assert.ok(!msg?.includes("Vlieghe"));
});

// Correção pontual de 2026-09-02: PT NUNCA mais cita empresas de referência
// (Cargill/BAMIN/CBA/Arcelor Mittal) — exigência explícita do produto. EN/ES
// não fazem parte desta correção e continuam com as referências já existentes.
test("gerarMensagemConviteReuniao: PT NUNCA cita empresas de referência (Cargill/BAMIN/CBA/Arecelor Mittal) nem qualquer outra empresa", () => {
  const msg =
    gerarMensagemConviteReuniao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Português") ?? "";
  for (const naoDeveAparecer of [
    "Cargill",
    "BAMIN",
    "CBA",
    "Arecelor Mittal",
    "ArcelorMittal",
    "Suzano",
    "Arauco",
    "Bracell",
    "Portocel",
  ]) {
    assert.ok(
      !msg.includes(naoDeveAparecer),
      `"${naoDeveAparecer}" não deveria aparecer no PT — não faz parte do texto aprovado`,
    );
  }
});

// Revisão de 2026-09-10: EN/ES viraram TRADUÇÃO FIEL do PT (que nunca citou
// essas empresas) — a antiga "adaptação comercial" que mantinha Cargill/
// BAMIN/CBA/ArcelorMittal só em EN/ES foi removida; equivalência de conteúdo
// com PT agora vale para os 3 idiomas, não só para PT.
test("gerarMensagemConviteReuniao: EN/ES NUNCA citam empresas de referência (Cargill/BAMIN/CBA/ArcelorMittal) — mesma regra do PT, tradução fiel", () => {
  const en =
    gerarMensagemConviteReuniao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Inglês") ?? "";
  const es =
    gerarMensagemConviteReuniao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, "Espanhol") ?? "";
  for (const player of ["Cargill", "BAMIN", "CBA", "ArcelorMittal"]) {
    assert.ok(!en.includes(player), `EN não deveria mais citar "${player}"`);
    assert.ok(!es.includes(player), `ES não deveria mais citar "${player}"`);
  }
});

test("gerarMensagemConviteReuniao: empresa ausente -> frase natural sem empresa (nunca placeholder cru), no idioma pedido", () => {
  const msg = gerarMensagemConviteReuniao({ nome: "Adrien Vlieghe", empresa: null }, "Português");
  assert.equal(
    msg,
    TEMPLATE_MENSAGEM_CONVITE_REUNIAO_SEM_EMPRESA.Português.replace("{NOME}", "Adrien"),
  );
  assert.ok(!msg?.includes("{EMPRESA}"));
  assert.ok(!msg?.includes("empresas como a"));
  assert.ok(
    !msg?.includes("Cargill"),
    "PT nunca cita empresas de referência, com ou sem empresa resolvida",
  );
});

test("gerarMensagemConviteReuniao: empresa string vazia/só espaço tem o mesmo tratamento de ausente", () => {
  assert.equal(
    gerarMensagemConviteReuniao({ nome: "Adrien", empresa: "" }, "Português"),
    gerarMensagemConviteReuniao({ nome: "Adrien", empresa: null }, "Português"),
  );
});

test("gerarMensagemConviteReuniao: nome ausente -> null, nunca mensagem quebrada", () => {
  assert.equal(gerarMensagemConviteReuniao({ nome: null, empresa: "BESIX" }, "Português"), null);
  assert.equal(gerarMensagemConviteReuniao({ nome: "", empresa: "BESIX" }, "Português"), null);
});
