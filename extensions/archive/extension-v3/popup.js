// popup.js — EC Projetos LinkedIn Extractor v4
// Aba 1: extração simples (preservada intacta)
// Aba 2: fila de empresas (nova)

// ══════════════════════════════════════════════════════════════
//  ABA 1 — EXTRAÇÃO SIMPLES (código original preservado)
// ══════════════════════════════════════════════════════════════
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
  btnCopy.classList.remove('btn-hidden');
}

function resetUI() {
  isRunning = false;
  btnStart.disabled = false;
  btnStart.textContent = '▶ Iniciar extração';
  btnStop.classList.add('btn-hidden');
  [scrollWaitInput, clickWaitInput, maxTentInput].forEach(el => el.disabled = false);
}

// Ouvir mensagens do background
chrome.runtime.onMessage.addListener((msg) => {
  // ── Aba 1 ──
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

  // ── Aba 2 ──
  if (msg.type === 'QUEUE_STARTED')  { onFilaIniciada(msg); }
  if (msg.type === 'QUEUE_PROGRESS') { onFilaProgresso(msg); }
  if (msg.type === 'COMPANY_RESULT') { onEmpresaOk(msg); }
  if (msg.type === 'COMPANY_ERROR')  { onEmpresaErro(msg); }
  if (msg.type === 'QUEUE_DONE')     { onFilaConcluida(msg); }
  if (msg.type === 'QUEUE_STOPPED')  { onFilaParada(); }
  if (msg.type === 'CSV_READY')      { downloadCSV(msg.csv); }
  if (msg.type === 'DATA_CLEARED')   { onDadosLimpos(); }
});

// INICIAR extração simples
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

  activeTabId = tab.id;
  isRunning = true;
  btnStart.disabled = true;
  btnStart.textContent = 'Extraindo...';
  btnStop.classList.remove('btn-hidden');
  [scrollWaitInput, clickWaitInput, maxTentInput].forEach(el => el.disabled = true);

  resultBox.classList.remove('visible');
  btnCopy.classList.add('btn-hidden');
  resultText.textContent = '';
  progressFill.style.width = '0%';

  setStatus('running', 'Iniciando extração...');
  setProgress(0, maxTentativas, 'Iniciando...');

  chrome.runtime.sendMessage({
    type: 'EC_START',
    tabId: tab.id,
    config: { scrollWait, clickWait, maxTentativas }
  });
});

btnStop.addEventListener('click', () => {
  if (activeTabId) {
    chrome.runtime.sendMessage({ type: 'EC_STOP_CMD', tabId: activeTabId });
  }
  setStatus('idle', 'Interrompido.');
  progressWrap.classList.remove('visible');
  resetUI();
});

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

// ══════════════════════════════════════════════════════════════
//  ABA 2 — FILA DE EMPRESAS
// ══════════════════════════════════════════════════════════════
const urlsInput       = document.getElementById('urlsInput');
const btnFilaIniciar  = document.getElementById('btnFilaIniciar');
const btnFilaParar    = document.getElementById('btnFilaParar');
const btnExportarCSV  = document.getElementById('btnExportarCSV');
const btnLimparDados  = document.getElementById('btnLimparDados');
const filaStatusDot   = document.getElementById('filaStatusDot');
const filaStatusText  = document.getElementById('filaStatusText');
const filaProgressWrap  = document.getElementById('filaProgressWrap');
const filaProgressFill  = document.getElementById('filaProgressFill');
const filaProgressLabel = document.getElementById('filaProgressLabel');
const empresaAtual    = document.getElementById('empresaAtual');
const filaLog         = document.getElementById('filaLog');
const statEmpresas    = document.getElementById('statEmpresas');
const statLeads       = document.getElementById('statLeads');
const statFalhas      = document.getElementById('statFalhas');
const filaScrollWait  = document.getElementById('filaScrollWait');
const filaClickWait   = document.getElementById('filaClickWait');
const filaMaxTent     = document.getElementById('filaMaxTent');

// Restaurar estado salvo ao abrir o popup
chrome.storage.local.get(['leads','failedCompanies','queue','isRunning'], (data) => {
  const leads  = (data.leads || []).length;
  const falhas = (data.failedCompanies || []).length;
  const total  = (data.queue || []).length;
  atualizarStats(total, leads, falhas);
  if (leads > 0 || falhas > 0) {
    btnExportarCSV.classList.remove('btn-hidden');
  }
  if (data.isRunning) {
    setFilaStatus('running', 'Fila em andamento...');
    btnFilaIniciar.disabled = true;
    btnFilaParar.classList.remove('btn-hidden');
  }
});

// Troca de abas
document.getElementById('tabBtnSimples').addEventListener('click', () => trocarAba('simples'));
document.getElementById('tabBtnFila').addEventListener('click', () => trocarAba('fila'));

function trocarAba(aba) {
  document.getElementById('tabBtnSimples').classList.toggle('active', aba === 'simples');
  document.getElementById('tabBtnFila').classList.toggle('active', aba === 'fila');
  document.getElementById('tabSimples').classList.toggle('active', aba === 'simples');
  document.getElementById('tabFila').classList.toggle('active', aba === 'fila');
}

