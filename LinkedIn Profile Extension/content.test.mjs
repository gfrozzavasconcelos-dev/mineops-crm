// ---------------------------------------------------------------------------
// Teste mínimo e isolado para content.js (desta pasta) — mesmo padrão de
// background.test.mjs/linkedin-utils.test.mjs (node:vm, sem rede/DOM real).
//
// content.js só roda de verdade dentro de uma página do LinkedIn (document/
// chrome.runtime reais) — aqui simulamos o mínimo necessário: `document`
// fica com `readyState: "loading"` de propósito, então `iniciar()` nunca é
// chamado automaticamente (só fica registrado num addEventListener que este
// teste nunca dispara) — evita precisar de um DOM completo só para carregar
// o arquivo. As funções de ação (consultarContatoAtual, cadastrarContatoAtual
// etc.) continuam chamáveis diretamente; elas mesmas checam `widgetRoot &&
// ...` antes de tocar no DOM, então funcionam com widgetRoot nulo sem lançar.
//
// Cobre o campo Observações (state machine + escaping) — não repete os
// testes já cobertos por background.test.mjs (CONTATOS_SELECT, roteamento).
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

// Elemento fake genérico o bastante para os poucos métodos que garantirWidget()
// usa em cadeia (addEventListener, querySelector aninhado, classList, innerHTML).
// `registro` (opcional) é o mesmo Map usado por document.getElementById/
// appendChild do sandbox — permite que remove() desfaça o registro pelo id
// vigente no momento da chamada (o id só é setado DEPOIS de createElement).
function elementoFake(registro) {
  const el = {
    id: "",
    innerHTML: "",
    style: {},
    hidden: false,
    disabled: false,
    textContent: "",
    // Simplificação aceitável para este fake: um elemento criado por este
    // helper é considerado "conectado" até remove() ser chamado (real
    // isConnected depende de estar de fato na árvore do documento, mas aqui
    // registro/getElementById já é a fonte de verdade sobre isso).
    isConnected: true,
    classList: { toggle: () => {} },
    addEventListener: () => {},
    querySelector: () => elementoFake(registro),
    appendChild: () => {},
    remove: () => {
      el.isConnected = false;
      if (registro && el.id) registro.delete(el.id);
    },
  };
  return el;
}

function carregarSandbox({
  href = "https://www.linkedin.com/in/joao-silva",
  sendMessageImpl,
  readyState = "loading", // iniciar() nunca roda de verdade neste teste, por padrão
  addEventListenerImpl,
  appendChildImpl,
  onRuntimeMessage, // captura o listener de chrome.runtime.onMessage.addListener (PING/OPEN_PANEL)
} = {}) {
  // Registro simples de elementos anexados a document.body, por id — permite
  // que getElementById reflita de verdade o que foi (ou não) anexado, sem
  // precisar de um DOM real. Sem isso, garantirWidget() (que agora confirma
  // via getElementById se o host anterior ainda está no documento antes de
  // reaproveitá-lo — ver content.js) recriaria o host em toda chamada
  // seguinte, mesmo quando não deveria.
  const registroPorId = new Map();
  const contadores = { appendsBody: 0 };
  const sandbox = {
    URL: globalThis.URL,
    location: { href },
    document: {
      readyState,
      addEventListener: addEventListenerImpl || (() => {}),
      createElement: () => elementoFake(registroPorId),
      getElementById: (id) => registroPorId.get(id) || null,
      body: {
        appendChild: (el) => {
          contadores.appendsBody++;
          if (el && el.id) registroPorId.set(el.id, el);
          if (appendChildImpl) appendChildImpl(el);
        },
      },
      documentElement: { appendChild: () => {} },
      querySelector: () => null, // extração sem override: comportamento seguro (nada encontrado)
    },
    __contadores: contadores,
    window: { addEventListener: () => {} },
    chrome: {
      runtime: {
        sendMessage:
          sendMessageImpl ||
          ((_msg, cb) =>
            cb({ ok: false, code: "NETWORK_ERROR", message: "stub sem implementação" })),
        lastError: undefined,
        // openOptionsPage NÃO é declarado aqui DE PROPÓSITO: em content script
        // real essa função não existe (o content script só recebe um
        // subconjunto de chrome.runtime — sendMessage, connect, getURL,
        // getManifest, id, onMessage, onConnect). O fake antigo declarava
        // `openOptionsPage: () => {}`, ou seja, era MAIS capaz que a
        // plataforma real — e foi exatamente por isso que 274 testes não
        // pegaram o bug de "clicar em 'Abrir configurações' não abre nada".
        // Mantendo o fake fiel à realidade, qualquer tentativa de chamar essa
        // função no content script quebra o teste, como deve.
        onMessage: { addListener: onRuntimeMessage || (() => {}) },
        getManifest: () => ({ version: "1.0.0" }),
      },
      storage: { local: { get: () => {}, set: () => {} } },
    },
    setInterval: () => 0,
    clearInterval: () => {},
    // Fake — a detecção de relacionamento cria um MutationObserver quando a
    // 1ª tentativa não é suficiente; nunca dispara de verdade nestes testes
    // (o loop/timeout de segurança já cobre o retry sem precisar de mutação
    // real simulada).
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    // Resolve na hora (sem esperar de verdade) — os testes de retry de
    // extração não precisam de tempo real, só da lógica de tentativas/parada.
    setTimeout: (fn) => {
      fn();
      return 0;
    },
    clearTimeout: () => {},
    importScripts: () => {
      vm.runInContext(linkedinUtilsSource, sandbox, { filename: "linkedin-utils.js" });
    },
  };
  vm.createContext(sandbox);
  // content.js não usa importScripts (só background.js usa) — carrega
  // linkedin-utils.js primeiro, no MESMO contexto, replicando a ordem real
  // do manifest.json (content_scripts: ["linkedin-utils.js", "content.js"]).
  vm.runInContext(linkedinUtilsSource, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext(contentSource, sandbox, { filename: "content.js" });
  vm.runInContext("this.state = state; this.getRequestGeneration = () => requestGeneration;", sandbox);
  return sandbox;
}

test("valorObservacoesAtual: contato sem observação retorna string vazia (textarea vazio)", () => {
  const sandbox = carregarSandbox();
  assert.equal(sandbox.valorObservacoesAtual({ observacoes: null }), "");
  assert.equal(sandbox.valorObservacoesAtual(null), "");
});

test("valorObservacoesAtual: prefere o draft local sobre o valor do servidor (nunca perde edição em andamento)", () => {
  const sandbox = carregarSandbox();
  sandbox.state.observacoesEditadas = "rascunho não salvo";
  assert.equal(
    sandbox.valorObservacoesAtual({ observacoes: "valor antigo do servidor" }),
    "rascunho não salvo",
  );
});

test("valorObservacoesAtual: sem draft local, usa o valor do servidor", () => {
  const sandbox = carregarSandbox();
  sandbox.state.observacoesEditadas = null;
  assert.equal(sandbox.valorObservacoesAtual({ observacoes: "valor salvo" }), "valor salvo");
});

test("renderTextareaObservacoes: preserva quebras de linha (não escapa \\n)", () => {
  const sandbox = carregarSandbox();
  const html = sandbox.renderTextareaObservacoes({
    id: "x",
    valor: "linha 1\nlinha 2\nlinha 3",
    disabled: false,
  });
  assert.match(html, /linha 1\nlinha 2\nlinha 3/);
});

test("renderTextareaObservacoes: trata HTML salvo como texto puro (nunca innerHTML de conteúdo não confiável)", () => {
  const sandbox = carregarSandbox();
  const malicioso = "<script>alert(1)</script><img src=x onerror=alert(2)>";
  const html = sandbox.renderTextareaObservacoes({ id: "x", valor: malicioso, disabled: false });
  assert.ok(!html.includes("<script>"), "não deveria conter uma tag <script> literal");
  assert.ok(html.includes("&lt;script&gt;"), "deveria conter a versão escapada");
});

test("onPanelBodyInput: editar observações do contato existente muda o estado para 'alterado'", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = { id: "c1", observacoes: "original" };
  sandbox.state.observacoesEstado = "salvo";
  sandbox.onPanelBodyInput({ target: { id: "mineops-crm-observacoes", value: "editado" } });
  assert.equal(sandbox.state.observacoesEditadas, "editado");
  assert.equal(sandbox.state.observacoesEstado, "alterado");
});

test("onPanelBodyInput: digitar o mesmo valor original volta o estado para 'salvo' (não 'alterado' à toa)", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = { id: "c1", observacoes: "original" };
  sandbox.onPanelBodyInput({ target: { id: "mineops-crm-observacoes", value: "original" } });
  assert.equal(sandbox.state.observacoesEstado, "salvo");
});

test("onPanelBodyInput: contato sem observação prévia (null) — digitar qualquer texto conta como alterado", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = { id: "c1", observacoes: null };
  sandbox.onPanelBodyInput({
    target: { id: "mineops-crm-observacoes", value: "primeira observação" },
  });
  assert.equal(sandbox.state.observacoesEstado, "alterado");
});

test("salvarObservacoesContatoAtual: sucesso persiste, reconsulta (mesmo select) e confirma sem request separado", async () => {
  let mensagensEnviadas = [];
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      mensagensEnviadas.push(msg.type);
      if (msg.type === "UPDATE_CONTACT_OBSERVACOES") {
        cb({
          ok: true,
          contact: { id: "c1", observacoes: msg.observacoes, status: "Não abordado" },
          code: "CONTACT_UPDATED",
        });
      }
    },
  });
  sandbox.state.contact = { id: "c1", observacoes: "antiga" };
  sandbox.state.observacoesEditadas = "nova observação salva";
  await sandbox.salvarObservacoesContatoAtual();

  assert.deepEqual(mensagensEnviadas, ["UPDATE_CONTACT_OBSERVACOES"]); // uma única mensagem — sem request separado
  assert.equal(sandbox.state.contact.observacoes, "nova observação salva");
  assert.equal(sandbox.state.observacoesEstado, "salvo");
  assert.equal(sandbox.state.observacoesEditadas, null); // draft consumido — vira o valor oficial
});

test("salvarObservacoesContatoAtual: falha de rede preserva o texto digitado (nunca perde o rascunho)", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({ ok: false, code: "NETWORK_ERROR", message: "Falha de conexão." }),
  });
  sandbox.state.contact = { id: "c1", observacoes: "antiga" };
  sandbox.state.observacoesEditadas = "texto que não pode se perder";
  await sandbox.salvarObservacoesContatoAtual();

  assert.equal(sandbox.state.observacoesEditadas, "texto que não pode se perder");
  assert.equal(sandbox.state.observacoesEstado, "erro");
  assert.ok(sandbox.state.observacoesErro); // erro inline, não troca de fase
  assert.notEqual(sandbox.state.phase, "error"); // não substitui o painel inteiro
});

test("cadastrarContatoAtual: envia a observação digitada no formulário de cadastro", async () => {
  let payloadRecebido = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      if (msg.type === "CREATE_CONTACT_IF_NOT_EXISTS") {
        payloadRecebido = msg;
        cb({
          ok: true,
          created: true,
          code: "CONTACT_CREATED",
          contact: { id: "novo", observacoes: msg.observacoes, status: "Não abordado" },
        });
      }
    },
  });
  sandbox.state.extracted = {
    nome: "Fulano",
    cargo: "Gerente",
    empresa: "ACME",
    linkedinUrl: "https://www.linkedin.com/in/fulano",
  };
  sandbox.state.observacoesNovoContato = "observação do cadastro";
  await sandbox.cadastrarContatoAtual();

  assert.equal(payloadRecebido.observacoes, "observação do cadastro");
  assert.equal(sandbox.state.contact.observacoes, "observação do cadastro"); // reconsultado/confirmado
  assert.equal(sandbox.state.observacoesEstado, "salvo");
});

test("resetarEstadoParaNovoPerfil: limpa toda observação do perfil anterior (nunca vaza para o próximo contato)", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = { id: "c1", observacoes: "observação do contato anterior" };
  sandbox.state.observacoesEditadas = "rascunho não salvo do contato anterior";
  sandbox.state.observacoesEstado = "alterado";
  sandbox.state.observacoesErro = "algum erro anterior";
  sandbox.state.observacoesNovoContato = "rascunho de cadastro anterior";

  sandbox.resetarEstadoParaNovoPerfil();

  assert.equal(sandbox.state.contact, null);
  assert.equal(sandbox.state.observacoesEditadas, null);
  assert.equal(sandbox.state.observacoesEstado, "salvo");
  assert.equal(sandbox.state.observacoesErro, null);
  assert.equal(sandbox.state.observacoesNovoContato, "");
});

test("consultarContatoAtual: erro na consulta não apaga um draft de observações já existente em memória", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({ ok: false, code: "NETWORK_ERROR", message: "Falha de conexão." }),
  });
  sandbox.state.observacoesEditadas = "rascunho que não deveria ser tocado por um erro de consulta";
  await sandbox.consultarContatoAtual();

  assert.equal(sandbox.state.phase, "error");
  assert.equal(
    sandbox.state.observacoesEditadas,
    "rascunho que não deveria ser tocado por um erro de consulta",
  );
});

