// ---------------------------------------------------------------------------
// EQUIVALÊNCIA entre o CRM e a extensão Chrome para a mensagem PADRÃO de
// pedido de conexão do LinkedIn (botão "Copiar convite") e para a detecção
// de idioma (PT/ES/EN) que escolhe o texto certo.
//
// A extensão NÃO deve ter uma segunda cópia divergente do template nem da
// régua de idioma — este teste roda os mesmos casos (incluindo o de
// referência do produto, Adrien Vlieghe / BESIX, nos 3 idiomas) pelos dois
// lados e exige resultado IDÊNTICO. Se alguém mudar o template/keywords em
// src/lib/crm/mensagens.ts e esquecer de rodar `npm run sync:extension-mensagens`,
// este teste quebra — mesma rede de segurança de modeloComercialSync.test.ts.
// ---------------------------------------------------------------------------
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import {
  gerarMensagemConexaoPadrao,
  gerarMensagemPrimeiroContato,
  gerarMensagemConviteReuniao,
  primeiroNome,
  detectarIdiomaContato,
  IDIOMAS_DISPONIVEIS,
} from "./mensagens";
import {
  lerFonteDeMensagens,
  gerarBlocoLinkedinUtils,
  substituirBlocoGerado,
  MARCADOR_INICIO,
  MARCADOR_FIM,
} from "../../../scripts/mensagensSync";
import { formatarComoArtefato } from "../../../scripts/escreverFormatado";

const raiz = path.resolve(import.meta.dirname, "..", "..", "..");
const caminhoEspelho = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");
const fonte = readFileSync(caminhoEspelho, "utf8");

const ctx = vm.createContext({ console });
vm.runInContext(fonte, ctx, { filename: "linkedin-utils.js" });
const ext = ctx as unknown as {
  gerarMensagemConexaoPadraoExt: (
    dados: { nome?: string | null; empresa?: string | null },
    idioma?: string,
  ) => string | null;
  gerarMensagemPrimeiroContatoExt: (
    dados: { nome?: string | null; empresa?: string | null },
    idioma?: string,
  ) => string | null;
  gerarMensagemConviteReuniaoExt: (
    dados: { nome?: string | null; empresa?: string | null },
    idioma?: string,
  ) => string | null;
  primeiroNomeExt: (nome?: string | null) => string;
  detectarIdiomaContatoExt: (contato: {
    idioma?: string | null;
    pais?: string | null;
    empresa?: string | null;
    observacoes?: string | null;
    cargo?: string | null;
  }) => string;
};

const CASOS: { nome: string | null; empresa: string | null }[] = [
  { nome: "Adrien Vlieghe", empresa: "BESIX" },
  { nome: "João Silva", empresa: "Vale" },
  { nome: "José Ángel Núñez", empresa: "Mineração São João" },
  { nome: "François Müller", empresa: null },
  { nome: "Maria Clara Souza", empresa: "" },
  { nome: null, empresa: "BESIX" },
  { nome: "", empresa: "BESIX" },
  { nome: "   ", empresa: "BESIX" },
  { nome: "Ana", empresa: "   " },
];

test("gerarMensagemConexaoPadraoExt (extensão) produz EXATAMENTE o mesmo texto que gerarMensagemConexaoPadrao (CRM), caso a caso e nos 3 idiomas", () => {
  for (const idioma of IDIOMAS_DISPONIVEIS) {
    for (const caso of CASOS) {
      assert.equal(
        ext.gerarMensagemConexaoPadraoExt(caso, idioma),
        gerarMensagemConexaoPadrao(caso, idioma),
        `divergência para nome=${JSON.stringify(caso.nome)} empresa=${JSON.stringify(caso.empresa)} idioma=${idioma}`,
      );
    }
  }
});

