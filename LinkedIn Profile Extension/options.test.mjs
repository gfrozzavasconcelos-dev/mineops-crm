// ---------------------------------------------------------------------------
// Options page (login + configurações) — options.html/options.css/options.js.
//
// Até 2026-09-08 esta tela não tinha teste nenhum: o redesenho que separou
// LOGIN de CONFIGURAÇÕES poderia ter quebrado salvar/testar/restaurar sem
// nada acusar. Aqui options.js roda de verdade (node:vm) contra um DOM mínimo
// construído A PARTIR DOS IDs REAIS de options.html — então um id renomeado
// no markup e não no script quebra o teste, em vez de quebrar a tela.
//
// Rodar: node --test "LinkedIn Profile Extension/options.test.mjs"
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const optionsHtml = readFileSync(path.join(__dirname, "options.html"), "utf8");
const optionsCss = readFileSync(path.join(__dirname, "options.css"), "utf8");
const optionsJs = readFileSync(path.join(__dirname, "options.js"), "utf8");

/** Ids declarados no markup real — a única fonte de verdade do que existe. */
const IDS_NO_HTML = new Set(Array.from(optionsHtml.matchAll(/\bid="([^"]+)"/g)).map((m) => m[1]));

/**
 * Ids que JÁ NASCEM com o atributo `hidden` no markup. O fake precisa disso
 * para ser fiel à plataforma: um elemento com `hidden` no HTML tem
 * `el.hidden === true` desde o primeiro instante, e options.js depende disso
 * (carregarStatusAuth não troca a view quando as configurações estão abertas —
 * com todo mundo "visível" o boot se comportava diferente do navegador).
 */
const IDS_OCULTOS_NO_HTML = new Set(
  Array.from(optionsHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g))
    .filter((m) => /\shidden(\s|>|\/)/.test(m[0]))
    .map((m) => m[1]),
);

/**
 * Rótulo de texto que cada <button> tem no markup. options.js guarda esse
 * rótulo em `dataset.rotulo` para restaurá-lo depois do estado "ocupado"
 * (ver ocupar/liberar) — um fake que começasse com textContent vazio não
 * exercitaria essa restauração e deixaria passar botão preso em "Salvando…".
 */
