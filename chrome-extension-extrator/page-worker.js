// page-worker.js — código executado DENTRO da aba Pessoas do LinkedIn via
// chrome.scripting.executeScript({func: executarBuscaEExtracao, args:[...]}).
//
// ATENÇÃO — leia antes de alterar: uma função passada como `func` para
// chrome.scripting.executeScript é serializada (Function.prototype.toString)
// e reexecutada isolada no contexto da página — ela NÃO tem acesso a nada de
// fora do próprio corpo da função (nem import, nem closures de módulo). Por
// isso a lógica de extração de nome/cargo/link aqui dentro é uma CÓPIA
// intencional da mesma regra já testada em lib/extraction.js (ver
// page-worker.test.mjs, que testa exatamente esta função via um DOM fake, e
// compara o resultado com lib/extraction.js sobre os mesmos dados) — ao
// alterar uma, alterar a outra e os dois arquivos de teste.
//
// Maior incerteza deste arquivo (documentada no relatório da tarefa): os
// seletores do CAMPO DE BUSCA da aba Pessoas (localizarCampoBusca) não foram
// validados contra o DOM real do LinkedIn nesta sessão — usam estratégia de
// múltiplos fallbacks (role/aria-label -> placeholder -> classe conhecida) e
// timeout limitado (nunca loop infinito), mas precisam de validação manual
// antes de uso em produção. Os seletores de "Exibir mais"/links de perfil já
// eram usados pela extração atual e continuam os mesmos.

/**
 * @param {{palavraChave: string, scrollWait: number, clickWait: number, maxTentativas: number}} config
 * @returns {Promise<{perfis: Array<{nome:string,cargo:string,link:string}>, semResultado: boolean, avisoLimite: boolean, erro: string|null}>}
 */