test("gerarMensagemPrimeiroContatoExt (extensão) produz EXATAMENTE o mesmo texto que gerarMensagemPrimeiroContato (CRM), caso a caso e nos 3 idiomas", () => {
  for (const idioma of IDIOMAS_DISPONIVEIS) {
    for (const caso of CASOS) {
      assert.equal(
        ext.gerarMensagemPrimeiroContatoExt(caso, idioma),
        gerarMensagemPrimeiroContato(caso, idioma),
        `divergência para nome=${JSON.stringify(caso.nome)} empresa=${JSON.stringify(caso.empresa)} idioma=${idioma}`,
      );
    }
  }
});

test("gerarMensagemConviteReuniaoExt (extensão) produz EXATAMENTE o mesmo texto que gerarMensagemConviteReuniao (CRM), caso a caso e nos 3 idiomas", () => {
  for (const idioma of IDIOMAS_DISPONIVEIS) {
    for (const caso of CASOS) {
      assert.equal(
        ext.gerarMensagemConviteReuniaoExt(caso, idioma),
        gerarMensagemConviteReuniao(caso, idioma),
        `divergência para nome=${JSON.stringify(caso.nome)} empresa=${JSON.stringify(caso.empresa)} idioma=${idioma}`,
      );
    }
  }
});

test("primeiroNomeExt (extensão) produz EXATAMENTE o mesmo resultado que primeiroNome (CRM)", () => {
  const nomes = ["Adrien Vlieghe", "José Ángel Núñez", "  Maria   Clara  ", "", null, undefined];
  for (const nome of nomes) {
    assert.equal(ext.primeiroNomeExt(nome as never), primeiroNome(nome as never));
  }
});

test("detectarIdiomaContatoExt (extensão) produz EXATAMENTE o mesmo idioma que detectarIdiomaContato (CRM), incluindo a heurística de cargo em inglês", () => {
  const CASOS_IDIOMA = [
    { cargo: "Technical Office Engineer | BESIX ECAM - KUL - ICHEC" },
    { cargo: "Project Manager" },
    { cargo: "Engenheiro de Processos" },
    { empresa: "Mining Corp English Ltd" },
    { empresa: "Constanta Industrial Ltda" },
    {
      idioma: "Português",
      pais: null,
      cargo: "Technical Office Engineer | BESIX ECAM - KUL - ICHEC",
    },
    { idioma: "Inglês", cargo: "Engenheiro de Processos" },
    {},
  ];
  for (const caso of CASOS_IDIOMA) {
    assert.equal(
      ext.detectarIdiomaContatoExt(caso),
      detectarIdiomaContato(caso),
      `divergência de idioma para ${JSON.stringify(caso)}`,
    );
  }
});

test("caso de referência do produto (Adrien Vlieghe / BESIX) nos 3 idiomas: CRM e extensão concordam no texto exato", () => {
  const esperados: Record<string, string> = {
    Português:
      "Olá, Adrien! Vi sua atuação na BESIX e gostaria de me conectar. Represento a EC Projetos, consultoria nas áreas de engenharia, economia e sustentabilidade para projetos estruturantes, e parceira oficial na América Latina do SIMUL8, software de simulação da Minitab.",
    Inglês:
      "Hello, Adrien! I saw your work at BESIX and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a simulation software from Minitab. Simulation helps identify bottlenecks, test scenarios, and support decisions. Can we connect?",
    Espanhol:
      "¡Hola, Adrien! Vi su trayectoria en BESIX y me gustaría presentarme. Represento a EC Projetos, socio oficial de SIMUL8 en América Latina, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectar?",
  };
  for (const idioma of IDIOMAS_DISPONIVEIS) {
    assert.equal(
      gerarMensagemConexaoPadrao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, idioma),
      esperados[idioma],
    );
    assert.equal(
      ext.gerarMensagemConexaoPadraoExt({ nome: "Adrien Vlieghe", empresa: "BESIX" }, idioma),
      esperados[idioma],
    );
  }
  // Caso real que motivou o ajuste: cargo em inglês -> detecta Inglês -> mensagem em inglês, dos dois lados.
  const idiomaDetectado = detectarIdiomaContato({
    cargo: "Technical Office Engineer | BESIX ECAM - KUL - ICHEC",
  });
  assert.equal(idiomaDetectado, "Inglês");
  assert.equal(
    ext.detectarIdiomaContatoExt({ cargo: "Technical Office Engineer | BESIX ECAM - KUL - ICHEC" }),
    "Inglês",
  );
});

