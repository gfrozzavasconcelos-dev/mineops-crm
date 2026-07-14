// review.js — tela de revisão dos contatos consolidados e classificados
// (Seção 16-17). Só LÊ o resultado final já salvo em chrome.storage.local
// (via EC_EXTRATOR_GET_RESULTADO_FINAL) — nunca dispara nova extração, nunca
// abre perfis individuais, nunca envia nada ao CRM (Seção 18: os stubs de
// lib/crmStub.js continuam intocados, esta tela não os chama).

let resultado = null;
let selecionados = new Set(); // linkedinSlug dos contatos marcados nesta sessão de revisão.
let ordemPontuacaoAsc = false;
let filtros = {
  busca: "",
  empresa: "",
  palavraChave: "",
  prioridade: "",
  area: "",
  senioridade: "",
};

const el = (id) => document.getElementById(id);

const TAG_CLASSE = {
  "Prioridade A": "tag-a",
  "Prioridade B": "tag-b",
  "Prioridade C": "tag-c",
  "Prioridade D": "tag-d",
  Descartado: "tag-descartado",
};

function escapeHtml(texto) {
  return String(texto ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

function construirObservacaoVinculo(c) {
  const partes = [];
  if (c.possivelVinculoMultiplo) {
    const empresas = (c.empresasEncontradas || [])
      .map((e) => e.empresaNome || e.empresaSlug)
      .filter(Boolean)
      .join(", ");
    partes.push(
      `Encontrado em mais de uma empresa (${empresas || "empresas distintas"}) — revisar manualmente antes de qualquer contato.`,
    );
  }
  if (c.possivelDuplicidade) {
    partes.push(
      "Nome repetido em outro registro com LinkedIn diferente — possível duplicidade, não removida automaticamente.",
    );
  }
  return partes.length ? partes.join(" ") : "Nenhuma observação de vínculo.";
}

async function carregarResultado() {
  const resposta = await chrome.runtime.sendMessage({ type: "EC_EXTRATOR_GET_RESULTADO_FINAL" });
  resultado = resposta?.resultado || null;
  if (
    !resultado ||
    !Array.isArray(resultado.classificados) ||
    resultado.classificados.length === 0
  ) {
    el("semDados").classList.remove("escondido");
    el("painelDados").classList.add("escondido");
    return;
  }
  el("semDados").classList.add("escondido");
  el("painelDados").classList.remove("escondido");
  popularFiltros();
  renderCardsResumo();
  renderTabela();
  renderRankings();
}

function popularFiltros() {
  const empresas = new Map();
  const palavrasChave = new Set();
  const areas = new Set();
  const senioridades = new Set();

  for (const c of resultado.classificados) {
    if (c.empresaSlug) empresas.set(c.empresaSlug, c.empresaNome || c.empresaSlug);
    for (const pc of c.palavrasChaveEncontradas || []) palavrasChave.add(pc);
    if (c.areaPrincipal) areas.add(c.areaPrincipal);
    if (c.senioridadeNormalizada) senioridades.add(c.senioridadeNormalizada);
  }

  preencherSelect(
    el("filtroEmpresa"),
    [...empresas.entries()].map(([slug, nome]) => ({ valor: slug, rotulo: nome })),
    "Empresa: todas",
  );
  preencherSelect(
    el("filtroPalavraChave"),
    [...palavrasChave].sort().map((p) => ({ valor: p, rotulo: p })),
    "Palavra-chave: todas",
  );
  preencherSelect(
    el("filtroArea"),
    [...areas].sort().map((a) => ({ valor: a, rotulo: a })),
    "Área: todas",
  );
  preencherSelect(
    el("filtroSenioridade"),
    [...senioridades].sort().map((s) => ({ valor: s, rotulo: s })),
    "Senioridade: todas",
  );
}

function preencherSelect(selectEl, opcoes, rotuloPadrao) {
  const valorAtual = selectEl.value;
  selectEl.innerHTML = `<option value="">${escapeHtml(rotuloPadrao)}</option>`;
  for (const o of opcoes) {
    const opt = document.createElement("option");
    opt.value = o.valor;
    opt.textContent = o.rotulo;
    selectEl.appendChild(opt);
  }
  selectEl.value = valorAtual;
}

function renderCardsResumo() {
  const r = resultado.resumo || {};
  const cont = r.contagemPrioridade || {};
  const cards = [
    { rotulo: "Total extraído", valor: r.totalExtraido ?? 0, classe: "" },
    { rotulo: "URLs únicas", valor: r.urlsUnicas ?? 0, classe: "" },
    { rotulo: "Duplicidades removidas", valor: r.duplicidadesRemovidas ?? 0, classe: "" },
    { rotulo: "Inválidos", valor: r.invalidos ?? 0, classe: "" },
    { rotulo: "Possíveis vínculos externos", valor: r.possiveisVinculosMultiplos ?? 0, classe: "" },
    { rotulo: "Prioridade A", valor: cont["Prioridade A"] ?? 0, classe: "prio-a" },
    { rotulo: "Prioridade B", valor: cont["Prioridade B"] ?? 0, classe: "prio-b" },
    { rotulo: "Prioridade C", valor: cont["Prioridade C"] ?? 0, classe: "prio-c" },
    { rotulo: "Prioridade D", valor: cont["Prioridade D"] ?? 0, classe: "prio-d" },
    { rotulo: "Descartados", valor: cont["Descartado"] ?? 0, classe: "descartado" },
    { rotulo: "Total abordável", valor: r.totalAbordavel ?? 0, classe: "" },
  ];
  el("cardsResumo").innerHTML = cards
    .map(
      (c) =>
        `<div class="card-resumo ${c.classe}"><div class="valor">${c.valor}</div><div class="rotulo">${escapeHtml(c.rotulo)}</div></div>`,
    )
    .join("");
}

function listaFiltrada() {
  const busca = filtros.busca.trim().toLowerCase();
  let lista = resultado.classificados.filter((c) => {
    if (filtros.empresa && c.empresaSlug !== filtros.empresa) return false;
    if (filtros.palavraChave && !(c.palavrasChaveEncontradas || []).includes(filtros.palavraChave))
      return false;
    if (filtros.prioridade && c.prioridade !== filtros.prioridade) return false;
    if (filtros.area && c.areaPrincipal !== filtros.area) return false;
    if (filtros.senioridade && c.senioridadeNormalizada !== filtros.senioridade) return false;
    if (busca) {
      const alvo = `${c.nome || ""} ${c.cargoOriginal || ""}`.toLowerCase();
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });
  lista = [...lista].sort((a, b) =>
    ordemPontuacaoAsc ? a.pontuacao - b.pontuacao : b.pontuacao - a.pontuacao,
  );
  return lista;
}

function renderTabela() {
  const lista = listaFiltrada();
  const corpo = el("corpoTabela");
  corpo.innerHTML = lista
    .map((c) => {
      const marcado = selecionados.has(c.linkedinSlug);
      const sinais = [
        c.possivelVinculoMultiplo ? '<span class="sinal">Vínculo múltiplo</span>' : "",
        c.possivelDuplicidade ? '<span class="sinal">Poss. duplicidade</span>' : "",
      ].join("");
      return `
        <tr data-slug="${escapeHtml(c.linkedinSlug)}">
          <td class="col-check"><input type="checkbox" class="check-linha" ${marcado ? "checked" : ""} /></td>
          <td class="nome-cel">${escapeHtml(c.nome)}<br/><a class="link-perfil" href="${escapeHtml(c.linkedin)}" target="_blank" rel="noopener">ver perfil ↗</a></td>
          <td>${escapeHtml(c.cargoOriginal)}</td>
          <td>${escapeHtml(c.empresaNome || c.empresaSlug || "—")}</td>
          <td>${(c.palavrasChaveEncontradas || []).map((p) => escapeHtml(p)).join(", ")}</td>
          <td>${escapeHtml(c.senioridadeNormalizada)}</td>
          <td>${escapeHtml(c.areaPrincipal)}</td>
          <td class="col-score">${c.pontuacao}</td>
          <td><span class="tag ${TAG_CLASSE[c.prioridade] || "tag-d"}">${escapeHtml(c.prioridade)}</span></td>
          <td>${sinais || "—"}</td>
          <td><button class="btn-detalhe" data-slug="${escapeHtml(c.linkedinSlug)}">Ver</button></td>
        </tr>`;
    })
    .join("");

  corpo.querySelectorAll(".check-linha").forEach((chk) => {
    chk.addEventListener("change", (ev) => {
      const slug = ev.target.closest("tr").dataset.slug;
      if (ev.target.checked) selecionados.add(slug);
      else selecionados.delete(slug);
      atualizarContadorSelecao();
    });
  });
  corpo.querySelectorAll(".btn-detalhe").forEach((btn) => {
    btn.addEventListener("click", () => abrirModal(btn.dataset.slug));
  });

  atualizarContadorSelecao();
}

function atualizarContadorSelecao() {
  el("selecaoContador").textContent = `${selecionados.size} selecionado(s)`;
  const filtrados = listaFiltrada();
  const todosMarcados =
    filtrados.length > 0 && filtrados.every((c) => selecionados.has(c.linkedinSlug));
  el("checkTodosCabecalho").checked = todosMarcados;
}

function abrirModal(slug) {
  const c = resultado.classificados.find((x) => x.linkedinSlug === slug);
  if (!c) return;
  el("modalNome").textContent = c.nome;
  el("modalCargo").textContent = c.cargoOriginal;
  el("modalJustificativa").textContent = c.justificativa || "—";
  el("modalGancho").textContent =
    c.ganchoSimul8 || "Sem gancho — perfil descartado ou sem aderência identificada.";
  el("modalVinculo").textContent = construirObservacaoVinculo(c);
  el("modalDetalhe").classList.remove("escondido");
}
el("btnFecharModal").addEventListener("click", () => el("modalDetalhe").classList.add("escondido"));
el("modalDetalhe").addEventListener("click", (ev) => {
  if (ev.target === el("modalDetalhe")) el("modalDetalhe").classList.add("escondido");
});

// --- Filtros ---
el("filtroBusca").addEventListener("input", (ev) => {
  filtros.busca = ev.target.value;
  renderTabela();
});
el("filtroEmpresa").addEventListener("change", (ev) => {
  filtros.empresa = ev.target.value;
  renderTabela();
});
el("filtroPalavraChave").addEventListener("change", (ev) => {
  filtros.palavraChave = ev.target.value;
  renderTabela();
});
el("filtroPrioridade").addEventListener("change", (ev) => {
  filtros.prioridade = ev.target.value;
  renderTabela();
});
el("filtroArea").addEventListener("change", (ev) => {
  filtros.area = ev.target.value;
  renderTabela();
});
el("filtroSenioridade").addEventListener("change", (ev) => {
  filtros.senioridade = ev.target.value;
  renderTabela();
});

el("thPontuacao").addEventListener("click", () => {
  ordemPontuacaoAsc = !ordemPontuacaoAsc;
  el("thPontuacao").textContent = `Pontuação ${ordemPontuacaoAsc ? "▴" : "▾"}`;
  renderTabela();
});

// --- Seleção — os 4 controles operam sobre a lista FILTRADA no momento do clique;
// "Desmarcar todos" limpa a seleção inteira, inclusive fora do filtro atual. ---
el("checkTodosCabecalho").addEventListener("change", (ev) => {
  const filtrados = listaFiltrada();
  for (const c of filtrados) {
    if (ev.target.checked) selecionados.add(c.linkedinSlug);
    else selecionados.delete(c.linkedinSlug);
  }
  renderTabela();
});
el("btnSelecionarTodos").addEventListener("click", () => {
  listaFiltrada().forEach((c) => selecionados.add(c.linkedinSlug));
  renderTabela();
});
el("btnSelecionarA").addEventListener("click", () => {
  listaFiltrada()
    .filter((c) => c.prioridade === "Prioridade A")
    .forEach((c) => selecionados.add(c.linkedinSlug));
  renderTabela();
});
el("btnSelecionarAB").addEventListener("click", () => {
  listaFiltrada()
    .filter((c) => c.prioridade === "Prioridade A" || c.prioridade === "Prioridade B")
    .forEach((c) => selecionados.add(c.linkedinSlug));
  renderTabela();
});
el("btnDesmarcarTodos").addEventListener("click", () => {
  selecionados.clear();
  renderTabela();
});

// --- Copiar (Seção 16) — formato adaptado do padrão "Empresa | Nome | Cargo | LinkedIn |
// Prioridade | Pontuação" (o campo "Status" do conector individual não existe para
// contatos extraídos em massa, que não têm status de abordagem próprio). ---
function linhaCopia(c) {
  return [
    c.empresaNome || c.empresaSlug || "—",
    c.nome,
    c.cargoOriginal,
    c.linkedin,
    c.prioridade,
    c.pontuacao,
  ].join(" | ");
}
async function copiarTexto(texto, botao, rotuloOriginal) {
  if (!texto) return;
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = texto;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
  botao.textContent = "✔ Copiado!";
  setTimeout(() => {
    botao.textContent = rotuloOriginal;
  }, 1800);
}
el("btnCopiarSelecionados").addEventListener("click", (ev) => {
  const linhas = resultado.classificados
    .filter((c) => selecionados.has(c.linkedinSlug))
    .map(linhaCopia);
  copiarTexto(linhas.join("\n"), ev.target, "Copiar selecionados");
});
el("btnCopiarBruto").addEventListener("click", (ev) => {
  const linhas = listaFiltrada().map(linhaCopia);
  copiarTexto(linhas.join("\n"), ev.target, "Copiar todos (filtrados)");
});

// --- Tabs ---
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("ativo"));
    btn.classList.add("ativo");
    el("abaContatos").classList.toggle("escondido", btn.dataset.tab !== "contatos");
    el("abaRankings").classList.toggle("escondido", btn.dataset.tab !== "rankings");
  });
});