const ROTULOS_NO_HTML = new Map(
  Array.from(optionsHtml.matchAll(/<button[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)).map(
    (m) => [
      m[1],
      m[2]
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    ],
  ),
);

/** Objeto vindo do contexto do vm tem outro Object.prototype — deepEqual
 * estrito reclamaria da realm, não do conteúdo. */
function planificar(valor) {
  return valor === null || valor === undefined ? valor : { ...valor };
}

function criarElemento(id) {
  const el = {
    id,
    hidden: IDS_OCULTOS_NO_HTML.has(id),
    disabled: false,
    value: "",
    textContent: ROTULOS_NO_HTML.get(id) ?? "",
    className: "",
    dataset: {},
    atributos: {},
    focado: 0,
    ouvintes: {},
    focus() {
      el.focado++;
    },
    setAttribute(nome, valor) {
      el.atributos[nome] = valor;
    },
    removeAttribute(nome) {
      delete el.atributos[nome];
    },
    getAttribute(nome) {
      return Object.prototype.hasOwnProperty.call(el.atributos, nome) ? el.atributos[nome] : null;
    },
    addEventListener(evento, fn) {
      (el.ouvintes[evento] ||= []).push(fn);
    },
    /** Dispara como o navegador faria (o `preventDefault` do submit é fake). */
    disparar(evento, detalhe) {
      const chamadas = el.ouvintes[evento] || [];
      const ev = { preventDefault: () => {}, ...(detalhe || {}) };
      return Promise.all(chamadas.map((fn) => fn(ev)));
    },
  };
  return el;
}

/**
 * Carrega options.js num contexto isolado. `respostas` decide o que o
 * background responde por tipo de mensagem; toda mensagem enviada fica
 * registrada em `enviadas`, na ordem.
 */
function carregarOptions({ respostas = {}, lastError } = {}) {
  const elementos = new Map();
  for (const id of IDS_NO_HTML) elementos.set(id, criarElemento(id));

  const enviadas = [];
  const documento = {
    ouvintes: {},
    getElementById(id) {
      // Nunca inventa elemento: se options.js pedir um id que não existe no
      // HTML real, o teste vê `null` e o TypeError acontece aqui, igual ao
      // navegador — é exatamente o bug que este harness deve pegar.
      return elementos.get(id) || null;
    },
    addEventListener(evento, fn) {
      (documento.ouvintes[evento] ||= []).push(fn);
    },
  };

  const sandbox = {
    document: documento,
    chrome: {
      runtime: {
        lastError,
        sendMessage(msg, cb) {
          enviadas.push(msg);
          const resposta = Object.prototype.hasOwnProperty.call(respostas, msg.type)
            ? respostas[msg.type]
            : { ok: true };
          cb(typeof resposta === "function" ? resposta(msg) : resposta);
        },
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(optionsJs, sandbox, { filename: "options.js" });

  const el = (id) => elementos.get(id);
  /** Espera as promessas pendentes (nenhum tempo real decorre). */
  const drenar = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  const bootar = async () => {
    await Promise.all((documento.ouvintes.DOMContentLoaded || []).map((fn) => fn()));
    await drenar();
  };
  const viewVisivel = () =>
    ["view-login", "view-sessao", "view-config"].filter((id) => !el(id).hidden);

  return { sandbox, el, enviadas, bootar, drenar, viewVisivel };
}

const CONFIG_OFICIAL = {
  ok: true,
  url: "https://biwzcyeziuggvnsvyyks.supabase.co",
  hasKey: true,
  crmAppUrl: "https://crm.ecprojetos.com.br",
  personalizada: false,
};

// ---------------------------------------------------------------------------
// Estrutura do markup
// ---------------------------------------------------------------------------

test("todo id que options.js busca existe de verdade em options.html", () => {
  const buscados = Array.from(optionsJs.matchAll(/getElementById\("([^"]+)"\)/g)).map((m) => m[1]);
  assert.ok(buscados.length > 10, "deveria haver vários elementos buscados por id");
  const ausentes = buscados.filter((id) => !IDS_NO_HTML.has(id));
  assert.deepEqual(ausentes, [], `ids buscados pelo script e ausentes no HTML: ${ausentes}`);
});

test("options.html carrega options.css e options.js, sem CSS inline solto", () => {
  assert.match(optionsHtml, /<link rel="stylesheet" href="options\.css" \/>/);
  assert.match(optionsHtml, /<script src="options\.js"><\/script>/);
  assert.ok(
    !/<style[\s>]/.test(optionsHtml),
    "o estilo vive em options.css — nada de bloco <style> de volta no HTML",
  );
});

test("a página nunca embute chave, token ou senha no markup/estilo", () => {
  for (const [nome, fonte] of Object.entries({
    "options.html": optionsHtml,
    "options.css": optionsCss,
  })) {
    assert.ok(
      !/sb_publishable_|sb_secret_|service_role/.test(fonte),
      `${nome} não pode conter chave`,
    );
    assert.ok(!/value="[^"]*eyJ/.test(fonte), `${nome} não pode pré-preencher um JWT`);
  }
  // O campo de senha nunca guarda valor no markup, e é sempre type=password.
  assert.match(
    optionsHtml,
    /id="auth-password"[\s\S]{0,200}?type="password"|type="password"[\s\S]{0,200}?id="auth-password"/,
  );
  assert.ok(!/id="auth-password"[^>]*\svalue=/.test(optionsHtml));
});

test("os três controles de configuração continuam existindo no markup", () => {
  for (const id of [
    "salvar",
    "testar-conexao",
    "restaurar-oficial",
    "supabase-url",
    "supabase-key",
    "crm-app-url",
  ]) {
    assert.ok(IDS_NO_HTML.has(id), `o markup perdeu #${id}`);
  }
});

test("acessibilidade do markup: engrenagem rotulada, campos com label e feedback anunciado", () => {
  assert.match(optionsHtml, /id="abrir-config"[\s\S]{0,240}?aria-label="Configurações"/);
  for (const campo of [
    "auth-email",
    "auth-password",
    "supabase-url",
    "supabase-key",
    "crm-app-url",
  ]) {
    assert.match(
      optionsHtml,
      new RegExp(`<label for="${campo}"`),
      `#${campo} precisa de <label for>`,
    );
  }
  for (const recado of ["auth-feedback", "feedback", "sessao-feedback"]) {
    assert.match(
      optionsHtml,
      new RegExp(`id="${recado}"[^>]*aria-live="polite"`),
      `#${recado} precisa ser anunciado (aria-live)`,
    );
  }
  // Login é um <form> de verdade: Enter em qualquer campo entra.
  assert.match(optionsHtml, /<form id="form-login"/);
  assert.match(optionsHtml, /id="auth-entrar"[^>]*type="submit"/);
});

// ---------------------------------------------------------------------------
// Hierarquia: login primeiro, configuração depois
// ---------------------------------------------------------------------------

test("sem sessão, a tela abre no LOGIN — configurações não aparecem", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
    },
  });
  await o.bootar();

  assert.deepEqual(o.viewVisivel(), ["view-login"]);
  assert.equal(o.el("view-config").hidden, true, "configuração nunca disputa a primeira tela");
  assert.equal(o.el("aviso-config").hidden, true, "sem divergência de ambiente, sem aviso");
});