export function executarBuscaEExtracao(config) {
  const { palavraChave, scrollWait, clickWait, maxTentativas } = config;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // --- Seção 6: localizar elementos reais da aba Pessoas, com fallback ----
  function localizarCampoBusca() {
    // Estratégia 1: role + aria-label (PT/EN/ES) — prioridade pedida na Seção 6.
    const porAria = document.querySelector(
      'input[role="combobox"][aria-label*="uscar" i], input[aria-label*="uscar" i], ' +
        'input[aria-label*="earch" i], input[aria-label*="uscar por nome" i]',
    );
    if (porAria) return porAria;
    // Estratégia 2: placeholder semântico.
    const porPlaceholder = document.querySelector(
      'input[placeholder*="uscar" i], input[placeholder*="earch" i], input[placeholder*="ombre" i]',
    );
    if (porPlaceholder) return porPlaceholder;
    // Estratégia 3 (fallback controlado, precisa validação manual contra o DOM
    // real — ver comentário no topo do arquivo): classe conhecida de busca de
    // pessoas em página de empresa em versões já observadas do LinkedIn.
    const porClasse = document.querySelector(
      ".org-people-search-bar__query-input, input.search-global-typeahead__input",
    );
    return porClasse || null;
  }

  function localizarBotaoLimpar(campo) {
    if (!campo) return null;
    const container = campo.closest("form") || campo.parentElement;
    if (!container) return null;
    return container.querySelector(
      'button[aria-label*="impar" i], button[aria-label*="lear" i], button[type="reset"]',
    );
  }

  function localizarMensagemSemResultado() {
    const candidatos = Array.from(document.querySelectorAll("h2, h3, p, span"));
    return (
      candidatos.find((el) =>
        /nenhum resultado|no results|sin resultados/i.test(el.textContent || ""),
      ) || null
    );
  }

  function contarCardsAtuais() {
    return document.querySelectorAll('a[href*="/in/"]').length;
  }

  function dispararEventoNativo(elemento, valor) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(elemento, valor);
    elemento.dispatchEvent(new Event("input", { bubbles: true }));
    elemento.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /** Espera a lista estabilizar (contagem de cards parar de mudar) ou aparecer "sem resultado" — nunca espera para sempre. */
  async function aguardarEstabilizacao({ maxTentativas: max = 15, intervaloMs = 400 } = {}) {
    let anterior = -1;
    for (let i = 0; i < max; i++) {
      if (window.__EC_STOP) return { estavel: true, semResultado: false };
      if (localizarMensagemSemResultado()) return { estavel: true, semResultado: true };
      const atual = contarCardsAtuais();
      if (atual === anterior && atual > 0) return { estavel: true, semResultado: false };
      anterior = atual;
      await sleep(intervaloMs);
    }
    // Timeout — segue mesmo assim com o que já carregou, nunca trava a fila.
    return { estavel: false, semResultado: false };
  }

  // --- Etapas de rolagem/"Exibir mais" — mesmas regras já validadas da extração atual ---
  function scrollToBottom() {
    window.scrollTo(0, document.body.scrollHeight);
    document.documentElement.scrollTop = document.documentElement.scrollHeight;
    const main = document.querySelector("main");
    if (main) main.scrollTop = main.scrollHeight;
  }
  function scrollToTop() {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    const main = document.querySelector("main");
    if (main) main.scrollTop = 0;
  }
  function scrollToPos(pos) {
    window.scrollTo(0, pos);
    document.documentElement.scrollTop = pos;
  }
  function findBotaoExibirMais() {
    return document.querySelector("button.scaffold-finite-scroll__load-button");
  }

  async function expandirTodosOsCards() {
    let clicks = 0;
    let semBotao = 0;
    let avisoLimite = false;
    while (clicks < maxTentativas) {
      if (window.__EC_STOP) break;
      scrollToBottom();
      await sleep(scrollWait);
      const botao = findBotaoExibirMais();
      if (botao) {
        semBotao = 0;
        botao.scrollIntoView({ block: "center" });
        await sleep(200);
        botao.click();
        clicks++;
        await sleep(clickWait);
      } else {
        semBotao++;
        if (semBotao >= 3) break;
        await sleep(2000);
      }
    }
    if (clicks >= maxTentativas) avisoLimite = true;

    scrollToTop();
    await sleep(1000);
    const totalH = document.documentElement.scrollHeight;
    const passos = 40;
    for (let i = 1; i <= passos; i++) {
      if (window.__EC_STOP) break;
      scrollToPos(Math.floor((totalH / passos) * i));
      await sleep(100);
    }
    await sleep(800);
    return avisoLimite;
  }

  // --- Extração de nome/cargo/link — CÓPIA de lib/extraction.js (ver aviso no topo) ---
  function ehLinhaLixo(l, nome) {
    const ll = (l || "").toLowerCase();
    const nomeLower = (nome || "").toLowerCase();
    return (
      /^·\s*[23]/.test(l || "") ||
      ll.startsWith("conexão de") ||
      ll.startsWith("conectar") ||
      ll.startsWith("connect") ||
      ll.startsWith("seguir") ||
      ll.startsWith("follow") ||
      ll.startsWith("mensagem") ||
      ll.startsWith("message") ||
      ll.startsWith("enviar") ||
      ll.startsWith("pendente") ||
      ll.includes("conexão em comum") ||
      ll.includes("conexões em comum") ||
      ll.includes("seguidores") ||
      ll.includes("fornece serviços") ||
      ll.includes("está buscando emprego") ||
      ll === nomeLower
    );
  }
  function limparLinkPerfil(hrefBruto) {
    if (!hrefBruto) return null;
    const href = hrefBruto.split("?")[0];
    if (!href || !href.includes("/in/")) return null;
    if (href.includes("miniProfile") || href.includes("/in/undefined")) return null;
    return href;
  }
  function extrairPerfisDaPagina() {
    const perfis = [];
    const vistos = new Set();
    const anchors = Array.from(document.querySelectorAll('a[href*="/in/"]'));
    for (const a of anchors) {
      const link = limparLinkPerfil(a.href);
      if (!link || vistos.has(link)) continue;
      vistos.add(link);

      let container = a;
      for (let i = 0; i < 4; i++) {
        if (!container.parentElement) break;
        container = container.parentElement;
      }
      const linhas = (container.innerText || "")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
      const nome = linhas[0] || "—";
      const cargo = linhas.find((l, i) => i > 0 && !ehLinhaLixo(l, nome) && l.length > 3) || "—";
      const nomeValido = nome && nome.length > 1 && nome !== "—";
      perfis.push(nomeValido ? { nome, cargo, link } : { nome: "—", cargo: "—", link });
    }
    return perfis;
  }

  // --- Fluxo principal (Seção 6) ------------------------------------------
  return (async () => {
    try {
      const campo = localizarCampoBusca();
      if (!campo) {
        return {
          perfis: [],
          semResultado: false,
          avisoLimite: false,
          erro: "CAMPO_BUSCA_NAO_ENCONTRADO",
        };
      }

      // 1-4: limpar pesquisa anterior, preencher a nova, disparar input/change.
      dispararEventoNativo(campo, "");
      await sleep(150);
      dispararEventoNativo(campo, palavraChave);

      // 5-6: aguardar mudança da lista + estabilização, com timeout seguro.
      const { semResultado } = await aguardarEstabilizacao();
      if (window.__EC_STOP)
        return { perfis: [], semResultado: false, avisoLimite: false, erro: "CANCELADO" };
      if (semResultado) {
        dispararEventoNativo(campo, "");
        return { perfis: [], semResultado: true, avisoLimite: false, erro: null };
      }

      // 7: executar extração (exibir mais + scroll + parse).
      const avisoLimite = await expandirTodosOsCards();
      const perfis = extrairPerfisDaPagina();

      // 8-9: limpar e aguardar retorno ao estado neutro.
      const botaoLimpar = localizarBotaoLimpar(campo);
      if (botaoLimpar) botaoLimpar.click();
      else dispararEventoNativo(campo, "");
      await sleep(500);

      return { perfis, semResultado: false, avisoLimite, erro: null };
    } catch (e) {
      return {
        perfis: [],
        semResultado: false,
        avisoLimite: false,
        erro: (e && e.message) || "ERRO_INESPERADO",
      };
    }
  })();
}