test("(2026-08-20) caso de referência do produto (Adrien Vlieghe / BESIX) para a mensagem de ABORDAGEM pós-aceite, nos 3 idiomas: CRM e extensão concordam no texto exato", () => {
  const esperados: Record<string, string> = {
    Português:
      "Olá, Adrien! Obrigado pela conexão. Tenho acompanhado o contexto da BESIX e acredito que existe sinergia nas nossas áreas de atuação. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!",
    Inglês:
      "Good morning, Adrien! Thank you for connecting. I've been following the context of BESIX and believe we can add value by sharing our knowledge over time. I'd like to take the opportunity to share a brief material about SIMUL8, which we use to simulate operations, queues and inventories, assess capacity, size resources, and support decisions related to project implementation and expansion. If it makes sense, I'm available to talk. All the best!",
    Espanhol:
      "¡Buenos días, Adrien! Gracias por la conexión. He estado siguiendo el contexto de BESIX y creo que podemos aportar nuestros conocimientos a lo largo del tiempo. Aprovecho para compartir un breve material sobre SIMUL8, que utilizamos para simular operaciones, colas e inventarios, evaluar capacidad, dimensionar recursos y apoyar decisiones de implantación y expansión de proyectos. Si tiene sentido, quedo a disposición para conversar. ¡Hasta luego!",
  };
  for (const idioma of IDIOMAS_DISPONIVEIS) {
    assert.equal(
      gerarMensagemPrimeiroContato({ nome: "Adrien Vlieghe", empresa: "BESIX" }, idioma),
      esperados[idioma],
    );
    assert.equal(
      ext.gerarMensagemPrimeiroContatoExt({ nome: "Adrien Vlieghe", empresa: "BESIX" }, idioma),
      esperados[idioma],
    );
  }
});

// Caso EXATO pedido pelo produto (2026-09-02, correção pontual — revisão
// final) para ABORDAGEM — travado nos dois lados (CRM + extensão).
test('TESTE EXATO do produto (Diego / Aegea Saneamento / Português) para "Abordagem": CRM e extensão concordam no texto exato', () => {
  const esperado =
    "Olá, Diego! Obrigado pela conexão. Tenho acompanhado o contexto da Aegea Saneamento e acredito que existe sinergia nas nossas áreas de atuação. Aproveito para compartilhar um material breve sobre o SIMUL8, que utilizamos para simular operações, filas e estoques, avaliar capacidade, dimensionar recursos e apoiar decisões de implantação e expansão de projetos. Caso faça sentido, fico à disposição para conversar. Até mais!";
  assert.equal(
    gerarMensagemPrimeiroContato({ nome: "Diego", empresa: "Aegea Saneamento" }, "Português"),
    esperado,
  );
  assert.equal(
    ext.gerarMensagemPrimeiroContatoExt(
      { nome: "Diego", empresa: "Aegea Saneamento" },
      "Português",
    ),
    esperado,
  );
});

