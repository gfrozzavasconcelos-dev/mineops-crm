// Options page — nunca acessa chrome.storage.local diretamente; sempre passa
// por mensagens para background.js, que é o único lugar que lê/escreve a
// configuração (evita duas fontes de verdade para o mesmo storage).
//
// A página tem TRÊS views mutuamente exclusivas na mesma superfície (ver
// options.html): "login", "sessao" (autenticado) e "config". Login é a
// experiência principal; configuração é camada secundária, aberta pela
// engrenagem do cabeçalho. Nenhum roteador, nenhum modal — só qual <section>
// está visível.

const DEFAULT_SUPABASE_URL = "https://biwzcyeziuggvnsvyyks.supabase.co";

const views = {
  login: document.getElementById("view-login"),
  sessao: document.getElementById("view-sessao"),
  config: document.getElementById("view-config"),
};
const tituloPorView = {
  login: document.getElementById("titulo-login"),
  sessao: document.getElementById("titulo-sessao"),
  config: document.getElementById("titulo-config"),
};

const botaoAbrirConfig = document.getElementById("abrir-config");
const botaoVoltar = document.getElementById("voltar");
const avisoConfig = document.getElementById("aviso-config");
const botaoAvisoConfig = document.getElementById("aviso-abrir-config");

const campoUrl = document.getElementById("supabase-url");
const campoChave = document.getElementById("supabase-key");
const campoCrmAppUrl = document.getElementById("crm-app-url");
const statusChave = document.getElementById("status-chave");
const configEstado = document.getElementById("config-estado");
const botaoSalvar = document.getElementById("salvar");
const botaoTestar = document.getElementById("testar-conexao");
const botaoRestaurar = document.getElementById("restaurar-oficial");
const feedback = document.getElementById("feedback");

// Autenticação (Supabase Auth — mesma conta do CRM web).
const formLogin = document.getElementById("form-login");
const campoEmail = document.getElementById("auth-email");
const campoSenha = document.getElementById("auth-password");
const botaoEntrar = document.getElementById("auth-entrar");
const botaoSair = document.getElementById("auth-sair");
const authFeedback = document.getElementById("auth-feedback");
const sessaoEmail = document.getElementById("sessao-email");
const sessaoFeedback = document.getElementById("sessao-feedback");
const rodape = document.getElementById("rodape");

/** View para onde "Voltar" retorna — depende de estar autenticado ou não,
 * nunca é fixa em "login" (voltar para o formulário de login com a sessão
 * ativa seria mentira sobre o estado). */
let viewDeOrigem = "login";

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

/** Texto + classe. Cor nunca é o único sinal (mesmo princípio de panel.css):
 * o próprio texto sempre diz o que aconteceu. */
function mostrarRecado(elemento, texto, tipo) {
  elemento.textContent = texto;
  elemento.className = tipo ? `recado ${tipo}` : "recado";
}

const mostrarFeedback = (texto, tipo) => mostrarRecado(feedback, texto, tipo);
const mostrarAuthFeedback = (texto, tipo) => mostrarRecado(authFeedback, texto, tipo);

/** Ocupado: desabilita e anuncia para leitor de tela, sem perder o rótulo
 * original do botão (restaurado no fim da operação). */
function ocupar(botao, textoOcupado) {
  const original = botao.dataset.rotulo ?? botao.textContent.trim();
  botao.dataset.rotulo = original;
  botao.disabled = true;
  botao.setAttribute("aria-busy", "true");
  if (textoOcupado) botao.textContent = textoOcupado;
}

function liberar(botao) {
  botao.disabled = false;
  botao.removeAttribute("aria-busy");
  // `!== undefined`, nunca truthy: um botão de rótulo vazio (ícone) guardaria
  // "" e ficaria preso no texto de "ocupado" para sempre.
  if (botao.dataset.rotulo !== undefined) botao.textContent = botao.dataset.rotulo;
}

/**
 * Troca a view visível. A engrenagem só aparece fora de "config" (dentro dela
 * o caminho de saída é o "Voltar", nunca dois controles para a mesma coisa).
 * O foco vai para o título da view nova — sem isso, quem navega por teclado
 * continuaria com o foco num controle que acabou de sair da tela.
 */
function trocarView(nome) {
  for (const [chave, secao] of Object.entries(views)) {
    secao.hidden = chave !== nome;
  }
  botaoAbrirConfig.hidden = nome === "config";
  const titulo = tituloPorView[nome];
  if (titulo) titulo.focus();
}

