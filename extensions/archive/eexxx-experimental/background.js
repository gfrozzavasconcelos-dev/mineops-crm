// ─────────────────────────────────────────────
//  EC Projetos — Extrator LinkedIn
//  background.js — Service Worker (Manifest V3)
// ─────────────────────────────────────────────

const ESTADO_INICIAL = {
  queue: [],
  currentIndex: 0,
  leads: [],
  failedCompanies: [],
  isRunning: false,
  startedAt: '',
  finishedAt: ''
};

let abaAtiva = null;       // ID da aba controlada
let aguardandoColeta = false; // evita processar duas empresas ao mesmo tempo

// ── Utilitários de estado ──────────────────────────────────────────────────

async function getEstado() {
  return new Promise(resolve => {
    chrome.storage.local.get(ESTADO_INICIAL, resolve);
  });
}

async function setEstado(parcial) {
  return new Promise(resolve => {
    chrome.storage.local.set(parcial, resolve);
  });
}

// ── Inicializa / reseta o estado ──────────────────────────────────────────

async function inicializar(queue) {
  await setEstado({
    ...ESTADO_INICIAL,
    queue,
    isRunning: true,
    startedAt: new Date().toISOString()
  });
}

// ── Normaliza a URL para garantir o sufixo /people/ ──────────────────────

function normalizarUrl(url) {
  url = url.trim();
  if (!url.startsWith('http')) url = 'https://' + url;
  // remove parâmetros
  url = url.split('?')[0].split('#')[0];
  // garante /people/ no final
  if (!url.includes('/people')) {
    url = url.replace(/\/?$/, '/people/');
  } else if (!url.endsWith('/')) {
    url = url + '/';
  }
  return url;
}

// ── Extrai o nome da empresa a partir da URL ──────────────────────────────

function nomeEmpresaDaUrl(url) {
  try {
    const m = url.match(/linkedin\.com\/company\/([^/?#]+)/);
    return m ? m[1].replace(/-/g, ' ') : url;
  } catch {
    return url;
  }
}

// ── Registra falha e avança ───────────────────────────────────────────────

async function registrarFalha(empresaUrl, urlFinal, motivo) {
  const estado = await getEstado();
  const falha = {
    empresaUrl,
    urlFinal: urlFinal || empresaUrl,
    motivo,
    dataErro: new Date().toISOString()
  };
  await setEstado({
    failedCompanies: [...estado.failedCompanies, falha]
  });
  console.warn('[EC] Falha registrada:', falha);
  await avancar();
}

// ── Abre ou reutiliza a aba controlada ───────────────────────────────────

async function abrirAba(url) {
  return new Promise((resolve, reject) => {
    if (abaAtiva !== null) {
      chrome.tabs.get(abaAtiva, (tab) => {
        if (chrome.runtime.lastError || !tab) {
          // aba foi fechada manualmente — abre nova
          abaAtiva = null;
          abrirAba(url).then(resolve).catch(reject);
          return;
        }
        chrome.tabs.update(abaAtiva, { url, active: true }, (updated) => {
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError);
          } else {
            resolve(updated);
          }
        });
      });
    } else {
      chrome.tabs.create({ url, active: true }, (tab) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
        } else {
          abaAtiva = tab.id;
          resolve(tab);
        }
      });
    }
  });
}

// ── Aguarda a aba terminar de carregar ────────────────────────────────────

function aguardarCarregamento(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Timeout de carregamento'));
    }, timeoutMs);

    function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// ── Injeta o content script e aguarda a resposta ──────────────────────────

function executarColeta(tabId, empresaUrl) {
  return new Promise((resolve, reject) => {
    const TIMEOUT_COLETA = 180000; // 3 minutos (scroll + coleta pode demorar)

    const timer = setTimeout(() => {
      reject(new Error('Timeout na coleta dos dados'));
    }, TIMEOUT_COLETA);

    // Sinaliza ao content.js qual empresa está sendo processada
    chrome.tabs.sendMessage(tabId, {
      type: 'INICIAR_COLETA',
      empresaUrl
    }, (response) => {
      // O content.js acusará o recebimento mas os dados chegam via onMessage
      if (chrome.runtime.lastError) {
        clearTimeout(timer);
        // content.js ainda não está pronto — tenta injetar manualmente
        chrome.scripting.executeScript(
          { target: { tabId }, files: ['content.js'] },
          () => {
            if (chrome.runtime.lastError) {
              reject(new Error('Falha ao injetar content.js: ' + chrome.runtime.lastError.message));
              return;
            }
            // Reenvia após injeção
            setTimeout(() => {
              chrome.tabs.sendMessage(tabId, { type: 'INICIAR_COLETA', empresaUrl }, () => {
                if (chrome.runtime.lastError) {
                  clearTimeout(timer);
                  reject(new Error('Falha ao comunicar com content.js após injeção'));
                }
              });
            }, 2000);
          }
        );
      }
    });

    // Ouve o resultado da coleta
    function onMensagem(msg, sender) {
      if (!sender.tab || sender.tab.id !== tabId) return;

      if (msg.type === 'LEADS_COLETADOS') {
        clearTimeout(timer);
        chrome.runtime.onMessage.removeListener(onMensagem);
        resolve(msg.dados);
      } else if (msg.type === 'COLETA_ERRO') {
        clearTimeout(timer);
        chrome.runtime.onMessage.removeListener(onMensagem);
        reject(new Error(msg.motivo));
      }
    }
    chrome.runtime.onMessage.addListener(onMensagem);
  });
}