// --- Rankings (Seção 17) ---
const RANKINGS_ROTULOS = [
  ["top30Geral", "Top 30 geral"],
  ["top10Operacoes", "Top 10 — Operações"],
  ["top10Planejamento", "Top 10 — Planejamento"],
  ["top10ManutencaoConfiabilidade", "Top 10 — Manutenção e Confiabilidade"],
  ["top10LogisticaFerroviaPortos", "Top 10 — Logística, Ferrovia e Portos"],
  ["top10ProjetosCapexImplantacao", "Top 10 — Projetos, CAPEX e Implantação"],
  ["top10ExcelenciaProcessosTecnologia", "Top 10 — Excelência Operacional, Processos e Tecnologia"],
];
function renderRankings() {
  const rankings = resultado.rankings || {};
  el("rankingsGrid").innerHTML = RANKINGS_ROTULOS.map(([chave, rotulo]) => {
    const lista = rankings[chave] || [];
    const itens = lista.length
      ? lista
          .map(
            (c) =>
              `<li><span class="rk-nome">${escapeHtml(c.nome)} — ${escapeHtml(c.empresaNome || c.empresaSlug || "—")}</span><span class="rk-score">${c.pontuacao}</span></li>`,
          )
          .join("")
      : '<li class="vazio">Nenhum contato abordável nesta categoria.</li>';
    return `<div class="ranking-card"><h3>${escapeHtml(rotulo)} (${lista.length})</h3><ol>${itens}</ol></div>`;
  }).join("");
}

el("btnAtualizar").addEventListener("click", carregarResultado);

carregarResultado();
