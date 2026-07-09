// ---------------------------------------------------------------------------
// Service worker (Manifest V3) — única camada que fala com o Supabase.
// content.js nunca acessa o Supabase nem chrome.storage diretamente; tudo
// passa por mensagens (chrome.runtime.sendMessage) tratadas aqui.
// ---------------------------------------------------------------------------
importScripts("linkedin-utils.js");

// URL pública do projeto como valor padrão — não é segredo (é a mesma URL que
// qualquer requisição de rede já expõe). A CHAVE nunca tem default aqui: vem
// sempre de chrome.storage.local, configurada em options.html.
const DEFAULT_SUPABASE_URL = "https://fhsjmfpivwlvamuiwqqd.supabase.co";

const STORAGE_KEY_URL = "crm_supabase_url";
const STORAGE_KEY_KEY = "crm_supabase_key";
const STORAGE_KEY_LOGS = "crm_extension_logs";

const CONTATOS_SELECT =
  "id,nome,cargo,empresa,linkedin,linkedin_normalizado,status,data_primeira_abordagem,proximo_followup";

const TIMEOUT_MS = 10000;
const MAX_RETRIES = 2; // até 3 tentativas no total
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

// ---------------------------------------------------------------------------
// Configuração (chrome.storage.local)
// ---------------------------------------------------------------------------
async function getConfig() {
  const stored = await chrome.storage.local.get([STORAGE_KEY_URL, STORAGE_KEY_KEY]);
  return {
    url: (stored[STORAGE_KEY_URL] || DEFAULT_SUPABASE_URL || "").trim(),
    key: (stored[STORAGE_KEY_KEY] || "").trim(),
  };
}

/** Heurística defensiva: bloqueia chaves que parecem service_role/secret. */
function pareceChaveSensivel(key) {
  if (!key || typeof key !== "string") return false;
  const trimmed = key.trim();
  if (trimmed.startsWith("sb_secret_")) return true;

  const partes = trimmed.split(".");
  if (partes.length === 3) {
    try {
      const payloadB64 = partes[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = payloadB64 + "=".repeat((4 - (payloadB64.length % 4)) % 4);
      const decoded = atob(padded);
      if (/"role"\s*:\s*"service_role"/.test(decoded)) return true;
    } catch {
      // não é um JWT decodificável — não bloqueia por esse motivo
    }
  }
  return false;
}

async function handleGetConfig() {
  const config = await getConfig();
  // Nunca devolve a chave, nem para options.js — só se está configurada.
  return { ok: true, url: config.url, hasKey: Boolean(config.key) };
}

async function handleSaveConfig(msg) {
  const url = (msg.url || "").trim();
  const key = (msg.key || "").trim();
  if (!url) return { ok: false, code: "INVALID_PAYLOAD", message: "Informe a URL do Supabase." };
  if (!key) return { ok: false, code: "INVALID_PAYLOAD", message: "Informe a chave do Supabase." };
  if (pareceChaveSensivel(key)) {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
      message:
        "Esta chave parece ser service_role/secret. Use a chave publicável/anon com RLS configurado.",
    };
  }
  await chrome.storage.local.set({ [STORAGE_KEY_URL]: url, [STORAGE_KEY_KEY]: key });
  return { ok: true, message: "Configuração salva." };
}

// ---------------------------------------------------------------------------
// Logs locais mínimos (chrome.storage.local) — nunca token/chave/payload.
// ---------------------------------------------------------------------------
async function logExtensionEvent(evento) {
  try {
    const stored = await chrome.storage.local.get([STORAGE_KEY_LOGS]);
    const logs = Array.isArray(stored[STORAGE_KEY_LOGS]) ? stored[STORAGE_KEY_LOGS] : [];
    logs.push({
      timestamp: new Date().toISOString(),
      action: evento.action || null,
      linkedin_normalizado: evento.linkedin_normalizado || null,
      status: evento.status || null,
      result: evento.result || null,
      code: evento.code || null,
    });
    while (logs.length > 50) logs.shift();
    await chrome.storage.local.set({ [STORAGE_KEY_LOGS]: logs });
  } catch {
    // logging nunca deve derrubar a operação principal
  }
}

// ---------------------------------------------------------------------------
// fetch com timeout + retry controlado
// ---------------------------------------------------------------------------
function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(tentativa) {
  return 500 * 2 ** tentativa; // 500ms, 1000ms, 2000ms
}

async function fetchComRetry(url, options) {
  let ultimoErro;
  for (let tentativa = 0; tentativa <= MAX_RETRIES; tentativa++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const resp = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok && RETRYABLE_STATUS.has(resp.status) && tentativa < MAX_RETRIES) {
        await esperar(backoffMs(tentativa));
        continue;
      }
      return resp;
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err && err.name === "AbortError";
      ultimoErro = isTimeout ? new Error("TIMEOUT") : err;
      if (tentativa < MAX_RETRIES) {
        await esperar(backoffMs(tentativa));
        continue;
      }
      throw ultimoErro;
    }
  }
  throw ultimoErro;
}

