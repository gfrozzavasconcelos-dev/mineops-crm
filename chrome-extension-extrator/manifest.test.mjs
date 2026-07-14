import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));

test("manifest.json é um JSON válido e declara manifest_version 3", () => {
  assert.equal(manifest.manifest_version, 3);
});

test("host_permissions só cobre o LinkedIn — nunca adiciona Supabase/CRM nesta etapa (Seção 18)", () => {
  assert.deepEqual(manifest.host_permissions, ["https://www.linkedin.com/*"]);
});

test("permissions não inclui nada além do já usado hoje (activeTab, scripting, storage, clipboardWrite)", () => {
  assert.deepEqual([...manifest.permissions].sort(), [
    "activeTab",
    "clipboardWrite",
    "scripting",
    "storage",
  ]);
});

test("nenhuma permissão excessiva (<all_urls>, tabs amplo, ou host_permission fora do LinkedIn)", () => {
  assert.ok(!manifest.permissions.includes("tabs"));
  assert.ok(!manifest.host_permissions.includes("<all_urls>"));
});

test("background é um service worker do tipo module (permite import dos módulos lib/*)", () => {
  assert.equal(manifest.background.service_worker, "background.js");
  assert.equal(manifest.background.type, "module");
});

test("popup continua declarado como action.default_popup", () => {
  assert.equal(manifest.action.default_popup, "popup.html");
});

test("content_scripts continua restrito ao LinkedIn, document_idle", () => {
  assert.deepEqual(manifest.content_scripts[0].matches, ["https://www.linkedin.com/*"]);
  assert.equal(manifest.content_scripts[0].run_at, "document_idle");
});

test("todo arquivo referenciado pelo manifest existe de verdade na pasta", () => {
  const arquivos = [
    manifest.action.default_popup,
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap((c) => c.js),
  ];
  for (const arquivo of arquivos) {
    assert.doesNotThrow(
      () => readFileSync(path.join(__dirname, arquivo)),
      `${arquivo} deveria existir`,
    );
  }
});