// ---------------------------------------------------------------------------
// Auditoria final (nova tarefa) — duplicidade de linkedin_normalizado, campos
// editáveis no cadastro, retry de extração, popstate, link Abrir no CRM.
// ---------------------------------------------------------------------------

test("consultarContatoAtual: resposta status:'ambiguous' entra na fase 'ambiguous' e não expõe nenhuma ação de edição", async () => {
  const contatosDuplicados = [
    { id: "a", nome: "Carlos A" },
    { id: "b", nome: "Carlos B" },
  ];
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({ ok: true, status: "ambiguous", contact: null, candidates: contatosDuplicados, conflitos: ["LINKEDIN_DUPLICADO"] }),
  });
  await sandbox.consultarContatoAtual();

  assert.equal(sandbox.state.phase, "ambiguous");
  assert.equal(sandbox.state.contact, null);
  assert.deepEqual(
    sandbox.state.ambiguousContacts.map((c) => c.id),
    ["a", "b"],
  );
});

test("resetarEstadoParaNovoPerfil: limpa ambiguousContacts e extractionEditadoManualmente", () => {
  const sandbox = carregarSandbox();
  sandbox.state.ambiguousContacts = [{ id: "a" }, { id: "b" }];
  sandbox.state.extractionEditadoManualmente = true;

  sandbox.resetarEstadoParaNovoPerfil();

  assert.equal(sandbox.state.ambiguousContacts.length, 0);
  assert.equal(sandbox.state.extractionEditadoManualmente, false);
});

test("onPanelBodyInput: editar Nome no cadastro atualiza state.extracted.nome e marca edição manual", () => {
  const sandbox = carregarSandbox();
  sandbox.state.extracted = { nome: "", cargo: "", empresa: "", linkedinUrl: "x" };
  sandbox.onPanelBodyInput({
    target: { id: "mineops-crm-nome-novo", value: "Corrigido Manualmente" },
  });

  assert.equal(sandbox.state.extracted.nome, "Corrigido Manualmente");
  assert.equal(sandbox.state.extractionEditadoManualmente, true);
});

test("onPanelBodyInput: editar Cargo no cadastro atualiza state.extracted.cargo", () => {
  const sandbox = carregarSandbox();
  sandbox.state.extracted = { nome: "Fulano", cargo: "", empresa: "", linkedinUrl: "x" };
  sandbox.onPanelBodyInput({
    target: { id: "mineops-crm-cargo-novo", value: "Gerente de Operações" },
  });

  assert.equal(sandbox.state.extracted.cargo, "Gerente de Operações");
});

test("cadastrarContatoAtual: nunca envia mensagem quando o nome está vazio (defesa extra além do botão desabilitado)", async () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamadas++;
      cb({ ok: true, created: true, contact: { id: "x" } });
    },
  });
  sandbox.state.extracted = { nome: "   ", cargo: "Gerente", empresa: "", linkedinUrl: "x" };
  await sandbox.cadastrarContatoAtual();

  assert.equal(chamadas, 0);
});

test("crmAppUrlValida / renderLinkAbrirNoCrm: URL ausente mostra aviso desabilitado com 'Abrir configurações', não um link quebrado", () => {
  const sandbox = carregarSandbox();
  sandbox.state.crmAppUrl = "";
  const html = sandbox.renderLinkAbrirNoCrm("contato-1");

  assert.ok(!html.includes("<a "), "não deveria renderizar um <a> quando a URL está ausente");
  assert.match(html, /abrir-configuracoes/);
});

test("crmAppUrlValida / renderLinkAbrirNoCrm: URL malformada também cai no estado desabilitado (nunca monta href quebrado)", () => {
  const sandbox = carregarSandbox();
  sandbox.state.crmAppUrl = "não-é-uma-url";
  const html = sandbox.renderLinkAbrirNoCrm("contato-1");

  assert.ok(!html.includes("<a "));
});

test("crmAppUrlValida / renderLinkAbrirNoCrm: URL válida gera o link com o ID do contato e nova aba", () => {
  const sandbox = carregarSandbox();
  sandbox.state.crmAppUrl = "http://localhost:8080";
  const html = sandbox.renderLinkAbrirNoCrm("contato-1");

  assert.match(html, /href="http:\/\/localhost:8080\/contatos\/contato-1"/);
  assert.match(html, /target="_blank"/);
});

test("atualizarStatusContatoAtual: clique duplo imediato gera só 1 mensagem (guard por state.busy)", async () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamadas++;
      cb({ ok: true, contact: { id: "c1", status: "Convite enviado" } });
    },
  });
  sandbox.state.contact = { id: "c1", status: "Não abordado" };

  const p1 = sandbox.atualizarStatusContatoAtual("Convite enviado");
  const p2 = sandbox.atualizarStatusContatoAtual("Convite enviado"); // clique duplo, sem esperar o 1º
  await Promise.all([p1, p2]);

  assert.equal(chamadas, 1);
});

test("salvarObservacoesContatoAtual: clique duplo imediato gera só 1 mensagem", async () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamadas++;
      cb({ ok: true, contact: { id: "c1", observacoes: "x" } });
    },
  });
  sandbox.state.contact = { id: "c1", observacoes: "antiga" };
  sandbox.state.observacoesEditadas = "nova";

  const p1 = sandbox.salvarObservacoesContatoAtual();
  const p2 = sandbox.salvarObservacoesContatoAtual();
  await Promise.all([p1, p2]);

  assert.equal(chamadas, 1);
});

test("garantirWidget: chamado duas vezes não duplica o painel (mesma raiz, um único appendChild em body)", () => {
  const sandbox = carregarSandbox();
  const r1 = sandbox.garantirWidget();
  const r2 = sandbox.garantirWidget();

  assert.equal(sandbox.__contadores.appendsBody, 1);
  assert.equal(r1, r2);
});

test("garantirWidget: host removido do documento (ex.: LinkedIn substituiu o <body>) é recriado na próxima chamada", () => {
  const sandbox = carregarSandbox();
  const r1 = sandbox.garantirWidget();
  // Simula o host tendo sido removido do documento por fora (nunca via
  // garantirWidget) — getElementById para de encontrá-lo a partir daqui.
  sandbox.document.getElementById("mineops-crm-widget").remove();
  const r2 = sandbox.garantirWidget();

  assert.equal(sandbox.__contadores.appendsBody, 2, "deveria recriar o host quando ele não está mais no documento");
  assert.notEqual(r1, r2);
});

test("garantirWidget: nunca anexa em document.documentElement (só em document.body)", () => {
  const sandbox = carregarSandbox();
  let appendsNoHtml = 0;
  sandbox.document.documentElement = {
    appendChild: () => {
      appendsNoHtml++;
    },
  };
  sandbox.garantirWidget();
  assert.equal(appendsNoHtml, 0);
});

test("garantirWidget: cria o widget diretamente no DOM normal (nunca Shadow DOM) com o id mineops-crm-widget", () => {
  // Regressão desta restauração: uma versão anterior envolvia o botão/painel
  // num Shadow DOM (attachShadow) estilizado por fetch assíncrono — o botão
  // deve ser um elemento comum, anexado direto a document.body, estilizado
  // de forma síncrona pelo content_scripts.css do manifest (ver manifest.json).
  const sandbox = carregarSandbox();
  let hostCriado = null;
  sandbox.document.body = {
    appendChild: (el) => {
      hostCriado = el;
    },
  };
  sandbox.garantirWidget();
  assert.equal(hostCriado.id, "mineops-crm-widget");
  assert.equal(typeof hostCriado.attachShadow, "undefined", "não deveria usar Shadow DOM");
});

test("garantirWidget: remove um widget órfão (mesmo id) antes de criar um novo, se existir", () => {
  const sandbox = carregarSandbox();
  let removido = false;
  sandbox.document.getElementById = (id) => {
    if (id !== "mineops-crm-widget") return null;
    return {
      remove: () => {
        removido = true;
      },
    };
  };
  sandbox.garantirWidget();
  assert.equal(removido, true);
});

test("iniciar(): registra um listener de popstate (detecção instantânea de voltar/avançar do navegador)", () => {
  const sandbox = carregarSandbox();
  const eventosRegistrados = [];
  sandbox.window = { addEventListener: (tipo) => eventosRegistrados.push(tipo) };

  sandbox.iniciar();

  assert.ok(eventosRegistrados.includes("popstate"));
});

test("tentarCompletarExtracao: preenche o nome quando a extração inicial veio vazia, e para assim que encontra", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.extractLinkedinProfileData = () => {
    chamadas++;
    if (chamadas < 3) return { nome: "", cargo: "", empresa: "" };
    return { nome: "Fulano de Tal", cargo: "Gerente", empresa: "ACME" };
  };
  sandbox.state.phase = "not_found";
  sandbox.state.extracted = { nome: "", cargo: "", empresa: "", linkedinUrl: "x" };

  await sandbox.tentarCompletarExtracao(0);

  assert.equal(sandbox.state.extracted.nome, "Fulano de Tal");
  assert.equal(chamadas, 3);
});

test("tentarCompletarExtracao: cancela sozinho se o perfil mudar no meio do retry (requestGeneration)", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.extractLinkedinProfileData = () => {
    chamadas++;
    sandbox.resetarEstadoParaNovoPerfil(); // troca de perfil de verdade, no meio do retry
    return { nome: "", cargo: "", empresa: "" };
  };
  sandbox.state.phase = "not_found";
  sandbox.state.extracted = { nome: "", cargo: "", empresa: "", linkedinUrl: "x" };

  await sandbox.tentarCompletarExtracao(0); // 0 = geração vigente antes do reset simulado acima

  assert.equal(chamadas, 1, "não deveria continuar tentando depois que o perfil mudou");
});

test("tentarCompletarExtracao: nunca sobrescreve uma edição manual do usuário", async () => {
  const sandbox = carregarSandbox();
  sandbox.extractLinkedinProfileData = () => ({
    nome: "Nome Extraído Tarde Demais",
    cargo: "",
    empresa: "",
  });
  sandbox.state.phase = "not_found";
  sandbox.state.extractionEditadoManualmente = true;
  sandbox.state.extracted = { nome: "", cargo: "", empresa: "", linkedinUrl: "x" };

  await sandbox.tentarCompletarExtracao(0);

  assert.equal(sandbox.state.extracted.nome, "");
});

// ---------------------------------------------------------------------------
// Auditoria: "a extensão não aparece em nenhum perfil do LinkedIn". Testes de
// resiliência da inicialização — o widget precisa aparecer mesmo com erro de
// extração/background, e a inicialização não pode falhar silenciosamente.
// ---------------------------------------------------------------------------

test("iniciar(): cria o widget de forma síncrona, sem depender de nenhuma extração/consulta ter terminado", () => {
  const sandbox = carregarSandbox();
  sandbox.iniciar();
  // garantirWidget() já rodou dentro de iniciar() (host anexado a document.body)
  // mesmo sem nenhum await e sem o painel ter sido aberto (nenhuma consulta ao
  // CRM foi disparada, já que state.panelOpen começa false). onLocationChange()
  // chama garantirWidget() de novo (via atualizarVisibilidadeBotao) — deveria
  // reaproveitar o mesmo host, nunca criar um 2º.
  assert.equal(sandbox.__contadores.appendsBody, 1);
});

test("consultarContatoAtual: extractLinkedinProfileData() lançando não impede a fase 'not_found' de aparecer", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: true, found: false }),
  });
  sandbox.extractLinkedinProfileData = () => {
    throw new Error("DOM do LinkedIn mudou de um jeito inesperado");
  };
  await sandbox.consultarContatoAtual();

  assert.equal(sandbox.state.phase, "not_found");
  assert.equal(sandbox.state.extracted.nome, "");
  assert.equal(sandbox.state.extracted.cargo, "");
  assert.equal(sandbox.state.extracted.empresa, "");
});

test("consultarContatoAtual: erro de extração não remove o botão CRM do documento (widget continua montado)", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: true, found: false }),
  });
  sandbox.iniciar(); // botão já montado antes de qualquer consulta, como no fluxo real
  sandbox.extractLinkedinProfileData = () => {
    throw new Error("DOM do LinkedIn mudou de um jeito inesperado");
  };
  await sandbox.consultarContatoAtual();

  assert.equal(sandbox.__contadores.appendsBody, 1, "nenhum 2º host deveria ter sido criado");
  assert.equal(sandbox.estaWidgetMontado(), true, "o botão CRM deveria continuar no documento mesmo com erro de extração");
});

