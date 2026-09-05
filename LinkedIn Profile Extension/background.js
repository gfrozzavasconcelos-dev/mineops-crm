// ---------------------------------------------------------------------------
// Service worker (Manifest V3) — única camada que fala com o Supabase.
// content.js nunca acessa o Supabase nem chrome.storage diretamente; tudo
// passa por mensagens (chrome.runtime.sendMessage) tratadas aqui.
// ---------------------------------------------------------------------------
importScripts("linkedin-utils.js");

// ---------------------------------------------------------------------------
// Diagnóstico (auditoria "extensão não aparece no LinkedIn") — mesmo
// interruptor/formato de content.js (desta mesma pasta), com um
// prefixo de categoria próprio para diferenciar logs do service worker dos
// do content script no console do usuário.
// ---------------------------------------------------------------------------
// Desligado por padrão — ver a nota equivalente no topo de content.js (mesmo
// interruptor, mesma pendência de virar flag de build).
const DIAGNOSTICO = false;
function logDiag(categoria, ...args) {
  if (DIAGNOSTICO) console.log(`[EC-CRM-EXT][${categoria}]`, ...args);
}

// Configuração oficial padrão — a extensão funciona imediatamente após ser
// carregada em chrome://extensions, sem exigir preenchimento manual em
// options.html. A chave é a publicável/anon (nunca service_role/secret) —
// não é segredo: é a mesma chave que já aparece em toda requisição de rede
// do CRM e da extensão (visível em qualquer DevTools), protegida do lado do
// banco por RLS, não pela sua opacidade. options.html continua existindo
// só para quem precisar apontar para outro projeto/URL (ex.: produção).
const DEFAULT_CONFIG = {
  supabaseUrl: "https://biwzcyeziuggvnsvyyks.supabase.co",
  supabaseAnonKey: "sb_publishable_kRAQeHbHsaXM-qsHcdBUeQ_hgS0HESj",
  // Produção, não dev. O default anterior era "http://localhost:8080": numa
  // instalação nova (ou com o `vite dev` desligado) o botão "Abrir no CRM"
  // apontava para um servidor que não existe. Default deve valer para o uso
  // real; quem desenvolve aponta para o localhost em options.html, que é o
  // caminho excepcional — não o contrário.
  crmUrl: "https://crm.ecprojetos.com.br",
};

// Prefixo "mineops_" — nota técnica: chrome.storage.local já é isolado por
// extensão pela própria plataforma (cada extensão só acessa o SEU PRÓPRIO
// storage; não existe colisão real de leitura/escrita entre esta extensão e
// "EC Projetos — Extrator LinkedIn", mesmo que as duas usem nomes de chave
// parecidos). O prefixo aqui é por clareza/depuração — quem inspecionar o
// storage desta extensão via DevTools ("Application > Storage") não deveria
// ter dúvida de qual chave pertence a qual extensão só pelo nome.
const STORAGE_KEY_URL = "mineops_crm_supabase_url";
const STORAGE_KEY_KEY = "mineops_crm_supabase_key";
const STORAGE_KEY_LOGS = "mineops_crm_extension_logs";
const STORAGE_KEY_CRM_APP_URL = "mineops_crm_app_url";
// Cache de empresas/responsaveis compartilhado entre TODAS as abas via
// chrome.storage.local (achado da auditoria de performance: antes cada aba
// tinha seu próprio cache no content script, então abrir várias abas de
// perfis do LinkedIn ao mesmo tempo disparava uma consulta redundante por
// aba para os mesmos dados). TTL curto — só evita repetir a mesma consulta
// em segundos, nunca serve dado desatualizado por muito tempo.
const STORAGE_KEY_CACHE_EMPRESAS = "mineops_crm_cache_empresas";
const STORAGE_KEY_CACHE_RESPONSAVEIS = "mineops_crm_cache_responsaveis";
const CACHE_LISTAS_TTL_MS = 90_000;

// Espelha src/lib/crm/schemaFlags.ts (PERDA_MOTIVOS_DISPONIVEL) — mesma decisão,
// replicada aqui porque background.js é script clássico (sem import de TS).
// Migration 20260713100000_perda_motivos.sql aplicada em 2026-07-14 —
// confirmado via `supabase migration list` e leitura direta das 3 colunas
// (200 OK). Flag virada para `true` junto com o lado do CRM.
const PERDA_MOTIVOS_DISPONIVEL = true;

// Chaves antigas (pré-renomeação) — só para LER uma configuração já salva por
// uma instalação anterior desta MESMA extensão, uma única vez, como
// fallback. Nunca escritas de novo a partir desta versão (handleSaveConfig
// sempre grava nas chaves novas). Nenhum dado é perdido na troca.
const STORAGE_KEY_URL_LEGADO = "crm_supabase_url";
const STORAGE_KEY_KEY_LEGADO = "crm_supabase_key";
const STORAGE_KEY_CRM_APP_URL_LEGADO = "crm_app_url";

// Projetos Supabase antigos/descontinuados (auditoria desta tarefa) — uma
// configuração salva ANTES da migração de projeto continua no
// chrome.storage.local indefinidamente (cada instalação guarda a sua,
// nada aqui é atualizado automaticamente por uma alteração no repositório).
// Sem esta checagem, a extensão continuaria falando silenciosamente com o
// projeto errado para sempre. Comparação por hostname, não substring solta.
const HOSTS_SUPABASE_PROIBIDOS = new Set([
  "fhsjmfpivwlvamuiwqqd.supabase.co",
  "kiokoitfuruyzlmshkza.supabase.co",
]);

function ehHostSupabaseProibido(url) {
  if (!url) return false;
  try {
    return HOSTS_SUPABASE_PROIBIDOS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

// "empresa_id" (FK para empresas.id) é a única forma de vincular empresa a um
// contato — NUNCA existiu uma coluna "empresa" de texto solto no schema (ver
// supabase/migrations/20260706225833_*.sql). O embed `empresas(id,nome)` traz
// o nome da empresa vinculada num único request, sem consulta extra — mesma
// ideia para `responsaveis(id,nome)`. Achado desta auditoria: uma versão
// anterior deste arquivo selecionava "empresa" (coluna inexistente), o que
// derrubava toda consulta/cadastro com "column contatos.empresa does not
// exist" — corrigido aqui.
// "area" adicionada nesta auditoria — coluna já existia no schema
// (contatos.area, ver supabase/migrations/20260706225833_*.sql), só nunca
// tinha sido selecionada/editável pela extensão (achado: função/área do
// contato não aparecia em lugar nenhum do painel).
// "senioridade", "fonte", "verificacoes_convite" e "verificacao_convite_em"
// entraram junto com o modelo comercial no painel: senioridade e origem do lead
// (PRM Minitab vs. prospeccao ativa) mudam a leitura do contato, e as duas
// colunas de verificacao decidem se a conexao esta em "nao aceitou" ou ja
// encerrada por falta de aceite. As colunas de verificacao existem desde a
// migration 20260715130000 (aplicada; ver schemaFlags.ts).
const CONTATOS_SELECT =
  "id,nome,cargo,area,senioridade,fonte,linkedin,linkedin_normalizado,empresa_id,status,prioridade,responsavel_id,proximo_followup,data_primeira_abordagem,verificacoes_convite,verificacao_convite_em,observacoes,empresas(id,nome),responsaveis(id,nome)";

// Teto de interacoes lidas por contato na jornada. Um contato com centenas de
// interacoes e patologico; truncar e sinalizar (`truncada`) e melhor do que
// baixar tudo dentro de um service worker.
const LIMITE_LINHAS_JORNADA = 200;

/**
 * Gravacao de `interacoes` pela extensao. `false` ate o insert real ser
 * exercido no CRM: hoje a tabela nao tem NENHUMA linha ligada a contato e nao
 * existe constraint de unicidade no banco — a idempotencia mora so na
 * aplicacao. Ver handleRegistrarInteracao.
 */
const EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL = false;

const TIMEOUT_MS = 10000;
const MAX_RETRIES = 2; // até 3 tentativas no total
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

// Teto de linhas nas buscas por ILIKE (níveis 2 e 4). Antes disto elas eram as
// únicas consultas do arquivo sem `limit` — `nome=ilike.*joao*` com o select
// completo podia trazer centenas de linhas para depois filtrar no cliente.
// O valor é deliberadamente generoso: as duas buscas filtram por
// `linkedin_normalizado=is.null` e por um token específico, então saturar 200
// linhas não deveria acontecer na prática. Se acontecer, `buscaSaturada()`
// registra o aviso em vez de degradar em silêncio (um match legítimo poderia
// ter ficado fora do corte) — a resolução final continua sendo feita por
// comparação exata no cliente, nunca pelo ILIKE.
const LIMITE_LINHAS_BUSCA_ILIKE = 200;

/** Avisa quando uma busca por ILIKE encheu o limite — sinal de que o conjunto
 * candidato foi truncado e um match legítimo pode ter ficado de fora. */
function buscaSaturada(linhas, contexto) {
  const saturada = Array.isArray(linhas) && linhas.length >= LIMITE_LINHAS_BUSCA_ILIKE;
  if (saturada) {
    logDiag(
      "BUSCA",
      `conjunto candidato truncado em ${LIMITE_LINHAS_BUSCA_ILIKE} linhas (${contexto}) — token pouco específico`,
    );
  }
  return saturada;
}

// ---------------------------------------------------------------------------
// Configuração (chrome.storage.local)
// ---------------------------------------------------------------------------
async function getConfig() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEY_URL,
    STORAGE_KEY_KEY,
    STORAGE_KEY_CRM_APP_URL,
    STORAGE_KEY_URL_LEGADO,
    STORAGE_KEY_KEY_LEGADO,
    STORAGE_KEY_CRM_APP_URL_LEGADO,
  ]);
  // Lê a chave nova; se nunca foi salva nesta instalação, usa o valor salvo
  // sob o nome ANTIGO (renomeação desta auditoria — ver comentário acima das
  // constantes) — nunca perde uma configuração já feita pelo usuário antes da
  // troca de nome. handleSaveConfig só grava mais no nome novo a partir daqui.
  const urlBruta = stored[STORAGE_KEY_URL] ?? stored[STORAGE_KEY_URL_LEGADO];
  const keyBruta = stored[STORAGE_KEY_KEY] ?? stored[STORAGE_KEY_KEY_LEGADO];
  const crmAppUrlBruta = stored[STORAGE_KEY_CRM_APP_URL] ?? stored[STORAGE_KEY_CRM_APP_URL_LEGADO];
  // Config salva apontando para um projeto Supabase antigo/proibido nunca é
  // usada — trata como se nada tivesse sido salvo (cai no default oficial).
  // Nunca usar projeto antigo é requisito de segurança desta auditoria.
  const urlProibida = ehHostSupabaseProibido(urlBruta);
  const urlSalva = urlProibida ? "" : urlBruta;
  // URL e chave são salvas SEMPRE em par (handleSaveConfig grava as duas
  // juntas). Se a URL salva foi rejeitada por ser de um projeto antigo, a
  // chave salva ao lado dela é do MESMO projeto antigo e também não serve:
  // mantê-la produzia a combinação "URL nova + chave velha", que o Supabase
  // responde com 401/403 — exatamente o "erro de permissão" genérico que o
  // painel mostrava, mandando investigar RLS quando a causa era config
  // obsoleta. Descartar a chave junto faz o par inteiro cair no default.
  const keySalva = urlProibida ? "" : keyBruta;
  return {
    url: (urlSalva || DEFAULT_CONFIG.supabaseUrl || "").trim(),
    key: (keySalva || DEFAULT_CONFIG.supabaseAnonKey || "").trim(),
    crmAppUrl: (crmAppUrlBruta || DEFAULT_CONFIG.crmUrl || "").trim(),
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
  return { ok: true, url: config.url, hasKey: Boolean(config.key), crmAppUrl: config.crmAppUrl };
}

async function handleSaveConfig(msg) {
  const url = (msg.url || "").trim();
  const key = (msg.key || "").trim();
  const crmAppUrl = (msg.crmAppUrl || "").trim();
  if (!url) return { ok: false, code: "INVALID_PAYLOAD", message: "Informe a URL do Supabase." };
  if (!key) return { ok: false, code: "INVALID_PAYLOAD", message: "Informe a chave do Supabase." };
  if (ehHostSupabaseProibido(url)) {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
      message: "Este projeto Supabase foi descontinuado. Use o projeto oficial atual.",
    };
  }
  if (pareceChaveSensivel(key)) {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
      message:
        "Esta chave parece ser service_role/secret. Use a chave publicável/anon com RLS configurado.",
    };
  }
  await chrome.storage.local.set({
    [STORAGE_KEY_URL]: url,
    [STORAGE_KEY_KEY]: key,
    [STORAGE_KEY_CRM_APP_URL]: crmAppUrl,
  });
  return { ok: true, message: "Configuração salva." };
}

/** Restaura a configuração oficial — limpa qualquer override salvo, voltando
 * a usar DEFAULT_CONFIG (mesmo efeito de uma instalação nova). Não afeta os
 * logs locais (STORAGE_KEY_LOGS). */
async function handleResetConfig() {
  // Remove também as chaves LEGADO — sem isso, getConfig() voltaria a usar um
  // override antigo salvo antes da renomeação, e "Restaurar configuração
  // oficial" pareceria não fazer nada.
  await chrome.storage.local.remove([
    STORAGE_KEY_URL,
    STORAGE_KEY_KEY,
    STORAGE_KEY_CRM_APP_URL,
    STORAGE_KEY_URL_LEGADO,
    STORAGE_KEY_KEY_LEGADO,
    STORAGE_KEY_CRM_APP_URL_LEGADO,
  ]);
  return { ok: true, message: "Configuração oficial restaurada." };
}

/** Testa a conexão com o Supabase configurado agora (efetivo, com fallback
 * de DEFAULT_CONFIG já aplicado por getConfig/supabaseRequest) — uma
 * consulta mínima e somente leitura, sem side-effect. */
