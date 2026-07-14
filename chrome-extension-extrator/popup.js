// popup.js — EC Projetos, Extrator Multiempresa LinkedIn (v3.0).
// Módulo ESM (popup.html carrega com type="module") — por isso pode importar
// lib/links.js e lib/keywords.js direto, para mostrar a pré-validação
// (recebidas/válidas/duplicadas/inválidas/total, Seção 3-4) ANTES de iniciar,
// sem duplicar essa lógica aqui.
import { processarListaDeEmpresas } from "./lib/links.js";
import { processarPalavrasChave } from "./lib/keywords.js";

let modoAtual = "lista"; // "lista" | "atual"

const tabModoLista = document.getElementById("tabModoLista");
const tabModoAtual = document.getElementById("tabModoAtual");
const painelModoLista = document.getElementById("painelModoLista");
const painelModoAtual = document.getElementById("painelModoAtual");

const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");

const empresasTexto = document.getElementById("empresasTexto");
const resumoEmpresas = document.getElementById("resumoEmpresas");
const palavrasChaveTexto = document.getElementById("palavrasChaveTexto");
const resumoPalavrasChave = document.getElementById("resumoPalavrasChave");

const scrollWaitInput = document.getElementById("scrollWait");
const clickWaitInput = document.getElementById("clickWait");
const maxTentInput = document.getElementById("maxTentativas");

const progressWrap = document.getElementById("progressWrap");
const progressFill = document.getElementById("progressFill");
const progressDetalhe = document.getElementById("progressDetalhe");

const btnIniciar = document.getElementById("btnIniciar");
const controlesExecucao = document.getElementById("controlesExecucao");
const btnPausar = document.getElementById("btnPausar");
const btnCancelar = document.getElementById("btnCancelar");
const controlesPulos = document.getElementById("controlesPulos");
const btnPularPalavraChave = document.getElementById("btnPularPalavraChave");
const btnPularEmpresa = document.getElementById("btnPularEmpresa");
const controlesErro = document.getElementById("controlesErro");
const btnRepetirErro = document.getElementById("btnRepetirErro");
const btnAbrirRevisao = document.getElementById("btnAbrirRevisao");
const btnLimparResultados = document.getElementById("btnLimparResultados");

const retomadaBanner = document.getElementById("retomadaBanner");
const btnRetomarSalva = document.getElementById("btnRetomarSalva");
const btnDescartarSalva = document.getElementById("btnDescartarSalva");

function setStatus(estado, html) {
  statusDot.className = `status-dot ${estado}`;
  statusText.innerHTML = html;
}

function lerConfig() {
  return {
    scrollWait: parseInt(scrollWaitInput.value, 10) || 600,
    clickWait: parseInt(clickWaitInput.value, 10) || 800,
    maxTentativas: parseInt(maxTentInput.value, 10) || 200,
  };
}

// --- Restaurar/salvar configuração de velocidade (mesma UX da versão anterior) ---
chrome.storage.local.get(["scrollWait", "clickWait", "maxTentativas"], (dados) => {
  if (dados.scrollWait) scrollWaitInput.value = dados.scrollWait;
  if (dados.clickWait) clickWaitInput.value = dados.clickWait;
  if (dados.maxTentativas) maxTentInput.value = dados.maxTentativas;
});
[scrollWaitInput, clickWaitInput, maxTentInput].forEach((el) => {
  el.addEventListener("change", () => chrome.storage.local.set(lerConfig()));
});

// --- Alternância de modo (Seção 2) ---
function selecionarModo(modo) {
  modoAtual = modo;
  tabModoLista.classList.toggle("ativo", modo === "lista");
  tabModoAtual.classList.toggle("ativo", modo === "atual");
  painelModoLista.classList.toggle("escondido", modo !== "lista");
  painelModoAtual.classList.toggle("escondido", modo !== "atual");
}
tabModoLista.addEventListener("click", () => selecionarModo("lista"));
tabModoAtual.addEventListener("click", () => selecionarModo("atual"));

// --- Pré-validação em tempo real (Seção 3-4: mostrar contagens ANTES de iniciar) ---
function renderResumoEmpresas() {
  const r = processarListaDeEmpresas(empresasTexto.value);
  if (r.recebidas.length === 0) {
    resumoEmpresas.classList.remove("visible");
    return;
  }
  resumoEmpresas.classList.add("visible");
  resumoEmpresas.innerHTML =
    `Recebidas: <b>${r.recebidas.length}</b> · Válidas: <b>${r.validas.length}</b> · ` +
    `Duplicadas removidas: <b>${r.duplicadasRemovidas.length}</b> · Inválidas: <b>${r.invalidas.length}</b> · ` +
    `Total a processar: <b>${r.totalAProcessar}</b>` +
    (r.invalidas.length > 0
      ? `<div class="erro-item">Links não reconhecidos como empresa do LinkedIn foram ignorados.</div>`
      : "");
}
function renderResumoPalavrasChave() {
  const r = processarPalavrasChave(palavrasChaveTexto.value);
  if (r.recebidas.length === 0) {
    resumoPalavrasChave.classList.remove("visible");
    return;
  }
  resumoPalavrasChave.classList.add("visible");
  resumoPalavrasChave.innerHTML = `Recebidas: <b>${r.recebidas.length}</b> · Válidas (sem duplicar): <b>${r.total}</b>`;
}
empresasTexto.addEventListener("input", renderResumoEmpresas);
palavrasChaveTexto.addEventListener("input", renderResumoPalavrasChave);

