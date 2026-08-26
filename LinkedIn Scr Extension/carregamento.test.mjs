// ---------------------------------------------------------------------------
// Travas de CARREGAMENTO dos scripts da extensão.
//
// Um script clássico só existe onde foi declarado, e existem TRÊS pontos
// independentes de carregamento: o manifest (content_scripts), o
// `importScripts` do service worker e a lista de injeção programática
// (chrome.scripting.executeScript, usada quando o content script do manifest
// não está presente — aba aberta antes de instalar/recarregar a extensão).
//
// Esquecer um deles não quebra nada visivelmente: a função simplesmente não
// existe naquele contexto, e o efeito aparece só no resultado (ou um
// ReferenceError num caminho raro). Por isso a checagem é no fonte, aqui.
//
// 2026-08-20 (a pedido explícito do usuário): a extensão virou uma extração
// pura de dados (nome, cargo, empresa, LinkedIn) — nenhum filtro, nenhuma
// classificação. `regra-crm.js` (espelho de área/senioridade/prioridade do
// CRM) foi DELETADO junto com `scripts/sync-extension-simul8.ts` e o teste de
// paridade `src/lib/crm/simul8ScrSync.test.ts` — só `scraper-core.js` e
// `content.js` continuam sendo carregados.
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ler = (nome) => readFileSync(path.join(__dirname, nome), "utf8");

const manifest = JSON.parse(ler("manifest.json"));
const background = ler("background.js");

/** Sem comentários: estas asserções olham código, não prosa. */
const codigoBackground = background
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Ordem obrigatória: quem define vem antes de quem consome. */
const ESPERADA = ["scraper-core.js", "content.js"];

test("o manifest carrega os scripts na ordem certa, sem regra-crm.js", () => {
  const js = manifest.content_scripts[0].js;
  assert.deepEqual([...js], ESPERADA);
});

test("o service worker importa só scraper-core.js", () => {
  const m = codigoBackground.match(/importScripts\(([^)]*)\)/);
  assert.ok(m, "importScripts não encontrado em background.js");
  assert.ok(m[1].includes("scraper-core.js"), "scraper-core.js precisa estar no importScripts");
  for (const removido of ["simul8-filtro.js", "semantica.js", "regra-crm.js"]) {
    assert.ok(
      !m[1].includes(removido),
      `${removido} foi removido — não pode voltar ao importScripts`,
    );
  }
});

test("a injeção programática usa a MESMA lista do manifest", () => {
  const m = codigoBackground.match(/files:\s*\[([^\]]*)\]/);
  assert.ok(m, "lista de arquivos de executeScript não encontrada");
  const arquivos = m[1]
    .split(",")
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  assert.deepEqual(
    arquivos,
    ESPERADA,
    "divergir do manifest faz a extensão se comportar diferente conforme o caminho de injeção",
  );
});

test("background.js NÃO enriquece nem classifica nada — exporta os brutos direto (2026-08-20)", () => {
  for (const removido of [
    "crmEnriquecerLote(",
    "simul8ClassificarLote(",
    "simul8OrdenarPorVeredito(",
    "simul8FiltrarParaExportacao(",
    "SIMUL8_MODOS_EXPORTACAO",
    "modoExportacao",
  ]) {
    assert.ok(
      !codigoBackground.includes(removido),
      `"${removido}" não pode existir — a extensão não classifica/filtra nada`,
    );
  }
});

