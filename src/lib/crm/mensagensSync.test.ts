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
  MARCADOR_INICIO,
  MARCADOR_FIM,
} from "../../../scripts/mensagensSync";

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
      "Olá, Adrien! Vi sua atuação na BESIX e gostaria de me apresentar. Represento a EC Projetos, parceira oficial na América Latina do SIMUL8, software de simulação da Minitab. A simulação ajuda a identificar gargalos, testar cenários e apoiar decisões. Podemos nos conectar?",
    Inglês:
      "Hello, Adrien! I saw your work at BESIX and would like to introduce myself. I represent EC Projetos, SIMUL8's official partner in Latin America, a Minitab simulation software. Simulation helps identify bottlenecks, test scenarios and support decisions. Can we connect?",
    Espanhol:
      "¡Hola, Adrien! Vi tu trayectoria en BESIX y me gustaría presentarme. Represento a EC Projetos, partner oficial en América Latina de SIMUL8, software de simulación de Minitab. La simulación ayuda a identificar cuellos de botella, probar escenarios y apoyar decisiones. ¿Podemos conectarnos?",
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
      "Boa tarde, Adrien! Obrigado pela conexão. Tenho acompanhado o contexto do setor e da BESIX e acredito que podemos agregar nossos conhecimentos ao longo do tempo. Aproveito para deixar um material breve sobre o SIMUL8, ferramenta que utilizamos para simulação de processos e apoio à tomada de decisão. Caso o tema faça sentido para você, fico à disposição para conversar. Até mais!",
    Inglês:
      "Good afternoon, Adrien! Thank you for connecting. I've been following the context of the industry and of BESIX, and I believe we can add value to each other's work over time. I'd like to share a brief material about SIMUL8, the tool we use for process simulation and decision-making support. If this topic makes sense for you, I'm happy to talk further. Talk soon!",
    Espanhol:
      "¡Buenas tardes, Adrien! Gracias por la conexión. He estado siguiendo el contexto del sector y de BESIX, y creo que con el tiempo podemos sumar nuestros conocimientos. Aprovecho para compartir un material breve sobre SIMUL8, la herramienta que utilizamos para simulación de procesos y apoyo a la toma de decisiones. Si el tema tiene sentido para usted, quedo a disposición para conversar. ¡Hasta pronto!",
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

test('(2026-08-24) caso de referência do produto (Adrien Vlieghe / BESIX) para o "Convite Reunião", nos 3 idiomas: CRM e extensão concordam no texto exato', () => {
  const esperados: Record<string, string> = {
    Português:
      "Boa tarde, Adrien! Na EC Projetos, usamos o SIMUL8 para desenvolver simulações operacionais que ajudam empresas como a BESIX a avaliar capacidade e apoiar decisões na implantação de projetos, expansão e dimensionamento de recursos. Você tem interesse numa breve conversa para que eu possa apresentar o software e sua aplicação ao seu negócio?",
    Inglês:
      "Good afternoon, Adrien! At EC Projetos, we use SIMUL8 to develop operational simulations that help companies like BESIX assess capacity and support decision-making for project implementation, expansion, and resource sizing. Would you be interested in a brief conversation so I can present the software and its application to your business?",
    Espanhol:
      "¡Buenas tardes, Adrien! En EC Projetos utilizamos SIMUL8 para desarrollar simulaciones operacionales que ayudan a empresas como BESIX a evaluar capacidad y apoyar decisiones en la implantación de proyectos, expansión y dimensionamiento de recursos. ¿Tendría interés en una breve conversación para que pueda presentarle el software y su aplicación en su negocio?",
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

test("o bloco gerado em linkedin-utils.js está com o conteúdo em dia (rodar `npm run sync:extension-mensagens` se este teste falhar)", () => {
  const blocoEsperado = gerarBlocoLinkedinUtils(lerFonteDeMensagens());
  const inicio = fonte.indexOf(MARCADOR_INICIO);
  const fimMarcador = fonte.indexOf(MARCADOR_FIM);
  assert.ok(
    inicio !== -1 && fimMarcador !== -1,
    "marcadores MENSAGENS:GENERATED não encontrados em linkedin-utils.js",
  );
  const blocoAtual = fonte.slice(inicio, fimMarcador + MARCADOR_FIM.length);
  assert.equal(blocoAtual, blocoEsperado);
});