test("navegação SPA (troca de perfil sem reload): o botão CRM permanece o mesmo elemento único, nunca duplica", async () => {
  const sandbox = carregarSandbox({
    href: "https://www.linkedin.com/in/joao-silva",
    sendMessageImpl: (_msg, cb) => cb({ ok: true, found: false }),
  });
  sandbox.iniciar();
  assert.equal(sandbox.__contadores.appendsBody, 1);

  // Simula 3 navegações SPA seguidas (LinkedIn nunca recarrega a página) —
  // cada troca de perfil dispara onLocationChange, mas garantirWidget()
  // sempre reaproveita o mesmo elemento já presente no documento.
  for (const slug of ["maria-souza", "carlos-lima", "joao-silva"]) {
    sandbox.location.href = `https://www.linkedin.com/in/${slug}`;
    await sandbox.onLocationChange();
  }

  assert.equal(sandbox.__contadores.appendsBody, 1, "nunca deveria criar um 2º botão ao longo de várias navegações SPA");
  assert.equal(sandbox.estaWidgetMontado(), true);
});

test("onLocationChange: falha do background (NETWORK_ERROR) na consulta automática não impede o widget de já existir", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: false, code: "NETWORK_ERROR", message: "sem rede" }),
  });
  sandbox.iniciar();
  sandbox.state.panelOpen = true; // simula painel já aberto ao navegar
  await sandbox.onLocationChange();

  assert.equal(sandbox.__contadores.appendsBody, 1, "o widget deveria continuar existindo (nenhum 2º host criado) mesmo com o background falhando");
});

test("onLocationChange: nunca lança mesmo se normalizeLinkedinUrl (ou qualquer dependência) explodir — usa montarPainelDeErroFatal", () => {
  const sandbox = carregarSandbox();
  sandbox.normalizeLinkedinUrl = () => {
    throw new Error("falha simulada");
  };
  let painelErroMontado = false;
  sandbox.montarPainelDeErroFatal = () => {
    painelErroMontado = true;
  };
  assert.doesNotThrow(() => sandbox.onLocationChange());
  assert.equal(painelErroMontado, true);
});

test("iniciarComDiagnostico: erro em iniciar() é capturado e aciona montarPainelDeErroFatal, nunca propaga", () => {
  const sandbox = carregarSandbox();
  sandbox.iniciar = () => {
    throw new Error("falha simulada de inicialização");
  };
  let painelErroMontado = false;
  sandbox.montarPainelDeErroFatal = () => {
    painelErroMontado = true;
  };
  assert.doesNotThrow(() => sandbox.iniciarComDiagnostico());
  assert.equal(painelErroMontado, true);
});

test("enviarMensagem: chrome.runtime.lastError marca state.backgroundAcessivel como false", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      sandbox.chrome.runtime.lastError = { message: "Extension context invalidated." };
      cb(undefined);
      sandbox.chrome.runtime.lastError = undefined;
    },
  });
  await sandbox.enviarMensagem({ type: "GET_CONTACT_BY_LINKEDIN", linkedinUrl: "x" });
  assert.equal(sandbox.state.backgroundAcessivel, false);
});

test("enviarMensagem: resposta normal marca state.backgroundAcessivel como true", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: true, found: false }),
  });
  await sandbox.enviarMensagem({ type: "GET_CONTACT_BY_LINKEDIN", linkedinUrl: "x" });
  assert.equal(sandbox.state.backgroundAcessivel, true);
});

test("content script carregado com document.readyState já 'complete' (SPA/navegação tardia): inicializa imediatamente, sem esperar DOMContentLoaded", () => {
  // document_idle (run_at do manifest) sempre dispara DEPOIS do DOMContentLoaded
  // — na prática, readyState já está "interactive"/"complete" quando o content
  // script roda de verdade; este é o caminho normal, não um caso raro.
  // Não usa uma flag "qualquer addEventListener conta" — iniciar() também
  // registra popstate/visibilitychange no document/window nesse mesmo
  // carregamento (Seção 7 do pedido: reverificação ao retomar o foco da
  // aba), então só o tipo "DOMContentLoaded" especificamente importa aqui.
  let domContentLoadedRegistrado = false;
  const sandbox = carregarSandbox({
    readyState: "complete",
    addEventListenerImpl: (tipo) => {
      if (tipo === "DOMContentLoaded") domContentLoadedRegistrado = true;
    },
  });
  assert.equal(domContentLoadedRegistrado, false, "não deveria registrar um listener de DOMContentLoaded quando o DOM já carregou");
  assert.equal(sandbox.__contadores.appendsBody, 1, "o widget deveria já existir imediatamente após o carregamento do módulo");
});

test("consultarContatoAtual: SUPABASE_NOT_CONFIGURED mostra a mensagem de erro de permissão/config, não trava o painel", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({ ok: false, code: "SUPABASE_NOT_CONFIGURED", message: "Supabase URL não configurada." }),
  });
  await sandbox.consultarContatoAtual();

  assert.equal(sandbox.state.phase, "error");
  // FEEDBACK é const de topo, invisível como sandbox.FEEDBACK (mesmo motivo de
  // widgetRoot) — texto literal, igual ao definido em content.js.
  // "Config ausente" tem mensagem PRÓPRIA desde 2026-08-03: antes caía na frase
  // genérica sobre RLS/chave, que mandava investigar a policy quando o caso era
  // simplesmente "nunca foi configurado". Ação correta aqui é configurar, não
  // logar nem mexer em RLS.
  assert.equal(
    sandbox.state.message,
    "Extensão sem URL/chave do Supabase configuradas. Abra as configurações e use 'Restaurar padrão'.",
  );
  assert.ok(
    !sandbox.state.message.includes("RLS"),
    "config ausente nunca deve mandar o usuário investigar RLS",
  );
  // O painel de erro sempre oferece "Tentar novamente"/"Abrir configurações" —
  // nunca fica sem nenhuma ação (ver renderErro()).
  const html = sandbox.renderErro();
  assert.match(html, /abrir-configuracoes/);
  assert.match(html, /consultar-novamente/);
});

test("content script carregado com document.readyState 'loading': aguarda DOMContentLoaded antes de criar o widget", () => {
  let callbackRegistrado = null;
  const sandbox = carregarSandbox({
    readyState: "loading",
    addEventListenerImpl: (tipo, cb) => {
      if (tipo === "DOMContentLoaded") callbackRegistrado = cb;
    },
  });
  assert.equal(sandbox.__contadores.appendsBody, 0, "não deveria criar o widget antes do DOMContentLoaded disparar");
  assert.ok(typeof callbackRegistrado === "function", "deveria ter registrado um listener de DOMContentLoaded");

  callbackRegistrado(); // simula o evento disparando
  assert.equal(sandbox.__contadores.appendsBody, 1, "o widget deveria existir depois do DOMContentLoaded disparar");
});

// ---------------------------------------------------------------------------
// Estratégia resiliente (launcher + PING/OPEN_PANEL + storage) — auditoria
// "launcher não aparece automaticamente".
// ---------------------------------------------------------------------------

test("chrome.runtime.onMessage: responde EC_CRM_PING com ok:true, version e widgetMounted (nunca expõe token/chave)", () => {
  let listenerRegistrado = null;
  const sandbox = carregarSandbox({
    onRuntimeMessage: (fn) => {
      listenerRegistrado = fn;
    },
  });
  sandbox.iniciar(); // monta o widget antes do PING, para widgetMounted refletir isso

  let respostaRecebida = null;
  listenerRegistrado({ type: "EC_CRM_PING" }, {}, (r) => {
    respostaRecebida = r;
  });

  assert.equal(respostaRecebida.ok, true);
  assert.equal(respostaRecebida.widgetMounted, true);
  assert.equal(respostaRecebida.version, "1.0.0");
  assert.ok(!("key" in respostaRecebida) && !("token" in respostaRecebida));
});

test("chrome.runtime.onMessage: EC_CRM_PING antes de qualquer montagem responde widgetMounted:false (nunca lança)", () => {
  let listenerRegistrado = null;
  carregarSandbox({
    onRuntimeMessage: (fn) => {
      listenerRegistrado = fn;
    },
  });
  let respostaRecebida = null;
  assert.doesNotThrow(() => {
    listenerRegistrado({ type: "EC_CRM_PING" }, {}, (r) => {
      respostaRecebida = r;
    });
  });
  assert.equal(respostaRecebida.ok, true);
  assert.equal(respostaRecebida.widgetMounted, false);
});

test("chrome.runtime.onMessage: EC_CRM_OPEN_PANEL monta o widget (se preciso) e abre o painel", () => {
  let listenerRegistrado = null;
  const sandbox = carregarSandbox({
    onRuntimeMessage: (fn) => {
      listenerRegistrado = fn;
    },
  });
  // Nenhuma montagem prévia — simula o clique no ícone chegando antes de
  // qualquer outra inicialização.
  let respostaRecebida = null;
  listenerRegistrado({ type: "EC_CRM_OPEN_PANEL" }, {}, (r) => {
    respostaRecebida = r;
  });

  assert.equal(respostaRecebida.ok, true);
  assert.equal(sandbox.state.panelOpen, true);
  assert.equal(sandbox.__contadores.appendsBody, 1, "deveria ter montado o widget");
});

test("chrome.runtime.onMessage: tipo desconhecido não lança e não chama sendResponse com erro genérico indevido", () => {
  let listenerRegistrado = null;
  carregarSandbox({
    onRuntimeMessage: (fn) => {
      listenerRegistrado = fn;
    },
  });
  assert.doesNotThrow(() => listenerRegistrado({ type: "TIPO_QUE_NAO_EXISTE" }, {}, () => {}));
});

test("onToggleClick: clique abre o painel quando estava fechado", () => {
  const sandbox = carregarSandbox();
  sandbox.garantirWidget();
  sandbox.state.panelOpen = false;
  sandbox.onToggleClick();
  assert.equal(sandbox.state.panelOpen, true);
});

test("onToggleClick: clique fecha o painel quando já estava aberto", () => {
  const sandbox = carregarSandbox();
  sandbox.garantirWidget();
  sandbox.state.panelOpen = true;
  sandbox.onToggleClick();
  assert.equal(sandbox.state.panelOpen, false);
});

test("setPanelOpen: persiste o estado aberto/fechado em chrome.storage.local (mineops_crm_panel_open)", () => {
  const sandbox = carregarSandbox();
  let chavesGravadas = null;
  sandbox.chrome.storage.local.set = (obj) => {
    chavesGravadas = obj;
  };
  sandbox.garantirWidget();
  sandbox.setPanelOpen(true);
  assert.equal(chavesGravadas.mineops_crm_panel_open, true);
});

test("setPanelOpen: falha ao persistir (chrome.storage indisponível) nunca impede o painel de abrir", () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage = undefined; // simula ambiente sem storage disponível
  sandbox.garantirWidget();
  assert.doesNotThrow(() => sandbox.setPanelOpen(true));
  assert.equal(sandbox.state.panelOpen, true);
});

test("restaurarPanelOpen: reabre o painel automaticamente se estava aberto na última sessão", () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: true, found: false }),
  });
  sandbox.chrome.storage.local.get = (_chaves, cb) => cb({ mineops_crm_panel_open: true });
  sandbox.garantirWidget();
  sandbox.restaurarPanelOpen();
  assert.equal(sandbox.state.panelOpen, true);
});

test("restaurarPanelOpen: painel permanece fechado se não havia nada salvo (padrão: recolhido)", () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = (_chaves, cb) => cb({});
  sandbox.garantirWidget();
  sandbox.restaurarPanelOpen();
  assert.equal(sandbox.state.panelOpen, false);
});

test("estaWidgetMontado: false antes de garantirWidget(), true depois", () => {
  const sandbox = carregarSandbox();
  assert.equal(sandbox.estaWidgetMontado(), false);
  sandbox.garantirWidget();
  assert.equal(sandbox.estaWidgetMontado(), true);
});

test("estaWidgetMontado: volta a false se o host for removido do documento (DevTools, LinkedIn, etc.)", () => {
  const sandbox = carregarSandbox();
  sandbox.garantirWidget();
  assert.equal(sandbox.estaWidgetMontado(), true);
  sandbox.document.getElementById("mineops-crm-widget").remove();
  assert.equal(sandbox.estaWidgetMontado(), false);
});

test("botão do launcher usa o texto 'CRM' (restauração desta tarefa — não 'EC CRM')", () => {
  assert.match(contentSource, /id="mineops-crm-toggle"[^>]*>CRM</);
  assert.doesNotMatch(contentSource, />EC CRM</);
});