// INICIAR FILA
btnFilaIniciar.addEventListener('click', () => {
  const raw = urlsInput.value.trim();
  if (!raw) {
    setFilaStatus('error', 'Cole pelo menos uma URL.');
    return;
  }

  const urls = raw.split('\n')
    .map(u => u.trim())
    .filter(u => u.length > 0 && u.includes('linkedin.com'));

  if (urls.length === 0) {
    setFilaStatus('error', 'Nenhuma URL válida do LinkedIn encontrada.');
    return;
  }

  const config = {
    scrollWait:    parseInt(filaScrollWait.value) || 600,
    clickWait:     parseInt(filaClickWait.value)  || 800,
    maxTentativas: parseInt(filaMaxTent.value)    || 200
  };

  limparLog();
  adicionarLog(`Iniciando fila com ${urls.length} empresa(s)...`, 'info');
  atualizarStats(urls.length, 0, 0);

  btnFilaIniciar.disabled = true;
  btnFilaParar.classList.remove('btn-hidden');
  btnExportarCSV.classList.add('btn-hidden');
  filaProgressWrap.classList.add('visible');
  setFilaStatus('running', `Processando 0 de ${urls.length} empresas...`);

  chrome.runtime.sendMessage({ type: 'START_QUEUE', urls, config });
});

// PARAR FILA
btnFilaParar.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'STOP_QUEUE' });
  adicionarLog('Solicitação de parada enviada.', 'err');
});

// EXPORTAR CSV
btnExportarCSV.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'EXPORT_CSV' });
});

// LIMPAR DADOS
btnLimparDados.addEventListener('click', () => {
  if (!confirm('Limpar todos os leads e falhas salvos?')) return;
  chrome.runtime.sendMessage({ type: 'CLEAR_DATA' });
});

// ── Handlers de mensagens da fila ─────────────────────────
function onFilaIniciada(msg) {
  adicionarLog(`Fila iniciada — ${msg.total} empresa(s).`, 'info');
  atualizarStats(msg.total, 0, 0);
}

function onFilaProgresso(msg) {
  const pct = msg.total > 0 ? Math.round((msg.currentIndex / msg.total) * 100) : 0;
  filaProgressFill.style.width = `${pct}%`;
  filaProgressLabel.textContent = `${msg.currentIndex + 1} de ${msg.total} — ${msg.empresaUrl}`;
  setFilaStatus('running', `Processando empresa ${msg.currentIndex + 1} de ${msg.total}`);
  empresaAtual.classList.add('visible');
  empresaAtual.textContent = `Empresa atual: ${msg.empresaUrl}`;
}

function onEmpresaOk(msg) {
  adicionarLog(`✓ ${msg.empresaUrl} — ${msg.count} lead(s) novos`, 'ok');
  atualizarStats(msg.total, msg.totalLeads, null);
  statLeads.textContent = msg.totalLeads;
}

function onEmpresaErro(msg) {
  adicionarLog(`✗ ${msg.empresaUrl} — ${msg.motivo}`, 'err');
  chrome.storage.local.get(['failedCompanies'], (d) => {
    statFalhas.textContent = (d.failedCompanies || []).length;
  });
}

function onFilaConcluida(msg) {
  setFilaStatus('done', `Concluído! ${msg.totalLeads} leads | ${msg.totalFalhas} falhas | ${msg.totalEmpresas} empresas`);
  filaProgressFill.style.width = '100%';
  filaProgressLabel.textContent = 'Processamento concluído.';
  empresaAtual.classList.remove('visible');
  btnFilaIniciar.disabled = false;
  btnFilaParar.classList.add('btn-hidden');
  btnExportarCSV.classList.remove('btn-hidden');
  adicionarLog(`✅ Fila concluída — ${msg.totalLeads} leads, ${msg.totalFalhas} falhas.`, 'ok');
  atualizarStats(msg.totalEmpresas, msg.totalLeads, msg.totalFalhas);
}

function onFilaParada() {
  setFilaStatus('error', 'Fila interrompida.');
  btnFilaIniciar.disabled = false;
  btnFilaParar.classList.add('btn-hidden');
  btnExportarCSV.classList.remove('btn-hidden');
  adicionarLog('Fila interrompida pelo usuário.', 'err');
}

function onDadosLimpos() {
  atualizarStats(0, 0, 0);
  limparLog();
  adicionarLog('Dados limpos.', 'info');
  setFilaStatus('idle', 'Dados apagados. Cole novas URLs para iniciar.');
  btnExportarCSV.classList.add('btn-hidden');
}

// ── Download CSV ──────────────────────────────────────────
function downloadCSV(csv) {
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `ec_leads_${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  adicionarLog('CSV exportado com sucesso.', 'ok');
}

// ── Helpers UI ────────────────────────────────────────────
function setFilaStatus(state, message) {
  filaStatusDot.className = `status-dot ${state}`;
  filaStatusText.textContent = message;
}

function atualizarStats(empresas, leads, falhas) {
  if (empresas !== null) statEmpresas.textContent = empresas;
  if (leads    !== null) statLeads.textContent    = leads;
  if (falhas   !== null) statFalhas.textContent   = falhas;
}

function adicionarLog(msg, tipo) {
  const line = document.createElement('div');
  line.className = `log-line log-${tipo}`;
  const hora = new Date().toLocaleTimeString('pt-BR');
  line.textContent = `[${hora}] ${msg}`;
  filaLog.appendChild(line);
  filaLog.scrollTop = filaLog.scrollHeight;
}

function limparLog() {
  filaLog.innerHTML = '';
}
