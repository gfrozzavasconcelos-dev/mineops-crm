// ---------------------------------------------------------------------------
// background.js — service worker (MV3). Orquestra a fila de empresas.
//
// TODO o estado da fila vive em chrome.storage.local, nunca em variável de
// módulo. Isso é obrigatório no MV3: o service worker é encerrado quando fica
// inativo, e as versões antigas guardavam `filaTabId`/`timeoutHandle`/
// `aguardandoColeta` em memória — quando o worker morria esperando uma aba
// carregar, a fila parava em SILÊNCIO com a UI dizendo "em andamento".
//
// Dois bugs de concorrência das versões antigas, corrigidos aqui:
//
//  1. RACE CONDITION da v3: `TIMEOUT_EMPRESA = 90s` era MENOR que o tempo real
//     de extração (com 200 cliques a ~1,6s cada, passa de 5 min). O timeout
//     avançava o índice e, depois, a extração ainda em curso avançava de novo →
//     empresa pulada, falha falsa e duas empresas processadas na mesma aba.
//     Correção: cada passo tem um `passoId` único; avançar só é permitido se o
//     `passoId` do estado ainda for o vigente (avanço idempotente). E o prazo
//     agora é DERIVADO da configuração de ritmo, não uma constante fixa.
//
//  2. DEADLOCK da eexxx: `registrarFalha()` chamava `avancar()` antes de zerar
//     a flag `aguardandoColeta`, e o guard no topo de `processarAtual()` fazia a
//     chamada retornar de imediato — a fila travava na primeira falha, com
//     `isRunning` preso em true. Correção: não existe flag de "aguardando" em
//     memória; o avanço é uma transição de estado explícita em storage.
// ---------------------------------------------------------------------------
// regra-crm.js é o ESPELHO GERADO da régua de classificação do CRM
// (área/senioridade/prioridade). Não editar à mão: rodar
// `npm run sync:extension-simul8`. A equivalência com o CRM é provada em
// src/lib/crm/simul8ScrSync.test.ts.
//
// SEM FILTRO COMERCIAL (removido em 2026-08-11 — decisão explícita do
// usuário): a extensão não decide mais se um lead é "bom" para o SIMUL8.
// `simul8-filtro.js`/`semantica.js` (veredito Incluído/Revisar/Excluído +
// expansão semântica dos termos) foram DELETADOS — motor de classificação
// morto sem outro uso, nunca mantido "por precaução". `regra-crm.js`
// continua: não é filtro, só enriquece o registro com área/senioridade
// (mesma régua do CRM), nunca decide se o contato entra ou sai do CSV.
importScripts("scraper-core.js", "regra-crm.js");

const CHAVE_ESTADO = "scr_estado_fila";
const CHAVE_CONFIG = "scr_config";
/**
 * Prazo do passo em chave SEPARADA do estado da fila.
 *
 * CAUSA RAIZ de um bug real (empresa seguinte não raspava todas as keywords):
 * `renovarMarcaDeVida()` dispara a cada ~5s DURANTE a coleta. Quando o prazo
 * vivia dentro do estado, ela lia o estado inteiro, mudava o prazo e gravava o
 * objeto inteiro de volta. Se essa leitura acontecesse antes de `concluirPasso()`
 * gravar o avanço, a gravação seguinte REVERTIA `keywordIndice`, `indice` e até
 * os leads já coletados — lost update clássico, e sem erro nenhum na tela.
 *
 * Com o prazo isolado, o único escritor do estado da fila é o fluxo do passo.
 */
const CHAVE_PRAZO = "scr_prazo_passo";
const ALARME_HEARTBEAT = "scr_heartbeat";

const CONFIG_PADRAO = {
  // Ritmo agressivo por decisão explícita do usuário (priorizar volume).
  // Configurável de propósito: nas versões antigas estes valores eram
  // hardcoded no content script, o que é dívida técnica, não decisão.
  // Cadencia de rolagem/clique. Reduzida a pedido: o gargalo percebido era a
  // espera entre rolar e clicar. Continua configuravel no painel.
  esperaRolagem: 350,
  esperaClique: 500,
  // Limite de SEGURANÇA (anti-loop), não condição normal de parada: a coleta
  // termina quando prova que a lista acabou (sem botão "Exibir mais" em várias
  // checagens + contagem parada). Alto de propósito para não cortar empresa
  // grande — quando é atingido, a UI avisa que a coleta ficou incompleta.
  maxCliques: 1500,
  esperaKeyword: 1200,
  // Espera antes de comecar a rolar/clicar. ZERO por decisao explicita do
  // usuario: ao carregar, nao esperar elemento nenhum — rolar e forcar "Exibir
  // mais resultados" de imediato. Seguro por duas travas no coletor: "lista
  // esgotada" nunca e aceita antes de ver >=1 perfil, e o filtro de keyword
  // espera o campo de busca aparecer. Configuravel se algum dia precisar.
  esperaInicial: 0,
  pausaEntreEmpresas: 0,
  // Texto livre, múltiplas keywords separadas por vírgula/;/linha. Vazio =
  // raspa todos os funcionários.
  keyword: "",
  // Aba em segundo plano sofre throttling de timers no Chrome (setTimeout
  // mínimo ~1s), o que faz a rolagem de renderização render menos e a coleta
  // vir incompleta. `true` mantém a aba ativa — mais intrusivo, mas com dado
  // correto. A v3 usava active:false e sub-coletava em silêncio.
  abaAtiva: true,
  // Recarga extra antes de coletar. DESLIGADA: virou desnecessária quando a
  // keyword passou a ir na URL (`?keywords=`). Cada passo navega para uma URL
  // diferente, então já é navegação real e sem filtro herdado — e ligada ela
  // custa uma carga de página inteira por keyword, que era parte do atraso.
  recarregarAntes: false,
};

// Chaves de config LEGADAS do filtro comercial removido em 2026-08-11
// (`termosInclusao`, `termosExclusao`, `modoExportacao`) — não fazem mais
// parte de CONFIG_PADRAO nem são lidas por nenhum código. Um storage antigo
// que ainda as tenha gravadas simplesmente é ignorado (spread de
// CONFIG_PADRAO por cima em `lerConfig()`, mais abaixo, nunca as reintroduz).

