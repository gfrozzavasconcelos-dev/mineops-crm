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
importScripts("scraper-core.js");

const CHAVE_ESTADO = "scr_estado_fila";
const CHAVE_CONFIG = "scr_config";
const ALARME_HEARTBEAT = "scr_heartbeat";

const CONFIG_PADRAO = {
  // Ritmo agressivo por decisão explícita do usuário (priorizar volume).
  // Configurável de propósito: nas versões antigas estes valores eram
  // hardcoded no content script, o que é dívida técnica, não decisão.
  esperaRolagem: 600,
  esperaClique: 800,
  // Limite de SEGURANÇA (anti-loop), não condição normal de parada: a coleta
  // termina quando prova que a lista acabou (sem botão "Exibir mais" em várias
  // checagens + contagem parada). Alto de propósito para não cortar empresa
  // grande — quando é atingido, a UI avisa que a coleta ficou incompleta.
  maxCliques: 1500,
  esperaKeyword: 1200,
  // Espera FIXA depois de a pagina abrir, antes de comecar a rolar/clicar.
  // Decisao explicita do usuario: aguardar ~5s e ir direto para a acao.
  esperaInicial: 5000,
  pausaEntreEmpresas: 0,
  // Texto livre, múltiplas keywords separadas por vírgula/;/linha. Vazio =
  // raspa todos os funcionários.
  keyword: "",
  // Aba em segundo plano sofre throttling de timers no Chrome (setTimeout
  // mínimo ~1s), o que faz a rolagem de renderização render menos e a coleta
  // vir incompleta. `true` mantém a aba ativa — mais intrusivo, mas com dado
  // correto. A v3 usava active:false e sub-coletava em silêncio.
  abaAtiva: true,
  // Recarrega a página antes de coletar. Ligado por padrão: em uso real,
  // recarregar à mão era o que fazia a coleta funcionar (SPA com estado de rota
  // anterior / content script preso a documento antigo). Uma carga extra por
  // empresa em troca de determinismo.
  recarregarAntes: true,
};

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
  prazoPassoEm: null,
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

function registrarLog(estado, mensagem) {
  const linha = `${new Date().toISOString().slice(11, 19)} ${mensagem}`;
  estado.log = [...(estado.log || []), linha].slice(-200);
}

function notificarUI(evento) {
  // Best-effort: o popup pode estar fechado. A fila nunca depende disso.
  chrome.runtime.sendMessage({ type: "SCR_FILA_EVENTO", ...evento }).catch(() => {});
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
  estado.prazoPassoEm = agora + calcularLimiteStallMs(config);
  await salvarEstado(estado);
}

/**
 * Fecha a empresa: registra na lista de entregas e baixa o CSV dela.
 *
 * Chamado quando a ÚLTIMA keyword da empresa termina — tanto no caminho de
 * sucesso quanto no de falha. Se a última keyword falhar, a empresa ainda tem de
 * entregar o que as keywords anteriores coletaram; sem isso o trabalho já feito
 * ficaria preso no acumulador e nenhum CSV sairia.
 */
async function fecharEmpresa(empresaNome, url) {
  const est = await lerEstado();
  const acc = est.empresaEmAndamento;
  const leads = acc && acc.url === url ? acc.leads : [];
  const quando = new Date().toISOString();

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
  // Kill switch real — a eexxx só marcava isRunning=false e a coleta seguia.
  if (estado.tabId != null) {
    chrome.tabs.sendMessage(estado.tabId, { type: "SCR_PARAR" }).catch(() => {});
  }
  notificarUI({ evento: "parado" });
  return { ok: true };
}

/** Injeta scraper-core.js + content.js se ainda não estiverem na aba. */
async function garantirContentScript(tabId) {
  try {
    const resp = await chrome.tabs.sendMessage(tabId, { type: "SCR_PING" });
    if (resp && resp.ok) return { ok: true };
  } catch {
    /* não injetado ainda — segue para injeção programática */
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["scraper-core.js", "content.js"],
    });
    return { ok: true, injetado: true };
  } catch (err) {
    return { ok: false, message: String((err && err.message) || err) };
  }
}