function abrirConfiguracoes() {
  trocarView("config");
}

function voltarDasConfiguracoes() {
  mostrarFeedback("", "");
  trocarView(viewDeOrigem);
}

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------

async function carregarConfigAtual() {
  const resp = await enviarMensagem({ type: "GET_EXTENSION_CONFIG" });
  if (!resp.ok) {
    campoUrl.value = DEFAULT_SUPABASE_URL;
    return;
  }

  campoUrl.value = resp.url || DEFAULT_SUPABASE_URL;
  campoCrmAppUrl.value = resp.crmAppUrl || "";

  // `personalizada` diz se existe configuração SALVA (override manual) — é
  // diferente de `hasKey`, que é sempre true porque a configuração oficial
  // padrão já embute uma chave pública (ver DEFAULT_CONFIG, background.js).
  const personalizada = Boolean(resp.personalizada);
  configEstado.textContent = personalizada
    ? "Configuração personalizada"
    : "Configuração oficial em uso";
  configEstado.className = personalizada ? "pilula personalizada" : "pilula";

  // A chave nunca volta do background — só o fato de existir uma salva.
  statusChave.textContent = personalizada
    ? "Uma chave já está salva. Preencha somente para substituí-la."
    : "A extensão está usando a chave pública oficial.";

  // Projeto Supabase trocado (mineops-crm -> CRM EC Projetos): configuração
  // salva antes da troca continua com a URL antiga até o usuário salvar de
  // novo — avisa em vez de sobrescrever sozinho (nunca apaga configuração
  // existente sem ação explícita do usuário).
  //
  // O aviso aparece na view de LOGIN, não aqui: o usuário abre a página no
  // login, e um alerta escondido dentro de Configurações nunca seria visto.
  const apontandoParaOutroAmbiente = Boolean(resp.url) && resp.url !== DEFAULT_SUPABASE_URL;
  avisoConfig.hidden = !apontandoParaOutroAmbiente;
  if (apontandoParaOutroAmbiente) {
    mostrarFeedback(
      "Esta extensão está configurada para um ambiente diferente do oficial. Atualize o endereço e a chave, ou restaure a configuração oficial.",
      "erro",
    );
  }
}

async function salvarConfig() {
  const url = campoUrl.value.trim();
  const key = campoChave.value.trim();
  const crmAppUrl = campoCrmAppUrl.value.trim();

  if (!url) {
    mostrarFeedback("Informe o endereço do serviço.", "erro");
    campoUrl.focus();
    return;
  }
  if (!key) {
    mostrarFeedback("Informe a chave pública do ambiente.", "erro");
    campoChave.focus();
    return;
  }

  ocupar(botaoSalvar, "Salvando…");
  mostrarFeedback("Salvando configuração…", "");

  const resp = await enviarMensagem({ type: "SAVE_EXTENSION_CONFIG", url, key, crmAppUrl });
  liberar(botaoSalvar);

  if (!resp.ok) {
    mostrarFeedback(resp.message || "Não foi possível salvar a configuração.", "erro");
    return;
  }

  campoChave.value = "";
  mostrarFeedback("Configuração salva.", "sucesso");
  carregarConfigAtual();
}

/** Testa a conexão com a configuração EFETIVA atual (a já salva, ou o
 * default oficial se nada foi salvo) — não depende do que está digitado nos
 * campos, só do que já está em uso agora pela extensão. */
async function testarConexao() {
  ocupar(botaoTestar, "Testando…");
  mostrarFeedback("Testando conexão…", "");
  const resp = await enviarMensagem({ type: "TEST_SUPABASE_CONNECTION" });
  liberar(botaoTestar);
  // AUTH_REQUIRED tem mensagem escrita para o PAINEL do LinkedIn ("clique com
  // o botão direito no ícone da extensão > Opções") — aqui o usuário já está
  // nas Opções, então repetir aquele texto seria absurdo (achado da
  // homologação desta tarefa). A regra é do background; só a frase muda,
  // conforme a superfície.
  if (!resp.ok && resp.code === "AUTH_REQUIRED") {
    mostrarFeedback("Entre com sua conta para testar a conexão.", "erro");
    return;
  }
  mostrarFeedback(
    resp.message || "Não foi possível testar a conexão.",
    resp.ok ? "sucesso" : "erro",
  );
}

