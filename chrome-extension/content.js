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
  atualizando: "Atualizando...",
  statusConfirmado: "Status atualizado e confirmado no CRM.",
  prioridadeConfirmada: "Prioridade atualizada e confirmada no CRM.",
  followupConfirmado: "Follow-up reagendado e confirmado no CRM.",
  observacoesSalvas: "Observações salvas e confirmadas no CRM.",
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

// Valor especial do seletor de empresa que representa "criar uma nova empresa
// com o nome detectado" — nunca colide com um UUID real.
const OPCAO_NOVA_EMPRESA = "__nova_empresa__";

const state = {
  panelOpen: false,
  minimizado: false,
  busy: false,
  phase: "idle", // idle | loading | not_found | found | error
  message: "",
  errorDetail: null,
  extracted: null,
  contact: null,
  currentUrl: null,
  empresas: [],
  empresasCarregadas: false,
  empresaEscolha: "", // "" = nenhuma | OPCAO_NOVA_EMPRESA | <uuid>
  prioridadeEscolha: "Média",
  crmAppUrl: "",
  // Observações — contato existente: draft local (null = sem edição, usa
  // contact.observacoes) e estado de exibição (nunca sobrescrito
  // automaticamente por outra ação, para nunca perder texto sendo digitado).
  observacoesEditadas: null,
  observacoesEstado: "salvo", // salvo | alterado | salvando | erro
  observacoesErro: null, // mensagem inline, não troca de fase (preserva o textarea)
  // Observações — formulário de cadastro (contato inexistente).
  observacoesNovoContato: "",
  // Duplicidade real de linkedin_normalizado (não é índice único — ver
  // background.js/buscarContatoPorLinkedin) — lista de contatos em conflito,
  // exibida na fase "duplicate". Nenhuma edição é permitida nesse estado.
  duplicateContacts: [],
  // true assim que o usuário edita manualmente Nome/Cargo no cadastro — a
  // partir daí a extração em segundo plano (tentarCompletarExtracao) nunca
  // mais sobrescreve o campo, mesmo que ache um valor "melhor" depois.
  extractionEditadoManualmente: false,
};

let widgetRoot = null;

// Incrementado a cada troca de perfil (resetarEstadoParaNovoPerfil). As ações
// assíncronas abaixo capturam o valor vigente antes do await e o comparam
// depois: se mudou, o usuário trocou de perfil enquanto a resposta estava a
// caminho, e ela é descartada — nunca aplicada ao perfil errado.
let requestGeneration = 0;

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

