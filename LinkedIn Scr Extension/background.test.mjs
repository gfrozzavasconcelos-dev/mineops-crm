// ---------------------------------------------------------------------------
// Testes da ponte com o worker local (Native Messaging) em background.js —
// primeiro arquivo de teste comportamental deste service worker (os demais
// arquivos da pasta testam só código-fonte estático). Sandbox mínimo
// (node:vm) com um `chrome` fake suficiente para carregar o arquivo inteiro
// sem lançar — a fila legada (janela/aba, alarms, scraping em si) não é
// reexercida aqui, já é responsabilidade de scraper-core.test.mjs/
// carregamento.test.mjs; o foco é exclusivamente a ponte nova com o worker
// e a exclusão mútua entre os dois motores.
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backgroundSource = readFileSync(path.join(__dirname, "background.js"), "utf8");
const scraperCoreSource = readFileSync(path.join(__dirname, "scraper-core.js"), "utf8");
const regraCrmSource = readFileSync(path.join(__dirname, "regra-crm.js"), "utf8");
const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));

function criarPortaFake() {
  const listenersMensagem = [];
  const listenersDesconexao = [];
  const mensagensEnviadas = [];
  return {
    postMessage: (msg) => mensagensEnviadas.push(msg),
    onMessage: { addListener: (fn) => listenersMensagem.push(fn) },
    onDisconnect: { addListener: (fn) => listenersDesconexao.push(fn) },
    // Helpers de teste (não fazem parte da API real do chrome.runtime.Port):
    __simularMensagem: (msg) => listenersMensagem.forEach((fn) => fn(msg)),
    __simularDesconexao: () => listenersDesconexao.forEach((fn) => fn()),
    __mensagensEnviadas: mensagensEnviadas,
  };
}

function carregarSandbox({ connectNativeImpl, storageInicial = {} } = {}) {
  const storage = { ...storageInicial };
  const listenersOnMessage = [];
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    Date,
    URL: globalThis.URL,
    chrome: {
      storage: {
        local: {
          get: async (chave) => {
            if (typeof chave === "string") return { [chave]: storage[chave] };
            return { ...storage };
          },
          set: async (obj) => {
            Object.assign(storage, obj);
          },
        },
      },
      runtime: {
        sendMessage: () => Promise.reject(new Error("sem popup aberto (esperado neste teste)")),
        connectNative: connectNativeImpl || (() => criarPortaFake()),
        lastError: undefined,
        onMessage: { addListener: (fn) => listenersOnMessage.push(fn) },
        onStartup: { addListener: () => {} },
        onInstalled: { addListener: () => {} },
      },
      alarms: {
        create: () => {},
        clear: async () => true,
        onAlarm: { addListener: () => {} },
      },
      downloads: { download: () => {} },
      tabs: {
        sendMessage: () => {},
        update: async () => {},
        remove: async () => {},
        reload: async () => {},
      },
      windows: {
        create: async () => ({ id: 1 }),
        remove: async () => {},
      },
      scripting: { executeScript: async () => {} },
    },
    importScripts: () => {
      vm.runInContext(scraperCoreSource, sandbox, { filename: "scraper-core.js" });
      vm.runInContext(regraCrmSource, sandbox, { filename: "regra-crm.js" });
    },
    __listenersOnMessage: listenersOnMessage,
    __storage: storage,
  };
  vm.createContext(sandbox);
  // background.js chama importScripts("scraper-core.js","regra-crm.js") no
  // próprio topo — é o ÚNICO lugar que deve carregá-los (replicando a ordem
  // real do manifest); carregar de novo aqui causaria "já declarado".
  vm.runInContext(backgroundSource, sandbox, { filename: "background.js" });
  return sandbox;
}

/** Chama a rota registrada em chrome.runtime.onMessage.addListener e espera
 * a resposta (o listener real usa sendResponse assíncrono + `return true`). */
function chamarRota(sandbox, msg) {
  return new Promise((resolve) => {
    const listener = sandbox.__listenersOnMessage[0];
    const resultado = listener(msg, {}, resolve);
    if (resultado !== true) resolve(undefined);
  });
}

test("manifest.json declara a permissão 'nativeMessaging' (exigida por chrome.runtime.connectNative)", () => {
  assert.ok(manifest.permissions.includes("nativeMessaging"));
});

test("SCR_WORKER_STATUS: worker nunca responde (host não instalado) -> disponivel:false, nunca lança", async () => {
  const sandbox = carregarSandbox({
    connectNativeImpl: () => criarPortaFake(), // porta que nunca emite PONG
  });
  const resp = await chamarRota(sandbox, { type: "SCR_WORKER_STATUS" });
  assert.equal(resp.ok, true);
  assert.equal(resp.disponivel, false);
});

