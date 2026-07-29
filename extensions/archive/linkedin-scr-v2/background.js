// background.js — EC Projetos LinkedIn Extractor v3
// Orquestra as 2 etapas: rolagem + coleta de texto + coleta de links

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'EC_START') {
    iniciarExtracao(msg.tabId, msg.config);
  }
  if (msg.type === 'EC_STOP_CMD') {
    chrome.scripting.executeScript({
      target: { tabId: msg.tabId },
      func: () => { window.__EC_STOP = true; }
    }).catch(() => {});
  }
  return false;
});

async function iniciarExtracao(tabId, config) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: runExtraction,
      args: [config.scrollWait, config.clickWait, config.maxTentativas]
    });
  } catch (e) {
    chrome.runtime.sendMessage({
      type: 'EC_ERROR',
      message: 'Falha ao injetar script: ' + e.message
    }).catch(() => {});
  }
}

function runExtraction(scrollWait, clickWait, maxTentativas) {
  if (window.__EC_RUNNING) return;
  window.__EC_RUNNING = true;
  window.__EC_STOP = false;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const send  = (type, data) => {
    try { chrome.runtime.sendMessage({ type, ...data }); } catch(e) {}
  };

  // ── Scroll robusto ────────────────────────────────────────────────────────
  function scrollToBottom() {
    window.scrollTo(0, document.body.scrollHeight);
    document.documentElement.scrollTop = document.documentElement.scrollHeight;
    const main = document.querySelector('main');
    if (main) main.scrollTop = main.scrollHeight;
  }

  function scrollToTop() {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    const main = document.querySelector('main');
    if (main) main.scrollTop = 0;
  }

  function scrollToPos(pos) {
    window.scrollTo(0, pos);
    document.documentElement.scrollTop = pos;
  }

  // ── Botão "Exibir mais" ───────────────────────────────────────────────────
  function findBotao() {
    return document.querySelector('button.scaffold-finite-scroll__load-button');
  }

  // ── ETAPA 1: Rolar + clicar até esgotar todos os cards ───────────────────
  async function etapa1() {
    let clicks = 0;
    let semBotao = 0;

    while (clicks < maxTentativas && !window.__EC_STOP) {
      scrollToBottom();
      await sleep(scrollWait);

      const botao = findBotao();

      if (botao) {
        semBotao = 0;
        botao.scrollIntoView({ block: 'center' });
        await sleep(200);
        botao.click();
        clicks++;
        send('EC_PROGRESS', {
          clicks,
          maxClicks: maxTentativas,
          phase: `Etapa 1 — Carregando cards... (${clicks} cliques)`
        });
        await sleep(clickWait);
      } else {
        semBotao++;
        send('EC_PROGRESS', {
          clicks,
          maxClicks: maxTentativas,
          phase: `Etapa 1 — Verificando fim de página... (${semBotao}/3)`
        });
        if (semBotao >= 3) break;
        await sleep(2000);
      }
    }
    return clicks;
  }

  // ── ETAPA 2: Rolar devagar do topo ao fim para renderizar todos os cards ──
  async function etapa2() {
    send('EC_PROGRESS', { clicks: 0, maxClicks: 1, phase: 'Etapa 2 — Renderizando todos os cards...' });
    scrollToTop();
    await sleep(1000);

    const totalH = document.documentElement.scrollHeight;
    const steps  = 40;
    for (let i = 1; i <= steps; i++) {
      if (window.__EC_STOP) return;
      scrollToPos(Math.floor((totalH / steps) * i));
      await sleep(100);
    }
    await sleep(800);
  }

  // ── ETAPA 3: Coletar texto dos cards (nome + cargo) ───────────────────────
  async function etapa3() {
    send('EC_PROGRESS', { clicks: 0, maxClicks: 1, phase: 'Etapa 3 — Coletando nomes e cargos...' });
    await sleep(300);

    const perfis = [];
    const vistos = new Set();

    const anchors = Array.from(document.querySelectorAll('a[href*="/in/"]'));

    for (const a of anchors) {
      const href = a.href.split('?')[0];
      if (!href || href.includes('miniProfile') || href.includes('/in/undefined')) continue;
      if (vistos.has(href)) continue;
      vistos.add(href);

      // Sobe 4 níveis — container isolado de um card (validado no console)
      let container = a;
      for (let i = 0; i < 4; i++) {
        if (!container.parentElement) break;
        container = container.parentElement;
      }

      const linhas = (container.innerText || '')
        .split('\n')
        .map(l => l.trim())
        .filter(l => l.length > 0);

      // Nome = linha 0
      const nome = linhas[0] || '—';

      // Filtro de lixo validado no console — barra grau, botões e ruídos
      const ehLixo = (l) => {
        const ll = l.toLowerCase();
        return (
          /^·\s*[23]/.test(l) ||
          ll.startsWith('conexão de') ||
          ll.startsWith('conectar') ||
          ll.startsWith('connect') ||
          ll.startsWith('seguir') ||
          ll.startsWith('follow') ||
          ll.startsWith('mensagem') ||
          ll.startsWith('message') ||
          ll.startsWith('enviar') ||
          ll.startsWith('pendente') ||
          ll.includes('conexão em comum') ||
          ll.includes('conexões em comum') ||
          ll.includes('seguidores') ||
          ll.includes('fornece serviços') ||
          ll.includes('está buscando emprego') ||
          ll === nome.toLowerCase()
        );
      };

      // Cargo = primeira linha após o nome que não seja lixo
      const cargo = linhas.find((l, i) => i > 0 && !ehLixo(l) && l.length > 3) || '—';

      if (nome && nome.length > 1 && nome !== '—') {
        perfis.push({ nome, cargo, link: href });
      }
    }

    return perfis;
  }

  // ── ETAPA 4: Coletar links limpos ────────────────────────────────────────
  async function etapa4(perfisExistentes) {
    send('EC_PROGRESS', { clicks: 0, maxClicks: 1, phase: 'Etapa 4 — Coletando links...' });
    await sleep(200);

    // Todos os links /in/ da página, limpos
    const todosLinks = Array.from(document.querySelectorAll('a[href*="/in/"]'))
      .map(a => a.href.split('?')[0])
      .filter(h => h && !h.includes('miniProfile') && !h.includes('/in/undefined'))
      .filter((v, i, arr) => arr.indexOf(v) === i);

    // Adiciona links que não foram capturados na etapa 3
    for (const link of todosLinks) {
      if (!perfisExistentes.find(p => p.link === link)) {
        perfisExistentes.push({ nome: '—', cargo: '—', link });
      }
    }

    return perfisExistentes;
  }

  // ── MAIN ──────────────────────────────────────────────────────────────────
  async function run() {
    // Etapa 1: rolar e carregar tudo
    await etapa1();
    if (window.__EC_STOP) {
      send('EC_ERROR', { message: 'Interrompido pelo usuário.' });
      window.__EC_RUNNING = false;
      return;
    }

    // Etapa 2: renderizar cards rolando devagar
    await etapa2();
    if (window.__EC_STOP) {
      send('EC_ERROR', { message: 'Interrompido pelo usuário.' });
      window.__EC_RUNNING = false;
      return;
    }

    // Etapa 3: coletar texto (nome + cargo)
    const perfis = await etapa3();

    // Etapa 4: garantir todos os links
    const contatos = await etapa4(perfis);

    send('EC_PROGRESS', { clicks: 0, maxClicks: 1, phase: 'Concluindo...' });
    await sleep(300);

    send('EC_DONE', { contacts: contatos });
    window.__EC_RUNNING = false;
  }

  run().catch(e => {
    send('EC_ERROR', { message: e.message });
    window.__EC_RUNNING = false;
  });
}
