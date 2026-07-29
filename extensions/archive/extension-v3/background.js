// background.js — EC Projetos LinkedIn Extractor v4
// ─────────────────────────────────────────────────
// PRESERVADO: runExtraction (etapas 1-4) — não alterada
// ADICIONADO: sistema de fila (START_QUEUE, STOP_QUEUE, PROCESS_NEXT_COMPANY, COMPANY_DONE, COMPANY_FAILED, EXPORT_CSV)

// ══════════════════════════════════════════════════════════════
//  LISTENER PRINCIPAL — despacha todas as mensagens
// ══════════════════════════════════════════════════════════════
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {

  // ── Modo extração simples (preservado) ──────────────────────
  if (msg.type === 'EC_START') {
    iniciarExtracao(msg.tabId, msg.config);
  }
  if (msg.type === 'EC_STOP_CMD') {
    chrome.scripting.executeScript({
      target: { tabId: msg.tabId },
      func: () => { window.__EC_STOP = true; }
    }).catch(() => {});
  }

  // ── Modo fila ───────────────────────────────────────────────
  if (msg.type === 'START_QUEUE')           { iniciarFila(msg.urls, msg.config); }
  if (msg.type === 'STOP_QUEUE')            { pararFila(); }
  if (msg.type === 'EXPORT_CSV')            { exportarCSV(); }
  if (msg.type === 'CLEAR_DATA')            { limparDados(); }
  if (msg.type === 'COMPANY_DONE')          { onEmpresaConcluida(msg.contacts, msg.empresaUrl); }
  if (msg.type === 'COMPANY_FAILED')        { onEmpresaFalhou(msg.empresaUrl, msg.urlFinal, msg.motivo); }

  return false;
});

// ══════════════════════════════════════════════════════════════
//  EXTRAÇÃO SIMPLES — preservada intacta
// ══════════════════════════════════════════════════════════════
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

// ══════════════════════════════════════════════════════════════
//  SISTEMA DE FILA
// ══════════════════════════════════════════════════════════════

let filaConfig = { scrollWait: 600, clickWait: 800, maxTentativas: 200 };
let filaTabId  = null;
const TIMEOUT_EMPRESA = 90000; // 90s por empresa
let timeoutHandle = null;

// ── Iniciar fila ────────────────────────────────────────────
async function iniciarFila(urls, config) {
  if (config) filaConfig = config;

  const fila = {
    queue:           urls,
    currentIndex:    0,
    leads:           [],
    failedCompanies: [],
    isRunning:       true,
    startedAt:       new Date().toISOString(),
    finishedAt:      ''
  };

  await chrome.storage.local.set(fila);
  console.log(`[EC Fila] Iniciando. Total de empresas: ${urls.length}`);
  broadcast({ type: 'QUEUE_STARTED', total: urls.length });
  await processarProxima();
}

// ── Parar fila ──────────────────────────────────────────────
async function pararFila() {
  if (timeoutHandle) clearTimeout(timeoutHandle);
  await chrome.storage.local.set({ isRunning: false });
  if (filaTabId) {
    chrome.scripting.executeScript({
      target: { tabId: filaTabId },
      func: () => { window.__EC_STOP = true; }
    }).catch(() => {});
  }
  broadcast({ type: 'QUEUE_STOPPED' });
  console.log('[EC Fila] Fila interrompida pelo usuário.');
}

