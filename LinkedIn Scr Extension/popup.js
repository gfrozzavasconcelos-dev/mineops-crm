// ---------------------------------------------------------------------------
// popup.js — painel de controle da fila.
//
// O popup é DESCARTÁVEL: fechar a janela não pode afetar a coleta. Toda a
// verdade vive no service worker/storage; aqui só há leitura de estado e envio
// de comandos. Nas versões antigas o resultado ficava em `lastResult`, uma
// variável do popup — fechar a janela durante a extração perdia tudo, e o
// `EC_DONE` era entregue por sendMessage que ninguém recebia.
// ---------------------------------------------------------------------------

const el = (id) => document.getElementById(id);

const campos = {
  empresas: el("empresas"),
  keyword: el("keyword"),
  esperaRolagem: el("esperaRolagem"),
  esperaClique: el("esperaClique"),
  maxCliques: el("maxCliques"),
  pausaEntreEmpresas: el("pausaEntreEmpresas"),
  esperaKeyword: el("esperaKeyword"),
  abaAtiva: el("abaAtiva"),
};

const CHAVE_RASCUNHO = "scr_rascunho_empresas";

/** Última linha de progresso vinda do coletor — só para exibição. */
let ultimoProgresso = "";

// ---------------------------------------------------------------------------
// Worker local (Native Messaging) — modo de execução novo, opcional. O modo
// legado (janela do navegador, SCR_INICIAR) continua sendo o padrão sempre
// que o worker não estiver disponível ou sem sessão válida — nunca falha em
// silêncio: o painel explica exatamente por que o worker não pode ser usado
// agora, nunca só desabilita o controle sem dizer o motivo.
// ---------------------------------------------------------------------------
let workerDisponivel = false;
let workerSessionState = "desconhecida";
let workerJobEmAndamentoLocal = false;

function textoStatusWorker() {
  if (!workerDisponivel) {
    return "Worker local não encontrado — usando modo legado (janela do navegador). Ver README de instalação do worker.";
  }
  if (workerSessionState === "valida") return "Worker local disponível. Sessão do LinkedIn válida.";
  if (workerSessionState === "ausente") return "Worker local disponível, mas sem sessão do LinkedIn — faça login primeiro.";
  if (workerSessionState === "expirada") return "Worker local disponível, mas a sessão do LinkedIn expirou — faça login novamente.";
  return "Worker local disponível — verificando sessão do LinkedIn…";
}

async function atualizarStatusWorker() {
  const resp = await enviar({ type: "SCR_WORKER_STATUS" });
  workerDisponivel = Boolean(resp.ok && resp.disponivel);
  workerSessionState = (resp.ok && resp.sessionState) || "desconhecida";
  el("workerStatusTexto").textContent = textoStatusWorker();
  const podeUsarWorker = workerDisponivel && workerSessionState === "valida";
  el("usarWorker").disabled = !podeUsarWorker;
  if (!podeUsarWorker) el("usarWorker").checked = false;
  el("btnAbrirLogin").style.display = workerDisponivel && workerSessionState !== "valida" ? "block" : "none";
}

/** Divide o campo de keywords do mesmo jeito que scrParsearKeywords no core. */
function keywordsDaUI() {
  const vistas = new Set();
  const saida = [];
  for (const k of campos.keyword.value.split(/[,;\n]+/)) {
    const limpa = k.trim();
    if (!limpa) continue;
    const chave = limpa.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    saida.push(limpa);
  }
  return saida;
}

/** Mostra o plano antes de rodar: quantas raspagens e em que ordem. */
function atualizarPlano() {
  const empresas = campos.empresas.value.split(/[\n,;]+/).filter((l) => l.trim()).length;
  const kws = keywordsDaUI();
  if (!empresas) {
    el("dicaPlano").textContent = "";
    return;
  }
  if (!kws.length) {
    el("dicaPlano").textContent =
      `Plano: ${empresas} empresa(s), sem filtro de cargo (todos os funcionários).`;
    return;
  }
  el("dicaPlano").textContent =
    `Plano: ${empresas} empresa(s) × ${kws.length} keyword(s) = ${empresas * kws.length} raspagem(ns). ` +
    `Ordem por empresa: ${kws.join(" → ")}.`;
}