/** Espera a aba terminar de carregar, com timeout próprio. */
function aguardarAbaCarregada(tabId, timeoutMs) {
  return new Promise((resolve) => {
    let resolvido = false;
    const finalizar = (valor) => {
      if (resolvido) return;
      resolvido = true;
      chrome.tabs.onUpdated.removeListener(ouvinte);
      clearTimeout(temporizador);
      resolve(valor);
    };
    const ouvinte = (id, info) => {
      if (id === tabId && info.status === "complete") finalizar({ ok: true });
    };
    const temporizador = setTimeout(
      () => finalizar({ ok: false, motivo: "TIMEOUT_CARREGAMENTO" }),
      timeoutMs,
    );
    chrome.tabs.onUpdated.addListener(ouvinte);
    // A aba pode já estar pronta antes de o listener entrar.
    chrome.tabs.get(tabId).then(
      (t) => {
        if (t && t.status === "complete") finalizar({ ok: true });
      },
      () => finalizar({ ok: false, motivo: "ABA_INDISPONIVEL" }),
    );
  });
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
  estado.prazoPassoEm = null;
  await salvarEstado(estado);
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
  // Marca de vida do passo: renovada a cada sinal de progresso do coletor.
  estado.prazoPassoEm = Date.now() + limiteStall;
  const rotuloKw = keywordAtual ? `"${keywordAtual}"` : "sem filtro";
  registrarLog(
    estado,
    `[${estado.indice + 1}/${estado.empresas.length}] ${empresaNome} — keyword ${kwIndice + 1}/${keywords.length}: ${rotuloKw}`,
  );
  await salvarEstado(estado);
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
    let tabId = estado.tabId;
    if (tabId != null) {
      try {
        await chrome.tabs.update(tabId, { url });
      } catch {
        tabId = null;
      }
    }
    if (tabId == null) {
      const janela = await chrome.windows.create({
        url,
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

    // Carregar a página tem prazo próprio e curto (é I/O de rede, não coleta):
    // se a aba não fica "complete" em 90s, é falha de verdade.
    const carregou = await aguardarAbaCarregada(tabId, 90000);
    if (!carregou.ok) {
      await falhar(carregou.motivo, "A aba não terminou de carregar.");
      return;
    }

    // RECARGA EXPLÍCITA antes de coletar.
    //
    // Vem de observação do usuário em uso real: recarregar a página à mão fazia
    // a extensão funcionar. Faz sentido — a página de empresa é uma SPA, e
    // navegar para ela pode deixar estado de rota anterior, lista da navegação
    // passada ou o content script preso a um documento que já mudou. Uma recarga
    // de verdade garante documento limpo e content script recém-anexado.
    //
    // Custo: UMA carga extra por empresa (não por keyword — o loop de keywords
    // roda na mesma página). É barato para o ganho de determinismo, e pode ser
    // desligado em `recarregarAntes` se algum dia atrapalhar.
    if (config.recarregarAntes !== false) {
      try {
        await chrome.tabs.reload(tabId);
        const recarregou = await aguardarAbaCarregada(tabId, 90000);
        if (!recarregou.ok) {
          await falhar(recarregou.motivo, "A aba não terminou de recarregar.");
          return;
        }
      } catch (err) {
        await falhar("RECARGA_FALHOU", String((err && err.message) || err));
        return;
      }
    }

    const injecao = await garantirContentScript(tabId);
    if (!injecao.ok) {
      await falhar("INJECAO_FALHOU", injecao.message || "Não foi possível injetar o coletor.");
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
    const resultado = await chrome.tabs.sendMessage(tabId, {
      type: "SCR_COLETAR",
      // UMA keyword por passo: a página acabou de ser recarregada, então o campo
      // de busca está limpo e esta keyword é aplicada ISOLADA. Mandar todas de
      // uma vez fazia o LinkedIn acumular os filtros.
      config: { ...config, keywords: [keywordAtual], empresa: empresaNome, empresaUrl: url },
    });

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
      const acc =
        e.empresaEmAndamento && e.empresaEmAndamento.url === url
          ? e.empresaEmAndamento
          : { empresa: empresaNome, url, inicio: agora, leads: [], keywords: [] };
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
        if (k.motivoFim === "SEM_BOTAO") linha += " — lista esgotada";
        else if (k.motivoFim === "SEM_CRESCER") linha += " — parou de trazer novos";
        // Nunca esconder cobertura incompleta: silenciar isto faria o usuário
        // achar que a keyword foi coberta inteira.
        else if (k.motivoFim === "TETO_SEGURANCA") {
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
  if (estado.prazoPassoEm && Date.now() > estado.prazoPassoEm) {
    const passoId = estado.passoId;
    registrarLog(estado, "  passo expirou (worker reiniciado ou coleta travada) — retomando");
    await salvarEstado(estado);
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
    if (!r.ignorado) processarPasso().catch(() => {});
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
      return {
        ok: true,
        empresa: item.empresa,
        total: item.total,
        nomeArquivo: nomeArquivoEmpresa(item.empresa, item.quando),
        csv: scrGerarCsvLeads(item.leads || []),
        texto: scrGerarTextoParaCopiar(item.leads || []),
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
