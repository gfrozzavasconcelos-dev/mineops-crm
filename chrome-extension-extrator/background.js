// background.js — orquestrador do Extrator Multiempresa (service worker,
// "type":"module" no manifest — só por isso pode usar import; a função
// injetada na página, page-worker.js, continua self-contained, ver aviso lá).
//
// Responsabilidades: rotear mensagens do popup/review, tocar a fila
// (Seção 8) chamando page-worker.js empresa×palavra-chave por vez, persistir
// fila+resultados em chrome.storage.local (Seção 8/TTL), e, ao concluir,
// consolidar (Nível 1-4, Seção 9) + classificar (Seção 10-15) + gerar
// rankings (Seção 17). NUNCA fala com o Supabase/CRM — Seção 18: todas as
// funções de integração são os stubs de lib/crmStub.js, que devolvem
// INTEGRACAO_CRM_NAO_ATIVADA. Não adicionar host_permission/URL/chave aqui
// sem autorização explícita.

import { processarListaDeEmpresas, normalizarParaPessoas } from "./lib/links.js";
import { processarPalavrasChave } from "./lib/keywords.js";
import { consolidarResultados } from "./lib/consolidate.js";
import { classificarBaseConsolidada } from "./lib/classifier.js";
import { gerarRankings } from "./lib/rankings.js";
import {
  criarFila,
  proximoPasso,
  registrarResultado,
  registrarErro,
  pausar,
  retomar,
  cancelar,
  pularPalavraChave,
  pularEmpresa,
  repetirPesquisaComErro,
  progressoDaFila,
  deveOferecerRetomada,
  CHAVE_STORAGE_FILA,
} from "./lib/queue.js";
import { executarBuscaEExtracao } from "./page-worker.js";

const CHAVE_STORAGE_RESULTADO_FINAL = "extrator_resultado_final";

let filaEmMemoria = null; // cache do que já está em chrome.storage.local — evita 1 read por passo.
let abaEmUso = null;

function agoraISO() {
  return new Date().toISOString();
}

async function salvarFila(fila) {
  filaEmMemoria = fila;
  await chrome.storage.local.set({ [CHAVE_STORAGE_FILA]: fila });
}

async function carregarFilaSalva() {
  const dados = await chrome.storage.local.get([CHAVE_STORAGE_FILA]);
  return dados[CHAVE_STORAGE_FILA] || null;
}

function avisarPopup(msg) {
  // Popup pode estar fechado nesse momento — nunca deixa isso derrubar a
  // fila (o motivo do catch nunca fica silencioso "à toa": é sempre este,
  // documentado aqui, não um catch vazio).
  chrome.runtime.sendMessage(msg).catch(() => {});
}