test("SCR_WORKER_STATUS: worker responde PONG e STATUS -> disponivel:true, repassa sessionState", async () => {
  let porta;
  const sandbox = carregarSandbox({
    connectNativeImpl: () => {
      porta = criarPortaFake();
      return porta;
    },
  });

  const promessa = chamarRota(sandbox, { type: "SCR_WORKER_STATUS" });
  // Responde ao PING que workerEstaDisponivel() disparou.
  const pingEnviado = porta.__mensagensEnviadas.find((m) => m.type === "WORKER_PING");
  assert.ok(pingEnviado, "deveria ter enviado WORKER_PING");
  porta.__simularMensagem({ v: 1, id: pingEnviado.id, type: "WORKER_PONG" });
  await new Promise((r) => setTimeout(r, 0));

  const getStatusEnviado = porta.__mensagensEnviadas.find((m) => m.type === "WORKER_GET_STATUS");
  assert.ok(getStatusEnviado, "deveria ter enviado WORKER_GET_STATUS depois do PONG");
  porta.__simularMensagem({
    v: 1,
    id: getStatusEnviado.id,
    type: "WORKER_STATUS",
    payload: { sessionState: "valida", jobs: [] },
  });

  const resp = await promessa;
  assert.equal(resp.disponivel, true);
  assert.equal(resp.sessionState, "valida");
});

test("workerValidarMensagem (via porta): mensagem malformada do worker é descartada, nunca aplicada", async () => {
  let porta;
  const sandbox = carregarSandbox({
    connectNativeImpl: () => {
      porta = criarPortaFake();
      return porta;
    },
    storageInicial: { scr_estado_fila: { rodando: false } },
  });
  await chamarRota(sandbox, { type: "SCR_WORKER_STATUS" }); // força a criação da porta

  // Mensagens inválidas: sem 'type' conhecido, sem 'id', versão errada, não-objeto.
  assert.doesNotThrow(() => {
    porta.__simularMensagem({ v: 1, id: "x", type: "TIPO_INEXISTENTE" });
    porta.__simularMensagem({ v: 1, type: "WORKER_PONG" }); // sem id
    porta.__simularMensagem({ v: 99, id: "y", type: "WORKER_PONG" }); // versão errada
    porta.__simularMensagem("string qualquer");
    porta.__simularMensagem(null);
  });
});

test("SCR_WORKER_START: rejeitado se o modo legado (janela do navegador) já está rodando — nunca dois motores ao mesmo tempo", async () => {
  const sandbox = carregarSandbox({ storageInicial: { scr_estado_fila: { rodando: true } } });
  const resp = await chamarRota(sandbox, {
    type: "SCR_WORKER_START",
    empresas: ["https://www.linkedin.com/company/acme"],
    keywords: [],
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "MODO_LEGADO_EM_ANDAMENTO");
});

test("SCR_INICIAR (modo legado): rejeitado se o worker já está processando um job — nunca dois motores ao mesmo tempo", async () => {
  let porta;
  const sandbox = carregarSandbox({
    connectNativeImpl: () => {
      porta = criarPortaFake();
      return porta;
    },
    storageInicial: { scr_estado_fila: { rodando: false } },
  });
  await chamarRota(sandbox, { type: "SCR_WORKER_STATUS" }); // cria a porta
  // Simula o worker relatando que começou um job — isso marca
  // workerJobEmAndamento=true no lado da extensão.
  porta.__simularMensagem({ v: 1, id: "evt-1", type: "WORKER_JOB_STARTED", payload: { jobId: "j1" } });

  const resp = await chamarRota(sandbox, {
    type: "SCR_INICIAR",
    empresas: ["https://www.linkedin.com/company/acme"],
    config: {},
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "WORKER_EM_ANDAMENTO");
});

test("SCR_WORKER_START: nenhuma URL de empresa válida -> rejeitado, nunca chama o worker", async () => {
  let chamouWorker = false;
  const sandbox = carregarSandbox({
    connectNativeImpl: () => {
      const porta = criarPortaFake();
      const original = porta.postMessage;
      porta.postMessage = (msg) => {
        if (msg.type === "WORKER_START_JOB") chamouWorker = true;
        original(msg);
      };
      return porta;
    },
  });
  const resp = await chamarRota(sandbox, { type: "SCR_WORKER_START", empresas: ["não é url"], keywords: [] });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "SEM_EMPRESAS_VALIDAS");
  assert.equal(chamouWorker, false);
});
