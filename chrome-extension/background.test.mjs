// ---------------------------------------------------------------------------
// Teste mínimo e isolado para chrome-extension/background.js — mesmo padrão
// de linkedin-utils.test.mjs (node:vm, sem rede real). Cobre só as
// propriedades ESTÁTICAS do arquivo (nomes de coluna, roteamento de
// mensagens) que não exigem chamar fetch/chrome.storage de verdade — a
// lógica que fala com o Supabase continua fora deste arquivo de propósito
// (mesma nota de linkedin-utils.test.mjs).
//
// Regressão direta do achado real: CONTATOS_SELECT chegou a incluir uma
// coluna "empresa" que nunca existiu no schema (só "empresa_id", FK para
// empresas.id) — toda consulta/cadastro da extensão quebrava com
// "column contatos.empresa does not exist" assim que testada contra um
// Supabase real. Este teste garante que isso não volte a acontecer.
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const linkedinUtilsSource = readFileSync(path.join(__dirname, "linkedin-utils.js"), "utf8");
const backgroundSource = readFileSync(path.join(__dirname, "background.js"), "utf8");

function carregarSandbox() {
  const sandbox = {
    URL: globalThis.URL,
    // background.js roda como service worker MV3 de verdade — aqui só
    // precisamos que carregar o arquivo não lance exceção; nenhuma destas
    // chamadas é exercitada pelos testes abaixo (só inspecionam constantes).
    chrome: {
      runtime: { onMessage: { addListener: () => {} } },
      action: { onClicked: { addListener: () => {} } },
      storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } },
    },
    importScripts: () => {
      vm.runInContext(linkedinUtilsSource, sandbox, { filename: "linkedin-utils.js" });
    },
    fetch: async () => {
      throw new Error(
        "rede desabilitada neste teste — background.js não deve ser exercitado via rede aqui",
      );
    },
    AbortController: globalThis.AbortController,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    atob: globalThis.atob,
  };
  vm.createContext(sandbox);
  vm.runInContext(backgroundSource, sandbox, { filename: "background.js" });
  vm.runInContext("this.CONTATOS_SELECT = CONTATOS_SELECT;", sandbox);
  return sandbox;
}

test("CONTATOS_SELECT nunca seleciona a coluna inexistente 'contatos.empresa' (regressão)", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  // Garante que não há "empresa" como coluna solta (nem no início, nem cercada
  // por vírgulas) — só "empresa_id" e o embed "empresas(...)" são aceitáveis.
  const colunas = CONTATOS_SELECT.split(",");
  assert.ok(
    !colunas.includes("empresa"),
    `CONTATOS_SELECT não deveria conter a coluna solta "empresa": ${CONTATOS_SELECT}`,
  );
});

test("CONTATOS_SELECT usa empresa_id (FK real) para vincular empresa", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.ok(
    CONTATOS_SELECT.split(",").includes("empresa_id"),
    `CONTATOS_SELECT deveria incluir "empresa_id": ${CONTATOS_SELECT}`,
  );
});

test("CONTATOS_SELECT traz o nome da empresa via embed do relacionamento (sem query extra)", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.match(
    CONTATOS_SELECT,
    /empresas\(id,nome\)/,
    `CONTATOS_SELECT deveria embutir empresas(id,nome): ${CONTATOS_SELECT}`,
  );
});

test("CONTATOS_SELECT traz o responsável via embed do relacionamento", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.match(
    CONTATOS_SELECT,
    /responsaveis\(id,nome\)/,
    `CONTATOS_SELECT deveria embutir responsaveis(id,nome): ${CONTATOS_SELECT}`,
  );
});

test("CONTATOS_SELECT inclui prioridade e proximo_followup", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  const colunas = CONTATOS_SELECT.split(",");
  assert.ok(colunas.includes("prioridade"));
  assert.ok(colunas.includes("proximo_followup"));
});

test("CONTATOS_SELECT inclui observacoes (mesma consulta usada em todo o painel — sem request separado)", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.ok(
    CONTATOS_SELECT.split(",").includes("observacoes"),
    `CONTATOS_SELECT deveria incluir "observacoes": ${CONTATOS_SELECT}`,
  );
});