function enviar(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, code: "SEM_BACKGROUND", message: chrome.runtime.lastError.message });
        return;
      }
      resolve(resp || { ok: false, code: "SEM_RESPOSTA", message: "Sem resposta do background." });
    });
  });
}

function definirStatus(estado, texto) {
  el("statusDot").className = `status-dot ${estado}`;
  el("statusText").textContent = texto;
}

function escaparHtml(texto) {
  return String(texto == null ? "" : texto).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

/**
 * Preenche os campos de configuração UMA ÚNICA VEZ, ao abrir o painel.
 *
 * BUG REAL corrigido aqui: `pintar()` roda a cada 1,5s (o painel se atualiza em
 * intervalo) e antes escrevia `campos.keyword.value = config.keyword` em TODA
 * passada. Como a config só era gravada no evento `change` — que dispara ao SAIR
 * do campo, não enquanto digita — cada ciclo sobrescrevia o texto em digitação
 * com o valor antigo. Na prática: o que o usuário digitava era apagado a cada
 * segundo e meio.
 *
 * Duas travas agora: hidrata só na primeira vez, e NUNCA escreve num campo que
 * está com o foco (o usuário pode reabrir o painel e continuar digitando).
 */
let camposHidratados = false;
function hidratarCampos(config) {
  if (!config) return;
  const pode = (campo) => campo !== document.activeElement;
  const set = (campo, valor) => {
    if (pode(campo)) campo.value = valor;
  };
  if (!camposHidratados) {
    set(campos.keyword, config.keyword ?? "");
    set(campos.esperaRolagem, config.esperaRolagem);
    set(campos.esperaClique, config.esperaClique);
    set(campos.maxCliques, config.maxCliques);
    set(campos.pausaEntreEmpresas, config.pausaEntreEmpresas);
    set(campos.esperaKeyword, config.esperaKeyword);
    if (pode(campos.abaAtiva)) campos.abaAtiva.checked = Boolean(config.abaAtiva);
    camposHidratados = true;
  }
}

/** Renderiza a UI inteira a partir do estado autoritativo do background. */
function pintar(estado, config) {
  hidratarCampos(config);

  const total = (estado.empresas || []).length;
  const feitas = Math.min(estado.indice || 0, total);
  const qtdKeywords = (estado.keywords || [""]).length;
  el("mLeads").textContent = String(estado.totalLeads ?? (estado.leads || []).length);
  el("mEmpresas").textContent = `${feitas}/${total}`;
  el("mDescartes").textContent = String(
    (estado.descartes || []).length + (estado.falhas || []).length,
  );

  const rodando = Boolean(estado.rodando);
  el("btnIniciar").style.display = rodando ? "none" : "block";
  el("btnParar").style.display = rodando ? "block" : "none";
  Object.values(campos).forEach((c) => {
    c.disabled = rodando;
  });

  const progresso = el("progresso");
  if (rodando && total) {
    progresso.classList.add("visivel");
    el("barraFill").style.width = `${Math.round((feitas / total) * 100)}%`;
    const fase =
      { abrindo: "abrindo empresa", coletando: "coletando perfis" }[estado.fase] ||
      estado.fase ||
      "";
    const sufixoKw = qtdKeywords > 1 ? ` (${qtdKeywords} keywords)` : "";
    el("progressoRotulo").textContent =
      `${feitas}/${total} empresa(s)${sufixoKw} · ${estado.empresaAtual || ""}` +
      `${fase ? " · " + fase : ""}${ultimoProgresso ? " · " + ultimoProgresso : ""}`;
  } else {
    progresso.classList.remove("visivel");
  }

  if (rodando) {
    definirStatus("running", `Coletando… ${estado.empresaAtual || ""}`);
  } else if (estado.fase === "concluido") {
    definirStatus("done", `Concluído — ${estado.totalLeads ?? 0} contato(s) únicos.`);
  } else if (estado.fase === "interrompido") {
    definirStatus("error", "Interrompido.");
  } else {
    definirStatus("idle", "Pronto.");
  }

  const log = el("log");
  if ((estado.log || []).length) {
    log.classList.add("visivel");
    log.textContent = estado.log.join("\n");
    log.scrollTop = log.scrollHeight;
  } else {
    log.classList.remove("visivel");
  }

  // Avisos que NUNCA podem ficar escondidos no log: cobertura incompleta e
  // filtro que não pegou fariam o usuário achar que a coleta foi completa.
  const avisos = [];
  const linhasLog = (estado.log || []).join("\n");
  if (linhasLog.includes("INCOMPLETO")) {
    avisos.push(
      "Alguma keyword atingiu o <b>limite de segurança</b> de cliques antes de esgotar a lista — pode haver perfis não coletados. Aumente o limite em <b>Ritmo e limites</b>.",
    );
  }
  if (linhasLog.includes("NÃO aplicado")) {
    avisos.push(
      "O filtro de cargo não pôde ser aplicado em alguma empresa (campo de busca não encontrado). Esses resultados vieram <b>sem filtro</b>.",
    );
  }
  if ((estado.falhas || []).length) {
    avisos.push(`${estado.falhas.length} empresa(s) falharam — veja o CSV de descartes.`);
  }
  el("avisos").innerHTML = avisos.map((a) => `<div class="aviso">${a}</div>`).join("");

  atualizarEntregas(estado);
  atualizarResultado(estado);
}

/**
 * Lista de entregas POR EMPRESA. Cada empresa concluída aparece aqui na hora,
 * sem esperar o fim da fila — o CSV dela já foi baixado automaticamente pelo
 * service worker, e daqui é possível rebaixar ou copiar o texto.
 *
 * Renderiza só nome/contagem: o conteúdo é buscado sob demanda, para o painel
 * não ficar pesado com 40 empresas.
 */
function atualizarEntregas(estado) {
  const painel = el("entregas");
  const itens = estado.porEmpresa || [];
  if (!itens.length) {
    painel.classList.remove("visivel");
    // A tabela pertence a uma empresa da lista; sem lista, ela não pode ficar
    // pendurada na tela (era o que acontecia depois de "Limpar resultados").
    el("tabelaResultados").innerHTML = "";
    return;
  }
  painel.classList.add("visivel");
  const totalContatos = itens.reduce((s, i) => s + (i.total || 0), 0);
  el("entregasTitulo").textContent =
    `${itens.length} empresa(s) concluída(s) · ${totalContatos} contato(s) — CSV por empresa`;

  el("listaEntregas").innerHTML = itens
    .map(
      (i, idx) => `
      <div class="entrega">
        <span class="entrega-nome" title="${escaparHtml(i.empresa)}">${escaparHtml(i.empresa)}</span>
        <span class="entrega-qtd">${i.total}</span>
        <button type="button" data-acao="ver-empresa" data-indice="${idx}">👁 Ver</button>
        <button type="button" data-acao="csv-empresa" data-indice="${idx}">⤓ CSV</button>
        <button type="button" data-acao="texto-empresa" data-indice="${idx}">⎘ Texto</button>
      </div>`,
    )
    .join("");
}

/**
 * Tabela de conferência de UMA empresa: mostra todo contato raspado, com
 * área/senioridade (mesma régua do CRM) para conferência visual. Aparece só
 * quando pedida ("Ver") — é o que mantém o painel leve com 40 empresas na
 * fila. Sem filtro comercial desde 2026-08-11: esta lista é exatamente o que
 * está no CSV, sem exceção.
 */
function desenharTabela(resp) {
  const alvo = el("tabelaResultados");
  const linhas = resp.linhas || [];
  if (!linhas.length) {
    alvo.innerHTML = "";
    return;
  }
  const corpo = linhas
    .map(
      (l) => `
      <tr>
        <td title="${escaparHtml(l.nome)}">${escaparHtml(l.nome)}</td>
        <td title="${escaparHtml(l.cargo)}">${escaparHtml(l.cargo)}</td>
        <td title="${escaparHtml(l.area)}">${escaparHtml(l.area)}</td>
        <td title="${escaparHtml(l.senioridade)}">${escaparHtml(l.senioridade)}</td>
      </tr>`,
    )
    .join("");
  alvo.innerHTML = `
    <div class="tabela-titulo">
      ${escaparHtml(resp.empresa)} — ${linhas.length} contato(s), todos no CSV.
    </div>
    <table class="resultados">
      <thead><tr><th>Nome</th><th>Cargo</th><th>Área</th><th>Senioridade</th></tr></thead>
      <tbody>${corpo}</tbody>
    </table>`;
}

// Delegação: um listener só, independente de quantas empresas houver.
el("listaEntregas").addEventListener("click", async (ev) => {
  const botao = ev.target.closest("button[data-acao]");
  if (!botao) return;
  const indice = Number(botao.getAttribute("data-indice"));
  const resp = await enviar({ type: "SCR_RESULTADO_EMPRESA", indice });
  if (!resp.ok) return definirStatus("error", resp.message || "Falha ao ler a empresa.");

  const acao = botao.getAttribute("data-acao");
  if (acao === "csv-empresa") {
    baixar(resp.nomeArquivo, resp.csv);
    return;
  }
  if (acao === "ver-empresa") {
    desenharTabela(resp);
    return;
  }
  // Texto: joga na caixa de cópia e já copia.
  el("saidaTexto").value = resp.texto || "";
  el("resultado").classList.add("visivel");
  el("resultadoTitulo").textContent = `${resp.empresa} — ${resp.total} contato(s)`;
  try {
    await navigator.clipboard.writeText(resp.texto || "");
    botao.textContent = "✔";
    setTimeout(() => {
      botao.textContent = "⎘ Texto";
    }, 1500);
  } catch {
    el("saidaTexto").select();
  }
});

/**
 * Resultado COMPILADO. Só aparece como "pronto" quando a fila termina — é o que
 * o fluxo pede: nada de entregar parcial por keyword. Se houver leads mas a
 * coleta ainda estiver rodando, mostra como PARCIAL em vez de esconder (dado
 * coletado nunca fica inacessível por causa de uma falha no meio).
 */
async function atualizarResultado(estado) {
  const painel = el("resultado");
  const leads = estado.totalLeads ?? (estado.leads || []).length;
  if (!leads) {
    painel.classList.remove("visivel");
    return;
  }
  const concluido = estado.fase === "concluido" && !estado.rodando;
  painel.classList.add("visivel");
  painel.classList.toggle("parcial", !concluido);
  el("resultadoTitulo").textContent = concluido
    ? `Resultado compilado — ${leads} contato(s) únicos, prontos para o CRM.`
    : `Parcial — ${leads} contato(s) até agora. A coleta ainda não terminou.`;

  const resp = await enviar({ type: "SCR_RESULTADO" });
  if (resp.ok) el("saidaTexto").value = resp.texto || "";
}

async function atualizar() {
  const resp = await enviar({ type: "SCR_ESTADO" });
  if (!resp.ok) {
    definirStatus("error", resp.message || "Não foi possível falar com o background.");
    return;
  }
  pintar(resp.estado, resp.config);
}

function baixar(nome, conteudo) {
  const blob = new Blob([conteudo], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function dataArquivo() {
  return new Date().toISOString().slice(0, 10);
}

function lerConfigDaUI() {
  const num = (campo, padrao) => {
    const v = parseInt(campo.value, 10);
    return Number.isFinite(v) && v >= 0 ? v : padrao;
  };
  return {
    keyword: campos.keyword.value.trim(),
    esperaRolagem: num(campos.esperaRolagem, 600),
    esperaClique: num(campos.esperaClique, 800),
    maxCliques: Math.max(1, num(campos.maxCliques, 200)),
    pausaEntreEmpresas: num(campos.pausaEntreEmpresas, 0),
    esperaKeyword: num(campos.esperaKeyword, 2500),
    abaAtiva: campos.abaAtiva.checked,
  };
}

el("btnIniciar").addEventListener("click", async () => {
  const linhas = campos.empresas.value
    .split(/[\n,;]+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!linhas.length) {
    definirStatus("error", "Cole pelo menos uma URL de empresa.");
    return;
  }
  await chrome.storage.local.set({ [CHAVE_RASCUNHO]: campos.empresas.value });

  // Modo worker (headless, local) — só quando explicitamente marcado E o
  // worker já confirmou disponibilidade + sessão válida (atualizarStatusWorker
  // já desmarca o checkbox sozinho quando isso não é mais verdade).
  if (el("usarWorker").checked) {
    definirStatus("running", "Iniciando worker local…");
    const resp = await enviar({ type: "SCR_WORKER_START", empresas: linhas, keywords: keywordsDaUI() });
    if (!resp.ok) {
      definirStatus("error", resp.message || "Não foi possível iniciar o worker.");
      return;
    }
    el("workerJobStatus").textContent = "Worker: job iniciado.";
    return;
  }

  definirStatus("running", "Iniciando…");
  const resp = await enviar({ type: "SCR_INICIAR", empresas: linhas, config: lerConfigDaUI() });
  if (!resp.ok) {
    definirStatus("error", resp.message || "Não foi possível iniciar.");
    return;
  }
  if ((resp.invalidas || []).length) {
    el("avisos").innerHTML =
      `<div class="aviso">${resp.invalidas.length} linha(s) ignorada(s) por não serem URL de empresa: ` +
      `${escaparHtml(resp.invalidas.slice(0, 3).join(", "))}${resp.invalidas.length > 3 ? "…" : ""}</div>`;
  }
  atualizar();
});

el("btnParar").addEventListener("click", async () => {
  definirStatus("error", "Parando…");
  await enviar({ type: "SCR_PARAR_FILA" });
  atualizar();
});

el("btnCsv").addEventListener("click", async () => {
  const resp = await enviar({ type: "SCR_RESULTADO" });
  if (!resp.ok) return definirStatus("error", resp.message || "Falha ao gerar CSV.");
  if (!resp.total) return definirStatus("error", "Nenhum contato para exportar.");
  const sufixo = resp.concluido ? "" : "_parcial";
  baixar(`ec_leads_${dataArquivo()}${sufixo}.csv`, resp.csv);
});

el("btnCopiar").addEventListener("click", async () => {
  const texto = el("saidaTexto").value;
  if (!texto) return;
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    // Fallback para quando a Clipboard API é negada no contexto do popup.
    el("saidaTexto").select();
    document.execCommand("copy");
  }
  const b = el("btnCopiar");
  b.textContent = "✔ Copiado!";
  setTimeout(() => {
    b.textContent = "⎘ Copiar tudo";
  }, 2000);
});

el("btnCsvDescartes").addEventListener("click", async () => {
  const resp = await enviar({ type: "SCR_CSV" });
  if (!resp.ok) return definirStatus("error", resp.message || "Falha ao gerar CSV.");
  baixar(`ec_descartes_${dataArquivo()}.csv`, resp.descartes);
});

el("btnLimpar").addEventListener("click", async () => {
  await enviar({ type: "SCR_LIMPAR" });
  el("avisos").innerHTML = "";
  atualizar();
});

el("btnAbrirLogin").addEventListener("click", async () => {
  el("workerStatusTexto").textContent = "Abrindo navegador dedicado para login manual — faça login normalmente e volte aqui.";
  const resp = await enviar({ type: "SCR_WORKER_OPEN_LOGIN" });
  if (!resp.ok) {
    el("workerStatusTexto").textContent = resp.message || "Não foi possível abrir o navegador de login.";
    return;
  }
  atualizarStatusWorker();
});

// Persiste config ENQUANTO digita (com debounce), não só ao sair do campo.
//
// Salvar apenas no `change` era metade da causa do texto sumir: entre a digitação
// e o blur, a config guardada continuava com o valor antigo, e qualquer releitura
// trazia o valor velho de volta. Agora o que está na tela e o que está guardado
// não divergem por mais de ~400ms.
let timerSalvar = null;
function agendarSalvarConfig() {
  clearTimeout(timerSalvar);
  timerSalvar = setTimeout(() => {
    enviar({ type: "SCR_SALVAR_CONFIG", config: lerConfigDaUI() });
  }, 400);
}

Object.entries(campos).forEach(([nome, campo]) => {
  if (nome === "empresas") return;
  campo.addEventListener("input", agendarSalvarConfig);
  campo.addEventListener("change", agendarSalvarConfig);
});

// A lista de empresas também é preservada enquanto digita — antes só era salva
// ao clicar em Iniciar, então fechar o painel no meio perdia a lista colada.
// Timer PRÓPRIO: compartilhar `timerSalvar` faria digitar num campo cancelar o
// salvamento pendente do outro.
let timerRascunho = null;
campos.empresas.addEventListener("input", () => {
  clearTimeout(timerRascunho);
  timerRascunho = setTimeout(() => {
    chrome.storage.local.set({ [CHAVE_RASCUNHO]: campos.empresas.value });
  }, 400);
});

// O plano é recalculado ao digitar, para não haver surpresa no volume.
campos.empresas.addEventListener("input", atualizarPlano);
campos.keyword.addEventListener("input", atualizarPlano);

/** Rótulos de exibição para os eventos do worker — nunca expõe o literal
 * de protocolo (WORKER_*) diretamente na UI. */
function rotuloEventoWorker(tipo, payload) {
  switch (tipo) {
    case "WORKER_JOB_STARTED":
      return `Worker: coletando ${payload && payload.empresaUrl ? payload.empresaUrl : "empresa"}…`;
    case "WORKER_JOB_RESULT":
      return `Worker: ${payload && Array.isArray(payload.leads) ? payload.leads.length : 0} contato(s) coletado(s)${payload && payload.parcial ? " (parcial — " + payload.motivoParcial + ")" : ""}.`;
    case "WORKER_JOB_DONE":
      return "Worker: empresa concluída.";
    case "WORKER_JOB_FAILED":
      return `Worker: falhou — ${(payload && payload.error) || "erro desconhecido"}.`;
    case "WORKER_JOB_CANCELLED":
      return "Worker: cancelado.";
    case "WORKER_LOGIN_REQUIRED":
      return "Worker: sessão do LinkedIn necessária — use 'Abrir sessão para login'.";
    default:
      return null;
  }
}

// Eventos do background enquanto o popup está aberto.
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "SCR_FILA_EVENTO") return;
  if (msg.evento === "worker") {
    const rotulo = rotuloEventoWorker(msg.tipo, msg.payload);
    if (rotulo) el("workerJobStatus").textContent = rotulo;
    if (msg.tipo === "WORKER_JOB_DONE" || msg.tipo === "WORKER_JOB_FAILED" || msg.tipo === "WORKER_JOB_CANCELLED") {
      atualizarStatusWorker();
    }
    return;
  }
  if (msg.evento === "progresso") {
    const d = msg.dados || {};
    const kw = d.keyword ? `"${d.keyword}"` : "";
    if (msg.fase === "carregando") {
      ultimoProgresso = `${kw} ${d.cliques} clique(s), ${d.perfis ?? "?"} perfis`.trim();
    } else if (msg.fase === "verificando-fim") {
      ultimoProgresso = `confirmando fim da lista (${d.tentativa}/${d.confirmacoes})`;
    } else if (msg.fase === "keyword") {
      ultimoProgresso = `keyword ${d.indice}/${d.total} ${kw}`.trim();
    } else if (msg.fase === "filtrando") {
      ultimoProgresso = `aplicando filtro ${kw}`.trim();
    } else if (msg.fase === "extraindo") {
      ultimoProgresso = "extraindo perfis";
    }
    return;
  }
  atualizar();
});

// Enquanto aberto, atualiza periodicamente — o popup pode ter sido reaberto no
// meio de uma coleta, e eventos perdidos durante o fechamento não voltam.
const timer = setInterval(atualizar, 1500);
window.addEventListener("unload", () => clearInterval(timer));

// Status do worker muda bem menos que a fila legada — intervalo mais longo,
// mas sempre chamado também no load (abaixo) para nunca começar "no escuro".
const timerWorker = setInterval(atualizarStatusWorker, 5000);
window.addEventListener("unload", () => clearInterval(timerWorker));
atualizarStatusWorker();

(async () => {
  const guardado = await chrome.storage.local.get(CHAVE_RASCUNHO);
  // Só restaura se o campo ainda está vazio E sem foco: esta leitura é
  // assíncrona e pode resolver depois de o usuário já ter começado a colar a
  // lista — sobrescrever aqui apagaria o que ele acabou de digitar.
  if (
    guardado[CHAVE_RASCUNHO] &&
    !campos.empresas.value &&
    campos.empresas !== document.activeElement
  ) {
    campos.empresas.value = guardado[CHAVE_RASCUNHO];
  }
  await atualizar();
  atualizarPlano();
})();