test('(2026-09-16) caso de referência do produto (Adrien Vlieghe / BESIX) para o "Convite Reunião", nos 3 idiomas: CRM e extensão concordam no texto exato', () => {
  const esperados: Record<string, string> = {
    Português:
      "Olá, Adrien! Temos modelado plantas industriais e terminais para antecipar filas e gargalos na recepção, expedição, produção e armazenagem. Já fizemos isso na Vale, CBA, BAMIN, Cargill, ArcelorMittal, Suzano e em alguns dos maiores terminais de contêineres do Brasil.\n\nVocê teria disponibilidade para agendar uma conversa nos próximos dias? Te mostro como a simulação funciona na prática e a gente vê onde ela entra nas suas atividades e o que dá para ganhar com isso.\n\nFico no aguardo!",
    Inglês:
      "Good afternoon, Adrien! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies like BESIX assess capacity and support decisions related to project implementation, expansion, and resource sizing. Would you be interested in a brief conversation so I can present the usefulness of SIMUL8 in your context?",
    Espanhol:
      "¡Buenas tardes, Adrien! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operativas que ayudan a empresas como BESIX a evaluar capacidad y apoyar decisiones en la implantación de proyectos, expansión y dimensionamiento de recursos. ¿Tiene interés en una breve conversación para que pueda presentarle la utilidad de SIMUL8 en su contexto?",
  };
  for (const idioma of IDIOMAS_DISPONIVEIS) {
    assert.equal(
      gerarMensagemConviteReuniao({ nome: "Adrien Vlieghe", empresa: "BESIX" }, idioma),
      esperados[idioma],
    );
    assert.equal(
      ext.gerarMensagemConviteReuniaoExt({ nome: "Adrien Vlieghe", empresa: "BESIX" }, idioma),
      esperados[idioma],
    );
  }
});

// Caso EXATO pedido pelo produto — travado nos dois lados (CRM + extensão).
// Texto aprovado em 2026-09-16 não referencia a empresa do contato, então o
// resultado é o mesmo com ou sem "Aegea Saneamento" resolvida.
test('TESTE EXATO do produto (Diego / Aegea Saneamento / Português) para "Convite Reunião": CRM e extensão concordam no texto exato', () => {
  const esperado =
    "Olá, Diego! Temos modelado plantas industriais e terminais para antecipar filas e gargalos na recepção, expedição, produção e armazenagem. Já fizemos isso na Vale, CBA, BAMIN, Cargill, ArcelorMittal, Suzano e em alguns dos maiores terminais de contêineres do Brasil.\n\nVocê teria disponibilidade para agendar uma conversa nos próximos dias? Te mostro como a simulação funciona na prática e a gente vê onde ela entra nas suas atividades e o que dá para ganhar com isso.\n\nFico no aguardo!";
  assert.equal(
    gerarMensagemConviteReuniao({ nome: "Diego", empresa: "Aegea Saneamento" }, "Português"),
    esperado,
  );
  assert.equal(
    ext.gerarMensagemConviteReuniaoExt({ nome: "Diego", empresa: "Aegea Saneamento" }, "Português"),
    esperado,
  );
});

// Comparação contra o ARTEFATO FINAL, não contra a saída crua do gerador
// (auditoria técnica, 2026-09-10): desde que `sync:extension-*` passou a
// gravar já formatado pelo Prettier (`escreverFormatado`, corrige o
// ping-pong gerador↔formatador que mantinha `npm run lint` vermelho), o
// texto no disco é `substituirBlocoGerado(...)` DEPOIS do Prettier. Comparar
// com `gerarBlocoLinkedinUtils()` puro passaria a falhar só por formatação.
// Comparar o arquivo INTEIRO com o resultado do mesmo pipeline do sync é mais
// forte que a versão anterior: pega bloco defasado E edição manual dentro do
// bloco, sem depender de estilo.
test("linkedin-utils.js é exatamente o que `npm run sync:extension-mensagens` produziria agora", async () => {
  const inicio = fonte.indexOf(MARCADOR_INICIO);
  const fimMarcador = fonte.indexOf(MARCADOR_FIM);
  assert.ok(
    inicio !== -1 && fimMarcador !== -1,
    "marcadores MENSAGENS:GENERATED não encontrados em linkedin-utils.js",
  );
  const esperado = await formatarComoArtefato(
    caminhoEspelho,
    substituirBlocoGerado(fonte, gerarBlocoLinkedinUtils(lerFonteDeMensagens())),
  );
  assert.equal(fonte, esperado, "rode `npm run sync:extension-mensagens`");
});
