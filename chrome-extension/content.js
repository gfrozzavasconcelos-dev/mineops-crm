// ---------------------------------------------------------------------------
// Content script — roda em páginas do LinkedIn. Nunca fala com o Supabase
// diretamente: só extrai dados da página atual e troca mensagens com
// background.js. Depende de linkedin-utils.js (carregado antes, no manifest).
// ---------------------------------------------------------------------------

const FEEDBACK = {
  consultando: "Consultando CRM...",
  encontrado: "Contato encontrado no CRM.",
  naoEncontrado: "Contato não encontrado no CRM.",
  cadastrando: "Cadastrando contato...",
  cadastradoSucesso: "Contato cadastrado com sucesso.",
  jaCadastrado: "Contato já cadastrado no CRM.",
  atualizando: "Atualizando status...",
  statusConfirmado: "Status atualizado e confirmado no CRM.",
  erroPermissao: "Erro de permissão no Supabase. Verifique RLS/chave.",
  falhaConexao: "Falha de conexão. Tente novamente.",
};

const CODES_PERMISSAO = new Set([
  "SUPABASE_UNAUTHORIZED",
  "SUPABASE_FORBIDDEN_RLS",
  "SUPABASE_KEY_MISSING",
  "SUPABASE_NOT_CONFIGURED",
]);
const CODES_CONEXAO = new Set(["NETWORK_ERROR", "TIMEOUT"]);

const state = {
  panelOpen: false,
  busy: false,
  phase: "idle", // idle | loading | not_found | found | error
  message: "",
  extracted: null,
  contact: null,
  currentUrl: null,
};

let widgetRoot = null;

// ---------------------------------------------------------------------------
// Mensageria com o background
// ---------------------------------------------------------------------------
function enviarMensagem(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (resposta) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, code: "NETWORK_ERROR", message: chrome.runtime.lastError.message });
          return;
        }
        resolve(
          resposta || { ok: false, code: "NETWORK_ERROR", message: "Sem resposta do background." },
        );
      });
    } catch (err) {
      resolve({
        ok: false,
        code: "NETWORK_ERROR",
        message: String(err && err.message ? err.message : err),
      });
    }
  });
}

function mensagemDeErro(resp) {
  if (!resp) return FEEDBACK.falhaConexao;
  if (CODES_PERMISSAO.has(resp.code)) return FEEDBACK.erroPermissao;
  if (CODES_CONEXAO.has(resp.code)) return FEEDBACK.falhaConexao;
  return resp.message || FEEDBACK.falhaConexao;
}

// ---------------------------------------------------------------------------
// Extração defensiva dos dados visíveis do perfil atual
// ---------------------------------------------------------------------------
function limparEspacos(texto) {
  return (texto || "").replace(/\s+/g, " ").trim();
}

function extrairTexto(seletores) {
  for (const sel of seletores) {
    try {
      const el = document.querySelector(sel);
      const texto = el && el.textContent;
      if (texto && texto.trim()) return texto.trim();
    } catch {
      // seletor inválido/indisponível nesta versão do LinkedIn — tenta o próximo
    }
  }
  return "";
}

function extrairEmpresa() {
  const seletoresLink = [
    ".pv-text-details__right-panel a[href*='/company/']",
    "a[data-field='experience_company_logo']",
    "main a[href*='/company/']",
  ];
  for (const sel of seletoresLink) {
    try {
      const el = document.querySelector(sel);
      const texto = (el && (el.getAttribute("aria-label") || el.textContent)) || "";
      if (texto.trim()) return texto.trim();
    } catch {
      // segue tentando o próximo seletor
    }
  }
  return "";
}

function extractLinkedinProfileData() {
  const nome = extrairTexto([
    "h1.text-heading-xlarge",
    "h1[class*='text-heading-xlarge']",
    ".pv-text-details__left-panel h1",
    "main h1",
  ]);
  const cargo = extrairTexto([
    ".text-body-medium.break-words",
    ".pv-text-details__left-panel .text-body-medium",
    "[class*='text-body-medium'][class*='break-words']",
  ]);
  const empresa = extrairEmpresa();
  return {
    nome: limparEspacos(nome),
    cargo: limparEspacos(cargo),
    empresa: limparEspacos(empresa),
  };
}