async function handleTestConnection() {
  const resp = await supabaseRequest("empresas?select=id&limit=1");
  if (!resp.ok) return resp;
  return { ok: true, message: "Conexão com o Supabase funcionando normalmente." };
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

// Teto do respeito ao Retry-After: acima disso não vale a pena segurar a
// requisição (o usuário está esperando uma resposta no painel) — melhor
// devolver o 429 e deixar a camada de cima tratar como rate limit.
const RETRY_AFTER_MAX_MS = 30_000;

// Lê o header Retry-After, que o servidor usa para dizer QUANDO tentar de novo.
// Aceita as duas formas do HTTP: segundos ("120") ou data absoluta
// ("Wed, 29 Jul 2026 13:00:00 GMT"). Retorna null quando ausente/inválido.
function retryAfterMs(resp) {
  const bruto =
    resp && resp.headers && typeof resp.headers.get === "function"
      ? resp.headers.get("Retry-After")
      : null;
  if (!bruto) return null;

  const texto = String(bruto).trim();

  // Forma 1: delta em segundos.
  if (/^\d+$/.test(texto)) {
    const ms = Number(texto) * 1000;
    return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, RETRY_AFTER_MAX_MS) : null;
  }

  // Forma 2: data HTTP absoluta.
  const quando = Date.parse(texto);
  if (!Number.isNaN(quando)) {
    const ms = quando - Date.now();
    return ms > 0 ? Math.min(ms, RETRY_AFTER_MAX_MS) : 0;
  }

  return null;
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
        // Quando o servidor diz explicitamente quando voltar (429/503 costumam
        // dizer), obedecer — o backoff cego de 500/1000/2000ms reincidia dentro
        // da janela de rate limit e só agravava o bloqueio.
        const pedido = retryAfterMs(resp);
        await esperar(pedido === null ? backoffMs(tentativa) : pedido);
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
// Autenticação (Supabase Auth via GoTrue REST) — a extensão usa a MESMA conta
// de e-mail/senha do CRM web (nenhum usuário técnico, nenhuma policy anônima
// separada). Sem SDK: chamadas diretas a /auth/v1/*, mesmo padrão de
// supabaseRequest para dados. Sessão persistida em chrome.storage.local —
// access_token/refresh_token/expires_at/email, NUNCA a senha. Toda operação
// de dados (supabaseRequest) passa a exigir sessão válida: sem sessão, nem
// tenta a chamada — nunca há fallback anônimo (achado crítico da auditoria
// de segurança: antes, apikey e Authorization usavam a mesma chave anon,
// dando à extensão o mesmo acesso irrestrito de qualquer visitante).
// ---------------------------------------------------------------------------
const STORAGE_KEY_AUTH_SESSION = "mineops_crm_auth_session";
const TOKEN_REFRESH_MARGIN_S = 60; // renova um pouco antes de expirar de verdade

async function getSession() {
  const stored = await chrome.storage.local.get([STORAGE_KEY_AUTH_SESSION]);
  const session = stored[STORAGE_KEY_AUTH_SESSION];
  if (!session || typeof session !== "object") return null;
  if (!session.access_token || !session.refresh_token || !session.expires_at) return null;
  return session;
}

async function saveSession(session) {
  await chrome.storage.local.set({ [STORAGE_KEY_AUTH_SESSION]: session });
}

/** Limpa a sessão E os caches compartilhados (empresas/responsáveis) — dado
 * comercial em cache não deve sobreviver a uma troca de usuário na mesma
 * instalação (mesma correção já aplicada no CRM web para o React Query). */
async function clearSessionAndCache() {
  await chrome.storage.local.remove([
    STORAGE_KEY_AUTH_SESSION,
    STORAGE_KEY_CACHE_EMPRESAS,
    STORAGE_KEY_CACHE_RESPONSAVEIS,
  ]);
}

function sessionFromAuthPayload(payload) {
  const expiresIn = Number(payload.expires_in) || 3600;
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    email: payload.user?.email || null,
  };
}

/** POST em /auth/v1/token — nunca loga e-mail, senha ou o corpo da resposta
 * (pode ecoar credenciais inválidas). */
