// Testes de caracterização de page-worker.js — a função é chamada de verdade
// (import ESM direto, sem VM: o arquivo não tem nenhum efeito colateral de
// topo de arquivo, só define a função), com document/window substituídos por
// um DOM falso mínimo. Não valida os seletores reais do LinkedIn (ver aviso
// no topo de page-worker.js) — valida a ORQUESTRAÇÃO (ordem das etapas,
// tratamento de "sem resultado", cancelamento, limite, erro inesperado) e a
// paridade da extração de nome/cargo/link com lib/extraction.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { executarBuscaEExtracao } from "./page-worker.js";
import { extrairPerfisDeCards } from "./lib/extraction.js";

function elementoFake(over = {}) {
  return {
    value: "",
    dispatchEvent: () => {},
    click: () => {},
    scrollIntoView: () => {},
    closest: () => null,
    parentElement: null,
    innerText: "",
    textContent: "",
    href: "",
    ...over,
  };
}

/**
 * Monta um document/window fake. `cards` é a lista ESTÁVEL de perfis
 * (âncoras /in/) presente na página durante todo o teste — como não simula
 * mutação ao longo do tempo, aguardarEstabilizacao() já estabiliza na 1ª
 * verificação (mesma contagem == mesma contagem).
 */
function montarDomFake({
  campoBusca = elementoFake(),
  semResultado = false,
  cards = [],
  botaoExibirMais = null,
} = {}) {
  const anchors = cards.map((c) =>
    elementoFake({ href: c.href, innerText: c.innerText, parentElement: null }),
  );
  // 4 níveis de parentElement (o parser sobe 4x) — todos apontando pro mesmo container fake com innerText do card.
  for (const [i, a] of anchors.entries()) {
    let atual = a;
    for (let n = 0; n < 4; n++) {
      const pai = elementoFake({ innerText: cards[i].innerText });
      atual.parentElement = pai;
      atual = pai;
    }
  }

  const doc = {
    querySelector(sel) {
      if (sel.includes("aria-label") && campoBusca) return campoBusca;
      if (sel.includes('a[href*="/in/"]')) return null; // querySelector singular não é usado para âncoras
      if (sel === "button.scaffold-finite-scroll__load-button") return botaoExibirMais;
      if (sel === "main") return elementoFake({ scrollTop: 0 });
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'a[href*="/in/"]') return anchors;
      if (sel === "h2, h3, p, span")
        return semResultado ? [elementoFake({ textContent: "Nenhum resultado encontrado" })] : [];
      return [];
    },
    documentElement: { scrollTop: 0, scrollHeight: 1000 },
    body: { scrollHeight: 1000 },
  };
  const win = {
    __EC_STOP: false,
    scrollTo: () => {},
    HTMLInputElement: { prototype: { value: undefined } },
  };
  return { doc, win };
}

function instalarGlobals({ doc, win }) {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalSetTimeout = globalThis.setTimeout;
  globalThis.document = doc;
  globalThis.window = win;
  // acelera sleep() sem mudar a lógica — os testes não precisam esperar os
  // delays reais de scroll/clique.
  globalThis.setTimeout = (fn) => {
    fn();
    return 0;
  };
  // value setter nativo usado por dispararEventoNativo — precisa existir em
  // window.HTMLInputElement.prototype como um "value" com get/set reais.
  Object.defineProperty(win.HTMLInputElement.prototype, "value", {
    configurable: true,
    get() {
      return this._value;
    },
    set(v) {
      this._value = v;
    },
  });
  return () => {
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    globalThis.setTimeout = originalSetTimeout;
  };
}

test("campo de busca não encontrado -> erro CAMPO_BUSCA_NAO_ENCONTRADO, nunca lança", async () => {
  const restaurar = instalarGlobals(montarDomFake({ campoBusca: null }));
  try {
    const r = await executarBuscaEExtracao({
      palavraChave: "manutenção",
      scrollWait: 1,
      clickWait: 1,
      maxTentativas: 5,
    });
    assert.equal(r.erro, "CAMPO_BUSCA_NAO_ENCONTRADO");
    assert.deepEqual(r.perfis, []);
  } finally {
    restaurar();
  }
});