const ESTADO_VAZIO = {
  rodando: false,
  execucaoId: 0,
  passoId: 0,
  empresas: [],
  keywords: [""],
  indice: 0,
  // Passo = empresa x keyword. `keywordIndice` anda dentro da empresa; quando
  // fecha o ciclo, `indice` avanca para a proxima empresa.
  keywordIndice: 0,
  keywordAtual: null,
  // Acumulador da empresa em andamento entre as keywords dela. O CSV so fecha
  // quando a ultima keyword termina.
  empresaEmAndamento: null,
  tabId: null,
  janelaId: null,
  leads: [],
  // Resultado FECHADO de cada empresa, na ordem em que terminaram. Guarda só os
  // leads; o CSV e o texto são gerados on-demand para não duplicar o conteúdo
  // em storage (o que deixaria o painel pesado com 40 empresas).
  porEmpresa: [],
  descartes: [],
  falhas: [],
  log: [],
  iniciadoEm: null,
  finalizadoEm: null,
  empresaAtual: null,
  fase: null,
};

async function lerEstado() {
  const guardado = await chrome.storage.local.get(CHAVE_ESTADO);
  return { ...ESTADO_VAZIO, ...(guardado[CHAVE_ESTADO] || {}) };
}

async function salvarEstado(estado) {
  await chrome.storage.local.set({ [CHAVE_ESTADO]: estado });
}

async function lerConfig() {
  const guardado = await chrome.storage.local.get(CHAVE_CONFIG);
  return { ...CONFIG_PADRAO, ...(guardado[CHAVE_CONFIG] || {}) };
}

/**
 * Espera o RESULTADO da coleta como mensagem própria, não como resposta da
 * mensagem que a iniciou.
 *
 * CAUSA RAIZ de "message channel closed before a response was received", que
 * fazia TODO passo falhar com EXCECAO: uma coleta dura minutos, e manter a
 * resposta de `SCR_COLETAR` pendente esse tempo é frágil — se o documento for
 * substituído (navegação, redirect para login, troca de rota da SPA), o content
 * script morre, o canal fecha e a coleta some sem resultado.
 *
 * Agora `SCR_COLETAR` responde na hora ("iniciado") e o coletor manda
 * `SCR_RESULTADO_COLETA` quando termina. Este mapa liga o token do passo à
 * promessa que o fluxo do passo está aguardando.
 *
 * Se o service worker morrer no meio, o mapa se perde — e é exatamente para
 * isso que existe o heartbeat: o prazo vence e o passo é retomado.
 */
const aguardandoResultado = new Map();

function esperarResultadoColeta(token) {
  return new Promise((resolve) => {
    aguardandoResultado.set(token, resolve);
  });
}

function entregarResultadoColeta(token, resultado) {
  const resolver = aguardandoResultado.get(token);
  if (!resolver) return false;
  aguardandoResultado.delete(token);
  resolver(resultado);
  return true;
}

/** Prazo do passo — chave própria, nunca dentro do estado (ver CHAVE_PRAZO). */
async function escreverPrazo(quandoMs) {
  await chrome.storage.local.set({ [CHAVE_PRAZO]: quandoMs });
}

async function lerPrazo() {
  const g = await chrome.storage.local.get(CHAVE_PRAZO);
  const v = Number(g[CHAVE_PRAZO]);
  return Number.isFinite(v) && v > 0 ? v : null;
}

async function limparPrazo() {
  await chrome.storage.local.remove(CHAVE_PRAZO);
}

function registrarLog(estado, mensagem) {
  const linha = `${new Date().toISOString().slice(11, 19)} ${mensagem}`;
  estado.log = [...(estado.log || []), linha].slice(-200);
}

function notificarUI(evento) {
  // Best-effort: o popup pode estar fechado. A fila nunca depende disso.
  chrome.runtime.sendMessage({ type: "SCR_FILA_EVENTO", ...evento }).catch(() => {});
}

// ---------------------------------------------------------------------------
// PONTE PARA O WORKER LOCAL (Chrome Native Messaging) — fonte única do
// protocolo: "linkedin-worker/src/protocol.ts". Espelhado à mão aqui (mesma
// convenção já usada para identidade/status/área vindas de src/lib/crm — a
// extensão é script clássico sem bundler, não pode importar TS) — a
// paridade dos literais é travada por
// "linkedin-worker/src/protocol.test.ts" (lê este arquivo e confere que
// todo tipo existe aqui também).
//
// Princípio de segurança: NUNCA confia cegamente numa mensagem vinda do
// worker — toda mensagem recebida é validada estruturalmente antes de
// atualizar qualquer estado ou ser repassada ao popup.
// ---------------------------------------------------------------------------
const WORKER_PROTOCOL_VERSION = 1;
const WORKER_NATIVE_HOST_NAME = "com.ecprojetos.mineops_linkedin_worker";

const WORKER_COMANDOS = {
  PING: "WORKER_PING",
  GET_STATUS: "WORKER_GET_STATUS",
  START_JOB: "WORKER_START_JOB",
  STOP_JOB: "WORKER_STOP_JOB",
  CANCEL_JOB: "WORKER_CANCEL_JOB",
  OPEN_LOGIN: "WORKER_OPEN_LOGIN",
};
const WORKER_EVENTOS = {
  PONG: "WORKER_PONG",
  STATUS: "WORKER_STATUS",
  JOB_STARTED: "WORKER_JOB_STARTED",
  JOB_PROGRESS: "WORKER_JOB_PROGRESS",
  JOB_RESULT: "WORKER_JOB_RESULT",
  JOB_DONE: "WORKER_JOB_DONE",
  JOB_FAILED: "WORKER_JOB_FAILED",
  JOB_CANCELLED: "WORKER_JOB_CANCELLED",
  LOGIN_REQUIRED: "WORKER_LOGIN_REQUIRED",
  LOGIN_OPENED: "WORKER_LOGIN_OPENED",
  ERROR: "WORKER_ERROR",
};
const WORKER_TIPOS_EVENTO_VALIDOS = new Set(Object.values(WORKER_EVENTOS));
const WORKER_TIMEOUT_MS = 15_000;

let workerPorta = null;
let workerPortaIndisponivel = false; // true depois do 1º onDisconnect sem nunca ter respondido a um PING
const workerPendentes = new Map(); // id -> {resolve, reject, timeoutId}
let workerContadorId = 0;

/** true enquanto o worker estiver processando um job — usado para nunca
 * deixar o modo legado e o worker rodarem ao mesmo tempo. */
let workerJobEmAndamento = false;

function workerProximoId() {
  workerContadorId += 1;
  return `scr-${Date.now()}-${workerContadorId}`;
}

function workerRejeitarTodosPendentes(motivo) {
  for (const [, pendente] of workerPendentes) {
    clearTimeout(pendente.timeoutId);
    pendente.reject(new Error(motivo));
  }
  workerPendentes.clear();
}

/** Mensagem crua vinda do worker — NUNCA aplicada sem passar por aqui
 * primeiro (estrutura mínima: v/id/type presentes e type conhecido). */