// ── Processar próxima empresa ────────────────────────────────
async function processarProxima() {
  const data = await chrome.storage.local.get(['queue','currentIndex','isRunning']);

  if (!data.isRunning) {
    console.log('[EC Fila] Fila parada.');
    return;
  }

  const { queue, currentIndex } = data;

  if (currentIndex >= queue.length) {
    await finalizarFila();
    return;
  }

  const empresaUrl = queue[currentIndex];
  const urlPeople  = normalizarUrl(empresaUrl);

  console.log(`[EC Fila] Empresa ${currentIndex + 1}/${queue.length}: ${empresaUrl}`);
  broadcast({
    type: 'QUEUE_PROGRESS',
    currentIndex,
    total:      queue.length,
    empresaUrl
  });

  // Abre ou reutiliza aba
  try {
    if (filaTabId) {
      try {
        await chrome.tabs.update(filaTabId, { url: urlPeople });
      } catch {
        filaTabId = null;
      }
    }

    if (!filaTabId) {
      const tab = await chrome.tabs.create({ url: urlPeople, active: false });
      filaTabId = tab.id;
    }

    // Timeout de segurança — se a empresa travar, avança
    if (timeoutHandle) clearTimeout(timeoutHandle);
    timeoutHandle = setTimeout(() => {
      console.warn(`[EC Fila] Timeout: ${empresaUrl}`);
      onEmpresaFalhou(empresaUrl, urlPeople, 'Timeout de carregamento');
    }, TIMEOUT_EMPRESA);

    // Aguarda página carregar e injeta extração
    await aguardarCarregamento(filaTabId, empresaUrl, urlPeople);

  } catch (e) {
    console.error(`[EC Fila] Erro ao abrir empresa: ${e.message}`);
    await onEmpresaFalhou(empresaUrl, urlPeople, 'Erro ao abrir aba: ' + e.message);
  }
}

// ── Aguarda carregamento e valida a página ───────────────────
function aguardarCarregamento(tabId, empresaUrl, urlFinal) {
  return new Promise((resolve) => {

    function onUpdated(tid, info) {
      if (tid !== tabId || info.status !== 'complete') return;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();

      // Pequena pausa para renderizar e depois validar + extrair
      setTimeout(async () => {
        try {
          const valido = await validarPagina(tabId);
          if (!valido.ok) {
            await onEmpresaFalhou(empresaUrl, urlFinal, valido.motivo);
            return;
          }
          // Injeta runExtraction no modo fila
          await chrome.scripting.executeScript({
            target: { tabId },
            func: runExtractionFila,
            args: [filaConfig.scrollWait, filaConfig.clickWait, filaConfig.maxTentativas, empresaUrl]
          });
        } catch (e) {
          await onEmpresaFalhou(empresaUrl, urlFinal, 'Erro ao injetar script: ' + e.message);
        }
      }, 3000);
    }

    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

// ── Valida se a página carregou corretamente ─────────────────
async function validarPagina(tabId) {
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const url  = window.location.href;
        const body = document.body ? document.body.innerText : '';

        if (url.includes('/login') || url.includes('/authwall'))
          return { ok: false, motivo: 'Redirecionado para login' };

        const erros = [
          'page not found', 'this page doesn\'t exist',
          'página não encontrada', 'no results found',
          'ooops', 'hmm, this page'
        ];
        if (erros.some(e => body.toLowerCase().includes(e)))
          return { ok: false, motivo: 'Page not found' };

        if (body.length < 500)
          return { ok: false, motivo: 'Página sem conteúdo suficiente' };

        return { ok: true, motivo: '' };
      }
    });
    return result.result;
  } catch (e) {
    return { ok: false, motivo: 'Erro na validação: ' + e.message };
  }
}

// ── Empresa concluída com sucesso ────────────────────────────
async function onEmpresaConcluida(contacts, empresaUrl) {
  if (timeoutHandle) clearTimeout(timeoutHandle);

  const data = await chrome.storage.local.get(['leads','currentIndex','queue']);
  const index = data.currentIndex;
  const url   = empresaUrl || data.queue[index] || '';

  // Enriquece leads com metadados
  const novosLeads = (contacts || []).map(c => ({
    empresa:    extrairNomeEmpresa(url),
    empresaUrl: url,
    nome:       c.nome,
    cargo:      c.cargo,
    link:       c.link,
    status:     'A qualificar',
    dataColeta: new Date().toISOString()
  }));

  // Deduplica por link
  const existentes = data.leads || [];
  const linksExistentes = new Set(existentes.map(l => l.link));
  const unicos = novosLeads.filter(l => !linksExistentes.has(l.link));
  const totalLeads = [...existentes, ...unicos];

  console.log(`[EC Fila] ✓ ${url} — ${unicos.length} leads novos (total: ${totalLeads.length})`);

  await chrome.storage.local.set({
    leads:        totalLeads,
    currentIndex: index + 1
  });

  broadcast({
    type:        'COMPANY_RESULT',
    empresaUrl:  url,
    count:       unicos.length,
    totalLeads:  totalLeads.length,
    index:       index + 1,
    total:       data.queue.length
  });

  // Avança para próxima empresa
  await processarProxima();
}