// --- Controle de execução (Seção 8) ---
function mostrarControlesDeExecucao(status) {
  btnIniciar.classList.add("escondido");
  progressWrap.classList.add("visible");
  controlesExecucao.classList.remove("escondido");
  controlesPulos.classList.remove("escondido");
  btnPausar.textContent = status === "pausado" ? "▶ Retomar" : "⏸ Pausar";
  [empresasTexto, palavrasChaveTexto, scrollWaitInput, clickWaitInput, maxTentInput].forEach(
    (el) => (el.disabled = true),
  );
}
function voltarParaOcioso() {
  btnIniciar.classList.remove("escondido");
  progressWrap.classList.remove("visible");
  controlesExecucao.classList.add("escondido");
  controlesPulos.classList.add("escondido");
  controlesErro.classList.add("escondido");
  [empresasTexto, palavrasChaveTexto, scrollWaitInput, clickWaitInput, maxTentInput].forEach(
    (el) => (el.disabled = false),
  );
}

function renderProgresso(progresso) {
  if (!progresso) return;
  const pct =
    progresso.totalEmpresas > 0 ? (progresso.empresaAtualIndex - 1) / progresso.totalEmpresas : 0;
  progressFill.style.width = `${Math.min(100, Math.max(0, pct * 100))}%`;
  progressDetalhe.innerHTML =
    `Empresa <b>${progresso.empresaAtualIndex}</b> de <b>${progresso.totalEmpresas}</b>` +
    (progresso.empresaAtualSlug ? ` (${progresso.empresaAtualSlug})` : "") +
    ` · Palavra-chave <b>${progresso.palavraChaveAtualIndex}</b> de <b>${progresso.totalPalavrasChave}</b>` +
    (progresso.palavraChaveAtual ? ` ("${progresso.palavraChaveAtual}")` : "") +
    `<br/>Únicos nesta empresa: <b>${progresso.unicosNestaEmpresa}</b> · Únicos no total: <b>${progresso.unicosNoTotal}</b>` +
    (progresso.avisos > 0 ? ` · Avisos: <b>${progresso.avisos}</b>` : "") +
    (progresso.erros > 0 ? ` · Erros: <b>${progresso.erros}</b>` : "");

  if (progresso.status === "pausado") {
    setStatus("paused", "Execução pausada.");
    btnPausar.textContent = "▶ Retomar";
  } else if (progresso.status === "executando") {
    setStatus("running", "Extraindo...");
    btnPausar.textContent = "⏸ Pausar";
  }
  controlesErro.classList.toggle("escondido", !(progresso.erros > 0));
}

function mostrarConcluido(resumo) {
  voltarParaOcioso();
  const r = resumo || {};
  setStatus(
    "done",
    `Concluído. <b>${r.totalAbordavel ?? 0}</b> contato(s) abordável(is) de <b>${r.urlsUnicas ?? 0}</b> único(s) ` +
      `(A: ${r.contagemPrioridade?.["Prioridade A"] ?? 0}, B: ${r.contagemPrioridade?.["Prioridade B"] ?? 0}, ` +
      `C: ${r.contagemPrioridade?.["Prioridade C"] ?? 0}, D: ${r.contagemPrioridade?.["Prioridade D"] ?? 0}, ` +
      `Descartados: ${r.contagemPrioridade?.["Descartado"] ?? 0}).`,
  );
  btnAbrirRevisao.classList.remove("escondido");
  btnLimparResultados.classList.remove("escondido");
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "EC_EXTRATOR_PROGRESSO") renderProgresso(msg.progresso);
  if (msg.type === "EC_EXTRATOR_CONCLUIDO") mostrarConcluido(msg.resumo);
});

