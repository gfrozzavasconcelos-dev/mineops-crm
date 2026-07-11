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
function elementoFake() {
  const el = {
    innerHTML: "",
    style: {},
    hidden: false,
    disabled: false,
    textContent: "",
    classList: { toggle: () => {} },
    addEventListener: () => {},
    querySelector: () => elementoFake(),
    appendChild: () => {},
    remove: () => {},
    // Shadow root fake — suficiente para carregarEstiloPainel/garantirWidget
    // (attachShadow + appendChild de <style>/<div>).
    attachShadow: () => elementoFake(),
  };
  return el;
}

function carregarSandbox({
  href = "https://www.linkedin.com/in/joao-silva",
  sendMessageImpl,
} = {}) {
  const sandbox = {
    URL: globalThis.URL,
    location: { href },
    document: {
      readyState: "loading", // iniciar() nunca roda de verdade neste teste
      addEventListener: () => {},
      createElement: () => elementoFake(),
      getElementById: () => null, // nenhum host órfão por padrão
      body: { appendChild: () => {} },
      documentElement: { appendChild: () => {} },
      querySelector: () => null, // extração sem override: comportamento seguro (nada encontrado)
    },
    window: { addEventListener: () => {} },
    chrome: {
      runtime: {
        sendMessage:
          sendMessageImpl ||
          ((_msg, cb) =>
            cb({ ok: false, code: "NETWORK_ERROR", message: "stub sem implementação" })),
        lastError: undefined,
        openOptionsPage: () => {},
      },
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
  let appends = 0;
  sandbox.document.body = {
    appendChild: () => {
      appends++;
    },
  };
  const r1 = sandbox.garantirWidget();
  const r2 = sandbox.garantirWidget();

  assert.equal(appends, 1);
  assert.equal(r1, r2);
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

test("garantirWidget: cria o host com o id mineops-crm-extension-root e usa Shadow DOM (attachShadow)", () => {
  const sandbox = carregarSandbox();
  let hostCriado = null;
  let shadowAnexado = false;
  sandbox.document.createElement = () => ({
    ...elementoFake(),
    attachShadow: () => {
      shadowAnexado = true;
      return elementoFake();
    },
  });
  sandbox.document.body = {
    appendChild: (el) => {
      hostCriado = el;
    },
  };
  sandbox.garantirWidget();
  assert.equal(hostCriado.id, "mineops-crm-extension-root");
  assert.equal(shadowAnexado, true);
});

test("garantirWidget: remove um host órfão (mesmo id) antes de criar um novo, se existir", () => {
  const sandbox = carregarSandbox();
  let removido = false;
  sandbox.document.getElementById = (id) => {
    if (id !== "mineops-crm-extension-root") return null;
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