// ---------------------------------------------------------------------------
// Widget (botão flutuante + painel) — criado uma vez, atualizado por render()
// ---------------------------------------------------------------------------
function garantirWidget() {
  if (widgetRoot) return widgetRoot;

  const root = document.createElement("div");
  root.id = "mineops-crm-widget";
  root.innerHTML = `
    <button id="mineops-crm-toggle" type="button" aria-label="Abrir MineOps CRM">CRM</button>
    <div id="mineops-crm-panel" hidden>
      <div id="mineops-crm-panel-header">
        <span>MineOps CRM</span>
        <button id="mineops-crm-close" type="button" aria-label="Fechar">&times;</button>
      </div>
      <div id="mineops-crm-panel-body"></div>
    </div>
  `;
  document.documentElement.appendChild(root);
  widgetRoot = root;

  root.querySelector("#mineops-crm-toggle").addEventListener("click", onToggleClick);
  root.querySelector("#mineops-crm-close").addEventListener("click", () => setPanelOpen(false));
  root.querySelector("#mineops-crm-panel-body").addEventListener("click", onPanelBodyClick);

  return root;
}

function setPanelOpen(open) {
  state.panelOpen = open;
  const painel = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel");
  if (painel) painel.hidden = !open;
}

function onToggleClick() {
  const abrirAgora = !state.panelOpen;
  setPanelOpen(abrirAgora);
  if (abrirAgora && state.phase === "idle") {
    consultarContatoAtual();
  }
}

function onPanelBodyClick(evento) {
  const alvo = evento.target.closest("[data-action]");
  if (!alvo || state.busy) return;
  const acao = alvo.getAttribute("data-action");

  if (acao === "consultar-novamente") {
    consultarContatoAtual();
    return;
  }
  if (acao === "cadastrar") {
    cadastrarContatoAtual();
    return;
  }
  if (acao && acao.startsWith("status:")) {
    const novoStatus = acao.slice("status:".length);
    atualizarStatusContatoAtual(novoStatus);
  }
}

// ---------------------------------------------------------------------------
// Render — produz o HTML do corpo do painel a partir do estado atual
// ---------------------------------------------------------------------------
function escapeHtml(texto) {
  return String(texto == null ? "" : texto).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
}

function formatarData(valor) {
  if (!valor) return "—";
  return valor;
}

function renderBotoesStatus(statusAtual) {
  return STATUS_OFICIAIS.map((s) => {
    const ativo = s === statusAtual;
    return `<button type="button" class="mineops-crm-status-btn${ativo ? " ativo" : ""}" data-action="status:${escapeHtml(s)}" ${state.busy ? "disabled" : ""}>${escapeHtml(s)}</button>`;
  }).join("");
}

function renderDadosExtraidos(extraido) {
  return `
    <div class="mineops-crm-campo"><span>Nome</span><strong>${escapeHtml(extraido.nome) || "—"}</strong></div>
    <div class="mineops-crm-campo"><span>Cargo</span><strong>${escapeHtml(extraido.cargo) || "—"}</strong></div>
    <div class="mineops-crm-campo"><span>Empresa</span><strong>${escapeHtml(extraido.empresa) || "—"}</strong></div>
    <div class="mineops-crm-campo"><span>LinkedIn</span><strong>${escapeHtml(extraido.linkedinUrl) || "—"}</strong></div>
  `;
}

function renderPanel() {
  const corpo = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel-body");
  if (!corpo) return;

  const msgHtml = state.message
    ? `<div class="mineops-crm-feedback">${escapeHtml(state.message)}</div>`
    : "";

  if (state.phase === "loading") {
    corpo.innerHTML = `${msgHtml}<div class="mineops-crm-loading">Consultando CRM...</div>`;
    return;
  }

  if (state.phase === "error") {
    corpo.innerHTML = `
      ${msgHtml}
      <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
    `;
    return;
  }

  if (state.phase === "not_found") {
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato não encontrado no CRM</div>
      ${renderDadosExtraidos(state.extracted || {})}
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="cadastrar" ${state.busy ? "disabled" : ""}>Cadastrar no CRM</button>
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
      </div>
    `;
    return;
  }

  if (state.phase === "found" && state.contact) {
    const c = state.contact;
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato já cadastrado no CRM</div>
      <div class="mineops-crm-campo"><span>Nome</span><strong>${escapeHtml(c.nome)}</strong></div>
      <div class="mineops-crm-campo"><span>Cargo</span><strong>${escapeHtml(c.cargo) || "—"}</strong></div>
      <div class="mineops-crm-campo"><span>Empresa</span><strong>${escapeHtml(c.empresa) || "—"}</strong></div>
      <div class="mineops-crm-campo"><span>LinkedIn</span><strong>${escapeHtml(c.linkedin) || "—"}</strong></div>
      <div class="mineops-crm-campo"><span>Status atual</span><strong>${escapeHtml(c.status)}</strong></div>
      <div class="mineops-crm-campo"><span>1ª abordagem</span><strong>${formatarData(c.data_primeira_abordagem)}</strong></div>
      <div class="mineops-crm-campo"><span>Próx. follow-up</span><strong>${formatarData(c.proximo_followup)}</strong></div>
      <div class="mineops-crm-status-lista">${renderBotoesStatus(c.status)}</div>
      <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
    `;
    return;
  }

  corpo.innerHTML = `${msgHtml}<div class="mineops-crm-loading">Abra o painel para consultar este perfil.</div>`;
}