test("roteamento de mensagens inclui UPDATE_CONTACT_OBSERVACOES", () => {
  assert.match(backgroundSource, /case "UPDATE_CONTACT_OBSERVACOES":/);
});

test("handleUpdateObservacoes reconsulta o contato após o PATCH (nunca confirma sem reler do banco)", () => {
  const trecho = backgroundSource.slice(
    backgroundSource.indexOf("async function handleUpdateObservacoes"),
  );
  const fimFuncao = trecho.indexOf("\nasync function", 1);
  const corpo = fimFuncao === -1 ? trecho : trecho.slice(0, fimFuncao);
  assert.match(corpo, /method: "PATCH"/);
  assert.match(corpo, /CONTATOS_SELECT/);
});

test("roteamento de mensagens inclui os novos tipos (LIST_EMPRESAS, UPDATE_CONTACT_PRIORIDADE, REAGENDAR_FOLLOWUP)", () => {
  // Checagem estática de texto — evita chamar handleMessage de verdade (exigiria
  // mockar fetch/chrome.storage, fora do escopo deste arquivo de teste).
  assert.match(backgroundSource, /case "LIST_EMPRESAS":/);
  assert.match(backgroundSource, /case "UPDATE_CONTACT_PRIORIDADE":/);
  assert.match(backgroundSource, /case "REAGENDAR_FOLLOWUP":/);
});

test("handleCreateContact nunca monta payload com a chave 'empresa:' (só 'empresa_id:')", () => {
  // Garante que a correção não regrida por reintrodução do campo antigo no
  // payload de INSERT — busca literalmente por "empresa:" (dois pontos logo
  // depois, como chave de objeto), que não deveria aparecer em nenhum lugar
  // do arquivo (só "empresa_id:").
  const temChaveEmpresaTexto = /(?<!_id)\bempresa\s*:/.test(
    backgroundSource.replace(/empresa_id\s*:/g, ""),
  );
  assert.equal(
    temChaveEmpresaTexto,
    false,
    "background.js não deveria montar um payload com a chave 'empresa:' (coluna inexistente)",
  );
});

test("getConfig() nunca fica vazio — extensão funciona logo após carregar, sem configuração manual", async () => {
  // Simula instalação nova (chrome.storage.local vazio, nada salvo ainda) —
  // getConfig() deve resolver para DEFAULT_CONFIG, nunca para string vazia.
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({});
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://biwzcyeziuggvnsvyyks.supabase.co");
  assert.ok(
    config.key && config.key.length > 0,
    "key não deveria ficar vazia sem configuração manual",
  );
  assert.ok(
    !config.key.startsWith("sb_secret_"),
    "default nunca deve ser uma service_role/secret key",
  );
  assert.equal(config.crmAppUrl, "http://localhost:8080");
});

test("getConfig() respeita configuração salva manualmente (options.html continua funcionando para override)", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({
    crm_supabase_url: "https://outro-projeto.supabase.co",
    crm_supabase_key: "sb_publishable_outra_chave",
    crm_app_url: "https://crm-producao.exemplo.com",
  });
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://outro-projeto.supabase.co");
  assert.equal(config.key, "sb_publishable_outra_chave");
  assert.equal(config.crmAppUrl, "https://crm-producao.exemplo.com");
});

// ---------------------------------------------------------------------------
// Auditoria final (nova tarefa): projeto Supabase antigo nunca é usado, nem
// silenciosamente por configuração já salva antes da migração de projeto.
// ---------------------------------------------------------------------------

test("getConfig() ignora URL salva do projeto antigo fhsjmfpivwlvamuiwqqd e cai no default oficial", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({
    crm_supabase_url: "https://fhsjmfpivwlvamuiwqqd.supabase.co",
    crm_supabase_key: "chave-do-projeto-antigo",
  });
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://biwzcyeziuggvnsvyyks.supabase.co");
});

test("getConfig() ignora URL salva do outro projeto antigo kiokoitfuruyzlmshkza", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({
    crm_supabase_url: "https://kiokoitfuruyzlmshkza.supabase.co",
  });
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://biwzcyeziuggvnsvyyks.supabase.co");
});