// ---------------------------------------------------------------------------
// Cliente REST do Supabase (PostgREST) — única função que monta requisições.
// ---------------------------------------------------------------------------
async function supabaseRequest(path, { method = "GET", body } = {}) {
  const config = await getConfig();
  if (!config.url) {
    return {
      ok: false,
      code: "SUPABASE_NOT_CONFIGURED",
      message: "Supabase URL não configurada. Abra as opções da extensão.",
    };
  }
  if (!config.key) {
    return {
      ok: false,
      code: "SUPABASE_KEY_MISSING",
      message: "Chave do Supabase não configurada. Abra as opções da extensão.",
    };
  }

  const url = `${config.url.replace(/\/+$/, "")}/rest/v1/${path}`;
  const headers = {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`,
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = "return=representation";
  }

  let resp;
  try {
    resp = await fetchComRetry(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err && err.message === "TIMEOUT") {
      return { ok: false, code: "TIMEOUT", message: "Tempo esgotado ao falar com o Supabase." };
    }
    return { ok: false, code: "NETWORK_ERROR", message: "Falha de conexão com o Supabase." };
  }

  if (resp.ok) {
    let data = null;
    try {
      data = await resp.json();
    } catch {
      data = null;
    }
    return { ok: true, status: resp.status, data };
  }

  let corpoErro = null;
  try {
    corpoErro = await resp.json();
  } catch {
    // corpo não-JSON — segue sem detalhe extra
  }
  const mensagemSupabase =
    corpoErro?.message || corpoErro?.error_description || corpoErro?.error || null;

  const codeMap = {
    401: "SUPABASE_UNAUTHORIZED",
    403: "SUPABASE_FORBIDDEN_RLS",
    404: "SUPABASE_NOT_CONFIGURED",
    409: "SUPABASE_CONFLICT",
    429: "SUPABASE_RATE_LIMIT",
  };
  const code = codeMap[resp.status] || "SUPABASE_SERVER_ERROR";
  return {
    ok: false,
    code,
    status: resp.status,
    message: mensagemSupabase || `Erro HTTP ${resp.status} ao falar com o Supabase.`,
  };
}

// ---------------------------------------------------------------------------
// Operações de negócio sobre "contatos"
// ---------------------------------------------------------------------------
async function buscarContatoPorLinkedin(linkedinNormalizado) {
  const path = `contatos?linkedin_normalizado=eq.${encodeURIComponent(linkedinNormalizado)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
  const resp = await supabaseRequest(path);
  if (!resp.ok) return resp;
  const linhas = Array.isArray(resp.data) ? resp.data : [];
  return { ok: true, found: linhas.length > 0, contact: linhas[0] || null };
}

async function handleGetContact(msg) {
  const normalized = normalizeLinkedinUrl(msg.linkedinUrl);
  if (!normalized) {
    return {
      ok: false,
      code: "PROFILE_INVALID",
      message: "Esta página não é um perfil de pessoa do LinkedIn.",
    };
  }
  const resultado = await buscarContatoPorLinkedin(normalized);
  await logExtensionEvent({
    action: "GET_CONTACT_BY_LINKEDIN",
    linkedin_normalizado: normalized,
    result: resultado.ok ? (resultado.found ? "found" : "not_found") : "error",
    code: resultado.ok
      ? resultado.found
        ? "CONTACT_ALREADY_EXISTS"
        : "CONTACT_NOT_FOUND"
      : resultado.code,
  });
  return resultado;
}

async function handleCreateContact(msg) {
  const normalized = normalizeLinkedinUrl(msg.linkedinUrl);
  if (!normalized) {
    return {
      ok: false,
      code: "PROFILE_INVALID",
      message: "Esta página não é um perfil de pessoa do LinkedIn.",
    };
  }
  const nome = (msg.nome || "").trim();
  if (!nome) {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
      message: "Nome não encontrado no perfil — não é possível cadastrar.",
    };
  }
  // "cargo" é obrigatório na tabela contatos — usa "—" quando não extraído,
  // mesma convenção já usada na importação CSV do CRM principal.
  const cargo = (msg.cargo || "").trim() || "—";
  const empresa = (msg.empresa || "").trim() || null;

  // Nunca cria sem checar antes — regra explícita de matching por linkedin_normalizado.
  const existente = await buscarContatoPorLinkedin(normalized);
  if (!existente.ok) return existente;
  if (existente.found) {
    await logExtensionEvent({
      action: "CREATE_CONTACT_IF_NOT_EXISTS",
      linkedin_normalizado: normalized,
      result: "already_exists",
      code: "CONTACT_ALREADY_EXISTS",
    });
    return {
      ok: true,
      alreadyExists: true,
      contact: existente.contact,
      code: "CONTACT_ALREADY_EXISTS",
      message: "Contato já cadastrado no CRM.",
    };
  }

  const payload = {
    nome,
    cargo,
    empresa,
    linkedin: normalized,
    linkedin_normalizado: normalized,
    status: "Não abordado",
  };
  const resp = await supabaseRequest("contatos", { method: "POST", body: payload });

  if (!resp.ok && resp.code === "SUPABASE_CONFLICT") {
    // 409: possível corrida (outra aba/usuário cadastrou ao mesmo tempo) — reconsulta.
    const reconsulta = await buscarContatoPorLinkedin(normalized);
    if (reconsulta.ok && reconsulta.found) {
      await logExtensionEvent({
        action: "CREATE_CONTACT_IF_NOT_EXISTS",
        linkedin_normalizado: normalized,
        result: "already_exists",
        code: "CONTACT_ALREADY_EXISTS",
      });
      return {
        ok: true,
        alreadyExists: true,
        contact: reconsulta.contact,
        code: "CONTACT_ALREADY_EXISTS",
        message: "Contato já cadastrado no CRM.",
      };
    }
    await logExtensionEvent({
      action: "CREATE_CONTACT_IF_NOT_EXISTS",
      linkedin_normalizado: normalized,
      result: "error",
      code: "SUPABASE_CONFLICT",
    });
    return resp;
  }
  if (!resp.ok) {
    await logExtensionEvent({
      action: "CREATE_CONTACT_IF_NOT_EXISTS",
      linkedin_normalizado: normalized,
      result: "error",
      code: resp.code,
    });
    return resp;
  }

  const criado = Array.isArray(resp.data) ? resp.data[0] : resp.data;
  await logExtensionEvent({
    action: "CREATE_CONTACT_IF_NOT_EXISTS",
    linkedin_normalizado: normalized,
    status: "Não abordado",
    result: "created",
    code: "CONTACT_CREATED",
  });
  return {
    ok: true,
    created: true,
    contact: criado,
    code: "CONTACT_CREATED",
    message: "Contato cadastrado com sucesso.",
  };
}

async function handleUpdateStatus(msg) {
  const id = msg.id;
  const status = msg.status;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }
  if (!isStatusOficial(status)) {
    return { ok: false, code: "INVALID_STATUS", message: "Status não reconhecido." };
  }

  const path = `contatos?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
  const atualResp = await supabaseRequest(path);
  if (!atualResp.ok) return atualResp;
  const atual = Array.isArray(atualResp.data) ? atualResp.data[0] : null;
  if (!atual) {
    return { ok: false, code: "CONTACT_NOT_FOUND", message: "Contato não encontrado no CRM." };
  }

  const patch = { status };
  const followup = calcularProximoFollowup(status);
  if (followup !== undefined) patch.proximo_followup = followup;
  if (!atual.data_primeira_abordagem && statusIndicaAbordagem(status)) {
    patch.data_primeira_abordagem = hojeISO();
  }

  const patchResp = await supabaseRequest(`contatos?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: patch,
  });
  if (!patchResp.ok) {
    await logExtensionEvent({
      action: "UPDATE_CONTACT_STATUS",
      linkedin_normalizado: atual.linkedin_normalizado,
      status,
      result: "error",
      code: patchResp.code,
    });
    return patchResp;
  }

  // Confirma buscando de novo — não confia só no retorno do PATCH.
  const confirmResp = await supabaseRequest(path);
  if (!confirmResp.ok) return confirmResp;
  const confirmado = Array.isArray(confirmResp.data) ? confirmResp.data[0] : null;

  if (!confirmado || confirmado.status !== status) {
    await logExtensionEvent({
      action: "UPDATE_CONTACT_STATUS",
      linkedin_normalizado: atual.linkedin_normalizado,
      status,
      result: "not_confirmed",
      code: "UPDATE_NOT_CONFIRMED",
    });
    return {
      ok: false,
      code: "UPDATE_NOT_CONFIRMED",
      contact: confirmado,
      message: "A atualização não foi confirmada pelo CRM.",
    };
  }

  await logExtensionEvent({
    action: "UPDATE_CONTACT_STATUS",
    linkedin_normalizado: atual.linkedin_normalizado,
    status,
    result: "updated",
    code: "CONTACT_UPDATED",
  });
  return {
    ok: true,
    contact: confirmado,
    code: "CONTACT_UPDATED",
    message: "Status atualizado e confirmado no CRM.",
  };
}

// ---------------------------------------------------------------------------
// Roteamento de mensagens
// ---------------------------------------------------------------------------
async function handleMessage(msg) {
  if (!msg || typeof msg.type !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Mensagem inválida." };
  }
  switch (msg.type) {
    case "GET_CONTACT_BY_LINKEDIN":
      return handleGetContact(msg);
    case "CREATE_CONTACT_IF_NOT_EXISTS":
      return handleCreateContact(msg);
    case "UPDATE_CONTACT_STATUS":
      return handleUpdateStatus(msg);
    case "GET_EXTENSION_CONFIG":
      return handleGetConfig();
    case "SAVE_EXTENSION_CONFIG":
      return handleSaveConfig(msg);
    default:
      return {
        ok: false,
        code: "INVALID_PAYLOAD",
        message: `Tipo de mensagem desconhecido: ${msg.type}`,
      };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleMessage(msg)
    .then(sendResponse)
    .catch((err) => {
      sendResponse({
        ok: false,
        code: "NETWORK_ERROR",
        message: String(err && err.message ? err.message : err),
      });
    });
  return true; // resposta assíncrona
});

// Ícone da extensão sem popup: clique abre a página de opções diretamente.
chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});