test("garantirWidget: nunca usa Shadow DOM (regressão desta restauração — CSS síncrono via content_scripts.css do manifest)", () => {
  assert.doesNotMatch(contentSource, /\.attachShadow\(/);
  assert.doesNotMatch(contentSource, /function carregarEstiloPainel/);
});

test("nenhuma chave de chrome.storage usada por content.js tem o prefixo genérico 'crm_' sem o namespace mineops_ (evita ambiguidade com a outra extensão EC Projetos)", () => {
  const chavesStorage = contentSource.match(/STORAGE_KEY_\w+\s*=\s*"([^"]+)"/g) || [];
  assert.ok(chavesStorage.length > 0, "deveria haver ao menos 1 chave de storage declarada");
  for (const declaracao of chavesStorage) {
    assert.match(declaracao, /"mineops_/, `chave de storage deveria começar com "mineops_": ${declaracao}`);
  }
});

// ---------------------------------------------------------------------------
// extractLinkedinProfileData() — extração de nome/cargo/empresa do cabeçalho
// real do perfil. O LinkedIn atual não usa <h1> nem classes CSS estáveis
// (ver content.js), então os fakes abaixo simulam apenas o que a extração de
// verdade usa: tagName, textContent, children, getAttribute, closest,
// querySelector(All) e getBoundingClientRect().top — o suficiente para
// reproduzir fielmente a árvore observada em perfis reais (Satya Nadella,
// Júlio César Pio Fernandes, Rudolfo Zillmann), sem precisar de um DOM real.
// ---------------------------------------------------------------------------
function noFake({ tag, texto = "", top = 10, attrs = {}, filhos = [] }) {
  const el = {
    tagName: tag.toUpperCase(),
    children: filhos,
    parentElement: null,
    getAttribute(nome) {
      return attrs[nome] ?? null;
    },
    getBoundingClientRect() {
      return { top };
    },
    get textContent() {
      return filhos.length === 0 ? texto : filhos.map((f) => f.textContent).join("");
    },
  };
  el.querySelectorAll = (sel) => coletarDescendentesFake(el).filter((d) => casaSeletorFake(d, sel));
  el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
  el.closest = (sel) => {
    let atual = el;
    while (atual) {
      if (casaSeletorFake(atual, sel)) return atual;
      atual = atual.parentElement;
    }
    return null;
  };
  filhos.forEach((f) => {
    f.parentElement = el;
  });
  return el;
}

function coletarDescendentesFake(el) {
  const resultado = [];
  for (const filho of el.children) {
    resultado.push(filho);
    resultado.push(...coletarDescendentesFake(filho));
  }
  return resultado;
}

function casaSeletorFake(el, sel) {
  return sel === "*" || el.tagName === sel.toUpperCase();
}

// Badge de empresa/instituição de ensino — com href, vem embrulhado num <a>
// (como um link real /company//showcase//school//education/); sem href, é um
// <span> solto (como os badges reais do cabeçalho do LinkedIn, que não são
// links).
function badgeFake({ texto, top, href }) {
  if (!href) return noFake({ tag: "span", texto, top });
  return noFake({
    tag: "a",
    top,
    attrs: { href },
    filhos: [noFake({ tag: "span", texto, top })],
  });
}

// Replica a estrutura real de uma <section> de cabeçalho ("top card") de
// perfil do LinkedIn, com todos os elementos observados nos 3 perfis reais
// investigados (nome, grau de conexão, cargo, badges de empresa/escola,
// "Dados de contato", localização, contador de conexões, botões de ação).
// Cada teste customiza só o que precisa; o resto fica no padrão observado.
function montarSecaoCabecalho({
  nome = "Fulano de Tal",
  nomeTop = 10,
  headline = "Cargo de Teste",
  headlineTop = 40,
  empresaBadge = null,
  escolaBadge = null,
  localizacao = "Brasil",
  localizacaoTop = 60,
  comLinkDadosContato = true,
  comContadorConexoes = true,
  comBotoesAcao = true,
} = {}) {
  const filhos = [noFake({ tag: "h2", texto: nome, top: nomeTop })];
  if (headline !== null) filhos.push(noFake({ tag: "p", texto: headline, top: headlineTop }));
  if (empresaBadge) filhos.push(badgeFake(empresaBadge));
  if (escolaBadge) filhos.push(badgeFake(escolaBadge));
  if (comLinkDadosContato) {
    filhos.push(
      noFake({
        tag: "a",
        texto: "Dados de contato",
        top: localizacaoTop,
        attrs: { href: "https://www.linkedin.com/in/fulano/overlay/contact-info/" },
      }),
    );
  }
  if (localizacao) filhos.push(noFake({ tag: "p", texto: localizacao, top: localizacaoTop }));
  if (comContadorConexoes) {
    filhos.push(noFake({ tag: "p", texto: "186", top: localizacaoTop + 25 }));
    filhos.push(noFake({ tag: "p", texto: "conexões", top: localizacaoTop + 25 }));
  }
  if (comBotoesAcao) {
    filhos.push(noFake({ tag: "span", texto: "Seguir", top: localizacaoTop + 60 }));
    filhos.push(noFake({ tag: "span", texto: "Enviar mensagem", top: localizacaoTop + 60 }));
  }
  return noFake({ tag: "section", top: nomeTop, filhos });
}

// Instala o <main> fake como document.querySelector("main") — outros
// seletores continuam retornando null (mesmo padrão seguro do sandbox base).
function instalarMainFake(sandbox, mainFilhos) {
  const main = noFake({ tag: "main", top: 0, filhos: mainFilhos });
  sandbox.document.querySelector = (sel) => (sel === "main" ? main : null);
}

// 1. Perfil com nome acentuado — grau de conexão embutido no próprio heading
// (variante de marcação defensiva; o caso comum, grau em elemento separado,
// já é exercitado por todo teste abaixo que usa montarSecaoCabecalho).
test("extractLinkedinProfileData: nome com acentos é preservado e o grau de conexão embutido no heading é removido", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho({ nome: "José António Conceição-Löf · 2º" });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.nome, "José António Conceição-Löf");
});

// 2. Descrição profissional longa — texto completo preservado, "|" inclusos,
// nunca truncado a um cargo curto.
test("extractLinkedinProfileData: cargo/descrição longa com múltiplos '|' é capturada por completo, sem truncar", () => {
  const sandbox = carregarSandbox();
  const headlineLongo =
    "Ajudo empresas a transportar cargas críticas com segurança e previsibilidade no Brasil | Project Cargo & Heavy Lift | +30 anos em logística complexa";
  const secao = montarSecaoCabecalho({ nome: "Júlio César Pio Fernandes", headline: headlineLongo });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.cargo, headlineLongo);
});

// 3. Empresa com link /company/ no cabeçalho.
test("extractLinkedinProfileData: empresa via link /company/ no cabeçalho", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho({
    empresaBadge: { texto: "ACME Mineração S.A.", top: 35, href: "https://www.linkedin.com/company/acme-mineracao/" },
  });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.empresa, "ACME Mineração S.A.");
});

// 4. Empresa com link /showcase/ no cabeçalho.
test("extractLinkedinProfileData: empresa via link /showcase/ no cabeçalho", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho({
    empresaBadge: { texto: "ACME Divisão Mineração", top: 35, href: "https://www.linkedin.com/showcase/acme-mineracao/" },
  });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.empresa, "ACME Divisão Mineração");
});

// 5. Empresa e instituição de ensino simultaneamente no cabeçalho (caso real:
// Júlio César Pio Fernandes — Hansa Meyer + Fundação Getúlio Vargas) — só a
// empresa pode ser retornada.
test("extractLinkedinProfileData: empresa e escola presentes ao mesmo tempo — retorna só a empresa, nunca a escola", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho({
    nome: "Júlio César Pio Fernandes",
    empresaBadge: {
      texto: "Hansa Meyer Global Transport Brasil",
      top: 30,
      href: "https://www.linkedin.com/company/hansa-meyer-global/",
    },
    escolaBadge: {
      texto: "Fundação Getúlio Vargas",
      top: 33,
      href: "https://www.linkedin.com/school/fundacao-getulio-vargas/",
    },
  });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.empresa, "Hansa Meyer Global Transport Brasil");
  assert.notEqual(dados.empresa, "Fundação Getúlio Vargas");
});

// 6. Somente instituição de ensino no cabeçalho (sem nenhuma empresa) — campo
// empresa deve ficar vazio, nunca preenchido com a escola.
test("extractLinkedinProfileData: só há instituição de ensino no cabeçalho — empresa fica vazia", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho({
    escolaBadge: {
      texto: "Fundação Getúlio Vargas",
      top: 33,
      href: "https://www.linkedin.com/school/fundacao-getulio-vargas/",
    },
  });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.empresa, "");
});

// 7. Ausência de empresa (nenhum badge no cabeçalho, só nome+cargo) — nunca
// inventa uma empresa.
test("extractLinkedinProfileData: nenhuma empresa identificável — campo fica vazio para preenchimento manual", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho(); // sem empresaBadge/escolaBadge
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.empresa, "");
  assert.ok(dados.nome, "nome deveria continuar sendo extraído normalmente");
});

// 8. Links laterais de OUTRA pessoa (ex.: "Mais perfis para você") fora da
// section do cabeçalho — nunca podem contaminar nome/empresa do perfil atual.
test("extractLinkedinProfileData: cartão de outra pessoa fora do cabeçalho (sidebar) é ignorado por completo", () => {
  const sandbox = carregarSandbox();
  const secaoReal = montarSecaoCabecalho({
    nome: "Rudolfo Zillmann",
    empresaBadge: {
      texto: "Hansa Meyer Global do Brasil Transportes Internacionais Ltda",
      top: 15,
      href: "https://www.linkedin.com/company/hansa-meyer-do-brasil/",
    },
  });
  const cartaoOutraPessoa = noFake({
    tag: "div",
    top: 500,
    filhos: [
      noFake({ tag: "span", texto: "Maria Concorrente", top: 500 }),
      badgeFake({
        texto: "Empresa De Outra Pessoa",
        top: 505,
        href: "https://www.linkedin.com/company/empresa-de-outra-pessoa/",
      }),
    ],
  });
  instalarMainFake(sandbox, [secaoReal, cartaoOutraPessoa]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.nome, "Rudolfo Zillmann");
  assert.equal(dados.empresa, "Hansa Meyer Global do Brasil Transportes Internacionais Ltda");
  assert.doesNotMatch(dados.empresa, /Outra Pessoa/);
  assert.doesNotMatch(dados.nome, /Maria Concorrente/);
});

// 9. Anúncio (banner) fora da section do cabeçalho, inclusive posicionado
// ANTES do cabeçalho no documento — não pode ser escolhido como nome (mesmo
// sem heading) nem como empresa (link /company/ fora do escopo da section).
test("extractLinkedinProfileData: anúncio lateral/banner fora do cabeçalho é ignorado por completo", () => {
  const sandbox = carregarSandbox();
  const anuncio = noFake({
    tag: "div",
    top: 0,
    filhos: [
      noFake({ tag: "span", texto: "Anuncie sua empresa aqui", top: 0 }),
      badgeFake({
        texto: "Patrocinador Anúncio LTDA",
        top: 2,
        href: "https://www.linkedin.com/company/patrocinador-anuncio/",
      }),
    ],
  });
  const secaoReal = montarSecaoCabecalho({ nome: "Fulano de Tal", nomeTop: 50 });
  instalarMainFake(sandbox, [anuncio, secaoReal]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.nome, "Fulano de Tal");
  assert.doesNotMatch(dados.empresa, /Patrocinador/);
});

// 10. URL com query string e hash — normalizeLinkedinUrl (usado por
// consultarContatoAtual junto com a extração) remove ambos e a barra final.
test("normalizeLinkedinUrl: remove query string, hash e barra final, mantendo só a URL canônica", () => {
  const sandbox = carregarSandbox();
  const normalizado = sandbox.normalizeLinkedinUrl(
    "https://www.linkedin.com/in/jpiofernandes/?trk=nav_responsive#alguma-ancora",
  );
  assert.equal(normalizado, "https://www.linkedin.com/in/jpiofernandes");
});

// 11. Troca rápida de perfil — duas chamadas seguidas de
// extractLinkedinProfileData(), cada uma com o document de um perfil
// diferente, nunca podem se misturar (a função não guarda estado entre
// chamadas; cada troca de perfil re-lê o DOM vigente do zero).
test("extractLinkedinProfileData: troca rápida de perfil — cada chamada reflete só o document vigente, sem misturar dados", () => {
  const sandbox = carregarSandbox();

  instalarMainFake(sandbox, [
    montarSecaoCabecalho({
      nome: "Perfil A",
      empresaBadge: { texto: "Empresa A", top: 30, href: "https://www.linkedin.com/company/empresa-a/" },
    }),
  ]);
  const dadosA = sandbox.extractLinkedinProfileData();
  assert.equal(dadosA.nome, "Perfil A");
  assert.equal(dadosA.empresa, "Empresa A");

  instalarMainFake(sandbox, [
    montarSecaoCabecalho({
      nome: "Perfil B",
      empresaBadge: { texto: "Empresa B", top: 30, href: "https://www.linkedin.com/company/empresa-b/" },
    }),
  ]);
  const dadosB = sandbox.extractLinkedinProfileData();
  assert.equal(dadosB.nome, "Perfil B");
  assert.equal(dadosB.empresa, "Empresa B");
  assert.notEqual(dadosB.nome, dadosA.nome);
  assert.notEqual(dadosB.empresa, dadosA.empresa);
});

// 12. DOM parcialmente carregado (SPA ainda renderizando: só o nome já
// existe, sem cargo/badges/localização) — nunca lança, retorna o que já
// existe e deixa o resto vazio (tentarCompletarExtracao tenta de novo depois).
test("extractLinkedinProfileData: DOM parcialmente carregado (só o nome já renderizou) não lança e retorna parcial", () => {
  const sandbox = carregarSandbox();
  const secaoParcial = noFake({
    tag: "section",
    top: 10,
    filhos: [noFake({ tag: "h2", texto: "Fulano Carregando", top: 10 })],
  });
  instalarMainFake(sandbox, [secaoParcial]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.nome, "Fulano Carregando");
  assert.equal(dados.cargo, "");
  assert.equal(dados.empresa, "");
});

