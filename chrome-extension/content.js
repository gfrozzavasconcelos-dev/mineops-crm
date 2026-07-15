// ---------------------------------------------------------------------------
// Content script — roda em páginas do LinkedIn. Nunca fala com o Supabase
// diretamente: só extrai dados da página atual e troca mensagens com
// background.js. Depende de linkedin-utils.js (carregado antes, no manifest).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Diagnóstico (restauração do launcher/painel — "extensão não aparece em
// nenhum perfil do LinkedIn") — desligar (DIAGNOSTICO = false) antes de
// distribuir/publicar a extensão. Fica ligado em desenvolvimento de
// propósito: esta extensão não passa por nenhum passo de build/bundling (é
// carregada como está, via "Carregar sem compactação"), então não há como
// injetar uma flag de ambiente diferente entre dev e produção — este é o
// único interruptor.
//
// Categorias (mesmo prefixo [EC-CRM-EXT] usado pelo service worker,
// background.js, para filtrar os dois consoles — página + service worker —
// pela mesma string ao investigar um problema):
//  - BOOT: carregamento/inicialização do content script e navegação SPA.
//  - LAUNCHER: criação/montagem do botão flutuante "CRM" no documento.
//  - PANEL: abertura/fechamento/render do painel e seu estado persistido.
//  - BACKGROUND: mensagens indo/vindo do service worker.
//  - EXTRACTION: extração de nome/cargo/empresa do cabeçalho do perfil —
//    registra campo encontrado ou não, estratégia/seletor usado e o motivo de
//    rejeitar cada candidato a empresa. Nunca registra token ou credencial.
// ---------------------------------------------------------------------------
const DIAGNOSTICO = true;
function logDiag(categoria, ...args) {
  if (DIAGNOSTICO) console.log(`[EC-CRM-EXT][${categoria}]`, ...args);
}
logDiag("BOOT", "content script carregado", { url: location.href, readyState: document.readyState });

const FEEDBACK = {
  consultando: "Consultando CRM...",
  encontrado: "Contato encontrado no CRM.",
  naoEncontrado: "Contato não encontrado no CRM.",
  cadastrando: "Cadastrando contato...",
  cadastradoSucesso: "Contato cadastrado com sucesso.",
  jaCadastrado: "Contato já cadastrado no CRM.",
  atualizando: "Atualizando...",
  statusConfirmado: "Status atualizado e confirmado no CRM.",
  prioridadeConfirmada: "Prioridade atualizada e confirmada no CRM.",
  followupConfirmado: "Follow-up reagendado e confirmado no CRM.",
  campoConfirmado: "Contato atualizado e confirmado no CRM.",
  observacoesSalvas: "Observações salvas e confirmadas no CRM.",
  erroPermissao: "Erro de permissão no Supabase. Verifique RLS/chave.",
  falhaConexao: "Falha de conexão. Tente novamente.",
};

const CODES_PERMISSAO = new Set([
  "SUPABASE_UNAUTHORIZED",
  "SUPABASE_FORBIDDEN_RLS",
  "SUPABASE_KEY_MISSING",
  "SUPABASE_NOT_CONFIGURED",
]);
const CODES_CONEXAO = new Set(["NETWORK_ERROR", "TIMEOUT"]);
// Subconjunto de CODES_PERMISSAO que significa especificamente "Supabase/CRM
// não configurado" (URL/chave ausentes) — diferente de RLS/401 (configurado,
// mas acesso negado). Usado só pelo diagnóstico visível no painel (Seção 7).
const CODES_NAO_CONFIGURADO = new Set(["SUPABASE_NOT_CONFIGURED", "SUPABASE_KEY_MISSING"]);

// Valor especial do seletor de empresa que representa "criar uma nova empresa
// com o nome detectado" — nunca colide com um UUID real.
const OPCAO_NOVA_EMPRESA = "__nova_empresa__";

const state = {
  panelOpen: false,
  minimizado: false,
  busy: false,
  phase: "idle", // idle | loading | not_found | found | error
  message: "",
  errorDetail: null,
  extracted: null,
  contact: null,
  currentUrl: null,
  empresas: [],
  empresasCarregadas: false,
  empresaEscolha: "", // "" = nenhuma | OPCAO_NOVA_EMPRESA | <uuid>
  prioridadeEscolha: "Média",
  // Responsáveis reais do CRM (Seção 4/5 do pedido) — mesmo padrão de cache de
  // empresas: busca uma vez por carregamento do content script, invalidado só
  // se precisar (não há criação de responsável pela extensão, então nunca
  // precisa invalidar depois de carregado).
  responsaveis: [],
  responsaveisCarregadas: false,
  // Área/responsável/follow-up do formulário de CADASTRO (contato novo) — "" =
  // nenhum valor escolhido ainda. Para contato EXISTENTE, esses 3 campos são
  // editados direto em state.contact (mesmo padrão de prioridade/status:
  // salva imediato no change, sem draft separado).
  areaEscolha: "",
  responsavelEscolha: "",
  followupEscolha: "",
  crmAppUrl: "",
  // Observações — contato existente: draft local (null = sem edição, usa
  // contact.observacoes) e estado de exibição (nunca sobrescrito
  // automaticamente por outra ação, para nunca perder texto sendo digitado).
  observacoesEditadas: null,
  observacoesEstado: "salvo", // salvo | alterado | salvando | erro
  observacoesErro: null, // mensagem inline, não troca de fase (preserva o textarea)
  // Observações — formulário de cadastro (contato inexistente).
  observacoesNovoContato: "",
  // Duplicidade real de linkedin_normalizado (não é índice único — ver
  // background.js/buscarContatoPorLinkedin) — lista de contatos em conflito,
  // exibida na fase "duplicate". Nenhuma edição é permitida nesse estado.
  duplicateContacts: [],
  // Fallback de reconhecimento por nome+empresa (fase "not_found") — contato
  // já cadastrado sem LinkedIn (importado por CSV ou cadastro manual antigo),
  // invisível para a busca por linkedin_normalizado. Nunca confirmado
  // automaticamente (nunca vira phase "found" sozinho) — só um aviso para o
  // usuário revisar manualmente no CRM antes de cadastrar um novo. Um único
  // candidato plausível: possibleMatch. 2+ (homônimos): possibleMatches.
  possibleMatch: null,
  possibleMatches: null,
  // true assim que o usuário edita manualmente Nome/Cargo no cadastro — a
  // partir daí a extração em segundo plano (tentarCompletarExtracao) nunca
  // mais sobrescreve o campo, mesmo que ache um valor "melhor" depois.
  extractionEditadoManualmente: false,
  // Diagnóstico (Seção 10): null = ainda não tentou nenhuma mensagem;
  // true/false = resultado da ÚLTIMA tentativa de falar com background.js
  // (chrome.runtime.lastError) — nunca confunde "background inacessível" com
  // "Supabase/CRM retornou erro" (esse segundo caso já é tratado por resp.ok).
  backgroundAcessivel: null,
  // null = ainda não sabe; false só quando um erro SUPABASE_NOT_CONFIGURED/
  // SUPABASE_KEY_MISSING já apareceu; true assim que qualquer resposta ok:true
  // chegar (prova que URL+chave estão configuradas e funcionando).
  crmConfigurado: null,
  // Gate de motivo estruturado antes de "Perdido" (contato existente) — mesmo
  // padrão do MotivoPerdaDialog do CRM: null = nenhuma troca para Perdido em
  // andamento (botões de status normais); objeto = escolhendo motivos (1+
  // obrigatório) + observação opcional antes de confirmar. Nunca salva nada
  // enquanto este objeto existir — só ao clicar "Confirmar perda".
  perdaPendente: null,
};

let widgetRoot = null;

// Incrementado a cada troca de perfil (resetarEstadoParaNovoPerfil). As ações
// assíncronas abaixo capturam o valor vigente antes do await e o comparam
// depois: se mudou, o usuário trocou de perfil enquanto a resposta estava a
// caminho, e ela é descartada — nunca aplicada ao perfil errado.
let requestGeneration = 0;

// ---------------------------------------------------------------------------
// Mensageria com o background
// ---------------------------------------------------------------------------
function enviarMensagem(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (resposta) => {
        if (chrome.runtime.lastError) {
          state.backgroundAcessivel = false;
          logDiag("BACKGROUND", "sendMessage lastError", msg.type, chrome.runtime.lastError.message);
          resolve({ ok: false, code: "NETWORK_ERROR", message: chrome.runtime.lastError.message });
          return;
        }
        state.backgroundAcessivel = true;
        // Uma resposta ok:true só é possível se o Supabase estiver configurado
        // e respondendo — prova positiva, sem precisar de uma mensagem dedicada.
        if (resposta && resposta.ok) state.crmConfigurado = true;
        resolve(
          resposta || { ok: false, code: "NETWORK_ERROR", message: "Sem resposta do background." },
        );
      });
    } catch (err) {
      state.backgroundAcessivel = false;
      logDiag("BACKGROUND", "enviarMensagem lançou antes de chamar sendMessage", msg.type, err);
      resolve({
        ok: false,
        code: "NETWORK_ERROR",
        message: String(err && err.message ? err.message : err),
      });
    }
  });
}

function mensagemDeErro(resp) {
  if (!resp) return FEEDBACK.falhaConexao;
  if (CODES_PERMISSAO.has(resp.code)) return FEEDBACK.erroPermissao;
  if (CODES_CONEXAO.has(resp.code)) return FEEDBACK.falhaConexao;
  return resp.message || FEEDBACK.falhaConexao;
}

