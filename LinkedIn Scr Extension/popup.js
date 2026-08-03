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

/** Renderiza a UI inteira a partir do estado autoritativo do background. */
function pintar(estado, config) {
  if (config) {
    campos.keyword.value = config.keyword ?? "";
    campos.esperaRolagem.value = config.esperaRolagem;
    campos.esperaClique.value = config.esperaClique;
    campos.maxCliques.value = config.maxCliques;
    campos.pausaEntreEmpresas.value = config.pausaEntreEmpresas;
    campos.esperaKeyword.value = config.esperaKeyword;
    campos.abaAtiva.checked = Boolean(config.abaAtiva);
  }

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
        <button type="button" data-acao="csv-empresa" data-indice="${idx}">⤓ CSV</button>
        <button type="button" data-acao="texto-empresa" data-indice="${idx}">⎘ Texto</button>
      </div>`,
    )
    .join("");
}

// Delegação: um listener só, independente de quantas empresas houver.
el("listaEntregas").addEventListener("click", async (ev) => {
  const botao = ev.target.closest("button[data-acao]");
  if (!botao) return;
  const indice = Number(botao.getAttribute("data-indice"));
  const resp = await enviar({ type: "SCR_RESULTADO_EMPRESA", indice });
  if (!resp.ok) return definirStatus("error", resp.message || "Falha ao ler a empresa.");

  if (botao.getAttribute("data-acao") === "csv-empresa") {
    baixar(resp.nomeArquivo, resp.csv);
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

// Persiste config ao editar, para o próximo uso já vir pronto.
Object.entries(campos).forEach(([nome, campo]) => {
  if (nome === "empresas") return;
  campo.addEventListener("change", () => {
    enviar({ type: "SCR_SALVAR_CONFIG", config: lerConfigDaUI() });
  });
});

// O plano é recalculado ao digitar, para não haver surpresa no volume.
campos.empresas.addEventListener("input", atualizarPlano);
campos.keyword.addEventListener("input", atualizarPlano);

// Eventos do background enquanto o popup está aberto.
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "SCR_FILA_EVENTO") return;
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

(async () => {
  const guardado = await chrome.storage.local.get(CHAVE_RASCUNHO);
  if (guardado[CHAVE_RASCUNHO]) campos.empresas.value = guardado[CHAVE_RASCUNHO];
  await atualizar();
  atualizarPlano();
})();
