// ---------------------------------------------------------------------------
// Teste mínimo e isolado para chrome-extension/content.js — mesmo padrão de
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
        openOptionsPage: () => {},
        onMessage: { addListener: onRuntimeMessage || (() => {}) },
        getManifest: () => ({ version: "1.0.0" }),
      },
      storage: { local: { get: () => {}, set: () => {} } },
    },
    setInterval: () => 0,
    clearInterval: () => {},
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
  vm.runInContext("this.state = state;", sandbox);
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

test("consultarContatoAtual: resposta duplicate:true entra na fase 'duplicate' e não expõe nenhuma ação de edição", async () => {
  const contatosDuplicados = [
    { id: "a", nome: "Carlos A" },
    { id: "b", nome: "Carlos B" },
  ];
  const sandbox = carregarSandbox({
    sendMessageImpl: (_msg, cb) =>
      cb({ ok: true, found: true, duplicate: true, contact: null, contacts: contatosDuplicados }),
  });
  await sandbox.consultarContatoAtual();

  assert.equal(sandbox.state.phase, "duplicate");
  assert.equal(sandbox.state.contact, null);
  assert.deepEqual(
    sandbox.state.duplicateContacts.map((c) => c.id),
    ["a", "b"],
  );
});

test("resetarEstadoParaNovoPerfil: limpa duplicateContacts e extractionEditadoManualmente", () => {
  const sandbox = carregarSandbox();
  sandbox.state.duplicateContacts = [{ id: "a" }, { id: "b" }];
  sandbox.state.extractionEditadoManualmente = true;

  sandbox.resetarEstadoParaNovoPerfil();

  assert.equal(sandbox.state.duplicateContacts.length, 0);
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
  let domContentLoadedRegistrado = false;
  const sandbox = carregarSandbox({
    readyState: "complete",
    addEventListenerImpl: () => {
      domContentLoadedRegistrado = true;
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
  assert.equal(sandbox.state.message, "Erro de permissão no Supabase. Verifique RLS/chave.");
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