function aplicarErro(resp) {
  state.phase = "error";
  state.message = mensagemDeErro(resp);
  state.errorDetail = resp ? `${resp.code || "ERRO"}: ${resp.message || "sem detalhe"}` : null;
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
// Host único da extensão — nunca um segundo elemento, nunca um atributo em
// html/head/body. Tudo daqui pra frente (botão + painel) vive dentro de um
// Shadow DOM (mode "open"): o CSS do LinkedIn nunca alcança o painel, e o
// CSS do painel (panel.css, carregado via carregarEstiloPainel) nunca vaza
// para a página hospedeira — nenhum <link>/<style> é injetado no <head> real.
const HOST_ID = "mineops-crm-extension-root";

function carregarEstiloPainel(shadowRoot) {
  // fetch(chrome.runtime.getURL(...)) roda no mundo isolado do content script
  // (recurso da própria extensão) — não depende de web_accessible_resources
  // nem de injeção via content_scripts.css no manifest. Best-effort: se falhar
  // ou `fetch` não existir neste ambiente, o painel continua funcional, só
  // sem o CSS aplicado (nunca trava extração/consulta/cadastro por isso).
  if (typeof fetch !== "function" || !chrome.runtime || !chrome.runtime.getURL) return;
  fetch(chrome.runtime.getURL("panel.css"))
    .then((resp) => resp.text())
    .then((texto) => {
      const style = document.createElement("style");
      style.textContent = texto;
      shadowRoot.appendChild(style);
    })
    .catch(() => {});
}

function garantirWidget() {
  if (widgetRoot) return widgetRoot;

  // Defensivo (reinjeção acidental do content script, ex.: extensão recarregada
  // sem refresh da página): nunca deixa dois hosts, mesmo que widgetRoot em
  // memória tenha se perdido por algum motivo.
  if (typeof document.getElementById === "function") {
    const antigo = document.getElementById(HOST_ID);
    if (antigo && typeof antigo.remove === "function") antigo.remove();
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: "open" });
  carregarEstiloPainel(shadow);

  const root = document.createElement("div");
  root.id = "mineops-crm-widget";
  root.innerHTML = `
    <button id="mineops-crm-toggle" type="button" aria-label="Abrir MineOps CRM">CRM</button>
    <div id="mineops-crm-panel" hidden>
      <div id="mineops-crm-panel-header">
        <span>MineOps CRM</span>
        <div id="mineops-crm-panel-header-acoes">
          <button id="mineops-crm-minimizar" type="button" aria-label="Minimizar">&minus;</button>
          <button id="mineops-crm-close" type="button" aria-label="Fechar">&times;</button>
        </div>
      </div>
      <div id="mineops-crm-panel-body"></div>
    </div>
  `;
  shadow.appendChild(root);
  // Nunca document.documentElement — o host é filho de <body>, não de <html>.
  document.body.appendChild(host);
  widgetRoot = root;

  root.querySelector("#mineops-crm-toggle").addEventListener("click", onToggleClick);
  root.querySelector("#mineops-crm-close").addEventListener("click", () => setPanelOpen(false));
  root.querySelector("#mineops-crm-minimizar").addEventListener("click", onMinimizarClick);
  root.querySelector("#mineops-crm-panel-header").addEventListener("click", (ev) => {
    if (state.minimizado && !ev.target.closest("button")) onMinimizarClick();
  });
  root.querySelector("#mineops-crm-panel-body").addEventListener("click", onPanelBodyClick);
  root.querySelector("#mineops-crm-panel-body").addEventListener("change", onPanelBodyChange);
  root.querySelector("#mineops-crm-panel-body").addEventListener("input", onPanelBodyInput);

  return root;
}

function setPanelOpen(open) {
  state.panelOpen = open;
  if (open) state.minimizado = false;
  const painel = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel");
  if (painel) painel.hidden = !open;
  aplicarClasseMinimizado();
}

function onMinimizarClick() {
  state.minimizado = !state.minimizado;
  aplicarClasseMinimizado();
}

function aplicarClasseMinimizado() {
  const painel = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel");
  const corpo = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel-body");
  const btnMin = widgetRoot && widgetRoot.querySelector("#mineops-crm-minimizar");
  if (!painel || !corpo) return;
  corpo.hidden = state.minimizado;
  painel.classList.toggle("minimizado", state.minimizado);
  if (btnMin) btnMin.innerHTML = state.minimizado ? "&#9633;" : "&minus;";
}

function onToggleClick() {
  const abrirAgora = !state.panelOpen;
  setPanelOpen(abrirAgora);
  if (abrirAgora) {
    garantirEmpresasCarregadas();
    garantirCrmAppUrlCarregada();
    if (state.phase === "idle") consultarContatoAtual();
  }
}

function onPanelBodyClick(evento) {
  const alvo = evento.target.closest("[data-action]");
  if (!alvo) return;
  const acao = alvo.getAttribute("data-action");

  if (acao === "abrir-configuracoes") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (state.busy) return;

  if (acao === "consultar-novamente") {
    consultarContatoAtual();
    return;
  }
  if (acao === "cadastrar") {
    cadastrarContatoAtual();
    return;
  }
  if (acao === "reagendar") {
    reagendarFollowupContatoAtual();
    return;
  }
  if (acao === "salvar-observacoes") {
    salvarObservacoesContatoAtual();
    return;
  }
  if (acao && acao.startsWith("status:")) {
    const novoStatus = acao.slice("status:".length);
    atualizarStatusContatoAtual(novoStatus);
  }
}