function workerValidarMensagem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (typeof raw.type !== "string" || !WORKER_TIPOS_EVENTO_VALIDOS.has(raw.type)) return null;
  if (typeof raw.id !== "string" || typeof raw.v !== "number") return null;
  if (raw.v !== WORKER_PROTOCOL_VERSION) return null;
  return raw;
}

function workerObterPorta() {
  if (workerPorta) return workerPorta;
  try {
    workerPorta = chrome.runtime.connectNative(WORKER_NATIVE_HOST_NAME);
  } catch {
    workerPortaIndisponivel = true;
    return null;
  }
  workerPorta.onMessage.addListener((raw) => {
    const msg = workerValidarMensagem(raw);
    if (!msg) return; // mensagem malformada — descartada, nunca aplicada

    if (msg.type === WORKER_EVENTOS.JOB_STARTED) workerJobEmAndamento = true;
    if (
      msg.type === WORKER_EVENTOS.JOB_DONE ||
      msg.type === WORKER_EVENTOS.JOB_FAILED ||
      msg.type === WORKER_EVENTOS.JOB_CANCELLED
    ) {
      workerJobEmAndamento = false;
    }

    const pendente = workerPendentes.get(msg.id);
    if (pendente) {
      clearTimeout(pendente.timeoutId);
      workerPendentes.delete(msg.id);
      pendente.resolve(msg);
    }
    // Sempre repassa ao popup também (eventos assíncronos de progresso não
    // têm uma promessa pendente correspondente — só notificação).
    notificarUI({ evento: "worker", tipo: msg.type, payload: msg.payload });
  });
  workerPorta.onDisconnect.addListener(() => {
    // chrome.runtime.lastError presente aqui = host nativo não instalado/não
    // registrado — não é um erro de programação, é "worker indisponível".
    workerPortaIndisponivel = true;
    workerPorta = null;
    workerRejeitarTodosPendentes("Worker local desconectado (não instalado ou não registrado).");
  });
  return workerPorta;
}

/** Envia um comando ao worker e espera a resposta correspondente (mesmo
 * `id`) — nunca fica pendente para sempre: timeout explícito. */
function workerEnviarComando(type, payload) {
  return new Promise((resolve, reject) => {
    const porta = workerObterPorta();
    if (!porta) {
      reject(new Error("Worker local indisponível."));
      return;
    }
    const id = workerProximoId();
    const timeoutId = setTimeout(() => {
      workerPendentes.delete(id);
      reject(new Error("Worker local não respondeu a tempo."));
    }, WORKER_TIMEOUT_MS);
    workerPendentes.set(id, { resolve, reject, timeoutId });
    try {
      porta.postMessage({ v: WORKER_PROTOCOL_VERSION, id, type, payload });
    } catch (err) {
      clearTimeout(timeoutId);
      workerPendentes.delete(id);
      reject(err);
    }
  });
}

/** Ping leve só para saber se o Native Messaging Host está instalado e
 * respondendo — nunca lança, sempre devolve um booleano. */
async function workerEstaDisponivel() {
  try {
    const resp = await workerEnviarComando(WORKER_COMANDOS.PING, {});
    return resp.type === WORKER_EVENTOS.PONG;
  } catch {
    return false;
  }
}

/**
 * Prazo máximo de um passo, DERIVADO do ritmo configurado — nunca uma constante
 * fixa (causa raiz do bug 1 do cabeçalho). Pior caso teórico da coleta, mais
 * folga para carregamento de aba e renderização.
 */
/**
 * Limite de TRAVAMENTO (não de duração). A coleta pode levar o tempo que
 * precisar — ela termina por PROVA de fim de lista (sem botão "Exibir mais" em
 * várias checagens seguidas + contagem parada), nunca por relógio.
 *
 * Este valor só responde a "faz quanto tempo que não chega NENHUM sinal de
 * progresso?". Enquanto o coletor estiver clicando/rolando, ele manda progresso
 * e o prazo é renovado, então nunca vence numa coleta viva. Ele existe para o
 * caso de aba travada, worker reiniciado ou página que morreu — sem isso a fila
 * ficaria parada para sempre.
 *
 * Derivado do ritmo configurado, com piso generoso: uma checagem de fim de lista
 * dorme 1200ms e a rolagem de renderização leva ~30×90ms, então o intervalo
 * natural entre dois sinais é de poucos segundos.
 */
function calcularLimiteStallMs(config) {
  const porCiclo =
    (config.esperaRolagem || 0) + (config.esperaClique || 0) + (config.esperaKeyword || 0) + 200;
  // 10 ciclos sem um único sinal já é travamento, não lentidão.
  return Math.min(Math.max(porCiclo * 10, 120000), 15 * 60 * 1000);
}

/**
 * Renova o prazo do passo atual (marca de vida). Chamado a cada sinal de
 * progresso do coletor.
 *
 * Escrita ESTRANGULADA: o coletor manda progresso a cada clique, e gravar em
 * chrome.storage a cada um seria I/O demais numa coleta de centenas de cliques.
 * Um registro em memória basta para o estrangulamento — se o worker morrer, o
 * prazo já gravado continua valendo e o heartbeat resolve.
 */
let ultimaRenovacaoEm = 0;
async function renovarMarcaDeVida() {
  const agora = Date.now();
  if (agora - ultimaRenovacaoEm < 5000) return;
  ultimaRenovacaoEm = agora;
  const estado = await lerEstado();
  if (!estado.rodando) return;
  const config = await lerConfig();
  // Grava SÓ o prazo, em chave separada. Ver CHAVE_PRAZO.
  await escreverPrazo(agora + calcularLimiteStallMs(config));
}

/**
 * Fecha a empresa: registra na lista de entregas e baixa o CSV dela.
 *
 * Chamado quando a ÚLTIMA keyword da empresa termina — tanto no caminho de
 * sucesso quanto no de falha. Se a última keyword falhar, a empresa ainda tem de
 * entregar o que as keywords anteriores coletaram; sem isso o trabalho já feito
 * ficaria preso no acumulador e nenhum CSV sairia.
 */