/** Navega a aba para a URL da aba Pessoas da empresa, só se ainda não estiver lá. */
async function garantirNaAbaPessoas(tabId, urlPessoas) {
  const tab = await chrome.tabs.get(tabId);
  if (tab.url && tab.url.split("?")[0].replace(/\/$/, "") === urlPessoas.replace(/\/$/, "")) return;
  await chrome.tabs.update(tabId, { url: urlPessoas });
  await new Promise((resolve) => {
    function ouvinte(idAtualizado, changeInfo) {
      if (idAtualizado === tabId && changeInfo.status === "complete") {
        chrome.tabs.onUpdated.removeListener(ouvinte);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(ouvinte);
  });
}

async function executarPassoDaFila() {
  let fila = filaEmMemoria || (await carregarFilaSalva());
  if (!fila || fila.status !== "executando") return;
  // O service worker MV3 pode ser encerrado por inatividade entre um passo e
  // outro (ou entre o popup fechar e reabrir) — abaEmUso é só uma variável de
  // módulo, então some nesse reinício. fila.tabId é a cópia persistida em
  // chrome.storage.local (Seção 8: retomar execução interrompida) que
  // sobrevive a isso; sem essa linha, retomar depois de o worker reiniciar
  // chamaria chrome.tabs.get(undefined) e derrubaria o passo como erro.
  abaEmUso = abaEmUso || fila.tabId;

  const passo = proximoPasso(fila);
  if (!passo) {
    await finalizarFila(fila);
    return;
  }

  try {
    await garantirNaAbaPessoas(abaEmUso, passo.empresa.urlPessoas);
    const resultado = await chrome.scripting.executeScript({
      target: { tabId: abaEmUso },
      func: executarBuscaEExtracao,
      args: [
        {
          palavraChave: passo.palavraChave,
          scrollWait: fila.config?.scrollWait ?? 600,
          clickWait: fila.config?.clickWait ?? 800,
          maxTentativas: fila.config?.maxTentativas ?? 200,
        },
      ],
    });
    const { perfis, avisoLimite, erro } = resultado[0]?.result || {
      perfis: [],
      avisoLimite: false,
      erro: "SEM_RESPOSTA_DA_PAGINA",
    };

    if (erro) {
      fila = registrarErro(fila, { mensagem: erro, agoraISO: agoraISO() });
    } else {
      const itensBrutos = perfis.map((p) => ({
        ...p,
        empresaSlug: passo.empresa.slug,
        empresaNome: passo.empresa.nome || null,
        empresaLinkedin: passo.empresa.urlPessoas,
        palavraChaveOrigem: passo.palavraChave,
        ordemPalavraChave: passo.ordemPalavraChave,
        extraidoEm: agoraISO(),
      }));
      fila = registrarResultado(fila, { itensBrutos, avisoLimite, agoraISO: agoraISO() });
    }
  } catch (e) {
    fila = registrarErro(fila, {
      mensagem: (e && e.message) || "Falha ao injetar/executar na página.",
      agoraISO: agoraISO(),
    });
  }

  await salvarFila(fila);
  avisarPopup({ type: "EC_EXTRATOR_PROGRESSO", progresso: progressoDaFila(fila) });

  if (fila.status === "executando") {
    // Próximo passo — só chama depois de resolver por completo o atual (sem
    // recursão descontrolada: cada chamada é 1 await por vez, fila é finita).
    await executarPassoDaFila();
  } else if (fila.status === "concluido") {
    await finalizarFila(fila);
  }
}

async function finalizarFila(fila) {
  const { consolidados, invalidos, totalBruto, totalUnicos, duplicidadesRemovidas } =
    consolidarResultados(fila.resultadosBrutos);
  const { classificados, contagem, totalClassificados } = classificarBaseConsolidada(consolidados);
  const rankings = gerarRankings(classificados);

  const resultadoFinal = {
    classificados,
    rankings,
    resumo: {
      totalExtraido: totalBruto,
      urlsUnicas: totalUnicos,
      duplicidadesRemovidas,
      invalidos: invalidos.length,
      possiveisVinculosMultiplos: classificados.filter((c) => c.possivelVinculoMultiplo).length,
      contagemPrioridade: contagem,
      totalAbordavel: totalClassificados - (contagem["Descartado"] || 0),
    },
    avisos: fila.avisos,
    erros: fila.erros,
    geradoEm: agoraISO(),
  };
  await chrome.storage.local.set({ [CHAVE_STORAGE_RESULTADO_FINAL]: resultadoFinal });
  avisarPopup({ type: "EC_EXTRATOR_CONCLUIDO", resumo: resultadoFinal.resumo });
}

async function iniciarModoLista(msg, tabId) {
  const empresas = processarListaDeEmpresas(msg.empresasTexto);
  const palavrasChave = processarPalavrasChave(msg.palavrasChaveTexto);
  if (empresas.totalAProcessar === 0 || palavrasChave.total === 0) {
    return { ok: false, code: "ENTRADA_INVALIDA", empresas, palavrasChave };
  }
  abaEmUso = tabId;
  const fila = criarFila({
    modo: "lista",
    empresas: empresas.validas.map((e) => ({ slug: e.slug, urlPessoas: e.urlPessoas, nome: null })),
    palavrasChave: palavrasChave.validas,
    agoraISO: agoraISO(),
  });
  fila.tabId = tabId;
  fila.config = msg.config || {};
  await salvarFila(fila);
  executarPassoDaFila();
  return { ok: true, empresas, palavrasChave };
}

async function iniciarModoEmpresaAtual(msg, tabId) {
  const tab = await chrome.tabs.get(tabId);
  const urlPessoas = normalizarParaPessoas(tab.url || "");
  if (!urlPessoas) {
    return { ok: false, code: "ABA_NAO_E_EMPRESA_LINKEDIN" };
  }
  const palavrasChave = processarPalavrasChave(msg.palavrasChaveTexto);
  if (palavrasChave.total === 0) {
    return { ok: false, code: "SEM_PALAVRAS_CHAVE", palavrasChave };
  }
  abaEmUso = tabId;
  const slugMatch = urlPessoas.match(/\/company\/([^/]+)\//);
  const fila = criarFila({
    modo: "empresa_atual",
    empresas: [{ slug: slugMatch ? slugMatch[1] : "empresa-atual", urlPessoas, nome: null }],
    palavrasChave: palavrasChave.validas,
    agoraISO: agoraISO(),
  });
  fila.tabId = tabId;
  fila.config = msg.config || {};
  await salvarFila(fila);
  executarPassoDaFila();
  return { ok: true, palavrasChave };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case "EC_EXTRATOR_START_LISTA":
        sendResponse(await iniciarModoLista(msg, sender.tab?.id ?? msg.tabId));
        break;
      case "EC_EXTRATOR_START_ATUAL":
        sendResponse(await iniciarModoEmpresaAtual(msg, sender.tab?.id ?? msg.tabId));
        break;
      case "EC_EXTRATOR_PAUSAR":
        filaEmMemoria = pausar(filaEmMemoria || (await carregarFilaSalva()), agoraISO());
        await salvarFila(filaEmMemoria);
        sendResponse({ ok: true });
        break;
      case "EC_EXTRATOR_RETOMAR":
        filaEmMemoria = retomar(filaEmMemoria || (await carregarFilaSalva()), agoraISO());
        await salvarFila(filaEmMemoria);
        sendResponse({ ok: true });
        executarPassoDaFila();
        break;
      case "EC_EXTRATOR_CANCELAR":
        filaEmMemoria = cancelar(filaEmMemoria || (await carregarFilaSalva()), agoraISO());
        await salvarFila(filaEmMemoria);
        sendResponse({ ok: true });
        break;
      case "EC_EXTRATOR_PULAR_PALAVRA_CHAVE":
        filaEmMemoria = pularPalavraChave(filaEmMemoria || (await carregarFilaSalva()), agoraISO());
        await salvarFila(filaEmMemoria);
        sendResponse({ ok: true });
        executarPassoDaFila();
        break;
      case "EC_EXTRATOR_PULAR_EMPRESA":
        filaEmMemoria = pularEmpresa(filaEmMemoria || (await carregarFilaSalva()), agoraISO());
        await salvarFila(filaEmMemoria);
        sendResponse({ ok: true });
        executarPassoDaFila();
        break;
      case "EC_EXTRATOR_REPETIR_ERRO":
        filaEmMemoria = repetirPesquisaComErro(
          filaEmMemoria || (await carregarFilaSalva()),
          agoraISO(),
        );
        await salvarFila(filaEmMemoria);
        sendResponse({ ok: true });
        executarPassoDaFila();
        break;
      case "EC_EXTRATOR_LIMPAR_RESULTADOS":
        await chrome.storage.local.remove([CHAVE_STORAGE_FILA, CHAVE_STORAGE_RESULTADO_FINAL]);
        filaEmMemoria = null;
        sendResponse({ ok: true });
        break;
      case "EC_EXTRATOR_VERIFICAR_EXECUCAO_INTERROMPIDA": {
        const salva = await carregarFilaSalva();
        sendResponse({
          ok: true,
          existeExecucaoInterrompida: deveOferecerRetomada(salva, Date.now()),
        });
        break;
      }
      case "EC_EXTRATOR_GET_PROGRESSO": {
        const fila = filaEmMemoria || (await carregarFilaSalva());
        sendResponse({ ok: true, progresso: progressoDaFila(fila) });
        break;
      }
      case "EC_EXTRATOR_GET_RESULTADO_FINAL": {
        const dados = await chrome.storage.local.get([CHAVE_STORAGE_RESULTADO_FINAL]);
        sendResponse({ ok: true, resultado: dados[CHAVE_STORAGE_RESULTADO_FINAL] || null });
        break;
      }
      default:
        sendResponse({ ok: false, code: "TIPO_DE_MENSAGEM_DESCONHECIDO" });
    }
  })();
  return true; // resposta assíncrona
});
