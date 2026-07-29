// popup.js — EC Projetos LinkedIn Extractor

let isRunning = false;
let lastResult = null;
let activeTabId = null;

const btnStart        = document.getElementById('btnStart');
const btnCopy         = document.getElementById('btnCopy');
const btnStop         = document.getElementById('btnStop');
const statusDot       = document.getElementById('statusDot');
const statusText      = document.getElementById('statusText');
const progressWrap    = document.getElementById('progressWrap');
const progressFill    = document.getElementById('progressFill');
const progressLabel   = document.getElementById('progressLabel');
const resultBox       = document.getElementById('resultBox');
const resultCount     = document.getElementById('resultCount');
const resultText      = document.getElementById('resultText');
const scrollWaitInput = document.getElementById('scrollWait');
const clickWaitInput  = document.getElementById('clickWait');
const maxTentInput    = document.getElementById('maxTentativas');

// Restaurar settings
chrome.storage.local.get(['scrollWait', 'clickWait', 'maxTentativas'], (data) => {
  if (data.scrollWait)    scrollWaitInput.value = data.scrollWait;
  if (data.clickWait)     clickWaitInput.value  = data.clickWait;
  if (data.maxTentativas) maxTentInput.value    = data.maxTentativas;
});

[scrollWaitInput, clickWaitInput, maxTentInput].forEach(el => {
  el.addEventListener('change', () => {
    chrome.storage.local.set({
      scrollWait:    parseInt(scrollWaitInput.value),
      clickWait:     parseInt(clickWaitInput.value),
      maxTentativas: parseInt(maxTentInput.value)
    });
  });
});

// UI helpers
function setStatus(state, message) {
  statusDot.className = `status-dot ${state}`;
  statusText.innerHTML = message;
}

function setProgress(clicks, maxClicks, phase) {
  progressWrap.classList.add('visible');
  const pct = maxClicks > 0 ? Math.min((clicks / maxClicks) * 100, 100) : 0;
  progressFill.style.width = `${pct}%`;
  progressLabel.textContent = phase || `${clicks} cliques`;
}

function showResult(contacts) {
  lastResult = contacts;
  resultBox.classList.add('visible');
  resultCount.textContent = `${contacts.length} perfil(is) encontrado(s)`;
  resultText.textContent = contacts.map(c => `${c.nome} | ${c.cargo} | ${c.link}`).join('\n');
  btnCopy.classList.add('visible');
}

function resetUI() {
  isRunning = false;
  btnStart.disabled = false;
  btnStart.textContent = '▶ Iniciar extração';
  btnStop.classList.remove('visible');
  [scrollWaitInput, clickWaitInput, maxTentInput].forEach(el => el.disabled = false);
}

// Ouvir mensagens do background (que recebe do content injetado)
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'EC_PROGRESS') {
    setProgress(msg.clicks, msg.maxClicks, msg.phase);
    setStatus('running', msg.phase);
  }
  if (msg.type === 'EC_DONE') {
    progressWrap.classList.remove('visible');
    if (!msg.contacts || msg.contacts.length === 0) {
      setStatus('error', 'Nenhum perfil encontrado. Verifique se está na aba <strong>Pessoas</strong>.');
    } else {
      setStatus('done', `<strong>${msg.contacts.length}</strong> perfil(is) extraído(s).`);
      showResult(msg.contacts);
    }
    resetUI();
  }
  if (msg.type === 'EC_ERROR') {
    setStatus('error', msg.message);
    progressWrap.classList.remove('visible');
    resetUI();
  }
});

// INICIAR
btnStart.addEventListener('click', async () => {
  if (isRunning) return;

  const scrollWait    = parseInt(scrollWaitInput.value)  || 600;
  const clickWait     = parseInt(clickWaitInput.value)   || 800;
  const maxTentativas = parseInt(maxTentInput.value)     || 200;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab || !tab.url || !tab.url.includes('linkedin.com')) {
    setStatus('error', 'Abra o <strong>LinkedIn</strong> primeiro.');
    return;
  }

  // Aceita qualquer página LinkedIn — não bloqueia por URL
  // (o LinkedIn às vezes mostra /people em sub-rotas diferentes)

  activeTabId = tab.id;
  isRunning = true;
  btnStart.disabled = true;
  btnStart.textContent = 'Extraindo...';
  btnStop.classList.add('visible');
  [scrollWaitInput, clickWaitInput, maxTentInput].forEach(el => el.disabled = true);

  resultBox.classList.remove('visible');
  btnCopy.classList.remove('visible');
  resultText.textContent = '';
  progressFill.style.width = '0%';

  setStatus('running', 'Iniciando extração...');
  setProgress(0, maxTentativas, 'Iniciando...');

  // Envia para o background fazer a injeção (background fica vivo)
  chrome.runtime.sendMessage({
    type: 'EC_START',
    tabId: tab.id,
    config: { scrollWait, clickWait, maxTentativas }
  });
});

// PARAR
btnStop.addEventListener('click', () => {
  if (activeTabId) {
    chrome.runtime.sendMessage({ type: 'EC_STOP_CMD', tabId: activeTabId });
  }
  setStatus('idle', 'Interrompido.');
  progressWrap.classList.remove('visible');
  resetUI();
});

// COPIAR
btnCopy.addEventListener('click', () => {
  if (!lastResult || lastResult.length === 0) return;
  const text = lastResult.map(c => `${c.nome} | ${c.cargo} | ${c.link}`).join('\n');
  navigator.clipboard.writeText(text).then(() => {
    btnCopy.textContent = '✔ Copiado!';
    setTimeout(() => { btnCopy.textContent = '⎘ Copiar resultado'; }, 2000);
  }).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    btnCopy.textContent = '✔ Copiado!';
    setTimeout(() => { btnCopy.textContent = '⎘ Copiar resultado'; }, 2000);
  });
});