async function fecharEmpresa(empresaNomeSlug, url) {
  const est = await lerEstado();
  const acc = est.empresaEmAndamento;
  const brutos = acc && acc.url === url ? acc.leads : [];
  const quando = new Date().toISOString();
  // Nome de exibição vem do acumulador (lido da página, com acento e caixa
  // corretos); o do slug é só o fallback. O NOME DO ARQUIVO continua saindo do
  // slug, que é estável e seguro para sistema de arquivos.
  const empresaNome = (acc && acc.url === url && acc.empresa) || empresaNomeSlug;

  // SEM FILTRO COMERCIAL (removido em 2026-08-11) — TODO contato raspado com
  // sucesso vai para o CSV. Only enriquecimento (área/senioridade pela MESMA
  // régua do CRM, `regra-crm.js`) acontece aqui, depois de TODAS as keywords
  // da empresa estarem compiladas e deduplicadas — nunca decisão de quem
  // entra ou sai do arquivo.
  const leads = crmEnriquecerLote(brutos).sort((a, b) =>
    String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR"),
  );

  if (brutos.length) {
    registrarLog(est, `  ${leads.length} contato(s) raspado(s) — todos vão para o CSV`);
  }

  if (leads.length) {
    est.porEmpresa = [
      ...(est.porEmpresa || []),
      {
        empresa: empresaNome,
        url,
        quando,
        total: leads.length,
        keywords: (acc && acc.keywords) || [],
        leads,
      },
    ];
    const dl = await baixarCsvDaEmpresa(empresaNome, leads, quando);
    registrarLog(
      est,
      dl.ok
        ? `  ✔ "${empresaNome}" concluída — CSV baixado (${leads.length} contatos, todas as keywords)`
        : `  "${empresaNome}" concluída, mas o CSV NÃO baixou (${dl.motivo}) — use o botão no painel`,
    );
  } else {
    registrarLog(est, `  "${empresaNome}" concluída sem nenhum contato — nenhum CSV gerado`);
  }
  est.empresaEmAndamento = null;
  await salvarEstado(est);
}

/** Nome de arquivo seguro para o CSV de uma empresa. */
function nomeArquivoEmpresa(empresa, quando) {
  const slug =
    scrNormalizar(empresa || "empresa")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "empresa";
  const data = String(quando || "").slice(0, 10) || "sem-data";
  return `ec_leads_${slug}_${data}.csv`;
}

/**
 * Baixa o CSV de UMA empresa assim que ela termina, sem depender do popup.
 *
 * É isto que permite deixar 40 empresas rodando e voltar depois: o download
 * acontece no service worker, então fechar o painel (ou clicar fora dele) não
 * perde nada. O popup continua podendo rebaixar qualquer empresa da lista.
 *
 * Usa data URL em vez de Blob/URL.createObjectURL de propósito: `URL` de blob
 * não existe no service worker do MV3.
 */
async function baixarCsvDaEmpresa(empresa, leads, quando) {
  if (!leads || !leads.length) return { ok: false, motivo: "SEM_LEADS" };
  try {
    const csv = scrGerarCsvLeads(leads);
    const url = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);
    const id = await chrome.downloads.download({
      url,
      filename: nomeArquivoEmpresa(empresa, quando),
      saveAs: false,
      conflictAction: "uniquify",
    });
    return { ok: true, downloadId: id };
  } catch (err) {
    return { ok: false, motivo: String((err && err.message) || err) };
  }
}

async function garantirAlarme() {
  await chrome.alarms.create(ALARME_HEARTBEAT, { periodInMinutes: 0.5 });
}

async function limparAlarme() {
  await chrome.alarms.clear(ALARME_HEARTBEAT);
}

// ---------------------------------------------------------------------------
// Ciclo de vida da fila
// ---------------------------------------------------------------------------

async function iniciarFila(msg) {
  // Nunca dois motores rodando ao mesmo tempo (Seção 10 do pedido) — se o
  // worker local está processando um job, o modo legado espera.
  if (workerJobEmAndamento) {
    return {
      ok: false,
      code: "WORKER_EM_ANDAMENTO",
      message: "O worker local já está processando um job. Cancele-o (ou espere terminar) antes de usar o modo legado.",
    };
  }
  const config = { ...(await lerConfig()), ...(msg.config || {}) };
  await chrome.storage.local.set({ [CHAVE_CONFIG]: config });

  const urls = [];
  const invalidas = [];
  for (const bruta of msg.empresas || []) {
    const normalizada = scrUrlPessoasDaEmpresa(bruta);
    if (normalizada) urls.push(normalizada);
    else if (scrLimpar(bruta)) invalidas.push(scrLimpar(bruta));
  }
  // Deduplica a lista de entrada: colar a mesma empresa duas vezes é comum e
  // antes gerava trabalho duplicado.
  const unicas = [...new Set(urls)];

  if (!unicas.length) {
    return {
      ok: false,
      code: "SEM_EMPRESAS_VALIDAS",
      message: "Nenhuma URL de empresa válida. Use links como linkedin.com/company/<empresa>.",
      invalidas,
    };
  }

  // Keywords: texto livre, múltiplas, na ORDEM digitada. Lista vazia vira [""]
  // = uma passada sem filtro (todos os funcionários).
  const keywords = scrParsearKeywords(config.keyword);

  const anterior = await lerEstado();
  const estado = {
    ...ESTADO_VAZIO,
    rodando: true,
    execucaoId: (anterior.execucaoId || 0) + 1,
    passoId: 0,
    empresas: unicas,
    keywords,
    indice: 0,
    iniciadoEm: new Date().toISOString(),
    // Permite continuar somando ao que já foi coletado antes.
    leads: msg.acumular ? anterior.leads || [] : [],
    descartes: msg.acumular ? anterior.descartes || [] : [],
    falhas: msg.acumular ? anterior.falhas || [] : [],
    log: [],
  };
  const rotuloKeywords = keywords.filter(Boolean).length
    ? keywords.filter(Boolean).join(" → ")
    : "sem filtro (todos os funcionários)";
  registrarLog(
    estado,
    `fila iniciada: ${unicas.length} empresa(s) × ${keywords.length} keyword(s) = ${unicas.length * keywords.length} raspagem(ns)`,
  );
  registrarLog(estado, `keywords: ${rotuloKeywords}`);
  for (const i of invalidas) registrarLog(estado, `URL ignorada (inválida): ${i}`);
  await salvarEstado(estado);
  await garantirAlarme();

  processarPasso().catch((err) => console.error("[SCR] processarPasso", err));
  return { ok: true, total: unicas.length, invalidas };
}

async function pararFila() {
  const estado = await lerEstado();
  estado.rodando = false;
  estado.finalizadoEm = new Date().toISOString();
  estado.fase = "interrompido";
  registrarLog(estado, "interrompido pelo usuário");
  await salvarEstado(estado);
  await limparAlarme();
  await limparPrazo();
  // Kill switch real — a eexxx só marcava isRunning=false e a coleta seguia.
  if (estado.tabId != null) {
    chrome.tabs.sendMessage(estado.tabId, { type: "SCR_PARAR" }).catch(() => {});
  }
  notificarUI({ evento: "parado" });
  return { ok: true };
}

