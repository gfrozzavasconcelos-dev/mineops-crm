// ---------------------------------------------------------------------------
// content.js — driver de DOM da coleta. Depende de scraper-core.js (carregado
// antes pelo manifest); toda regra de decisão vive lá, aqui só há interação com
// a página: rolagem, "Exibir mais", filtro por palavra-chave e espera.
//
// Diferenças em relação às versões anteriores:
//  - Antes este arquivo era INERTE (um listener de 3 linhas que não tratava
//    nada) e a coleta era uma função serializada injetada por executeScript.
//    Agora a coleta é um content script de verdade, o que permite reutilizar
//    scraper-core.js em vez de duplicar a extração (a v3 tinha runExtraction e
//    runExtractionFila quase idênticas, ~130 linhas repetidas).
//  - Kill switch de verdade, checado dentro de TODOS os loops (a variante eexxx
//    usava `while (true)` sem flag: o botão "Parar" não parava nada).
//  - Espera por conteúdo pronto (watchdog) em vez de sleep fixo.
//  - Teto de cliques sempre aplicado (a eexxx não tinha nenhum).
// ---------------------------------------------------------------------------

(() => {
  const ESTADO = { rodando: false, parar: false };

  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

  function progresso(fase, dados) {
    try {
      chrome.runtime.sendMessage({ type: "SCR_PROGRESSO", fase, ...(dados || {}) });
    } catch {
      /* popup fechado — progresso é best-effort, a coleta não depende dele */
    }
  }

  function rolarParaFim() {
    window.scrollTo(0, document.body.scrollHeight);
    if (document.documentElement) {
      document.documentElement.scrollTop = document.documentElement.scrollHeight;
    }
    const main = document.querySelector("main");
    if (main) main.scrollTop = main.scrollHeight;
  }

  /**
   * Botão "Exibir mais resultados". Duas estratégias, em ordem: a classe interna
   * do LinkedIn (precisa quando existe) e, se ela mudar, busca pelo TEXTO do
   * botão. As versões antigas dependiam só de
   * `button.scaffold-finite-scroll__load-button` — uma renomeação parava a
   * coleta em silêncio, sem nenhum aviso ao usuário.
   */
  function acharBotaoCarregarMais() {
    const porClasse = document.querySelector("button.scaffold-finite-scroll__load-button");
    if (porClasse && !porClasse.disabled) return porClasse;
    const rotulos = [
      "exibir mais resultados",
      "mostrar mais resultados",
      "show more results",
      "carregar mais",
      "load more",
      "ver mais",
    ];
    for (const b of document.querySelectorAll("button")) {
      if (b.disabled) continue;
      const t = scrNormalizar(b.innerText || b.textContent || "");
      if (t && rotulos.some((r) => t.includes(scrNormalizar(r)))) return b;
    }
    return null;
  }

  function contarPerfisNaPagina() {
    const slugs = new Set();
    for (const a of document.querySelectorAll('a[href*="/in/"]')) {
      const c = scrCanonizarUrlPerfil(a.getAttribute("href"));
      if (c) slugs.add(c.slug);
    }
    return slugs.size;
  }

  /**
   * Espera o conteúdo REAL aparecer, em vez de confiar num sleep fixo. O React
   * do LinkedIn monta depois do `load`: dormir 3s às vezes é pouco e quase
   * sempre é desperdício. Termina no instante em que a contagem de perfis
   * estabiliza — evita extrair no meio da montagem, com metade dos cards ainda
   * ausentes (causa de coleta silenciosamente incompleta nas versões antigas).
   */
  async function aguardarConteudo({ timeoutMs = 30000, intervaloMs = 400 } = {}) {
    const limite = Date.now() + timeoutMs;
    let ultima = -1;
    let estavel = 0;
    while (Date.now() < limite) {
      if (ESTADO.parar) return { ok: false, motivo: "INTERROMPIDO" };
      const n = contarPerfisNaPagina();
      if (n > 0) {
        if (n === ultima) {
          estavel++;
          if (estavel >= 2) return { ok: true, perfis: n };
        } else {
          estavel = 0;
        }
        ultima = n;
      }
      await dormir(intervaloMs);
    }
    return { ok: false, motivo: "TIMEOUT_CONTEUDO" };
  }

  /**
   * Aplica filtro por palavra-chave no campo de busca de funcionários da
   * empresa, delegando o filtro ao próprio LinkedIn — muito mais eficiente que
   * baixar a empresa inteira e filtrar depois.
   *
   * Melhoria sobre a variante eexxx, que trazia isto hardcoded como a única
   * string 'gerente' — o que descartava justamente diretor e superintendente,
   * público-alvo MAIS alto que gerente. Aqui a palavra vem por parâmetro.
   *
   * A escrita usa o setter nativo + eventos: `campo.value = x` puro não é
   * percebido pelo React, que mantém o próprio estado interno.
   */
  async function aplicarFiltroKeyword(keyword, esperaMs) {
    const alvo = scrLimpar(keyword);
    if (!alvo) return { aplicado: false, motivo: "SEM_KEYWORD" };

    const seletores = [
      "textarea.org-people__search-input",
      'textarea[placeholder*="funcionários"]',
      'textarea[placeholder*="funcionarios"]',
      'textarea[placeholder*="cargo"]',
      'textarea[placeholder*="palavra-chave"]',
      'textarea[placeholder*="employees"]',
      'input[placeholder*="funcionários"]',
      'input[placeholder*="employees"]',
    ];
    let campo = null;
    for (const s of seletores) {
      campo = document.querySelector(s);
      if (campo) break;
    }
    if (!campo) {
      // NUNCA seguir em silêncio: a eexxx só fazia console.warn e coletava a
      // empresa inteira, dando ao usuário a impressão de que o filtro pegou.
      return { aplicado: false, motivo: "CAMPO_NAO_ENCONTRADO" };
    }

    const proto =
      campo.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descritor = Object.getOwnPropertyDescriptor(proto, "value");
    campo.focus();
    if (descritor && descritor.set) descritor.set.call(campo, alvo);
    else campo.value = alvo;
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
    for (const tipo of ["keydown", "keyup"]) {
      campo.dispatchEvent(
        new KeyboardEvent(tipo, {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
        }),
      );
    }

    await dormir(typeof esperaMs === "number" ? esperaMs : 2500);
    return { aplicado: true };
  }

  /** Carrega todos os cards: rola, clica em "Exibir mais", respeita o teto. */
  async function carregarTodosOsCards(cfg) {
    let cliques = 0;
    let semBotao = 0;
    const teto = Math.max(1, cfg.maxCliques);

    while (cliques < teto) {
      if (ESTADO.parar) return { cliques, interrompido: true };
      rolarParaFim();
      await dormir(cfg.esperaRolagem);
      if (ESTADO.parar) return { cliques, interrompido: true };

      const botao = acharBotaoCarregarMais();
      if (botao) {
        semBotao = 0;
        try {
          botao.scrollIntoView({ block: "center" });
        } catch {
          /* elemento pode ter saído do DOM entre achar e rolar */
        }
        await dormir(200);
        if (ESTADO.parar) return { cliques, interrompido: true };
        botao.click();
        cliques++;
        progresso("carregando", { cliques, maxCliques: teto, perfis: contarPerfisNaPagina() });
        await dormir(cfg.esperaClique);
      } else {
        semBotao++;
        progresso("verificando-fim", { cliques, maxCliques: teto, tentativa: semBotao });
        if (semBotao >= 3) break;
        await dormir(1500);
      }
    }
    return { cliques, interrompido: false, tetoAtingido: cliques >= teto };
  }

  /**
   * Rolagem lenta do topo ao fim para forçar a renderização por viewport dos
   * cards já carregados (lazy render). Sem isto, `innerText` de card fora da
   * viewport pode vir vazio — e a linha viraria um descarte "SEM_NOME".
   */
  async function renderizarTodos() {
    progresso("renderizando", {});
    window.scrollTo(0, 0);
    await dormir(600);
    const altura = document.documentElement.scrollHeight;
    const passos = 30;
    for (let i = 1; i <= passos; i++) {
      if (ESTADO.parar) return;
      window.scrollTo(0, Math.floor((altura / passos) * i));
      await dormir(90);
    }
    await dormir(500);
  }

  /** Coleta completa da página atual. Nunca lança — sempre devolve um veredito. */
  async function coletar(config) {
    if (ESTADO.rodando) {
      return { ok: false, code: "JA_RODANDO", message: "Coleta já em andamento nesta aba." };
    }
    ESTADO.rodando = true;
    ESTADO.parar = false;

    const num = (v, padrao) => (Number(v) > 0 ? Number(v) : padrao);
    const cfg = {
      esperaRolagem: num(config?.esperaRolagem, 600),
      esperaClique: num(config?.esperaClique, 800),
      maxCliques: num(config?.maxCliques, 200),
      esperaKeyword: num(config?.esperaKeyword, 2500),
      keyword: config?.keyword || "",
      empresa: config?.empresa || null,
      empresaUrl: config?.empresaUrl || null,
    };

    try {
      const validacao = scrValidarPagina({
        url: location.href,
        texto: (document.body && document.body.innerText) || "",
      });
      if (!validacao.ok) return { ok: false, code: validacao.motivo, message: validacao.detalhe };

      progresso("aguardando-conteudo", {});
      const pronto = await aguardarConteudo({});
      if (!pronto.ok) {
        return pronto.motivo === "INTERROMPIDO"
          ? { ok: false, code: "INTERROMPIDO", message: "Interrompido pelo usuário." }
          : {
              ok: false,
              code: pronto.motivo,
              message: "Nenhum perfil apareceu na página no tempo esperado.",
            };
      }

      let filtro = { aplicado: false, motivo: "SEM_KEYWORD" };
      if (cfg.keyword) {
        progresso("filtrando", { keyword: cfg.keyword });
        filtro = await aplicarFiltroKeyword(cfg.keyword, cfg.esperaKeyword);
        if (filtro.aplicado) await aguardarConteudo({ timeoutMs: 15000 });
      }

      const carga = await carregarTodosOsCards(cfg);
      if (ESTADO.parar)
        return { ok: false, code: "INTERROMPIDO", message: "Interrompido pelo usuário." };

      await renderizarTodos();
      if (ESTADO.parar)
        return { ok: false, code: "INTERROMPIDO", message: "Interrompido pelo usuário." };

      progresso("extraindo", {});
      const { aceitos, rejeitados } = scrExtrairPerfis(document, {
        empresa: cfg.empresa,
        empresaUrl: cfg.empresaUrl,
      });

      return {
        ok: true,
        perfis: aceitos,
        rejeitados: rejeitados.map((r) => ({ motivo: r.motivo, detalhe: r.detalhe })),
        meta: {
          cliques: carga.cliques,
          tetoAtingido: Boolean(carga.tetoAtingido),
          filtroKeyword: cfg.keyword || null,
          filtroAplicado: filtro.aplicado,
          filtroMotivo: filtro.aplicado ? null : filtro.motivo,
          url: location.href,
        },
      };
    } catch (err) {
      return { ok: false, code: "ERRO_COLETA", message: String((err && err.message) || err) };
    } finally {
      ESTADO.rodando = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== "string") return false;

    if (msg.type === "SCR_PING") {
      sendResponse({ ok: true, rodando: ESTADO.rodando, url: location.href });
      return false;
    }
    if (msg.type === "SCR_PARAR") {
      ESTADO.parar = true;
      sendResponse({ ok: true });
      return false;
    }
    if (msg.type === "SCR_COLETAR") {
      coletar(msg.config).then(sendResponse);
      return true; // resposta assíncrona
    }
    return false;
  });
})();
