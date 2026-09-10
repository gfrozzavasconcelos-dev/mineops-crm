// ---------------------------------------------------------------------------
// Testes de manifest.json — auditoria "extensão não aparece em nenhum perfil
// do LinkedIn". Item 1/2 do diagnóstico pedido: confirmar que o manifest
// realmente casa com URLs de perfil e que todo arquivo declarado existe de
// verdade na pasta (um caminho errado faz o Chrome rejeitar a extensão ou
// pular o content script inteiro, silenciosamente).
//
// Rodar: npx tsx --test "LinkedIn Profile Extension/manifest.test.mjs" (ou via
// npm run test:linkedin-extension, que roda todo *.test.mjs desta pasta)
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(__dirname, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

test("manifest.json é um JSON válido e declara manifest_version 3", () => {
  assert.equal(manifest.manifest_version, 3);
});

test("content_scripts.matches inclui um padrão que casa com perfis do LinkedIn (/in/*)", () => {
  const matches = manifest.content_scripts?.[0]?.matches ?? [];
  const casaComLinkedin = matches.some((padrao) => {
    // Um matches do manifest é um match pattern (scheme://host/path), não
    // regex — todo padrão que cobre https://www.linkedin.com/* (ou
    // qualquer subdomínio) necessariamente cobre /in/<slug> também, já que
    // o path aqui é só "*".
    return /^https:\/\/(www\.|\*\.)?linkedin\.com\/\*$/.test(padrao);
  });
  assert.ok(
    casaComLinkedin,
    `content_scripts.matches deveria incluir um padrão cobrindo linkedin.com: ${JSON.stringify(matches)}`,
  );
});

test("content_scripts.matches NUNCA usa <all_urls> nem um esquema http:// solto (nunca roda fora do LinkedIn)", () => {
  const matches = manifest.content_scripts?.[0]?.matches ?? [];
  for (const padrao of matches) {
    assert.notEqual(padrao, "<all_urls>");
    assert.ok(!padrao.startsWith("http://"), `padrão não deveria usar http:// puro: ${padrao}`);
  }
});

test("content_scripts.js carrega linkedin-utils.js ANTES de content.js (content.js depende das funções globais dele)", () => {
  const js = manifest.content_scripts?.[0]?.js ?? [];
  assert.deepEqual(js, ["linkedin-utils.js", "content.js"]);
});

test("content_scripts.run_at é document_idle (nunca document_start — precisa do <body> pronto)", () => {
  assert.equal(manifest.content_scripts?.[0]?.run_at, "document_idle");
});

// Regressão desta restauração: uma versão anterior removeu "css" do manifest
// ao trocar para um Shadow DOM estilizado por fetch assíncrono — sem esta
// declaração, o Chrome nunca aplica panel.css ao botão/painel de forma
// síncrona, e a extensão passa a "não aparecer" (a causa raiz encontrada).
test("content_scripts declara panel.css (entrega SÍNCRONA e garantida do CSS — nunca depender de fetch assíncrono)", () => {
  const css = manifest.content_scripts?.[0]?.css ?? [];
  assert.deepEqual(css, ["panel.css"]);
});

test('todo arquivo referenciado pelo manifest existe de verdade na pasta "LinkedIn Profile Extension/"', () => {
  const arquivosDeclarados = [
    manifest.background?.service_worker,
    manifest.options_page,
    ...(manifest.content_scripts?.[0]?.js ?? []),
    ...(manifest.content_scripts?.[0]?.css ?? []),
  ].filter(Boolean);

  assert.ok(
    arquivosDeclarados.length >= 4,
    "deveria haver ao menos 4 arquivos declarados no manifest",
  );
  for (const arquivo of arquivosDeclarados) {
    const caminho = path.join(__dirname, arquivo);
    assert.ok(existsSync(caminho), `arquivo declarado no manifest não existe: ${arquivo}`);
  }
});

test("background.service_worker aponta para background.js (nunca um caminho incorreto)", () => {
  assert.equal(manifest.background?.service_worker, "background.js");
});

test("permissions inclui 'scripting' (necessário para o fallback de injeção programática) e 'storage'", () => {
  const permissoes = manifest.permissions ?? [];
  assert.ok(permissoes.includes("scripting"));
  assert.ok(permissoes.includes("storage"));
});

test("permissions NUNCA inclui 'tabs' (chrome.tabs.query/onUpdated/onActivated já funcionam via host_permissions do LinkedIn, sem precisar do escopo amplo de 'tabs')", () => {
  const permissoes = manifest.permissions ?? [];
  assert.ok(!permissoes.includes("tabs"));
});

test("host_permissions nunca inclui <all_urls> (só LinkedIn + o projeto Supabase configurado)", () => {
  const hosts = manifest.host_permissions ?? [];
  assert.ok(!hosts.includes("<all_urls>"));
  assert.ok(hosts.length > 0, "host_permissions não deveria estar vazio");
});

// ---------------------------------------------------------------------------
// panel.css — o widget precisa ficar visível e clicável por cima da própria
// página do LinkedIn: position fixed (nunca depende do fluxo normal do
// documento) e um z-index alto o bastante para nunca ficar atrás de nada do
// LinkedIn (achado da auditoria "extensão não aparece no LinkedIn").
// ---------------------------------------------------------------------------
const panelCss = readFileSync(path.join(__dirname, "panel.css"), "utf8");

test("panel.css: #mineops-crm-widget usa position fixed (nunca respeita o fluxo normal do documento)", () => {
  const regraWidget = panelCss.match(/#mineops-crm-widget\s*\{[^}]*\}/)?.[0] ?? "";
  assert.match(regraWidget, /position:\s*fixed/);
});

test("panel.css: #mineops-crm-widget tem z-index alto o bastante para ficar acima do LinkedIn", () => {
  const regraWidget = panelCss.match(/#mineops-crm-widget\s*\{[^}]*\}/)?.[0] ?? "";
  const zIndex = Number(regraWidget.match(/z-index:\s*(\d+)/)?.[1] ?? 0);
  assert.ok(zIndex >= 999999, `z-index deveria ser bem alto (achado: ${zIndex})`);
});

test("panel.css: #mineops-crm-widget usa right/bottom em px pequenos o bastante para caber na viewport (nunca off-screen)", () => {
  const regraWidget = panelCss.match(/#mineops-crm-widget\s*\{[^}]*\}/)?.[0] ?? "";
  const right = Number(regraWidget.match(/right:\s*(\d+)px/)?.[1]);
  const bottom = Number(regraWidget.match(/bottom:\s*(\d+)px/)?.[1]);
  assert.ok(
    Number.isFinite(right) && right >= 0 && right < 200,
    `right deveria ser um offset pequeno: ${right}`,
  );
  assert.ok(
    Number.isFinite(bottom) && bottom >= 0 && bottom < 200,
    `bottom deveria ser um offset pequeno: ${bottom}`,
  );
});

test("panel.css: nenhuma regra do widget usa display:none, opacity:0 ou visibility:hidden por padrão", () => {
  const regraWidget = panelCss.match(/#mineops-crm-widget\s*\{[^}]*\}/)?.[0] ?? "";
  const regraToggle = panelCss.match(/#mineops-crm-toggle\s*\{[^}]*\}/)?.[0] ?? "";
  for (const regra of [regraWidget, regraToggle]) {
    assert.ok(!/display:\s*none/.test(regra));
    assert.ok(!/opacity:\s*0\b/.test(regra));
    assert.ok(!/visibility:\s*hidden/.test(regra));
  }
});
