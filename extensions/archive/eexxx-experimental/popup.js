// ─────────────────────────────────────────────
//  EC Projetos — Extrator LinkedIn
//  popup.js — lógica da interface do popup
// ─────────────────────────────────────────────

// ── Referências DOM ──────────────────────────

const elLinks     = document.getElementById('links');
const btnIniciar  = document.getElementById('btnIniciar');
const btnParar    = document.getElementById('btnParar');
const btnExportar = document.getElementById('btnExportar');
const btnLimpar   = document.getElementById('btnLimpar');

const elEmpresa   = document.getElementById('statusEmpresa');
const elMensagem  = document.getElementById('statusMensagem');
const elProgress  = document.getElementById('progressBar');

const elAtual     = document.getElementById('statAtual');
const elTotal     = document.getElementById('statTotal');
const elLeads     = document.getElementById('statLeads');
const elErros     = document.getElementById('statErros');

// ── Ao abrir o popup: sincroniza com o estado atual ──────────────

document.addEventListener('DOMContentLoaded', () => {
  sincronizarEstado();
  // Atualiza os números a cada 3s enquanto o popup estiver aberto
  setInterval(sincronizarEstado, 3000);
});

async function sincronizarEstado() {
  const estado = await enviarMensagem({ type: 'GET_ESTADO' });
  if (!estado) return;
  atualizarUI(estado);
}

// ── Atualiza a interface com o estado recebido ───────────────────

function atualizarUI(estado) {
  const total  = estado.queue.length;
  const atual  = estado.currentIndex;
  const leads  = estado.leads.length;
  const erros  = estado.failedCompanies.length;
  const rodando = estado.isRunning;

  elTotal.textContent  = total  || '—';
  elAtual.textContent  = total ? `${Math.min(atual + 1, total)}` : '—';
  elLeads.textContent  = leads;
  elErros.textContent  = erros;
  elErros.style.color  = erros > 0 ? '#d93025' : '#0a66c2';

  // Barra de progresso
  const pct = total > 0 ? Math.min((atual / total) * 100, 100) : 0;
  elProgress.style.width = pct + '%';

  // Botões
  btnIniciar.disabled  = rodando;
  btnParar.disabled    = !rodando;
  btnExportar.disabled = leads === 0;
  btnLimpar.disabled   = rodando;

  if (!rodando && estado.finishedAt) {
    elEmpresa.innerHTML = '✅ Processamento concluído';
    elMensagem.textContent = `Finalizado em ${formatarData(estado.finishedAt)}`;
  } else if (!rodando && !estado.startedAt) {
    elEmpresa.textContent = 'Aguardando início…';
    elMensagem.textContent = '';
  }
}

// ── Iniciar coleta ───────────────────────────────────────────────

btnIniciar.addEventListener('click', async () => {
  const raw = elLinks.value.trim();
  if (!raw) {
    setMensagem('⚠️ Cole ao menos um link antes de iniciar.', 'erro');
    return;
  }

  const queue = raw
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0 && l.includes('linkedin.com'));

  if (queue.length === 0) {
    setMensagem('⚠️ Nenhum link válido do LinkedIn encontrado.', 'erro');
    return;
  }

  setMensagem(`🟡 Iniciando para ${queue.length} empresa(s)…`, 'info');
  elEmpresa.innerHTML = '<span class="running-dot"></span>Preparando…';
  btnIniciar.disabled = true;
  btnParar.disabled   = false;

  await enviarMensagem({ type: 'INICIAR', queue });
});

// ── Parar ────────────────────────────────────────────────────────

btnParar.addEventListener('click', async () => {
  await enviarMensagem({ type: 'PARAR' });
  setMensagem('⏹ Coleta interrompida pelo usuário.', 'info');
  elEmpresa.textContent = 'Parado.';
  btnParar.disabled   = true;
  btnIniciar.disabled = false;
  sincronizarEstado();
});

// ── Exportar CSV ─────────────────────────────────────────────────