test("com sessão ativa, a tela abre no estado conectado e mostra a conta", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: true, email: "pessoa@ecprojetos.com.br" },
    },
  });
  await o.bootar();

  assert.deepEqual(o.viewVisivel(), ["view-sessao"]);
  assert.equal(o.el("sessao-email").textContent, "pessoa@ecprojetos.com.br");
});

test("a engrenagem abre as configurações e ela mesma sai de cena (um só caminho de saída)", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
    },
  });
  await o.bootar();

  await o.el("abrir-config").disparar("click");

  assert.deepEqual(o.viewVisivel(), ["view-config"]);
  assert.equal(o.el("abrir-config").hidden, true);
  assert.ok(o.el("titulo-config").focado > 0, "o foco precisa ir para a view nova (teclado)");
});

test("voltar das configurações retorna para o LOGIN quando não há sessão", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
    },
  });
  await o.bootar();
  await o.el("abrir-config").disparar("click");
  await o.el("voltar").disparar("click");

  assert.deepEqual(o.viewVisivel(), ["view-login"]);
  assert.equal(o.el("abrir-config").hidden, false, "a engrenagem volta a ficar disponível");
  assert.ok(o.el("titulo-login").focado > 0);
});

test("voltar das configurações retorna para a SESSÃO quando já autenticado (nunca para o login)", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: true, email: "pessoa@ecprojetos.com.br" },
    },
  });
  await o.bootar();
  await o.el("abrir-config").disparar("click");
  await o.el("voltar").disparar("click");

  assert.deepEqual(o.viewVisivel(), ["view-sessao"]);
});

// ---------------------------------------------------------------------------
// Configuração: estado, persistência e ações
// ---------------------------------------------------------------------------

test("configuração oficial: campos preenchidos com o valor efetivo e estado dito em texto", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
    },
  });
  await o.bootar();

  assert.equal(o.el("supabase-url").value, CONFIG_OFICIAL.url);
  assert.equal(o.el("crm-app-url").value, CONFIG_OFICIAL.crmAppUrl);
  assert.equal(o.el("supabase-key").value, "", "a chave nunca é reexibida");
  assert.equal(o.el("config-estado").textContent, "Configuração oficial em uso");
  assert.ok(
    !o.el("config-estado").className.includes("personalizada"),
    "cor não é o único sinal, mas a classe também precisa refletir o estado",
  );
});

test("configuração personalizada: o estado muda de texto E de classe", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: {
        ...CONFIG_OFICIAL,
        url: "https://outro.supabase.co",
        personalizada: true,
      },
      AUTH_GET_STATUS: { ok: true, authenticated: false },
    },
  });
  await o.bootar();

  assert.equal(o.el("config-estado").textContent, "Configuração personalizada");
  assert.match(o.el("config-estado").className, /personalizada/);
});

test("ambiente diferente do oficial: aviso aparece no LOGIN e leva direto às configurações", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: {
        ...CONFIG_OFICIAL,
        url: "https://antigo.supabase.co",
        personalizada: true,
      },
      AUTH_GET_STATUS: { ok: true, authenticated: false },
    },
  });
  await o.bootar();

  // Regressão que o redesenho poderia introduzir: o alerta vivia no cartão de
  // configuração; escondido atrás da engrenagem, ninguém veria.
  assert.equal(o.el("aviso-config").hidden, false);
  assert.deepEqual(o.viewVisivel(), ["view-login"]);
  assert.match(o.el("feedback").textContent, /ambiente diferente do oficial/);

  await o.el("aviso-abrir-config").disparar("click");
  assert.deepEqual(o.viewVisivel(), ["view-config"]);
});

test("salvar configuração envia url/chave/CRM e limpa só o campo da chave", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
      SAVE_EXTENSION_CONFIG: { ok: true },
    },
  });
  await o.bootar();
  o.el("supabase-url").value = "https://novo.supabase.co";
  o.el("supabase-key").value = "sb_publishable_exemplo";
  o.el("crm-app-url").value = "https://crm.exemplo.com";

  await o.el("salvar").disparar("click");
  await o.drenar();

  const salvou = planificar(o.enviadas.find((m) => m.type === "SAVE_EXTENSION_CONFIG"));
  assert.deepEqual(salvou, {
    type: "SAVE_EXTENSION_CONFIG",
    url: "https://novo.supabase.co",
    key: "sb_publishable_exemplo",
    crmAppUrl: "https://crm.exemplo.com",
  });
  assert.equal(o.el("supabase-key").value, "", "a chave sai do campo depois de salva");
  assert.equal(o.el("salvar").disabled, false, "o botão volta a ficar clicável");
  assert.equal(o.el("salvar").textContent, "Salvar", "o rótulo original é restaurado");
});

