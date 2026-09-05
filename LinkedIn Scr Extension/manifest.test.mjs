// ---------------------------------------------------------------------------
// Guarda de MÍNIMO PRIVILÉGIO do manifest da extensão de extração.
//
// Criado na auditoria de saneamento (2026-09-04). A "LinkedIn Profile
// Extension" já tinha um teste equivalente desde a auditoria de segurança; esta
// extensão não tinha nenhum — e foi exatamente aí que o excesso passou
// despercebido: `host_permissions` declarava `https://*.linkedin.com/*`
// (QUALQUER subdomínio) sem precisar. Provado nesta auditoria que
// `scrUrlPessoasDaEmpresa` normaliza toda URL de navegação para
// `https://www.linkedin.com/...` — inclusive quando a entrada é
// `br.linkedin.com` —, então nenhum outro subdomínio é jamais acessado. O
// wildcard foi removido e este arquivo impede que ele volte.
//
// Rodar: node --test "LinkedIn Scr Extension/manifest.test.mjs"
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
const scraperCore = readFileSync(path.join(__dirname, "scraper-core.js"), "utf8");

test("manifest_version é 3 (MV3, sem background page persistente)", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.background?.service_worker, "background precisa ser service_worker");
  assert.equal(manifest.background.page, undefined);
});

test("host_permissions cobre SÓ www.linkedin.com — nunca um wildcard de subdomínio, nunca <all_urls>", () => {
  const hosts = manifest.host_permissions ?? [];
  assert.deepEqual(hosts, ["https://www.linkedin.com/*"]);
  for (const h of hosts) {
    assert.ok(!h.includes("<all_urls>"), `<all_urls> proibido: ${h}`);
    assert.ok(!h.startsWith("http://"), `http:// solto proibido: ${h}`);
    assert.ok(
      !/^https:\/\/\*\./.test(h),
      `wildcard de subdomínio proibido (toda navegação é normalizada para www): ${h}`,
    );
  }
});

test("a normalização que JUSTIFICA o host_permissions restrito continua existindo (toda URL de navegação vira www.linkedin.com)", () => {
  // Se alguém trocar esta linha por algo que preserve o subdomínio de entrada,
  // o host_permissions acima passa a estar errado — e este teste avisa antes.
  assert.match(
    scraperCore,
    /return\s+`https:\/\/www\.linkedin\.com\/\$\{m\[1\]\.toLowerCase\(\)\}/,
    "scrUrlPessoasDaEmpresa deveria montar a URL sempre em https://www.linkedin.com",
  );
});

test("content_scripts rodam só nas páginas realmente necessárias (company/school/showcase/busca de pessoas), nunca no LinkedIn inteiro", () => {
  const matches = manifest.content_scripts?.[0]?.matches ?? [];
  assert.ok(matches.length > 0, "content_scripts.matches não deveria estar vazio");
  for (const padrao of matches) {
    assert.ok(!padrao.includes("<all_urls>"), `<all_urls> proibido: ${padrao}`);
    assert.ok(padrao.startsWith("https://www.linkedin.com/"), `fora do escopo: ${padrao}`);
    assert.ok(
      /\/(company|school|showcase|search)\//.test(padrao),
      `padrão amplo demais (roda no LinkedIn inteiro): ${padrao}`,
    );
  }
});

test("permissions contém apenas o que a extensão realmente usa — nunca 'tabs' nem 'webRequest'", () => {
  const permissoes = manifest.permissions ?? [];
  // Cada uma destas é comprovadamente usada no código (verificado por grep de
  // chrome.<api> em background.js/popup.js/content.js nesta auditoria).
  assert.deepEqual([...permissoes].sort(), [
    "alarms",
    "downloads",
    "nativeMessaging",
    "scripting",
    "storage",
  ]);
  for (const proibida of ["tabs", "webRequest", "webRequestBlocking", "cookies", "history"]) {
    assert.ok(
      !permissoes.includes(proibida),
      `permissão de escopo amplo não justificada: ${proibida}`,
    );
  }
});

test("a extensão de extração NÃO fala com o Supabase (arquitetura: só o CRM e a Profile Extension escrevem no banco)", () => {
  const hosts = JSON.stringify(manifest.host_permissions ?? []);
  assert.ok(!hosts.includes("supabase"), "host_permissions nunca deve incluir o Supabase aqui");
});