async function authRequest(grantType, body) {
  const config = await getConfig();
  if (!config.url || !config.key) {
    return {
      ok: false,
      code: "SUPABASE_NOT_CONFIGURED",
      message: "Supabase não configurado. Abra as opções da extensão.",
    };
  }
  const url = `${config.url.replace(/\/+$/, "")}/auth/v1/token?grant_type=${grantType}`;
  let resp;
  try {
    resp = await fetchComRetry(url, {
      method: "POST",
      headers: { apikey: config.key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (err && err.message === "TIMEOUT") {
      return { ok: false, code: "TIMEOUT", message: "Tempo esgotado ao falar com o Supabase." };
    }
    return { ok: false, code: "NETWORK_ERROR", message: "Falha de conexão com o Supabase." };
  }
  let payload = null;
  try {
    payload = await resp.json();
  } catch {
    payload = null;
  }
  if (!resp.ok) {
    return {
      ok: false,
      code: resp.status === 400 ? "AUTH_INVALID_CREDENTIALS" : "AUTH_ERROR",
      message: payload?.error_description || payload?.msg || "Falha ao autenticar.",
    };
  }
  return { ok: true, payload };
}

async function handleAuthSignIn(msg) {
  const email = (msg.email || "").trim();
  const password = msg.password || "";
  if (!email || !password) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Informe e-mail e senha." };
  }
  const resp = await authRequest("password", { email, password });
  if (!resp.ok) return resp;
  const session = sessionFromAuthPayload(resp.payload);
  if (!session.access_token || !session.refresh_token) {
    return { ok: false, code: "AUTH_ERROR", message: "Resposta de autenticação inválida." };
  }
  await saveSession(session);
  return { ok: true, email: session.email };
}

async function handleAuthSignOut() {
  const session = await getSession();
  // Local primeiro: o usuário já fica deslogado do ponto de vista da
  // extensão mesmo que a revogação remota (best-effort, abaixo) falhe.
  await clearSessionAndCache();
  if (session?.access_token) {
    try {
      const config = await getConfig();
      await fetchComRetry(`${config.url.replace(/\/+$/, "")}/auth/v1/logout`, {
        method: "POST",
        headers: { apikey: config.key, Authorization: `Bearer ${session.access_token}` },
      });
    } catch {
      // best-effort — revogação remota não bloqueia o logout local
    }
  }
  return { ok: true };
}

async function handleAuthGetStatus() {
  const session = await getSession();
  if (!session) return { ok: true, authenticated: false };
  return { ok: true, authenticated: true, email: session.email };
}

// Concorrência: 2 chamadas simultâneas com o token perto de expirar não devem
// disparar 2 refreshes ao mesmo tempo (o 2º refresh_token já teria sido
// invalidado pelo 1º) — mesmo espírito do guard de corrida já usado em
// handleCreateContact para slugs concorrentes, aqui para a renovação de sessão.
let refreshEmAndamento = null;

async function renovarSessao(session) {
  if (refreshEmAndamento) return refreshEmAndamento;
  refreshEmAndamento = (async () => {
    const resp = await authRequest("refresh_token", { refresh_token: session.refresh_token });
    if (!resp.ok) {
      await clearSessionAndCache();
      return null;
    }
    const novaSessao = sessionFromAuthPayload(resp.payload);
    if (!novaSessao.access_token || !novaSessao.refresh_token) {
      await clearSessionAndCache();
      return null;
    }
    await saveSession(novaSessao);
    return novaSessao;
  })();
  try {
    return await refreshEmAndamento;
  } finally {
    refreshEmAndamento = null;
  }
}

/** Devolve um access_token válido (renovando se necessário), ou `null` se não
 * houver sessão / a renovação falhar — NUNCA um fallback anônimo. */
async function getValidAccessToken() {
  const session = await getSession();
  if (!session) return null;
  const agora = Math.floor(Date.now() / 1000);
  if (session.expires_at - agora > TOKEN_REFRESH_MARGIN_S) return session.access_token;
  const renovada = await renovarSessao(session);
  return renovada ? renovada.access_token : null;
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

  const accessToken = await getValidAccessToken();
  if (!accessToken) {
    return {
      ok: false,
      code: "AUTH_REQUIRED",
      message:
        "Faça login na extensão para continuar (clique com o botão direito no ícone da extensão > Opções).",
    };
  }

  const url = `${config.url.replace(/\/+$/, "")}/rest/v1/${path}`;
  const headers = {
    apikey: config.key,
    Authorization: `Bearer ${accessToken}`,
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

  // 401 NEM SEMPRE significa "sessão inválida". Achado da validação em Chrome
  // real (2026-08-06): o PostgREST devolve 401 por motivos diferentes, e a
  // versão anterior deste bloco apagava a sessão em TODOS eles.
  //
  // Efeito prático do bug: uma única requisição malformada, um endpoint que
  // exige chave secreta, ou uma tabela sem policy derrubava a sessão inteira —
  // o operador era deslogado no meio do trabalho e mandado refazer login por um
  // erro que não tinha nada a ver com o login dele. Reproduzido ao vivo: uma
  // chamada ao root do PostgREST respondeu
  // `{"message":"Secret API key required"}` e todas as consultas seguintes
  // viraram AUTH_REQUIRED até refazer o login.
  //
  // Os dois casos são distinguíveis pelo corpo (verificado contra o Supabase
  // real deste projeto):
  //   sessão inválida  -> {"code":"PGRST301","message":"JWT cryptographic operation failed"}
  //   outro motivo     -> {"message":"Secret API key required","hint":"..."}  (sem code PGRST3xx)
  //
  // Só o primeiro caso justifica limpar a sessão. A família PGRST3xx é a de
  // autenticação/JWT do PostgREST; qualquer outro 401 é problema DAQUELA
  // requisição, não da sessão.
  if (resp.status === 401) {
    const codigoPostgrest = String(corpoErro?.code || "");
    const mensagem401 = String(corpoErro?.message || "");
    const ehProblemaDeSessao = /^PGRST3/.test(codigoPostgrest) || /\bJWT\b/i.test(mensagem401);

    if (ehProblemaDeSessao) {
      await clearSessionAndCache();
      return {
        ok: false,
        code: "AUTH_REQUIRED",
        message:
          "Sessão expirada — faça login na extensão de novo (clique com o botão direito no ícone da extensão > Opções).",
      };
    }

    // Sessão PRESERVADA de propósito: mandar refazer login aqui seria mentir
    // sobre a causa e custaria o trabalho em andamento.
    logDiag("SUPABASE", "401 que NÃO é de sessão — sessão preservada", mensagem401);
    return {
      ok: false,
      code: "SUPABASE_UNAUTHORIZED",
      message:
        mensagem401 ||
        "O Supabase recusou esta requisição (permissão ou chave), mas sua sessão continua válida.",
    };
  }
  const mensagemSupabase =
    corpoErro?.message || corpoErro?.error_description || corpoErro?.error || null;

  // 404 é um código PRÓPRIO (SUPABASE_NOT_FOUND) — nunca o mesmo código de
  // "extensão sem URL configurada" (SUPABASE_NOT_CONFIGURED, retornado antes
  // desta função nem chamar fetch). Achado desta auditoria: os dois já
  // dividiam o mesmo código, e content.js trata SUPABASE_NOT_CONFIGURED como
  // erro de permissão ("Verifique RLS/chave") — um 404 real (projeto/URL
  // errado, tabela ausente neste projeto) mostraria essa mensagem enganosa em
  // vez de apontar para a causa certa.
  // 401 nunca chega aqui (return antecipado acima) — código removido do mapa
  // para não ficar morto/enganoso.
  const codeMap = {
    403: "SUPABASE_FORBIDDEN_RLS",
    404: "SUPABASE_NOT_FOUND",
    409: "SUPABASE_CONFLICT",
    429: "SUPABASE_RATE_LIMIT",
  };
  const code = codeMap[resp.status] || "SUPABASE_SERVER_ERROR";
  const mensagemPadrao =
    resp.status === 404
      ? "Recurso não encontrado no Supabase (404) — confirme se a URL do projeto configurada está correta."
      : `Erro HTTP ${resp.status} ao falar com o Supabase.`;
  return {
    ok: false,
    code,
    status: resp.status,
    message: mensagemSupabase || mensagemPadrao,
  };
}

// ---------------------------------------------------------------------------
// Operações de negócio sobre "contatos"
// ---------------------------------------------------------------------------
/**
 * `contatos.linkedin_normalizado` NÃO tem índice único (ver
 * supabase/migrations/20260710150000_contatos_linkedin_normalizado.sql) — já
 * existe pelo menos 1 colisão real confirmada no dataset atual (dois
 * contatos diferentes normalizando para o mesmo slug). Escolher `linhas[0]`
 * silenciosamente arriscaria exibir/atualizar o contato ERRADO. Quando há
 * mais de uma linha, sinaliza duplicidade em vez de decidir sozinho — quem
 * chama decide o que fazer (nunca aplica update automático nesse caso).
 */
async function buscarContatoPorLinkedin(slugLinkedin) {
  const path = `contatos?linkedin_normalizado=eq.${encodeURIComponent(slugLinkedin)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
  const resp = await supabaseRequest(path);
  if (!resp.ok) return resp;
  const linhas = Array.isArray(resp.data) ? resp.data : [];
  if (linhas.length > 1) {
    return { ok: true, found: true, duplicate: true, contacts: linhas, contact: null };
  }
  return { ok: true, found: linhas.length > 0, duplicate: false, contact: linhas[0] || null };
}

/**
 * NÍVEL 2 de busca (docs/claude/extensao-linkedin.md): quando
 * linkedin_normalizado está vazio para este slug — contato antigo importado
 * antes do backfill, ou cadastrado/editado manualmente antes desta coluna
 * existir — a busca acima nunca encontra o contato mesmo com o LinkedIn
 * correto gravado em `linkedin` (URL original). Normaliza e compara
 * exatamente esse campo, sem depender de backfill manual para o
 * funcionamento básico (scripts/backfill-linkedin-normalizado.ts continua
 * existindo só por desempenho). Filtra no servidor por um ILIKE barato
 * (nunca baixa a tabela inteira) e só então normaliza e compara EXATAMENTE no
 * cliente — um ILIKE sozinho aceitaria falsamente um slug que é apenas
 * substring de outro.
 *
 * CAUSA RAIZ do caso real desta tarefa: a versão anterior construía o ILIKE
 * a partir do slug inteiro já DECODIFICADO (ex.: "adilson-júnior-..."). ILIKE
 * compara BYTES/texto, nunca decodifica — quando o valor gravado em
 * `linkedin` ainda tem o acento percent-encoded como texto literal (ex.:
 * "adilson-j%c3%banior-..."), essas duas representações da MESMA URL nunca
 * batem textualmente, e o nível 2 nunca encontrava o contato. Corrigido
 * usando o maior trecho puramente ASCII do slug como âncora
 * (extrairAncoraAsciiSlug) — percent-encoding NUNCA altera caracteres ASCII,
 * só os não-ASCII, então essa âncora aparece literalmente igual nas duas
 * formas (decodificada ou ainda codificada) do valor armazenado. A
 * comparação exata (linha abaixo, extrairSlugLinkedin) continua sendo a
 * única fonte de verdade — a âncora só reduz o conjunto candidato buscado.
 */
async function buscarContatoPorLinkedinBruto(slug) {
  const ancora = extrairAncoraAsciiSlug(slug) || slug;
  const path = `contatos?linkedin_normalizado=is.null&linkedin=ilike.*${encodeURIComponent(ancora)}*&select=${encodeURIComponent(CONTATOS_SELECT)}&limit=${LIMITE_LINHAS_BUSCA_ILIKE}`;
  const resp = await supabaseRequest(path);
  if (!resp.ok) return resp;
  const linhas = Array.isArray(resp.data) ? resp.data : [];
  const saturada = buscaSaturada(linhas, `nível 2, âncora "${ancora}"`);
  const candidatos = linhas.filter((c) => extrairSlugLinkedin(c.linkedin) === slug);
  if (candidatos.length > 1) {
    return {
      ok: true,
      found: true,
      duplicate: true,
      contacts: candidatos,
      contact: null,
      saturada,
    };
  }
  return {
    ok: true,
    found: candidatos.length > 0,
    duplicate: false,
    contact: candidatos[0] || null,
    saturada,
  };
}

/**
 * Correção automática segura (Seção 10/12 do pedido) — só chamada depois do
 * NÍVEL 2 confirmar exatamente 1 candidato sem `linkedin_normalizado`
 * preenchido cujo `linkedin` bruto já normaliza para o slug atual. Nesse
 * ponto é seguro preencher `linkedin_normalizado` (o nível 1, já rodado
 * antes, confirmou que NENHUM outro contato tem esse slug — nunca cria
 * colisão) e, se o `linkedin` salvo não estiver já na forma canônica
 * (ex.: ainda com o acento percent-encoded como texto literal — causa raiz
 * do caso real desta tarefa), corrigir também `linkedin` para a URL
 * canônica. NUNCA mexe em nenhum outro campo. Nunca exige confirmação do
 * usuário (diferente de SYNC_LINKEDIN_AND_OPEN, que continua existindo para
 * o caso manual da Seção 13/18). Falha na gravação nunca vira "não
 * encontrado" — o contato já foi localizado; a correção é best-effort.
 */
async function autoCorrigirLinkedinSeSeguro(contato, slug, urlCanonica) {
  const patch = { linkedin_normalizado: slug };
  if (contato.linkedin !== urlCanonica) patch.linkedin = urlCanonica;

  const path = `contatos?id=eq.${encodeURIComponent(contato.id)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
  const patchResp = await supabaseRequest(path, { method: "PATCH", body: patch });
  if (!patchResp.ok) {
    logDiag("SYNC", "auto-correção de linkedin_normalizado falhou (best-effort, contato continua 'encontrado')", contato.id, patchResp.code);
    await logExtensionEvent({
      action: "AUTO_CORRECAO_LINKEDIN",
      linkedin_normalizado: slug,
      result: "error",
      code: patchResp.code,
    });
    return contato;
  }
  const confirmado = Array.isArray(patchResp.data) ? patchResp.data[0] : null;
  await logExtensionEvent({
    action: "AUTO_CORRECAO_LINKEDIN",
    linkedin_normalizado: slug,
    result: "updated",
    code: "LINKEDIN_AUTO_CORRIGIDO",
  });
  return confirmado || contato;
}

/** Níveis 1+2 combinados, sem o resultado tipado — usado pela checagem
 * anti-duplicata da criação (handleCreateContactPayload), que só precisa
 * saber se já existe um contato com este LinkedIn, não qual critério achou. */
async function buscarContatoPorLinkedinComFallback(slug) {
  const porNormalizado = await buscarContatoPorLinkedin(slug);
  if (!porNormalizado.ok) return porNormalizado;
  if (porNormalizado.found || porNormalizado.duplicate) return porNormalizado;
  return buscarContatoPorLinkedinBruto(slug);
}

/**
 * NÍVEL 3 de busca: nome + empresa, exigindo os dois sinais (nunca busca só
 * por nome — ver buscarContatosPorNomeSomente para o nível 4, mais fraco).
 * Só entre contatos sem linkedin_normalizado (quem já tem, já foi encontrado
 * nos níveis 1/2). `empresaId` (mais preciso, quando o usuário já escolheu
 * uma empresa existente no painel) tem prioridade sobre `empresaTexto` (texto
 * extraído do cabeçalho do perfil).
 */
async function buscarContatosPorNomeEmpresa(nome, { empresaId, empresaTexto } = {}) {
  const nomeChave = normalizeNomeChaveExt(nome);
  if (!nomeChave) return { ok: true, matches: [] };

  const selectBase = "id,nome,cargo,empresa_id,linkedin,status";
  let path;
  if (empresaId) {
    path = `contatos?select=${encodeURIComponent(selectBase)}&linkedin_normalizado=is.null&empresa_id=eq.${encodeURIComponent(empresaId)}`;
  } else {
    const empresaChave = normalizeEmpresaChaveExt(empresaTexto);
    if (!empresaChave) return { ok: true, matches: [] };
    const select = `${selectBase},empresas!inner(id,nome)`;
    path = `contatos?select=${encodeURIComponent(select)}&linkedin_normalizado=is.null&empresas.nome_normalizado=eq.${encodeURIComponent(empresaChave)}`;
  }

  const resp = await supabaseRequest(path);
  if (!resp.ok) return resp;
  const linhas = Array.isArray(resp.data) ? resp.data : [];
  const matches = linhas.filter((c) => normalizeNomeChaveExt(c.nome) === nomeChave);
  return { ok: true, matches };
}

/**
 * NÍVEL 4 de busca: nome compatível, mas sem empresa (ausente ou ambígua) —
 * o sinal mais fraco. Nunca produz um match confirmado (o chamador só usa
 * isto para "possible_match"/"ambiguous", nunca "found"): busca por um ILIKE
 * barato do primeiro token do nome (nunca baixa a tabela inteira) e só então
 * compara exatamente no cliente. Só entre contatos sem linkedin_normalizado.
 */
async function buscarContatosPorNomeSomente(nome) {
  const nomeChave = normalizeNomeChaveExt(nome);
  if (!nomeChave) return { ok: true, matches: [] };
  const primeiroToken = nomeChave.split(" ").find((p) => p.length >= 3);
  if (!primeiroToken) return { ok: true, matches: [] };

  const selectBase = "id,nome,cargo,empresa_id,linkedin,status,empresas(id,nome)";
  const path = `contatos?select=${encodeURIComponent(selectBase)}&linkedin_normalizado=is.null&nome=ilike.*${encodeURIComponent(primeiroToken)}*&limit=${LIMITE_LINHAS_BUSCA_ILIKE}`;
  const resp = await supabaseRequest(path);
  if (!resp.ok) return resp;
  const linhas = Array.isArray(resp.data) ? resp.data : [];
  const saturada = buscaSaturada(linhas, `nível 4, token "${primeiroToken}"`);
  const matches = linhas.filter((c) => normalizeNomeChaveExt(c.nome) === nomeChave);
  return { ok: true, matches, saturada };
}

function agoraISO() {
  return new Date().toISOString();
}

/** Monta o resultado tipado (Seção 5 do pedido) — sempre com critério,
 * confiança, conflitos e horário da verificação, além do contato/candidatos. */
function montarResultadoTipado({ status, contact = null, candidates, confianca, conflitos = [] }) {
  return {
    ok: true,
    status,
    contact,
    ...(candidates ? { candidates } : {}),
    criterio: status,
    confianca,
    conflitos,
    verificadoEm: agoraISO(),
  };
}

/**
 * Linha do Supabase -> candidato do resolvedor. `empresas` vem do embed quando
 * o select o inclui; sem ele, empresaNome fica null e a empresa simplesmente
 * não vira sinal (nunca vira conflito falso).
 */
function candidatoParaResolvedor(linha) {
  return {
    id: linha.id,
    nome: linha.nome,
    linkedin: linha.linkedin || null,
    linkedin_normalizado: linha.linkedin_normalizado || null,
    email: linha.email || null,
    telefone: linha.telefone || null,
    cargo: linha.cargo || null,
    empresa_id: linha.empresa_id || null,
    empresaNome: linha.empresas ? linha.empresas.nome : null,
  };
}

/**
 * DECISÃO ÚNICA — todo caminho que antes escolhia um contato à mão passa por
 * aqui. As consultas continuam sendo responsabilidade da extensão (só ela sabe
 * quais níveis rodar); QUEM é o contato é decisão do resolvedor compartilhado
 * com o CRM (resolverContatoRobustoExt, espelho de resolverContato.ts).
 *
 * `statusConfirmado` é só o rótulo do critério que ACHOU os candidatos
 * (exact_linkedin, linkedin_original_match, exact_name_and_company) — serve ao
 * painel e ao log, nunca à decisão. `rotuloAmbiguidade` idem: identifica QUAL
 * nível ficou ambíguo (LINKEDIN_DUPLICADO, NOME_EMPRESA_AMBIGUO, NOME_AMBIGUO),
 * códigos que o painel e os logs já consomem.
 */
function decidirComResolvedor(perfil, linhas, statusConfirmado, rotuloAmbiguidade) {
  const decisao = resolverContatoRobustoExt(perfil, linhas.map(candidatoParaResolvedor));
  const porId = new Map(linhas.map((l) => [l.id, l]));
  const conflitosTopo = decisao.candidatos.length ? decisao.candidatos[0].conflitos : [];

  if (rcVinculoAutomaticoPermitido(decisao)) {
    const escolhidoId = decisao.contatoId || decisao.candidatos[0].contatoId;
    return montarResultadoTipado({
      status: statusConfirmado,
      contact: porId.get(escolhidoId) || null,
      confianca: "alta",
      // Conflito não bloqueou (troca de empresa, e-mail novo), mas o operador
      // precisa vê-lo: some da decisão, nunca da tela.
      conflitos: conflitosTopo,
    });
  }

  if (decisao.confianca === "nao_encontrado") {
    return montarResultadoTipado({ status: "not_found", confianca: "baixa" });
  }

  // Um único candidato plausível: mostra qual é, mas exige revisão humana.
  if (decisao.candidatos.length === 1) {
    return montarResultadoTipado({
      status: "possible_match",
      contact: porId.get(decisao.candidatos[0].contatoId) || null,
      confianca: decisao.confianca === "provavel" ? "media" : "baixa",
      conflitos: conflitosTopo,
    });
  }

  return montarResultadoTipado({
    status: "ambiguous",
    candidates: decisao.candidatos.map((c) => porId.get(c.contatoId)).filter(Boolean),
    confianca: "baixa",
    conflitos: [rotuloAmbiguidade || "MULTIPLOS_CANDIDATOS"],
  });
}

async function registrarResultado(resultado, slug) {
  await logExtensionEvent({
    action: "GET_CONTACT_BY_LINKEDIN",
    linkedin_normalizado: slug,
    result: resultado.ok ? resultado.status : "error",
    code: resultado.ok ? `RESULT_${resultado.status.toUpperCase()}` : resultado.code,
  });
  return resultado;
}

/**
 * Busca em 4 níveis (Seção 4 do pedido) — nunca converte erro de rede/
 * permissão em "not_found" (retorna {ok:false} intacto, sem passar pelos
 * níveis seguintes). Cada nível só roda se o anterior não encontrou nada;
 * o primeiro nível que encontrar (ou que ficar ambíguo) decide o resultado.
 */
async function handleGetContact(msg) {
  const normalized = normalizeLinkedinUrl(msg.linkedinUrl);
  if (!normalized) {
    return {
      ok: false,
      code: "PROFILE_INVALID",
      message: "Esta página não é um perfil de pessoa do LinkedIn.",
    };
  }
  // contatos.linkedin_normalizado guarda só o slug (ex.: "joao-silva"), não a
  // URL completa — ver extrairSlugLinkedin em linkedin-utils.js.
  const slug = extrairSlugLinkedin(normalized);
  // somenteSlug (identificação automática, sem DOM — content.js dispara isto
  // em toda troca de perfil, antes de qualquer extração de página): força
  // nome/empresa nulos para nunca alcançar os Níveis 3/4, que exigem dado
  // extraído do DOM. Os Níveis 1/2 (linkedin_normalizado / linkedin bruto)
  // já resolvem só com o slug da URL — nenhuma extração é necessária para
  // reconhecer um contato que já tem LinkedIn vinculado.
  const somenteSlug = Boolean(msg.somenteSlug);
  const nome = !somenteSlug && typeof msg.nome === "string" && msg.nome.trim() ? msg.nome.trim() : null;
  const empresa = !somenteSlug && typeof msg.empresa === "string" && msg.empresa.trim() ? msg.empresa.trim() : null;
  const cargo = !somenteSlug && typeof msg.cargo === "string" && msg.cargo.trim() ? msg.cargo.trim() : null;
  // Empresa ESCOLHIDA pelo usuário no seletor do painel (não confundir com
  // `empresa`, o texto extraído do DOM) — quando presente, participa do
  // Nível 3 com prioridade sobre o texto do DOM (buscarContatosPorNomeEmpresa
  // já prefere empresaId a empresaTexto). Nunca em somenteSlug: a checagem
  // automática por troca de perfil não tem seleção manual nenhuma ainda.
  const empresaId =
    !somenteSlug && typeof msg.empresaId === "string" && msg.empresaId.trim() ? msg.empresaId.trim() : null;

  // O que foi OBSERVADO na pagina. E o mesmo objeto em todos os niveis: o
  // resolvedor precisa ver o perfil inteiro para pesar evidencia contra
  // conflito, nunca so o sinal que aquele nivel usou para buscar.
  const perfilObservado = { linkedin: normalized, nome, empresaNome: empresa, cargo };

  // NÍVEL 1 — linkedin_normalizado = slug atual.
  const porNormalizado = await buscarContatoPorLinkedin(slug);
  if (!porNormalizado.ok) return porNormalizado;
  if (porNormalizado.found && !porNormalizado.duplicate) {
    return registrarResultado(
      decidirComResolvedor(perfilObservado, [porNormalizado.contact], "exact_linkedin", "LINKEDIN_DUPLICADO"),
      slug,
    );
  }
  if (porNormalizado.duplicate) {
    // Colisao real de slug (a coluna nao tem indice unico). Antes, so nome
    // EXATAMENTE igual desempatava; agora e-mail, telefone, empresa e
    // similaridade tambem entram, e o empate continua virando "ambiguous".
    return registrarResultado(
      decidirComResolvedor(perfilObservado, porNormalizado.contacts, "linkedin_and_name", "LINKEDIN_DUPLICADO"),
      slug,
    );
  }

  // NÍVEL 2 — campo linkedin original (linkedin_normalizado vazio).
  const porBruto = await buscarContatoPorLinkedinBruto(slug);
  if (!porBruto.ok) return porBruto;
  if (porBruto.found && !porBruto.duplicate) {
    // Correção automática e segura (Seção 10/12) — o nível 1 já confirmou
    // que nenhum outro contato tem este slug, então é seguro preencher
    // linkedin_normalizado (e corrigir `linkedin` para a forma canônica, se
    // necessário) sem exigir clique manual em "Sincronizar LinkedIn".
    const decisao = decidirComResolvedor(
      perfilObservado,
      [porBruto.contact],
      "linkedin_original_match",
      "LINKEDIN_DUPLICADO",
    );
    // A correcao automatica so acontece quando o resolvedor CONFIRMOU o
    // vinculo. Gravar linkedin_normalizado num contato que o resolvedor
    // considera duvidoso carimbaria o slug na pessoa errada — e a partir dai o
    // nivel 1 "encontraria" esse contato errado para sempre.
    if (decisao.status === "linkedin_original_match") {
      decisao.contact = await autoCorrigirLinkedinSeSeguro(porBruto.contact, slug, normalized);
    }
    return registrarResultado(decisao, slug);
  }
  if (porBruto.duplicate) {
    return registrarResultado(
      decidirComResolvedor(perfilObservado, porBruto.contacts, "linkedin_and_name", "LINKEDIN_DUPLICADO"),
      slug,
    );
  }

  // NÍVEL 3 — nome + empresa (exige os dois; nunca confirma só por nome).
  // "Empresa" aqui é `empresaId` (seleção explícita do usuário no painel,
  // prioridade) OU `empresa` (texto extraído do DOM) — qualquer um dos dois
  // basta para satisfazer a exigência de "empresa" deste nível; nunca precisa
  // dos dois ao mesmo tempo.
  if (nome && (empresaId || empresa)) {
    const porNomeEmpresa = await buscarContatosPorNomeEmpresa(nome, { empresaId, empresaTexto: empresa });
    if (!porNomeEmpresa.ok) return porNomeEmpresa;
    if (porNomeEmpresa.matches.length > 0) {
      // Nome+empresa nunca alcanca vinculo automatico no resolvedor (score
      // 0.8, abaixo do limiar, e sem nenhuma evidencia de LinkedIn). Com um
      // unico candidato o resultado volta a ser exact_name_and_company, que e
      // a fase em que o painel ja exige confirmacao humana antes de agir —
      // rebaixar para possible_match trocaria a tela do operador sem motivo.
      const decisao = decidirComResolvedor(
        perfilObservado,
        porNomeEmpresa.matches,
        "exact_name_and_company",
        "NOME_EMPRESA_AMBIGUO",
      );
      if (decisao.status === "possible_match" && porNomeEmpresa.matches.length === 1) {
        decisao.status = "exact_name_and_company";
        decisao.criterio = "exact_name_and_company";
      }
      if (decisao.status !== "not_found") return registrarResultado(decisao, slug);
    }
  }

  // NÍVEL 4 — nome compatível, empresa ausente/ambígua: possível
  // correspondência, nunca confirma sozinho.
  if (nome) {
    const porNomeSomente = await buscarContatosPorNomeSomente(nome);
    if (!porNomeSomente.ok) return porNomeSomente;
    if (porNomeSomente.matches.length > 0) {
      // Nivel mais fraco: nome sem empresa. Nunca confirma sozinho — sem
      // evidencia de LinkedIn o resolvedor no maximo devolve possible_match.
      const decisao = decidirComResolvedor(perfilObservado, porNomeSomente.matches, "possible_match", "NOME_AMBIGUO");
      if (decisao.status !== "not_found") return registrarResultado(decisao, slug);
    }
  }

  return registrarResultado(montarResultadoTipado({ status: "not_found", confianca: "baixa" }), slug);
}

/**
 * COALESCÊNCIA de requisições em voo, por chave de cache.
 *
 * Com N abas de perfil abertas, o TTL expira para todas ao mesmo tempo e as N
 * disparavam a MESMA consulta simultaneamente (o cache só era gravado no fim,
 * então nenhuma via o trabalho da outra). Aqui a primeira cria a promessa e as
 * demais aguardam a mesma — uma consulta, N respostas.
 *
 * Vive só em memória: se o service worker for encerrado, o mapa se perde e a
 * próxima chamada simplesmente busca de novo. Nunca é fonte de verdade.
 */
const buscasEmVoo = new Map();

/**
 * Busca uma lista com cache compartilhado entre abas em chrome.storage.local.
 *
 *  - cache FRESCO (dentro do TTL): devolve o cache, sem rede;
 *  - cache EXPIRADO: busca e devolve o dado ATUAL — nunca entrega um valor que
 *    já se sabe vencido a quem está esperando por ele;
 *  - `forcar`: ignora o TTL e busca agora. Usado ao ABRIR um seletor, o momento
 *    em que ver uma lista velha é inaceitável (antes, empresa criada no CRM web
 *    só aparecia depois de até 90s, e abrir o seletor não forçava nada).
 *
 * Em toda busca real, o resultado é comparado com o que havia em cache e, se
 * mudou, as abas são avisadas (`LISTAS_ATUALIZADAS`) — é isso que atualiza um
 * painel JÁ ABERTO sem recarregar a página. O "revalidate" do
 * stale-while-revalidate vive aqui, no aviso; o "stale" nunca é servido como
 * resposta.
 */
async function buscarListaComCache(storageKey, path, opcoes = {}) {
  const { forcar = false } = opcoes;
  const stored = await chrome.storage.local.get([storageKey]);
  const cache = stored[storageKey];
  const fresco = cache && Date.now() - cache.at < CACHE_LISTAS_TTL_MS;

  if (!forcar && fresco) return { ok: true, data: cache.data, doCache: true };

  const resp = await buscarListaCoalescida(storageKey, path);
  const mudou =
    resp.ok && cache && JSON.stringify(cache.data ?? null) !== JSON.stringify(resp.data ?? null);
  if (mudou) {
    // Best-effort: o aviso nunca pode atrasar nem derrubar esta resposta.
    avisarAbas({ type: "LISTAS_ATUALIZADAS", chave: storageKey }).catch(() => {});
  }
  return resp;
}

/** Uma única busca por chave, mesmo com N chamadas concorrentes. */
async function buscarListaCoalescida(storageKey, path) {
  const emVoo = buscasEmVoo.get(storageKey);
  if (emVoo) return await emVoo;

  const promessa = (async () => {
    const resp = await supabaseRequest(path);
    if (!resp.ok) return resp;
    const data = Array.isArray(resp.data) ? resp.data : [];
    await chrome.storage.local.set({ [storageKey]: { at: Date.now(), data } });
    return { ok: true, data };
  })().finally(() => buscasEmVoo.delete(storageKey));

  buscasEmVoo.set(storageKey, promessa);
  return await promessa;
}

/**
 * Avisa os content scripts ATIVOS de que uma lista mudou, para o painel aberto
 * se atualizar sem recarregar a página.
 *
 * Best-effort por construção: aba sem content script (ou já fechada) rejeita a
 * mensagem, e isso nunca pode virar erro — a extensão não depende do aviso
 * chegar, só melhora a experiência quando chega.
 */
async function avisarAbas(mensagem) {
  try {
    const abas = await chrome.tabs.query({ url: ["https://*.linkedin.com/*"] });
    await Promise.all(
      abas.map((aba) =>
        aba.id != null
          ? chrome.tabs.sendMessage(aba.id, mensagem).catch(() => {})
          : Promise.resolve(),
      ),
    );
  } catch (err) {
    logDiag("BROADCAST", "falha ao avisar abas", err);
  }
}

async function handleListEmpresas(msg = {}) {
  const resp = await buscarListaComCache(
    STORAGE_KEY_CACHE_EMPRESAS,
    "empresas?select=id,nome&order=nome",
    // O painel manda `forcar: true` ao ABRIR o seletor de empresas.
    { forcar: Boolean(msg.forcar) },
  );
  if (!resp.ok) return resp;
  return { ok: true, empresas: resp.data, doCache: Boolean(resp.doCache) };
}

/**
 * Lista de responsáveis reais do CRM — não existia handler nenhum antes desta
 * auditoria (o painel nunca mostrava um seletor de responsável, só o nome já
 * embutido via embed `responsaveis(id,nome)` do contato, sem poder trocar).
 * Mesmo padrão de handleListEmpresas: cache compartilhado entre abas.
 */
async function handleListResponsaveis(msg = {}) {
  const resp = await buscarListaComCache(
    STORAGE_KEY_CACHE_RESPONSAVEIS,
    "responsaveis?select=id,nome&order=nome",
    { forcar: Boolean(msg.forcar) },
  );
  if (!resp.ok) return resp;
  return { ok: true, responsaveis: resp.data, doCache: Boolean(resp.doCache) };
}

/**
 * Resolve o empresa_id a vincular ao contato, a partir de EXATAMENTE uma das
 * duas escolhas que o painel já apresentou ao usuário antes de chamar
 * CREATE_CONTACT_IF_NOT_EXISTS (nunca decide sozinho, nunca cria empresa sem
 * o usuário ter visto e confirmado o nome na tela):
 * - msg.empresaId: usuário selecionou uma empresa já existente no seletor.
 * - msg.novaEmpresaNome: usuário confirmou "criar nova empresa com este nome".
 * - nenhum dos dois: contato fica sem empresa vinculada (empresa_id null),
 *   também uma escolha explícita do usuário ("Nenhuma" no seletor).
 */
/** Invalida o cache compartilhado de empresas (chrome.storage.local, TTL 90s).
 * Obrigatório depois de criar uma empresa nova — sem isso, o `LIST_EMPRESAS`
 * seguinte devolvia a lista em cache (ainda sem a empresa recém-criada) por
 * até 90s. O content.js já invalidava o cache local dele e recarregava
 * imediatamente, caindo exatamente nesse cache velho do service worker. */
async function invalidarCacheEmpresas() {
  try {
    await chrome.storage.local.remove(STORAGE_KEY_CACHE_EMPRESAS);
    // Avisa as OUTRAS abas: quem criou a empresa já recarrega sozinho, mas uma
    // segunda aba aberta continuaria com a lista velha até o próximo seletor.
    await avisarAbas({ type: "LISTAS_ATUALIZADAS", chave: STORAGE_KEY_CACHE_EMPRESAS });
  } catch (err) {
    // Cache velho é degradação aceitável; nunca deve derrubar a criação do
    // contato, que é a operação que o usuário realmente pediu.
    logDiag("CACHE", "falha ao invalidar cache de empresas", err);
  }
}

async function resolverEmpresaId(msg) {
  if (msg.empresaId) return { ok: true, empresaId: msg.empresaId };

  const novoNome = (msg.novaEmpresaNome || "").trim();
  if (!novoNome) return { ok: true, empresaId: null };

  const resp = await supabaseRequest("empresas?select=id,nome", {
    method: "POST",
    body: { nome: novoNome },
  });
  if (resp.ok) {
    const criada = Array.isArray(resp.data) ? resp.data[0] : resp.data;
    await invalidarCacheEmpresas();
    return { ok: true, empresaId: criada.id, empresaCriada: true, empresaNome: criada.nome };
  }
  if (resp.code === "SUPABASE_CONFLICT") {
    // empresas.nome_normalizado (lower(trim(nome))) é único — já existe uma
    // empresa equivalente; reconsulta e vincula a ela em vez de tentar de novo.
    const chaveNormalizada = novoNome.toLowerCase().trim();
    const busca = await supabaseRequest(
      `empresas?select=id,nome&nome_normalizado=eq.${encodeURIComponent(chaveNormalizada)}`,
    );
    if (busca.ok && Array.isArray(busca.data) && busca.data.length > 0) {
      return {
        ok: true,
        empresaId: busca.data[0].id,
        empresaJaExistia: true,
        empresaNome: busca.data[0].nome,
      };
    }
  }
  return resp;
}

// Duas abas do mesmo navegador (ou um duplo clique que escape ao guard de
// state.busy do content.js) podem chamar CREATE_CONTACT_IF_NOT_EXISTS quase ao
// mesmo tempo para o MESMO perfil, antes do primeiro INSERT terminar.
// `contatos.linkedin_normalizado` NÃO tem índice único no banco (ver README,
// Seção 2/11 — já existe pelo menos 1 duplicidade real nos dados atuais,
// bloqueando esse índice por ora), então o banco por si só não impede um
// segundo INSERT nesse intervalo — a checagem "já existe?" de cada chamada
// passaria, e as duas criariam um contato cada, duplicando o registro
// (achado desta auditoria, categoria CRÍTICO: risco real de duplicidade).
// Este mapa em memória é compartilhado por TODAS as abas, porque o service
// worker é único por instalação da extensão — serializa chamadas concorrentes
// para o MESMO slug: a segunda chamada aguarda e reaproveita o resultado da
// primeira, em vez de tentar criar um segundo registro.
const operacoesCriacaoEmAndamento = new Map();

async function handleCreateContact(msg) {
  const normalized = normalizeLinkedinUrl(msg.linkedinUrl);
  if (!normalized) {
    return {
      ok: false,
      code: "PROFILE_INVALID",
      message: "Esta página não é um perfil de pessoa do LinkedIn.",
    };
  }
  const slug = extrairSlugLinkedin(normalized);
  if (operacoesCriacaoEmAndamento.has(slug)) {
    return operacoesCriacaoEmAndamento.get(slug);
  }
  const operacao = handleCreateContactPayload(msg, normalized, slug);
  operacoesCriacaoEmAndamento.set(slug, operacao);
  try {
    return await operacao;
  } finally {
    operacoesCriacaoEmAndamento.delete(slug);
  }
}

async function handleCreateContactPayload(msg, normalized, slug) {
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
  const prioridade = isPrioridadeOficial(msg.prioridade) ? msg.prioridade : "Média";
  // Observações é opcional no cadastro — string vazia/só espaços vira null
  // (coluna nullable), preserva o texto exatamente como digitado caso contrário.
  const observacoesBrutas = typeof msg.observacoes === "string" ? msg.observacoes : "";
  const observacoes = observacoesBrutas.trim() === "" ? null : observacoesBrutas;
  // Área/responsável/follow-up manual — opcionais no cadastro (achado desta
  // auditoria: nenhum dos três podia ser definido na criação antes). Área
  // nunca aceita texto livre (achado da auditoria de classificação
  // multilíngue: um valor fora de AREAS_OFICIAIS nunca aparece em nenhum
  // filtro de Área do CRM) — se vier algo fora da lista oficial (não deveria,
  // o <select> do painel já restringe, mas a mensagem passa pela mesma API
  // que outros clientes poderiam chamar), recalcula a partir do cargo em vez
  // de gravar o valor inválido ou descartar silenciosamente.
  const area = isAreaOficial(msg.area) ? msg.area : sugerirAreaPorCargo(cargo);
  const responsavelId = typeof msg.responsavelId === "string" && msg.responsavelId ? msg.responsavelId : null;
  const proximoFollowup =
    typeof msg.proximoFollowup === "string" && /^\d{4}-\d{2}-\d{2}$/.test(msg.proximoFollowup)
      ? msg.proximoFollowup
      : null;

  // Nunca cria sem checar antes — inclui o nível 2 (campo linkedin original)
  // para nunca criar um segundo registro para um contato que já existe sem
  // linkedin_normalizado preenchido (importado antes do backfill, por exemplo).
  const existente = await buscarContatoPorLinkedinComFallback(slug);
  if (!existente.ok) return existente;
  if (existente.duplicate) {
    // Já existe mais de um contato com este mesmo linkedin_normalizado — nunca
    // decide sozinho qual é "o" contato (ver nota em buscarContatoPorLinkedin).
    // Bloqueia o cadastro em vez de arriscar criar um TERCEIRO registro.
    await logExtensionEvent({
      action: "CREATE_CONTACT_IF_NOT_EXISTS",
      linkedin_normalizado: slug,
      result: "duplicate",
      code: "CONTACT_DUPLICATE",
    });
    return {
      ok: false,
      code: "CONTACT_DUPLICATE",
      contacts: existente.contacts,
      message:
        "Já existe mais de um contato no CRM com este mesmo LinkedIn. Resolva a duplicidade manualmente no CRM antes de cadastrar.",
    };
  }
  if (existente.found) {
    await logExtensionEvent({
      action: "CREATE_CONTACT_IF_NOT_EXISTS",
      linkedin_normalizado: slug,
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

  // Nenhum contato com este LinkedIn — mas o contato pode já estar cadastrado
  // SEM LinkedIn (importado por CSV ou cadastrado manualmente antes desta
  // extensão existir), invisível para a busca acima. Nunca confirma
  // automaticamente por nome sozinho (evita falso positivo entre homônimos):
  // só bloqueia o cadastro automático quando há também um sinal de empresa
  // (empresa já escolhida no painel ou nome de empresa nova confirmado pelo
  // usuário), pedindo revisão manual no CRM em vez de arriscar duplicar.
  const possivelDuplicata = await buscarContatosPorNomeEmpresa(nome, {
    empresaId: msg.empresaId || null,
    empresaTexto: msg.novaEmpresaNome || null,
  });
  if (!possivelDuplicata.ok) return possivelDuplicata;
  if (possivelDuplicata.matches.length > 0) {
    await logExtensionEvent({
      action: "CREATE_CONTACT_IF_NOT_EXISTS",
      linkedin_normalizado: slug,
      result: "possible_duplicate_nome_empresa",
      code: "POSSIBLE_DUPLICATE_NOME_EMPRESA",
    });
    return {
      ok: false,
      code: "POSSIBLE_DUPLICATE_NOME_EMPRESA",
      contacts: possivelDuplicata.matches,
      message:
        possivelDuplicata.matches.length > 1
          ? "Já existem contatos com o mesmo nome nesta empresa, sem LinkedIn registrado. Verifique manualmente no CRM antes de cadastrar (evita duplicidade)."
          : "Já existe um contato com o mesmo nome nesta empresa, sem LinkedIn registrado. Verifique manualmente no CRM antes de cadastrar (evita duplicidade).",
    };
  }

  // "empresa_id" (FK para empresas.id) é a única forma de vincular empresa —
  // nunca existiu (nem deve existir) uma coluna "empresa" de texto solto.
  const empresaResolvida = await resolverEmpresaId(msg);
  if (!empresaResolvida.ok) {
    await logExtensionEvent({
      action: "CREATE_CONTACT_IF_NOT_EXISTS",
      linkedin_normalizado: slug,
      result: "error",
      code: empresaResolvida.code,
    });
    return empresaResolvida;
  }

  const payload = {
    nome,
    cargo,
    area,
    linkedin: normalized,
    linkedin_normalizado: slug,
    status: "Não conectado",
    prioridade,
    empresa_id: empresaResolvida.empresaId || null,
    responsavel_id: responsavelId,
    proximo_followup: proximoFollowup,
    observacoes,
  };
  const resp = await supabaseRequest(`contatos?select=${encodeURIComponent(CONTATOS_SELECT)}`, {
    method: "POST",
    body: payload,
  });

  if (!resp.ok && resp.code === "SUPABASE_CONFLICT") {
    // 409: possível corrida (outra aba/usuário cadastrou ao mesmo tempo) — reconsulta
    // por linkedin_normalizado. Mas o 409 também pode vir de um índice ÚNICO
    // diferente (contatos_nome_empresa_uniq: mesmo nome + mesma empresa) — nesse
    // caso a reconsulta por linkedin não encontra nada, e o aviso abaixo deixa
    // isso claro em vez de devolver só o erro cru do Postgres.
    const reconsulta = await buscarContatoPorLinkedin(slug);
    if (reconsulta.ok && reconsulta.duplicate) {
      await logExtensionEvent({
        action: "CREATE_CONTACT_IF_NOT_EXISTS",
        linkedin_normalizado: slug,
        result: "duplicate",
        code: "CONTACT_DUPLICATE",
      });
      return {
        ok: false,
        code: "CONTACT_DUPLICATE",
        contacts: reconsulta.contacts,
        message:
          "Já existe mais de um contato no CRM com este mesmo LinkedIn. Resolva a duplicidade manualmente no CRM antes de cadastrar.",
      };
    }
    if (reconsulta.ok && reconsulta.found) {
      await logExtensionEvent({
        action: "CREATE_CONTACT_IF_NOT_EXISTS",
        linkedin_normalizado: slug,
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
      linkedin_normalizado: slug,
      result: "error",
      code: "SUPABASE_CONFLICT",
    });
    return {
      ok: false,
      code: "SUPABASE_CONFLICT",
      message:
        "Já existe um contato com o mesmo nome nesta empresa no CRM (conflito não relacionado ao LinkedIn). Verifique manualmente no CRM antes de tentar de novo.",
    };
  }
  if (!resp.ok) {
    await logExtensionEvent({
      action: "CREATE_CONTACT_IF_NOT_EXISTS",
      linkedin_normalizado: slug,
      result: "error",
      code: resp.code,
    });
    return resp;
  }

  const criado = Array.isArray(resp.data) ? resp.data[0] : resp.data;
  // GAP corrigido (auditoria de histórico operacional, 2026-08-25): contato
  // criado pela extensão nunca registrava a transição inicial (null ->
  // "Não conectado") em historico_transicoes_status — ao contrário do
  // cadastro manual/import CSV no CRM (historico-integridade.test.ts), que já
  // corrige esse mesmo bug do lado web. Best-effort (mesmo contrato de
  // registrarTransicaoStatusExt): nunca bloqueia o cadastro já confirmado.
  await registrarTransicaoStatusExt({
    contatoId: criado.id,
    empresaId: criado.empresa_id ?? null,
    statusAnterior: null,
    statusNovo: "Não conectado",
  });
  await logExtensionEvent({
    action: "CREATE_CONTACT_IF_NOT_EXISTS",
    linkedin_normalizado: slug,
    status: "Não conectado",
    result: "created",
    code: "CONTACT_CREATED",
  });
  return {
    ok: true,
    created: true,
    contact: criado,
    empresaCriada: Boolean(empresaResolvida.empresaCriada),
    code: "CONTACT_CREATED",
    message: "Contato cadastrado com sucesso.",
  };
}

/**
 * Otimização desta auditoria (achado: 3 requests HTTP sequenciais para uma
 * simples troca de status — SELECT prévio + PATCH + SELECT de confirmação).
 * `msg.statusAnterior`/`msg.dataPrimeiraAbordagemAnterior` são OPCIONAIS: o
 * content script já mantém `state.contact` em memória (o mesmo contato que
 * está exibindo), então pode informar o estado anterior direto, eliminando
 * o SELECT prévio (3 -> 1 request). Sem esses campos (compatibilidade com
 * qualquer chamador que não os tenha), cai no fallback de buscar antes (3 ->
 * 2 requests — ainda economiza o SELECT de confirmação, que o PATCH com
 * `select=` abaixo já traz de graça via `Prefer: return=representation`).
 */
/**
 * Espelho de registrarTransicaoStatus (src/lib/crm/historico.ts) — INSERT
 * best-effort em historico_transicoes_status, mesmo padrão: nunca lança
 * (uma falha aqui não pode impedir a troca de status já confirmada), nunca
 * registra "mudança" que não mudou nada. Achado da auditoria do Controle BI
 * (2026-08-13): toda troca de status feita pela extensão atualizava
 * `contatos.status` diretamente via REST, sem nunca gravar histórico — o
 * funil/tempo-por-etapa do BI ficava com dado incompleto para qualquer
 * contato trabalhado só pela extensão. `origem_alteracao: "extensao_linkedin"`
 * já existia reservado no tipo do lado CRM (historico.ts) para este uso
 * exato, nunca usado até agora.
 */
async function registrarTransicaoStatusExt({ contatoId, empresaId, statusAnterior, statusNovo }) {
  if (statusAnterior === statusNovo) return;
  const resp = await supabaseRequest("historico_transicoes_status", {
    method: "POST",
    body: {
      contato_id: contatoId,
      empresa_id: empresaId ?? null,
      status_anterior: statusAnterior,
      status_novo: statusNovo,
      responsavel_id: null,
      origem_alteracao: "extensao_linkedin",
      observacao: null,
    },
  });
  if (!resp.ok) {
    console.error("[historico_transicoes_status] falha ao registrar transição (não bloqueante)", resp);
  }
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

  let statusAnterior = msg.statusAnterior;
  let dataPrimeiraAbordagemAnterior = msg.dataPrimeiraAbordagemAnterior;
  let linkedinNormalizado = msg.linkedinNormalizado;
  let empresaId = msg.empresaId;
  let responsavelId = msg.responsavelId;

  if (statusAnterior === undefined) {
    const path = `contatos?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
    const atualResp = await supabaseRequest(path);
    if (!atualResp.ok) return atualResp;
    const atual = Array.isArray(atualResp.data) ? atualResp.data[0] : null;
    if (!atual) {
      return { ok: false, code: "CONTACT_NOT_FOUND", message: "Contato não encontrado no CRM." };
    }
    statusAnterior = atual.status;
    dataPrimeiraAbordagemAnterior = atual.data_primeira_abordagem;
    linkedinNormalizado = atual.linkedin_normalizado;
    empresaId = atual.empresa_id;
    responsavelId = atual.responsavel_id;
  }

  const patch = { status };
  // Mesma decisão de atividades.ts (aplicarRegraFollowupPorStatus): usa o status
  // ANTERIOR para decidir entre calcular uma nova data, limpar o campo (saiu da
  // cadência automática) ou não mexer nele.
  const followup = aplicarRegraFollowupPorStatus(statusAnterior, status, hojeISO());
  if (followup !== undefined) patch.proximo_followup = followup;
  if (!dataPrimeiraAbordagemAnterior && statusIndicaAbordagem(status)) {
    patch.data_primeira_abordagem = hojeISO();
  }
  // Motivo estruturado da perda (checkboxes do painel) — gate obrigatório do
  // mesmo lado do CRM (content.js só chama isto depois de validar 1+ motivo
  // marcado; aqui é a 2ª camada de defesa, nunca confia só na UI).
  if (status === "Perdido") {
    const motivos = Array.isArray(msg.perdaMotivos) ? msg.perdaMotivos.filter((m) => MOTIVOS_PERDA.includes(m)) : [];
    if (motivos.length === 0) {
      return { ok: false, code: "INVALID_PAYLOAD", message: "Selecione ao menos um motivo da perda." };
    }
    if (PERDA_MOTIVOS_DISPONIVEL) patch.perda_motivos = motivos;
    if (typeof msg.motivoPerda === "string" && msg.motivoPerda.trim()) patch.motivo_perda = msg.motivoPerda.trim();
  }

  // ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico
  // operacional): delega inteiramente à RPC crm_transicao_status_contato
  // (migration 20260825220000, homologada contra o banco real — mesma RPC
  // usada pelo CRM web, ver src/lib/crm/historico.ts). Substitui o par
  // PATCH(sem CAS nenhuma antes!)+POST(historico_transicoes_status)
  // best-effort anterior — achado real desta auditoria: esta função nunca
  // teve nenhuma trava de concorrência, ao contrário de
  // handleTransicaoRelacionamento (que já usava CAS via query string).
  const rpcResp = await supabaseRequest("rpc/crm_transicao_status_contato", {
    method: "POST",
    body: {
      p_contato_id: id,
      p_patch: patch,
      p_status_anterior: statusAnterior,
      p_status_novo: status,
      p_empresa_id: empresaId ?? null,
      p_origem_alteracao: "extensao_linkedin",
      p_responsavel_id: responsavelId ?? null,
    },
  });
  if (!rpcResp.ok) {
    const ehConcorrencia = /CONCORRENCIA/.test(String(rpcResp.message || ""));
    await logExtensionEvent({
      action: "UPDATE_CONTACT_STATUS",
      linkedin_normalizado: linkedinNormalizado,
      status,
      result: ehConcorrencia ? "not_confirmed" : "error",
      code: ehConcorrencia ? "CONCORRENCIA" : rpcResp.code,
    });
    if (ehConcorrencia) {
      return {
        ok: false,
        code: "CONCORRENCIA",
        message: "Este contato já foi atualizado por outra ação — atualize a tela antes de tentar de novo.",
      };
    }
    return rpcResp;
  }

  await logExtensionEvent({
    action: "UPDATE_CONTACT_STATUS",
    linkedin_normalizado: linkedinNormalizado,
    status,
    result: "updated",
    code: "CONTACT_UPDATED",
  });
  return {
    ok: true,
    contact: rpcResp.data.contato,
    code: "CONTACT_UPDATED",
    message: "Status atualizado e confirmado no CRM.",
  };
}

async function handleUpdatePrioridade(msg) {
  const id = msg.id;
  const prioridade = msg.prioridade;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }
  if (!isPrioridadeOficial(prioridade)) {
    return { ok: false, code: "INVALID_PRIORIDADE", message: "Prioridade não reconhecida." };
  }

  // PATCH com select= devolve a linha atualizada no próprio corpo — elimina o
  // SELECT de confirmação separado (2 requests -> 1, achado desta auditoria).
  const path = `contatos?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
  const patchResp = await supabaseRequest(path, { method: "PATCH", body: { prioridade } });
  if (!patchResp.ok) {
    await logExtensionEvent({
      action: "UPDATE_CONTACT_PRIORIDADE",
      result: "error",
      code: patchResp.code,
    });
    return patchResp;
  }
  const confirmado = Array.isArray(patchResp.data) ? patchResp.data[0] : null;

  if (!confirmado || confirmado.prioridade !== prioridade) {
    await logExtensionEvent({
      action: "UPDATE_CONTACT_PRIORIDADE",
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
    action: "UPDATE_CONTACT_PRIORIDADE",
    result: "updated",
    code: "CONTACT_UPDATED",
  });
  return {
    ok: true,
    contact: confirmado,
    code: "CONTACT_UPDATED",
    message: "Prioridade atualizada e confirmada no CRM.",
  };
}

/**
 * Reagenda o follow-up de um contato que já está na cadência automática
 * (mesma regra de atividades.ts: getRotuloReagendarCadencia/
 * calcularProximoFollowupPorStatus) — mantém o status, só empurra
 * proximo_followup para uma nova data calculada a partir de hoje. Nunca
 * inventa prazo para status fora da cadência (retorna erro nesse caso).
 */
async function handleReagendarFollowup(msg) {
  const id = msg.id;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }

  // msg.statusAtual (opcional): o content script já exibe esse status —
  // informar aqui elimina o SELECT prévio (3 requests -> 1, mesma otimização
  // de handleUpdateStatus). Sem ele, cai no fallback de buscar antes.
  let statusAtual = msg.statusAtual;
  if (statusAtual === undefined) {
    const path = `contatos?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
    const atualResp = await supabaseRequest(path);
    if (!atualResp.ok) return atualResp;
    const atual = Array.isArray(atualResp.data) ? atualResp.data[0] : null;
    if (!atual) {
      return { ok: false, code: "CONTACT_NOT_FOUND", message: "Contato não encontrado no CRM." };
    }
    statusAtual = atual.status;
  }

  if (!getRotuloReagendarCadencia(statusAtual)) {
    return {
      ok: false,
      code: "INVALID_STATUS",
      message: "Este status não tem cadência automática para reagendar.",
    };
  }
  const novaData = calcularProximoFollowupPorStatus(statusAtual, hojeISO());

  // ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico
  // operacional): CAS em proximo_followup + INSERT em interacoes viram UMA
  // transação Postgres via crm_reagendar_followup_contato (migration
  // 20260825200000, homologada contra o banco real — mesma RPC usada pelo
  // CRM web, ver useAtividadesData.ts). Substitui o par PATCH(CAS)+POST
  // best-effort anterior. msg.proximoFollowupAtual é o mesmo valor que o
  // content script já exibe no momento do clique (nunca uma 2ª consulta só
  // para isso).
  const rpcResp = await supabaseRequest("rpc/crm_reagendar_followup_contato", {
    method: "POST",
    body: {
      p_contato_id: id,
      p_prazo_anterior: msg.proximoFollowupAtual ?? null,
      p_novo_prazo: novaData,
      p_empresa_id: msg.empresaId ?? null,
      p_responsavel_id: msg.responsavelId ?? null,
      p_origem: "extensao_linkedin",
    },
  });
  if (!rpcResp.ok) {
    const ehConcorrencia = /CONCORRENCIA/.test(String(rpcResp.message || ""));
    await logExtensionEvent({
      action: "REAGENDAR_FOLLOWUP",
      result: ehConcorrencia ? "not_confirmed" : "error",
      code: ehConcorrencia ? "CONCORRENCIA" : rpcResp.code,
    });
    if (ehConcorrencia) {
      return {
        ok: false,
        code: "CONCORRENCIA",
        message: "Este contato já foi atualizado por outra ação — atualize a tela antes de tentar de novo.",
      };
    }
    return rpcResp;
  }

  await logExtensionEvent({
    action: "REAGENDAR_FOLLOWUP",
    result: "updated",
    code: "CONTACT_UPDATED",
  });
  return {
    ok: true,
    contact: rpcResp.data.contato,
    code: "CONTACT_UPDATED",
    message: "Follow-up reagendado e confirmado no CRM.",
  };
}

/**
 * Salva observações de um contato existente — único campo de texto livre
 * editável pelo painel. Nunca sobrescreve silenciosamente com valor vazio
 * por erro: só grava o que veio explicitamente na mensagem (enviada só pelo
 * clique em "Salvar" no content.js, nunca automaticamente). String vazia
 * (após trim) vira null (coluna nullable); texto preservado exatamente como
 * digitado caso contrário (inclusive quebras de linha).
 */
async function handleUpdateObservacoes(msg) {
  const id = msg.id;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }
  const bruto = typeof msg.observacoes === "string" ? msg.observacoes : "";
  const valor = bruto.trim() === "" ? null : bruto;

  // PATCH com select= devolve a linha atualizada no próprio corpo — elimina o
  // SELECT de confirmação separado (2 requests -> 1, achado desta auditoria).
  const path = `contatos?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
  const patchResp = await supabaseRequest(path, { method: "PATCH", body: { observacoes: valor } });
  if (!patchResp.ok) {
    await logExtensionEvent({
      action: "UPDATE_CONTACT_OBSERVACOES",
      result: "error",
      code: patchResp.code,
    });
    return patchResp;
  }
  const confirmado = Array.isArray(patchResp.data) ? patchResp.data[0] : null;

  if (!confirmado || (confirmado.observacoes || null) !== valor) {
    await logExtensionEvent({
      action: "UPDATE_CONTACT_OBSERVACOES",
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
    action: "UPDATE_CONTACT_OBSERVACOES",
    result: "updated",
    code: "CONTACT_UPDATED",
  });
  return {
    ok: true,
    contact: confirmado,
    code: "CONTACT_UPDATED",
    message: "Observações salvas e confirmadas no CRM.",
  };
}

/**
 * Atualiza campos "simples" do contato de uma vez só (área, empresa,
 * responsável, próximo follow-up MANUAL) — introduzido nesta auditoria para
 * os novos campos editáveis do painel (Seção 4/5 do pedido) não repetirem o
 * padrão de 1 handler por campo indefinidamente. Status/prioridade/
 * observações continuam com handlers próprios (têm efeitos colaterais
 * específicos: cadência automática, validação de régua oficial, dirty-state
 * dedicado) — este handler só grava, nunca decide regra comercial nenhuma.
 * Só aceita as chaves abaixo; qualquer outra é ignorada (nunca grava coluna
 * arbitrária vinda do painel).
 */
/**
 * Jornada comercial do contato — LEITURA.
 *
 * Busca as interacoes do contato numa consulta so e devolve o modelo derivado
 * por derivarModeloComercialExt (espelho de src/lib/crm/modeloComercial.ts,
 * paridade travada em src/lib/crm/modeloComercialSync.test.ts). O painel passa
 * a mostrar conexao, apresentacao, resposta, abordagem (confirmada ou
 * indeterminada), portfolio, follow-up e proxima acao — em vez de so
 * `contatos.status`, que o proprio CRM ja trata como regua LEGADA de fallback.
 *
 * `interacoes` vazio e o caso normal hoje (nenhuma linha ligada a contato na
 * base): o modelo entao sai todo do status, com origem "status", e a UI mostra
 * isso explicitamente. Nada e inventado.
 */
async function handleGetContactJourney(msg) {
  const id = msg && msg.id;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }

  const colunas = "id,contato_id,tipo,data,canal,responsavel_id,resultado,proxima_acao,proximo_followup";
  const path =
    `interacoes?contato_id=eq.${encodeURIComponent(id)}` +
    `&select=${encodeURIComponent(colunas)}&order=data.asc&limit=${LIMITE_LINHAS_JORNADA}`;
  const resp = await supabaseRequest(path);
  // Falha de leitura NUNCA vira "contato sem histórico" — seria a mentira mais
  // cara possível aqui (o operador concluiria que ninguém falou com o lead).
  if (!resp.ok) return resp;

  const interacoes = Array.isArray(resp.data) ? resp.data : [];
  const contato = {
    status: msg.status,
    responsavel_id: msg.responsavelId || null,
    proximo_followup: msg.proximoFollowup || null,
    verificacoes_convite: msg.verificacoesConvite || 0,
    verificacao_convite_em: msg.verificacaoConviteEm || null,
  };
  const modelo = derivarModeloComercialExt(contato, interacoes);

  return {
    ok: true,
    modelo,
    acoesSugeridas: acoesSugeridasExt(modelo),
    // Linha do tempo para exibicao, com o rotulo canonico de cada tipo.
    interacoes: interacoes.map((i) => ({
      id: i.id,
      tipo: i.tipo,
      rotulo: rotuloTipoInteracaoExt(i.tipo),
      data: i.data,
      canal: i.canal || null,
      responsavelId: i.responsavel_id || null,
      resultado: i.resultado || null,
      proximaAcao: i.proxima_acao || null,
      proximoFollowup: i.proximo_followup || null,
    })),
    truncada: interacoes.length >= LIMITE_LINHAS_JORNADA,
    verificadoEm: agoraISO(),
  };
}

/**
 * "Ainda nao aceitou" — a UNICA acao que conta verificacao de aceite, mesma
 * regra de src/lib/crm/verificacoesAceite.ts (montarPatchVerificacaoAceite),
 * espelhada em registrarVerificacaoAceiteExt.
 *
 * Reagendamento simples (REAGENDAR_FOLLOWUP) continua sem contar nada.
 *
 * Concorrencia: o UPDATE so e aplicado com
 * `.eq("verificacoes_convite", contagemAtual)` — um clique duplo ou retry ve 0
 * linhas afetadas e falha com erro claro, em vez de incrementar duas vezes a
 * partir do mesmo estado. Mesma trava da mutation do CRM.
 */
async function handleRegistrarVerificacaoAceite(msg) {
  const id = msg && msg.id;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }
  const status = msg.status;
  if (!podeRegistrarVerificacaoAceiteExt(status)) {
    return {
      ok: false,
      code: "STATUS_NAO_ELEGIVEL",
      // Mensagem gerada a partir de VA_STATUS_ELEGIVEIS (achado desta
      // auditoria — bug real corrigido): antes era um texto hardcoded que
      // omitia "Não aceitou", apesar da validação já aceitar esse status —
      // nunca mais dessincroniza da lista real.
      message: `Só ${VA_STATUS_ELEGIVEIS.map((s) => `"${s}"`).join(", ").replace(/, ([^,]*)$/, " e $1")} aceitam registrar verificação.`,
    };
  }

  const contagemAtual = Number(msg.contagemAtual) || 0;
  const agora = agoraISO();
  // status decide o teto/intervalo (família convite vs. agendamento) — nunca
  // mais calcularProximoFollowupPorStatus sozinho, que é status-only e não
  // distinguia a 1ª da 2ª verificação da mesma família (ver
  // getIntervaloProximaVerificacaoAceiteExt). O patch em si continua 100%
  // decidido aqui (JS puro, testável sem rede) — a RPC abaixo só executa
  // atomicamente o que já foi decidido.
  const montado = registrarVerificacaoAceiteExt(contagemAtual, status, agora);
  const atualizarProximoFollowup = Object.prototype.hasOwnProperty.call(montado.patch, "proximo_followup");

  // ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico
  // operacional): CAS em verificacoes_convite + INSERT em interacoes viram
  // UMA transação Postgres via crm_registrar_verificacao_aceite_contato
  // (migration 20260825200000, homologada contra o banco real — mesma RPC
  // usada pelo CRM web). Substitui o par PATCH(CAS)+POST best-effort
  // anterior.
  const rpcResp = await supabaseRequest("rpc/crm_registrar_verificacao_aceite_contato", {
    method: "POST",
    body: {
      p_contato_id: id,
      p_contagem_atual: contagemAtual,
      p_nova_contagem: montado.resultado.novaContagem,
      p_verificacao_convite_em: montado.patch.verificacao_convite_em,
      p_atualizar_proximo_followup: atualizarProximoFollowup,
      p_novo_proximo_followup: atualizarProximoFollowup ? montado.patch.proximo_followup : null,
      p_resultado: montado.resultado.moverParaCategoriaEspecial
        ? `Sem retorno — verificação ${montado.resultado.novaContagem} de ${getMaxVerificacoesAceiteExt(status)} (encerrada)`
        : `Sem retorno — verificação ${montado.resultado.novaContagem} de ${getMaxVerificacoesAceiteExt(status)}`,
      // Prazo vigente antes desta execução — msg.proximoFollowupAtual é o
      // mesmo valor que o content script já exibe no momento do clique
      // (mesma origem de statusAtual acima), nunca uma 2ª consulta só para
      // isso.
      p_prazo_anterior: msg.proximoFollowupAtual ?? null,
      p_empresa_id: msg.empresaId ?? null,
      p_responsavel_id: msg.responsavelId ?? null,
      p_origem: "extensao_linkedin",
    },
  });
  if (!rpcResp.ok) {
    const ehConcorrencia = /CONCORRENCIA/.test(String(rpcResp.message || ""));
    await logExtensionEvent({
      action: "REGISTRAR_VERIFICACAO_ACEITE",
      result: ehConcorrencia ? "not_confirmed" : "error",
      code: ehConcorrencia ? "CONCORRENCIA" : rpcResp.code,
    });
    if (ehConcorrencia) {
      return {
        ok: false,
        code: "CONCORRENCIA",
        message: "Este contato já foi atualizado por outra ação — atualize a verificação antes de tentar de novo.",
      };
    }
    return rpcResp;
  }
  await logExtensionEvent({
    action: "REGISTRAR_VERIFICACAO_ACEITE",
    result: "updated",
    code: `VERIFICACAO_${montado.resultado.novaContagem}_DE_${getMaxVerificacoesAceiteExt(status)}`,
  });
  return { ok: true, contact: rpcResp.data.contato, resultado: montado.resultado };
}

// ---------------------------------------------------------------------------
// Modelos de mensagem PERSONALIZADOS pelo usuário, direto no painel da
// extensão (Seção 4 do pedido) — armazenados na MESMA tabela `modelos_mensagem`
// já usada por `/modelos` no CRM web (nunca uma segunda fonte de verdade;
// `chrome.storage.local` nunca guarda o texto do template em si, só o cache
// de leitura de curta duração, igual a LIST_EMPRESAS/LIST_RESPONSAVEIS).
//
// Os 3 templates cobertos pelos botões "Copiar convite"/"Copiar
// abordagem"/"Copiar Convite Reunião" são identificados por um `tipo`
// RESERVADO (nunca os rótulos livres que `/modelos` já usa para os próprios
// modelos do usuário) + a coluna `idioma` já existente — (tipo, idioma) é a
// chave natural de cada um dos 3×3 possíveis overrides. Nenhuma migration:
// reaproveita exatamente as colunas que a tabela já tem.
//
// Sem override salvo para um (tipo, idioma): o botão continua usando o texto
// oficial de sempre (MSG_TEMPLATE_*, gerado a partir de src/lib/crm/
// mensagens.ts) — só existe uma linha em modelos_mensagem quando o usuário
// efetivamente salva uma personalização; nada é pré-semeado.
// ---------------------------------------------------------------------------
const MODELOS_MENSAGEM_TIPOS_RESERVADOS = ["conexao_padrao", "primeiro_contato", "convite_reuniao"];
const MODELOS_MENSAGEM_NOME_AMIGAVEL = {
  conexao_padrao: "Convite de conexão",
  primeiro_contato: "Abordagem (pós-aceite)",
  convite_reuniao: "Convite de reunião",
};

/** Lê os overrides salvos (todos os idiomas dos 3 tipos reservados, numa única consulta) — chamado ao abrir o editor no painel. */
async function handleGetModelosMensagemOverrides() {
  const path = `modelos_mensagem?select=id,tipo,idioma,texto&tipo=in.(${MODELOS_MENSAGEM_TIPOS_RESERVADOS.map(encodeURIComponent).join(",")})`;
  const resp = await supabaseRequest(path);
  if (!resp.ok) return resp;
  return { ok: true, modelos: Array.isArray(resp.data) ? resp.data : [] };
}

/**
 * Salva (cria ou atualiza) o override de UM (tipo, idioma). Upsert manual —
 * `modelos_mensagem` não tem constraint de unicidade em (tipo, idioma) (a
 * tabela nasceu para snippets livres de `/modelos`, onde duplicar nome/tipo é
 * normal), então primeiro CONSULTA se já existe uma linha reservada para este
 * par antes de decidir entre PATCH e POST — nunca cria uma segunda linha
 * "fantasma" para o mesmo (tipo, idioma) a cada salvamento.
 */
async function handleSaveModeloMensagemOverride(msg) {
  const tipo = typeof msg.tipo === "string" ? msg.tipo : "";
  const idioma = typeof msg.idioma === "string" ? msg.idioma : "";
  const texto = typeof msg.texto === "string" ? msg.texto.trim() : "";
  if (!MODELOS_MENSAGEM_TIPOS_RESERVADOS.includes(tipo)) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Tipo de modelo desconhecido." };
  }
  if (!MSG_IDIOMAS.includes(idioma)) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Idioma desconhecido." };
  }
  if (!texto) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "O texto não pode ficar vazio." };
  }
  const existenteResp = await supabaseRequest(
    `modelos_mensagem?select=id&tipo=eq.${encodeURIComponent(tipo)}&idioma=eq.${encodeURIComponent(idioma)}&limit=1`,
  );
  if (!existenteResp.ok) return existenteResp;
  const existente = Array.isArray(existenteResp.data) ? existenteResp.data[0] : null;
  if (existente) {
    const patchResp = await supabaseRequest(`modelos_mensagem?id=eq.${encodeURIComponent(existente.id)}`, {
      method: "PATCH",
      body: { texto },
    });
    if (!patchResp.ok) return patchResp;
    return { ok: true, id: existente.id };
  }
  const insertResp = await supabaseRequest("modelos_mensagem", {
    method: "POST",
    body: {
      tipo,
      idioma,
      canal: "LinkedIn",
      texto,
      nome: `${MODELOS_MENSAGEM_NOME_AMIGAVEL[tipo] || tipo} (${idioma}) — personalizado na extensão`,
    },
  });
  if (!insertResp.ok) return insertResp;
  const criado = Array.isArray(insertResp.data) ? insertResp.data[0] : insertResp.data;
  return { ok: true, id: criado && criado.id };
}

/** Restaura o padrão (apaga o override) — o botão volta a usar MSG_TEMPLATE_* na hora, sem nenhuma data nova inventada. */
async function handleRestoreModeloMensagemPadrao(msg) {
  const tipo = typeof msg.tipo === "string" ? msg.tipo : "";
  const idioma = typeof msg.idioma === "string" ? msg.idioma : "";
  if (!MODELOS_MENSAGEM_TIPOS_RESERVADOS.includes(tipo)) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Tipo de modelo desconhecido." };
  }
  if (!MSG_IDIOMAS.includes(idioma)) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Idioma desconhecido." };
  }
  const resp = await supabaseRequest(
    `modelos_mensagem?tipo=eq.${encodeURIComponent(tipo)}&idioma=eq.${encodeURIComponent(idioma)}`,
    { method: "DELETE" },
  );
  if (!resp.ok) return resp;
  return { ok: true };
}

/**
 * Registro de INTERACAO pela extensao — CONTRATO PRONTO, GRAVACAO BLOQUEADA.
 *
 * O payload e montado e validado pela mesma regra do CRM
 * (prepararRegistroInteracaoExt, espelho de registrarInteracao.ts): tipo
 * canonico, responsavel obrigatorio, canal nunca inferido, prazo nunca
 * inventado, chave de idempotencia por (contato + tipo + DIA).
 *
 * O INSERT nao acontece enquanto EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL for
 * false. Motivo: o insert real em `interacoes` nunca foi exercido de ponta a
 * ponta contra a base (0 linhas ligadas a contato hoje) e nao ha constraint de
 * unicidade no banco — a idempotencia depende inteiramente da aplicacao. Ligar
 * a gravacao pela extensao antes de validar o fluxo no CRM arriscaria criar
 * duplicatas na primeira raspagem, no unico lugar onde o operador nao veria.
 *
 * Devolve o payload que SERIA gravado, para a UI mostrar exatamente o que esta
 * bloqueado — nunca um sucesso falso.
 */

// ---------------------------------------------------------------------------
// DETECÇÃO AUTOMÁTICA DE RELACIONAMENTO (convite/aceite) — regra comercial
// vive só aqui (content.js só observa a interface e manda o ESTADO
// OBSERVADO). Reaproveita: transicaoRelacionamentoValidaExt/
// verificacaoAceiteDevidaExt (linkedin-utils.js, espelho de atividades.ts/
// verificacoesAceite.ts), aplicarRegraFollowupPorStatus, e delega a
// transição em si à mesma RPC atômica crm_transicao_status_contato usada
// por handleUpdateStatus (migration 20260825220000) — nunca mais o par
// PATCH+POST best-effort de registrarTransicaoStatusExt.
// ---------------------------------------------------------------------------

/** Observabilidade do LOTE (~10 perfis) — contador leve em memória, nunca
 * persistido; reinicia depois de um período sem nenhuma observação nova.
 * Badge do ícone é visível em qualquer aba, independente de foco. */
const REL_LOTE_INATIVIDADE_MS = 2 * 60 * 1000;
let relLote = { desde: 0, sincronizados: 0, semAlteracao: 0, indeterminados: 0, erros: 0 };
const relPerfisNoLote = new Set();

function relAtualizarBadge() {
  const total = relPerfisNoLote.size;
  const concluidos = relLote.sincronizados + relLote.semAlteracao + relLote.indeterminados + relLote.erros;
  try {
    if (!chrome.action || total === 0) {
      if (chrome.action) chrome.action.setBadgeText({ text: "" });
      return;
    }
    chrome.action.setBadgeText({ text: `${concluidos}/${total}` });
    chrome.action.setBadgeBackgroundColor({ color: concluidos >= total ? "#1a7f37" : "#2b5cb8" });
  } catch {
    // chrome.action pode não existir no sandbox de teste — nunca lança.
  }
}

/** categoria: "sincronizados" | "semAlteracao" | "indeterminados" | "erros". */
function relRegistrarResultado(contatoId, categoria) {
  const agora = Date.now();
  if (agora - relLote.desde > REL_LOTE_INATIVIDADE_MS) {
    relLote = { desde: agora, sincronizados: 0, semAlteracao: 0, indeterminados: 0, erros: 0 };
    relPerfisNoLote.clear();
  }
  relLote.desde = agora;
  relPerfisNoLote.add(contatoId);
  relLote[categoria] = (relLote[categoria] || 0) + 1;
  relAtualizarBadge();
}

/**
 * Transição de status protegida por compare-and-swap (mesmo padrão
 * documentado em src/lib/crm/historico.ts:atualizarContatoComTransicaoStatus
 * — PATCH condicionado a `status=eq.<statusAnterior>`, 0 linhas devolvidas =
 * outra ação já mudou o contato entre a leitura e agora, nunca sobrescreve).
 * Só chamada depois de transicaoRelacionamentoValidaExt confirmar que a
 * transição é uma das duas que esta detecção pode legitimamente propor.
 */
async function handleTransicaoRelacionamento(id, statusAnterior, novoStatus, dataPrimeiraAbordagemAnterior, empresaId, responsavelId) {
  const patch = { status: novoStatus };
  const followup = aplicarRegraFollowupPorStatus(statusAnterior, novoStatus, hojeISO());
  if (followup !== undefined) patch.proximo_followup = followup;
  if (!dataPrimeiraAbordagemAnterior && statusIndicaAbordagem(novoStatus)) {
    patch.data_primeira_abordagem = hojeISO();
  }

  // ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico
  // operacional): CAS + histórico viram UMA transação Postgres via
  // crm_transicao_status_contato (migration 20260825220000, homologada
  // contra o banco real). Substitui o par PATCH(CAS via query string)+POST
  // best-effort anterior.
  const rpcResp = await supabaseRequest("rpc/crm_transicao_status_contato", {
    method: "POST",
    body: {
      p_contato_id: id,
      p_patch: patch,
      p_status_anterior: statusAnterior,
      p_status_novo: novoStatus,
      p_empresa_id: empresaId ?? null,
      p_origem_alteracao: "extensao_linkedin",
      p_responsavel_id: responsavelId ?? null,
    },
  });
  if (!rpcResp.ok) {
    const ehConcorrencia = /CONCORRENCIA/.test(String(rpcResp.message || ""));
    if (ehConcorrencia) {
      // CAS perdeu a corrida — outra ação (manual ou outra aba) já mudou o
      // status entre a leitura e agora. Nunca é erro técnico nem sobrescreve;
      // é exatamente o comportamento esperado de concorrência segura.
      await logExtensionEvent({ action: "SYNC_RELATIONSHIP_OBSERVATION", result: "not_confirmed", code: "CONCORRENCIA" });
      relRegistrarResultado(id, "semAlteracao");
      return { ok: true, acao: "sem_alteracao" };
    }
    await logExtensionEvent({ action: "SYNC_RELATIONSHIP_OBSERVATION", result: "error", code: rpcResp.code });
    relRegistrarResultado(id, "erros");
    return rpcResp;
  }
  const confirmado = rpcResp.data.contato;

  await logExtensionEvent({
    action: "SYNC_RELATIONSHIP_OBSERVATION",
    result: "updated",
    code: novoStatus === "Conectado" ? "TRANSICAO_CONECTADO" : "TRANSICAO_CONVITE_ENVIADO",
  });
  relRegistrarResultado(id, "sincronizados");
  return {
    ok: true,
    acao: novoStatus === "Conectado" ? "transicao_conectado" : "transicao_convite_enviado",
    contact: confirmado,
  };
}

/**
 * Ponto de entrada — recebe só o ESTADO OBSERVADO pelo content script
 * (CONNECTED | INVITATION_PENDING; CONNECT_AVAILABLE/UNKNOWN nunca chegam
 * aqui, o content script só envia depois de confiança CONFIRMED). Decide
 * QUE regra comercial se aplica — nunca o contrário.
 */
async function handleSyncRelationshipObservation(msg) {
  const id = msg && msg.id;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }
  const statusAtual = typeof msg.statusAtual === "string" ? msg.statusAtual : "";
  const observado = msg.observado;
  const verificacoesConvite = Number(msg.verificacoesConvite) || 0;
  const proximoFollowup = typeof msg.proximoFollowup === "string" ? msg.proximoFollowup : null;
  const dataPrimeiraAbordagemAnterior = typeof msg.dataPrimeiraAbordagem === "string" ? msg.dataPrimeiraAbordagem : null;
  const empresaId = msg.empresaId ?? null;
  const responsavelId = msg.responsavelId ?? null;

  if (observado === "CONNECTED") {
    if (transicaoRelacionamentoValidaExt(statusAtual, "Conectado")) {
      return handleTransicaoRelacionamento(id, statusAtual, "Conectado", dataPrimeiraAbordagemAnterior, empresaId, responsavelId);
    }
    // Fora do universo (já Conectado, já avançou mais, ou família
    // agendamento) — NO-OP, nunca rebaixa nem reconfirma o que já é fato.
    relRegistrarResultado(id, "semAlteracao");
    return { ok: true, acao: "sem_alteracao" };
  }

  if (observado === "INVITATION_PENDING") {
    if (transicaoRelacionamentoValidaExt(statusAtual, "Convite enviado")) {
      return handleTransicaoRelacionamento(id, statusAtual, "Convite enviado", dataPrimeiraAbordagemAnterior, empresaId, responsavelId);
    }
    // Já está na família convite ("Convite enviado"/"Não aceitou") — só
    // registra "ainda sem retorno" se a verificação estiver REALMENTE devida
    // (nunca por frequência de observação — abrir a mesma aba 5x no mesmo
    // dia não pode queimar as 2 verificações permitidas).
    const contatoParaChecagem = { status: statusAtual, verificacoes_convite: verificacoesConvite, proximo_followup: proximoFollowup };
    if (verificacaoAceiteDevidaExt(contatoParaChecagem)) {
      const resultado = await handleRegistrarVerificacaoAceite({
        id,
        status: statusAtual,
        contagemAtual: verificacoesConvite,
        // Mesmo proximo_followup já lido acima (linha 2191) — a detecção
        // automática também precisa do "prazo anterior" para o registro
        // histórico, sem 2ª consulta.
        proximoFollowupAtual: proximoFollowup,
        empresaId,
        responsavelId,
      });
      relRegistrarResultado(id, resultado.ok ? "sincronizados" : "erros");
      return resultado.ok ? { ...resultado, acao: "verificacao_registrada" } : resultado;
    }
    relRegistrarResultado(id, "semAlteracao");
    return { ok: true, acao: "sem_alteracao" };
  }

  relRegistrarResultado(id, "semAlteracao");
  return { ok: true, acao: "sem_alteracao" };
}

async function handleRegistrarInteracao(msg) {
  const preparado = prepararRegistroInteracaoExt({
    contatoId: msg && msg.contatoId,
    empresaId: msg && msg.empresaId,
    tipo: msg && msg.tipo,
    data: msg && msg.data,
    canal: msg && msg.canal,
    resumo: msg && msg.resumo,
    proximaAcao: msg && msg.proximaAcao,
    proximoFollowup: msg && msg.proximoFollowup,
    responsavelId: msg && msg.responsavelId,
    dataInformadaPeloUsuario: Boolean(msg && msg.dataInformadaPeloUsuario),
  });
  if (!preparado.ok) {
    return { ok: false, code: "INVALID_PAYLOAD", campo: preparado.campo, message: preparado.erro };
  }
  if (!EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL) {
    await logExtensionEvent({
      action: "REGISTRAR_INTERACAO",
      result: "blocked",
      code: "GRAVACAO_DESABILITADA",
    });
    return {
      ok: false,
      code: "GRAVACAO_DESABILITADA",
      message:
        "Registro de interação pela extensão ainda não está liberado — o fluxo de gravação precisa ser validado no CRM primeiro. Registre pelo CRM.",
      payloadPrevisto: preparado.payload,
      chaveIdempotencia: preparado.chaveIdempotencia,
    };
  }
  // Caminho de gravacao real fica deliberadamente ausente ate a liberacao.
  return { ok: false, code: "GRAVACAO_DESABILITADA", message: "Fluxo não habilitado." };
}

async function handleUpdateContactFields(msg) {
  const id = msg.id;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }

  const patch = {};
  // Mesma validação da criação — nunca grava um valor de área fora de
  // AREAS_OFICIAIS (achado da auditoria de classificação multilíngue).
  if (msg.area !== undefined) patch.area = isAreaOficial(msg.area) ? msg.area : null;
  // Senioridade: mesma validacao da area — nunca grava valor fora da lista
  // oficial gerada do CRM (MC_SENIORIDADES). `fonte` NAO e editavel por aqui de
  // proposito: origem do lead e definida na entrada (importacao/PRM) e
  // reescreve-la pelo painel do LinkedIn falsificaria a procedencia comercial.
  if (msg.senioridade !== undefined) {
    patch.senioridade = MC_SENIORIDADES.indexOf(msg.senioridade) !== -1 ? msg.senioridade : null;
  }
  if (msg.empresaId !== undefined) patch.empresa_id = msg.empresaId || null;
  if (msg.responsavelId !== undefined) patch.responsavel_id = msg.responsavelId || null;
  if (msg.proximoFollowup !== undefined) {
    if (msg.proximoFollowup && !/^\d{4}-\d{2}-\d{2}$/.test(msg.proximoFollowup)) {
      return { ok: false, code: "INVALID_PAYLOAD", message: "Data de follow-up inválida (formato esperado: AAAA-MM-DD)." };
    }
    patch.proximo_followup = msg.proximoFollowup || null;
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Nenhum campo reconhecido para atualizar." };
  }

  const path = `contatos?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
  const patchResp = await supabaseRequest(path, { method: "PATCH", body: patch });
  if (!patchResp.ok) {
    await logExtensionEvent({ action: "UPDATE_CONTACT_FIELDS", result: "error", code: patchResp.code });
    return patchResp;
  }
  const confirmado = Array.isArray(patchResp.data) ? patchResp.data[0] : null;
  if (!confirmado) {
    await logExtensionEvent({
      action: "UPDATE_CONTACT_FIELDS",
      result: "not_confirmed",
      code: "UPDATE_NOT_CONFIRMED",
    });
    return {
      ok: false,
      code: "UPDATE_NOT_CONFIRMED",
      message: "A atualização não foi confirmada pelo CRM.",
    };
  }

  await logExtensionEvent({ action: "UPDATE_CONTACT_FIELDS", result: "updated", code: "CONTACT_UPDATED" });
  return {
    ok: true,
    contact: confirmado,
    code: "CONTACT_UPDATED",
    message: "Contato atualizado e confirmado no CRM.",
  };
}

/**
 * Ação explícita do painel "Sincronizar LinkedIn" (Seção 9 do pedido) — só
 * chamada após confirmação do usuário (nunca automática). Preenche SOMENTE o
 * LinkedIn ausente ou o linkedin_normalizado ausente; nunca mescla contatos;
 * nunca altera empresa/status/prioridade/responsável; nunca substitui um
 * LinkedIn DIFERENTE já cadastrado (recusa com LINKEDIN_CONFLICT nesse caso,
 * sem tocar no banco). Usa a mesma chave publicável de sempre — nunca
 * service_role — e por isso respeita as mesmas políticas de RLS de qualquer
 * outra escrita da extensão.
 */
async function handleSyncLinkedin(msg) {
  const id = msg.id;
  if (!id || typeof id !== "string") {
    return { ok: false, code: "INVALID_PAYLOAD", message: "Contato inválido." };
  }
  const normalized = normalizeLinkedinUrl(msg.linkedinUrl);
  const slug = normalized ? extrairSlugLinkedin(normalized) : null;
  if (!normalized || !slug) {
    return {
      ok: false,
      code: "PROFILE_INVALID",
      message: "Esta página não é um perfil de pessoa do LinkedIn.",
    };
  }

  // Relê o estado ATUAL do contato antes de decidir o patch — nunca confia
  // no que o painel já tinha em memória (pode estar desatualizado).
  const atualResp = await supabaseRequest(
    `contatos?id=eq.${encodeURIComponent(id)}&select=id,linkedin,linkedin_normalizado`,
  );
  if (!atualResp.ok) return atualResp;
  const atual = Array.isArray(atualResp.data) ? atualResp.data[0] : null;
  if (!atual) {
    return { ok: false, code: "CONTACT_NOT_FOUND", message: "Contato não encontrado no CRM." };
  }

  // Um linkedin já cadastrado que normaliza para um slug DIFERENTE (ou que
  // nem é uma URL de perfil reconhecível) nunca é sobrescrito — trata como
  // conflito e deixa a decisão para revisão manual no CRM.
  const slugAtual = extrairSlugLinkedin(atual.linkedin);
  if (atual.linkedin && slugAtual !== slug) {
    return {
      ok: false,
      code: "LINKEDIN_CONFLICT",
      message: "Este contato já tem um LinkedIn diferente cadastrado.",
    };
  }

  const patch = {};
  if (!atual.linkedin) patch.linkedin = normalized;
  if (!atual.linkedin_normalizado) patch.linkedin_normalizado = slug;

  const path = `contatos?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(CONTATOS_SELECT)}`;
  if (Object.keys(patch).length === 0) {
    // Já sincronizado (corrida com outra aba/sincronização anterior) — só confirma.
    const resp = await supabaseRequest(path);
    if (!resp.ok) return resp;
    const contato = Array.isArray(resp.data) ? resp.data[0] : null;
    return { ok: true, contact: contato, code: "CONTACT_ALREADY_SYNCED" };
  }

  const patchResp = await supabaseRequest(path, { method: "PATCH", body: patch });
  if (!patchResp.ok) {
    await logExtensionEvent({ action: "SYNC_LINKEDIN_AND_OPEN", result: "error", code: patchResp.code });
    return patchResp;
  }
  const confirmado = Array.isArray(patchResp.data) ? patchResp.data[0] : null;
  if (!confirmado) {
    await logExtensionEvent({ action: "SYNC_LINKEDIN_AND_OPEN", result: "not_confirmed", code: "UPDATE_NOT_CONFIRMED" });
    return { ok: false, code: "UPDATE_NOT_CONFIRMED", message: "A sincronização não foi confirmada pelo CRM." };
  }
  await logExtensionEvent({ action: "SYNC_LINKEDIN_AND_OPEN", result: "updated", code: "LINKEDIN_SYNCED" });
  return { ok: true, contact: confirmado, code: "LINKEDIN_SYNCED", message: "LinkedIn sincronizado no CRM." };
}

// ---------------------------------------------------------------------------
// Roteamento de mensagens
// ---------------------------------------------------------------------------
/**
 * Abre a página de Opções (onde fica o login) a pedido do content script.
 *
 * CAUSA RAIZ do bug "clicar em 'Abrir configurações' não abre nada":
 * `chrome.runtime.openOptionsPage()` NÃO existe em content script. Content
 * script só recebe um subconjunto de `chrome.runtime` (`sendMessage`,
 * `connect`, `getURL`, `getManifest`, `id`, `onMessage`, `onConnect`) — a
 * chamada era `undefined` e lançava TypeError, então o clique não fazia nada.
 * Só um contexto de extensão (service worker, options, popup) pode abrir a
 * página de opções, por isso isto vive aqui e o painel manda mensagem.
 *
 * Fallback: se `openOptionsPage` falhar (ou não existir por algum motivo),
 * abre `options.html` numa aba nova — o usuário nunca fica sem caminho para
 * o login, que é justamente o que ele precisa quando esse erro aparece.
 */
async function handleOpenOptionsPage() {
  try {
    if (typeof chrome.runtime.openOptionsPage === "function") {
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    }
    throw new Error("openOptionsPage indisponível");
  } catch (err) {
    logDiag("BACKGROUND", "openOptionsPage falhou, abrindo options.html em aba", err);
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL("options.html") });
      return { ok: true, viaAba: true };
    } catch (err2) {
      return {
        ok: false,
        code: "OPTIONS_PAGE_FAILED",
        message: "Não foi possível abrir as configurações. Abra pelo ícone da extensão > Opções.",
        detail: String(err2 && err2.message ? err2.message : err2),
      };
    }
  }
}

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
    case "UPDATE_CONTACT_PRIORIDADE":
      return handleUpdatePrioridade(msg);
    case "REAGENDAR_FOLLOWUP":
      return handleReagendarFollowup(msg);
    case "UPDATE_CONTACT_OBSERVACOES":
      return handleUpdateObservacoes(msg);
    case "GET_CONTACT_JOURNEY":
      return handleGetContactJourney(msg);
    case "REGISTRAR_VERIFICACAO_ACEITE":
      return handleRegistrarVerificacaoAceite(msg);
    case "GET_MODELOS_MENSAGEM_OVERRIDES":
      return handleGetModelosMensagemOverrides();
    case "SAVE_MODELO_MENSAGEM_OVERRIDE":
      return handleSaveModeloMensagemOverride(msg);
    case "RESTORE_MODELO_MENSAGEM_PADRAO":
      return handleRestoreModeloMensagemPadrao(msg);
    case "SYNC_RELATIONSHIP_OBSERVATION":
      return handleSyncRelationshipObservation(msg);
    case "REGISTRAR_INTERACAO":
      return handleRegistrarInteracao(msg);
    case "UPDATE_CONTACT_FIELDS":
      return handleUpdateContactFields(msg);
    case "SYNC_LINKEDIN_AND_OPEN":
      return handleSyncLinkedin(msg);
    case "LIST_EMPRESAS":
      // `msg.forcar` chega quando o painel ABRE o seletor — ignora o TTL.
      return handleListEmpresas(msg);
    case "LIST_RESPONSAVEIS":
      return handleListResponsaveis(msg);
    case "GET_EXTENSION_CONFIG":
      return handleGetConfig();
    case "SAVE_EXTENSION_CONFIG":
      return handleSaveConfig(msg);
    case "RESET_EXTENSION_CONFIG":
      return handleResetConfig();
    case "TEST_SUPABASE_CONNECTION":
      return handleTestConnection();
    case "AUTH_SIGN_IN":
      return handleAuthSignIn(msg);
    case "AUTH_SIGN_OUT":
      return handleAuthSignOut();
    case "AUTH_GET_STATUS":
      return handleAuthGetStatus();
    case "OPEN_OPTIONS_PAGE":
      return handleOpenOptionsPage();
    default:
      return {
        ok: false,
        code: "INVALID_PAYLOAD",
        message: `Tipo de mensagem desconhecido: ${msg.type}`,
      };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Defesa em profundidade (achado da auditoria de segurança): sem
  // `externally_connectable` no manifest, uma página externa já não consegue
  // alcançar este listener hoje — mas confirmar `sender.id` explicitamente
  // custa zero e protege contra uma futura mudança de manifest que abra essa
  // superfície sem que este arquivo seja revisado de novo.
  if (!sender || sender.id !== chrome.runtime.id) return undefined;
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

// ---------------------------------------------------------------------------
// Injeção programática de fallback (auditoria "extensão não aparece no
// LinkedIn") — a injeção declarativa (content_scripts no manifest) continua
// sendo o caminho principal; isto aqui cobre os casos em que ela não rodou
// por algum motivo (extensão instalada/atualizada com a aba já aberta,
// content script que travou antes de terminar de carregar, etc.). NUNCA
// injeta duas vezes: sempre confirma com um PING antes.
// ---------------------------------------------------------------------------

/** Envia {type:"EC_CRM_PING"} para o content script da aba — resolve
 * {ok:false} (nunca rejeita) se não houver receptor (chrome.runtime.lastError)
 * ou se a aba não responder, nunca lança para quem chama. */
function pingTab(tabId) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, { type: "EC_CRM_PING" }, (resposta) => {
        if (chrome.runtime.lastError || !resposta) {
          resolve({ ok: false });
          return;
        }
        resolve(resposta);
      });
    } catch {
      resolve({ ok: false });
    }
  });
}

/**
 * Garante que o content script da MineOps está ativo na aba `tabId` (URL já
 * confirmada como perfil de pessoa do LinkedIn) — PING primeiro; só injeta
 * programaticamente (chrome.scripting) se não houver resposta. A injeção
 * DECLARATIVA (content_scripts do manifest, incluindo "css": ["panel.css"])
 * só roda em carregamentos de página novos — a injeção programática abaixo
 * cobre abas que já estavam abertas antes da extensão iniciar/atualizar, e
 * por isso insere o CSS explicitamente também (chrome.scripting.insertCSS):
 * diferente da injeção declarativa, executeScript() NUNCA aplica o "css" do
 * manifest sozinho — sem este insertCSS, o botão injetado programaticamente
 * apareceria sem nenhum estilo (mesma classe de bug corrigida nesta tarefa
 * para o caminho declarativo).
 */
async function ensureLinkedInContentScript(tabId, url) {
  const normalized = normalizeLinkedinUrl(url);
  if (!normalized) {
    logDiag("BACKGROUND", "URL não é perfil de pessoa do LinkedIn — não injeta", url);
    return { ok: false, code: "PROFILE_INVALID" };
  }

  const primeiroPing = await pingTab(tabId);
  if (primeiroPing.ok) {
    logDiag("BACKGROUND", "content script já ativo nesta aba — nenhuma injeção necessária", tabId);
    return { ok: true, jaAtivo: true };
  }

  logDiag("BACKGROUND", "sem resposta ao PING — injetando programaticamente", tabId);
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["panel.css"] });
  } catch (err) {
    // Nunca bloqueia a injeção do JS por isto — sem CSS o botão ainda aparece
    // (só sem estilo), o que já é infinitamente melhor que não aparecer.
    logDiag("BACKGROUND", "falha ao injetar panel.css via chrome.scripting.insertCSS (seguindo sem CSS)", err && err.message);
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["linkedin-utils.js", "content.js"],
    });
  } catch (err) {
    logDiag("BACKGROUND", "falha ao injetar via chrome.scripting.executeScript", err && err.message);
    return { ok: false, code: "INJECT_FAILED", message: String(err && err.message ? err.message : err) };
  }

  const segundoPing = await pingTab(tabId);
  if (segundoPing.ok) {
    logDiag("BACKGROUND", "injeção programática confirmada por PING", tabId);
    return { ok: true, jaAtivo: false, injetado: true };
  }
  logDiag("BACKGROUND", "injeção programática executou, mas a aba não respondeu ao PING", tabId);
  return { ok: false, code: "INJECT_NO_RESPONSE" };
}

/** Varre as abas do LinkedIn já abertas (chamado em onInstalled/onStartup —
 * a injeção declarativa só roda em NOVOS carregamentos de página, nunca em
 * abas já abertas antes da extensão ser instalada/atualizada). */
async function ensureAllOpenLinkedinTabs() {
  try {
    const abas = await chrome.tabs.query({
      url: ["https://www.linkedin.com/*", "https://*.linkedin.com/*"],
    });
    logDiag("BACKGROUND", `${abas.length} aba(s) do LinkedIn já aberta(s) — verificando cada uma`);
    for (const aba of abas) {
      if (aba.id != null && aba.url) ensureLinkedInContentScript(aba.id, aba.url);
    }
  } catch (err) {
    logDiag("BACKGROUND", "falha ao enumerar abas do LinkedIn", err && err.message);
  }
}

// Página termina de carregar (F5, navegação completa por URL nova, etc.).
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab && tab.url) {
    ensureLinkedInContentScript(tabId, tab.url);
  }
});

// Usuário troca de aba — cobre o caso de uma aba do LinkedIn que já estava
// aberta (e cujo content script pode ter falhado ao iniciar) ganhar foco.
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.url) ensureLinkedInContentScript(tabId, tab.url);
  } catch (err) {
    logDiag("BACKGROUND", "onActivated: falha ao ler a aba", err && err.message);
  }
});

// Extensão instalada/atualizada, ou navegador reiniciado com abas do
// LinkedIn já abertas — a injeção declarativa do manifest só roda em
// carregamentos de página NOVOS a partir daqui, nunca retroativamente.
chrome.runtime.onInstalled.addListener(() => {
  logDiag("BACKGROUND", "onInstalled");
  ensureAllOpenLinkedinTabs();
});
chrome.runtime.onStartup.addListener(() => {
  logDiag("BACKGROUND", "onStartup");
  ensureAllOpenLinkedinTabs();
});

// Ícone da extensão: numa aba de perfil do LinkedIn, garante o content script
// e pede para abrir o painel — dá ao usuário uma forma manual de abrir a
// interface mesmo se a injeção automática (declarativa + fallback) falhar.
// Fora do LinkedIn (ou aba sem URL acessível), abre as opções — mesmo
// comportamento de antes nesse caso, sem popup separado.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id || !tab.url || !normalizeLinkedinUrl(tab.url)) {
    logDiag("BACKGROUND", "clique no ícone fora de um perfil do LinkedIn — abrindo opções");
    chrome.runtime.openOptionsPage();
    return;
  }
  const resultado = await ensureLinkedInContentScript(tab.id, tab.url);
  if (!resultado.ok) {
    logDiag("BACKGROUND", "clique no ícone: não foi possível garantir o content script", resultado);
    chrome.runtime.openOptionsPage();
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: "EC_CRM_OPEN_PANEL" }, () => {
    if (chrome.runtime.lastError) {
      logDiag("BACKGROUND", "clique no ícone: falha ao pedir abertura do painel", chrome.runtime.lastError.message);
    }
  });
});