test("salvar sem chave nunca chama o background — erro explicado e foco no campo", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
    },
  });
  await o.bootar();
  o.el("supabase-key").value = "";
  const antes = o.enviadas.length;

  await o.el("salvar").disparar("click");

  assert.equal(o.enviadas.length, antes, "validação local não gasta round-trip");
  assert.match(o.el("feedback").textContent, /chave pública/i);
  assert.match(o.el("feedback").className, /erro/);
  assert.ok(o.el("supabase-key").focado > 0);
});

test("erro do background ao salvar é mostrado com a mensagem dele, sem inventar texto", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
      SAVE_EXTENSION_CONFIG: {
        ok: false,
        message:
          "Esta chave parece ser service_role/secret. Use a chave publicável/anon com RLS configurado.",
      },
    },
  });
  await o.bootar();
  o.el("supabase-key").value = "sb_secret_xxx";

  await o.el("salvar").disparar("click");
  await o.drenar();

  assert.match(o.el("feedback").textContent, /service_role\/secret/);
  assert.match(o.el("feedback").className, /erro/);
  assert.equal(o.el("supabase-key").value, "sb_secret_xxx", "erro nunca apaga o que foi digitado");
});

test("testar conexão usa a configuração EFETIVA (nada é enviado junto) e reporta o resultado", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
      TEST_SUPABASE_CONNECTION: { ok: true, message: "Conexão OK." },
    },
  });
  await o.bootar();

  await o.el("testar-conexao").disparar("click");
  await o.drenar();

  const teste = planificar(o.enviadas.find((m) => m.type === "TEST_SUPABASE_CONNECTION"));
  assert.deepEqual(teste, { type: "TEST_SUPABASE_CONNECTION" });
  assert.equal(o.el("feedback").textContent, "Conexão OK.");
  assert.match(o.el("feedback").className, /sucesso/);
  assert.equal(o.el("testar-conexao").textContent, "Testar conexão");
});

test("testar conexão sem sessão explica o que fazer NESTA tela (nunca manda abrir as Opções de dentro das Opções)", async () => {
  // Achado da homologação: a mensagem de AUTH_REQUIRED do background é escrita
  // para o painel do LinkedIn e manda "clique com o botão direito no ícone da
  // extensão > Opções" — texto absurdo para quem já está nas Opções.
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
      TEST_SUPABASE_CONNECTION: {
        ok: false,
        code: "AUTH_REQUIRED",
        message:
          "Faça login na extensão para continuar (clique com o botão direito no ícone da extensão > Opções).",
      },
    },
  });
  await o.bootar();

  await o.el("testar-conexao").disparar("click");
  await o.drenar();

  assert.equal(o.el("feedback").textContent, "Entre com sua conta para testar a conexão.");
  assert.match(o.el("feedback").className, /erro/);
  assert.ok(
    !o.el("feedback").textContent.includes("Opções"),
    "nunca instruir a abrir a tela em que o usuário já está",
  );
});

test("restaurar oficial limpa a chave digitada e recarrega o estado da configuração", async () => {
  let personalizada = true;
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: () => ({ ...CONFIG_OFICIAL, personalizada }),
      AUTH_GET_STATUS: { ok: true, authenticated: false },
      RESET_EXTENSION_CONFIG: () => {
        personalizada = false;
        return { ok: true };
      },
    },
  });
  await o.bootar();
  assert.equal(o.el("config-estado").textContent, "Configuração personalizada");
  o.el("supabase-key").value = "digitado-e-nao-salvo";

  await o.el("restaurar-oficial").disparar("click");
  await o.drenar();

  assert.ok(o.enviadas.some((m) => m.type === "RESET_EXTENSION_CONFIG"));
  assert.equal(o.el("supabase-key").value, "");
  assert.match(o.el("feedback").textContent, /oficial restaurada/i);
  assert.equal(o.el("config-estado").textContent, "Configuração oficial em uso");
});