test("handleSaveConfig rejeita URL de projeto antigo mesmo se o usuário tentar salvar manualmente", async () => {
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleSaveConfig({
    url: "https://fhsjmfpivwlvamuiwqqd.supabase.co",
    key: "sb_publishable_x",
  });
  assert.equal(resp.ok, false);
});

test("RESET_EXTENSION_CONFIG limpa a configuração salva (options.html: botão Restaurar configuração oficial)", async () => {
  const sandbox = carregarSandbox();
  let removidos = null;
  sandbox.chrome.storage.local.remove = async (chaves) => {
    removidos = chaves;
  };
  const resp = await sandbox.handleMessage({ type: "RESET_EXTENSION_CONFIG" });
  assert.equal(resp.ok, true);
  assert.ok(Array.isArray(removidos) && removidos.length === 3);
});

test("TEST_SUPABASE_CONNECTION faz uma consulta mínima somente leitura (options.html: botão Testar conexão)", async () => {
  const sandbox = carregarSandbox();
  let urlChamada = null;
  sandbox.fetch = async (url, opts) => {
    urlChamada = String(url);
    assert.equal((opts && opts.method) || "GET", "GET");
    return { ok: true, status: 200, json: async () => [{ id: "x" }] };
  };
  const resp = await sandbox.handleMessage({ type: "TEST_SUPABASE_CONNECTION" });
  assert.equal(resp.ok, true);
  assert.match(urlChamada, /empresas\?select=id&limit=1/);
});

test("roteamento de mensagens inclui RESET_EXTENSION_CONFIG e TEST_SUPABASE_CONNECTION", () => {
  assert.match(backgroundSource, /case "RESET_EXTENSION_CONFIG":/);
  assert.match(backgroundSource, /case "TEST_SUPABASE_CONNECTION":/);
});

// ---------------------------------------------------------------------------
// Auditoria final: duplicidade real de linkedin_normalizado (não é índice
// único — ver supabase/migrations/20260710150000_*.sql, que documenta 1
// colisão já confirmada no dataset atual). Nunca escolher [0] sozinho.
// ---------------------------------------------------------------------------

test("handleGetContact: 2+ linhas com o mesmo linkedin_normalizado retornam duplicate:true (nunca escolhe [0] sozinho)", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url) => {
    if (String(url).includes("/rest/v1/contatos")) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { id: "a", nome: "Carlos A", linkedin_normalizado: "carzinocelsolopes123" },
          { id: "b", nome: "Carlos B", linkedin_normalizado: "carzinocelsolopes123" },
        ],
      };
    }
    throw new Error(`fetch inesperado: ${url}`);
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/carzinocelsolopes123",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.duplicate, true);
  assert.equal(resp.contact, null);
  assert.equal(resp.contacts.length, 2);
});

test("handleCreateContact: bloqueia cadastro quando já há duplicidade (nunca cria um 3º registro ambíguo)", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url, opts) => {
    if (
      (!opts || !opts.method || opts.method === "GET") &&
      String(url).includes("/rest/v1/contatos")
    ) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { id: "a", nome: "Carlos A" },
          { id: "b", nome: "Carlos B" },
        ],
      };
    }
    throw new Error(
      `não deveria tentar criar (POST) um contato quando já há duplicidade: ${JSON.stringify({ url: String(url), method: opts && opts.method })}`,
    );
  };
  const resp = await sandbox.handleCreateContact({
    nome: "Novo Nome",
    linkedinUrl: "https://www.linkedin.com/in/carzinocelsolopes123",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "CONTACT_DUPLICATE");
});

test("logExtensionEvent nunca recebe a chave do Supabase em nenhuma chamada do arquivo", () => {
  const chamadas = backgroundSource.match(/logExtensionEvent\(\{[\s\S]*?\}\);/g) || [];
  assert.ok(chamadas.length > 5, "deveria haver várias chamadas a logExtensionEvent no arquivo");
  for (const chamada of chamadas) {
    assert.ok(!/\bkey\b/i.test(chamada), `logExtensionEvent não deveria incluir "key": ${chamada}`);
  }
});