// ── Processa a empresa atual na fila ─────────────────────────────────────

async function processarAtual() {
  if (aguardandoColeta) return;

  const estado = await getEstado();

  if (!estado.isRunning) return;
  if (estado.currentIndex >= estado.queue.length) {
    await finalizar();
    return;
  }

  aguardandoColeta = true;
  const empresaUrl = normalizarUrl(estado.queue[estado.currentIndex]);

  notificarPopup({ tipo: 'STATUS', empresa: nomeEmpresaDaUrl(empresaUrl) });
  console.log(`[EC] Processando (${estado.currentIndex + 1}/${estado.queue.length}): ${empresaUrl}`);

  try {
    // 1. Abre a aba
    const tab = await abrirAba(empresaUrl);
    abaAtiva = tab.id;

    // 2. Aguarda o evento 'complete' do Chrome (HTML chegou)
    await aguardarCarregamento(tab.id);

    // 3. Verifica erro de página (404) logo após o carregamento do HTML —
    //    antes do React montar. O título já está disponível nesse momento.
    const [verificacao] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({
        paginaNaoEncontrada:
          document.title.toLowerCase().includes('page not found') ||
          document.title.toLowerCase().includes('não encontrada')
      })
    });

    if (verificacao.result.paginaNaoEncontrada) {
      throw new Error('Página não encontrada (404)');
    }

    // 4. Aguarda o content.js estar pronto para receber mensagens.
    //    O 'complete' do Chrome não garante que o content script já
    //    registrou o listener — adicionamos uma pausa de segurança.
    await new Promise(r => setTimeout(r, 2000));

    // 5. Dispara a coleta. O content.js fará seu próprio watchdog
    //    (aguardarPaginaPronta) e só iniciará quando o React estiver pronto.
    const leads = await executarColeta(tab.id, empresaUrl);

    // 5. Salva os leads (deduplicando por link)
    const estadoAtual = await getEstado();
    const linksExistentes = new Set(estadoAtual.leads.map(l => l.link));
    const novos = leads
      .filter(l => l.link && !linksExistentes.has(l.link))
      .map(l => ({
        empresa: nomeEmpresaDaUrl(empresaUrl),
        empresaUrl,
        nome: l.nome,
        cargo: l.cargo,
        link: l.link,
        dataColeta: new Date().toISOString()
      }));

    await setEstado({ leads: [...estadoAtual.leads, ...novos] });
    console.log(`[EC] ✅ ${novos.length} novo(s) lead(s) de ${empresaUrl}`);

  } catch (err) {
    console.error('[EC] Erro:', err.message);
    await registrarFalha(
      empresaUrl,
      abaAtiva ? (await chrome.tabs.get(abaAtiva).then(t => t.url).catch(() => empresaUrl)) : empresaUrl,
      err.message
    );
    aguardandoColeta = false;
    return; // registrarFalha já chama avancar()
  }

  aguardandoColeta = false;
  await avancar();
}

// ── Avança para o próximo item da fila ───────────────────────────────────

async function avancar() {
  const estado = await getEstado();
  if (!estado.isRunning) return;

  const proximo = estado.currentIndex + 1;
  await setEstado({ currentIndex: proximo });
  notificarPopup({ tipo: 'AVANCOU', index: proximo });

  if (proximo >= estado.queue.length) {
    await finalizar();
  } else {
    await processarAtual();
  }
}

// ── Finaliza a fila ────────────────────────────────────────────────────────

async function finalizar() {
  await setEstado({ isRunning: false, finishedAt: new Date().toISOString() });
  aguardandoColeta = false;
  notificarPopup({ tipo: 'FINALIZADO' });
  console.log('[EC] ✅ Processamento concluído.');
}

// ── Para a fila manualmente ───────────────────────────────────────────────

async function parar() {
  await setEstado({ isRunning: false });
  aguardandoColeta = false;
  notificarPopup({ tipo: 'PARADO' });
  console.log('[EC] ⏹ Parado pelo usuário.');
}

// ── Notifica o popup (se estiver aberto) ─────────────────────────────────

function notificarPopup(dados) {
  chrome.runtime.sendMessage({ ...dados, origem: 'background' }).catch(() => {
    // popup fechado — ignora silenciosamente
  });
}

// ── Ouve mensagens do popup ───────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.origem === 'background') return; // evita eco

  switch (msg.type) {
    case 'INICIAR':
      inicializar(msg.queue).then(() => {
        processarAtual();
        sendResponse({ ok: true });
      });
      return true;

    case 'PARAR':
      parar().then(() => sendResponse({ ok: true }));
      return true;

    case 'GET_ESTADO':
      getEstado().then(sendResponse);
      return true;

    case 'LIMPAR':
      chrome.storage.local.set(ESTADO_INICIAL, () => {
        aguardandoColeta = false;
        sendResponse({ ok: true });
      });
      return true;
  }
});
