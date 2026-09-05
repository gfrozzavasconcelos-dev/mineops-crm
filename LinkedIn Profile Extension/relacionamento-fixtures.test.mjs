// ---------------------------------------------------------------------------
// DETECÇÃO AUTOMÁTICA DE RELACIONAMENTO (convite/aceite) — contra fixtures de
// DOM, mesmo princípio de extracao-fixtures.test.mjs: o detector roda de
// verdade contra um mini-DOM que implementa só as APIs que ele usa
// (querySelectorAll/querySelector/closest/getAttribute/textContent).
//
// PRINCÍPIO PROTEGIDO: o DOM só produz um ESTADO OBSERVADO + confiança.
// Confiança CONFIRMED é a única que pode gerar uma ação comercial (testada
// em background.test.mjs); PROBABLE/INDETERMINATE nunca alteram o CRM.
// Ausência de evidência (DOM incompleto) nunca é tratada como "não aceitou".
//
// Rodar: node --test "LinkedIn Profile Extension/relacionamento-fixtures.test.mjs"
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

function carregarSandbox(main) {
  const sandbox = {
    URL: globalThis.URL,
    location: { href: "https://www.linkedin.com/in/fulano-de-tal" },
    document: {
      readyState: "loading",
      addEventListener: () => {},
      createElement: () => ({
        style: {},
        classList: { toggle: () => {} },
        addEventListener: () => {},
        querySelector: () => null,
        appendChild: () => {},
        remove: () => {},
      }),
      getElementById: () => null,
      body: { appendChild: () => {} },
      documentElement: { appendChild: () => {} },
      querySelector: (sel) => (sel === "main" ? main : null),
    },
    window: { addEventListener: () => {} },
    chrome: {
      runtime: {
        sendMessage: (_msg, cb) => cb({ ok: true }),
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
    MutationObserver: class {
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
// detectarRelacionamentoLinkedin — CONVITE ENVIADO (INVITATION_PENDING)
// ---------------------------------------------------------------------------

test("Pendente (PT-BR) -> INVITATION_PENDING, confiança CONFIRMED", () => {
  const main = montarPerfil({ botoes: [{ texto: "Pendente" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
  assert.equal(r.confianca, "CONFIRMED");
});

test("Pending (inglês) -> INVITATION_PENDING, confiança CONFIRMED", () => {
  const main = montarPerfil({ botoes: [{ texto: "Pending" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
  assert.equal(r.confianca, "CONFIRMED");
});

test("Pendente via aria-label (toast/botão sem texto visível) -> INVITATION_PENDING", () => {
  const main = montarPerfil({ botoes: [{ texto: "", ariaLabel: "Convite pendente" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
  assert.equal(r.confianca, "CONFIRMED");
});

// Endurecimento desta auditoria: LinkedIn (como muitos apps React/Ember)
// pode renderizar uma "ação" como <div role="button"> em vez de <button>
// nativo — sem isto, perfilProntoParaRelacionamento nunca ficaria `true` e a
// observação nunca confirmaria nada nesse caso real, mesmo com o cabeçalho
// já carregado (indistinguível de "ainda carregando" para sempre).
test('Conectar via <div role="button"> (sem <button> nativo) -> CONNECT_AVAILABLE', () => {
  const main = montarPerfil({ botoes: [{ tag: "div", role: "button", texto: "Conectar" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "CONNECT_AVAILABLE");
  assert.equal(r.confianca, "CONFIRMED");
});

test('Pendente via <span role="button"> com aria-label -> INVITATION_PENDING', () => {
  const main = montarPerfil({
    botoes: [{ tag: "span", role: "button", texto: "", ariaLabel: "Pending" }],
  });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
  assert.equal(r.confianca, "CONFIRMED");
});

test("só clique em Conectar, sem nenhuma confirmação do LinkedIn -> CONNECT_AVAILABLE, nunca INVITATION_PENDING", () => {
  const main = montarPerfil({ botoes: [{ texto: "Conectar" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "CONNECT_AVAILABLE");
  assert.equal(r.confianca, "CONFIRMED");
  assert.notEqual(r.estado, "INVITATION_PENDING");
});

test("DOM parcialmente carregado (section sem nenhuma ação ainda) -> UNKNOWN/INDETERMINATE, nunca decide", () => {
  const main = montarPerfil({ botoes: [] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "UNKNOWN");
  assert.equal(r.confianca, "INDETERMINATE");
});

// Endurecimento 2026-09-02 (causa-raiz do bug real "2º + Pendente não
// reconhecido, 3º + Pendente funcionava"): a versão anterior tratava
// grau_1º + Pendente coexistindo como "contraditório" -> UNKNOWN, e o grau
// era lido de `secao.textContent` inteiro (contaminável por QUALQUER "1º"/
// "1st" solto em conexões em comum/sugestões dentro da mesma section) — um
// falso grau_1º bastava para apagar uma leitura de Pendente já correta e
// bem-escopada. Pendente agora decide sozinho, sempre — grau nunca rebaixa
// uma ação explícita para UNKNOWN.
test("Pendente decide sozinho mesmo com grau 1º coexistindo (nunca vira 'contraditório' -> UNKNOWN)", () => {
  const main = montarPerfil({ grauNoNome: "· 1º", botoes: [{ texto: "Pendente" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
  assert.equal(r.confianca, "CONFIRMED");
});

// Regressão do bug real reportado: grau 2º nunca pode impedir a leitura de
// Pendente — nem no caso literal do relatório, nem em qualquer variação.
test("REGRESSÃO: perfil '2º' com 'Pendente' -> INVITATION_PENDING CONFIRMED (bug real, 2026-09-02)", () => {
  const main = montarPerfil({
    grauNoNome: "· 2º",
    botoes: [{ texto: "Pendente" }, { texto: "Enviar mensagem" }, { texto: "Mais" }],
  });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
  assert.equal(r.confianca, "CONFIRMED");
});

test("perfil '3º' com 'Pendente' produz EXATAMENTE a mesma decisão que '2º' com 'Pendente' (paridade de grau)", () => {
  const main2 = montarPerfil({
    grauNoNome: "· 2º",
    botoes: [{ texto: "Pendente" }, { texto: "Enviar mensagem" }, { texto: "Mais" }],
  });
  const main3 = montarPerfil({
    grauNoNome: "· 3º",
    botoes: [{ texto: "Pendente" }, { texto: "Enviar mensagem" }, { texto: "Mais" }],
  });
  const r2 = carregarSandbox(main2).detectarRelacionamentoLinkedin();
  const r3 = carregarSandbox(main3).detectarRelacionamentoLinkedin();
  assert.equal(r2.estado, r3.estado);
  assert.equal(r2.confianca, r3.confianca);
});

test("grau ausente (sem badge nenhum) não impede INVITATION_PENDING quando a ação já é suficiente", () => {
  const main = montarPerfil({ botoes: [{ texto: "Pendente" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
  assert.equal(r.confianca, "CONFIRMED");
});

test("grau 1º + 'Conectar' simultâneos é a ÚNICA contradição que ainda bloqueia -> UNKNOWN (não deveria acontecer de verdade)", () => {
  const main = montarPerfil({ grauNoNome: "· 1º", botoes: [{ texto: "Conectar" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "UNKNOWN");
  assert.equal(r.confianca, "INDETERMINATE");
});

// Contaminação de section inteira (o mecanismo real da causa-raiz): um "1º"
// solto em um elemento QUALQUER da section (não no heading, não isolado num
// elemento-folha próprio) nunca deve ser lido como grau — só elemento-folha
// isolado ou o texto do próprio heading contam.
test("'1º' aparecendo dentro de texto NÃO isolado de outro elemento da section (ex.: conexão em comum) não é lido como grau — nunca contamina Pendente", () => {
  const heading = { tag: "h1", texto: "Fulano de Tal", top: 10 };
  const conexaoComum = {
    tag: "span",
    texto: "Você e Ciclano têm 1 conexão em comum, incluindo João, 1º grau dele",
    top: 25,
  };
  const secao = {
    tag: "section",
    top: 0,
    filhos: [
      heading,
      conexaoComum,
      { tag: "div", top: 30, filhos: [{ tag: "button", texto: "Pendente", top: 40 }] },
    ],
  };
  const main = criarNo({ tag: "main", filhos: [secao] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
  assert.equal(r.confianca, "CONFIRMED");
  assert.ok(
    !r.evidencias.includes("grau_1o"),
    "texto solto de outro elemento não pode virar evidência de grau",
  );
});

test("execução repetida no mesmo DOM é idempotente (mesmo resultado sempre)", () => {
  const main = montarPerfil({ botoes: [{ texto: "Pendente" }] });
  const sandbox = carregarSandbox(main);
  const r1 = sandbox.detectarRelacionamentoLinkedin();
  const r2 = sandbox.detectarRelacionamentoLinkedin();
  assert.deepEqual(r1, r2);
});

// ---------------------------------------------------------------------------
// detectarRelacionamentoLinkedin — CONECTADO (CONNECTED)
// ---------------------------------------------------------------------------

test("indicador de 1º grau (PT-BR '1º') -> CONNECTED, confiança CONFIRMED", () => {
  const main = montarPerfil({ grauNoNome: "· 1º", botoes: [{ texto: "Mensagem" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "CONNECTED");
  assert.equal(r.confianca, "CONFIRMED");
});

test("indicador de 1º grau (inglês '1st') -> CONNECTED, confiança CONFIRMED", () => {
  const main = montarPerfil({ grauNoNome: "· 1st", botoes: [{ texto: "Message" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "CONNECTED");
  assert.equal(r.confianca, "CONFIRMED");
});

test("somente 'Enviar mensagem'/'Message', sem grau 1º visível -> CONNECTED só como PROBABLE, nunca confirma sozinho", () => {
  const main = montarPerfil({ botoes: [{ texto: "Mensagem" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "CONNECTED");
  assert.equal(r.confianca, "PROBABLE");
});

test("'Pendente' presente bloqueia a classificação como Connected mesmo se algo parecer grau 1 (nunca falso positivo)", () => {
  const main = montarPerfil({ botoes: [{ texto: "Pendente" }, { texto: "Mensagem" }] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "INVITATION_PENDING");
});

test("interface incompleta (sem heading de nome) -> UNKNOWN/INDETERMINATE", () => {
  const mainVazio = criarNo({ tag: "main", filhos: [] });
  const sandbox = carregarSandbox(mainVazio);
  const r = sandbox.detectarRelacionamentoLinkedin();
  assert.equal(r.estado, "UNKNOWN");
  assert.equal(r.confianca, "INDETERMINATE");
});

test("execução repetida no mesmo DOM 'Conectado' é idempotente", () => {
  const main = montarPerfil({ grauNoNome: "1st" });
  const sandbox = carregarSandbox(main);
  const r1 = sandbox.detectarRelacionamentoLinkedin();
  const r2 = sandbox.detectarRelacionamentoLinkedin();
  assert.deepEqual(r1, r2);
});

// ---------------------------------------------------------------------------
// perfilProntoParaRelacionamento (PROFILE_READY)
// ---------------------------------------------------------------------------

test("perfilProntoParaRelacionamento: false quando a section não tem nenhuma ação (esqueleto de carregamento)", () => {
  const main = montarPerfil({ botoes: [] });
  const sandbox = carregarSandbox(main);
  const secao = sandbox.acharSecaoDoCabecalho(sandbox.acharHeadingDoNome());
  assert.equal(sandbox.perfilProntoParaRelacionamento(secao), false);
});

test("perfilProntoParaRelacionamento: true assim que existir ao menos uma ação reconhecível", () => {
  const main = montarPerfil({ botoes: [{ texto: "Conectar" }] });
  const sandbox = carregarSandbox(main);
  const secao = sandbox.acharSecaoDoCabecalho(sandbox.acharHeadingDoNome());
  assert.equal(sandbox.perfilProntoParaRelacionamento(secao), true);
});

test("perfilProntoParaRelacionamento: false com a section ausente (null)", () => {
  const main = montarPerfil({ botoes: [] });
  const sandbox = carregarSandbox(main);
  assert.equal(sandbox.perfilProntoParaRelacionamento(null), false);
});

// ---------------------------------------------------------------------------
// Escopo restrito ao cabeçalho — nunca cards laterais/recomendados
// ---------------------------------------------------------------------------

test("botão 'Conectar' de um card lateral (fora da section do cabeçalho) NUNCA é considerado", () => {
  const heading = { tag: "h1", texto: "Fulano de Tal", top: 10 };
  const secaoCabecalho = {
    tag: "section",
    top: 0,
    filhos: [heading, { tag: "div", top: 30, filhos: [] }],
  };
  // Card de "Pessoas que você talvez conheça" — FORA da section do cabeçalho,
  // mas dentro do mesmo <main> (cenário real do LinkedIn).
  const cardLateral = {
    tag: "section",
    top: 500,
    filhos: [{ tag: "button", texto: "Conectar", top: 510 }],
  };
  const main = criarNo({ tag: "main", filhos: [secaoCabecalho, cardLateral] });
  const sandbox = carregarSandbox(main);
  const r = sandbox.detectarRelacionamentoLinkedin();
  // A section do cabeçalho não tem nenhuma ação -> ainda não pronto, nunca
  // deveria "vazar" o Conectar do card lateral para dentro da classificação.
  assert.equal(r.confianca, "INDETERMINATE");
});
