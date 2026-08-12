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
// existe naquele contexto, e o efeito aparece só no resultado (Área/Senioridade
// vazias, ou um ReferenceError num caminho raro). Por isso a checagem é no
// fonte, aqui.
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ler = (nome) => readFileSync(path.join(__dirname, nome), "utf8");

const manifest = JSON.parse(ler("manifest.json"));
const background = ler("background.js");
const regraCrm = ler("regra-crm.js");

/** Sem comentários: estas asserções olham código, não prosa. */
const codigoBackground = background
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:])\/\/.*$/gm, "$1");

/**
 * Ordem obrigatória: quem define vem antes de quem consome.
 *
 * "simul8-filtro.js"/"semantica.js" (motor de classificação comercial —
 * veredito Incluído/Revisar/Excluído + expansão semântica dos termos)
 * DELETADOS em 2026-08-11: filtro comercial removido por decisão explícita
 * do usuário, sem outro uso. `regra-crm.js` continua — não é filtro, só
 * enriquece o registro com área/senioridade.
 */
const ESPERADA = ["scraper-core.js", "regra-crm.js", "content.js"];

test("o manifest carrega os scripts na ordem certa, com regra-crm.js incluído", () => {
  const js = manifest.content_scripts[0].js;
  assert.deepEqual([...js], ESPERADA);
});