// 13. Garantia dedicada: um href de /school/ nunca é tratado como empresa,
// mesmo quando o texto visível não contém nenhuma palavra-chave óbvia de
// instituição de ensino (isola a defesa por href da defesa por palavra-chave).
test("extractLinkedinProfileData: href de /school/ nunca é tratado como empresa, mesmo sem palavra-chave de ensino no texto", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho({
    escolaBadge: {
      texto: "Grupo Zenith de Ensino Superior",
      top: 33,
      href: "https://www.linkedin.com/school/grupo-zenith/",
    },
  });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.empresa, "");
});

// 14. Garantia dedicada: cargo nunca é confundido com localização, mesmo
// quando a localização tem um texto mais longo que o cargo real (o que
// quebraria uma heurística ingênua de "pegar o texto mais longo" sem excluir
// a localização primeiro).
test("extractLinkedinProfileData: cargo curto nunca é substituído pela localização, mesmo sendo mais longa", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho({
    headline: "CEO",
    localizacao: "Belo Horizonte, Minas Gerais, Brasil",
  });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.cargo, "CEO");
  assert.doesNotMatch(dados.cargo, /Belo Horizonte/);
});

// Regressão real encontrada na validação manual (perfil de Satya Nadella,
// linkedin.com/in/satyanadella): o badge de escola "The University of
// Chicago Booth School of Business" (52 caracteres, sem href) é mais longo
// que o cargo real "Chairman and CEO at Microsoft" (30 caracteres) — sem
// excluir candidatos por palavra-chave de instituição de ensino ANTES de
// escolher o cargo, a heurística de "texto mais longo" pegava a escola como
// cargo. Fixture replica a estrutura real (badge de escola sem link, mais
// longo que o headline).
test("extractLinkedinProfileData: badge de escola sem link mas MAIS LONGO que o cargo real nunca vence a vaga de cargo (regressão: perfil real de Satya Nadella)", () => {
  const sandbox = carregarSandbox();
  const secao = montarSecaoCabecalho({
    nome: "Satya Nadella",
    headline: "Chairman and CEO at Microsoft",
    headlineTop: 40,
    empresaBadge: { texto: "Microsoft", top: 37 }, // badge sem link, como no perfil real
    escolaBadge: { texto: "The University of Chicago Booth School of Business", top: 41 }, // sem link, mais longo que o cargo
    localizacaoTop: 60,
  });
  instalarMainFake(sandbox, [secao]);

  const dados = sandbox.extractLinkedinProfileData();
  assert.equal(dados.cargo, "Chairman and CEO at Microsoft");
  assert.equal(dados.empresa, "Microsoft");
});

// ---------------------------------------------------------------------------
// Auditoria "extensão: status/edição/performance" — novos campos editáveis
// (área, empresa, responsável, follow-up manual) e otimizações de mensagem
// (statusAnterior/statusAtual eliminam o SELECT prévio no background).
// ---------------------------------------------------------------------------

test("atualizarStatusContatoAtual: envia statusAnterior/dataPrimeiraAbordagemAnterior/linkedinNormalizado (elimina o SELECT prévio no background)", async () => {
  let msgRecebida = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      msgRecebida = msg;
      cb({ ok: true, contact: { id: "c1", status: "Conectado" } });
    },
  });
  sandbox.state.contact = {
    id: "c1",
    status: "Convite enviado",
    data_primeira_abordagem: null,
    linkedin_normalizado: "joao-silva",
  };
  await sandbox.atualizarStatusContatoAtual("Conectado");

  assert.equal(msgRecebida.type, "UPDATE_CONTACT_STATUS");
  assert.equal(msgRecebida.statusAnterior, "Convite enviado");
  assert.equal(msgRecebida.dataPrimeiraAbordagemAnterior, null);
  assert.equal(msgRecebida.linkedinNormalizado, "joao-silva");
});

test("reagendarFollowupContatoAtual: envia statusAtual (elimina o SELECT prévio no background)", async () => {
  let msgRecebida = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      msgRecebida = msg;
      cb({ ok: true, contact: { id: "c1", proximo_followup: "2026-07-20" } });
    },
  });
  sandbox.state.contact = { id: "c1", status: "1º MENSAGEM ENVIADA" };
  await sandbox.reagendarFollowupContatoAtual();

  assert.equal(msgRecebida.type, "REAGENDAR_FOLLOWUP");
  assert.equal(msgRecebida.statusAtual, "1º MENSAGEM ENVIADA");
});

// ---------------------------------------------------------------------------
// registrarVerificacaoAceiteContatoAtual — a ÚNICA ação que conta verificação
// de aceite (nunca reagendarFollowupContatoAtual, testado acima). Gap real
// corrigido nesta tarefa: o painel só tinha o botão de reagendamento simples
// (REAGENDAR_FOLLOWUP); REGISTRAR_VERIFICACAO_ACEITE já existia no
// background.js mas nunca era chamado pelo content.js — a extensão nunca
// usava o contador de verificações na prática.
// ---------------------------------------------------------------------------

// registrarVerificacaoAceiteContatoAtual dispara GET_CONTACT_JOURNEY em
// seguida (sem esperar — mesmo padrão de "recarregar-jornada", para o painel
// informativo nunca ficar desatualizado após a ação) — os testes abaixo
// filtram por tipo em vez de assumir "a última mensagem enviada", já que o
// mock genérico responde a QUALQUER tipo com o mesmo payload.
function ultimaMensagemDoTipo(mensagens, tipo) {
  return mensagens.filter((m) => m.type === tipo).pop() || null;
}

test("registrarVerificacaoAceiteContatoAtual: envia status/contagemAtual (mesmo contador do CRM)", async () => {
  const mensagens = [];
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      mensagens.push(msg);
      cb({
        ok: true,
        contact: { id: "c1", status: "Convite enviado", verificacoes_convite: 1 },
        resultado: { novaContagem: 1, exigeNovaData: true, moverParaCategoriaEspecial: false },
      });
    },
  });
  sandbox.state.contact = { id: "c1", status: "Convite enviado", verificacoes_convite: 0 };
  await sandbox.registrarVerificacaoAceiteContatoAtual();

  const msgRecebida = ultimaMensagemDoTipo(mensagens, "REGISTRAR_VERIFICACAO_ACEITE");
  assert.ok(msgRecebida, "REGISTRAR_VERIFICACAO_ACEITE não foi enviada");
  assert.equal(msgRecebida.id, "c1");
  assert.equal(msgRecebida.status, "Convite enviado");
  assert.equal(msgRecebida.contagemAtual, 0);
  assert.equal(sandbox.state.contact.verificacoes_convite, 1);
  assert.equal(sandbox.state.message, "Verificação registrada — follow-up reagendado e confirmado no CRM.");
});

test("registrarVerificacaoAceiteContatoAtual: contato sem verificacoes_convite ainda envia contagemAtual 0 (nunca undefined/NaN)", async () => {
  const mensagens = [];
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      mensagens.push(msg);
      cb({ ok: true, contact: { id: "c1" }, resultado: { novaContagem: 1, exigeNovaData: true, moverParaCategoriaEspecial: false } });
    },
  });
  sandbox.state.contact = { id: "c1", status: "Convite enviado" };
  await sandbox.registrarVerificacaoAceiteContatoAtual();
  assert.equal(ultimaMensagemDoTipo(mensagens, "REGISTRAR_VERIFICACAO_ACEITE").contagemAtual, 0);
});

test("registrarVerificacaoAceiteContatoAtual: última verificação (moverParaCategoriaEspecial) usa a mensagem de \"Verificações sem aceite\", nunca a de reagendamento", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({
        ok: true,
        contact: { id: "c1", status: "Convite enviado", verificacoes_convite: 2 },
        resultado: { novaContagem: 2, exigeNovaData: false, moverParaCategoriaEspecial: true },
      }),
  });
  sandbox.state.contact = { id: "c1", status: "Convite enviado", verificacoes_convite: 1 };
  await sandbox.registrarVerificacaoAceiteContatoAtual();
  assert.match(sandbox.state.message, /Verificações sem aceite/);
});

test("registrarVerificacaoAceiteContatoAtual: erro (ex.: concorrência) aplica o erro e preserva o contato devolvido, igual aos outros campos", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({ ok: false, code: "CONCORRENCIA", message: "Este contato já foi atualizado por outra ação." }),
  });
  sandbox.state.contact = { id: "c1", status: "Convite enviado", verificacoes_convite: 0 };
  await sandbox.registrarVerificacaoAceiteContatoAtual();
  assert.equal(sandbox.state.phase, "error");
  assert.equal(sandbox.state.errorCode, "CONCORRENCIA");
});

test("registrarVerificacaoAceiteContatoAtual: clique duplo imediato gera só 1 REGISTRAR_VERIFICACAO_ACEITE (mesmo guard de state.busy dos outros campos)", async () => {
  const mensagens = [];
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      mensagens.push(msg);
      cb({
        ok: true,
        contact: { id: "c1", verificacoes_convite: 1 },
        resultado: { novaContagem: 1, exigeNovaData: true, moverParaCategoriaEspecial: false },
      });
    },
  });
  sandbox.state.contact = { id: "c1", status: "Convite enviado", verificacoes_convite: 0 };

  const p1 = sandbox.registrarVerificacaoAceiteContatoAtual();
  const p2 = sandbox.registrarVerificacaoAceiteContatoAtual();
  await Promise.all([p1, p2]);

  assert.equal(mensagens.filter((m) => m.type === "REGISTRAR_VERIFICACAO_ACEITE").length, 1);
});

test("atualizarCampoContatoAtual: envia UPDATE_CONTACT_FIELDS com o id do contato e o patch informado, atualiza state.contact com a confirmação", async () => {
  let msgRecebida = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      msgRecebida = msg;
      cb({ ok: true, contact: { id: "c1", area: "Operações" } });
    },
  });
  sandbox.state.contact = { id: "c1", area: null };
  await sandbox.atualizarCampoContatoAtual({ area: "Operações" });

  assert.equal(msgRecebida.type, "UPDATE_CONTACT_FIELDS");
  assert.equal(msgRecebida.id, "c1");
  assert.equal(msgRecebida.area, "Operações");
  assert.equal(sandbox.state.contact.area, "Operações");
  assert.equal(sandbox.state.message, "Contato atualizado e confirmado no CRM.");
});

test("atualizarCampoContatoAtual: clique duplo imediato gera só 1 mensagem (mesmo guard de state.busy dos outros campos)", async () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamadas++;
      cb({ ok: true, contact: { id: "c1", responsavel_id: "r1" } });
    },
  });
  sandbox.state.contact = { id: "c1", responsavel_id: null };

  const p1 = sandbox.atualizarCampoContatoAtual({ responsavelId: "r1" });
  const p2 = sandbox.atualizarCampoContatoAtual({ responsavelId: "r1" });
  await Promise.all([p1, p2]);

  assert.equal(chamadas, 1);
});

test("atualizarCampoContatoAtual: erro nunca apaga o contato exibido, mostra erro inline via aplicarErro", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: false, code: "NETWORK_ERROR", message: "Falha de conexão." }),
  });
  sandbox.state.contact = { id: "c1", area: "Engenharia" };
  await sandbox.atualizarCampoContatoAtual({ area: "Operações" });

  assert.equal(sandbox.state.phase, "error");
  assert.equal(sandbox.state.contact.area, "Engenharia", "sem resp.contact, mantém o último contato conhecido");
});

test("atualizarCampoContatoAtual: sem contato carregado, nunca envia mensagem", async () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({ sendMessageImpl: () => chamadas++ });
  sandbox.state.contact = null;
  await sandbox.atualizarCampoContatoAtual({ area: "Operações" });
  assert.equal(chamadas, 0);
});

test("cadastrarContatoAtual: inclui area/responsavelId/proximoFollowup escolhidos no formulário de cadastro", async () => {
  let msgRecebida = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      msgRecebida = msg;
      cb({ ok: true, created: true, contact: { id: "novo" } });
    },
  });
  sandbox.state.extracted = { nome: "Fulano", cargo: "Gerente", empresa: "ACME", linkedinUrl: "https://www.linkedin.com/in/fulano" };
  sandbox.state.areaEscolha = "Projetos";
  sandbox.state.responsavelEscolha = "r1";
  sandbox.state.followupEscolha = "2026-08-01";
  await sandbox.cadastrarContatoAtual();

  assert.equal(msgRecebida.area, "Projetos");
  assert.equal(msgRecebida.responsavelId, "r1");
  assert.equal(msgRecebida.proximoFollowup, "2026-08-01");
});