// ── Empresa falhou — registra e avança ──────────────────────
async function onEmpresaFalhou(empresaUrl, urlFinal, motivo) {
  if (timeoutHandle) clearTimeout(timeoutHandle);

  const data = await chrome.storage.local.get(['failedCompanies','currentIndex','queue','isRunning']);

  if (!data.isRunning) return;

  const falha = {
    empresaUrl,
    urlFinal:  urlFinal || empresaUrl,
    motivo:    motivo || 'Erro desconhecido',
    dataErro:  new Date().toISOString()
  };

  const falhas = [...(data.failedCompanies || []), falha];

  console.warn(`[EC Fila] ✗ ${empresaUrl} — ${motivo}`);

  await chrome.storage.local.set({
    failedCompanies: falhas,
    currentIndex:    (data.currentIndex || 0) + 1
  });

  broadcast({
    type:       'COMPANY_ERROR',
    empresaUrl,
    motivo,
    index:      (data.currentIndex || 0) + 1,
    total:      (data.queue || []).length
  });

  await processarProxima();
}

// ── Finalizar fila ───────────────────────────────────────────
async function finalizarFila() {
  const finishedAt = new Date().toISOString();
  await chrome.storage.local.set({ isRunning: false, finishedAt });
  const data = await chrome.storage.local.get(['leads','failedCompanies','queue']);

  console.log(`[EC Fila] ✅ Concluída! Leads: ${(data.leads||[]).length} | Falhas: ${(data.failedCompanies||[]).length}`);

  broadcast({
    type:          'QUEUE_DONE',
    totalLeads:    (data.leads||[]).length,
    totalFalhas:   (data.failedCompanies||[]).length,
    totalEmpresas: (data.queue||[]).length,
    finishedAt
  });
}

// ── Exportar CSV ─────────────────────────────────────────────
async function exportarCSV() {
  const data = await chrome.storage.local.get(['leads','failedCompanies']);
  const leads  = data.leads  || [];
  const falhas = data.failedCompanies || [];

  const headerLeads = 'Empresa,URL Empresa,Nome,Cargo,Link,Status,Data Coleta';
  const linhasLeads = leads.map(l =>
    [l.empresa, l.empresaUrl, l.nome, l.cargo, l.link, l.status, l.dataColeta]
      .map(v => `"${(v||'').replace(/"/g,'""')}"`)
      .join(',')
  );

  const headerFalhas = 'URL Empresa,URL Final,Motivo,Data Erro';
  const linhasFalhas = falhas.map(f =>
    [f.empresaUrl, f.urlFinal, f.motivo, f.dataErro]
      .map(v => `"${(v||'').replace(/"/g,'""')}"`)
      .join(',')
  );

  const csv = [
    '=== LEADS COLETADOS ===',
    headerLeads,
    ...linhasLeads,
    '',
    '=== EMPRESAS COM ERRO ===',
    headerFalhas,
    ...linhasFalhas
  ].join('\n');

  broadcast({ type: 'CSV_READY', csv });
}

// ── Limpar dados ─────────────────────────────────────────────
async function limparDados() {
  await chrome.storage.local.set({
    queue:           [],
    currentIndex:    0,
    leads:           [],
    failedCompanies: [],
    isRunning:       false,
    startedAt:       '',
    finishedAt:      ''
  });
  broadcast({ type: 'DATA_CLEARED' });
}

// ── Helpers ──────────────────────────────────────────────────
function normalizarUrl(url) {
  url = url.trim();
  if (!url.startsWith('http')) url = 'https://' + url;
  if (!url.includes('linkedin.com/company')) return url;
  // garante /people/ no final
  url = url.replace(/\/+$/, '');
  if (!url.endsWith('/people')) url += '/people/';
  else url += '/';
  return url;
}

function extrairNomeEmpresa(url) {
  try {
    const m = url.match(/linkedin\.com\/company\/([^/]+)/);
    return m ? m[1].replace(/-/g, ' ') : url;
  } catch { return url; }
}

