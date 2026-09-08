// ---------------------------------------------------------------------------
// AUSÊNCIA DE DETECÇÃO AUTOMÁTICA DE RELACIONAMENTO — contra fixtures de DOM.
//
// Este arquivo cobria o detector `detectarRelacionamentoLinkedin`, que lia
// badge de grau de conexão e botões (Conectar / Pendente / Mensagem) para
// inferir se um convite estava pendente ou já tinha sido aceito. A detecção
// automática foi REMOVIDA em 2026-09-08 (decisão de produto: aceite passa a
// ser confirmação manual do usuário), então os 24 testes de "o detector
// decide certo" deixaram de descrever o produto.
//
// As fixtures continuam aqui de propósito, com o invariante invertido: um
// perfil cujo DOM grita "Conectado"/"Pendente" — o pior caso para a antiga
// automação — não pode produzir NENHUMA escrita comercial. É a prova pelo
// DOM real do mesmo invariante que content.test.mjs cobre pelo ciclo de vida.
//
// Rodar: node --test "LinkedIn Profile Extension/sem-deteccao-relacionamento.test.mjs"
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const linkedinUtilsSource = readFileSync(path.join(__dirname, "linkedin-utils.js"), "utf8");
const contentSource = readFileSync(path.join(__dirname, "content.js"), "utf8");

// ---------------------------------------------------------------------------
// Mini-DOM (mesmo padrão de extracao-fixtures.test.mjs)
// ---------------------------------------------------------------------------
function criarNo(desc, pai = null) {
  const filhos = (desc.filhos || []).map((f) => criarNo(f));
  const no = {
    tagName: String(desc.tag || "div").toUpperCase(),
    parentElement: pai,
    children: filhos,
    _top: typeof desc.top === "number" ? desc.top : 0,
    _left: typeof desc.left === "number" ? desc.left : 0,
    _texto: desc.texto || "",
    _attrs: {
      ...(desc.href !== undefined ? { href: desc.href } : {}),
      ...(desc.ariaLabel !== undefined ? { "aria-label": desc.ariaLabel } : {}),
      ...(desc.role !== undefined ? { role: desc.role } : {}),
    },
    getAttribute(nome) {
      return Object.prototype.hasOwnProperty.call(this._attrs, nome) ? this._attrs[nome] : null;
    },
    getBoundingClientRect() {
      return { top: this._top, left: this._left };
    },
    get textContent() {
      if (!this.children.length) return this._texto;
      return this.children.map((c) => c.textContent).join(" ");
    },
    _descendentes() {
      const saida = [];
      for (const f of this.children) {
        saida.push(f);
        saida.push(...f._descendentes());
      }
      return saida;
    },
    querySelectorAll(seletor) {
      const todos = this._descendentes();
      if (seletor === "*") return todos;
      // Suporta nome de tag simples ("button") OU seletor de atributo exato
      // ("[role=\"button\"]") — o suficiente para o que coletarAcoesRelacionamento
      // usa de verdade (content.js), sem implementar um parser CSS completo.
      const partes = seletor.split(",").map((s) => s.trim());
      return todos.filter((n) =>
        partes.some((parte) => {
          const matchAtributo = parte.match(/^\[([a-z-]+)="([^"]*)"\]$/i);
          if (matchAtributo) return n.getAttribute(matchAtributo[1]) === matchAtributo[2];
          return n.tagName === parte.toUpperCase();
        }),
      );
    },
    querySelector(seletor) {
      return this.querySelectorAll(seletor)[0] || null;
    },
    closest(seletor) {
      const alvo = seletor.toUpperCase();
      let atual = this;
      while (atual) {
        if (atual.tagName === alvo) return atual;
        atual = atual.parentElement;
      }
      return null;
    },
  };
  for (const f of filhos) f.parentElement = no;
  return no;
}

/**
 * Monta o cabeçalho padrão de um perfil: <main><section><h1>Nome</h1>
 * <div class="acoes">{botões}</div></section></main>. `botoes` é uma lista
 * de { texto?, ariaLabel?, tag?, role? } — cada um vira `<button>` por
 * padrão, ou a `tag`/`role` explícitos (ex.: `{tag:"div", role:"button"}`,
 * para cobrir o caso real de componente customizado sem `<button>` nativo —
 * ver "endurecimento" em coletarAcoesRelacionamento, content.js).
 */