test("garantirResponsaveisCarregados: busca uma vez só (cache) — segunda chamada não envia mensagem de novo", async () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamadas++;
      cb({ ok: true, responsaveis: [{ id: "r1", nome: "Fulano" }] });
    },
  });
  await sandbox.garantirResponsaveisCarregados();
  await sandbox.garantirResponsaveisCarregados();

  assert.equal(chamadas, 1);
  assert.deepEqual(sandbox.state.responsaveis, [{ id: "r1", nome: "Fulano" }]);
});

// Nota: comparar o objeto `patch` inteiro via assert.deepEqual falha aqui —
// ele é construído DENTRO do sandbox (node:vm), com o Object/protótipo do
// realm da vm, diferente do realm deste arquivo de teste (assert.deepEqual,
// com node:assert/strict, é um alias estrito e compara protótipo). Por isso
// os testes abaixo verificam os campos individualmente (mesmo padrão já
// usado nos testes de cadastro/observações deste arquivo).

test("onPanelBodyChange: trocar Área na edição de contato existente chama atualizarCampoContatoAtual({area})", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = { id: "c1", area: null };
  let chamadaCom = null;
  sandbox.atualizarCampoContatoAtual = (patch) => {
    chamadaCom = patch;
  };
  sandbox.onPanelBodyChange({ target: { id: "mineops-crm-area-editar", value: "Operações" } });
  assert.equal(chamadaCom.area, "Operações");
  assert.equal(Object.keys(chamadaCom).length, 1);
});

test("onPanelBodyChange: trocar Empresa na edição de contato existente chama atualizarCampoContatoAtual({empresaId})", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = { id: "c1", empresa_id: null };
  let chamadaCom = null;
  sandbox.atualizarCampoContatoAtual = (patch) => {
    chamadaCom = patch;
  };
  sandbox.onPanelBodyChange({ target: { id: "mineops-crm-empresa-select-editar", value: "e1" } });
  assert.equal(chamadaCom.empresaId, "e1");
  assert.equal(Object.keys(chamadaCom).length, 1);
});

test("onPanelBodyChange: trocar Responsável na edição de contato existente chama atualizarCampoContatoAtual({responsavelId})", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = { id: "c1", responsavel_id: null };
  let chamadaCom = null;
  sandbox.atualizarCampoContatoAtual = (patch) => {
    chamadaCom = patch;
  };
  sandbox.onPanelBodyChange({ target: { id: "mineops-crm-responsavel-select", value: "r1" } });
  assert.equal(chamadaCom.responsavelId, "r1");
  assert.equal(Object.keys(chamadaCom).length, 1);
});

test("onPanelBodyChange: trocar Próximo follow-up na edição de contato existente chama atualizarCampoContatoAtual({proximoFollowup})", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = { id: "c1", proximo_followup: null };
  let chamadaCom = null;
  sandbox.atualizarCampoContatoAtual = (patch) => {
    chamadaCom = patch;
  };
  sandbox.onPanelBodyChange({ target: { id: "mineops-crm-followup-editar", value: "2026-08-01" } });
  assert.equal(chamadaCom.proximoFollowup, "2026-08-01");
  assert.equal(Object.keys(chamadaCom).length, 1);
});

test("onPanelBodyChange: campos de edição (área/empresa/responsável/follow-up) nunca disparam nada sem um contato carregado", () => {
  const sandbox = carregarSandbox();
  sandbox.state.contact = null;
  let chamou = false;
  sandbox.atualizarCampoContatoAtual = () => {
    chamou = true;
  };
  for (const id of [
    "mineops-crm-area-editar",
    "mineops-crm-empresa-select-editar",
    "mineops-crm-responsavel-select",
    "mineops-crm-followup-editar",
  ]) {
    sandbox.onPanelBodyChange({ target: { id, value: "x" } });
  }
  assert.equal(chamou, false);
});

test("onPanelBodyChange: formulário de CADASTRO — trocar Responsável/Follow-up só atualiza state, nunca envia mensagem antes do clique em 'Cadastrar'", () => {
  const sandbox = carregarSandbox();
  sandbox.onPanelBodyChange({ target: { id: "mineops-crm-responsavel-select-novo", value: "r1" } });
  sandbox.onPanelBodyChange({ target: { id: "mineops-crm-followup-novo", value: "2026-08-01" } });
  assert.equal(sandbox.state.responsavelEscolha, "r1");
  assert.equal(sandbox.state.followupEscolha, "2026-08-01");
});

test("onPanelBodyInput: formulário de CADASTRO — digitar em Área só atualiza state.areaEscolha (sem re-render, mesmo padrão de nome/cargo)", () => {
  const sandbox = carregarSandbox();
  sandbox.onPanelBodyInput({ target: { id: "mineops-crm-area-novo", value: "Planejamento" } });
  assert.equal(sandbox.state.areaEscolha, "Planejamento");
});

test("resetarEstadoParaNovoPerfil: limpa areaEscolha/responsavelEscolha/followupEscolha (rascunho de cadastro nunca vaza para o próximo perfil)", () => {
  const sandbox = carregarSandbox();
  sandbox.state.areaEscolha = "Operações";
  sandbox.state.responsavelEscolha = "r1";
  sandbox.state.followupEscolha = "2026-08-01";

  sandbox.resetarEstadoParaNovoPerfil();

  assert.equal(sandbox.state.areaEscolha, "");
  assert.equal(sandbox.state.responsavelEscolha, "");
  assert.equal(sandbox.state.followupEscolha, "");
});

test("consultarContatoAtual: contato encontrado ('found') carrega empresas e responsáveis para os selects editáveis", async () => {
  const chamadas = [];
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      chamadas.push(msg.type);
      if (msg.type === "GET_CONTACT_BY_LINKEDIN") {
        cb({ ok: true, status: "exact_linkedin", contact: { id: "c1", status: "Não abordado" } });
      } else if (msg.type === "LIST_EMPRESAS") {
        cb({ ok: true, empresas: [{ id: "e1", nome: "ACME" }] });
      } else if (msg.type === "LIST_RESPONSAVEIS") {
        cb({ ok: true, responsaveis: [{ id: "r1", nome: "Fulano" }] });
      }
    },
  });
  await sandbox.consultarContatoAtual();

  assert.ok(chamadas.includes("LIST_EMPRESAS"));
  assert.ok(chamadas.includes("LIST_RESPONSAVEIS"));
  assert.deepEqual(sandbox.state.empresas, [{ id: "e1", nome: "ACME" }]);
  assert.deepEqual(sandbox.state.responsaveis, [{ id: "r1", nome: "Fulano" }]);
});

// ---------------------------------------------------------------------------
// Estados tipados novos (Seção 5/8 do pedido): found_by_name_company,
// possible_match, ambiguous — nunca confirmam sozinho, sempre com critério e
// "última verificação" visíveis; ação "Sincronizar LinkedIn" com confirmação/
// conflito; reverificação em segundo plano por foco de aba.
// ---------------------------------------------------------------------------

test("consultarContatoAtual: envia nome/empresa extraídos junto com a URL (nível 3/4 e checagem de divergência dependem disso)", async () => {
  let msgEnviada = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      if (msg.type === "GET_CONTACT_BY_LINKEDIN") msgEnviada = msg;
      cb({ ok: true, status: "not_found" });
    },
  });
  await sandbox.consultarContatoAtual();
  assert.equal(msgEnviada.type, "GET_CONTACT_BY_LINKEDIN");
  assert.ok("nome" in msgEnviada, "deveria sempre enviar a chave nome, mesmo vazia");
  assert.ok("empresa" in msgEnviada, "deveria sempre enviar a chave empresa, mesmo vazia");
});

test("consultarContatoAtual: status:'exact_name_and_company' entra na fase 'found_by_name_company', nunca 'found'", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({
        ok: true,
        status: "exact_name_and_company",
        contact: { id: "c1", nome: "Fulano de Tal", cargo: "Gerente" },
        confianca: "media",
        conflitos: [],
        verificadoEm: "2026-07-16T10:00:00.000Z",
      }),
  });
  await sandbox.consultarContatoAtual();
  assert.equal(sandbox.state.phase, "found_by_name_company");
  assert.equal(sandbox.state.contact.id, "c1");
  assert.equal(sandbox.state.criterio, "exact_name_and_company");
  assert.equal(sandbox.state.verificadoEm, "2026-07-16T10:00:00.000Z");
});

// Nota sobre a estratégia de teste abaixo: renderPanel() escreve HTML direto
// em widgetRoot.querySelector(...).innerHTML, mas widgetRoot é uma variável
// léxica (let) interna de content.js, inacessível/substituível de fora do vm
// (mesmo padrão já usado neste arquivo — nenhum teste anterior inspeciona o
// HTML escrito por renderPanel()). Em vez disso, testamos diretamente as
// funções puras de renderização que renderPanel() usa (retornam string, sem
// tocar no DOM) — cobre exatamente a mesma lógica nova sem lutar contra o mock.

test("ROTULO_CRITERIO + renderMetaCriterio: mostra o rótulo humano do critério e o horário da última verificação", () => {
  const sandbox = carregarSandbox();
  sandbox.state.criterio = "exact_name_and_company";
  sandbox.state.verificadoEm = "2026-07-16T10:00:00.000Z";
  const html = sandbox.renderMetaCriterio();
  assert.match(html, /Nome \+ empresa/);
  assert.doesNotMatch(html, /—$/);
});

test("renderBotaoSincronizar: contato JÁ com linkedin_normalizado nunca mostra o botão", () => {
  const sandbox = carregarSandbox();
  const html = sandbox.renderBotaoSincronizar({ linkedin_normalizado: "fulano-de-tal" });
  assert.equal(html, "");
});

test("renderBotaoSincronizar: contato SEM linkedin_normalizado mostra o botão 'Sincronizar LinkedIn'", () => {
  const sandbox = carregarSandbox();
  const html = sandbox.renderBotaoSincronizar({ linkedin_normalizado: null });
  assert.match(html, /data-action="sincronizar-linkedin"/);
  assert.match(html, />Sincronizar LinkedIn</);
});

test("renderBotaoSincronizar: nunca duplica o botão enquanto a confirmação inline já está aberta", () => {
  const sandbox = carregarSandbox();
  sandbox.state.sincronizarPendente = true;
  const html = sandbox.renderBotaoSincronizar({ linkedin_normalizado: null });
  assert.equal(html, "");
});

test("renderSincronizarPendente: mostra confirmar/cancelar e, se houver, o erro de conflito", () => {
  const sandbox = carregarSandbox();
  sandbox.state.sincronizarErro = "Este contato já tem um LinkedIn diferente cadastrado.";
  const html = sandbox.renderSincronizarPendente();
  assert.match(html, /data-action="sincronizar-confirmar"/);
  assert.match(html, /data-action="sincronizar-cancelar"/);
  assert.match(html, /Este contato já tem um LinkedIn diferente cadastrado\./);
});

test("renderErro: título 'Erro ao consultar o CRM' sempre presente, com ação de tentar de novo (nunca fica em loading infinito)", () => {
  const sandbox = carregarSandbox();
  sandbox.state.message = "Falha de conexão. Tente novamente.";
  const html = sandbox.renderErro();
  assert.match(html, /Erro ao consultar o CRM/);
  assert.match(html, /data-action="consultar-novamente"/);
  assert.match(html, /Falha de conexão\. Tente novamente\./);
});

test("sincronizarLinkedinContatoAtual: sucesso preenche o contato, fecha a confirmação e abre o CRM", async () => {
  let abriu = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      assert.equal(msg.type, "SYNC_LINKEDIN_AND_OPEN");
      assert.equal(msg.id, "c1");
      cb({ ok: true, contact: { id: "c1", nome: "Fulano", linkedin_normalizado: "fulano-de-tal" }, code: "LINKEDIN_SYNCED" });
    },
  });
  sandbox.window.open = (href) => {
    abriu = href;
  };
  sandbox.state.crmAppUrl = "http://localhost:8080";
  sandbox.state.contact = { id: "c1", nome: "Fulano" };
  sandbox.state.sincronizarPendente = true;

  await sandbox.sincronizarLinkedinContatoAtual();

  assert.equal(sandbox.state.phase, "found");
  assert.equal(sandbox.state.sincronizarPendente, false);
  assert.equal(sandbox.state.contact.linkedin_normalizado, "fulano-de-tal");
  assert.equal(abriu, "http://localhost:8080/contatos/c1");
});

test("sincronizarLinkedinContatoAtual: LINKEDIN_CONFLICT mostra o aviso inline, nunca sobrescreve automaticamente", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: false, code: "LINKEDIN_CONFLICT", message: "Este contato já tem um LinkedIn diferente cadastrado." }),
  });
  sandbox.state.contact = { id: "c1", nome: "Fulano" };
  sandbox.state.sincronizarPendente = true;

  await sandbox.sincronizarLinkedinContatoAtual();

  assert.equal(sandbox.state.sincronizarErro, "Este contato já tem um LinkedIn diferente cadastrado.");
  // Nunca troca de fase nem fecha a confirmação sozinho num conflito — o
  // usuário decide manualmente no CRM.
  assert.equal(sandbox.state.sincronizarPendente, true);
});

