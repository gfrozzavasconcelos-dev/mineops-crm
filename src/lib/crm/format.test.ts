// ---------------------------------------------------------------------------
// Testes das funções de sanitização de busca usadas pelo ContatoCombobox
// (Rodada 4) e pela listagem de Contatos (Rodada 3) — evitam que texto livre
// digitado pelo usuário quebre o filtro .or()/.ilike() do PostgREST.
//
// Rodar: npx tsx --test src/lib/crm/format.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeSearchText, escapeIlike, getLinkedinHref, sanitizeRedirectPath, formatarContatosResumo } from "./format";

test("sanitizeSearchText remove vírgulas e parênteses (delimitadores do .or())", () => {
  assert.equal(sanitizeSearchText("Silva, (Vale)"), "Silva   Vale");
});

test("sanitizeSearchText não afeta texto sem caracteres especiais", () => {
  assert.equal(sanitizeSearchText("Maria Souza"), "Maria Souza");
});

test("sanitizeSearchText remove espaços nas pontas", () => {
  assert.equal(sanitizeSearchText("  João  "), "João");
});

test("escapeIlike escapa % e _ como literais", () => {
  assert.equal(escapeIlike("100%_ok"), "100\\%\\_ok");
});

test("escapeIlike não afeta texto sem curingas", () => {
  assert.equal(escapeIlike("Aaron Draper"), "Aaron Draper");
});

// ---------------------------------------------------------------------------
// getLinkedinHref — usada pelo componente ContatoNomeLinkedin em toda tabela do
// CRM que exibe nome de contato. Nunca deve gerar um href para protocolo
// inseguro ou host fora de linkedin.com, mesmo com dado salvo malformado.
// ---------------------------------------------------------------------------

test("getLinkedinHref aceita URL completa com https://www.linkedin.com", () => {
  assert.equal(getLinkedinHref("https://www.linkedin.com/in/aaron-draper"), "https://www.linkedin.com/in/aaron-draper");
});

test("getLinkedinHref aceita linkedin.com sem www", () => {
  assert.equal(getLinkedinHref("https://linkedin.com/in/aaron-draper"), "https://linkedin.com/in/aaron-draper");
});

test("getLinkedinHref completa https:// quando o valor está sem protocolo", () => {
  assert.equal(getLinkedinHref("www.linkedin.com/in/aaron-draper"), "https://www.linkedin.com/in/aaron-draper");
});

test("getLinkedinHref retorna null para null/undefined/vazio", () => {
  assert.equal(getLinkedinHref(null), null);
  assert.equal(getLinkedinHref(undefined), null);
  assert.equal(getLinkedinHref(""), null);
  assert.equal(getLinkedinHref("   "), null);
});

test("getLinkedinHref rejeita protocolo javascript: (não abre, mesmo com dado salvo malicioso)", () => {
  assert.equal(getLinkedinHref("javascript:alert(1)"), null);
});

test("getLinkedinHref rejeita protocolo data:", () => {
  assert.equal(getLinkedinHref("data:text/html,<script>alert(1)</script>"), null);
});

test("getLinkedinHref rejeita host fora de linkedin.com (ex.: phishing/typosquatting)", () => {
  assert.equal(getLinkedinHref("https://linkedin.com.evil.com/in/x"), null);
  assert.equal(getLinkedinHref("https://not-linkedin.com/in/x"), null);
});

test("getLinkedinHref não modifica o texto do caminho — só garante protocolo/host seguros", () => {
  const href = getLinkedinHref("https://www.linkedin.com/in/gerson-salas-m%C3%A1rquez-a602a022");
  assert.equal(href, "https://www.linkedin.com/in/gerson-salas-m%C3%A1rquez-a602a022");
});

// ---------------------------------------------------------------------------
// sanitizeRedirectPath — usada pela tela de login (?redirect=) para voltar à
// rota original após autenticar, sem permitir open redirect.
// ---------------------------------------------------------------------------

test("sanitizeRedirectPath aceita caminho relativo simples", () => {
  assert.equal(sanitizeRedirectPath("/contatos"), "/contatos");
  assert.equal(sanitizeRedirectPath("/empresas/123?view=geral"), "/empresas/123?view=geral");
});

test("sanitizeRedirectPath rejeita null/undefined/vazio (usa fallback do chamador)", () => {
  assert.equal(sanitizeRedirectPath(null), null);
  assert.equal(sanitizeRedirectPath(undefined), null);
  assert.equal(sanitizeRedirectPath(""), null);
});

test("sanitizeRedirectPath rejeita caminho absoluto para outro host (open redirect)", () => {
  assert.equal(sanitizeRedirectPath("https://evil.com/phish"), null);
  assert.equal(sanitizeRedirectPath("//evil.com/phish"), null);
  assert.equal(sanitizeRedirectPath("/\\evil.com/phish"), null);
});

test("sanitizeRedirectPath rejeita caminho que não começa com barra", () => {
  assert.equal(sanitizeRedirectPath("contatos"), null);
});

test("sanitizeRedirectPath rejeita /login (evita loop de redirecionamento)", () => {
  assert.equal(sanitizeRedirectPath("/login"), null);
  assert.equal(sanitizeRedirectPath("/login?redirect=/contatos"), null);
});

// ---------------------------------------------------------------------------
// formatarContatosResumo — resumo de contatos vinculados a uma tarefa (Rodada 8,
// Parte 3: uma tarefa pode ter 0, 1 ou vários contatos via tarefa_contatos).
// ---------------------------------------------------------------------------

test("formatarContatosResumo retorna '—' para lista vazia", () => {
  assert.equal(formatarContatosResumo([]), "—");
});

test("formatarContatosResumo retorna só o nome quando há 1 contato", () => {
  assert.equal(formatarContatosResumo([{ nome: "Camilo Cavalcanti" }]), "Camilo Cavalcanti");
});

test("formatarContatosResumo mostra 'Nome +N' quando há vários contatos", () => {
  assert.equal(
    formatarContatosResumo([{ nome: "Camilo Cavalcanti" }, { nome: "Maria Souza" }, { nome: "João Silva" }]),
    "Camilo Cavalcanti +2",
  );
});