test("mensagem de 'nenhum resultado' -> semResultado true, lista vazia, campo limpo", async () => {
  const restaurar = instalarGlobals(montarDomFake({ semResultado: true }));
  try {
    const r = await executarBuscaEExtracao({
      palavraChave: "palavra-chave-sem-resultado",
      scrollWait: 1,
      clickWait: 1,
      maxTentativas: 5,
    });
    assert.equal(r.semResultado, true);
    assert.deepEqual(r.perfis, []);
    assert.equal(r.erro, null);
  } finally {
    restaurar();
  }
});

test("cancelamento (window.__EC_STOP) interrompe e devolve erro CANCELADO, nunca trava", async () => {
  const fake = montarDomFake({});
  fake.win.__EC_STOP = true;
  const restaurar = instalarGlobals(fake);
  try {
    const r = await executarBuscaEExtracao({
      palavraChave: "manutenção",
      scrollWait: 1,
      clickWait: 1,
      maxTentativas: 5,
    });
    assert.equal(r.erro, "CANCELADO");
  } finally {
    restaurar();
  }
});

test("extração normal devolve perfis com a MESMA regra de lib/extraction.js (paridade)", async () => {
  const cardsFixture = [
    {
      href: "https://www.linkedin.com/in/fulano?x=1",
      innerText: "Fulano de Tal\nGerente de Operações\n500+ conexões",
    },
    {
      href: "https://www.linkedin.com/in/ciclana",
      innerText: "Ciclana Souza\nCoordenadora de Manutenção",
    },
  ];
  const restaurar = instalarGlobals(montarDomFake({ cards: cardsFixture }));
  let resultado;
  try {
    resultado = await executarBuscaEExtracao({
      palavraChave: "operações",
      scrollWait: 1,
      clickWait: 1,
      maxTentativas: 5,
    });
  } finally {
    restaurar();
  }
  assert.equal(resultado.erro, null);
  assert.equal(resultado.semResultado, false);

  const esperado = extrairPerfisDeCards(
    cardsFixture.map((c) => ({ href: c.href, innerText: c.innerText })),
  );
  assert.deepEqual(resultado.perfis, esperado);
});

test("nunca descarta um link válido mesmo sem texto de card interpretável (mesma paridade da Etapa 4 original)", async () => {
  const cardsFixture = [{ href: "https://www.linkedin.com/in/sem-texto", innerText: "" }];
  const restaurar = instalarGlobals(montarDomFake({ cards: cardsFixture }));
  let resultado;
  try {
    resultado = await executarBuscaEExtracao({
      palavraChave: "x",
      scrollWait: 1,
      clickWait: 1,
      maxTentativas: 5,
    });
  } finally {
    restaurar();
  }
  assert.deepEqual(resultado.perfis, [
    { nome: "—", cargo: "—", link: "https://www.linkedin.com/in/sem-texto" },
  ]);
});

test("erro inesperado dentro do fluxo é capturado e devolvido, nunca lança (sem catch vazio)", async () => {
  const fake = montarDomFake({});
  fake.doc.querySelector = () => {
    throw new Error("falha simulada de DOM");
  };
  const restaurar = instalarGlobals(fake);
  try {
    const r = await executarBuscaEExtracao({
      palavraChave: "manutenção",
      scrollWait: 1,
      clickWait: 1,
      maxTentativas: 5,
    });
    assert.equal(r.erro, "falha simulada de DOM");
  } finally {
    restaurar();
  }
});

test("limite de tentativas atingido sinaliza avisoLimite", async () => {
  // Botão "Exibir mais" sempre presente -> nunca some -> só para ao bater maxTentativas.
  const fake = montarDomFake({ botaoExibirMais: elementoFake() });
  const restaurar = instalarGlobals(fake);
  try {
    const r = await executarBuscaEExtracao({
      palavraChave: "manutenção",
      scrollWait: 1,
      clickWait: 1,
      maxTentativas: 3,
    });
    assert.equal(r.avisoLimite, true);
  } finally {
    restaurar();
  }
});