btnExportar.addEventListener('click', async () => {
  const estado = await enviarMensagem({ type: 'GET_ESTADO' });
  if (!estado || estado.leads.length === 0) {
    setMensagem('⚠️ Nenhum lead para exportar.', 'erro');
    return;
  }

  // CSV de leads
  const csvLeads = gerarCSV(
    ['empresa', 'empresaUrl', 'nome', 'cargo', 'link', 'dataColeta'],
    estado.leads
  );
  baixarArquivo(csvLeads, `ec_leads_${dataHoje()}.csv`, 'text/csv');

  // CSV de falhas (se houver)
  if (estado.failedCompanies.length > 0) {
    const csvFalhas = gerarCSV(
      ['empresaUrl', 'urlFinal', 'motivo', 'dataErro'],
      estado.failedCompanies
    );
    setTimeout(() => {
      baixarArquivo(csvFalhas, `ec_falhas_${dataHoje()}.csv`, 'text/csv');
    }, 500);
    setMensagem(`✅ Exportados: ${estado.leads.length} leads + ${estado.failedCompanies.length} falhas.`, 'ok');
  } else {
    setMensagem(`✅ ${estado.leads.length} leads exportados.`, 'ok');
  }
});

// ── Limpar dados ─────────────────────────────────────────────────

btnLimpar.addEventListener('click', async () => {
  const confirmar = confirm(
    'Isso vai apagar todos os leads coletados e a fila atual.\n\nConfirmar?'
  );
  if (!confirmar) return;

  await enviarMensagem({ type: 'LIMPAR' });
  elLinks.value = '';
  elEmpresa.textContent = 'Aguardando início…';
  setMensagem('🗑 Dados limpos.', 'info');
  elProgress.style.width = '0%';
  elAtual.textContent  = '—';
  elTotal.textContent  = '—';
  elLeads.textContent  = '0';
  elErros.textContent  = '0';
  btnExportar.disabled = true;
});

// ── Ouve atualizações em tempo real do background ────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.origem !== 'background') return;

  switch (msg.tipo) {
    case 'STATUS':
      elEmpresa.innerHTML = `<span class="running-dot"></span>${msg.empresa}`;
      break;
    case 'AVANCOU':
      sincronizarEstado();
      break;
    case 'FINALIZADO':
      elEmpresa.innerHTML = '✅ Processamento concluído';
      setMensagem('Todos os links foram processados.', 'ok');
      btnParar.disabled    = true;
      btnIniciar.disabled  = false;
      sincronizarEstado();
      break;
    case 'PARADO':
      elEmpresa.textContent = 'Parado pelo usuário.';
      btnParar.disabled    = true;
      btnIniciar.disabled  = false;
      sincronizarEstado();
      break;
  }
});

// ── Helpers ──────────────────────────────────────────────────────

function enviarMensagem(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (response) => {
      if (chrome.runtime.lastError) {
        console.warn('[popup] Erro de mensagem:', chrome.runtime.lastError.message);
        resolve(null);
      } else {
        resolve(response);
      }
    });
  });
}

function setMensagem(texto, tipo = 'info') {
  elMensagem.textContent = texto;
  elMensagem.style.color = tipo === 'erro' ? '#d93025' : tipo === 'ok' ? '#1a7f37' : '#888';
}

function gerarCSV(colunas, linhas) {
  const escapar = v => {
    const s = String(v ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };
  const header = colunas.map(escapar).join(',');
  const rows = linhas.map(linha =>
    colunas.map(col => escapar(linha[col] ?? '')).join(',')
  );
  return [header, ...rows].join('\r\n');
}

function baixarArquivo(conteudo, nome, tipo) {
  const blob = new Blob(['\uFEFF' + conteudo], { type: tipo + ';charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href     = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 500);
}

function dataHoje() {
  return new Date().toISOString().slice(0, 10);
}

function formatarData(iso) {
  try {
    return new Date(iso).toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}