function onPanelBodyChange(evento) {
  const alvo = evento.target;
  if (alvo.id === "mineops-crm-empresa-select") {
    state.empresaEscolha = alvo.value;
    renderPanel();
    return;
  }
  if (alvo.id === "mineops-crm-prioridade-select-novo") {
    state.prioridadeEscolha = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-prioridade-select" && state.contact) {
    alterarPrioridadeContatoAtual(alvo.value);
  }
}

// Digitar no textarea NUNCA aciona renderPanel() — reconstruiria o HTML e
// derrubaria o foco/cursor a cada tecla. Só atualiza o estado em memória e um
// indicador textual pontual, direto no DOM (sem rebuild da árvore).
function onPanelBodyInput(evento) {
  const alvo = evento.target;
  if (alvo.id === "mineops-crm-observacoes") {
    state.observacoesEditadas = alvo.value;
    const original = (state.contact && state.contact.observacoes) || "";
    state.observacoesEstado = alvo.value === original ? "salvo" : "alterado";
    state.observacoesErro = null;
    atualizarIndicadorObservacoes();
    return;
  }
  if (alvo.id === "mineops-crm-observacoes-novo") {
    state.observacoesNovoContato = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-nome-novo") {
    state.extractionEditadoManualmente = true;
    if (state.extracted) state.extracted.nome = alvo.value;
    atualizarBotaoCadastrar();
    return;
  }
  if (alvo.id === "mineops-crm-cargo-novo") {
    state.extractionEditadoManualmente = true;
    if (state.extracted) state.extracted.cargo = alvo.value;
  }
}

function atualizarIndicadorObservacoes() {
  const el = widgetRoot && widgetRoot.querySelector("#mineops-crm-obs-estado");
  if (el) el.textContent = rotuloEstadoObservacoes(state.observacoesEstado);
}

// Espelha o estado de "nome válido" no botão Cadastrar/aviso sem re-renderizar
// o painel inteiro (mesmo motivo do textarea de observações: um rebuild a
// cada tecla derrubaria o foco do campo).
function atualizarBotaoCadastrar() {
  if (!widgetRoot) return;
  const nomeValido = Boolean(
    state.extracted && state.extracted.nome && state.extracted.nome.trim(),
  );
  const botao = widgetRoot.querySelector('[data-action="cadastrar"]');
  const aviso = widgetRoot.querySelector("#mineops-crm-aviso-nome");
  if (botao) botao.disabled = state.busy || !nomeValido;
  if (aviso) aviso.hidden = nomeValido;
}

function rotuloEstadoObservacoes(estado) {
  if (estado === "alterado") return "Alterado";
  if (estado === "salvando") return "Salvando…";
  if (estado === "erro") return "Erro ao salvar";
  return "Salvo";
}

// ---------------------------------------------------------------------------
// Dados auxiliares (empresas, config) — carregados uma vez, reaproveitados
// entre trocas de perfil (não dependem do perfil aberto).
// ---------------------------------------------------------------------------
async function garantirEmpresasCarregadas() {
  if (state.empresasCarregadas) return;
  const resp = await enviarMensagem({ type: "LIST_EMPRESAS" });
  if (resp.ok) {
    state.empresas = resp.empresas || [];
    state.empresasCarregadas = true;
  }
}