function aplicarErro(resp) {
  state.phase = "error";
  state.message = mensagemDeErro(resp);
  state.errorDetail = resp ? `${resp.code || "ERRO"}: ${resp.message || "sem detalhe"}` : null;
  if (resp && CODES_NAO_CONFIGURADO.has(resp.code)) state.crmConfigurado = false;
}

// ---------------------------------------------------------------------------
// Extração defensiva dos dados visíveis do perfil atual — nome, cargo/
// descrição e empresa. Fonte única: a <section> do cabeçalho principal
// ("top card") do perfil — nunca anúncios, "Mais perfis para você", janela de
// mensagens, publicações/repostagens ou a seção "Sobre".
//
// O LinkedIn atual não usa mais <h1> nem classes CSS estáveis para o nome
// (são tokens de build, ex.: "e6590096", trocam entre sessões) — por isso a
// extração abaixo nunca depende de classe como estratégia única: usa
// hierarquia de tags, posição visual (getBoundingClientRect) e href.
// ---------------------------------------------------------------------------
function limparEspacos(texto) {
  return (texto || "").replace(/\s+/g, " ").trim();
}

// Grau de conexão ("1º", "· 2º", "3º •") — hoje já vem em elemento próprio,
// separado do nome, mas alguma variação de marcação do LinkedIn pode ainda
// embuti-lo no textContent do heading; removido defensivamente.
function removerGrauConexao(texto) {
  return limparEspacos((texto || "").replace(/[•·]?\s*\d+\s*[ºªo°]\s*[•·]?/gi, ""));
}

const PALAVRAS_RUIDO_CABECALHO = new Set([
  "dados de contato",
  "contact info",
  "conectar",
  "connect",
  "seguir",
  "follow",
  "seguindo",
  "following",
  "enviar mensagem",
  "message",
  "mais",
  "more",
  "perfil aprimorado com premium",
]);
const PADRAO_CONTADOR_SOCIAL = /(conex[aã]o|conex[oõ]es|seguidor|following|connections?|followers?)/i;
const PADRAO_GRAU_CONEXAO_ISOLADO = /^[•·]?\s*\d+\s*[ºªo°]\s*[•·]?\s*$/;

// Boilerplate do cabeçalho que nunca pode ser confundido com cargo/empresa:
// contadores de conexão/seguidores, marcador de grau isolado, botões de ação
// ("Conectar", "Seguir"...) e o selo "Perfil aprimorado com Premium".
function pareceRuidoDeCabecalho(texto) {
  const t = texto.toLowerCase();
  if (PALAVRAS_RUIDO_CABECALHO.has(t)) return true;
  if (PADRAO_GRAU_CONEXAO_ISOLADO.test(texto)) return true;
  if (PADRAO_CONTADOR_SOCIAL.test(texto)) return true;
  if (/^\d+$/.test(texto)) return true;
  if (texto === "·" || texto === "•") return true;
  return false;
}

const PALAVRAS_INSTITUICAO_DE_ENSINO = [
  "university",
  "universidade",
  "faculdade",
  "college",
  "colégio",
  "colegio",
  "instituto",
  "institute",
  "school",
  "escola",
  "fundação getúlio vargas",
  "fundacao getulio vargas",
  " fgv",
  "academ",
  "polytechnic",
  "politécnic",
  "politecnic",
];

// Nunca usar instituição de ensino como empresa — cobre universidades,
// faculdades, colégios, institutos e cursos/certificações mencionados no
// cabeçalho (ex.: "Fundação Getúlio Vargas").
function pareceInstituicaoDeEnsino(texto) {
  const t = ` ${texto.toLowerCase()} `;
  return PALAVRAS_INSTITUICAO_DE_ENSINO.some((palavra) => t.includes(palavra));
}

// O nome do perfil é o heading (<h1> ou <h2> — o LinkedIn atual não usa mais
// <h1>) mais alto (menor "top") de fato visível dentro de <main>: sempre
// aparece antes de qualquer heading de seção ("Destaques", "Sobre",
// "Atividades" etc.), que ficam mais abaixo na página.
function acharHeadingDoNome() {
  const raiz = document.querySelector("main") || document.body;
  if (!raiz) return null;
  const candidatos = [...raiz.querySelectorAll("h1"), ...raiz.querySelectorAll("h2")].filter(
    (el) => limparEspacos(el.textContent) && el.getBoundingClientRect().top > 0,
  );
  if (!candidatos.length) return null;
  candidatos.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  return candidatos[0];
}

// Sobe da heading do nome até a <section> que contém o cabeçalho completo —
// fronteira que exclui, por construção, anúncios, "Mais perfis para você",
// janela de mensagens e publicações/repostagens (todos ficam fora dela).
function acharSecaoDoCabecalho(headingNome) {
  return headingNome.closest("section") || headingNome.parentElement;
}