test("onPanelBodyClick: 'sincronizar-linkedin' abre a confirmação inline; 'sincronizar-cancelar' fecha sem chamar o background", () => {
  let chamouBackground = false;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamouBackground = true;
      cb({ ok: true });
    },
  });
  sandbox.state.contact = { id: "c1" };

  sandbox.onPanelBodyClick({ target: { closest: () => ({ getAttribute: () => "sincronizar-linkedin" }) } });
  assert.equal(sandbox.state.sincronizarPendente, true);

  sandbox.onPanelBodyClick({ target: { closest: () => ({ getAttribute: () => "sincronizar-cancelar" }) } });
  assert.equal(sandbox.state.sincronizarPendente, false);
  assert.equal(chamouBackground, false, "abrir/cancelar a confirmação nunca deveria, sozinho, chamar o background");
});

test("consultarContatoAtual: 'Atualizar verificação' (consultar-novamente) sempre dispara uma nova consulta real, nunca reaproveita o resultado anterior", async () => {
  // Conta só GET_CONTACT_BY_LINKEDIN — o resultado "not_found" também dispara
  // LIST_EMPRESAS/LIST_RESPONSAVEIS para o formulário de cadastro (cache
  // separado, não é o que este teste mede).
  let chamadasConsulta = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      if (msg.type === "GET_CONTACT_BY_LINKEDIN") {
        chamadasConsulta++;
        cb({ ok: true, status: "not_found" });
      } else {
        cb({ ok: true });
      }
    },
  });
  await sandbox.consultarContatoAtual();
  assert.equal(chamadasConsulta, 1);
  // Simula o clique no botão "Atualizar verificação" (mesma ação/data-action
  // de "consultar-novamente") — precisa ir ao Supabase de novo, nunca usar
  // cache local.
  sandbox.onPanelBodyClick({ target: { closest: () => ({ getAttribute: () => "consultar-novamente" }) } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(chamadasConsulta, 2, "clicar em Atualizar verificação deveria gerar uma 2ª chamada real ao background");
});

test("consultarContatoAtual({background:true}): reverificação por foco de aba mantém o contato já exibido e mostra 'Verificação desatualizada' até a resposta chegar", async () => {
  let resolverResposta;
  const promessaResposta = new Promise((r) => {
    resolverResposta = r;
  });
  const sandbox = carregarSandbox({
    sendMessageImpl: async (_msg, cb) => {
      await promessaResposta;
      cb({ ok: true, status: "exact_linkedin", contact: { id: "c1", nome: "Fulano", status: "Não abordado" } });
    },
  });
  sandbox.state.phase = "found";
  sandbox.state.contact = { id: "c1", nome: "Fulano antigo em tela" };

  const promessaConsulta = sandbox.consultarContatoAtual({ background: true });
  // Enquanto a resposta não chega: mantém o contato antigo visível e sinaliza
  // desatualizado — nunca troca para "loading" cheio nem apaga o contato.
  assert.equal(sandbox.state.phase, "found");
  assert.equal(sandbox.state.contact.id, "c1");
  assert.equal(sandbox.state.verificacaoDesatualizada, true);

  resolverResposta();
  await promessaConsulta;
  assert.equal(sandbox.state.verificacaoDesatualizada, false);
  assert.equal(sandbox.state.contact.nome, "Fulano");
});

test("onVisibilityChange: aba volta a ficar visível com verificação recente -> NÃO reconsulta", () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamadas++;
      cb({ ok: true, status: "not_found" });
    },
  });
  sandbox.state.panelOpen = true;
  sandbox.state.phase = "found";
  sandbox.state.ultimaConsultaEm = Date.now();
  sandbox.document.visibilityState = "visible";

  sandbox.onVisibilityChange();

  assert.equal(chamadas, 0, "verificação recente nunca deveria disparar nova consulta só por retomar o foco");
});

test("onVisibilityChange: aba volta a ficar visível com verificação velha -> reconsulta em segundo plano", () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamadas++;
      cb({ ok: true, status: "not_found" });
    },
  });
  sandbox.state.panelOpen = true;
  sandbox.state.phase = "found";
  sandbox.state.contact = { id: "c1" };
  sandbox.state.ultimaConsultaEm = Date.now() - 10 * 60 * 1000; // 10 minutos atrás
  sandbox.document.visibilityState = "visible";

  sandbox.onVisibilityChange();

  assert.equal(chamadas, 1, "verificação velha deveria disparar exatamente 1 nova consulta ao retomar o foco");
});

test("onVisibilityChange: painel fechado nunca reconsulta ao retomar o foco", () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => {
      chamadas++;
      cb({ ok: true, status: "not_found" });
    },
  });
  sandbox.state.panelOpen = false;
  sandbox.state.phase = "found";
  sandbox.state.ultimaConsultaEm = Date.now() - 10 * 60 * 1000;
  sandbox.document.visibilityState = "visible";

  sandbox.onVisibilityChange();

  assert.equal(chamadas, 0);
});

test("iniciar(): registra exatamente 1 listener de visibilitychange (nunca duplicado, mesmo carregamento único do content script)", () => {
  const registrados = [];
  const sandbox = carregarSandbox({
    readyState: "complete",
    addEventListenerImpl: (tipo, cb) => registrados.push({ tipo, cb }),
  });
  const visibilitychange = registrados.filter((r) => r.tipo === "visibilitychange");
  assert.equal(visibilitychange.length, 1);
});

test("resetarEstadoParaNovoPerfil: limpa criterio/confianca/conflitos/verificadoEm/sincronizarPendente/ultimaConsultaEm ao trocar de perfil", () => {
  const sandbox = carregarSandbox();
  sandbox.state.criterio = "exact_linkedin";
  sandbox.state.confianca = "alta";
  sandbox.state.conflitos = ["NOME_DIVERGENTE"];
  sandbox.state.verificadoEm = "2026-07-16T10:00:00.000Z";
  sandbox.state.sincronizarPendente = true;
  sandbox.state.sincronizarErro = "algum erro";
  sandbox.state.ultimaConsultaEm = Date.now();

  sandbox.resetarEstadoParaNovoPerfil();

  assert.equal(sandbox.state.criterio, null);
  assert.equal(sandbox.state.confianca, null);
  assert.equal(sandbox.state.conflitos.length, 0);
  assert.equal(sandbox.state.verificadoEm, null);
  assert.equal(sandbox.state.sincronizarPendente, false);
  assert.equal(sandbox.state.sincronizarErro, null);
  assert.equal(sandbox.state.ultimaConsultaEm, null);
});

test("consultarContatoAtual: erro HTTP (401/403/500) entra na fase 'error', nunca 'not_found'", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: false, code: "SUPABASE_FORBIDDEN_RLS", message: "Acesso negado (RLS)." }),
  });
  await sandbox.consultarContatoAtual();
  assert.equal(sandbox.state.phase, "error");
  assert.notEqual(sandbox.state.phase, "not_found");
});


// ---------------------------------------------------------------------------
// Regressão: "Abrir configurações" não abria nada (bug real relatado).
//
// CAUSA RAIZ: content.js chamava chrome.runtime.openOptionsPage(), que NÃO
// existe em content script — só um subconjunto de chrome.runtime é exposto
// (sendMessage, connect, getURL, getManifest, id, onMessage, onConnect). A
// chamada lançava TypeError e o clique morria em silêncio. Quem abre a página
// de opções é o background, via mensagem OPEN_OPTIONS_PAGE.
//
// O fake do sandbox declarava openOptionsPage e por isso escondia o bug — ver
// nota em carregarSandbox(). Estes testes travam as duas pontas.
// ---------------------------------------------------------------------------

test("content.js NUNCA chama chrome.runtime.openOptionsPage (não existe em content script)", () => {
  // Verifica CÓDIGO, não prosa: os comentários de content.js explicam
  // justamente por que essa função não pode ser chamada aqui, e citá-la em
  // comentário não é um bug. Sem remover comentários antes, o teste acusaria a
  // própria documentação da correção.
  const semComentarios = contentSource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.ok(
    !/chrome\.runtime\.openOptionsPage/.test(semComentarios),
    "content.js não deve chamar chrome.runtime.openOptionsPage — precisa mandar OPEN_OPTIONS_PAGE para o background",
  );
  // E a prova positiva: o caminho correto existe de verdade.
  assert.match(semComentarios, /OPEN_OPTIONS_PAGE/);
});

test("onPanelBodyClick 'abrir-configuracoes' manda OPEN_OPTIONS_PAGE para o background", async () => {
  const enviadas = [];
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      enviadas.push(msg.type);
      cb({ ok: true });
    },
  });
  sandbox.onPanelBodyClick({ target: { closest: () => ({ getAttribute: () => "abrir-configuracoes" }) } });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(enviadas, ["OPEN_OPTIONS_PAGE"]);
});

test("abrirConfiguracoes: falha do background vira aviso visível no painel, nunca um clique silencioso", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({ ok: false, code: "OPTIONS_PAGE_FAILED", message: "não deu" }),
  });
  await sandbox.abrirConfiguracoes();
  assert.equal(sandbox.state.erroAberturaConfiguracoes, "não deu");
});

test("abrirConfiguracoes: sucesso não deixa aviso de erro no painel", async () => {
  const sandbox = carregarSandbox({ sendMessageImpl: (_msg, cb) => cb({ ok: true }) });
  await sandbox.abrirConfiguracoes();
  assert.equal(sandbox.state.erroAberturaConfiguracoes, null);
});

test("renderErro: erro de sessão promove 'Fazer login' a botão PRIMÁRIO e o coloca antes de 'Tentar novamente'", () => {
  const sandbox = carregarSandbox();
  sandbox.aplicarErro({ ok: false, code: "AUTH_REQUIRED", message: "sem sessão" });
  const html = sandbox.renderErro();
  assert.match(html, /mineops-crm-btn-primario[^>]*data-action="abrir-configuracoes"/);
  assert.match(html, /Fazer login na extensão/);
  assert.ok(
    html.indexOf("abrir-configuracoes") < html.indexOf("consultar-novamente"),
    "com erro de sessão, o login deve vir ANTES de 'Tentar novamente'",
  );
});

test("renderErro: erro de rede mantém 'Abrir configurações' secundário e 'Tentar novamente' primeiro", () => {
  const sandbox = carregarSandbox();
  sandbox.aplicarErro({ ok: false, code: "NETWORK_ERROR", message: "caiu" });
  const html = sandbox.renderErro();
  assert.match(html, /mineops-crm-btn-secundario[^>]*data-action="abrir-configuracoes"/);
  assert.match(html, /Abrir configurações/);
  assert.ok(
    html.indexOf("consultar-novamente") < html.indexOf("abrir-configuracoes"),
    "erro de rede: a ação útil é retentar, então ela vem primeiro",
  );
});

test("aplicarErro registra o code para o painel decidir a ação em destaque", () => {
  const sandbox = carregarSandbox();
  sandbox.aplicarErro({ ok: false, code: "AUTH_REQUIRED", message: "x" });
  assert.equal(sandbox.state.errorCode, "AUTH_REQUIRED");
  assert.equal(sandbox.erroExigeAbrirOpcoes("AUTH_REQUIRED"), true);
  assert.equal(sandbox.erroExigeAbrirOpcoes("NETWORK_ERROR"), false);
  assert.equal(sandbox.erroExigeAbrirOpcoes(null), false);
});

test("onVisibilityChange: voltando à aba depois de logar, reconsulta na hora (sem exigir clique e sem esperar a janela de 60s)", () => {
  const sandbox = carregarSandbox();
  let consultas = 0;
  sandbox.consultarContatoAtual = () => {
    consultas++;
  };
  sandbox.state.panelOpen = true;
  sandbox.state.busy = false;
  sandbox.aplicarErro({ ok: false, code: "AUTH_REQUIRED", message: "sem sessão" });
  sandbox.state.ultimaConsultaEm = Date.now(); // "recente": a regra dos 60s NÃO deve bloquear este caso
  sandbox.document.visibilityState = "visible";
  sandbox.onVisibilityChange();
  assert.equal(consultas, 1);
});

test("onVisibilityChange: erro de REDE não dispara reconsulta automática ao trocar de aba", () => {
  const sandbox = carregarSandbox();
  let consultas = 0;
  sandbox.consultarContatoAtual = () => {
    consultas++;
  };
  sandbox.state.panelOpen = true;
  sandbox.state.busy = false;
  sandbox.aplicarErro({ ok: false, code: "NETWORK_ERROR", message: "caiu" });
  sandbox.document.visibilityState = "visible";
  sandbox.onVisibilityChange();
  assert.equal(consultas, 0);
});

// ---------------------------------------------------------------------------
// autoResolverIdentidade / onLocationChange — identificação automática
// (identity-first): um contato já vinculado por LinkedIn deve ser reconhecido
// só pelo slug da URL, sem esperar o painel abrir e sem ler o DOM.
// ---------------------------------------------------------------------------