async function garantirCrmAppUrlCarregada() {
  const resp = await enviarMensagem({ type: "GET_EXTENSION_CONFIG" });
  if (resp.ok) state.crmAppUrl = resp.crmAppUrl || "";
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
  // normalizarStatusParaExibicao: se o contato ainda tiver a grafia ANTIGA salva
  // (banco não migrado — "Mensagem enviada"/"Segunda mensagem enviada"), o botão
  // equivalente novo continua realçado como "ativo" em vez de nenhum bater.
  const statusExibicao = normalizarStatusParaExibicao(statusAtual);
  return STATUS_OFICIAIS.map((s) => {
    const ativo = s === statusExibicao;
    return `<button type="button" class="mineops-crm-status-btn${ativo ? " ativo" : ""}" data-action="status:${escapeHtml(s)}" ${state.busy ? "disabled" : ""}>${escapeHtml(s)}</button>`;
  }).join("");
}

function renderSelectPrioridade(id, valorAtual, disabled) {
  const opcoes = PRIORIDADE_OFICIAIS.map(
    (p) =>
      `<option value="${escapeHtml(p)}" ${p === valorAtual ? "selected" : ""}>${escapeHtml(p)}</option>`,
  ).join("");
  return `<select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>${opcoes}</select>`;
}

function renderSelectEmpresa(nomeDetectado) {
  const opcoesEmpresas = [...state.empresas]
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map(
      (e) =>
        `<option value="${escapeHtml(e.id)}" ${state.empresaEscolha === e.id ? "selected" : ""}>${escapeHtml(e.nome)}</option>`,
    )
    .join("");
  const opcaoNova = nomeDetectado
    ? `<option value="${OPCAO_NOVA_EMPRESA}" ${state.empresaEscolha === OPCAO_NOVA_EMPRESA ? "selected" : ""}>+ Criar nova empresa: ${escapeHtml(nomeDetectado)}</option>`
    : "";
  return `
    <select id="mineops-crm-empresa-select" class="mineops-crm-select" ${state.busy ? "disabled" : ""}>
      <option value="" ${state.empresaEscolha === "" ? "selected" : ""}>— Nenhuma empresa —</option>
      ${opcaoNova}
      ${opcoesEmpresas}
    </select>
    ${
      state.empresaEscolha === OPCAO_NOVA_EMPRESA
        ? `<div class="mineops-crm-aviso">Uma nova empresa "${escapeHtml(nomeDetectado)}" será criada e vinculada a este contato.</div>`
        : ""
    }
  `;
}

const PLACEHOLDER_OBSERVACOES =
  "Registre contexto, interesse, próximos passos ou informações relevantes.";

/** Valor a exibir no textarea de um contato EXISTENTE — prefere o draft local
 * não salvo (observacoesEditadas) sobre o valor do servidor, para nunca
 * perder uma edição em andamento quando o painel é re-renderizado por causa
 * de outra ação (status, prioridade, reagendar, etc.). */
function valorObservacoesAtual(contact) {
  if (state.observacoesEditadas !== null) return state.observacoesEditadas;
  return (contact && contact.observacoes) || "";
}

function renderTextareaObservacoes({ id, valor, disabled }) {
  // Conteúdo escapado (nunca innerHTML de texto não confiável) — trata
  // observações sempre como texto puro, mesmo que contenha HTML digitado.
  return `<textarea id="${id}" class="mineops-crm-textarea" placeholder="${escapeHtml(PLACEHOLDER_OBSERVACOES)}" ${disabled ? "disabled" : ""}>${escapeHtml(valor)}</textarea>`;
}

/** true só quando crmAppUrl é uma URL http(s) sintaticamente válida — nunca
 * monta um href quebrado a partir de um valor salvo incorretamente. */