test("atualização de status NUNCA arranca o usuário de dentro das configurações", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
      RESET_EXTENSION_CONFIG: { ok: true },
    },
  });
  await o.bootar();
  await o.el("abrir-config").disparar("click");

  await o.el("restaurar-oficial").disparar("click");
  await o.drenar();

  assert.deepEqual(
    o.viewVisivel(),
    ["view-config"],
    "quem está configurando continua configurando",
  );
});

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

test("submit do formulário faz login (Enter no campo, não só clique no botão)", async () => {
  let autenticado = false;
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: () => ({
        ok: true,
        authenticated: autenticado,
        email: autenticado ? "pessoa@ecprojetos.com.br" : undefined,
      }),
      AUTH_SIGN_IN: () => {
        autenticado = true;
        return { ok: true };
      },
    },
  });
  await o.bootar();
  o.el("auth-email").value = "  pessoa@ecprojetos.com.br  ";
  o.el("auth-password").value = "senha-de-teste";

  await o.el("form-login").disparar("submit");
  await o.drenar();

  const login = planificar(o.enviadas.find((m) => m.type === "AUTH_SIGN_IN"));
  assert.deepEqual(login, {
    type: "AUTH_SIGN_IN",
    email: "pessoa@ecprojetos.com.br",
    password: "senha-de-teste",
  });
  assert.equal(o.el("auth-password").value, "", "a senha sai do campo imediatamente");
  assert.deepEqual(o.viewVisivel(), ["view-sessao"]);
});

test("login recusado mantém a tela de login, explica o motivo e devolve o foco à senha", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
      // Mensagem CRUA do provedor, em inglês — a tela precisa traduzir.
      AUTH_SIGN_IN: {
        ok: false,
        code: "AUTH_INVALID_CREDENTIALS",
        message: "Invalid login credentials",
      },
    },
  });
  await o.bootar();
  o.el("auth-email").value = "pessoa@ecprojetos.com.br";
  o.el("auth-password").value = "errada";

  await o.el("form-login").disparar("submit");
  await o.drenar();

  assert.deepEqual(o.viewVisivel(), ["view-login"]);
  assert.equal(o.el("auth-feedback").textContent, "E-mail ou senha incorretos.");
  assert.ok(
    !/Invalid login credentials/.test(o.el("auth-feedback").textContent),
    "nunca despejar a mensagem em inglês do provedor na cara do usuário",
  );
  assert.match(o.el("auth-feedback").className, /erro/);
  assert.equal(o.el("auth-password").value, "", "senha nunca fica no campo após tentativa");
  assert.ok(o.el("auth-password").focado > 0);
  assert.equal(o.el("auth-entrar").disabled, false);
  assert.equal(o.el("auth-entrar").textContent, "Entrar");
});

test("campos vazios não chamam o background (nem e-mail, nem senha)", async () => {
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: { ok: true, authenticated: false },
    },
  });
  await o.bootar();
  const antes = o.enviadas.length;

  await o.el("form-login").disparar("submit");
  assert.equal(o.enviadas.length, antes);
  assert.match(o.el("auth-feedback").textContent, /e-mail/i);

  o.el("auth-email").value = "pessoa@ecprojetos.com.br";
  await o.el("form-login").disparar("submit");
  assert.equal(o.enviadas.length, antes);
  assert.match(o.el("auth-feedback").textContent, /senha/i);
});

test("sair encerra a sessão e devolve a tela ao login", async () => {
  let autenticado = true;
  const o = carregarOptions({
    respostas: {
      GET_EXTENSION_CONFIG: CONFIG_OFICIAL,
      AUTH_GET_STATUS: () => ({
        ok: true,
        authenticated: autenticado,
        email: autenticado ? "pessoa@ecprojetos.com.br" : undefined,
      }),
      AUTH_SIGN_OUT: () => {
        autenticado = false;
        return { ok: true };
      },
    },
  });
  await o.bootar();
  assert.deepEqual(o.viewVisivel(), ["view-sessao"]);

  await o.el("auth-sair").disparar("click");
  await o.drenar();

  assert.ok(o.enviadas.some((m) => m.type === "AUTH_SIGN_OUT"));
  assert.deepEqual(o.viewVisivel(), ["view-login"]);
  assert.equal(o.el("auth-sair").disabled, false);
});

test("background inacessível (lastError) não deixa a tela em branco nem trava botão", async () => {
  const o = carregarOptions({ lastError: { message: "Could not establish connection." } });
  await o.bootar();

  // Sem config e sem status, a tela precisa continuar utilizável no login.
  assert.deepEqual(o.viewVisivel(), ["view-login"]);
  assert.equal(o.el("supabase-url").value, "https://biwzcyeziuggvnsvyyks.supabase.co");
  assert.equal(o.el("auth-entrar").disabled, false);
});