function montarPerfil({ nome = "Fulano de Tal", botoes = [], grauNoNome = null }) {
  const textoNome = grauNoNome ? `${nome} ${grauNoNome}` : nome;
  const heading = { tag: "h1", texto: textoNome, top: 10 };
  const acoes = botoes.map((b) => ({
    tag: b.tag || "button",
    role: b.role,
    texto: b.texto || "",
    ariaLabel: b.ariaLabel,
    top: 40,
  }));
  const secao = {
    tag: "section",
    top: 0,
    filhos: [heading, { tag: "div", top: 30, filhos: acoes }],
  };
  const main = criarNo({ tag: "main", filhos: [secao] });
  return main;
}

/** Contato no pior caso para a automação removida: convite pendente com a 1ª
 * verificação de aceite DEVIDA HOJE. Se algum caminho de leitura de DOM ainda
 * decidisse aceite, é aqui que ele consumiria uma etapa da cadência. */
function contatoDevidoHoje() {
  const hoje = new Date();
  const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  return {
    id: "c1",
    nome: "Fulano de Tal",
    status: "Convite enviado",
    verificacoes_convite: 0,
    proximo_followup: iso,
    empresa_id: null,
    responsavel_id: null,
  };
}

/** Elemento fake do PAINEL da extensão (não do perfil): recursivo em
 * querySelector, porque garantirWidget() encadeia
 * `root.querySelector("#...").addEventListener(...)` para cada controle. Um
 * fake que devolvesse null ali derrubaria o boot inteiro e transformaria este
 * arquivo num teste vazio. */
function elementoDoPainelFake() {
  const el = {
    id: "",
    innerHTML: "",
    textContent: "",
    style: {},
    hidden: false,
    disabled: false,
    value: "",
    isConnected: true,
    classList: { toggle: () => {} },
    addEventListener: () => {},
    setAttribute: () => {},
    getAttribute: () => null,
    querySelector: () => elementoDoPainelFake(),
    querySelectorAll: () => [],
    appendChild: () => {},
    remove: () => {
      el.isConnected = false;
    },
  };
  return el;
}