function crmAppUrlValida() {
  if (!state.crmAppUrl) return false;
  try {
    const u = new URL(state.crmAppUrl);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function renderLinkAbrirNoCrm(contatoId) {
  if (!crmAppUrlValida()) {
    return `
      <div class="mineops-crm-aviso">
        URL do CRM não configurada ou inválida — "Abrir no CRM" desabilitado.
        <button type="button" class="mineops-crm-btn-secundario" data-action="abrir-configuracoes">Abrir configurações</button>
      </div>
    `;
  }
  const href = `${state.crmAppUrl.replace(/\/+$/, "")}/contatos/${encodeURIComponent(contatoId)}`;
  return `<a class="mineops-crm-link-crm" href="${escapeHtml(href)}" target="_blank" rel="noreferrer">Abrir no CRM ↗</a>`;
}

function renderErro() {
  return `
    <div class="mineops-crm-feedback erro">${escapeHtml(state.message)}</div>
    ${
      state.errorDetail
        ? `<details class="mineops-crm-detalhe-tecnico"><summary>Detalhe técnico</summary>${escapeHtml(state.errorDetail)}</details>`
        : ""
    }
    <div class="mineops-crm-acoes">
      <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Tentar novamente</button>
      <button type="button" class="mineops-crm-btn-secundario" data-action="abrir-configuracoes">Abrir configurações</button>
    </div>
  `;
}

function renderPanel() {
  const corpo = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel-body");
  if (!corpo) return;

  if (state.phase === "loading") {
    corpo.innerHTML = `<div class="mineops-crm-loading">Consultando CRM...</div>`;
    return;
  }

  if (state.phase === "error") {
    corpo.innerHTML = renderErro();
    return;
  }

  const msgHtml = state.message
    ? `<div class="mineops-crm-feedback">${escapeHtml(state.message)}</div>`
    : "";

  if (state.phase === "not_found") {
    const extraido = state.extracted || {};
    const nomeValido = Boolean(extraido.nome && extraido.nome.trim());
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato não encontrado no CRM</div>
      <label class="mineops-crm-label">Nome</label>
      <input type="text" id="mineops-crm-nome-novo" class="mineops-crm-select" value="${escapeHtml(extraido.nome)}" ${state.busy ? "disabled" : ""} />
      <label class="mineops-crm-label">Cargo</label>
      <input type="text" id="mineops-crm-cargo-novo" class="mineops-crm-select" value="${escapeHtml(extraido.cargo)}" ${state.busy ? "disabled" : ""} />
      <div class="mineops-crm-campo"><span>LinkedIn</span><strong>${escapeHtml(extraido.linkedinUrl) || "—"}</strong></div>
      <label class="mineops-crm-label">Empresa</label>
      ${renderSelectEmpresa(extraido.empresa)}
      <label class="mineops-crm-label">Prioridade</label>
      ${renderSelectPrioridade("mineops-crm-prioridade-select-novo", state.prioridadeEscolha, state.busy)}
      <div class="mineops-crm-campo"><span>Status inicial</span><strong>Não abordado</strong></div>
      <label class="mineops-crm-label">Observações</label>
      ${renderTextareaObservacoes({ id: "mineops-crm-observacoes-novo", valor: state.observacoesNovoContato, disabled: state.busy })}
      <div id="mineops-crm-aviso-nome" class="mineops-crm-aviso mineops-crm-aviso-erro" ${nomeValido ? "hidden" : ""}>Nome não encontrado automaticamente — preencha manualmente para cadastrar.</div>
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="cadastrar" ${state.busy || !nomeValido ? "disabled" : ""}>Cadastrar no CRM</button>
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
      </div>
    `;
    return;
  }

  if (state.phase === "duplicate") {
    const itens = state.duplicateContacts
      .map(
        (c) => `
      <div class="mineops-crm-campo">
        <span>${escapeHtml(c.nome)} — ${escapeHtml(c.cargo) || "—"}</span>
      </div>
      ${renderLinkAbrirNoCrm(c.id)}
    `,
      )
      .join("");
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Duplicidade encontrada no CRM</div>
      <div class="mineops-crm-aviso mineops-crm-aviso-erro">
        Este LinkedIn corresponde a mais de um contato cadastrado no CRM.
        Nenhuma edição é permitida por aqui — abra cada registro no CRM e
        resolva a duplicidade manualmente antes de continuar.
      </div>
      ${itens}
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
      </div>
    `;
    return;
  }

  if (state.phase === "found" && state.contact) {
    const c = state.contact;
    const nomeEmpresa = c.empresas && c.empresas.nome ? c.empresas.nome : "—";
    const nomeResponsavel = c.responsaveis && c.responsaveis.nome ? c.responsaveis.nome : "—";
    const rotuloReagendar = getRotuloReagendarCadencia(c.status);
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato no CRM</div>
      <div class="mineops-crm-campo"><span>Nome</span><strong>${escapeHtml(c.nome)}</strong></div>
      <div class="mineops-crm-campo"><span>Cargo</span><strong>${escapeHtml(c.cargo) || "—"}</strong></div>
      <div class="mineops-crm-campo"><span>Empresa</span><strong>${escapeHtml(nomeEmpresa)}</strong></div>
      <div class="mineops-crm-campo"><span>Responsável</span><strong>${escapeHtml(nomeResponsavel)}</strong></div>
      <div class="mineops-crm-campo"><span>Próx. follow-up</span><strong>${formatarData(c.proximo_followup)}</strong></div>
      <label class="mineops-crm-label">Prioridade</label>
      ${renderSelectPrioridade("mineops-crm-prioridade-select", c.prioridade, state.busy)}
      <label class="mineops-crm-label">Status</label>
      <div class="mineops-crm-status-lista">${renderBotoesStatus(c.status)}</div>
      <label class="mineops-crm-label">
        Observações
        <span id="mineops-crm-obs-estado" class="mineops-crm-obs-estado">${escapeHtml(rotuloEstadoObservacoes(state.observacoesEstado))}</span>
      </label>
      ${renderTextareaObservacoes({ id: "mineops-crm-observacoes", valor: valorObservacoesAtual(c), disabled: state.busy })}
      ${state.observacoesEstado === "erro" && state.observacoesErro ? `<div class="mineops-crm-aviso mineops-crm-aviso-erro">${escapeHtml(state.observacoesErro)}</div>` : ""}
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="salvar-observacoes" ${state.busy ? "disabled" : ""}>Salvar</button>
        ${rotuloReagendar ? `<button type="button" class="mineops-crm-btn-secundario" data-action="reagendar" ${state.busy ? "disabled" : ""}>${escapeHtml(rotuloReagendar)}</button>` : ""}
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
        ${renderLinkAbrirNoCrm(c.id)}
      </div>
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

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.phase = "loading";
  state.message = FEEDBACK.consultando;
  renderPanel();

  const resp = await enviarMensagem({ type: "GET_CONTACT_BY_LINKEDIN", linkedinUrl });
  state.busy = false;

  // Perfil mudou enquanto esta consulta estava em andamento — descarta a
  // resposta desatualizada (seria do perfil anterior) e, se o painel segue
  // aberto no perfil novo, dispara a consulta correta agora.
  if (minhaGeracao !== requestGeneration) {
    if (state.panelOpen && state.phase === "idle") consultarContatoAtual();
    return;
  }

  if (!resp.ok) {
    aplicarErro(resp);
    renderPanel();
    return;
  }

  if (resp.duplicate) {
    // linkedin_normalizado não é único (colisão real já confirmada no
    // dataset — ver background.js/buscarContatoPorLinkedin) — nunca decide
    // sozinho qual contato exibir/editar. Bloqueia qualquer ação além de
    // consultar de novo ou abrir cada registro manualmente no CRM.
    state.phase = "duplicate";
    state.contact = null;
    state.duplicateContacts = resp.contacts || [];
    state.message = "";
  } else if (resp.found) {
    state.phase = "found";
    state.contact = resp.contact;
    state.message = FEEDBACK.encontrado;
    // Consulta explícita (clique em "Consultar novamente" ou primeira consulta
    // do perfil) — descarta qualquer rascunho de observações não salvo e
    // assume o valor confirmado no servidor como referência.
    state.observacoesEditadas = null;
    state.observacoesEstado = "salvo";
    state.observacoesErro = null;
  } else {
    state.phase = "not_found";
    state.contact = null;
    state.extractionEditadoManualmente = false;
    state.extracted = { ...extractLinkedinProfileData(), linkedinUrl };
    state.empresaEscolha = "";
    state.prioridadeEscolha = "Média";
    state.observacoesNovoContato = "";
    state.message = FEEDBACK.naoEncontrado;
    // Extração pode ter rodado antes do cabeçalho do perfil terminar de
    // renderizar (SPA) — tenta completar em segundo plano, sem bloquear a
    // exibição imediata do que já foi extraído.
    if (!state.extracted.nome) tentarCompletarExtracao(minhaGeracao);
    garantirEmpresasCarregadas().then(() => {
      if (state.phase === "not_found") renderPanel();
    });
  }
  renderPanel();
}

const TENTATIVAS_EXTRACAO = 5;
const INTERVALO_EXTRACAO_MS = 400;

/**
 * A extração inicial roda assim que a consulta termina, mas o LinkedIn é uma
 * SPA — o cabeçalho do perfil pode ainda não ter renderizado nesse instante,
 * mesmo com document_idle já disparado. Tenta de novo algumas vezes (bounded:
 * no máximo 5 × 400ms = 2s), só preenchendo campos que ainda estejam vazios.
 * Nunca sobrescreve um valor que o usuário já editou manualmente
 * (state.extractionEditadoManualmente) nem um valor que a extração já tenha
 * encontrado. Cancela sozinho se o perfil mudar ou a fase não for mais
 * "not_found" (painel fechado, contato cadastrado, etc.).
 */
async function tentarCompletarExtracao(minhaGeracao) {
  for (let tentativa = 0; tentativa < TENTATIVAS_EXTRACAO; tentativa++) {
    await new Promise((resolve) => setTimeout(resolve, INTERVALO_EXTRACAO_MS));
    if (minhaGeracao !== requestGeneration) return;
    if (state.phase !== "not_found" || state.extractionEditadoManualmente) return;
    if (state.extracted && state.extracted.nome) return;

    const dados = extractLinkedinProfileData();
    if (!dados.nome && !dados.cargo && !dados.empresa) continue;

    if (state.extracted) {
      if (!state.extracted.nome && dados.nome) state.extracted.nome = dados.nome;
      if (!state.extracted.cargo && dados.cargo) state.extracted.cargo = dados.cargo;
      if (!state.extracted.empresa && dados.empresa) state.extracted.empresa = dados.empresa;
    }
    renderPanel();
    return;
  }
}

async function cadastrarContatoAtual() {
  if (state.busy || !state.extracted) return;
  const { nome, cargo, empresa, linkedinUrl } = state.extracted;
  // Defesa extra além do botão desabilitado (atualizarBotaoCadastrar) — nunca
  // cadastra sem nome, mesmo que o clique chegue de outra forma.
  if (!nome || !nome.trim()) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.cadastrando;
  renderPanel();

  const msg = {
    type: "CREATE_CONTACT_IF_NOT_EXISTS",
    nome,
    cargo,
    linkedinUrl,
    prioridade: state.prioridadeEscolha,
    observacoes: state.observacoesNovoContato,
  };
  if (state.empresaEscolha === OPCAO_NOVA_EMPRESA) {
    msg.novaEmpresaNome = empresa;
  } else if (state.empresaEscolha) {
    msg.empresaId = state.empresaEscolha;
  }

  const resp = await enviarMensagem(msg);
  state.busy = false;

  // Perfil mudou enquanto o cadastro estava em andamento — o contato foi
  // criado normalmente no CRM, mas não deve ser exibido como se fosse do
  // perfil que está na tela agora.
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    renderPanel();
    return;
  }

  // Empresa nova pode ter sido criada como parte do cadastro — a lista
  // cacheada fica desatualizada até a próxima vez que o painel carregar
  // empresas do zero; não é grave (raramente se cadastra 2 empresas novas
  // seguidas no mesmo perfil), mas invalida o cache para refletir a próxima vez.
  if (resp.empresaCriada) state.empresasCarregadas = false;

  state.phase = "found";
  state.contact = resp.contact;
  state.message = resp.alreadyExists ? FEEDBACK.jaCadastrado : FEEDBACK.cadastradoSucesso;
  // resp.contact já vem com observações confirmadas (o POST usa o mesmo
  // select com embeds) — nenhum draft local pendente neste ponto.
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.observacoesErro = null;
  renderPanel();
}

async function atualizarStatusContatoAtual(novoStatus) {
  if (state.busy || !state.contact) return;
  if (novoStatus === state.contact.status) return; // no-op, já está nesse status

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_STATUS",
    id: state.contact.id,
    status: novoStatus,
  });
  state.busy = false;

  // Perfil mudou enquanto a atualização estava em andamento — o status foi
  // salvo normalmente no CRM, mas o painel já está em outro perfil.
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.statusConfirmado;
  renderPanel();
}

