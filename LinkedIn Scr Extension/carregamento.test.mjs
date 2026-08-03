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
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ler = (nome) => readFileSync(path.join(__dirname, nome), "utf8");

const manifest = JSON.parse(ler("manifest.json"));
const background = ler("background.js");
const regraCrm = ler("regra-crm.js");

/** Sem comentários: estas asserções olham código, não prosa. */
const codigoBackground = background
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Ordem obrigatória: quem define vem antes de quem consome. */
const ESPERADA = ["scraper-core.js", "simul8-filtro.js", "regra-crm.js", "content.js"];

test("o manifest carrega os scripts na ordem certa, com regra-crm.js incluído", () => {
  const js = manifest.content_scripts[0].js;
  assert.deepEqual([...js], ESPERADA);
});

test("o service worker importa regra-crm.js (senão crmEnriquecerLote não existe lá)", () => {
  const m = codigoBackground.match(/importScripts\(([^)]*)\)/);
  assert.ok(m, "importScripts não encontrado em background.js");
  for (const arquivo of ["scraper-core.js", "simul8-filtro.js", "regra-crm.js"]) {
    assert.ok(m[1].includes(arquivo), `${arquivo} precisa estar no importScripts`);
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

test("background.js realmente aplica a classificação do CRM antes de exportar", () => {
  assert.match(
    codigoBackground,
    /crmEnriquecerLote\(/,
    "sem esta chamada o CSV sai com Área e Senioridade vazias",
  );
  const iFiltro = codigoBackground.indexOf("simul8ClassificarLote(");
  const iEnriquecer = codigoBackground.indexOf("crmEnriquecerLote(");
  assert.ok(
    iFiltro >= 0 && iEnriquecer > iFiltro,
    "o enriquecimento vem depois do filtro SIMUL8, sobre o lote já classificado",
  );
});

test("baixar de novo pelo painel respeita o modo de exportação configurado", () => {
  // Antes o handler exportava item.leads (TODOS os classificados), então o CSV
  // baixado pelo painel divergia do que a extensão baixou sozinha ao terminar a
  // empresa — mesmo nome de arquivo, conteúdo diferente.
  const i = codigoBackground.indexOf("SCR_RESULTADO_EMPRESA:");
  assert.ok(i >= 0, "handler SCR_RESULTADO_EMPRESA não encontrado");
  const trecho = codigoBackground.slice(i, i + 1400);
  assert.match(trecho, /simul8FiltrarParaExportacao\(/, "o modo precisa ser aplicado aqui também");
  assert.ok(
    !/csv:\s*scrGerarCsvLeads\(item\.leads/.test(trecho),
    "não exportar item.leads cru: ele contém até os Excluídos",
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