function broadcast(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {});
}

// ══════════════════════════════════════════════════════════════
//  runExtraction — PRESERVADA INTACTA (modo extração simples)
// ══════════════════════════════════════════════════════════════
function runExtraction(scrollWait, clickWait, maxTentativas) {
  if (window.__EC_RUNNING) return;
  window.__EC_RUNNING = true;
  window.__EC_STOP = false;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const send  = (type, data) => {
    try { chrome.runtime.sendMessage({ type, ...data }); } catch(e) {}
  };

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
  function findBotao() {
    return document.querySelector('button.scaffold-finite-scroll__load-button');
  }

  async function etapa1() {
    let clicks = 0, semBotao = 0;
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
        send('EC_PROGRESS', { clicks, maxClicks: maxTentativas, phase: `Etapa 1 — Carregando cards... (${clicks} cliques)` });
        await sleep(clickWait);
      } else {
        semBotao++;
        send('EC_PROGRESS', { clicks, maxClicks: maxTentativas, phase: `Etapa 1 — Verificando fim de página... (${semBotao}/3)` });
        if (semBotao >= 3) break;
        await sleep(2000);
      }
    }
    return clicks;
  }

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
      let container = a;
      for (let i = 0; i < 4; i++) {
        if (!container.parentElement) break;
        container = container.parentElement;
      }
      const linhas = (container.innerText || '').split('\n').map(l => l.trim()).filter(l => l.length > 0);
      const nome = linhas[0] || '—';
      const ehLixo = (l) => {
        const ll = l.toLowerCase();
        return (
          /^·\s*[23]/.test(l) ||
          ll.startsWith('conexão de') || ll.startsWith('conectar') || ll.startsWith('connect') ||
          ll.startsWith('seguir') || ll.startsWith('follow') || ll.startsWith('mensagem') ||
          ll.startsWith('message') || ll.startsWith('enviar') || ll.startsWith('pendente') ||
          ll.includes('conexão em comum') || ll.includes('conexões em comum') ||
          ll.includes('seguidores') || ll.includes('fornece serviços') ||
          ll.includes('está buscando emprego') || ll === nome.toLowerCase()
        );
      };
      const cargo = linhas.find((l, i) => i > 0 && !ehLixo(l) && l.length > 3) || '—';
      if (nome && nome.length > 1 && nome !== '—') perfis.push({ nome, cargo, link: href });
    }
    return perfis;
  }

  async function etapa4(perfisExistentes) {
    send('EC_PROGRESS', { clicks: 0, maxClicks: 1, phase: 'Etapa 4 — Coletando links...' });
    await sleep(200);
    const todosLinks = Array.from(document.querySelectorAll('a[href*="/in/"]'))
      .map(a => a.href.split('?')[0])
      .filter(h => h && !h.includes('miniProfile') && !h.includes('/in/undefined'))
      .filter((v, i, arr) => arr.indexOf(v) === i);
    for (const link of todosLinks) {
      if (!perfisExistentes.find(p => p.link === link)) {
        perfisExistentes.push({ nome: '—', cargo: '—', link });
      }
    }
    return perfisExistentes;
  }

  async function run() {
    await etapa1();
    if (window.__EC_STOP) { send('EC_ERROR', { message: 'Interrompido pelo usuário.' }); window.__EC_RUNNING = false; return; }
    await etapa2();
    if (window.__EC_STOP) { send('EC_ERROR', { message: 'Interrompido pelo usuário.' }); window.__EC_RUNNING = false; return; }
    const perfis   = await etapa3();
    const contatos = await etapa4(perfis);
    send('EC_PROGRESS', { clicks: 0, maxClicks: 1, phase: 'Concluindo...' });
    await sleep(300);
    send('EC_DONE', { contacts: contatos });
    window.__EC_RUNNING = false;
  }

  run().catch(e => { send('EC_ERROR', { message: e.message }); window.__EC_RUNNING = false; });
}

