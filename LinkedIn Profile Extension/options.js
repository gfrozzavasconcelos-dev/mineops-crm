// Options page — nunca acessa chrome.storage.local diretamente; sempre passa
// por mensagens para background.js, que é o único lugar que lê/escreve a
// configuração (evita duas fontes de verdade para o mesmo storage).

const DEFAULT_SUPABASE_URL = "https://biwzcyeziuggvnsvyyks.supabase.co";

const campoUrl = document.getElementById("supabase-url");
const campoChave = document.getElementById("supabase-key");
const campoCrmAppUrl = document.getElementById("crm-app-url");
const statusChave = document.getElementById("status-chave");
const botaoSalvar = document.getElementById("salvar");
const botaoTestar = document.getElementById("testar-conexao");
const botaoRestaurar = document.getElementById("restaurar-oficial");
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
    campoCrmAppUrl.value = resp.crmAppUrl || "";
    // Nunca recebe a chave de volta — só mostra se já está configurada.
    statusChave.textContent = resp.hasKey
      ? "Chave já configurada (não é reexibida por segurança)."
      : "Nenhuma chave configurada ainda.";
    // Projeto Supabase trocado (mineops-crm -> CRM EC Projetos): configuração
    // salva antes da troca continua com a URL antiga até o usuário salvar de
    // novo — avisa em vez de sobrescrever sozinho (nunca apaga configuração
    // existente sem ação explícita do usuário).
    if (resp.url && resp.hasKey && resp.url !== DEFAULT_SUPABASE_URL) {
      mostrarFeedback(
        "Esta extensão está configurada para um projeto Supabase diferente do padrão atual. Atualize a URL e a chave abaixo e salve novamente.",
        "erro",
      );
    }
  } else {
    campoUrl.value = DEFAULT_SUPABASE_URL;
  }
}

async function salvarConfig() {
  const url = campoUrl.value.trim();
  const key = campoChave.value.trim();
  const crmAppUrl = campoCrmAppUrl.value.trim();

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

  const resp = await enviarMensagem({ type: "SAVE_EXTENSION_CONFIG", url, key, crmAppUrl });
  botaoSalvar.disabled = false;

  if (!resp.ok) {
    mostrarFeedback(resp.message || "Não foi possível salvar a configuração.", "erro");
    return;
  }

  campoChave.value = "";
  mostrarFeedback("Configuração salva com sucesso.", "sucesso");
  carregarConfigAtual();
}

/** Testa a conexão com a configuração EFETIVA atual (a já salva, ou o
 * default oficial se nada foi salvo) — não depende do que está digitado nos
 * campos, só do que já está em uso agora pela extensão. */
async function testarConexao() {
  botaoTestar.disabled = true;
  mostrarFeedback("Testando conexão...", "");
  const resp = await enviarMensagem({ type: "TEST_SUPABASE_CONNECTION" });
  botaoTestar.disabled = false;
  mostrarFeedback(
    resp.message || "Não foi possível testar a conexão.",
    resp.ok ? "sucesso" : "erro",
  );
}

/** Remove qualquer configuração salva manualmente — a extensão volta a usar
 * o projeto/URL oficiais definidos em DEFAULT_CONFIG (background.js). */
async function restaurarConfigOficial() {
  botaoRestaurar.disabled = true;
  mostrarFeedback("Restaurando configuração oficial...", "");
  const resp = await enviarMensagem({ type: "RESET_EXTENSION_CONFIG" });
  botaoRestaurar.disabled = false;
  if (!resp.ok) {
    mostrarFeedback(resp.message || "Não foi possível restaurar a configuração.", "erro");
    return;
  }
  campoChave.value = "";
  mostrarFeedback("Configuração oficial restaurada.", "sucesso");
  carregarConfigAtual();
}

botaoSalvar.addEventListener("click", salvarConfig);
botaoTestar.addEventListener("click", testarConexao);
botaoRestaurar.addEventListener("click", restaurarConfigOficial);
// Só o listener — a chamada direta redundante (script sem defer, no fim do
// body) fazia carregarConfigAtual() rodar 2x a cada abertura de Opções,
// dobrando GET_EXTENSION_CONFIG sem necessidade (achado da auditoria de
// performance).
document.addEventListener("DOMContentLoaded", carregarConfigAtual);