/** Remove qualquer configuração salva manualmente — a extensão volta a usar
 * o projeto/URL oficiais definidos em DEFAULT_CONFIG (background.js). */
async function restaurarConfigOficial() {
  ocupar(botaoRestaurar, "Restaurando…");
  mostrarFeedback("Restaurando configuração oficial…", "");
  const resp = await enviarMensagem({ type: "RESET_EXTENSION_CONFIG" });
  liberar(botaoRestaurar);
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

async function carregarStatusAuth() {
  const resp = await enviarMensagem({ type: "AUTH_GET_STATUS" });
  const autenticado = Boolean(resp.ok && resp.authenticated);
  viewDeOrigem = autenticado ? "sessao" : "login";
  if (autenticado) {
    sessaoEmail.textContent = resp.email || "conta autenticada";
  }
  // Nunca tira o usuário de Configurações por causa de uma atualização de
  // status: ele foi para lá de propósito (achado de UX — perder o formulário
  // no meio de uma edição por um refresh de estado é pior que o estado ficar
  // um instante desatualizado atrás).
  if (!views.config.hidden) return;
  trocarView(viewDeOrigem);
}

async function entrar(evento) {
  if (evento) evento.preventDefault();
  const email = campoEmail.value.trim();
  const password = campoSenha.value;
  if (!email) {
    mostrarAuthFeedback("Informe o e-mail.", "erro");
    campoEmail.focus();
    return;
  }
  if (!password) {
    mostrarAuthFeedback("Informe a senha.", "erro");
    campoSenha.focus();
    return;
  }
  ocupar(botaoEntrar, "Entrando…");
  mostrarAuthFeedback("Verificando suas credenciais…", "");
  const resp = await enviarMensagem({ type: "AUTH_SIGN_IN", email, password });
  liberar(botaoEntrar);
  campoSenha.value = "";
  if (!resp.ok) {
    // O provedor devolve "Invalid login credentials" em inglês; o background
    // já classifica isso como AUTH_INVALID_CREDENTIALS, então aqui só a frase
    // muda. Continua genérica de propósito: nunca revela se o e-mail existe.
    const texto =
      resp.code === "AUTH_INVALID_CREDENTIALS"
        ? "E-mail ou senha incorretos."
        : resp.message || "Não foi possível entrar.";
    mostrarAuthFeedback(texto, "erro");
    campoSenha.focus();
    return;
  }
  mostrarAuthFeedback("", "");
  mostrarRecado(sessaoFeedback, "", "");
  carregarStatusAuth();
}

async function sair() {
  ocupar(botaoSair, "Saindo…");
  await enviarMensagem({ type: "AUTH_SIGN_OUT" });
  liberar(botaoSair);
  mostrarAuthFeedback("Sessão encerrada.", "");
  carregarStatusAuth();
}

botaoAbrirConfig.addEventListener("click", abrirConfiguracoes);
botaoVoltar.addEventListener("click", voltarDasConfiguracoes);
botaoAvisoConfig.addEventListener("click", abrirConfiguracoes);
botaoSalvar.addEventListener("click", salvarConfig);
botaoTestar.addEventListener("click", testarConexao);
botaoRestaurar.addEventListener("click", restaurarConfigOficial);
// submit (não click): faz o Enter em qualquer campo entrar, como em qualquer
// formulário de login — antes disso só o clique no botão funcionava.
formLogin.addEventListener("submit", entrar);
botaoSair.addEventListener("click", sair);
// Só o listener — a chamada direta redundante (script sem defer, no fim do
// body) fazia carregarConfigAtual() rodar 2x a cada abertura de Opções,
// dobrando GET_EXTENSION_CONFIG sem necessidade (achado da auditoria de
// performance).
/** Versão instalada no rodapé — o cabeçalho já diz o nome do produto, então
 * repetir "MineOps CRM" ali era ruído; a versão é o que de fato ajuda a
 * conferir se a extensão recarregada é a esperada. */
function mostrarVersao() {
  try {
    const versao = chrome.runtime.getManifest && chrome.runtime.getManifest().version;
    if (versao) rodape.textContent = `EC Projetos · versão ${versao}`;
  } catch {
    /* rodapé é informativo; sem versão fica só o nome, nunca quebra a tela */
  }
}

document.addEventListener("DOMContentLoaded", () => {
  mostrarVersao();
  carregarConfigAtual();
  carregarStatusAuth();
});