test("fecharEmpresa exporta TODOS os contatos raspados da empresa, sem filtrar subconjunto", () => {
  const i = codigoBackground.indexOf("async function fecharEmpresa");
  assert.ok(i >= 0, "fecharEmpresa não encontrada");
  const corpo = codigoBackground.slice(i, codigoBackground.indexOf("\n}", i));
  assert.match(
    corpo,
    /const leads = \[\.\.\.brutos\]\.sort\(/,
    "leads precisa vir de TODOS os brutos coletados, sem filtro no meio",
  );
});

test("baixar de novo pelo painel entrega exatamente o que já foi exportado (sem reaplicar modo)", () => {
  const i = codigoBackground.indexOf("SCR_RESULTADO_EMPRESA:");
  assert.ok(i >= 0, "handler SCR_RESULTADO_EMPRESA não encontrado");
  const trecho = codigoBackground.slice(i, i + 900);
  assert.match(
    trecho,
    /txt:\s*scrGerarTextoLeads\(todos\)/,
    "txt precisa vir de TODOS os leads da empresa, sem filtro",
  );
  assert.ok(
    !trecho.includes("simul8FiltrarParaExportacao("),
    "não pode mais reaplicar nenhum modo de exportação",
  );
});

test("o PING só é aceito se vier do documento CERTO (empresa + keyword do passo)", () => {
  // Reproduzido ao vivo: chrome.tabs.update() e assincrono, e ate a navegacao
  // commitar quem responde o PING e o documento ANTIGO. Aceitar essa resposta
  // mandava SCR_COLETAR para a pagina velha -> travava o passo, e na empresa
  // seguinte dava PAGINA_MUDOU.
  const i = codigoBackground.indexOf("async function aguardarColetorPronto");
  assert.ok(i >= 0, "aguardarColetorPronto não encontrada");
  const corpo = codigoBackground.slice(i, i + 1800);
  assert.match(corpo, /scrMesmaEmpresa\(/, "precisa conferir a empresa da URL respondida");
  assert.match(corpo, /scrUrlTemKeyword\(/, "precisa conferir a keyword da URL respondida");
  assert.ok(
    !/if\s*\(resp\s*&&\s*resp\.ok\)\s*return\s*\{\s*ok:\s*true\s*\}/.test(corpo),
    "não aceitar qualquer resposta: o documento antigo também responde ok",
  );
  assert.match(
    codigoBackground,
    /aguardarColetorPronto\(\s*tabId,\s*urlDoPasso,\s*keywordAtual/,
    "a chamada precisa passar a URL e a keyword esperadas do passo",
  );
});

test("o heartbeat fecha a empresa ao retomar (senão o TXT dela nunca sai)", () => {
  const i = codigoBackground.indexOf("chrome.alarms.onAlarm.addListener");
  assert.ok(i >= 0, "listener do heartbeat não encontrado");
  const corpo = codigoBackground.slice(i);
  assert.match(
    corpo,
    /r\.empresaFechou[\s\S]{0,120}fecharEmpresa\(/,
    "ao expirar a última keyword da empresa, o TXT do que já foi coletado precisa sair",
  );
  assert.match(corpo, /SCR_PARAR/, "o coletor do passo expirado precisa ser mandado parar");
});

test("a reconferência de fim de lista roda SEMPRE antes de extrair", () => {
  // `renderizarTodos()` rola a página inteira DEPOIS do laço de carga, e essa
  // rolagem pode fazer o LinkedIn renderizar o botão de novo ou puxar mais
  // gente. Sem reconferir, a extensão extraía o que tinha e pulava de keyword.
  const conteudo = ler("content.js")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  const i = conteudo.indexOf("async function passadaDeUmaKeyword");
  assert.ok(i >= 0, "passadaDeUmaKeyword não encontrada");
  const corpo = conteudo.slice(i, conteudo.indexOf("\n  }", i));

  const iCarga = corpo.indexOf("carregarTodosOsCards(");
  const iRender = corpo.indexOf("renderizarTodos(");
  const iConfirma = corpo.indexOf("confirmarFimDeLista(");
  const iExtrai = corpo.indexOf("scrExtrairPerfis(");
  assert.ok(iCarga >= 0 && iRender > iCarga, "renderização vem depois da carga");
  assert.ok(iConfirma > iRender, "a reconferência vem DEPOIS da rolagem de renderização");
  assert.ok(iExtrai > iConfirma, "a extração só acontece depois da reconferência");
  assert.match(corpo, /temMais/, "o resultado da reconferência precisa ser usado");
  assert.match(
    corpo,
    /FIM_NAO_PROVADO/,
    "sair sem prova de fim tem de ser reportado, nunca virar 'lista esgotada'",
  );
});

test("a prova de fim exige contagem estável, não só ausência de botão", () => {
  const core = ler("scraper-core.js");
  const i = core.indexOf("function scrAvaliarProvaFimDeLista");
  assert.ok(i >= 0, "scrAvaliarProvaFimDeLista não encontrada");
  const corpo = core.slice(i, i + 1200);
  assert.match(corpo, /LISTA_CRESCENDO/, "crescimento tem de zerar a prova");
  assert.match(corpo, /BOTAO_PRESENTE/, "botão presente tem de zerar a prova");
  assert.match(corpo, /SEM_PERFIL/, "página vazia nunca é fim de lista");
});

test("simul8-filtro.js/semantica.js/regra-crm.js foram deletados — nenhum ponto de carregamento os referencia", () => {
  const js = manifest.content_scripts[0].js;
  const imp = codigoBackground.match(/importScripts\(([^)]*)\)/);
  const files = codigoBackground.match(/files:\s*\[([^\]]*)\]/);
  for (const arquivo of ["simul8-filtro.js", "semantica.js", "regra-crm.js"]) {
    assert.ok(!js.includes(arquivo), `${arquivo} não pode estar no manifest`);
    assert.ok(imp && !imp[1].includes(arquivo), `${arquivo} não pode estar no importScripts`);
    assert.ok(
      files && !files[1].includes(arquivo),
      `${arquivo} não pode estar na injeção programática`,
    );
    assert.ok(
      !existsSync(path.join(__dirname, arquivo)),
      `${arquivo} não deveria existir mais no diretório da extensão`,
    );
  }
});

test("nenhum contato deixa de entrar no TXT por cargo/área/senioridade/score — regra definitiva desde 2026-08-11, ampliada em 2026-08-20", () => {
  for (const termo of [
    "incluidos-e-revisar",
    "somente incluidos",
    "lista completa",
    "somente excluidos",
    "o que vai para o csv",
  ]) {
    assert.ok(
      !codigoBackground.toLowerCase().includes(termo),
      `"${termo}" não pode mais existir em background.js`,
    );
  }
});