// true se o elemento (ou algum ancestral, até a section) for um <a> cujo
// href aponte para empresa/vitrine/instituição de ensino — usado para
// remover esses badges do universo geral de candidatos ANTES de escolher o
// cargo. Sem isso, um badge de empresa/escola com texto mais longo que uma
// descrição curta poderia "roubar" a vaga de cargo (heurística do texto mais
// longo) e, pior, deixar a descrição real sobrando como candidata a empresa
// — cargo e empresa nunca podem depender do sucesso um do outro.
function estaDentroDeLinkDeBadge(el, secao) {
  let atual = el;
  while (atual && atual !== secao) {
    if (atual.tagName === "A") {
      const href = atual.getAttribute("href") || "";
      if (/\/(company|showcase|school|education)\//i.test(href)) return true;
    }
    atual = atual.parentElement;
  }
  return false;
}

// Todo elemento-folha (sem filhos) com texto e posição visível dentro da
// section do cabeçalho, exceto os que já pertencem a um link reconhecido de
// empresa/vitrine/instituição de ensino (esses são tratados só pela busca de
// href em extrairEmpresa) e exceto os que casam com palavra-chave de
// instituição de ensino (nunca podem ser cargo NEM empresa) — universo de
// candidatos para cargo/empresa.
//
// A exclusão por palavra-chave acontece AQUI, antes de escolher o cargo —
// achado real (perfil de Satya Nadella): o badge de escola "The University of
// Chicago Booth School of Business" (52 caracteres, sem href) é mais longo
// que o cargo real "Chairman and CEO at Microsoft" (30 caracteres) e venceria
// a heurística de "texto mais longo" se não fosse removido antes.
function coletarCandidatosDoCabecalho(secao, headingNome, nomeLimpo) {
  const vistos = new Set();
  const candidatos = [];
  for (const el of secao.querySelectorAll("*")) {
    if (el.children && el.children.length > 0) continue;
    if (el === headingNome) continue;
    if (estaDentroDeLinkDeBadge(el, secao)) continue;
    const texto = limparEspacos(el.textContent);
    if (!texto || texto === nomeLimpo) continue;
    if (pareceRuidoDeCabecalho(texto)) continue;
    if (pareceInstituicaoDeEnsino(texto)) continue;
    const top = el.getBoundingClientRect().top;
    if (top <= 0) continue;
    if (vistos.has(texto)) continue;
    vistos.add(texto);
    candidatos.push({ el, texto, top });
  }
  return candidatos;
}

// O link "Dados de contato" (abre um overlay, mesmo com a UI em qualquer
// idioma) fica sempre na mesma linha visual da localização do perfil — usar
// sua posição para excluir a localização (e tudo que vem depois: contador de
// conexões/seguidores, botões de ação, "Perfil aprimorado com Premium") é
// mais robusto do que tentar reconhecer nomes de cidade/país por texto.
function acharTopoDaLinhaDeLocalizacao(secao) {
  for (const a of secao.querySelectorAll("a")) {
    const href = a.getAttribute("href") || "";
    if (href.includes("/overlay/contact-info/")) return a.getBoundingClientRect().top;
  }
  return null;
}

// Cargo/descrição = o texto mais longo entre os candidatos restantes — na
// prática é sempre a linha logo abaixo do nome, preservada por completo
// (inclusive separadores "|"), nunca truncada.
function extrairCargo(candidatos) {
  let escolhido = null;
  for (const cand of candidatos) {
    if (!escolhido || cand.texto.length > escolhido.texto.length) escolhido = cand;
  }
  return escolhido;
}

// Textos de <a> do cabeçalho cujo href aponta para instituição de ensino
// (/school/ ou /education/) — nunca podem ser retornados como empresa, mesmo
// que passem pelo filtro de palavras-chave (ex.: nome de escola sem essas
// palavras no texto visível).
function textosDeInstituicaoPorHref(secao) {
  const textos = new Set();
  for (const a of secao.querySelectorAll("a")) {
    const href = a.getAttribute("href") || "";
    if (/\/(school|education)\//i.test(href)) {
      const texto = limparEspacos(a.textContent);
      if (texto) textos.add(texto);
    }
  }
  return textos;
}

// Empresa — prioridade explícita: 1) link /company/ no cabeçalho; 2) link
// /showcase/; 3) badge validado do cabeçalho (texto curto, sem palavra de
// instituição de ensino e sem href de /school//education/). Nunca inventa
// empresa: se nada passar a validação, o campo fica vazio para o usuário
// preencher manualmente.
function extrairEmpresa(secao, candidatosSemCargo) {
  const links = [...secao.querySelectorAll("a")];
  const linkCompany = links.find((a) => (a.getAttribute("href") || "").includes("/company/"));
  const linkShowcase = links.find((a) => (a.getAttribute("href") || "").includes("/showcase/"));
  for (const link of [linkCompany, linkShowcase]) {
    if (!link) continue;
    const texto = limparEspacos(link.getAttribute("aria-label") || link.textContent);
    if (texto && !pareceInstituicaoDeEnsino(texto)) {
      logDiag("EXTRACTION", "empresa via link /company|showcase/ do cabeçalho", texto);
      return texto;
    }
    logDiag(
      "EXTRACTION",
      "candidato a empresa rejeitado (link /company|showcase/ mas texto parece instituição de ensino)",
      texto,
    );
  }

  const textosInstituicao = textosDeInstituicaoPorHref(secao);
  const badges = [...candidatosSemCargo].sort((a, b) => a.top - b.top);
  for (const badge of badges) {
    if (badge.texto.length > 100) continue; // longo demais para ser nome de empresa/instituição
    if (textosInstituicao.has(badge.texto)) {
      logDiag("EXTRACTION", "candidato a empresa rejeitado (href de /school//education/)", badge.texto);
      continue;
    }
    if (pareceInstituicaoDeEnsino(badge.texto)) {
      logDiag("EXTRACTION", "candidato a empresa rejeitado (palavra-chave de instituição de ensino)", badge.texto);
      continue;
    }
    logDiag("EXTRACTION", "empresa via badge validado do cabeçalho", badge.texto);
    return badge.texto;
  }
  logDiag("EXTRACTION", "nenhuma empresa identificável com segurança no cabeçalho — campo deixado vazio");
  return "";
}

function extractLinkedinProfileData() {
  const headingNome = acharHeadingDoNome();
  if (!headingNome) {
    logDiag(
      "EXTRACTION",
      "nenhum heading de nome encontrado em <main> — DOM ainda não carregou ou LinkedIn mudou a estrutura",
    );
    return { nome: "", cargo: "", empresa: "" };
  }
  const nome = removerGrauConexao(limparEspacos(headingNome.textContent));
  logDiag("EXTRACTION", nome ? "nome via heading mais alto de <main>" : "heading de nome encontrado mas sem texto", nome);

  const secao = acharSecaoDoCabecalho(headingNome);
  if (!secao) {
    logDiag("EXTRACTION", "não foi possível delimitar a section do cabeçalho — cargo/empresa ficam vazios");
    return { nome, cargo: "", empresa: "" };
  }

  let candidatos = coletarCandidatosDoCabecalho(secao, headingNome, nome);
  const localizacaoTop = acharTopoDaLinhaDeLocalizacao(secao);
  if (localizacaoTop !== null) {
    const TOLERANCIA_PX = 4;
    // mantém só o que está estritamente ACIMA da linha de localização/"Dados
    // de contato" — remove a própria localização e tudo que vem depois.
    candidatos = candidatos.filter((c) => c.top < localizacaoTop - TOLERANCIA_PX);
  }

  const cargoCand = extrairCargo(candidatos);
  const cargo = cargoCand ? cargoCand.texto : "";
  logDiag(
    "EXTRACTION",
    cargoCand ? "cargo via texto mais longo do cabeçalho" : "nenhum texto de cargo encontrado no cabeçalho",
    cargo,
  );

  const candidatosSemCargo = candidatos.filter((c) => c !== cargoCand);
  const empresa = extrairEmpresa(secao, candidatosSemCargo);

  return {
    nome: limparEspacos(nome),
    cargo: limparEspacos(cargo),
    empresa: limparEspacos(empresa),
  };
}

// ---------------------------------------------------------------------------
// Widget (botão flutuante + painel) — criado uma vez, atualizado por render()
// ---------------------------------------------------------------------------
// CAUSA RAIZ DA REGRESSÃO (restauração desta tarefa): uma versão anterior
// passou a montar o botão/painel dentro de um Shadow DOM, com o CSS
// carregado de forma ASSÍNCRONA via fetch(chrome.runtime.getURL("panel.css"))
// dentro de carregarEstiloPainel(). Isso troca a entrega de CSS síncrona e
// garantida (content_scripts.css do manifest, aplicada pelo próprio Chrome
// antes do content script rodar) por uma corrida: o elemento é criado e
// anexado ao <body> sem NENHUM estilo até essa promise resolver — sem
// position:fixed/z-index, o botão renderiza como um <div> comum no fluxo
// normal da página, no fim de um <body> do LinkedIn (tipicamente muito
// longo), o que na prática equivale a "nenhum botão aparece". Restaurado
// para o mecanismo comprovado: elemento único no DOM normal (nunca Shadow
// DOM), estilizado pelo content_scripts.css declarado no manifest (ver
// manifest.json) — aplicado pelo Chrome de forma síncrona, sem depender de
// fetch/rede/timing. Único elemento da extensão no documento — nunca um
// segundo elemento, nunca um atributo em html/head/body.
function garantirWidget() {
  if (widgetRoot) {
    // Confirma que o widget ainda está de verdade no documento antes de
    // reaproveitar — o LinkedIn (SPA) pode, em transições raras, substituir
    // todo o conteúdo de <body> e levar o widget junto. Sem esta checagem,
    // widgetRoot continuaria "preenchido" em memória (órfão, fora do DOM) e o
    // widget desapareceria para sempre, sem nenhum sinal.
    const aindaPresente =
      typeof document.getElementById === "function" && document.getElementById("mineops-crm-widget");
    if (aindaPresente) return widgetRoot;
    logDiag("LAUNCHER", "garantirWidget(): widget anterior não está mais no documento — recriando");
    widgetRoot = null;
  }
  logDiag("LAUNCHER", "garantirWidget(): criando botão CRM");

  // Defensivo (reinjeção acidental do content script, ex.: extensão recarregada
  // sem refresh da página): nunca deixa dois widgets, mesmo que widgetRoot em
  // memória tenha se perdido por algum motivo.
  if (typeof document.getElementById === "function") {
    const antigo = document.getElementById("mineops-crm-widget");
    if (antigo && typeof antigo.remove === "function") antigo.remove();
  }

  const root = document.createElement("div");
  root.id = "mineops-crm-widget";
  root.innerHTML = `
    <button id="mineops-crm-toggle" type="button" aria-label="Abrir MineOps CRM" title="MineOps CRM — abrir painel">CRM</button>
    <div id="mineops-crm-panel" hidden>
      <div id="mineops-crm-panel-header">
        <span>MineOps CRM</span>
        <div id="mineops-crm-panel-header-acoes">
          <button id="mineops-crm-minimizar" type="button" aria-label="Minimizar">&minus;</button>
          <button id="mineops-crm-close" type="button" aria-label="Fechar">&times;</button>
        </div>
      </div>
      ${DIAGNOSTICO ? '<div id="mineops-crm-diagnostico"></div>' : ""}
      <div id="mineops-crm-panel-body"></div>
    </div>
  `;
  // Nunca document.documentElement — o widget é filho de <body>, não de <html>.
  document.body.appendChild(root);
  widgetRoot = root;

  root.querySelector("#mineops-crm-toggle").addEventListener("click", onToggleClick);
  root.querySelector("#mineops-crm-close").addEventListener("click", () => setPanelOpen(false));
  root.querySelector("#mineops-crm-minimizar").addEventListener("click", onMinimizarClick);
  root.querySelector("#mineops-crm-panel-header").addEventListener("click", (ev) => {
    if (state.minimizado && !ev.target.closest("button")) onMinimizarClick();
  });
  root.querySelector("#mineops-crm-panel-body").addEventListener("click", onPanelBodyClick);
  root.querySelector("#mineops-crm-panel-body").addEventListener("change", onPanelBodyChange);
  root.querySelector("#mineops-crm-panel-body").addEventListener("input", onPanelBodyInput);

  logDiag("LAUNCHER", "garantirWidget(): botão CRM criado e anexado a document.body");
  return root;
}

/**
 * Último recurso: se a inicialização (ou qualquer chamada posterior de
 * garantirWidget/onLocationChange) lançar uma exceção não tratada, mostra um
 * aviso minimalista — sem depender de Shadow DOM, panel.css ou de qualquer
 * outra parte de garantirWidget, já que qualquer uma delas pode ser a própria
 * causa da falha — em vez de a extensão simplesmente não aparecer sem
 * nenhum sinal (achado central desta auditoria).
 */
function montarPainelDeErroFatal(err) {
  console.error("[EC-CRM-EXT] erro fatal na extensão", err);
  try {
    if (document.getElementById("mineops-crm-erro-fatal")) return;
    const aviso = document.createElement("div");
    aviso.id = "mineops-crm-erro-fatal";
    aviso.setAttribute(
      "style",
      [
        "position:fixed",
        "bottom:16px",
        "right:16px",
        "z-index:2147483647",
        "background:#b42318",
        "color:#fff",
        "padding:8px 12px",
        "border-radius:8px",
        "font:12px/1.4 -apple-system,Segoe UI,Arial,sans-serif",
        "max-width:280px",
        "box-shadow:0 2px 8px rgba(0,0,0,.35)",
      ].join(";"),
    );
    aviso.textContent =
      "MineOps CRM: erro ao carregar a extensão nesta página. Veja o console (prefixo [EC-CRM-EXT]).";
    document.body.appendChild(aviso);
  } catch (fallbackErr) {
    // Não há mais nenhum recurso seguro a tentar — só registra e desiste.
    console.error("[EC-CRM-EXT] falha até no painel de erro mínimo", fallbackErr);
  }
}

/** Atualiza a linha de diagnóstico visível no painel (Seção 10) — nunca lança
 * (widgetRoot pode não existir ainda), nunca expõe credenciais. */
const ROTULO_EXTRACAO_POR_FASE = {
  idle: "aguardando",
  loading: "aguardando",
  not_found: "sucesso (contato não encontrado)",
  found: "sucesso (contato encontrado)",
  duplicate: "sucesso (duplicidade)",
  error: "erro",
};

function atualizarDiagnostico() {
  if (!DIAGNOSTICO || !widgetRoot) return;
  const el = widgetRoot.querySelector("#mineops-crm-diagnostico");
  if (!el) return;
  const rotuloTriState = (valor) => (valor === null ? "ainda não sabe" : valor ? "sim" : "não");
  const itens = [
    `Content script: ativo`,
    `URL: ${state.currentUrl ? "suportada" : "não suportada"}`,
    `Background: ${rotuloTriState(state.backgroundAcessivel)}`,
    `CRM configurado: ${rotuloTriState(state.crmConfigurado)}`,
    `Extração: ${ROTULO_EXTRACAO_POR_FASE[state.phase] || state.phase}`,
    `Widget montado: ${rotuloTriState(estaWidgetMontado())}`,
  ];
  el.textContent = `[diagnóstico] ${itens.join(" · ")}`;
}

// Chave própria da MineOps (ver mesmo cuidado de nomenclatura em background.js)
// — só guarda um booleano trivial (aberto/fechado), nunca dado sensível.
const STORAGE_KEY_PANEL_OPEN = "mineops_crm_panel_open";

function persistirPanelOpen(open) {
  // Best-effort: nunca bloqueia a UI por isto, nunca lança se chrome.storage
  // não existir por algum motivo (ex.: contexto de teste/sandbox).
  try {
    chrome.storage?.local?.set?.({ [STORAGE_KEY_PANEL_OPEN]: open });
  } catch (err) {
    logDiag("PANEL", "falha ao persistir estado do painel (não crítico)", err);
  }
}

function setPanelOpen(open) {
  state.panelOpen = open;
  if (open) state.minimizado = false;
  const painel = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel");
  if (painel) painel.hidden = !open;
  aplicarClasseMinimizado();
  persistirPanelOpen(open);
}

/** Restaura, ao iniciar, se o painel estava aberto na última vez (best-effort,
 * nunca bloqueia a criação do widget — chamado depois de garantirWidget()). */
function restaurarPanelOpen() {
  try {
    chrome.storage?.local?.get?.([STORAGE_KEY_PANEL_OPEN], (res) => {
      if (res && res[STORAGE_KEY_PANEL_OPEN]) {
        setPanelOpen(true);
        if (state.phase === "idle") consultarContatoAtual();
      }
    });
  } catch (err) {
    logDiag("PANEL", "falha ao restaurar estado do painel (não crítico)", err);
  }
}

function onMinimizarClick() {
  state.minimizado = !state.minimizado;
  aplicarClasseMinimizado();
}

function aplicarClasseMinimizado() {
  const painel = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel");
  const corpo = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel-body");
  const btnMin = widgetRoot && widgetRoot.querySelector("#mineops-crm-minimizar");
  if (!painel || !corpo) return;
  corpo.hidden = state.minimizado;
  painel.classList.toggle("minimizado", state.minimizado);
  if (btnMin) btnMin.innerHTML = state.minimizado ? "&#9633;" : "&minus;";
}

function onToggleClick() {
  const abrirAgora = !state.panelOpen;
  setPanelOpen(abrirAgora);
  if (abrirAgora) {
    garantirEmpresasCarregadas();
    garantirCrmAppUrlCarregada();
    if (state.phase === "idle") consultarContatoAtual();
  }
}

function onPanelBodyClick(evento) {
  const alvo = evento.target.closest("[data-action]");
  if (!alvo) return;
  const acao = alvo.getAttribute("data-action");

  if (acao === "abrir-configuracoes") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (state.busy) return;

  if (acao === "consultar-novamente") {
    consultarContatoAtual();
    return;
  }
  if (acao === "cadastrar") {
    cadastrarContatoAtual();
    return;
  }
  if (acao === "reagendar") {
    reagendarFollowupContatoAtual();
    return;
  }
  if (acao === "salvar-observacoes") {
    salvarObservacoesContatoAtual();
    return;
  }
  if (acao && acao.startsWith("status:")) {
    const novoStatus = acao.slice("status:".length);
    if (novoStatus === "Perdido") {
      if (state.contact && novoStatus === state.contact.status) return; // já é Perdido, no-op
      state.perdaPendente = { motivos: [], observacao: "" };
      renderPanel();
      return;
    }
    atualizarStatusContatoAtual(novoStatus);
    return;
  }
  if (acao === "perda-cancelar") {
    state.perdaPendente = null;
    renderPanel();
    return;
  }
  if (acao === "perda-confirmar") {
    confirmarPerdaContatoAtual();
    return;
  }
  if (acao && acao.startsWith("perda-motivo:")) {
    const motivo = acao.slice("perda-motivo:".length);
    if (!state.perdaPendente) return;
    const marcados = state.perdaPendente.motivos;
    state.perdaPendente.motivos = marcados.includes(motivo)
      ? marcados.filter((m) => m !== motivo)
      : [...marcados, motivo];
    renderPanel();
  }
}

function onPanelBodyChange(evento) {
  const alvo = evento.target;
  // --- Formulário de cadastro (contato novo) — só atualiza state, o envio
  // real acontece no clique em "Cadastrar no CRM" (cadastrarContatoAtual). ---
  if (alvo.id === "mineops-crm-empresa-select") {
    state.empresaEscolha = alvo.value;
    renderPanel();
    return;
  }
  if (alvo.id === "mineops-crm-prioridade-select-novo") {
    state.prioridadeEscolha = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-responsavel-select-novo") {
    state.responsavelEscolha = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-followup-novo") {
    state.followupEscolha = alvo.value;
    return;
  }
  // --- Edição de contato EXISTENTE — mesmo padrão de prioridade/status:
  // salva imediatamente no CRM ao trocar o valor, sem etapa de "salvar depois". ---
  if (alvo.id === "mineops-crm-prioridade-select" && state.contact) {
    alterarPrioridadeContatoAtual(alvo.value);
    return;
  }
  if (alvo.id === "mineops-crm-area-editar" && state.contact) {
    atualizarCampoContatoAtual({ area: alvo.value });
    return;
  }
  if (alvo.id === "mineops-crm-perda-observacao" && state.perdaPendente) {
    state.perdaPendente.observacao = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-empresa-select-editar" && state.contact) {
    atualizarCampoContatoAtual({ empresaId: alvo.value });
    return;
  }
  if (alvo.id === "mineops-crm-responsavel-select" && state.contact) {
    atualizarCampoContatoAtual({ responsavelId: alvo.value });
    return;
  }
  if (alvo.id === "mineops-crm-followup-editar" && state.contact) {
    atualizarCampoContatoAtual({ proximoFollowup: alvo.value });
  }
}

// Digitar no textarea NUNCA aciona renderPanel() — reconstruiria o HTML e
// derrubaria o foco/cursor a cada tecla. Só atualiza o estado em memória e um
// indicador textual pontual, direto no DOM (sem rebuild da árvore).
function onPanelBodyInput(evento) {
  const alvo = evento.target;
  if (alvo.id === "mineops-crm-observacoes") {
    state.observacoesEditadas = alvo.value;
    const original = (state.contact && state.contact.observacoes) || "";
    state.observacoesEstado = alvo.value === original ? "salvo" : "alterado";
    state.observacoesErro = null;
    atualizarIndicadorObservacoes();
    return;
  }
  if (alvo.id === "mineops-crm-observacoes-novo") {
    state.observacoesNovoContato = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-nome-novo") {
    state.extractionEditadoManualmente = true;
    if (state.extracted) state.extracted.nome = alvo.value;
    atualizarBotaoCadastrar();
    return;
  }
  if (alvo.id === "mineops-crm-cargo-novo") {
    state.extractionEditadoManualmente = true;
    if (state.extracted) state.extracted.cargo = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-area-novo") {
    state.areaEscolha = alvo.value;
  }
}

function atualizarIndicadorObservacoes() {
  const el = widgetRoot && widgetRoot.querySelector("#mineops-crm-obs-estado");
  if (el) el.textContent = rotuloEstadoObservacoes(state.observacoesEstado);
}

// Espelha o estado de "nome válido" no botão Cadastrar/aviso sem re-renderizar
// o painel inteiro (mesmo motivo do textarea de observações: um rebuild a
// cada tecla derrubaria o foco do campo).
function atualizarBotaoCadastrar() {
  if (!widgetRoot) return;
  const nomeValido = Boolean(
    state.extracted && state.extracted.nome && state.extracted.nome.trim(),
  );
  const botao = widgetRoot.querySelector('[data-action="cadastrar"]');
  const aviso = widgetRoot.querySelector("#mineops-crm-aviso-nome");
  if (botao) botao.disabled = state.busy || !nomeValido;
  if (aviso) aviso.hidden = nomeValido;
}

function rotuloEstadoObservacoes(estado) {
  if (estado === "alterado") return "Alterado";
  if (estado === "salvando") return "Salvando…";
  if (estado === "erro") return "Erro ao salvar";
  return "Salvo";
}

// ---------------------------------------------------------------------------
// Dados auxiliares (empresas, config) — carregados uma vez, reaproveitados
// entre trocas de perfil (não dependem do perfil aberto).
// ---------------------------------------------------------------------------
// Promise em andamento (não só a flag `empresasCarregadas`) — sem isso, dois
// chamadores quase simultâneos (ex.: onToggleClick + consultarContatoAtual no
// mesmo abrir de painel) passavam pela guarda antes da 1ª resposta gravar a
// flag, disparando 2 mensagens LIST_EMPRESAS idênticas (achado da auditoria
// de performance).
let empresasCarregandoPromise = null;
async function garantirEmpresasCarregadas() {
  if (state.empresasCarregadas) return;
  if (empresasCarregandoPromise) return empresasCarregandoPromise;
  empresasCarregandoPromise = (async () => {
    const resp = await enviarMensagem({ type: "LIST_EMPRESAS" });
    if (resp.ok) {
      state.empresas = resp.empresas || [];
      state.empresasCarregadas = true;
    }
  })();
  try {
    await empresasCarregandoPromise;
  } finally {
    empresasCarregandoPromise = null;
  }
}

/** Mesmo padrão de cache de garantirEmpresasCarregadas (inclusive a proteção
 * contra chamadas concorrentes) — Seção 4/5 do pedido (responsável passa a
 * ser editável, tanto no cadastro quanto na edição). */
let responsaveisCarregandoPromise = null;
async function garantirResponsaveisCarregados() {
  if (state.responsaveisCarregadas) return;
  if (responsaveisCarregandoPromise) return responsaveisCarregandoPromise;
  responsaveisCarregandoPromise = (async () => {
    const resp = await enviarMensagem({ type: "LIST_RESPONSAVEIS" });
    if (resp.ok) {
      state.responsaveis = resp.responsaveis || [];
      state.responsaveisCarregadas = true;
    }
  })();
  try {
    await responsaveisCarregandoPromise;
  } finally {
    responsaveisCarregandoPromise = null;
  }
}

async function garantirCrmAppUrlCarregada() {
  const resp = await enviarMensagem({ type: "GET_EXTENSION_CONFIG" });
  if (resp.ok) state.crmAppUrl = resp.crmAppUrl || "";
}

// ---------------------------------------------------------------------------
// Render — produz o HTML do corpo do painel a partir do estado atual
// ---------------------------------------------------------------------------
function escapeHtml(texto) {
  return String(texto == null ? "" : texto).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
}

function renderBotoesStatus(statusAtual) {
  // normalizarStatusParaExibicao: se o contato ainda tiver a grafia ANTIGA salva
  // (banco não migrado — "Mensagem enviada"/"Segunda mensagem enviada"), o botão
  // equivalente novo continua realçado como "ativo" em vez de nenhum bater.
  const statusExibicao = normalizarStatusParaExibicao(statusAtual);
  return STATUS_OFICIAIS.map((s) => {
    const ativo = s === statusExibicao;
    return `<button type="button" class="mineops-crm-status-btn${ativo ? " ativo" : ""}" data-action="status:${escapeHtml(s)}" ${state.busy ? "disabled" : ""}>${escapeHtml(s)}</button>`;
  }).join("");
}

/**
 * Gate de motivo estruturado antes de confirmar "Perdido" — mesma lista
 * MOTIVOS_PERDA/MOTIVO_PERDA_LABEL do CRM (gerada a partir de situacao.ts,
 * npm run sync:extension-status — nunca uma lista paralela). Renderizado no
 * lugar dos botões de status enquanto state.perdaPendente existir.
 */
function renderMotivoPerdaPendente() {
  const pendente = state.perdaPendente;
  const valido = pendente.motivos.length > 0;
  const checkboxes = MOTIVOS_PERDA.map((m) => {
    const marcado = pendente.motivos.includes(m);
    return `
      <label class="mineops-crm-perda-motivo">
        <input type="checkbox" data-action="perda-motivo:${escapeHtml(m)}" ${marcado ? "checked" : ""} ${state.busy ? "disabled" : ""} />
        ${escapeHtml(MOTIVO_PERDA_LABEL[m] || m)}
      </label>`;
  }).join("");
  return `
    <div class="mineops-crm-perda-pendente">
      <div class="mineops-crm-label">Motivo da perda *</div>
      <div class="mineops-crm-perda-motivos">${checkboxes}</div>
      <textarea id="mineops-crm-perda-observacao" class="mineops-crm-textarea" placeholder="Observação (opcional)" ${state.busy ? "disabled" : ""}>${escapeHtml(pendente.observacao)}</textarea>
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="perda-confirmar" ${!valido || state.busy ? "disabled" : ""}>Confirmar perda</button>
        <button type="button" class="mineops-crm-btn-secundario" data-action="perda-cancelar" ${state.busy ? "disabled" : ""}>Cancelar</button>
      </div>
    </div>`;
}

function renderSelectPrioridade(id, valorAtual, disabled) {
  const opcoes = PRIORIDADE_OFICIAIS.map(
    (p) =>
      `<option value="${escapeHtml(p)}" ${p === valorAtual ? "selected" : ""}>${escapeHtml(p)}</option>`,
  ).join("");
  return `<select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>${opcoes}</select>`;
}

/**
 * Select restrito às áreas oficiais (AREAS_OFICIAIS, gerado de constants.ts)
 * — achado da auditoria de classificação multilíngue: este campo era um
 * <input type="text"> 100% livre, sem nenhuma validação, então contatos
 * criados/editados pela extensão podiam gravar `area` com qualquer texto,
 * fora das 6 categorias reais + "Outro" — o que fazia esses contatos nunca
 * aparecerem em nenhum filtro de Área do CRM (o filtro é um .in() estrito
 * contra a lista oficial). `valorAtual` já vem sugerido a partir do cargo
 * (sugerirAreaPorCargo, mesmo dicionário do CRM) — o usuário pode trocar
 * para qualquer outra opção oficial, mas nunca digitar um valor fora dela.
 */
function renderSelectArea(id, valorAtual, disabled) {
  const opcoes = AREAS_OFICIAIS.map(
    (a) => `<option value="${escapeHtml(a)}" ${a === valorAtual ? "selected" : ""}>${escapeHtml(a)}</option>`,
  ).join("");
  return `<select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>${opcoes}</select>`;
}

/**
 * Select de empresa reutilizável tanto no cadastro (com opção "+ criar nova",
 * quando há um nome detectado no LinkedIn) quanto na edição de um contato já
 * existente (sem essa opção — corrigir a empresa de um contato existente só
 * associa a uma empresa já cadastrada, nunca cria uma nova por aqui). `id` e
 * `valorAtual` explícitos (em vez de ler state.empresaEscolha direto) para o
 * mesmo componente servir aos dois modos sem estado cruzado entre eles.
 */
function renderSelectEmpresa(id, valorAtual, nomeDetectado, disabled) {
  const opcoesEmpresas = [...state.empresas]
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map(
      (e) => `<option value="${escapeHtml(e.id)}" ${valorAtual === e.id ? "selected" : ""}>${escapeHtml(e.nome)}</option>`,
    )
    .join("");
  const opcaoNova = nomeDetectado
    ? `<option value="${OPCAO_NOVA_EMPRESA}" ${valorAtual === OPCAO_NOVA_EMPRESA ? "selected" : ""}>+ Criar nova empresa: ${escapeHtml(nomeDetectado)}</option>`
    : "";
  return `
    <select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>
      <option value="" ${valorAtual === "" ? "selected" : ""}>— Nenhuma empresa —</option>
      ${opcaoNova}
      ${opcoesEmpresas}
    </select>
    ${
      valorAtual === OPCAO_NOVA_EMPRESA
        ? `<div class="mineops-crm-aviso">Uma nova empresa "${escapeHtml(nomeDetectado)}" será criada e vinculada a este contato.</div>`
        : ""
    }
  `;
}

/** Select de responsável — Seção 4/5 do pedido: dropdown com responsáveis
 * REAIS do CRM (nunca hardcodado), sempre com "Sem responsável" disponível. */
function renderSelectResponsavel(id, valorAtual, disabled) {
  const opcoes = [...state.responsaveis]
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map(
      (r) => `<option value="${escapeHtml(r.id)}" ${valorAtual === r.id ? "selected" : ""}>${escapeHtml(r.nome)}</option>`,
    )
    .join("");
  return `
    <select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>
      <option value="" ${!valorAtual ? "selected" : ""}>— Sem responsável —</option>
      ${opcoes}
    </select>
  `;
}

const PLACEHOLDER_OBSERVACOES =
  "Registre contexto, interesse, próximos passos ou informações relevantes.";

/** Valor a exibir no textarea de um contato EXISTENTE — prefere o draft local
 * não salvo (observacoesEditadas) sobre o valor do servidor, para nunca
 * perder uma edição em andamento quando o painel é re-renderizado por causa
 * de outra ação (status, prioridade, reagendar, etc.). */
function valorObservacoesAtual(contact) {
  if (state.observacoesEditadas !== null) return state.observacoesEditadas;
  return (contact && contact.observacoes) || "";
}

function renderTextareaObservacoes({ id, valor, disabled }) {
  // Conteúdo escapado (nunca innerHTML de texto não confiável) — trata
  // observações sempre como texto puro, mesmo que contenha HTML digitado.
  return `<textarea id="${id}" class="mineops-crm-textarea" placeholder="${escapeHtml(PLACEHOLDER_OBSERVACOES)}" ${disabled ? "disabled" : ""}>${escapeHtml(valor)}</textarea>`;
}

/** true só quando crmAppUrl é uma URL http(s) sintaticamente válida — nunca
 * monta um href quebrado a partir de um valor salvo incorretamente. */
function crmAppUrlValida() {
  if (!state.crmAppUrl) return false;
  try {
    const u = new URL(state.crmAppUrl);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function renderLinkAbrirNoCrm(contatoId) {
  if (!crmAppUrlValida()) {
    return `
      <div class="mineops-crm-aviso">
        URL do CRM não configurada ou inválida — "Abrir no CRM" desabilitado.
        <button type="button" class="mineops-crm-btn-secundario" data-action="abrir-configuracoes">Abrir configurações</button>
      </div>
    `;
  }
  const href = `${state.crmAppUrl.replace(/\/+$/, "")}/contatos/${encodeURIComponent(contatoId)}`;
  return `<a class="mineops-crm-link-crm" href="${escapeHtml(href)}" target="_blank" rel="noreferrer">Abrir no CRM ↗</a>`;
}

function renderErro() {
  return `
    <div class="mineops-crm-feedback erro">${escapeHtml(state.message)}</div>
    ${
      state.errorDetail
        ? `<details class="mineops-crm-detalhe-tecnico"><summary>Detalhe técnico</summary>${escapeHtml(state.errorDetail)}</details>`
        : ""
    }
    <div class="mineops-crm-acoes">
      <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Tentar novamente</button>
      <button type="button" class="mineops-crm-btn-secundario" data-action="abrir-configuracoes">Abrir configurações</button>
    </div>
  `;
}

function renderPanel() {
  atualizarDiagnostico();
  const corpo = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel-body");
  if (!corpo) return;

  if (state.phase === "loading") {
    corpo.innerHTML = `<div class="mineops-crm-loading">Consultando CRM...</div>`;
    return;
  }

  if (state.phase === "error") {
    corpo.innerHTML = renderErro();
    return;
  }

  const msgHtml = state.message
    ? `<div class="mineops-crm-feedback">${escapeHtml(state.message)}</div>`
    : "";

  if (state.phase === "not_found") {
    const extraido = state.extracted || {};
    const nomeValido = Boolean(extraido.nome && extraido.nome.trim());
    // Aviso de possível duplicidade por nome+empresa (contato já cadastrado
    // sem LinkedIn — ver verificarPossivelDuplicataNomeEmpresa) — NUNCA troca
    // de fase nem impede o cadastro: só avisa, a decisão final é do usuário.
    const avisoPossivelDuplicataHtml = state.possibleMatch
      ? `<div class="mineops-crm-aviso mineops-crm-aviso-erro">
          Possível contato já cadastrado sem LinkedIn: <strong>${escapeHtml(state.possibleMatch.nome)}</strong>${state.possibleMatch.cargo ? ` — ${escapeHtml(state.possibleMatch.cargo)}` : ""}.
          Verifique manualmente no CRM antes de cadastrar um novo (evita duplicidade).
          ${renderLinkAbrirNoCrm(state.possibleMatch.id)}
        </div>`
      : state.possibleMatches && state.possibleMatches.length > 0
        ? `<div class="mineops-crm-aviso mineops-crm-aviso-erro">
            Existem ${state.possibleMatches.length} contatos com esse nome nesta empresa já cadastrados sem LinkedIn.
            Verifique manualmente no CRM antes de cadastrar um novo (evita duplicidade).
          </div>`
        : "";
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato não encontrado no CRM</div>
      ${avisoPossivelDuplicataHtml}
      <label class="mineops-crm-label">Nome</label>
      <input type="text" id="mineops-crm-nome-novo" class="mineops-crm-select" value="${escapeHtml(extraido.nome)}" ${state.busy ? "disabled" : ""} />
      <label class="mineops-crm-label">Cargo</label>
      <input type="text" id="mineops-crm-cargo-novo" class="mineops-crm-select" value="${escapeHtml(extraido.cargo)}" ${state.busy ? "disabled" : ""} />
      <label class="mineops-crm-label">Área (sugerida a partir do cargo)</label>
      ${renderSelectArea("mineops-crm-area-novo", state.areaEscolha, state.busy)}
      <div class="mineops-crm-campo"><span>LinkedIn</span><strong>${escapeHtml(extraido.linkedinUrl) || "—"}</strong></div>
      <label class="mineops-crm-label">Empresa</label>
      ${renderSelectEmpresa("mineops-crm-empresa-select", state.empresaEscolha, extraido.empresa, state.busy)}
      <label class="mineops-crm-label">Responsável</label>
      ${renderSelectResponsavel("mineops-crm-responsavel-select-novo", state.responsavelEscolha, state.busy)}
      <label class="mineops-crm-label">Prioridade</label>
      ${renderSelectPrioridade("mineops-crm-prioridade-select-novo", state.prioridadeEscolha, state.busy)}
      <label class="mineops-crm-label">Próximo follow-up</label>
      <input type="date" id="mineops-crm-followup-novo" class="mineops-crm-select" value="${escapeHtml(state.followupEscolha)}" ${state.busy ? "disabled" : ""} />
      <div class="mineops-crm-campo"><span>Status inicial</span><strong>Não abordado</strong></div>
      <label class="mineops-crm-label">Observações</label>
      ${renderTextareaObservacoes({ id: "mineops-crm-observacoes-novo", valor: state.observacoesNovoContato, disabled: state.busy })}
      <div id="mineops-crm-aviso-nome" class="mineops-crm-aviso mineops-crm-aviso-erro" ${nomeValido ? "hidden" : ""}>Nome não encontrado automaticamente — preencha manualmente para cadastrar.</div>
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="cadastrar" ${state.busy || !nomeValido ? "disabled" : ""}>Cadastrar no CRM</button>
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
      </div>
    `;
    return;
  }

  if (state.phase === "duplicate") {
    const itens = state.duplicateContacts
      .map(
        (c) => `
      <div class="mineops-crm-campo">
        <span>${escapeHtml(c.nome)} — ${escapeHtml(c.cargo) || "—"}</span>
      </div>
      ${renderLinkAbrirNoCrm(c.id)}
    `,
      )
      .join("");
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Duplicidade encontrada no CRM</div>
      <div class="mineops-crm-aviso mineops-crm-aviso-erro">
        Este LinkedIn corresponde a mais de um contato cadastrado no CRM.
        Nenhuma edição é permitida por aqui — abra cada registro no CRM e
        resolva a duplicidade manualmente antes de continuar.
      </div>
      ${itens}
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
      </div>
    `;
    return;
  }

  if (state.phase === "found" && state.contact) {
    const c = state.contact;
    const rotuloReagendar = getRotuloReagendarCadencia(c.status);
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato no CRM</div>
      <div class="mineops-crm-campo"><span>Nome</span><strong>${escapeHtml(c.nome)}</strong></div>
      <div class="mineops-crm-campo"><span>Cargo</span><strong>${escapeHtml(c.cargo) || "—"}</strong></div>
      <label class="mineops-crm-label">Área</label>
      ${renderSelectArea("mineops-crm-area-editar", isAreaOficial(c.area) ? c.area : sugerirAreaPorCargo(c.cargo), state.busy)}
      <label class="mineops-crm-label">Empresa</label>
      ${renderSelectEmpresa("mineops-crm-empresa-select-editar", c.empresa_id || "", null, state.busy)}
      <label class="mineops-crm-label">Responsável</label>
      ${renderSelectResponsavel("mineops-crm-responsavel-select", c.responsavel_id || "", state.busy)}
      <label class="mineops-crm-label">Próximo follow-up</label>
      <input type="date" id="mineops-crm-followup-editar" class="mineops-crm-select" value="${escapeHtml(c.proximo_followup)}" ${state.busy ? "disabled" : ""} />
      <label class="mineops-crm-label">Prioridade</label>
      ${renderSelectPrioridade("mineops-crm-prioridade-select", c.prioridade, state.busy)}
      <label class="mineops-crm-label">Status</label>
      <div class="mineops-crm-status-lista">${renderBotoesStatus(c.status)}</div>
      ${state.perdaPendente ? renderMotivoPerdaPendente() : ""}
      <label class="mineops-crm-label">
        Observações
        <span id="mineops-crm-obs-estado" class="mineops-crm-obs-estado">${escapeHtml(rotuloEstadoObservacoes(state.observacoesEstado))}</span>
      </label>
      ${renderTextareaObservacoes({ id: "mineops-crm-observacoes", valor: valorObservacoesAtual(c), disabled: state.busy })}
      ${state.observacoesEstado === "erro" && state.observacoesErro ? `<div class="mineops-crm-aviso mineops-crm-aviso-erro">${escapeHtml(state.observacoesErro)}</div>` : ""}
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="salvar-observacoes" ${state.busy ? "disabled" : ""}>Salvar</button>
        ${rotuloReagendar ? `<button type="button" class="mineops-crm-btn-secundario" data-action="reagendar" ${state.busy ? "disabled" : ""}>${escapeHtml(rotuloReagendar)}</button>` : ""}
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Consultar novamente</button>
        ${renderLinkAbrirNoCrm(c.id)}
      </div>
    `;
    return;
  }

  corpo.innerHTML = `${msgHtml}<div class="mineops-crm-loading">Abra o painel para consultar este perfil.</div>`;
}

// ---------------------------------------------------------------------------
// Ações
// ---------------------------------------------------------------------------
async function consultarContatoAtual() {
  if (state.busy) return;
  const linkedinUrl = normalizeLinkedinUrl(location.href);
  if (!linkedinUrl) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.phase = "loading";
  state.message = FEEDBACK.consultando;
  renderPanel();

  const resp = await enviarMensagem({ type: "GET_CONTACT_BY_LINKEDIN", linkedinUrl });
  state.busy = false;

  // Perfil mudou enquanto esta consulta estava em andamento — descarta a
  // resposta desatualizada (seria do perfil anterior) e, se o painel segue
  // aberto no perfil novo, dispara a consulta correta agora.
  if (minhaGeracao !== requestGeneration) {
    if (state.panelOpen && state.phase === "idle") consultarContatoAtual();
    return;
  }

  if (!resp.ok) {
    aplicarErro(resp);
    renderPanel();
    return;
  }

  if (resp.duplicate) {
    // linkedin_normalizado não é único (colisão real já confirmada no
    // dataset — ver background.js/buscarContatoPorLinkedin) — nunca decide
    // sozinho qual contato exibir/editar. Bloqueia qualquer ação além de
    // consultar de novo ou abrir cada registro manualmente no CRM.
    state.phase = "duplicate";
    state.contact = null;
    state.duplicateContacts = resp.contacts || [];
    state.message = "";
  } else if (resp.found) {
    state.phase = "found";
    state.contact = resp.contact;
    state.message = FEEDBACK.encontrado;
    // Consulta explícita (clique em "Consultar novamente" ou primeira consulta
    // do perfil) — descarta qualquer rascunho de observações não salvo e
    // assume o valor confirmado no servidor como referência.
    state.observacoesEditadas = null;
    state.observacoesEstado = "salvo";
    state.observacoesErro = null;
    // Empresa/responsável editáveis (Seção 4/5 do pedido) precisam das duas
    // listas — mesmo cache já usado pelo formulário de cadastro.
    garantirEmpresasCarregadas().then(() => {
      if (state.phase === "found") renderPanel();
    });
    garantirResponsaveisCarregados().then(() => {
      if (state.phase === "found") renderPanel();
    });
  } else {
    state.phase = "not_found";
    state.contact = null;
    state.possibleMatch = null;
    state.possibleMatches = null;
    state.extractionEditadoManualmente = false;
    // Uma exceção aqui (ex.: DOM do LinkedIn mudou de um jeito inesperado) nunca
    // deve impedir o painel de mostrar o formulário de cadastro (com campos
    // vazios, editáveis manualmente) — sem este try/catch, o erro vazaria como
    // uma promise rejeitada sem handler (consultarContatoAtual é chamado sem
    // await/catch em onLocationChange), sem nenhum sinal visível ao usuário.
    let dadosExtraidos;
    try {
      dadosExtraidos = extractLinkedinProfileData();
    } catch (err) {
      logDiag("PANEL", "extractLinkedinProfileData() lançou — seguindo com campos vazios", err);
      dadosExtraidos = { nome: "", cargo: "", empresa: "" };
    }
    state.extracted = { ...dadosExtraidos, linkedinUrl };
    state.empresaEscolha = "";
    state.prioridadeEscolha = "Média";
    // Sugestão calculada localmente a partir do cargo extraído, pelo mesmo
    // dicionário do CRM (sync:extension-area) — nunca um classificador
    // paralelo diferente. Usuário ainda pode trocar antes de salvar.
    state.areaEscolha = sugerirAreaPorCargo(dadosExtraidos.cargo);
    state.responsavelEscolha = "";
    state.followupEscolha = "";
    state.observacoesNovoContato = "";
    state.message = FEEDBACK.naoEncontrado;
    // Extração pode ter rodado antes do cabeçalho do perfil terminar de
    // renderizar (SPA) — tenta completar em segundo plano, sem bloquear a
    // exibição imediata do que já foi extraído.
    if (!state.extracted.nome) tentarCompletarExtracao(minhaGeracao);
    // Fonte de verdade continua sendo o Supabase: fallback de reconhecimento
    // por nome+empresa para o caso de o contato já estar cadastrado (CSV/
    // manual) SEM LinkedIn — invisível para a busca acima, que só olha
    // linkedin_normalizado. Só dispara com os dois sinais disponíveis (nunca
    // busca só por nome, para não arriscar falso positivo entre homônimos);
    // nunca decide sozinho — só avisa, o usuário decide se cadastra mesmo assim.
    if (dadosExtraidos.nome && dadosExtraidos.empresa) {
      verificarPossivelDuplicataNomeEmpresa(minhaGeracao, dadosExtraidos.nome, dadosExtraidos.empresa);
    }
    garantirEmpresasCarregadas().then(() => {
      if (state.phase === "not_found") renderPanel();
    });
    garantirResponsaveisCarregados().then(() => {
      if (state.phase === "not_found") renderPanel();
    });
  }
  renderPanel();
}

/**
 * Fallback de reconhecimento por nome+empresa (fase "not_found") — pergunta ao
 * background se já existe um contato cadastrado sem LinkedIn com nome e
 * empresa compatíveis (ver background.js: handleFindPossibleDuplicate).
 * Sempre best-effort: uma falha aqui nunca bloqueia o formulário de cadastro
 * (o usuário continua podendo cadastrar normalmente), e o resultado nunca
 * confirma um contato sozinho — só populariza state.possibleMatch(es) para o
 * aviso do painel, a decisão final é sempre do usuário.
 */
async function verificarPossivelDuplicataNomeEmpresa(minhaGeracao, nome, empresa) {
  const resp = await enviarMensagem({
    type: "FIND_POSSIBLE_DUPLICATE_BY_NOME_EMPRESA",
    nome,
    empresa,
  });
  if (minhaGeracao !== requestGeneration || state.phase !== "not_found") return;
  if (!resp.ok) return;
  state.possibleMatch = resp.possibleMatch || null;
  state.possibleMatches = resp.ambiguous && Array.isArray(resp.matches) ? resp.matches : null;
  if (state.possibleMatch || state.possibleMatches) renderPanel();
}

const TENTATIVAS_EXTRACAO = 5;
const INTERVALO_EXTRACAO_MS = 400;

/**
 * A extração inicial roda assim que a consulta termina, mas o LinkedIn é uma
 * SPA — o cabeçalho do perfil pode ainda não ter renderizado nesse instante,
 * mesmo com document_idle já disparado. Tenta de novo algumas vezes (bounded:
 * no máximo 5 × 400ms = 2s), só preenchendo campos que ainda estejam vazios.
 * Nunca sobrescreve um valor que o usuário já editou manualmente
 * (state.extractionEditadoManualmente) nem um valor que a extração já tenha
 * encontrado. Cancela sozinho se o perfil mudar ou a fase não for mais
 * "not_found" (painel fechado, contato cadastrado, etc.).
 */
async function tentarCompletarExtracao(minhaGeracao) {
  for (let tentativa = 0; tentativa < TENTATIVAS_EXTRACAO; tentativa++) {
    await new Promise((resolve) => setTimeout(resolve, INTERVALO_EXTRACAO_MS));
    if (minhaGeracao !== requestGeneration) return;
    if (state.phase !== "not_found" || state.extractionEditadoManualmente) return;
    if (state.extracted && state.extracted.nome) return;

    let dados;
    try {
      dados = extractLinkedinProfileData();
    } catch (err) {
      logDiag("PANEL", "tentarCompletarExtracao: extractLinkedinProfileData() lançou, tentando de novo", err);
      continue;
    }
    if (!dados.nome && !dados.cargo && !dados.empresa) continue;

    if (state.extracted) {
      if (!state.extracted.nome && dados.nome) state.extracted.nome = dados.nome;
      if (!state.extracted.cargo && dados.cargo) {
        state.extracted.cargo = dados.cargo;
        // Só recalcula a sugestão se o cargo só chegou agora (a guarda
        // extractionEditadoManualmente no topo do loop já garante que o
        // usuário ainda não tocou em nada manualmente até aqui).
        state.areaEscolha = sugerirAreaPorCargo(dados.cargo);
      }
      if (!state.extracted.empresa && dados.empresa) state.extracted.empresa = dados.empresa;
    }
    renderPanel();
    return;
  }
}

async function cadastrarContatoAtual() {
  if (state.busy || !state.extracted) return;
  const { nome, cargo, empresa, linkedinUrl } = state.extracted;
  // Defesa extra além do botão desabilitado (atualizarBotaoCadastrar) — nunca
  // cadastra sem nome, mesmo que o clique chegue de outra forma.
  if (!nome || !nome.trim()) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.cadastrando;
  renderPanel();

  const msg = {
    type: "CREATE_CONTACT_IF_NOT_EXISTS",
    nome,
    cargo,
    area: state.areaEscolha,
    linkedinUrl,
    prioridade: state.prioridadeEscolha,
    responsavelId: state.responsavelEscolha,
    proximoFollowup: state.followupEscolha,
    observacoes: state.observacoesNovoContato,
  };
  if (state.empresaEscolha === OPCAO_NOVA_EMPRESA) {
    msg.novaEmpresaNome = empresa;
  } else if (state.empresaEscolha) {
    msg.empresaId = state.empresaEscolha;
  }

  const resp = await enviarMensagem(msg);
  state.busy = false;

  // Perfil mudou enquanto o cadastro estava em andamento — o contato foi
  // criado normalmente no CRM, mas não deve ser exibido como se fosse do
  // perfil que está na tela agora.
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    renderPanel();
    return;
  }

  // Empresa nova pode ter sido criada como parte do cadastro — a lista
  // cacheada fica desatualizada até a próxima vez que o painel carregar
  // empresas do zero; não é grave (raramente se cadastra 2 empresas novas
  // seguidas no mesmo perfil), mas invalida o cache para refletir a próxima vez.
  if (resp.empresaCriada) state.empresasCarregadas = false;

  state.phase = "found";
  state.contact = resp.contact;
  state.message = resp.alreadyExists ? FEEDBACK.jaCadastrado : FEEDBACK.cadastradoSucesso;
  // resp.contact já vem com observações confirmadas (o POST usa o mesmo
  // select com embeds) — nenhum draft local pendente neste ponto.
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.observacoesErro = null;
  renderPanel();
}

async function atualizarStatusContatoAtual(novoStatus) {
  if (state.busy || !state.contact) return;
  if (novoStatus === state.contact.status) return; // no-op, já está nesse status

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  // statusAnterior/dataPrimeiraAbordagemAnterior: o painel já exibe o contato
  // com esses valores — informar aqui elimina o SELECT prévio que o
  // background faria de outro modo (achado de performance desta auditoria).
  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_STATUS",
    id: state.contact.id,
    status: novoStatus,
    statusAnterior: state.contact.status,
    dataPrimeiraAbordagemAnterior: state.contact.data_primeira_abordagem,
    linkedinNormalizado: state.contact.linkedin_normalizado,
  });
  state.busy = false;

  // Perfil mudou enquanto a atualização estava em andamento — o status foi
  // salvo normalmente no CRM, mas o painel já está em outro perfil.
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.statusConfirmado;
  renderPanel();
}

/**
 * Confirma a troca para "Perdido" com o(s) motivo(s) estruturado(s) já
 * selecionados em state.perdaPendente — mesmo gate do MotivoPerdaDialog do
 * CRM (exige 1+ motivo, observação é só complementar). Nunca chamada
 * diretamente pelo clique no botão "Perdido" (ver onPanelBodyClick), que só
 * abre o gate; salvar de fato só acontece aqui.
 */
async function confirmarPerdaContatoAtual() {
  if (state.busy || !state.contact || !state.perdaPendente) return;
  if (state.perdaPendente.motivos.length === 0) return;

  const minhaGeracao = requestGeneration;
  const { motivos, observacao } = state.perdaPendente;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_STATUS",
    id: state.contact.id,
    status: "Perdido",
    statusAnterior: state.contact.status,
    dataPrimeiraAbordagemAnterior: state.contact.data_primeira_abordagem,
    linkedinNormalizado: state.contact.linkedin_normalizado,
    perdaMotivos: motivos,
    motivoPerda: observacao || null,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.perdaPendente = null;
  state.message = FEEDBACK.statusConfirmado;
  renderPanel();
}

async function alterarPrioridadeContatoAtual(novaPrioridade) {
  if (state.busy || !state.contact) return;
  if (novaPrioridade === state.contact.prioridade) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_PRIORIDADE",
    id: state.contact.id,
    prioridade: novaPrioridade,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.prioridadeConfirmada;
  renderPanel();
}

/**
 * Atualiza um ou mais campos "simples" do contato existente (área, empresa,
 * responsável, próximo follow-up manual — Seção 4/5 do pedido) — mesmo
 * padrão de alterarPrioridadeContatoAtual: salva imediato no CRM ao trocar o
 * valor, confirma com o próprio retorno (UPDATE_CONTACT_FIELDS, sem request
 * de confirmação separado no background) e atualiza o painel.
 */
async function atualizarCampoContatoAtual(patchParcial) {
  if (state.busy || !state.contact) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_FIELDS",
    id: state.contact.id,
    ...patchParcial,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.campoConfirmado;
  renderPanel();
}

async function reagendarFollowupContatoAtual() {
  if (state.busy || !state.contact) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  // statusAtual: o próprio painel já exibe esse status — informar aqui
  // elimina o SELECT prévio que o background faria de outro modo (achado de
  // performance desta auditoria).
  const resp = await enviarMensagem({
    type: "REAGENDAR_FOLLOWUP",
    id: state.contact.id,
    statusAtual: state.contact.status,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.followupConfirmado;
  renderPanel();
}

/**
 * Salva observações — só é acionado pelo clique explícito em "Salvar" (nunca
 * automaticamente a cada tecla). Em caso de erro, NUNCA troca state.phase
 * para "error" (isso substituiria o painel inteiro e perderia o texto
 * digitado) — mostra o erro inline, mantendo o textarea com o conteúdo do
 * usuário intacto (state.observacoesEditadas nunca é limpo no caminho de erro).
 */
async function salvarObservacoesContatoAtual() {
  if (state.busy || !state.contact) return;
  const valor =
    state.observacoesEditadas !== null
      ? state.observacoesEditadas
      : state.contact.observacoes || "";

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.observacoesEstado = "salvando";
  state.observacoesErro = null;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_OBSERVACOES",
    id: state.contact.id,
    observacoes: valor,
  });
  state.busy = false;

  // Perfil mudou enquanto salvava — não aplica a resposta ao perfil errado
  // (o valor já foi salvo no CRM normalmente, só não é refletido aqui).
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    state.observacoesEstado = "erro";
    state.observacoesErro = mensagemDeErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.contact = resp.contact;
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.message = FEEDBACK.observacoesSalvas;
  renderPanel();
}

// ---------------------------------------------------------------------------
// Detecção de perfil + navegação SPA do LinkedIn (sem reload completo)
// ---------------------------------------------------------------------------
function resetarEstadoParaNovoPerfil() {
  requestGeneration++;
  state.phase = "idle";
  state.message = "";
  state.errorDetail = null;
  state.extracted = null;
  state.contact = null;
  state.empresaEscolha = "";
  state.prioridadeEscolha = "Média";
  state.perdaPendente = null;
  // Nunca deixar dados de um perfil vazarem para o próximo (Seção 13 do
  // pedido — rascunho isolado por perfil): área/responsável/follow-up
  // escolhidos no formulário de cadastro do perfil ANTERIOR nunca podem
  // aparecer pré-selecionados no perfil novo.
  state.areaEscolha = "";
  state.responsavelEscolha = "";
  state.followupEscolha = "";
  // Nunca deixar a observação de um contato vazar para o próximo perfil.
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.observacoesErro = null;
  state.observacoesNovoContato = "";
  state.duplicateContacts = [];
  state.possibleMatch = null;
  state.possibleMatches = null;
  state.extractionEditadoManualmente = false;
}

function atualizarVisibilidadeBotao(ehPerfilValido) {
  const root = garantirWidget();
  root.style.display = ehPerfilValido ? "" : "none";
  if (!ehPerfilValido) setPanelOpen(false);
}

function onLocationChange() {
  // Chamado no carregamento inicial, a cada 800ms (iniciarObservacaoSpa) e em
  // popstate — nunca deixa uma exceção aqui derrubar a extensão silenciosamente
  // (ela continuaria "rodando" mas nunca mais atualizaria nada, sem nenhum sinal).
  try {
    const normalizado = normalizeLinkedinUrl(location.href);
    const mudouUrl = normalizado !== state.currentUrl;
    state.currentUrl = normalizado;
    logDiag("BOOT", "onLocationChange", { url: location.href, normalizado, mudouUrl });

    atualizarVisibilidadeBotao(Boolean(normalizado));
    if (!normalizado) return;

    if (mudouUrl) {
      resetarEstadoParaNovoPerfil();
      renderPanel();
      // Se o painel já estava aberto ao navegar para outro perfil, consulta de novo.
      if (state.panelOpen) consultarContatoAtual();
    }
  } catch (err) {
    montarPainelDeErroFatal(err);
  }
}

function iniciarObservacaoSpa() {
  let ultimaUrl = location.href;
  setInterval(() => {
    if (location.href !== ultimaUrl) {
      ultimaUrl = location.href;
      onLocationChange();
    }
  }, 800);
}

function iniciar() {
  garantirWidget();
  onLocationChange();
  restaurarPanelOpen();
  iniciarObservacaoSpa();
  // Detecção instantânea de navegação por back/forward do navegador — o
  // polling de 800ms acima continua como rede de segurança para a navegação
  // via clique em links (LinkedIn usa pushState, que não dispara popstate).
  // Não faz sentido reescrever history.pushState/replaceState do próprio
  // LinkedIn aqui — arriscado e desnecessário, o polling já cobre esse caso.
  window.addEventListener("popstate", onLocationChange);
}

/**
 * Ponto de entrada real do arquivo — nunca chama iniciar() diretamente sem
 * try/catch. REGRA OBRIGATÓRIA desta auditoria: uma exceção não tratada em
 * qualquer parte da inicialização (garantirWidget, onLocationChange,
 * iniciarObservacaoSpa) não pode resultar em "a extensão simplesmente não
 * aparece, sem nenhum sinal" — sempre um log no console e, se possível, um
 * aviso mínimo na própria página.
 */
/** true só quando o widget existe no documento E está de fato conectado à
 * árvore (isConnected) — nunca confunde "widgetRoot está preenchido em
 * memória" com "está de verdade visível no DOM" (mesma distinção do fix de
 * garantirWidget, ver acima). */
function estaWidgetMontado() {
  const host = document.getElementById("mineops-crm-widget");
  return Boolean(host && host.isConnected);
}

// ---------------------------------------------------------------------------
// Mensagens RECEBIDAS do background (direção contrária de enviarMensagem) —
// o service worker usa isto para confirmar que o content script está ativo
// antes de decidir se precisa reinjetar (EC_CRM_PING) e para abrir o painel
// a partir do clique no ícone da extensão (EC_CRM_OPEN_PANEL). Nunca expõe
// nada sensível na resposta.
// ---------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string") return undefined;

  if (msg.type === "EC_CRM_PING") {
    const resposta = {
      ok: true,
      version: (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || null,
      widgetMounted: estaWidgetMontado(),
    };
    logDiag("BACKGROUND", "PING recebido do background", resposta);
    sendResponse(resposta);
    return undefined;
  }

  if (msg.type === "EC_CRM_OPEN_PANEL") {
    logDiag("PANEL", "EC_CRM_OPEN_PANEL recebido (clique no ícone da extensão)");
    garantirWidget();
    setPanelOpen(true);
    garantirEmpresasCarregadas();
    garantirCrmAppUrlCarregada();
    if (state.phase === "idle") consultarContatoAtual();
    sendResponse({ ok: true });
    return undefined;
  }

  return undefined;
});

function iniciarComDiagnostico() {
  logDiag("BOOT", "iniciar(): chamando");
  try {
    iniciar();
    logDiag("BOOT", "iniciar(): concluído sem erro");
  } catch (err) {
    montarPainelDeErroFatal(err);
  }
}

if (document.readyState === "loading") {
  logDiag("BOOT", "document.readyState = loading — aguardando DOMContentLoaded");
  document.addEventListener("DOMContentLoaded", iniciarComDiagnostico);
} else {
  logDiag("BOOT", "document.readyState =", document.readyState, "— iniciando imediatamente");
  iniciarComDiagnostico();
}