/**
 * Espera só o suficiente para o coletor RESPONDER, não a página inteira.
 *
 * Substitui a espera por `status === "complete"`. Numa SPA pesada como o
 * LinkedIn, "complete" chega muito depois de o DOM já estar utilizável — e eram
 * DUAS esperas dessas por passo (uma antes da recarga, outra depois), o que
 * dominava o atraso do início. Aqui a condição é a única que realmente importa:
 * o content script está vivo e atende? Se sim, pode começar a rolar.
 *
 * Injeta em paralelo às tentativas: se o script declarativo ainda não entrou,
 * a injeção programática resolve, e o PING seguinte já passa.
 */
async function aguardarColetorPronto(tabId, urlEsperada, keywordEsperada, timeoutMs = 60000) {
  const limite = Date.now() + timeoutMs;
  let ultimoErro = null;
  let ultimaUrlVista = null;
  while (Date.now() < limite) {
    try {
      const resp = await chrome.tabs.sendMessage(tabId, { type: "SCR_PING" });
      if (resp && resp.ok) {
        // NÃO basta "alguém respondeu". `chrome.tabs.update()` é assíncrono: até a
        // navegação commitar, quem atende o PING é o documento ANTIGO, que está
        // condenado. Aceitar essa resposta era a CAUSA RAIZ de três sintomas:
        //   - SCR_COLETAR ia para a página velha, que morria no meio -> o
        //     resultado nunca chegava e o passo travava até o prazo vencer;
        //   - na empresa seguinte, o coletor da página anterior recusava com
        //     PAGINA_MUDOU (e nada era atribuído à empresa errada, ao menos);
        //   - a empresa em andamento nunca fechava, então o CSV dela não saía.
        // A resposta só serve se vier do documento CERTO: mesma empresa e mesma
        // keyword deste passo.
        const href = resp.url || "";
        ultimaUrlVista = href;
        const mesmaEmpresa = scrMesmaEmpresa(urlEsperada, href);
        const mesmaKeyword = scrUrlTemKeyword(href, keywordEsperada || "");
        if (mesmaEmpresa && mesmaKeyword) return { ok: true };
        // Documento antigo ainda no ar — segue esperando o novo commitar.
      }
    } catch (err) {
      ultimoErro = String((err && err.message) || err);
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ["scraper-core.js", "regra-crm.js", "content.js"],
        });
      } catch {
        /* documento ainda não aceita injeção — tenta de novo no próximo ciclo */
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  if (ultimaUrlVista) {
    return {
      ok: false,
      motivo: "PAGINA_NAO_NAVEGOU",
      detalhe: `A aba não chegou na página esperada. Última vista: ${ultimaUrlVista}`,
    };
  }
  return { ok: false, motivo: "COLETOR_NAO_RESPONDEU", detalhe: ultimoErro };
}

/**
 * Avanço IDEMPOTENTE. Só avança se o `passoId` recebido ainda for o vigente —
 * é isso que impede o timeout e a conclusão tardia de avançarem os dois
 * (bug 1 do cabeçalho).
 */
async function concluirPasso(passoIdEsperado, aplicar) {
  const estado = await lerEstado();
  if (!estado.rodando) return { ignorado: true, motivo: "fila parada" };
  if (estado.passoId !== passoIdEsperado) {
    return { ignorado: true, motivo: `passo obsoleto (${passoIdEsperado} != ${estado.passoId})` };
  }
  aplicar(estado);

  // AVANÇO EM DOIS NÍVEIS: keyword dentro da empresa.
  //
  // Cada passo é UMA empresa × UMA keyword, com recarga da página entre eles.
  // Isso existe porque o campo de busca de funcionários do LinkedIn ACUMULA o
  // filtro: aplicar "coordenador" depois de "gerente" na mesma página pesquisava
  // os dois juntos, e o resultado da 2ª keyword vinha contaminado pela 1ª. Só
  // uma página limpa garante keyword isolada.
  const keywords = (estado.keywords || [""]).length ? estado.keywords : [""];
  estado.keywordIndice = (estado.keywordIndice || 0) + 1;
  let empresaFechou = false;
  if (estado.keywordIndice >= keywords.length) {
    estado.keywordIndice = 0;
    estado.indice += 1;
    empresaFechou = true;
  }

  estado.passoId += 1;
  await salvarEstado(estado);
  await limparPrazo();
  return { ignorado: false, estado, empresaFechou };
}