function carregarSandbox(main, { enviadas = [] } = {}) {
  const sandbox = {
    URL: globalThis.URL,
    location: { href: "https://www.linkedin.com/in/fulano-de-tal" },
    document: {
      // "complete" é o caminho real do manifest (run_at: document_idle roda
      // depois do DOMContentLoaded) — aqui o boot acontece de verdade, com
      // este DOM de perfil no lugar.
      readyState: "complete",
      visibilityState: "visible",
      addEventListener: () => {},
      createElement: () => elementoDoPainelFake(),
      getElementById: () => null,
      body: { appendChild: () => {} },
      documentElement: { appendChild: () => {} },
      querySelector: (sel) => (sel === "main" ? main : null),
    },
    window: { addEventListener: () => {} },
    chrome: {
      runtime: {
        sendMessage: (msg, cb) => {
          enviadas.push(msg);
          if (msg.type === "GET_CONTACT_BY_LINKEDIN") {
            cb({ ok: true, status: "exact_linkedin", contact: contatoDevidoHoje() });
            return;
          }
          if (msg.type === "GET_CONTACT_JOURNEY") {
            cb({ ok: false, message: "jornada fora do escopo deste teste" });
            return;
          }
          cb({ ok: true });
        },
        lastError: undefined,
        onMessage: { addListener: () => {} },
        getManifest: () => ({ version: "1.0.0" }),
      },
      storage: { local: { get: () => {}, set: () => {} } },
    },
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: (fn) => {
      fn();
      return 0;
    },
    clearTimeout: () => {},
    // O content script não deve criar observer nenhum; a classe fica aqui só
    // para que um `new MutationObserver` reintroduzido falhe no teste abaixo
    // em vez de estourar ReferenceError.
    MutationObserver: class {
      constructor() {
        sandbox.__observersCriados = (sandbox.__observersCriados || 0) + 1;
      }
      observe() {}
      disconnect() {}
    },
    importScripts: () => {
      vm.runInContext(linkedinUtilsSource, sandbox, { filename: "linkedin-utils.js" });
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(linkedinUtilsSource, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext(contentSource, sandbox, { filename: "content.js" });
  vm.runInContext("this.state = state;", sandbox);
  return sandbox;
}

// ---------------------------------------------------------------------------
// Nenhuma leitura de DOM decide relacionamento
// ---------------------------------------------------------------------------

/** Aguarda as promessas do boot (nenhum tempo real passa). */
async function drenar(vezes = 10) {
  for (let i = 0; i < vezes; i++) {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  }
}

const MENSAGENS_DE_ACEITE = [
  "REGISTRAR_VERIFICACAO_ACEITE",
  "UPDATE_CONTACT_STATUS",
  "SYNC_RELATIONSHIP_OBSERVATION",
];

// Os mesmos rótulos que a automação removida usava como evidência
// CONFIRMED — cada um é agora um caso de "nada acontece".
const PERFIS_QUE_ANTES_DECIDIAM = [
  { rotulo: 'botão "Pendente" (PT-BR)', botoes: [{ texto: "Pendente" }] },
  { rotulo: 'botão "Pending" (inglês)', botoes: [{ texto: "Pending" }] },
  {
    rotulo: "aria-label de convite pendente",
    botoes: [{ texto: "", ariaLabel: "Convite pendente" }],
  },
  {
    rotulo: 'botão "Mensagem" sem "Conectar" (aceite consumado)',
    botoes: [{ texto: "Mensagem" }],
  },
  { rotulo: 'botão "Conectar" (não conectado)', botoes: [{ texto: "Conectar" }] },
  {
    rotulo: "grau de conexão embutido no nome (1º grau)",
    botoes: [{ texto: "Mensagem" }],
    grauNoNome: "· 1º grau",
  },
];

for (const perfil of PERFIS_QUE_ANTES_DECIDIAM) {
  test(`${perfil.rotulo}: abrir o perfil identifica o contato e NÃO escreve nada no CRM`, async () => {
    const enviadas = [];
    const main = montarPerfil(perfil);
    const sandbox = carregarSandbox(main, { enviadas });
    await drenar();

    // A identificação automática continua funcionando (é o que o produto quer).
    assert.equal(sandbox.state.phase, "found");
    assert.equal(sandbox.state.contact.status, "Convite enviado");
    assert.equal(sandbox.state.contact.verificacoes_convite, 0);

    const escritas = enviadas.filter((m) => MENSAGENS_DE_ACEITE.includes(m.type));
    assert.deepEqual(escritas, [], `${perfil.rotulo} não pode gerar escrita comercial nenhuma`);
    assert.ok(
      !sandbox.__observersCriados,
      "nenhum MutationObserver pode ser criado para observar este DOM",
    );
  });
}

test("nenhuma função de detecção de relacionamento existe mais no sandbox carregado", () => {
  const sandbox = carregarSandbox(montarPerfil({ botoes: [{ texto: "Pendente" }] }));
  for (const nome of [
    "detectarRelacionamentoLinkedin",
    "coletarAcoesRelacionamento",
    "encontrarGrauConexao",
    "perfilProntoParaRelacionamento",
    "iniciarObservacaoRelacionamento",
    "pararObservacaoRelacionamento",
    "sincronizarRelacionamentoObservado",
    "renderFeedbackRelacionamento",
    "verificacaoAceiteDevidaExt",
    "transicaoRelacionamentoValidaExt",
  ]) {
    assert.equal(
      typeof sandbox[nome],
      "undefined",
      `${nome} deveria ter sido removida junto com a automação`,
    );
  }
});

test("a régua central compartilhada (verificacaoAceiteDevida) CONTINUA existindo — é o gate do botão manual", () => {
  const sandbox = carregarSandbox(montarPerfil({ botoes: [{ texto: "Pendente" }] }));
  assert.equal(typeof sandbox.verificacaoAceiteDevida, "function");
  assert.equal(sandbox.verificacaoAceiteDevida(contatoDevidoHoje()), true);
  assert.equal(
    sandbox.verificacaoAceiteDevida({ ...contatoDevidoHoje(), proximo_followup: "2999-01-01" }),
    false,
  );
});

test("nenhum rótulo de interface do LinkedIn é usado para decidir status/aceite no código da extensão", () => {
  // Rótulos que só faziam sentido para o detector removido. "Conectado" e
  // "Não conectado" continuam existindo como STATUS do CRM (vocabulário
  // canônico, não leitura de tela), então não entram nesta lista.
  const fontes = { "content.js": contentSource, "linkedin-utils.js": linkedinUtilsSource };
  for (const [arquivo, fonte] of Object.entries(fontes)) {
    for (const rotulo of [
      "Pendente",
      "Pending",
      "INVITATION_PENDING",
      "PROBABLE",
      "INDETERMINATE",
    ]) {
      // Só literais de string: identificadores como `state.perdaPendente`
      // contêm "Pendente" como substring e nada têm a ver com ler a tela.
      const literal = new RegExp("[\"'][^\"']*\\b" + rotulo + "\\b");
      const linhas = fonte
        .split("\n")
        .filter((linha) => literal.test(linha))
        .filter((linha) => {
          const t = linha.trim();
          return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
        });
      assert.deepEqual(
        linhas,
        [],
        `${arquivo} não pode voltar a usar o rótulo "${rotulo}" em código`,
      );
    }
  }
});