test("o service worker importa regra-crm.js (senão crmEnriquecerLote não existe lá)", () => {
  const m = codigoBackground.match(/importScripts\(([^)]*)\)/);
  assert.ok(m, "importScripts não encontrado em background.js");
  for (const arquivo of ["scraper-core.js", "regra-crm.js"]) {
    assert.ok(m[1].includes(arquivo), `${arquivo} precisa estar no importScripts`);
  }
  for (const removido of ["simul8-filtro.js", "semantica.js"]) {
    assert.ok(
      !m[1].includes(removido),
      `${removido} foi deletado em 2026-08-11 — não pode voltar ao importScripts`,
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

test("background.js enriquece com a régua do CRM, mas NUNCA filtra comercialmente antes de exportar", () => {
  assert.match(
    codigoBackground,
    /crmEnriquecerLote\(/,
    "sem esta chamada o CSV sai com Área e Senioridade vazias",
  );
  for (const removido of [
    "simul8ClassificarLote(",
    "simul8OrdenarPorVeredito(",
    "simul8FiltrarParaExportacao(",
    "SIMUL8_MODOS_EXPORTACAO",
    "modoExportacao",
  ]) {
    assert.ok(
      !codigoBackground.includes(removido),
      `"${removido}" foi removido em 2026-08-11 (regra comercial definitiva: sem filtro) — não pode voltar`,
    );
  }
});

test("fecharEmpresa exporta TODOS os contatos raspados da empresa, sem filtrar subconjunto", () => {
  const i = codigoBackground.indexOf("async function fecharEmpresa");
  assert.ok(i >= 0, "fecharEmpresa não encontrada");
  const corpo = codigoBackground.slice(i, codigoBackground.indexOf("\n}", i));
  assert.match(
    corpo,
    /const leads = crmEnriquecerLote\(brutos\)/,
    "leads precisa vir direto do enriquecimento sobre TODOS os brutos coletados, sem filtro no meio",
  );
});

test("baixar de novo pelo painel entrega exatamente o que já foi exportado (sem reaplicar modo)", () => {
  // Antes o handler filtrava item.leads (TODOS os classificados) de novo pelo
  // modo configurado. Sem filtro, item.leads JÁ É o que foi exportado — baixar
  // de novo precisa devolver o mesmo conteúdo, nunca um subconjunto.
  const i = codigoBackground.indexOf("SCR_RESULTADO_EMPRESA:");
  assert.ok(i >= 0, "handler SCR_RESULTADO_EMPRESA não encontrado");
  const trecho = codigoBackground.slice(i, i + 900);
  assert.match(
    trecho,
    /csv:\s*scrGerarCsvLeads\(todos\)/,
    "csv precisa vir de TODOS os leads da empresa, sem filtro",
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

test("o heartbeat fecha a empresa ao retomar (senão o CSV dela nunca sai)", () => {
  const i = codigoBackground.indexOf("chrome.alarms.onAlarm.addListener");
  assert.ok(i >= 0, "listener do heartbeat não encontrado");
  const corpo = codigoBackground.slice(i);
  assert.match(
    corpo,
    /r\.empresaFechou[\s\S]{0,120}fecharEmpresa\(/,
    "ao expirar a última keyword da empresa, o CSV do que já foi coletado precisa sair",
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

test("simul8-filtro.js foi deletado — motor de classificação comercial sem outro uso", () => {
  const js = manifest.content_scripts[0].js;
  assert.ok(!js.includes("simul8-filtro.js"), "não pode estar no manifest");
  assert.ok(
    !existsSync(path.join(__dirname, "simul8-filtro.js")),
    "simul8-filtro.js não deveria existir mais no diretório da extensão",
  );
});

test("nenhum contato deixa de entrar no CSV por cargo/área/senioridade/score — regra comercial definitiva de 2026-08-11", () => {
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

test("regra-crm.js mantém os marcadores do gerador (não virou arquivo editado à mão)", () => {
  assert.match(regraCrm, /\/\/ CRM_REGRA:GENERATED:START/);
  assert.match(regraCrm, /\/\/ CRM_REGRA:GENERATED:END/);
  assert.match(
    regraCrm,
    /npm run sync:extension-simul8/,
    "o arquivo precisa dizer como é regerado",
  );
});

test("o bloco gerado está preenchido (o sync já rodou neste checkout)", () => {
  const inicio = regraCrm.indexOf("// CRM_REGRA:GENERATED:START");
  const fim = regraCrm.indexOf("// CRM_REGRA:GENERATED:END");
  const bloco = regraCrm.slice(inicio, fim);
  assert.ok(!/CRM_AREAS_OFICIAIS = \[\]/.test(bloco), "lista de áreas vazia — rode o sync");
  assert.ok(
    !/CRM_SENIORIDADE_PRECEDENCIA = \[\s*\]/.test(bloco),
    "precedência de senioridade vazia — rode o sync",
  );
  assert.match(bloco, /"Operações"/, "as áreas oficiais do CRM deveriam estar no bloco");
});

test("semantica.js foi deletado — não existe mais em nenhum ponto de carregamento", () => {
  // Motor de expansão semântica existia SÓ para apoiar o filtro comercial
  // (SIMUL8), removido em 2026-08-11. Sem outro consumidor, o arquivo virou
  // código morto e foi deletado — não pode voltar a nenhum dos três pontos.
  const js = manifest.content_scripts[0].js;
  assert.ok(!js.includes("semantica.js"), "não pode estar no manifest");
  const imp = codigoBackground.match(/importScripts\(([^)]*)\)/);
  assert.ok(imp && !imp[1].includes("semantica.js"), "não pode estar no importScripts");
  const files = codigoBackground.match(/files:\s*\[([^\]]*)\]/);
  assert.ok(files && !files[1].includes("semantica.js"), "não pode estar na injeção programática");
  assert.ok(
    !existsSync(path.join(__dirname, "semantica.js")),
    "semantica.js não deveria existir mais no diretório da extensão",
  );
});

// ---------------------------------------------------------------------------
// crmEnriquecerLote (regra-crm.js) — prova FUNCIONAL de que enriquecimento
// nunca descarta contato, cobrindo os cenários da regra comercial definitiva
// de 2026-08-11 (cargo irrelevante ao SIMUL8, RH, estágio, cargo vazio, baixa
// confiança de classificação). `.map`, nunca `.filter` — mas isso já era
// verdade antes; o teste existe para travar contra regressão.
// ---------------------------------------------------------------------------

const sandboxCrm = vm.createContext({ console, module: { exports: {} } });
vm.runInContext(regraCrm, sandboxCrm, { filename: "regra-crm.js" });
const { crmEnriquecerLote } = sandboxCrm.module.exports;

test("crmEnriquecerLote preserva TODOS os contatos, qualquer que seja o cargo", () => {
  const entrada = [
    { nome: "Ana", cargo: "Analista de Recursos Humanos" },
    { nome: "Bruno", cargo: "Estagiário de Marketing" },
    { nome: "Carla", cargo: "Advogada" },
    { nome: "Diego", cargo: "" },
    { nome: "Elis", cargo: null },
    { nome: "Fábio", cargo: "Coordenador de Operações" },
    { nome: "Gustavo", cargo: "Assistente Financeiro" },
    { nome: "Helena", cargo: "xyz cargo nunca visto 123" },
  ];
  const saida = crmEnriquecerLote(entrada);
  assert.equal(
    saida.length,
    entrada.length,
    "nenhum contato pode ser descartado no enriquecimento",
  );
  assert.deepEqual(
    saida.map((p) => p.nome),
    entrada.map((p) => p.nome),
    "mesma ordem, mesmas pessoas",
  );
});

test("crmEnriquecerLote nunca lança para cargo ausente/vazio (sem e-mail/telefone não é motivo de exclusão aqui)", () => {
  assert.doesNotThrow(() =>
    crmEnriquecerLote([{ nome: "Sem cargo" }, { nome: "Vazio", cargo: "" }]),
  );
  const saida = crmEnriquecerLote([{ nome: "Sem cargo" }]);
  assert.equal(saida.length, 1);
  assert.equal(saida[0].nome, "Sem cargo");
});