test("autoResolverIdentidade: resolve por slug SEM tocar o DOM (nome/empresa nulos, somenteSlug:true)", async () => {
  let msgRecebida = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      // aplicarContatoEncontrado dispara chamadas adicionais (jornada, listas)
      // pelo mesmo canal — captura só a mensagem de identificação em si.
      if (msg.type === "GET_CONTACT_BY_LINKEDIN") msgRecebida = msg;
      if (msg.type !== "GET_CONTACT_BY_LINKEDIN") {
        cb({ ok: true });
        return;
      }
      cb({ ok: true, status: "exact_linkedin", contact: { id: "c1", nome: "Fulano", status: "Não abordado" } });
    },
  });
  // Prova que o DOM nunca é lido nesta primeira tentativa: qualquer acesso
  // (extractLinkedinProfileData sobe até aqui) faria o teste explodir.
  sandbox.document.querySelector = () => {
    throw new Error("DOM não deveria ser lido na resolução automática por slug");
  };
  // Normalmente populado por onLocationChange() antes de chamar esta função —
  // aqui a função é testada diretamente, então o teste replica esse passo.
  sandbox.state.currentUrl = sandbox.normalizeLinkedinUrl(sandbox.location.href);

  await sandbox.autoResolverIdentidade();

  assert.equal(msgRecebida.type, "GET_CONTACT_BY_LINKEDIN");
  assert.equal(msgRecebida.somenteSlug, true);
  assert.equal(msgRecebida.nome, null);
  assert.equal(msgRecebida.empresa, null);
  assert.equal(sandbox.state.phase, "found");
  assert.equal(sandbox.state.contact.id, "c1");
});

test("autoResolverIdentidade: slug não resolve -> cai para o fluxo completo (DOM só como fallback), nunca declara 'not_found' antes disso", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: true, status: "not_found" }),
  });
  let chamadasFallback = 0;
  sandbox.consultarContatoAtual = () => {
    chamadasFallback++;
    // Nunca deveria ter virado "not_found" sozinho antes de delegar ao fallback.
    assert.equal(sandbox.state.phase, "loading");
  };
  sandbox.state.currentUrl = sandbox.normalizeLinkedinUrl(sandbox.location.href);

  await sandbox.autoResolverIdentidade();

  assert.equal(chamadasFallback, 1, "resolução automática deveria delegar ao fluxo completo (DOM) quando o slug não basta");
});

test("autoResolverIdentidade: erro de rede/permissão entra na fase 'error', nunca 'not_found'", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: false, code: "AUTH_REQUIRED", message: "sem sessão" }),
  });
  sandbox.state.currentUrl = sandbox.normalizeLinkedinUrl(sandbox.location.href);
  await sandbox.autoResolverIdentidade();
  assert.equal(sandbox.state.phase, "error");
  assert.equal(sandbox.state.errorCode, "AUTH_REQUIRED");
});

test("autoResolverIdentidade: nunca dispara duas consultas simultâneas para o mesmo perfil (dedupe via state.busy)", async () => {
  let chamadas = 0;
  let resolverResposta;
  const promessaResposta = new Promise((r) => {
    resolverResposta = r;
  });
  const sandbox = carregarSandbox({
    sendMessageImpl: async (_msg, cb) => {
      chamadas++;
      await promessaResposta;
      cb({ ok: true, status: "not_found" });
    },
  });
  sandbox.consultarContatoAtual = () => {}; // corta o fallback DOM, não é o foco deste teste
  sandbox.state.currentUrl = sandbox.normalizeLinkedinUrl(sandbox.location.href);

  const p1 = sandbox.autoResolverIdentidade();
  const p2 = sandbox.autoResolverIdentidade(); // deveria no-op: state.busy já é true
  resolverResposta();
  await Promise.all([p1, p2]);

  assert.equal(chamadas, 1, "a segunda chamada concorrente não deveria ter gerado uma 2ª mensagem ao background");
});

test("autoResolverIdentidade: resposta de um perfil já trocado (requestGeneration) nunca é aplicada ao perfil errado", async () => {
  let resolverResposta;
  const promessaResposta = new Promise((r) => {
    resolverResposta = r;
  });
  const sandbox = carregarSandbox({
    sendMessageImpl: async (_msg, cb) => {
      await promessaResposta;
      cb({ ok: true, status: "exact_linkedin", contact: { id: "perfil-antigo", nome: "Antigo" } });
    },
  });
  sandbox.state.currentUrl = sandbox.normalizeLinkedinUrl(sandbox.location.href);

  const promessa = sandbox.autoResolverIdentidade();
  sandbox.resetarEstadoParaNovoPerfil(); // simula troca de perfil enquanto a consulta está em voo
  resolverResposta();
  await promessa;

  assert.notEqual(sandbox.state.contact && sandbox.state.contact.id, "perfil-antigo");
});

test("onLocationChange: dispara a identificação automática mesmo com o painel fechado (identity-first, sem clique manual)", () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.autoResolverIdentidade = () => {
    chamadas++;
  };
  sandbox.state.panelOpen = false;
  sandbox.onLocationChange();
  assert.equal(chamadas, 1);
});

test("onLocationChange: não repete a identificação automática se a URL não mudou (evita request duplicado)", () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.autoResolverIdentidade = () => {
    chamadas++;
  };
  sandbox.onLocationChange();
  sandbox.onLocationChange();
  assert.equal(chamadas, 1);
});

// ---------------------------------------------------------------------------
// Orquestração da detecção de relacionamento (convite/aceite) — o detector
// em si (detectarRelacionamentoLinkedin, contra DOM real) é testado em
// relacionamento-fixtures.test.mjs; aqui o foco é o CICLO: elegibilidade,
// idempotência, retry limitado, geração/SPA e o envio da observação.
// ---------------------------------------------------------------------------

test("iniciarObservacaoRelacionamento: status fora do universo elegível nunca observa nem envia nada ao background", () => {
  const sandbox = carregarSandbox({ sendMessageImpl: () => { throw new Error("nunca deveria enviar mensagem"); } });
  sandbox.detectarRelacionamentoLinkedin = () => {
    throw new Error("nunca deveria nem tentar detectar");
  };
  sandbox.iniciarObservacaoRelacionamento({ id: "c1", status: "Conectado" }, sandbox.getRequestGeneration());
  assert.equal(sandbox.state.relacionamento.fase, "ocioso");
});

test("iniciarObservacaoRelacionamento: detecção CONFIRMED imediata dispara SYNC_RELATIONSHIP_OBSERVATION com os campos certos", async () => {
  let msgRecebida = null;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      if (msg.type === "SYNC_RELATIONSHIP_OBSERVATION") msgRecebida = msg;
      cb({ ok: true, acao: "transicao_convite_enviado", contact: { id: "c1", status: "Convite enviado" } });
    },
  });
  sandbox.detectarRelacionamentoLinkedin = () => ({ estado: "INVITATION_PENDING", confianca: "CONFIRMED", evidencias: ["acao_pendente"] });
  const contato = { id: "c1", status: "Não conectado", verificacoes_convite: 0, proximo_followup: null, data_primeira_abordagem: null };
  sandbox.iniciarObservacaoRelacionamento(contato, sandbox.getRequestGeneration());
  await new Promise((r) => setTimeout(r, 0));

  assert.ok(msgRecebida, "deveria ter enviado SYNC_RELATIONSHIP_OBSERVATION");
  assert.equal(msgRecebida.id, "c1");
  assert.equal(msgRecebida.statusAtual, "Não conectado");
  assert.equal(msgRecebida.observado, "INVITATION_PENDING");
  assert.equal(sandbox.state.relacionamento.fase, "sincronizado");
  assert.equal(sandbox.state.relacionamento.mensagem, "Convite enviado detectado — CRM sincronizado.");
});

test("iniciarObservacaoRelacionamento: resultado 'transicao_conectado' gera a mensagem de feedback certa", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: true, acao: "transicao_conectado", contact: { id: "c1", status: "Conectado" } }),
  });
  sandbox.detectarRelacionamentoLinkedin = () => ({ estado: "CONNECTED", confianca: "CONFIRMED", evidencias: ["grau_1o"] });
  sandbox.iniciarObservacaoRelacionamento({ id: "c1", status: "Convite enviado" }, sandbox.getRequestGeneration());
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(sandbox.state.relacionamento.mensagem, "Conectado detectado — CRM sincronizado.");
});

test("iniciarObservacaoRelacionamento: resultado 'sem_alteracao' nunca é tratado como erro", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: true, acao: "sem_alteracao" }),
  });
  sandbox.detectarRelacionamentoLinkedin = () => ({ estado: "INVITATION_PENDING", confianca: "CONFIRMED", evidencias: [] });
  sandbox.iniciarObservacaoRelacionamento({ id: "c1", status: "Convite enviado" }, sandbox.getRequestGeneration());
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(sandbox.state.relacionamento.fase, "sincronizado");
  assert.equal(sandbox.state.relacionamento.mensagem, "Convite continua pendente — nenhuma alteração.");
});

test("iniciarObservacaoRelacionamento: falha técnica no background nunca altera o CRM silenciosamente — mensagem explícita", async () => {
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) => cb({ ok: false, code: "NETWORK_ERROR", message: "falhou" }),
  });
  sandbox.detectarRelacionamentoLinkedin = () => ({ estado: "INVITATION_PENDING", confianca: "CONFIRMED", evidencias: [] });
  sandbox.iniciarObservacaoRelacionamento({ id: "c1", status: "Convite enviado" }, sandbox.getRequestGeneration());
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(sandbox.state.relacionamento.fase, "erro");
  assert.equal(sandbox.state.relacionamento.mensagem, "Perfil não pôde ser classificado com segurança — CRM não alterado.");
});

test("iniciarObservacaoRelacionamento: retry limitado — INDETERMINATE repetido atinge o teto e nunca trava em loop infinito", () => {
  const sandbox = carregarSandbox({ sendMessageImpl: () => { throw new Error("nunca deveria sincronizar sem confirmação"); } });
  let chamadasDetector = 0;
  sandbox.detectarRelacionamentoLinkedin = () => {
    chamadasDetector++;
    return { estado: "UNKNOWN", confianca: "INDETERMINATE", evidencias: [] };
  };
  const geracao = sandbox.getRequestGeneration();
  const contato = { id: "c1", status: "Convite enviado" };
  sandbox.iniciarObservacaoRelacionamento(contato, geracao);
  // Simula o MutationObserver chamando de novo várias vezes — sempre sem
  // confiança suficiente. Deve parar sozinho no teto, nunca continuar para
  // sempre nem virar "não aceitou".
  for (let i = 0; i < 30; i++) {
    sandbox.avaliarRelacionamentoAgora(contato, geracao, i + 1);
  }
  assert.equal(sandbox.state.relacionamento.fase, "indeterminado");
  assert.equal(sandbox.state.relacionamento.mensagem, "Perfil não pôde ser classificado com segurança — CRM não alterado.");
});

test("iniciarObservacaoRelacionamento: chamado duas vezes para o mesmo ciclo depois de já confirmado nunca reenvia (idempotência)", async () => {
  let chamadas = 0;
  const sandbox = carregarSandbox({
    sendMessageImpl: (msg, cb) => {
      if (msg.type === "SYNC_RELATIONSHIP_OBSERVATION") chamadas++;
      cb({ ok: true, acao: "transicao_conectado" });
    },
  });
  sandbox.detectarRelacionamentoLinkedin = () => ({ estado: "CONNECTED", confianca: "CONFIRMED", evidencias: ["grau_1o"] });
  const geracao = sandbox.getRequestGeneration();
  const contato = { id: "c1", status: "Convite enviado" };
  sandbox.iniciarObservacaoRelacionamento(contato, geracao);
  await new Promise((r) => setTimeout(r, 0));
  sandbox.iniciarObservacaoRelacionamento(contato, geracao); // mesmo perfil, mesma geração — já terminal
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(chamadas, 1, "a 2ª chamada não deveria ter reenviado a observação");
});

test("avaliarRelacionamentoAgora: geração desatualizada (perfil já trocou) nunca continua o ciclo antigo", () => {
  const sandbox = carregarSandbox({ sendMessageImpl: () => { throw new Error("nunca deveria enviar — geração velha"); } });
  sandbox.detectarRelacionamentoLinkedin = () => ({ estado: "INVITATION_PENDING", confianca: "CONFIRMED", evidencias: [] });
  const geracaoAntiga = sandbox.getRequestGeneration();
  sandbox.resetarEstadoParaNovoPerfil(); // simula troca de perfil (SPA) — nova geração
  assert.doesNotThrow(() => sandbox.avaliarRelacionamentoAgora({ id: "c1", status: "Convite enviado" }, geracaoAntiga, 1));
});

test("pararObservacaoRelacionamento: resetarEstadoParaNovoPerfil sempre volta o relacionamento para 'ocioso'", () => {
  const sandbox = carregarSandbox();
  sandbox.state.relacionamento = { fase: "confirmado", mensagem: "x" };
  sandbox.resetarEstadoParaNovoPerfil();
  assert.equal(sandbox.state.relacionamento.fase, "ocioso");
  assert.equal(sandbox.state.relacionamento.mensagem, null);
});