async function alterarPrioridadeContatoAtual(novaPrioridade) {
  if (state.busy || !state.contact) return;
  if (novaPrioridade === state.contact.prioridade) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_PRIORIDADE",
    id: state.contact.id,
    prioridade: novaPrioridade,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.prioridadeConfirmada;
  renderPanel();
}

async function reagendarFollowupContatoAtual() {
  if (state.busy || !state.contact) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({ type: "REAGENDAR_FOLLOWUP", id: state.contact.id });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.followupConfirmado;
  renderPanel();
}

/**
 * Salva observações — só é acionado pelo clique explícito em "Salvar" (nunca
 * automaticamente a cada tecla). Em caso de erro, NUNCA troca state.phase
 * para "error" (isso substituiria o painel inteiro e perderia o texto
 * digitado) — mostra o erro inline, mantendo o textarea com o conteúdo do
 * usuário intacto (state.observacoesEditadas nunca é limpo no caminho de erro).
 */
async function salvarObservacoesContatoAtual() {
  if (state.busy || !state.contact) return;
  const valor =
    state.observacoesEditadas !== null
      ? state.observacoesEditadas
      : state.contact.observacoes || "";

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.observacoesEstado = "salvando";
  state.observacoesErro = null;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_OBSERVACOES",
    id: state.contact.id,
    observacoes: valor,
  });
  state.busy = false;

  // Perfil mudou enquanto salvava — não aplica a resposta ao perfil errado
  // (o valor já foi salvo no CRM normalmente, só não é refletido aqui).
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    state.observacoesEstado = "erro";
    state.observacoesErro = mensagemDeErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.contact = resp.contact;
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.message = FEEDBACK.observacoesSalvas;
  renderPanel();
}

// ---------------------------------------------------------------------------
// Detecção de perfil + navegação SPA do LinkedIn (sem reload completo)
// ---------------------------------------------------------------------------
function resetarEstadoParaNovoPerfil() {
  requestGeneration++;
  state.phase = "idle";
  state.message = "";
  state.errorDetail = null;
  state.extracted = null;
  state.contact = null;
  state.empresaEscolha = "";
  state.prioridadeEscolha = "Média";
  // Nunca deixar a observação de um contato vazar para o próximo perfil.
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.observacoesErro = null;
  state.observacoesNovoContato = "";
  state.duplicateContacts = [];
  state.extractionEditadoManualmente = false;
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
  // Detecção instantânea de navegação por back/forward do navegador — o
  // polling de 800ms acima continua como rede de segurança para a navegação
  // via clique em links (LinkedIn usa pushState, que não dispara popstate).
  // Não faz sentido reescrever history.pushState/replaceState do próprio
  // LinkedIn aqui — arriscado e desnecessário, o polling já cobre esse caso.
  window.addEventListener("popstate", onLocationChange);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", iniciar);
} else {
  iniciar();
}