// ---------------------------------------------------------------------------
// Ações
// ---------------------------------------------------------------------------
async function consultarContatoAtual() {
  if (state.busy) return;
  const linkedinUrl = normalizeLinkedinUrl(location.href);
  if (!linkedinUrl) return;

  state.busy = true;
  state.phase = "loading";
  state.message = FEEDBACK.consultando;
  renderPanel();

  const resp = await enviarMensagem({ type: "GET_CONTACT_BY_LINKEDIN", linkedinUrl });
  state.busy = false;

  if (!resp.ok) {
    state.phase = "error";
    state.message = mensagemDeErro(resp);
    renderPanel();
    return;
  }

  if (resp.found) {
    state.phase = "found";
    state.contact = resp.contact;
    state.message = FEEDBACK.encontrado;
  } else {
    state.phase = "not_found";
    state.contact = null;
    state.extracted = { ...extractLinkedinProfileData(), linkedinUrl };
    state.message = FEEDBACK.naoEncontrado;
  }
  renderPanel();
}

async function cadastrarContatoAtual() {
  if (state.busy || !state.extracted) return;
  const { nome, cargo, empresa, linkedinUrl } = state.extracted;

  state.busy = true;
  state.message = FEEDBACK.cadastrando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "CREATE_CONTACT_IF_NOT_EXISTS",
    nome,
    cargo,
    empresa,
    linkedinUrl,
  });
  state.busy = false;

  if (!resp.ok) {
    state.phase = "error";
    state.message = mensagemDeErro(resp);
    renderPanel();
    return;
  }

  if (resp.alreadyExists) {
    state.phase = "found";
    state.contact = resp.contact;
    state.message = FEEDBACK.jaCadastrado;
  } else {
    state.phase = "found";
    state.contact = resp.contact;
    state.message = FEEDBACK.cadastradoSucesso;
  }
  renderPanel();
}

async function atualizarStatusContatoAtual(novoStatus) {
  if (state.busy || !state.contact) return;
  if (novoStatus === state.contact.status) return; // no-op, já está nesse status

  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_STATUS",
    id: state.contact.id,
    status: novoStatus,
  });
  state.busy = false;

  if (!resp.ok) {
    state.phase = "error";
    state.message = mensagemDeErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.statusConfirmado;
  renderPanel();
}

// ---------------------------------------------------------------------------
// Detecção de perfil + navegação SPA do LinkedIn (sem reload completo)
// ---------------------------------------------------------------------------
function resetarEstadoParaNovoPerfil() {
  state.phase = "idle";
  state.message = "";
  state.extracted = null;
  state.contact = null;
}

function atualizarVisibilidadeBotao(ehPerfilValido) {
  const root = garantirWidget();
  root.style.display = ehPerfilValido ? "" : "none";
  if (!ehPerfilValido) setPanelOpen(false);
}

function onLocationChange() {
  const normalizado = normalizeLinkedinUrl(location.href);
  const mudouUrl = normalizado !== state.currentUrl;
  state.currentUrl = normalizado;

  atualizarVisibilidadeBotao(Boolean(normalizado));
  if (!normalizado) return;

  if (mudouUrl) {
    resetarEstadoParaNovoPerfil();
    renderPanel();
    // Se o painel já estava aberto ao navegar para outro perfil, consulta de novo.
    if (state.panelOpen) consultarContatoAtual();
  }
}

function iniciarObservacaoSpa() {
  let ultimaUrl = location.href;
  setInterval(() => {
    if (location.href !== ultimaUrl) {
      ultimaUrl = location.href;
      onLocationChange();
    }
  }, 800);
}

function iniciar() {
  garantirWidget();
  onLocationChange();
  iniciarObservacaoSpa();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", iniciar);
} else {
  iniciar();
}