async function processarPasso() {
  const config = await lerConfig();
  const estado = await lerEstado();
  if (!estado.rodando) return;

  if (estado.indice >= estado.empresas.length) {
    estado.rodando = false;
    estado.finalizadoEm = new Date().toISOString();
    estado.fase = "concluido";
    estado.empresaAtual = null;
    registrarLog(estado, `fila concluída: ${(estado.leads || []).length} lead(s) únicos`);
    await salvarEstado(estado);
    await limparAlarme();
    await limparPrazo();
    if (estado.janelaId != null) chrome.windows.remove(estado.janelaId).catch(() => {});
    else if (estado.tabId != null) chrome.tabs.remove(estado.tabId).catch(() => {});
    notificarUI({ evento: "concluido" });
    return;
  }

  const passoId = estado.passoId;
  const url = estado.empresas[estado.indice];
  const empresaNome = scrNomeEmpresaDaUrl(url) || url;
  const keywords = (estado.keywords || [""]).length ? estado.keywords : [""];
  const kwIndice = estado.keywordIndice || 0;
  const keywordAtual = keywords[kwIndice] ?? "";
  const limiteStall = calcularLimiteStallMs(config);

  estado.empresaAtual = empresaNome;
  estado.keywordAtual = keywordAtual;
  estado.fase = "abrindo";
  const rotuloKw = keywordAtual ? `"${keywordAtual}"` : "sem filtro";
  registrarLog(
    estado,
    `[${estado.indice + 1}/${estado.empresas.length}] ${empresaNome} — keyword ${kwIndice + 1}/${keywords.length}: ${rotuloKw}`,
  );
  await salvarEstado(estado);
  // Marca de vida do passo, em chave separada do estado (ver CHAVE_PRAZO).
  await escreverPrazo(Date.now() + limiteStall);
  notificarUI({
    evento: "passo",
    indice: estado.indice,
    empresa: empresaNome,
    keyword: keywordAtual,
  });

  const falhar = async (motivo, detalhe) => {
    const r = await concluirPasso(passoId, (e) => {
      e.falhas = [
        ...(e.falhas || []),
        { empresa: empresaNome, url, motivo, detalhe, quando: new Date().toISOString() },
      ];
      registrarLog(e, `  falhou (${motivo}): ${detalhe}`);
    });
    if (r.ignorado) return;
    // Se a keyword que falhou era a última da empresa, a empresa ainda precisa
    // entregar o que as anteriores coletaram.
    if (r.empresaFechou) await fecharEmpresa(empresaNome, url);
    await continuarDepoisDePausa(config);
  };

  try {
    // JANELA DEDICADA, nunca uma aba do usuário. Antes a fila reaproveitava uma
    // aba comum e a navegava para a empresa seguinte — era isso que fazia "a
    // extensão sair da página da empresa e ir para outra" e podia levar embora
    // a aba em que o usuário estava. Agora a coleta acontece numa janela
    // própria, criada uma vez por execução e fechada no fim; as abas do usuário
    // nunca são tocadas.
    // URL JÁ FILTRADA pela keyword deste passo (`?keywords=<termo>`).
    //
    // Substitui digitar no campo de busca da página. Medido na página real: o
    // filtro sai correto, o isolamento entre keywords é perfeito (zero vazamento
    // da anterior) e a lista já vem menor. Elimina: esperar o campo aparecer
    // (até 12s), o setter nativo + Enter, e a espera pela lista trocar.
    const urlDoPasso = scrUrlPessoasComKeyword(url, keywordAtual) || url;

    let tabId = estado.tabId;
    if (tabId != null) {
      try {
        await chrome.tabs.update(tabId, { url: urlDoPasso });
      } catch {
        tabId = null;
      }
    }
    if (tabId == null) {
      const janela = await chrome.windows.create({
        url: urlDoPasso,
        // Focada de propósito: aba em segundo plano sofre throttling de timers
        // do Chrome e sub-coleta em silêncio. É o preço de dado correto.
        focused: Boolean(config.abaAtiva),
        state: config.abaAtiva ? "normal" : "minimized",
      });
      tabId = janela.tabs && janela.tabs[0] ? janela.tabs[0].id : null;
      if (tabId == null) {
        await falhar("JANELA_FALHOU", "Não foi possível abrir a janela de coleta.");
        return;
      }
      const e2 = await lerEstado();
      if (e2.passoId === passoId) {
        e2.tabId = tabId;
        e2.janelaId = janela.id;
        await salvarEstado(e2);
      }
    }

    // A recarga deixou de ser necessária e por isso está DESLIGADA por padrão.
    //
    // Ela existia para dois problemas que a URL filtrada resolve melhor:
    //  - estado de rota da SPA: agora cada passo navega para uma URL diferente
    //    (`?keywords=` muda), então é navegação real, não roteamento interno;
    //  - filtro acumulado: não digitamos mais no campo, então não há filtro
    //    anterior para limpar.
    // Mantida como opção (`recarregarAntes`) para o caso de o LinkedIn mudar de
    // comportamento — mas ligada ela custa uma carga de página inteira por
    // keyword, que era parte do atraso relatado.
    if (config.recarregarAntes === true) {
      try {
        await chrome.tabs.reload(tabId);
      } catch (err) {
        await falhar("RECARGA_FALHOU", String((err && err.message) || err));
        return;
      }
    }

    // Espera só o coletor responder — NÃO a página inteira carregar. É a única
    // condição que importa para poder começar a rolar.
    const pronto = await aguardarColetorPronto(tabId, urlDoPasso, keywordAtual, 60000);
    if (!pronto.ok) {
      await falhar(pronto.motivo, pronto.detalhe || "O coletor não respondeu na aba.");
      return;
    }

    const atual = await lerEstado();
    if (atual.passoId !== passoId || !atual.rodando) return;
    atual.fase = "coletando";
    await salvarEstado(atual);

    // SEM corrida com relógio: a coleta leva o tempo que precisar até provar o
    // fim da lista. Aba travada/morta é tratada pelo heartbeat, que checa
    // ausência de PROGRESSO — não duração total. Antes havia um
    // `Promise.race` com prazo fixo, que cortaria uma coleta legítima e longa
    // (era o mesmo erro conceitual do TIMEOUT_EMPRESA=90s da v3).
    // Token deste passo: liga o "iniciado" ao resultado que chega depois numa
    // mensagem própria. Ver esperarResultadoColeta.
    const token = `p${passoId}-${Date.now()}`;
    const promessaResultado = esperarResultadoColeta(token);

    const inicio = await chrome.tabs.sendMessage(tabId, {
      type: "SCR_COLETAR",
      token,
      // UMA keyword por passo — a URL já veio filtrada por ela, então o filtro é
      // isolado por construção. Mandar todas de uma vez fazia o LinkedIn
      // acumular os filtros.
      config: {
        ...config,
        keywords: [keywordAtual],
        // O filtro ja veio na URL: o coletor confirma por location.search em vez
        // de digitar no campo de busca.
        filtroViaUrl: true,
        empresa: empresaNome,
        empresaUrl: url,
      },
    });
    if (!inicio || !inicio.ok) {
      aguardandoResultado.delete(token);
      await falhar("COLETA_NAO_INICIOU", "O coletor não confirmou o início da coleta.");
      return;
    }

    // Espera o resultado chegar por SCR_RESULTADO_COLETA. Sem corrida com
    // relógio: quem cuida de aba morta é o heartbeat, que olha ausência de
    // PROGRESSO, não duração.
    const resultado = await promessaResultado;

    if (!resultado || !resultado.ok) {
      await falhar(
        (resultado && resultado.code) || "ERRO_DESCONHECIDO",
        (resultado && resultado.message) || "Coleta não retornou resultado.",
      );
      return;
    }

    const r = await concluirPasso(passoId, (e) => {
      const agora = new Date().toISOString();
      const novos = (resultado.perfis || []).map((p) => ({ ...p, coletadoEm: agora }));
      const { unicos, duplicados } = scrDedupePorSlug(e.leads || [], novos);
      e.leads = [...(e.leads || []), ...unicos];

      // ACUMULA a empresa em andamento entre as keywords. O passo é
      // empresa × keyword, então uma empresa com 3 keywords passa por aqui 3
      // vezes; o CSV dela só pode fechar depois da última. Dedupe interno pelo
      // slug: quem aparece em "gerente" e em "coordenador" entra uma vez só.
      // Nome de exibição: prefere o lido da PÁGINA (acento e caixa corretos) ao
      // derivado do slug da URL. Importa porque o CRM cria a empresa nova com o
      // nome exatamente como veio no CSV.
      const nomeExibicao = (resultado.meta && resultado.meta.empresaPagina) || empresaNome;
      const acc =
        e.empresaEmAndamento && e.empresaEmAndamento.url === url
          ? e.empresaEmAndamento
          : { empresa: nomeExibicao, url, inicio: agora, leads: [], keywords: [] };
      acc.empresa = nomeExibicao;
      const dentro = scrDedupePorSlug(acc.leads, novos);
      acc.leads = [...acc.leads, ...dentro.unicos];
      acc.keywords = [
        ...acc.keywords,
        { keyword: keywordAtual, encontrados: novos.length, novos: dentro.unicos.length },
      ];
      e.empresaEmAndamento = acc;
      e.descartes = [
        ...(e.descartes || []),
        ...(resultado.rejeitados || []).map((x) => ({
          tipo: "perfil",
          referencia: empresaNome,
          motivo: x.motivo,
          detalhe: x.detalhe,
          quando: agora,
        })),
      ];
      const meta = resultado.meta || {};
      let resumo = `  +${unicos.length} novo(s)`;
      if (duplicados.length) resumo += `, ${duplicados.length} já coletado(s)`;
      if ((resultado.rejeitados || []).length) {
        resumo += `, ${resultado.rejeitados.length} descartado(s)`;
      }
      registrarLog(e, resumo);

      // Uma linha por keyword: mostra se cada uma esgotou de fato a lista.
      for (const k of meta.keywords || []) {
        const rotulo = k.keyword ? `"${k.keyword}"` : "sem filtro";
        let linha = `    ${rotulo}: ${k.encontrados} encontrado(s), ${k.novos} novo(s), ${k.cliques} clique(s)`;
        if (k.motivoFim === "SEM_BOTAO") linha += " — lista esgotada (fim confirmado)";
        else if (k.motivoFim === "SEM_CRESCER") linha += " — parou de trazer novos";
        // Saiu do laço carregar→renderizar→reconferir sem prova de fim. Não é
        // "esgotada": pode ter ficado gente para trás, e isso tem de aparecer.
        else if (k.motivoFim === "FIM_NAO_PROVADO") {
          linha += " — [INCOMPLETO: fim da lista NÃO confirmado após várias rodadas]";
        }
        // Nunca esconder cobertura incompleta: silenciar isto faria o usuário
        // achar que a keyword foi coberta inteira.
        else if (k.motivoFim === "NENHUM_PERFIL") {
          linha += " — [NENHUM PERFIL apareceu na pagina: lista vazia ou nao carregou]";
        } else if (k.motivoFim === "TETO_SEGURANCA") {
          linha += " — [INCOMPLETO: limite de segurança de cliques atingido]";
        }
        if (k.keyword && !k.filtroAplicado) {
          linha += ` — [ATENÇÃO: filtro NÃO aplicado (${k.filtroMotivo}); resultado veio SEM filtro]`;
        }
        registrarLog(e, linha);
      }
    });
    if (r.ignorado) return;

    // ENTREGA só quando a empresa FECHA (todas as keywords dela concluídas).
    // Antes isto rodava a cada passo, o que geraria um CSV por keyword.
    if (r.empresaFechou) await fecharEmpresa(empresaNome, url);

    notificarUI({ evento: "passo-concluido" });
    await continuarDepoisDePausa(config);
  } catch (err) {
    await falhar("EXCECAO", String((err && err.message) || err));
  }
}

