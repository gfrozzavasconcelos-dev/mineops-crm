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

// Autenticação (Supabase Auth — mesma conta do CRM web).
const authStatus = document.getElementById("auth-status");
const authLogin = document.getElementById("auth-login");
const campoEmail = document.getElementById("auth-email");
const campoSenha = document.getElementById("auth-password");
const botaoEntrar = document.getElementById("auth-entrar");
const botaoSair = document.getElementById("auth-sair");
const authFeedback = document.getElementById("auth-feedback");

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

// ---------------------------------------------------------------------------
// Autenticação — mesma conta de e-mail/senha do CRM web (Supabase Auth).
// Nunca guarda a senha aqui nem em lugar nenhum: só envia ao background.js
// para a chamada de login, e limpa o campo logo em seguida.
// ---------------------------------------------------------------------------
function mostrarAuthFeedback(texto, tipo) {
  authFeedback.textContent = texto;
  authFeedback.className = tipo || "";
}

async function carregarStatusAuth() {
  const resp = await enviarMensagem({ type: "AUTH_GET_STATUS" });
  if (resp.ok && resp.authenticated) {
    authStatus.textContent = `Logado como ${resp.email}`;
    authLogin.style.display = "none";
    botaoSair.style.display = "inline-block";
  } else {
    authStatus.textContent = "Não autenticado — entre com sua conta do CRM EC Projetos.";
    authLogin.style.display = "block";
    botaoSair.style.display = "none";
  }
}

async function entrar() {
  const email = campoEmail.value.trim();
  const password = campoSenha.value;
  if (!email || !password) {
    mostrarAuthFeedback("Informe e-mail e senha.", "erro");
    return;
  }
  botaoEntrar.disabled = true;
  mostrarAuthFeedback("Entrando...", "");
  const resp = await enviarMensagem({ type: "AUTH_SIGN_IN", email, password });
  botaoEntrar.disabled = false;
  campoSenha.value = "";
  if (!resp.ok) {
    mostrarAuthFeedback(resp.message || "Não foi possível entrar.", "erro");
    return;
  }
  mostrarAuthFeedback("Login realizado com sucesso.", "sucesso");
  carregarStatusAuth();
}

async function sair() {
  botaoSair.disabled = true;
  await enviarMensagem({ type: "AUTH_SIGN_OUT" });
  botaoSair.disabled = false;
  mostrarAuthFeedback("Sessão encerrada.", "sucesso");
  carregarStatusAuth();
}

botaoSalvar.addEventListener("click", salvarConfig);
botaoTestar.addEventListener("click", testarConexao);
botaoRestaurar.addEventListener("click", restaurarConfigOficial);
botaoEntrar.addEventListener("click", entrar);
botaoSair.addEventListener("click", sair);
// Só o listener — a chamada direta redundante (script sem defer, no fim do
// body) fazia carregarConfigAtual() rodar 2x a cada abertura de Opções,
// dobrando GET_EXTENSION_CONFIG sem necessidade (achado da auditoria de
// performance).
document.addEventListener("DOMContentLoaded", () => {
  carregarConfigAtual();
  carregarStatusAuth();
});