// ══════════════════════════════════════════════════════════════
//  runExtractionFila — versão para modo fila
//  Idêntica à runExtraction mas envia COMPANY_DONE / COMPANY_FAILED
//  em vez de EC_DONE / EC_ERROR
// ══════════════════════════════════════════════════════════════
function runExtractionFila(scrollWait, clickWait, maxTentativas, empresaUrl) {
  if (window.__EC_RUNNING) return;
  window.__EC_RUNNING = true;
  window.__EC_STOP = false;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const send  = (type, data) => {
    try { chrome.runtime.sendMessage({ type, ...data }); } catch(e) {}
  };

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
  function findBotao() {
    return document.querySelector('button.scaffold-finite-scroll__load-button');
  }

  async function etapa1() {
    let clicks = 0, semBotao = 0;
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
        send('EC_PROGRESS', { clicks, maxClicks: maxTentativas, phase: `[Fila] ${empresaUrl} — carregando... (${clicks} cliques)` });
        await sleep(clickWait);
      } else {
        semBotao++;
        if (semBotao >= 3) break;
        await sleep(2000);
      }
    }
    return clicks;
  }

  async function etapa2() {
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

  async function etapa3() {
    await sleep(300);
    const perfis = [];
    const vistos = new Set();
    const anchors = Array.from(document.querySelectorAll('a[href*="/in/"]'));
    for (const a of anchors) {
      const href = a.href.split('?')[0];
      if (!href || href.includes('miniProfile') || href.includes('/in/undefined')) continue;
      if (vistos.has(href)) continue;
      vistos.add(href);
      let container = a;
      for (let i = 0; i < 4; i++) {
        if (!container.parentElement) break;
        container = container.parentElement;
      }
      const linhas = (container.innerText || '').split('\n').map(l => l.trim()).filter(l => l.length > 0);
      const nome = linhas[0] || '—';
      const ehLixo = (l) => {
        const ll = l.toLowerCase();
        return (
          /^·\s*[23]/.test(l) ||
          ll.startsWith('conexão de') || ll.startsWith('conectar') || ll.startsWith('connect') ||
          ll.startsWith('seguir') || ll.startsWith('follow') || ll.startsWith('mensagem') ||
          ll.startsWith('message') || ll.startsWith('enviar') || ll.startsWith('pendente') ||
          ll.includes('conexão em comum') || ll.includes('conexões em comum') ||
          ll.includes('seguidores') || ll.includes('fornece serviços') ||
          ll.includes('está buscando emprego') || ll === nome.toLowerCase()
        );
      };
      const cargo = linhas.find((l, i) => i > 0 && !ehLixo(l) && l.length > 3) || '—';
      if (nome && nome.length > 1 && nome !== '—') perfis.push({ nome, cargo, link: href });
    }
    return perfis;
  }

  async function etapa4(perfisExistentes) {
    await sleep(200);
    const todosLinks = Array.from(document.querySelectorAll('a[href*="/in/"]'))
      .map(a => a.href.split('?')[0])
      .filter(h => h && !h.includes('miniProfile') && !h.includes('/in/undefined'))
      .filter((v, i, arr) => arr.indexOf(v) === i);
    for (const link of todosLinks) {
      if (!perfisExistentes.find(p => p.link === link)) {
        perfisExistentes.push({ nome: '—', cargo: '—', link });
      }
    }
    return perfisExistentes;
  }

  async function run() {
    try {
      await etapa1();
      if (window.__EC_STOP) {
        send('COMPANY_FAILED', { empresaUrl, urlFinal: window.location.href, motivo: 'Interrompido pelo usuário' });
        window.__EC_RUNNING = false;
        return;
      }
      await etapa2();
      const perfis   = await etapa3();
      const contatos = await etapa4(perfis);

      if (!contatos || contatos.length === 0) {
        send('COMPANY_FAILED', { empresaUrl, urlFinal: window.location.href, motivo: 'Nenhum card encontrado' });
      } else {
        send('COMPANY_DONE', { contacts: contatos, empresaUrl });
      }
      window.__EC_RUNNING = false;
    } catch(e) {
      send('COMPANY_FAILED', { empresaUrl, urlFinal: window.location.href, motivo: 'Erro de extração: ' + e.message });
      window.__EC_RUNNING = false;
    }
  }

  run();
}