async function continuarDepoisDePausa(config) {
  const pausa = Number(config.pausaEntreEmpresas) || 0;
  if (pausa > 0) await new Promise((r) => setTimeout(r, pausa));
  const estado = await lerEstado();
  if (!estado.rodando) return;
  processarPasso().catch((err) => console.error("[SCR] processarPasso", err));
}

/**
 * Heartbeat: se o service worker foi encerrado no meio de um passo, o prazo
 * vence e a fila é retomada. É o que impede a fila de morrer em silêncio — o
 * modo de falha mais comum das versões antigas.
 */
chrome.alarms.onAlarm.addListener(async (alarme) => {
  if (alarme.name !== ALARME_HEARTBEAT) return;
  const estado = await lerEstado();
  if (!estado.rodando) {
    await limparAlarme();
    return;
  }
  const prazo = await lerPrazo();
  if (prazo && Date.now() > prazo) {
    const passoId = estado.passoId;
    const urlExpirada = estado.empresas[estado.indice] || "";
    const empresaExpirada = estado.empresaAtual || scrNomeEmpresaDaUrl(urlExpirada) || urlExpirada;
    registrarLog(estado, "  passo expirou (worker reiniciado ou coleta travada) — retomando");
    await salvarEstado(estado);
    // Manda o coletor da aba parar ANTES de seguir. Sem isso, um coletor
    // esquecido continuaria rolando a página do passo velho e disputaria a aba
    // com o passo seguinte.
    if (estado.tabId != null) {
      chrome.tabs.sendMessage(estado.tabId, { type: "SCR_PARAR" }).catch(() => {});
    }
    const r = await concluirPasso(passoId, (e) => {
      e.falhas = [
        ...(e.falhas || []),
        {
          empresa: e.empresaAtual || "?",
          url: e.empresas[e.indice] || "",
          motivo: "TRAVOU",
          detalhe:
            "Nenhum sinal de progresso do coletor pelo limite de travamento (aba morta, página travada ou worker reiniciado). Não é limite de duração — coleta viva renova o prazo.",
          quando: new Date().toISOString(),
        },
      ];
    });
    if (r.ignorado) return;
    // MESMA obrigação do caminho de falha: se a keyword que travou era a última
    // da empresa, a empresa precisa entregar o que as keywords anteriores já
    // coletaram. Faltava esta linha — e era ela que fazia uma empresa com leads
    // coletados terminar SEM CSV nenhum quando um passo expirava.
    if (r.empresaFechou) await fecharEmpresa(empresaExpirada, urlExpirada);
    processarPasso().catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string") return false;

  // Progresso vindo do content script: repassa ao popup E renova a marca de
  // vida do passo. É o que garante que uma coleta longa mas VIVA nunca seja
  // interrompida pelo watchdog — só travamento real vence o prazo.
  if (msg.type === "SCR_PROGRESSO") {
    notificarUI({ evento: "progresso", fase: msg.fase, dados: msg });
    renovarMarcaDeVida().catch(() => {});
    return false;
  }

  // Resultado da coleta, entregue em mensagem própria (ver
  // esperarResultadoColeta). Chegando fora de hora — token desconhecido, por
  // exemplo depois de o worker reiniciar — é ignorado sem erro: o heartbeat já
  // retomou o passo, e aceitar um resultado órfão duplicaria dado.
  if (msg.type === "SCR_RESULTADO_COLETA") {
    const aceito = entregarResultadoColeta(msg.token, msg.resultado);
    if (!aceito) {
      console.warn("[SCR] resultado de coleta sem dono (token obsoleto):", msg.token);
    }
    return false;
  }

  const rotas = {
    SCR_INICIAR: () => iniciarFila(msg),
    SCR_PARAR_FILA: () => pararFila(),
    // Estado SEM os leads: com 40 empresas o payload completo deixaria o painel
    // pesado a cada atualização. A lista por empresa vem só com contagens; o
    // conteúdo é pedido por empresa quando o usuário clica.
    SCR_ESTADO: async () => {
      const estado = await lerEstado();
      const enxuto = {
        ...estado,
        leads: undefined,
        totalLeads: (estado.leads || []).length,
        empresaEmAndamento: undefined,
        porEmpresa: (estado.porEmpresa || []).map((e) => ({
          empresa: e.empresa,
          url: e.url,
          quando: e.quando,
          total: e.total,
          novosNoAcumulado: e.novosNoAcumulado,
        })),
      };
      return { ok: true, estado: enxuto, config: await lerConfig() };
    },

    /** CSV + texto de UMA empresa já concluída (por índice na lista de entregas). */
    SCR_RESULTADO_EMPRESA: async () => {
      const estado = await lerEstado();
      const item = (estado.porEmpresa || [])[msg.indice];
      if (!item) return { ok: false, code: "NAO_ENCONTRADO", message: "Empresa não encontrada." };
      // SEM FILTRO COMERCIAL: `item.leads` já é a lista completa exportada
      // quando a empresa terminou — baixar de novo pelo painel entrega
      // exatamente o mesmo arquivo, sem reaplicar nenhum modo.
      const todos = item.leads || [];
      return {
        ok: true,
        empresa: item.empresa,
        total: todos.length,
        nomeArquivo: nomeArquivoEmpresa(item.empresa, item.quando),
        csv: scrGerarCsvLeads(todos),
        texto: scrGerarTextoParaCopiar(todos),
        linhas: todos.map((p) => ({
          nome: p.nome,
          cargo: p.cargo,
          area: p.area || "",
          senioridade: p.senioridade || "",
          link: p.link,
        })),
      };
    },
    SCR_SALVAR_CONFIG: async () => {
      const config = { ...(await lerConfig()), ...(msg.config || {}) };
      await chrome.storage.local.set({ [CHAVE_CONFIG]: config });
      return { ok: true, config };
    },
    SCR_LIMPAR: async () => {
      await salvarEstado({ ...ESTADO_VAZIO });
      await limparAlarme();
      await limparPrazo();
      return { ok: true };
    },
    // Resultado COMPILADO: só faz sentido depois de todas as empresas × todas
    // as keywords. Devolve o CSV pronto para o importador do CRM e o mesmo
    // conteúdo em TAB, que cola direto em colunas no Excel/Sheets.
    SCR_RESULTADO: async () => {
      const estado = await lerEstado();
      const leads = estado.leads || [];
      return {
        ok: true,
        concluido: estado.fase === "concluido",
        rodando: Boolean(estado.rodando),
        total: leads.length,
        csv: scrGerarCsvLeads(leads),
        texto: scrGerarTextoParaCopiar(leads),
      };
    },
    // --- Worker local (Native Messaging) — modo de execução novo ----------
    SCR_WORKER_STATUS: async () => {
      const disponivel = await workerEstaDisponivel();
      if (!disponivel) return { ok: true, disponivel: false, sessionState: "desconhecida", jobs: [] };
      try {
        const resp = await workerEnviarComando(WORKER_COMANDOS.GET_STATUS, {});
        const payload = resp.payload || {};
        return { ok: true, disponivel: true, sessionState: payload.sessionState || "desconhecida", jobs: payload.jobs || [] };
      } catch (err) {
        return { ok: true, disponivel: false, sessionState: "desconhecida", jobs: [], message: String((err && err.message) || err) };
      }
    },
    SCR_WORKER_START: async () => {
      if (Boolean((await lerEstado()).rodando)) {
        return {
          ok: false,
          code: "MODO_LEGADO_EM_ANDAMENTO",
          message: "O modo legado (janela do navegador) já está coletando. Pare-o antes de usar o worker.",
        };
      }
      const empresas = (msg.empresas || []).map((e) => scrUrlPessoasDaEmpresa(e)).filter(Boolean);
      if (!empresas.length) {
        return { ok: false, code: "SEM_EMPRESAS_VALIDAS", message: "Nenhuma URL de empresa válida." };
      }
      try {
        const resp = await workerEnviarComando(WORKER_COMANDOS.START_JOB, { empresas, keywords: msg.keywords || [] });
        if (resp.type === WORKER_EVENTOS.ERROR) {
          return { ok: false, code: (resp.payload && resp.payload.code) || "ERRO", message: (resp.payload && resp.payload.message) || "Falha ao iniciar o worker." };
        }
        return { ok: true, jobsIniciados: (resp.payload && resp.payload.jobsIniciados) || [] };
      } catch (err) {
        return { ok: false, code: "WORKER_INDISPONIVEL", message: String((err && err.message) || err) };
      }
    },
    SCR_WORKER_STOP: async () => {
      try {
        await workerEnviarComando(WORKER_COMANDOS.STOP_JOB, {});
        return { ok: true };
      } catch (err) {
        return { ok: false, code: "WORKER_INDISPONIVEL", message: String((err && err.message) || err) };
      }
    },
    SCR_WORKER_CANCEL: async () => {
      try {
        await workerEnviarComando(WORKER_COMANDOS.CANCEL_JOB, {});
        return { ok: true };
      } catch (err) {
        return { ok: false, code: "WORKER_INDISPONIVEL", message: String((err && err.message) || err) };
      }
    },
    SCR_WORKER_OPEN_LOGIN: async () => {
      try {
        await workerEnviarComando(WORKER_COMANDOS.OPEN_LOGIN, {});
        return { ok: true };
      } catch (err) {
        return { ok: false, code: "WORKER_INDISPONIVEL", message: String((err && err.message) || err) };
      }
    },

    SCR_CSV: async () => {
      const estado = await lerEstado();
      return {
        ok: true,
        leads: scrGerarCsvLeads(estado.leads || []),
        descartes: scrGerarCsvDescartes([
          ...(estado.descartes || []),
          ...(estado.falhas || []).map((f) => ({
            tipo: "empresa",
            referencia: f.url || f.empresa,
            motivo: f.motivo,
            detalhe: f.detalhe,
            quando: f.quando,
          })),
        ]),
        totalLeads: (estado.leads || []).length,
        empresaEmAndamento: undefined,
      };
    },
  };

  const rota = rotas[msg.type];
  if (!rota) return false;
  rota()
    .then(sendResponse)
    .catch((err) =>
      sendResponse({ ok: false, code: "ERRO", message: String((err && err.message) || err) }),
    );
  return true;
});

// Retoma a fila se o navegador reiniciar com uma execução pendente.
chrome.runtime.onStartup.addListener(async () => {
  const estado = await lerEstado();
  if (estado.rodando) {
    await garantirAlarme();
    processarPasso().catch(() => {});
  }
});
