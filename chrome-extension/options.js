// Options page — nunca acessa chrome.storage.local diretamente; sempre passa
// por mensagens para background.js, que é o único lugar que lê/escreve a
// configuração (evita duas fontes de verdade para o mesmo storage).

const DEFAULT_SUPABASE_URL = "https://fhsjmfpivwlvamuiwqqd.supabase.co";

const campoUrl = document.getElementById("supabase-url");
const campoChave = document.getElementById("supabase-key");
const statusChave = document.getElementById("status-chave");
const botaoSalvar = document.getElementById("salvar");
const feedback = document.getElementById("feedback");

function enviarMensagem(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resposta) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, message: chrome.runtime.lastError.message });
        return;
      }
      resolve(resposta || { ok: false, message: "Sem resposta da extensão." });
    });
  });
}

function mostrarFeedback(texto, tipo) {
  feedback.textContent = texto;
  feedback.className = tipo || "";
}

async function carregarConfigAtual() {
  const resp = await enviarMensagem({ type: "GET_EXTENSION_CONFIG" });
  if (resp.ok) {
    campoUrl.value = resp.url || DEFAULT_SUPABASE_URL;
    // Nunca recebe a chave de volta — só mostra se já está configurada.
    statusChave.textContent = resp.hasKey
      ? "Chave já configurada (não é reexibida por segurança)."
      : "Nenhuma chave configurada ainda.";
  } else {
    campoUrl.value = DEFAULT_SUPABASE_URL;
  }
}

async function salvarConfig() {
  const url = campoUrl.value.trim();
  const key = campoChave.value.trim();

  if (!url) {
    mostrarFeedback("Informe a URL do Supabase.", "erro");
    return;
  }
  if (!key) {
    mostrarFeedback("Informe a chave publicável/anon do Supabase.", "erro");
    return;
  }

  botaoSalvar.disabled = true;
  mostrarFeedback("Salvando...", "");

  const resp = await enviarMensagem({ type: "SAVE_EXTENSION_CONFIG", url, key });
  botaoSalvar.disabled = false;

  if (!resp.ok) {
    mostrarFeedback(resp.message || "Não foi possível salvar a configuração.", "erro");
    return;
  }

  campoChave.value = "";
  mostrarFeedback("Configuração salva com sucesso.", "sucesso");
  carregarConfigAtual();
}

botaoSalvar.addEventListener("click", salvarConfig);
document.addEventListener("DOMContentLoaded", carregarConfigAtual);
carregarConfigAtual();