// --- Iniciar (Modo A ou Modo B) ---
btnIniciar.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.includes("linkedin.com")) {
    setStatus("error", "Abra o <strong>LinkedIn</strong> na aba ativa primeiro.");
    return;
  }

  const config = lerConfig();

  if (modoAtual === "lista") {
    const empresas = processarListaDeEmpresas(empresasTexto.value);
    const palavrasChave = processarPalavrasChave(palavrasChaveTexto.value);
    if (empresas.totalAProcessar === 0) {
      setStatus("error", "Nenhum link de empresa válido foi encontrado.");
      return;
    }
    if (palavrasChave.total === 0) {
      setStatus("error", "Informe ao menos 1 palavra-chave.");
      return;
    }
    setStatus(
      "running",
      `Iniciando: ${empresas.totalAProcessar} empresa(s) × ${palavrasChave.total} palavra(s)-chave.`,
    );
    mostrarControlesDeExecucao("executando");
    const resposta = await chrome.runtime.sendMessage({
      type: "EC_EXTRATOR_START_LISTA",
      tabId: tab.id,
      empresasTexto: empresasTexto.value,
      palavrasChaveTexto: palavrasChaveTexto.value,
      config,
    });
    if (!resposta?.ok) {
      setStatus("error", "Não foi possível iniciar. Revise os links e as palavras-chave.");
      voltarParaOcioso();
    }
  } else {
    const palavrasChave = processarPalavrasChave(palavrasChaveTexto.value);
    if (palavrasChave.total === 0) {
      setStatus("error", "Informe ao menos 1 palavra-chave.");
      return;
    }
    setStatus("running", `Iniciando na empresa atual: ${palavrasChave.total} palavra(s)-chave.`);
    mostrarControlesDeExecucao("executando");
    const resposta = await chrome.runtime.sendMessage({
      type: "EC_EXTRATOR_START_ATUAL",
      tabId: tab.id,
      palavrasChaveTexto: palavrasChaveTexto.value,
      config,
    });
    if (!resposta?.ok) {
      setStatus(
        "error",
        resposta?.code === "ABA_NAO_E_EMPRESA_LINKEDIN"
          ? "A aba ativa não é uma página de empresa do LinkedIn."
          : "Não foi possível iniciar nesta empresa.",
      );
      voltarParaOcioso();
    }
  }
});

// --- Controles de execução ---
btnPausar.addEventListener("click", async () => {
  const pausando = btnPausar.textContent.includes("Pausar");
  const resposta = await chrome.runtime.sendMessage({
    type: pausando ? "EC_EXTRATOR_PAUSAR" : "EC_EXTRATOR_RETOMAR",
  });
  if (resposta?.ok) {
    btnPausar.textContent = pausando ? "▶ Retomar" : "⏸ Pausar";
    setStatus(pausando ? "paused" : "running", pausando ? "Execução pausada." : "Retomando...");
  }
});
btnCancelar.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "EC_EXTRATOR_CANCELAR" });
  setStatus("idle", "Execução cancelada.");
  voltarParaOcioso();
});
btnPularPalavraChave.addEventListener("click", () =>
  chrome.runtime.sendMessage({ type: "EC_EXTRATOR_PULAR_PALAVRA_CHAVE" }),
);
btnPularEmpresa.addEventListener("click", () =>
  chrome.runtime.sendMessage({ type: "EC_EXTRATOR_PULAR_EMPRESA" }),
);
btnRepetirErro.addEventListener("click", () =>
  chrome.runtime.sendMessage({ type: "EC_EXTRATOR_REPETIR_ERRO" }),
);

btnAbrirRevisao.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("review.html") });
});
btnLimparResultados.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "EC_EXTRATOR_LIMPAR_RESULTADOS" });
  btnAbrirRevisao.classList.add("escondido");
  btnLimparResultados.classList.add("escondido");
  setStatus("idle", "Resultados anteriores limpos. Selecione um modo e informe as palavras-chave.");
});

// --- Oferecer retomada de execução interrompida + estado já em andamento (Seção 8) ---
btnRetomarSalva.addEventListener("click", async () => {
  retomadaBanner.classList.remove("visible");
  mostrarControlesDeExecucao("executando");
  await chrome.runtime.sendMessage({ type: "EC_EXTRATOR_RETOMAR" });
});
btnDescartarSalva.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "EC_EXTRATOR_LIMPAR_RESULTADOS" });
  retomadaBanner.classList.remove("visible");
});

(async function inicializar() {
  const verificacao = await chrome.runtime.sendMessage({
    type: "EC_EXTRATOR_VERIFICAR_EXECUCAO_INTERROMPIDA",
  });
  if (verificacao?.existeExecucaoInterrompida) {
    retomadaBanner.classList.add("visible");
  }

  const progressoAtual = await chrome.runtime.sendMessage({ type: "EC_EXTRATOR_GET_PROGRESSO" });
  if (
    progressoAtual?.progresso &&
    (progressoAtual.progresso.status === "executando" ||
      progressoAtual.progresso.status === "pausado")
  ) {
    mostrarControlesDeExecucao(progressoAtual.progresso.status);
    renderProgresso(progressoAtual.progresso);
  }

  const resultadoFinal = await chrome.runtime.sendMessage({
    type: "EC_EXTRATOR_GET_RESULTADO_FINAL",
  });
  if (resultadoFinal?.resultado) {
    btnAbrirRevisao.classList.remove("escondido");
    btnLimparResultados.classList.remove("escondido");
  }
})();
